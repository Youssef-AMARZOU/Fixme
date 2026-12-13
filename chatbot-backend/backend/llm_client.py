"""Routeur multi-clés et extraction structurée, avec tout fournisseur compatible OpenAI."""
import ipaddress
import logging
import os
import re
import socket
import time
from urllib.parse import urlparse

import httpx
from openai import AsyncOpenAI
from openai._types import Omit

log = logging.getLogger("fixme")

# Certificats HTTPS vérifiés : la clé d'API ne part que vers le vrai fournisseur.
# Derrière un proxy d'entreprise, définir SSL_CERT_FILE vers son certificat (httpx le lit).
http_client = httpx.AsyncClient(verify=True, timeout=httpx.Timeout(90.0, connect=10.0))

# Préfixe des variables .env -> (adresse, modèle, délai) par défaut.
ENV_LEVELS = {
    "COLLAB": ("https://api.groq.com/openai/v1", "llama-3.1-8b-instant", 15.0),
    "FREE_PRIMARY": ("https://openrouter.ai/api/v1", "meta-llama/llama-3.2-3b-instruct:free", 20.0),
    "FREE_BACKUP": ("https://router.huggingface.co/v1", "Qwen/Qwen2.5-7B-Instruct", 25.0),
}
# Temps total accordé à l'extraction ; au-delà, les règles locales répondent seules.
EXTRACTION_DEADLINE = float(os.getenv("EXTRACTION_DEADLINE", "30"))

FIELDS = ("STATUT", "LANGUE", "CATEGORIE", "APPAREIL", "PANNE", "SYMPTOME", "PRIX_MAD")
SYSTEM_PROMPT = """Tu extrais des informations d'un message sur la réparation d'un appareil électronique.
Si une photo est fournie, analyse-la attentivement : identifie la marque, le modèle exact et le défaut visible (écran cassé, batterie gonflée, port endommagé, etc.).
Même si le modèle exact n'est pas lisible, indique la marque et le type d'appareil visibles.
Renvoie uniquement ce bloc, sans aucun autre texte :
STATUT: <POSITIF | NULL>
LANGUE: <darija_latin | darija_arabe | ar | fr | en>
CATEGORIE: <telephone | pc | tablette | appareil>
APPAREIL: <marque et modèle visibles sur la photo ou cités, sinon NON_PRECISE>
PANNE: <pièce ou problème visible sur la photo ou cité, sinon NON_PRECISE>
SYMPTOME: <symptôme court visible ou cité, sinon NON_PRECISE>
PRIX_MAD: <nombre entier ou NULL>
[FIN]
Décris uniquement ce qui est visible sur la photo ou cité dans le message. N'invente ni modèle, ni prix, ni garantie."""


def make_client(provider: dict, **kwargs) -> AsyncOpenAI:
    """Client OpenAI ; sans clé, aucun en-tête Authorization n'est envoyé."""
    headers = {"Authorization": Omit()} if provider.get("no_auth") else None
    return AsyncOpenAI(base_url=provider["base_url"], api_key=provider["api_key"],
                       http_client=http_client, max_retries=0, default_headers=headers, **kwargs)


def safe_custom_url(url: str) -> str | None:
    """Adresse fournie par l'appelant : https uniquement, jamais une adresse privée ou locale."""
    try:
        parsed = urlparse(url.strip())
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            return None
        for info in socket.getaddrinfo(parsed.hostname, parsed.port or 443, proto=socket.IPPROTO_TCP):
            if not ipaddress.ip_address(info[4][0]).is_global:
                return None
        return url.strip().rstrip("/")
    except (ValueError, OSError):
        return None


def _provider(base_url: str, model: str, key: str, label: str, timeout: float) -> dict:
    return {"base_url": base_url, "model": model, "api_key": key, "no_auth": False,
            "label": f"{model} ({label})", "timeout": timeout}


def header_providers(headers) -> list[dict]:
    """Niveau 1 : X-LLM-Api-Key, avec X-LLM-Base-Url et X-LLM-Model en option. Lève ValueError."""
    key = headers.get("x-llm-api-key", "").strip()
    if not key:
        return []
    base_url, model, timeout = ENV_LEVELS["COLLAB"]
    asked = headers.get("x-llm-base-url", "").strip()
    if asked:
        base_url = safe_custom_url(asked)
        if not base_url:
            raise ValueError("X-LLM-Base-Url refusée : https vers une adresse publique uniquement.")
    else:
        base_url = os.getenv("COLLAB_BASE_URL", "").strip() or base_url
    model = headers.get("x-llm-model", "").strip() or os.getenv("COLLAB_MODEL", "").strip() or model
    if len(key) > 400 or not re.fullmatch(r"[\w.:/@+-]{1,120}", model):
        raise ValueError("X-LLM-Api-Key ou X-LLM-Model invalide.")
    return [_provider(base_url, model, key, "clé de la requête", timeout)]


def env_providers() -> list[dict]:
    """Niveaux 2 et 3 : COLLAB_*, puis FREE_PRIMARY_* et FREE_BACKUP_*."""
    chain = []
    for prefix, (base_url, model, timeout) in ENV_LEVELS.items():
        key = os.getenv(f"{prefix}_API_KEY", "").strip()
        if key:
            chain.append(_provider(os.getenv(f"{prefix}_BASE_URL", "").strip() or base_url,
                                   os.getenv(f"{prefix}_MODEL", "").strip() or model,
                                   key, prefix.lower(), timeout))
    return chain


def parse_block(text: str) -> dict | None:
    fields = {}
    for line in text.split("[FIN]")[0].splitlines():
        name, sep, value = line.strip().strip("*-` ").partition(":")
        name = name.strip().strip("*").upper()
        if sep and name in FIELDS:
            fields[name] = value.strip().strip("*<> ")[:120]
    return fields if {"CATEGORIE", "APPAREIL", "PANNE"} & fields.keys() else None


async def extract(providers: list[dict], message: str, images: list[str], vision: re.Pattern,
                  own_count: int = 0) -> tuple[dict | None, str, str]:
    """(champs, fournisseur utilisé, erreur de la clé de l'appelant). Champs à None si tout échoue."""
    own_error = ""
    started = time.monotonic()
    for index, provider in enumerate(providers):
        left = EXTRACTION_DEADLINE - (time.monotonic() - started)
        if left <= 1:
            break
        content = message
        if images and vision.search(provider["model"]):
            content = [{"type": "text", "text": message}] + [{"type": "image_url", "image_url": {"url": i}}
                                                             for i in images]
        try:
            client = make_client(provider, timeout=min(provider.get("timeout", 15.0), left))
            answer = await client.chat.completions.create(
                model=provider["model"],
                messages=[{"role": "system", "content": SYSTEM_PROMPT}, {"role": "user", "content": content}],
                temperature=0.0,
                max_tokens=200,
                stop=["[FIN]"],
                extra_body=provider.get("extra_body"),
            )
            fields = parse_block(answer.choices[0].message.content or "")
            if fields:
                return fields, provider["label"], own_error
            error = "bloc d'extraction absent"
        except Exception as e:
            error = f"{type(e).__name__}: {e}".replace(provider["api_key"], "***")[:300]
        log.warning("extraction impossible avec %s : %s", provider["label"], error)
        if index < own_count and not own_error:
            own_error = f"{provider['label']} : {error}"
    return None, "", own_error
