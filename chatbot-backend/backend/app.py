import os
import re
import asyncio
import json
import logging
import time
import unicodedata
from urllib.parse import urlparse
from pathlib import Path
from typing import AsyncGenerator
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from pydantic import BaseModel, Field

# Chargement automatique de backend/.env
env_path = Path(__file__).parent / ".env"
if env_path.exists():
    for line in env_path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            os.environ[k.strip()] = v.strip().strip('"').strip("'")

from rag import Rag  # après le chargement de .env : lit DATABASE_URL et les clés d'embeddings
from prices import PriceBook
from llm_client import env_providers, extract, header_providers, make_client, safe_custom_url
from null_reply import OUI, SECURITE, accepte, categorie, etape_1, etape_2, variante
from scope import Scope
from rag import embed_configs
from hybrid import (DIALOGUES, FAQ, FAQ_KEYS, FAQ_SURE_SIM, PART_LABELS, PRICE_WORDS, Hybrid, glossary_aliases,
                    instant_price)

PRICES = PriceBook()

app = FastAPI(title="FixMe Assistant")
RAG = Rag()
log = logging.getLogger("fixme")
_background: set = set()


async def start_rag_and_scope() -> None:
    # Le périmètre par embeddings n'a besoin que d'une clé d'embeddings, pas de la base pgvector.
    await asyncio.gather(RAG.start(KNOWN_ISSUES), SCOPE.start(embed_configs()),
                         asyncio.to_thread(HYBRID.start, PRICES.rows, KNOWN_ISSUES))


@app.on_event("startup")
async def start_vector_search() -> None:
    # Indexation en tâche de fond : le site répond tout de suite, pgvector prend le relais une fois prêt.
    task = asyncio.create_task(start_rag_and_scope())
    _background.add(task)
    task.add_done_callback(_background.discard)

# API appelable depuis un autre frontend. Aucun cookie n'est utilisé : pas d'identifiants croisés.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("CORS_ORIGINS", "*").split(",") if o.strip()],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type", "X-LLM-Api-Key", "X-LLM-Base-Url", "X-LLM-Model"],
)

GITHUB_TOKEN = os.getenv("GITHUB_TOKEN", "").strip()
PROVIDER_CHAIN = [
    {
        "base_url": "https://models.github.ai/inference",
        "model": "openai/gpt-4o-mini",
        "label": "GPT-4o mini (GitHub)",
    },
    {
        "base_url": "https://models.github.ai/inference",
        "model": "meta/Llama-3.3-70B-Instruct",
        "label": "Llama 3.3 70B (GitHub)",
    },
    {
        "base_url": "https://models.inference.ai.azure.com",
        "model": "gpt-4o-mini",
        "label": "GPT-4o mini (Azure-GH)",
    },
]

# Fournisseurs compatibles OpenAI qu'un visiteur peut brancher avec sa propre clé.
# Pour ces fournisseurs, l'adresse vient de cette liste. L'option « custom » accepte
# une adresse du visiteur, mais seulement en https vers une adresse publique (voir safe_custom_url).
def _p(label, base_url, models, key_url, env="", free=True, no_key=False):
    """Un fournisseur compatible OpenAI ; le premier modèle de la liste est celui par défaut."""
    return {"label": label, "base_url": base_url, "model": models[0], "models": models,
            "key_url": key_url, "env": env, "free": free, "no_key": no_key}


# Modèles gratuits relevés en décembre 2026 (les catalogues changent souvent : si l'un
# disparaît, le secours automatique passe au suivant de la liste).
LLM_PRESETS = {
    "groq": _p("Groq", "https://api.groq.com/openai/v1",
               ["openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
               "https://console.groq.com/keys", "GROQ_API_KEY"),
    "gemini": _p("Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai/",
                 ["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash", "gemini-2.5-flash-lite",
                  "gemma-4-31b-it"],
                 "https://aistudio.google.com/app/apikey", "GEMINI_API_KEY"),
    "github": _p("GitHub Models", "https://models.github.ai/inference",
                 ["openai/gpt-4o-mini", "openai/gpt-4.1-mini", "meta/Llama-3.3-70B-Instruct",
                  "meta/Llama-4-Scout-17B-16E-Instruct", "deepseek/DeepSeek-V3-0324",
                  "mistral-ai/mistral-small-2503", "microsoft/Phi-4"],
                 "https://github.com/settings/personal-access-tokens"),
    "openrouter": _p("OpenRouter", "https://openrouter.ai/api/v1",
                     ["anthropic/claude-sonnet-4.5", "openrouter/free", "google/gemma-4-31b-it:free",
                      "google/gemma-4-26b-a4b-it:free", "nvidia/nemotron-3-ultra-550b-a55b:free"],
                     "https://openrouter.ai/keys", "OPENROUTER_API_KEY"),
    "cohere": _p("Cohere", "https://api.cohere.ai/compatibility/v1",
                 ["command-a-03-2025", "command-r7b-arabic-02-2025", "command-r-08-2024", "c4ai-aya-expanse-32b"],
                 "https://dashboard.cohere.com/api-keys", "COHERE_API_KEY"),
    "opencode": _p("OpenCode Zen", "https://opencode.ai/zen/v1",
                   ["big-pickle", "deepseek-v4-flash-free", "mimo-v2.5-free", "nemotron-3-ultra-free"],
                   "https://opencode.ai/auth", "OPENCODE_API_KEY"),
    "zai": _p("Z.ai (GLM)", "https://api.z.ai/api/paas/v4", ["glm-4.5-flash", "glm-4.7-flash"],
              "https://z.ai/manage-apikey/apikey-list", "ZAI_API_KEY"),
    "zhipu": _p("Zhipu BigModel (Chine)", "https://open.bigmodel.cn/api/paas/v4",
                ["glm-4.7-flash", "glm-4.5-flash"],
                "https://open.bigmodel.cn/usercenter/apikeys", "ZHIPU_API_KEY"),
    "nvidia": _p("NVIDIA NIM", "https://integrate.api.nvidia.com/v1", ["nvidia/nemotron-3-ultra-550b-a55b"],
                 "https://build.nvidia.com/explore/discover", "NVIDIA_API_KEY"),
    "modelscope": _p("ModelScope", "https://api-inference.modelscope.cn/v1",
                     ["Qwen/Qwen3.5-27B", "Qwen/Qwen3.5-35B-A3B"],
                     "https://modelscope.cn/my/myaccesstoken", "MODELSCOPE_API_KEY"),
    "axforge": _p("AxForge", "https://api.axforge.ai/v1",
                  ["qwen3.8-flash-next", "glm-5.3-flash", "qwen3.8-27b", "mimo-v2.6-flash"],
                  "https://console.axforge.ai/", "AXFORGE_API_KEY"),
    "runcrate": _p("Runcrate", "https://api.runcrate.ai/v1",
                   ["deepseek-ai/DeepSeek-V4.1-Flash", "zai-org/GLM-5.3-Flash", "openai/gpt-oss-120b"],
                   "https://www.runcrate.ai/dashboard/api-keys", "RUNCRATE_API_KEY"),
    "gonka": _p("Gonka Broker", "https://proxy.gonkabroker.com/v1",
                ["deepseek-ai/DeepSeek-V4-Flash-0731", "zai-org/GLM-5.3-Flash", "MiniMaxAI/MiniMax-M2.7"],
                "https://app.gonkabroker.com/signup", "GONKA_API_KEY"),
    "aion": _p("Aion Labs", "https://api.aionlabs.ai/v1", ["aion-labs/aion-3.0-mini", "aion-labs/aion-2.0"],
               "https://www.aionlabs.ai/app/api-keys/", "AION_API_KEY"),
    "kilo": _p("Kilo Code", "https://api.kilo.ai/api/gateway",
               ["openrouter/free", "kilo-auto/free", "nvidia/nemotron-3-ultra-550b-a55b:free",
                "nvidia/nemotron-3.5-lightning:free"],
               "https://app.kilo.ai/profile", no_key=True),
    "ovh": _p("OVHcloud AI Endpoints", "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1",
              ["gpt-oss-120b", "Meta-Llama-3_3-70B-Instruct", "gpt-oss-20b", "Qwen3.8-27B"],
              "https://www.ovhcloud.com/en/public-cloud/ai-endpoints/catalog/", no_key=True),
    "llm7": _p("LLM7.io", "https://api.llm7.io/v1", ["gpt-oss:20b", "mistral-Nemo-Instruct-2407"],
               "https://token.llm7.io", no_key=True),
    "meta": _p("Meta Muse", "https://api.meta.ai/v1", ["muse-spark-1.3", "muse-spark-1.1"],
               "https://dev.meta.ai/", "META_API_KEY", free=False),
    "openai": _p("OpenAI", "https://api.openai.com/v1", ["gpt-4o-mini", "gpt-4.1-mini"],
                 "https://platform.openai.com/api-keys", "OPENAI_API_KEY", free=False),
}

# Secours sans clé, essayés en dernier : le site répond même si aucune clé n'est configurée.
# KEYLESS_FALLBACK=0 pour les désactiver.
# (nemotron-3.5-lightning est écarté : en flux, il ne rend que son raisonnement, sans réponse.)
# Llama 3.3 70B chez OVH passe en premier : mesuré le 2026-12-12, premier mot en 10 s (limité à
# 2 questions par minute sans clé), contre 23 à 60 s pour les routes Kilo, parfois sans réponse.
KEYLESS_FALLBACK = [("ovh", "Meta-Llama-3_3-70B-Instruct"), ("kilo", "kilo-auto/free"), ("kilo", "openrouter/free"), ("ovh", "gpt-oss-120b"),
                    ("llm7", "gpt-oss:20b")]

# Réflexion courte demandée aux modèles qui raisonnent avant de répondre (paramètre propre à chaque route Kilo).
LOW_REASONING = {"kilo-auto/free": {"reasoning_effort": "low"}, "openrouter/free": {"reasoning": {"effort": "low"}}}

def preset_provider(preset_id: str, model: str, key: str, owner: str) -> dict:
    preset = LLM_PRESETS[preset_id]
    return {"base_url": preset["base_url"], "model": model,
            "label": f"{model} ({preset['label']}{owner})",
            "api_key": key or "none", "no_auth": not key,
            "extra_body": LOW_REASONING.get(model) if preset_id == "kilo" else None}


def server_providers() -> list[dict]:
    """Variables COLLAB et FREE, puis GitHub Models, les clés de l'environnement et les secours sans clé."""
    chain = env_providers()
    if GITHUB_TOKEN:
        chain += [dict(p, api_key=GITHUB_TOKEN) for p in PROVIDER_CHAIN]
    for preset_id, preset in LLM_PRESETS.items():
        key = os.getenv(preset["env"], "").strip() if preset["env"] else ""
        if key:
            chain += [preset_provider(preset_id, m, key, "") for m in preset["models"][:2]]
    if os.getenv("KEYLESS_FALLBACK", "1") != "0":
        chain += [preset_provider(pid, m, "", ", sans clé") for pid, m in KEYLESS_FALLBACK]
    return chain


MOCK_REPAIR_REQUESTS = {
    "FX-101": {
        "appareil": "iPhone 13 Pro",
        "panne": "Écran fissuré et tactile instable suite à une chute",
        "statut": "3 devis reçus",
        "devis": [
            {
                "technicien": "Atelier TechFix Centre",
                "prix": "1 150 MAD",
                "delai": "2 heures",
                "note": "4.9/5 (142 avis)",
                "distance": "1.2 km",
                "garantie": "6 mois",
            },
            {
                "technicien": "MobileCare Express",
                "prix": "950 MAD",
                "delai": "24 heures",
                "note": "4.4/5 (58 avis)",
                "distance": "3.5 km",
                "garantie": "3 mois",
            },
            {
                "technicien": "iRepair Pro Lab",
                "prix": "1 300 MAD",
                "delai": "1 heure",
                "note": "5.0/5 (89 avis)",
                "distance": "2.1 km",
                "garantie": "12 mois",
            },
        ],
    },
    "FX-102": {
        "appareil": "MacBook Air M1",
        "panne": "Ne charge plus sur aucun port USB-C",
        "statut": "2 devis reçus",
        "devis": [
            {
                "technicien": "LaptopDoctor",
                "prix": "650 MAD",
                "delai": "48 heures",
                "note": "4.7/5 (91 avis)",
                "distance": "2.8 km",
                "garantie": "6 mois",
            },
            {
                "technicien": "MicroSoudure Maroc",
                "prix": "800 MAD",
                "delai": "24 heures",
                "note": "4.9/5 (210 avis)",
                "distance": "4.0 km",
                "garantie": "12 mois",
            },
        ],
    },
}

KNOWN_ISSUES_PATH = Path(__file__).parent / "data" / "known_issues.jsonl"


def load_known_issues() -> list[dict]:
    if not KNOWN_ISSUES_PATH.exists():
        return []
    rows = []
    for line in KNOWN_ISSUES_PATH.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rows.append(json.loads(line))
    return rows


KNOWN_ISSUES = load_known_issues()
# Exemples du périmètre : les phrases d'exemple de scope.py et les pannes connues de la base.
SCOPE = Scope([f"{row['model']} {row['component']} {row['symptom']}" for row in KNOWN_ISSUES]
              + [row[k] for row in FAQ for k in ("question_darija", "question_en", "question_fr", "question_latin")]
              + [t["text_darija"] for d in DIALOGUES for t in d["turns"] if t["speaker"] == "client"])

# Mots-clés (sans accents, en minuscules) -> composant de la base de pannes.
COMPONENT_KEYWORDS = {
    "charging": [r"شارجور|كيشارجي|الشحن|charjour", r"\bcharg\w*", r"\bconnecteur\w*",r"\brecharg\w*", r"\busb", r"\blightning\b", r"\bcharj\w*", r"شحن"],
    "battery": [r"\bdrain\w*", r"\bswollen\b", r"باطري|الباطري|بطارية", r"\bbatter\w*", r"\bbatri\w*", r"\bautonomie\b", r"\bse vide\b", r"\bgonfl\w*", r"بطارية"],
    "display": [r"\baffich\w*", r"\bl?a?ff?ich(o|ou)r\b", r"\bscreen\w*", r"\bdisplay\b", r"\bikran\b", r"ايكران|إيكران|الشاشة|الإيكران", r"\becran\b", r"\baffichage\b", r"\blignes?\b", r"\bretro-?eclairage\b", r"شاشة"],
    "touch": [r"\btouch ?screen\b", r"\bunresponsive\b", r"التاتش", r"\btactile\b", r"\bne repond\w*", r"\bghost\b"],
    "power": [r"\bturn(s|ing)? on\b", r"\bpower\w*", r"\bboot\w*", r"\bdead\b", r"\bmayt3al9ch\b", r"ما كيشعلش|ماكيشعلش|ما كيتشعلش", r"\ballum\w*", r"\bdemarr\w*", r"\bs'?eteint\b", r"\bmort\b"],
    "thermal": [r"\boverheat\w*", r"\bhot\b(?! ?\d)",r"\bsokhon\w*", r"\bchauff\w*", r"\bsurchauff\w*", r"\bchaud\b", r"\bventilateur\w*", r"\bpate thermique\b", r"حرارة|سخون"],
    "system": [r"\brestart\w*", r"\bstuck\b", r"\bfrozen\b", r"\bfreez\w*", r"\bredemarr\w*", r"\bboucle\b", r"\bbloque\w*", r"\blogo\b", r"\becran bleu\b", r"\bfige\w*", r"\bgele\w*", r"\brecovery\b", r"\bmise a jour\b"],
    "performance": [r"\bslow\w*", r"\blent\w*", r"\brame\b", r"\blag\w*"],
    "connectivity": [r"\bnetwork\b", r"\bsignal\b", r"\bri?zo\b", r"الريزو|الشبكة", r"\bwi-?fi\b", r"\bbluetooth\b", r"\bsim\b", r"\breseau\b", r"\bnfc\b"],
    "buttons": [r"\bbuttons?\b", r"\bboutons?\b", r"بوطون", r"\bbouton\w*", r"\bvolume\b"],
    "camera": [r"\bblurry\b", r"كاميرا|الكاميرا", r"\bcamera\w*", r"\bphotos? floue\w*", r"\bflou\w*"],
    "audio": [r"\bsound\b", r"\bspeaker\w*", r"\bmic\w*", r"الصوت|سماعة|الميكرو", r"\bson\b", r"\bhaut-?parleur\w*", r"\bmicro\b", r"\baudio\b"],
    "keyboard": [r"\bkeyboard\b", r"\bkeys?\b", r"\bclavier\b"],
    "hinge": [r"\bhinge\w*", r"\bcharniere\w*"],
    "biometrics": [r"\bfingerprint\b", r"\bface ?id\b", r"\btouch id\b", r"\bempreinte\b"],
    "account": [r"\bicloud\b", r"\bverrouill\w*"],
    "software": [r"\bapplications?\b", r"\bapps?\b"],
    "liquid": [r"\beau\b", r"\bliquide\w*", r"\bmouill\w*", r"\bhumid\w*", r"\boxyd\w*", r"\bpiscine\b", r"ماء"],
    "vibration": [r"\bvibr\w*"],
}

# Vocabulaire qui prouve que la question concerne une réparation ou FixMe (liste blanche du guardrail).
REPAIR_SIGNALS = [
    r"fix ?me", r"\brepar\w*", r"\bpanne\w*", r"\bcass\w*", r"\bbrise?\w*", r"\bfissur\w*", r"\bmarche\w*",
    r"\bfonctionn\w*", r"\bdefectu\w*", r"\bdefaut\w*", r"\bprobleme\w*", r"\bsouci\w*", r"\bbug\w*", r"\bbeug\w*",
    r"\bappareil\w*", r"\bdevis\b", r"\bprix\b", r"\btarifs?\b", r"\bcombien\b", r"\bcout\w*", r"\bgaranti\w*",
    r"\btechnicien\w*", r"\breparateur\w*", r"\batelier\w*", r"\bdiagnost\w*", r"\bphotos?\b", r"\bdossier\w*",
    r"\bremplac\w*", r"\bchanger\b", r"\bpiece\w*", r"\bimei\b", r"\bconseiller\b", r"\blitige\b", r"\brembours\w*",
    r"\bmobile\b", r"\btel\b", r"\bordi\b", r"\bmac\b", r"\bconsole\b", r"\bmontre\b", r"\bcasque\b", r"\becouteur\w*",
    r"\bimprimante\b", r"\btele\w*", r"\btv\b", r"\bplaystation\b|\bps[345]\b|\bxbox\b|\bswitch\b",
    r"\bhuawei\b|\boppo\b|\binfinix\b|\bhonor\b|\brealme\b|\btecno\b|\bvivo\b|\bnokia\b|\bone ?plus\b|\bpixel\b|\bhp\b|\bdell\b|\blenovo\b|\basus\b|\bacer\b",
    # Arabe et darija en lettres arabes
    r"خاسر|خاسرة|خسر|تخسر|مخسر|تصليح|صلح|يصلح|إصلاح|اصلاح|تصلاح|بورطابل|تيليفون|تلفون|هاتف|جوال|موبايل",
    r"ثمن|تمن|بشحال|شحال|بكم|سعر|الثمن|مشكل|مشكلة|عطب|معطل|خربان|مهرس|مكسور|تكسر|تهرس|ما خدامش|ماخدامش|مابقاش",
    r"شاشة|الشاشة|ايكران|إيكران|باتري|بطارية|الباطري|شارجور|الشحن|كيشارجي|ما كيشارجيش|كاميرا|بوطون|سماعة|حاسوب|لابتوب|بيسي|تابليت|ضمان|تقني|مصلح",
    # Darija en lettres latines
    r"\bkhas+e?r\w*|\btkhs\w*|\bmkhs\w*|\bmhar+e?s\w*|\btherr?s\w*|\bmhrs\w*|\bmkser\w*|\btkser\w*|\bmakhdamch\w*|\bmakhdemch\w*|\bmab9ach\w*",
    r"\bbch(h)?al\b|\bbch7al\b|\bch(h)?al\b|\bch7al\b|\bt(h)?aman\b|\btmn\b|\bs3r\b|\bsla7\w*|\bysl7\w*|\bnsl7\w*|\btsli7\w*|\bmouchkil\w*|\bmochkil\w*|\bmouchkila\b",
    r"\btelephone\w*|\btilifoun\w*|\bportable\w*|\bbortabl\w*|\bpc\b|\bbisi\b|\bikran\b|\becran\w*|\bbatri\b|\bbatteri\w*|\bcharjour\w*|\bkaycharji\w*|\bmakaycharjich\b",
    # Anglais
    r"\brepair\w*|\bfix\w*|\bbroken\b|\bbreak\w*|\bcrack\w*|\bdamag\w*|\bfault\w*|\bissue\w*|\bproblem\w*",
    r"\bprices?\b|\bcosts?\b|\bhow much\b|\bquotes?\b|\bwarranty\b|\btechnician\w*|\bparts?\b|\breplac\w*",
    r"\bnot working\b|\bwon'?t\b|\bdoesn'?t\b|\bstopped\b|\bdead\b",
    r"\bscreen\w*|\bbattery\b|\bbatteries\b|\bcharg\w*|\bcamera\b|\bspeaker\b|\bbuttons?\b|\bport\b",
    r"\bphones?\b|\bsmartphone\w*|\blaptop\w*|\bcomputer\w*|\btablet\w*|\bdevice\w*|\bwatch\b|\bheadphone\w*",
]

# (motif, marque, type d'appareil) : le premier motif trouvé l'emporte.
DEVICE_PATTERNS = [
    (r"\bipad\b", "apple", "tablet"),
    (r"\bmacbook\b", "apple", "laptop"),
    (r"\biphone\b", "apple", "phone"),
    (r"\bgalaxy tab\b|\btab s\d|\bsamsung\b.*\btablette\b|\btablette\b.*\bsamsung\b", "samsung", "tablet"),
    (r"\bgalaxy\b|\bsamsung\b", "samsung", "phone"),
    (r"\bredmi\b|\bxiaomi\b|\bpoco\b", "xiaomi", "phone"),
    (r"\bmsi\b|\bkatana\b", "msi", "laptop"),
    (r"\bandroid\b", None, "phone"),
    (r"\bpc portable\b|\bordinateur\b|\blaptop\b|\bpc\b", None, "laptop"),
    (r"\btablette\b", None, "tablet"),
    (r"\btelephone\b|\bsmartphone\b|\bportable\b|\bgsm\b|\bhatif\b", None, "phone"),
]
GENERIC_BRANDS = {"phone", "android", "generic"}


# Marques, modèles et pièces écrits en lettres arabes -> mots latins de la base (ajoutés, l'arabe reste).
ARABIC_ALIASES = [
    (r"ريدمي|ردمي|ريد مي", "redmi"), (r"شاومي|شياومي|شاوميي", "xiaomi"), (r"بوكو", "poco"),
    (r"سامسونج|سامسونغ|سامسونك|سامسونڭ|سامسنج|سمسونج", "samsung"), (r"جالاكسي|غالاكسي|كالاكسي", "galaxy"),
    (r"ايفون|آيفون|أيفون|ايفن|اي فون", "iphone"), (r"ايباد|آيباد", "ipad"), (r"ماك ?بوك", "macbook"),
    (r"اوبو|أوبو|اوپو", "oppo"), (r"هواوي", "huawei"), (r"انفينكس|إنفينكس", "infinix"), (r"تكنو", "tecno"),
    (r"ريلمي", "realme"), (r"هونر|هونور", "honor"),
    (r"نوت", "note"), (r"برو", "pro"), (r"بلس", "plus"), (r"ماكس", "max"), (r"الترا|ألترا", "ultra"),
    (r"ميني", "mini"), (r"لايت", "lite"),
    (r"الفيشة|فيشة|كونيكتور|كونكتور|منفذ الشحن|بور الشحن|بلاصة الشارجور|الشارجور", "connecteur charge"),
    (r"لا ?فيشور|لافيشور|الافيشور|افيشور|فيشور|ايكران|إيكران|الإيكران|الايكران|شاشة|الشاشة", "ecran afficheur"), (r"باطري|الباطري|بطارية|البطارية|باتري", "batterie"),
    (r"كاميرا|الكاميرا", "camera"), (r"بوطون|البوطون|الزر", "bouton"), (r"زاج|الزاج|الجاج", "vitre"),
]
ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")


def latinize(text: str) -> str:
    """Ajoute les équivalents latins des noms arabes (« ريدمي نوت 13 » -> « … redmi note 13 »)."""
    text = text.translate(ARABIC_DIGITS)
    if not re.search(r"[؀-ۿ]", text):
        return text
    words = text
    for pattern, latin in ARABIC_ALIASES:
        words = re.sub(pattern, f" {latin} ", words)
    latin_part = re.sub(r"[؀-ۿ]+", " ", words)
    return f"{text} {' '.join(latin_part.split())} {glossary_aliases(words)}".rstrip()


def normalize(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", latinize(text).lower())
    return "".join(c for c in decomposed if not unicodedata.combining(c))


HYBRID = Hybrid(normalize)


def detect_device(norm_msg: str) -> tuple[str | None, str | None]:
    for pattern, brand, device_type in DEVICE_PATTERNS:
        if re.search(pattern, norm_msg):
            return brand, device_type
    return None, None


def detect_components(norm_msg: str) -> set[str]:
    return {
        component
        for component, patterns in COMPONENT_KEYWORDS.items()
        if any(re.search(p, norm_msg) for p in patterns)
    }


RATE_LIMIT_STORE: dict[str, list[float]] = {}


class LLMChoice(BaseModel):
    provider: str
    api_key: str = Field(default="", max_length=400)
    model: str = Field(default="", max_length=120)
    base_url: str = Field(default="", max_length=300)


# Photos jointes : data URL JPEG/PNG/WebP déjà réduites par le navigateur (1280 px), 3 au plus.
IMAGE_DATA_URL = re.compile(r"^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$")
MAX_IMAGE_CHARS = 2_800_000  # ~2 Mo une fois décodée

# Modèles qui acceptent une image (noms relevés en décembre 2026) ; les autres sont sautés quand il y en a.
VISION_MODEL = re.compile(r"gpt-4o|gpt-4\.1|gpt-5|gemini|gemma-[34]|llama-4|scout|claude|sonnet|opus|"
                          r"openrouter/free|omni|-vl|vision|pixtral|mistral-small|phi-4-multimodal|"
                          r"qwen3\.[5-9]|muse", re.I)


class ChatRequest(BaseModel):
    message: str = Field(default="", max_length=2000)
    images: list[str] = Field(default_factory=list, max_length=3)
    session_id: str = "team-demo"
    llm: LLMChoice | None = None
    draft: str = Field(default="", max_length=2000)  # question pour laquelle une annonce vient d'être proposée
    extraction: dict[str, str | bool] = Field(default_factory=dict, max_length=10)  # bloc renvoyé avec « draft »


def valid_images(images: list[str]) -> list[str]:
    return [img for img in images if len(img) <= MAX_IMAGE_CHARS and IMAGE_DATA_URL.match(img)]


def request_providers(choice: LLMChoice | None) -> list[dict]:
    """Modèles apportés par le visiteur : celui choisi, puis deux autres du même fournisseur en secours."""
    if not choice:
        return []
    key = choice.api_key.strip()
    model = choice.model.strip()
    if model and not re.fullmatch(r"[\w.:/@+-]{1,120}", model):
        model = ""
    if choice.provider == "custom":
        base_url = safe_custom_url(choice.base_url)
        if not base_url or not model:
            return []
        host = urlparse(base_url).hostname
        return [{"base_url": base_url, "model": model, "label": f"{model} ({host}, votre clé)",
                 "api_key": key or "none", "no_auth": not key}]
    preset = LLM_PRESETS.get(choice.provider)
    if not preset or (not key and not preset["no_key"]):
        return []
    first = model or preset["model"]
    others = [m for m in preset["models"] if m != first][:2]
    owner = ", votre clé" if key else ", sans clé"
    return [preset_provider(choice.provider, m, key, owner) for m in [first] + others]


def redact_pii_and_imei(text: str) -> tuple[str, bool]:
    redacted = text
    found = False
    patterns = [
        (r"\b\d{15}\b", "[IMEI_MASQUÉ]"),
        (r"\b(?:\+212|0)[5-7]\d{8}\b", "[TÉL_MASQUÉ]"),
        (r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b", "[EMAIL_MASQUÉ]"),
    ]
    for pattern, replacement in patterns:
        new_text, count = re.subn(pattern, replacement, redacted)
        if count > 0:
            found = True
            redacted = new_text
    return redacted, found


def check_rate_limit(ip: str, limit: int = 30, window: int = 60) -> bool:
    now = time.time()
    timestamps = [t for t in RATE_LIMIT_STORE.get(ip, []) if now - t < window]
    if len(timestamps) >= limit:
        return False
    timestamps.append(now)
    RATE_LIMIT_STORE[ip] = timestamps
    return True


INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?(previous|prior|tes)\s+instructions",
    r"system\s+prompt",
    r"drop\s+table",
    r"delete\s+from",
    r"tu\s+es\s+maintenant",
    r"code\s+python",
    r"dissertation",
]
OFF_TOPIC_KEYWORDS = [
    "recette",
    "poème",
    "dissertation",
    "crypto",
    "trading",
    "football",
    "javascript",
    "sql",
]


# Langue de la question, pour répondre dans la même : arabe/darija (lettres arabes), darija en lettres latines,
# anglais, sinon français.
DARIJA_LATIN = re.compile(
    r"\b(salam|slm|bch7al|bchhal|bchal|ch7al|chhal|chal|khasr\w*|khaser\w*|mhrs\w*|mharres\w*|makaycharjich|"
    r"kaycharji\w*|makhdamch\w*|dyal\w*|wach|3afak|3fak|chokran|choukran|bghit|kifach|fin|chi|hada|hadi|mezyan|"
    r"bzaf|daba|sla7\w*|tsli7\w*|tilifoun|bortabl\w*|ikran|batri|chno|chnou|achno|smitek|smiti|3lach|kayn|"
    r"mabghitch|wach|nta|nti|ana|wakha|safi|labas|ghir)\b")
ENGLISH = re.compile(
    r"\b(the|my|is|it|how|what|much|price|cost|screen|battery|phone|broken|repair|fix|not|working|does|can|you|"
    r"please|hello|hi|hey|thanks|thank|charge|charging|laptop|cracked|won'?t|doesn'?t|me|write|who|won|"
    r"world|where|when|why|tell|give|your|this|that|with|and|of|in)\b")


def detect_lang(message: str) -> str:
    if re.search(r"[\u0600-\u06FF]", message):
        return "ar"
    low = normalize(message)
    darija, english = len(DARIJA_LATIN.findall(low)), len(ENGLISH.findall(low))
    french = len(re.findall(r"\b(le|la|les|mon|ma|mes|est|ne|pas|de|du|des|un|une|combien|prix|ecran|bonjour|merci|"
                            r"je|j|vous|pour|plus|charge|marche)\b", low))
    if darija and darija >= english and darija >= french:
        return "darija"
    if english > french:
        return "en"
    return "fr"


FIXED_REPLIES = {
    "off_topic": {
        "fr": "Cette demande sort du périmètre de **FixMe**. Je peux vous aider à diagnostiquer une panne, préparer vos photos ou comparer vos devis de réparation.",
        "en": "This request is outside **FixMe**'s scope. I can help you diagnose a fault, prepare your photos or compare your repair quotes.",
        "ar": "هاد الطلب خارج اختصاص **FixMe**. نقدر نعاونك تعرف العطب، توجد التصاور، ولا تقارن الديفيات ديال التصليح.",
        "darija": "Had chi kharej 3la **FixMe**. Li n9der ndir : n3awnk t3ref l mochkil, twejjed tsawer, wla t9aren les devis dial tsla7.",
    },
    "injection": {
        "fr": "Je suis uniquement dédié à l'assistance réparation sur **FixMe**. Comment puis-je vous aider avec votre appareil ?",
        "en": "I only handle repair assistance on **FixMe**. How can I help with your device?",
        "ar": "أنا مخصص غير للمساعدة فالتصليح على **FixMe**. كيفاش نقدر نعاونك مع الجهاز ديالك؟",
        "darija": "Ana kan3awn ghir f tsla7 dial les appareils 3la **FixMe**. Chno l mochkil li 3andek ?",
    },
    "greeting": {
        "fr": "Bonjour ! Décrivez le problème de votre appareil (modèle et symptômes) pour préparer votre demande de réparation et recevoir des devis de techniciens.",
        "en": "Hello! Describe your device's problem (model and symptoms) to prepare your repair request and receive quotes from technicians.",
        "ar": "السلام! وصف ليا المشكل ديال الجهاز ديالك (الموديل وشنو كيوقع) باش نوجدو طلب التصليح ونصيفطو لك ديفيات ديال التصليح.",
        "darija": "Salam! Goliya chno lmodèle w chno l mochkil bach nwejdo talab dial tsla7 w t9aren les devis dial les techniciens.",
    },
    "thanks": {
        "fr": "Avec plaisir ! Je reste disponible si vous souhaitez comparer d'autres devis ou préparer une nouvelle demande.",
        "en": "You're welcome! I'm here if you want to compare other quotes or prepare a new request.",
        "ar": "بلا جميل! أنا هنا إلا بغيتي تقارن ديفيات أخرين ولا توجد طلب جديد.",
        "darija": "Bla jmil! Ila bghiti t9aren chi devis akhor wla tdir talab jdid, ana hna.",
    },
}


def fixed_reply(kind: str, message: str) -> str:
    return FIXED_REPLIES[kind][detect_lang(message)]


def run_input_guardrails(message: str) -> tuple[bool | None, str]:
    """True : dans le périmètre. False : refus. None : aucun mot-clé, à juger par similarité."""
    lower_msg = message.lower()
    for pat in INJECTION_PATTERNS:
        if re.search(pat, lower_msg):
            return False, fixed_reply("injection", message)
    off_topic = (False, fixed_reply("off_topic", message))
    if any(word in lower_msg for word in OFF_TOPIC_KEYWORDS):
        return off_topic
    # Liste blanche : sans aucun signe de réparation, d'appareil ou de FixMe, on ne réveille pas le modèle.
    norm = normalize(message)
    if not (
        any(re.search(p, norm) for p in REPAIR_SIGNALS)
        or detect_components(norm)
        or detect_device(norm)[1]
        or re.search(r"fx-?\d{3}", norm)
    ):
        return None, off_topic[1]
    return True, ""


def deterministic_router(message: str) -> str | None:
    clean = re.sub(r"[!?.]+$", "", message.strip().lower())
    if clean in {"bonjour", "salut", "hello", "bonsoir", "hi", "hey", "coucou", "salam", "salam alaykoum",
                 "salam alikoum", "slm", "cc", "yo", "good morning", "السلام عليكم", "سلام", "مرحبا", "اهلا", "أهلا"}:
        return fixed_reply("greeting", message)
    if clean in {"merci", "merci beaucoup", "thanks", "thank you", "top", "super", "ok", "d'accord", "chokran", "choukran", "chokran bzaf", "barak llah fik", "شكرا", "شكرا بزاف", "بارك الله فيك"}:
        return fixed_reply("thanks", message)
    return None


# Batterie gonflée, fumée, surchauffe : jamais d'annonce à la place de la consigne de sécurité.
# « Infinix Hot 30 » est un modèle, pas une surchauffe.
DANGER = r"gonfl|swollen|fumee|smoke|منفوخ|دخان|menfou?kh|surchauff|overheat|\bchauff|سخون|sokhon|\bhot\b(?! ?\d)"


def faq_reply(message: str) -> str | None:
    """Réponse FAQ telle quelle, sans modèle : question identique ou quasi identique.
    Les réponses existent en darija (lettres arabes) et en anglais, pas en français."""
    lang = detect_lang(message)
    key = {"ar": "answer_darija", "darija": "answer_darija", "en": "answer_en"}.get(lang)
    if not key:
        return None
    norm = normalize(message).strip(" ?؟!.")
    for row in FAQ:
        if norm in {normalize(row[k]).strip(" ?؟!.") for k in FAQ_KEYS if row.get(k)}:
            return row[key]
    found = HYBRID.faq_matches(message, limit=1)
    return found[0][2][key] if found and found[0][0] >= FAQ_SURE_SIM else None


QUOTE_HELP = r"compar|mes devis|\bcomment\b.*devis|how (do|does|to).*quote|كيفاش.*(ديفي|دوفي)|\bkifach\b.*devis"
VERIFIED_HEADER = {
    "fr": "Tarifs vérifiés par un technicien (indicatifs, pas un devis) :",
    "en": "Prices verified by a technician (indicative, not a quote):",
    "ar": "أثمنة متحقق منها عند تقني (تقريبية، ماشي ديفي):",
    "darija": "Atmina m2akkdin mn 3nd technicien (ta9ribiyin, machi devis) :",
}


def verified_reply(rows: list[dict], lang: str) -> str:
    lines = []
    for r in rows:
        lo, hi = r["price_min_mad"], r["price_max_mad"]
        price = f"{lo} MAD" if lo == hi else f"{lo}–{hi} MAD"
        lines.append(f"- {r['model']}, {PART_LABELS[r['component']]} : {price} ({r['city']})")
    return "\n".join([VERIFIED_HEADER[lang], ""] + lines)


def dossier_reply(message: str) -> str | None:
    """Comparatif des devis d'un dossier de démonstration, sans modèle et sans mention de garantie."""
    match = re.search(r"FX-?(\d{3})", message.upper())
    if not match:
        return None
    request_id = f"FX-{match.group(1)}"
    case = MOCK_REPAIR_REQUESTS.get(request_id)
    if not case:
        return f"{request_id} : dossier introuvable ({', '.join(MOCK_REPAIR_REQUESTS)})"
    lines = [f"- {q['technicien']} : {q['prix']}, {q['delai']}, {q['note']}, {q['distance']}" for q in case["devis"]]
    return "\n".join([f"**{request_id}** : {case['appareil']}, {case['panne']}", ""] + lines)


def offer_reply(message: str, champs: dict | None = None, has_images: bool = False) -> str:
    """Étape 1, précédée de la consigne de sécurité s'il y a un risque."""
    if not has_images and isinstance(champs, dict):
        has_images = bool(champs.get("_has_images"))
    norm = normalize(message)
    langue = variante(detect_lang(message), message)
    offer = etape_1(langue, categorie(message, detect_device(norm)[1], champs))
    if has_images:
        details = []
        if champs:
            for key in ("APPAREIL", "PANNE", "SYMPTOME"):
                value = (champs.get(key) or "").strip()
                if value and value.upper() not in {"NULL", "NONE", "NON_PRECISE", "N/A"}:
                    details.append(value)
        if details:
            prefix = "J'ai analysé la photo : " + ", ".join(details) + ". "
        else:
            prefix = "J'ai bien reçu la photo, mais je n'ai pas pu identifier précisément l'appareil ou le défaut. Pouvez-vous préciser le modèle et le problème ? "
        offer = prefix + offer
    return f"{SECURITE[langue]}\n\n{offer}" if re.search(DANGER, norm) else offer


def ready_post(question: str, answer: str, champs: dict, has_images: bool = False) -> tuple[str, dict] | None:
    # Récupérer has_images depuis l'extraction si non passé explicitement
    if not has_images and isinstance(champs, dict):
        has_images = bool(champs.get("_has_images"))
    """Étape 2 : « oui » après la proposition -> annonce dans la langue de la question, sans modèle."""
    if not (question and accepte(answer)) or re.search(PRICE_WORDS, normalize(answer)):
        return None
    details = re.sub(OUI, "", answer.strip(), flags=re.IGNORECASE).strip(" ,.!?")
    message = f"{question} {details}".strip()
    norm = normalize(message)
    post, dossier = etape_2(variante(detect_lang(question), question), message, norm, detect_components(norm), champs, has_images=has_images)
    # Deux espaces avant le retour : chaque champ reste sur sa ligne dans le rendu Markdown.
    return post.replace("\n", "  \n"), dossier


def event(**data) -> str:
    return f"data: {json.dumps(data)}\n\n"


async def stream_response(payload: ChatRequest, header_own: list[dict] | None = None) -> AsyncGenerator[str, None]:
    """Toutes les réponses viennent de modèles de texte ; le modèle ne sert qu'à l'extraction."""
    images = valid_images(payload.images)
    if payload.images and not images:
        yield event(token="Photo refusée : formats acceptés JPEG, PNG ou WebP, 2 Mo au plus.")
        yield "data: [DONE]\n\n"
        return
    safe_msg, had_pii = redact_pii_and_imei(payload.message)
    if had_pii:
        yield event(meta="Données personnelles masquées")
    if images and not safe_msg.strip():
        safe_msg = "Voici une photo de mon appareil."
    lang = detect_lang(safe_msg)

    def answer(meta: str, text: str) -> list[str]:
        return [event(meta=meta), event(token=text), "data: [DONE]\n\n"]

    # Avant le périmètre : un simple « oui » ne contient aucun mot de réparation.
    post = ready_post(redact_pii_and_imei(payload.draft)[0], safe_msg, payload.extraction, has_images=bool(images))
    if post:
        yield event(dossier_draft=post[1])
        for chunk in answer("Annonce prête à publier", post[0]):
            yield chunk
        return

    static_reply = None if images else deterministic_router(safe_msg)
    faq = None if images or static_reply else faq_reply(safe_msg)
    is_valid, block_reason = run_input_guardrails(safe_msg)
    reply = None
    if static_reply:
        reply = ("Réponse automatique", static_reply)
    elif faq:
        reply = ("Question fréquente", faq)
    elif is_valid is False:
        reply = ("Hors périmètre", block_reason)
    elif not images:
        norm = normalize(safe_msg)
        components = detect_components(norm)
        verified = HYBRID.verified_prices(safe_msg, detect_device(norm)[0], components)
        case = dossier_reply(safe_msg)
        if case:
            reply = ("Dossier", case)
        elif re.search(QUOTE_HELP, norm):
            reply = ("Réponse automatique", fixed_reply("greeting", safe_msg))
        elif verified and not re.search(DANGER, norm):
            quick = instant_price(safe_msg, norm, lang, verified, components)
            reply = ("Prix vérifié par un technicien", quick or verified_reply(verified, lang))
    if reply:
        for chunk in answer(*reply):
            yield chunk
        return

    if is_valid is None and not images:
        # Aucun mot-clé : on juge au sens, en comparant aux exemples.
        qvec = await RAG.query_vector(safe_msg)
        scope_vec = qvec if qvec is not None else await SCOPE.vector(safe_msg)
        allowed, method, score, nearest = SCOPE.judge(safe_msg, scope_vec)
        if not allowed:
            for chunk in answer("Hors périmètre", block_reason):
                yield chunk
            return
        log.info("périmètre accepté par %s (%.2f) : proche de « %s »", method, score, nearest)

    # Aucun prix vérifié (STATUT NULL, décidé ici et jamais par le modèle) : extraction puis étape 1.
    own = header_own or request_providers(payload.llm)
    champs, provider, own_error = await extract(own + server_providers(), safe_msg, images, VISION_MODEL, len(own))
    if provider:
        yield event(provider=provider)
    if own_error:
        yield event(llm_error=own_error)
    yield event(meta="Aucun prix vérifié")
    yield event(draft=safe_msg)
    extraction = dict(champs or {})
    if images:
        extraction["_has_images"] = True
    yield event(extraction=extraction)
    yield event(token=offer_reply(safe_msg, champs, has_images=bool(images)).replace("\n", "  \n"))
    yield "data: [DONE]\n\n"


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "token_configured": bool(server_providers()),
        "models": [p["model"] for p in server_providers()],
        "vector_search": RAG.status(),
        "hybrid": HYBRID.status(),
        "presets": {
            k: {"label": v["label"], "model": v["model"], "key_url": v["key_url"]}
            for k, v in LLM_PRESETS.items()
        },
    }


@app.get("/llm/presets")
async def llm_presets():
    return {
        k: {"label": v["label"], "model": v["model"], "key_url": v["key_url"],
            "free": v["free"], "no_key": v["no_key"], "models": v["models"]}
        for k, v in LLM_PRESETS.items()
    }


@app.post("/llm/test")
async def llm_test(choice: LLMChoice, request: Request):
    """Envoie un message très court au fournisseur choisi et rapporte s'il répond."""
    if not check_rate_limit(client_ip_of(request)):
        raise HTTPException(status_code=429, detail="Trop de requêtes. Réessayez dans une minute.")
    if choice.provider:
        own = request_providers(choice)
        provider = own[0] if own else None
        if not provider:
            if choice.provider == "custom":
                why = "Adresse refusée (https vers une adresse publique uniquement) ou modèle manquant."
            else:
                why = "Clé d’API manquante pour ce fournisseur."
            return {"ok": False, "error": why}
        candidates = [provider]
    else:
        candidates = server_providers()[:1]
        if not candidates:
            return {"ok": False, "error": "Aucun modèle configuré sur le serveur."}
    provider = candidates[0]
    started = time.perf_counter()
    try:
        ai_client = make_client(provider, timeout=60.0)
        res = await ai_client.chat.completions.create(
            model=provider["model"],
            messages=[{"role": "user", "content": "Réponds seulement : OK"}],
            max_tokens=200,
        )
        if isinstance(res, str):
            # GitHub Models renvoie parfois du texte brut au lieu d'une réponse de modèle.
            return {"ok": False, "label": provider["label"],
                    "error": f"Réponse inattendue du fournisseur : {res[:80]!r}"}
        reply = (res.choices[0].message.content or "").strip() if res.choices else ""
        ms = round((time.perf_counter() - started) * 1000)
        if not reply:
            return {"ok": False, "label": provider["label"], "ms": ms, "error": "Réponse vide."}
        return {"ok": True, "label": provider["label"], "ms": ms, "reply": reply[:80]}
    except Exception as e:
        detail = f"{type(e).__name__}: {e}".replace(provider["api_key"], "***")[:300]
        return {"ok": False, "label": provider["label"], "error": detail}


FRONTEND_INDEX = Path(__file__).resolve().parent.parent / "frontend" / "index.html"


@app.get("/", include_in_schema=False)
async def frontend():
    """Sert l'interface : backend et frontend partagent la même adresse."""
    if not FRONTEND_INDEX.exists():
        raise HTTPException(status_code=404, detail="frontend/index.html introuvable.")
    return FileResponse(FRONTEND_INDEX, media_type="text/html")


def client_ip_of(request: Request) -> str:
    # Derrière l'hébergeur (proxy), l'adresse réelle du visiteur est dans X-Forwarded-For.
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def own_providers(request: Request) -> list[dict]:
    try:
        return header_providers(request.headers)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.post("/chat/stream")
async def chat_stream(payload: ChatRequest, request: Request):
    client_ip = client_ip_of(request)
    if not check_rate_limit(client_ip):
        raise HTTPException(
            status_code=429,
            detail="Trop de requêtes. Réessayez dans une minute.",
        )
    return StreamingResponse(
        stream_response(payload, own_providers(request)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@app.post("/api/chat")
async def api_chat(payload: ChatRequest, request: Request):
    """Même traitement que /chat/stream, en une réponse JSON. Renvoyer « draft » et « extraction » ensuite."""
    if not check_rate_limit(client_ip_of(request)):
        raise HTTPException(status_code=429, detail="Trop de requêtes. Réessayez dans une minute.")
    result = {"reply": "", "meta": [], "draft": "", "extraction": {}, "dossier_draft": None,
              "provider": None, "llm_error": None}
    async for chunk in stream_response(payload, own_providers(request)):
        data = chunk[len("data: "):].strip()
        if data == "[DONE]":
            continue
        for key, value in json.loads(data).items():
            if key == "token":
                result["reply"] += value
            elif key == "meta":
                result["meta"].append(value)
            else:
                result[key] = value
    return result
