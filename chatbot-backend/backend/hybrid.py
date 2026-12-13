"""Recherche hybride FixMe : vecteurs + Elasticsearch, avec garde-fous sur les prix.

- Prix vérifiés par un technicien : encodés en vecteurs (multilingual-e5-small, en local, sans API).
- Autres données (prix des boutiques, pannes connues) : index Elasticsearch (BM25).
- Fusion des classements par rang réciproque (RRF).
- Garde-fous : un prix vérifié n'est cité que pour le bon modèle ET la bonne pièce ;
  les montants de la réponse sont contrôlés contre ceux fournis au modèle.

Tout est optionnel : sans Elasticsearch ou sans le modèle d'embeddings, le chat continue.
"""
import json
import logging
import math
import os
import re
from pathlib import Path

import httpx

from prices import detect_brand

log = logging.getLogger("fixme.hybrid")

VERIFIED_PATH = Path(__file__).parent / "data" / "repair_prices_verified.jsonl"
EMBED_MODEL = "intfloat/multilingual-e5-small"
GLOSSARY_PATH = Path(__file__).parent / "data" / "glossary_darija.jsonl"
GLOSSARY_MIN_SIM = 0.86
FAQ_PATH = Path(__file__).parent / "data" / "faq_darija.jsonl"
# Une réponse de référence demande des mots communs ET un sens proche (seuils réglés sur les tests).
FAQ_MIN_LEX = 3.5
FAQ_MIN_SIM = 0.82
FAQ_SURE_SIM = 0.93
FAQ_KEYS = ("question_darija", "question_en", "question_fr", "question_latin")
DIALOGUES_PATH = Path(__file__).parent / "data" / "dialogues_darija.jsonl"
ES_URL = os.getenv("ELASTIC_URL", "http://127.0.0.1:9200").rstrip("/")
# Base pgvector locale (docker-compose.yml) ; sans elle les vecteurs restent en mémoire.
PGVECTOR_URL = os.getenv("PGVECTOR_URL", "postgresql://postgres@127.0.0.1:5433/fixme")
# Seuil cosinus (e5 donne des scores hauts) : utilisé seulement quand aucune pièce n'est reconnue par mot-clé.
VECTOR_MIN_SIM = 0.84

# Pièces des prix vérifiés (texte déjà normalisé : minuscules, sans accents, alias arabes ajoutés).
PART_PATTERNS = {
    "microphone": r"\bmic(ro|rophone)?\b|ميكرو",
    "screen": r"\becran\b|\baffich\w*|\bl?a?ff?ich(o|ou)r\b|\bscreen\b|\bdisplay\b|\bikran\b|شاشة",
    "charging_port": r"\bcharg(?!eur)\w*|\bcharj\w*|\bconnecteur\b|شارج|شحن",
    "battery": r"\bbatter\w*|\bbatr\w*|باطري|بطارية",
    "motherboard": r"\bcircuit\b|\bcarte ?mere\b|\bmotherboard\b|\bprocess(eur|or)\b|\bcpu\b|سيركوي|بروسيسور",
}
PART_LABELS = {"microphone": "micro", "screen": "écran / afficheur", "charging_port": "connecteur de charge",
               "battery": "batterie", "motherboard": "circuit / carte mère / processeur"}
# Le modèle doit être exactement celui-là : « 13 Pro Max » n'est pas « 13 Pro », « S22 Ultra » n'est pas « S22 ».
MODEL_PATTERNS = {
    "iPhone 15 Pro": r"(?<!\w)15 ?pro(?! ?max)(?!\w)",
    "iPhone 13 Pro": r"(?<!\w)13 ?pro(?! ?max)(?!\w)",
    "iPhone 16 Plus": r"(?<!\w)16 ?(plus(?!\w)|\+)",
    "iPhone 12": r"(?<!\w)(iphone ?12(?! ?(pro|mini|max|plus))|12 normal)(?!\w)",
    "Galaxy S22": r"(?<!\w)s ?22(?! ?(ultra|plus|fe)(?!\w))(?! ?\+)(?!\w)",
    "Galaxy A16": r"(?<!\w)a ?16(?!\w)",
    "Mi 14": r"(?<!\w)(xiaomi|mi) ?14(?! ?(pro|ultra|lite)(?!\w))(?!\w)",
}
PRICE_WORDS = r"\bprix\b|\bcombien\b|\bprice\b|\bhow much\b|\bcost\w*\b|\btarifs?\b|\bdevis\b|\bmad\b|\bdh\b|\bbch ?7?h?al\b|\bchhal\b|\btaman\b|\bthaman\b|بشحال|شحال|ثمن|تمن|سعر|اسعار|تكلف|\bبكم\b"


def rrf(*rankings: list, k: int = 60) -> list:
    """Fusion par rang réciproque de plusieurs listes d'identifiants."""
    score: dict = {}
    for ranking in rankings:
        for rank, key in enumerate(ranking):
            score[key] = score.get(key, 0.0) + 1.0 / (k + rank + 1)
    return sorted(score, key=score.get, reverse=True)


def _read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


GLOSSARY = _read_jsonl(GLOSSARY_PATH)
FAQ = _read_jsonl(FAQ_PATH)
DIALOGUES = _read_jsonl(DIALOGUES_PATH)
HAGGLE_WORDS = r"\bn[a9]q?ess?\b|\bn9es\b|\bghali\w*|\bremise\b|moins cher|\bdiscount\b|cheaper|نقص|غالي|بزاف عليا|رخص|صاوب معا"
_STOP = set("""a ai au aux avec ce ces de des du elle en est et il je la le les ma mais mon ne pas plus pour que
qui sa se si son sur un une vous the and is are do does my it of on or in to can how what when with but not
wach chno kifach fin ana dyal dyali ghir bla walakin mais lia liya had hada hadi wla ila
كيفاش شنو واش فين ديال ديالي ديالو ديالها غير ولا إلا ولكن هاد هادا ليا ليك لينا شي فيها بيه فيه مع على من بزاف
راه كان كاين كاينة نقدر تقدر ندير دير نعرف باش علاش ملي حتى يا أنا""".split())
_PROMISES = [(r"الكارونتي ديال السيمانة", "الكارونتي ديال [المدة]"), (r"الدياكنوستيك فابور", "الدياكنوستيك [الثمن]")]


def mask(text: str) -> str:
    """Retire montants, durées et gratuité : un exemple de dialogue n'est pas un tarif."""
    for pattern, repl in _PROMISES:
        text = re.sub(pattern, repl, text)
    text = re.sub(r"\d+(\s*(?:-|و|حتى)\s*\d+)?(?=\s*(?:درهم|دقيقة))", "[..]", text)
    return re.sub(r"واحد الساعة", "[المدة]", text)


PART_DARIJA = {"microphone": "الميكرو", "screen": "لافيشور", "charging_port": "الكونيكتور ديال الشارج",
               "battery": "الباتري", "motherboard": "السيركوي فالكارط مير"}


def adapted_dialogue(rows: list[dict]) -> str:
    """Conversation d'atelier réécrite avec les seuls prix vérifiés par un technicien."""
    turns = []
    for r in rows:
        lo, hi = r["price_min_mad"], r["price_max_mad"]
        price = f"{lo} درهم" if lo == hi else f"ما بين {lo} و {hi} درهم"
        part = PART_DARIJA[r["component"]]
        turns.append(f"- Client : خويا، شحال كيتقام {part} ديال {r['model']}؟\n"
                     f"- Technicien : {part} ديال {r['model']} كيطيح بـ {price}. هادا ثمن تقريبي، "
                     "المعلم كيأكدو ليك ملي يشوف الجهاز.")
    return ("\n[EXEMPLE DE RÉPONSE D'ATELIER en darija, avec le prix vérifié. Tu ne négocies pas et tu n'inventes "
            "ni remise, ni garantie, ni délai, ni diagnostic gratuit]:\n" + "\n".join(turns))


_INSTANT = {
    "ar": ("ثمن {part} ديال **{model}** هو **{price}** فكازا، وهاد الثمن متحقق منو من عند تقني.\n\n"
           "هادا ثمن تقريبي ماشي ديفي: التقني كيأكدو ملي يشوف الجهاز. صيفط لينا تصويرة ديال الجهاز كامل "
           "وتصويرة قريبة من البلاصة اللي فيها المشكل.", PART_DARIJA),
    "darija": ("Taman dial {part} dial **{model}** f Casa howa **{price}**, m2akked mn 3end technicien.\n\n"
               "Ghir ta9ribi, machi devis : technicien kay2ekdo mli ychouf l'appareil. Sift lina tswira dial "
               "l'appareil kamel w tswira 9riba dial blassa li fiha l mochkil.",
               {"microphone": "l micro", "screen": "l'écran", "charging_port": "port de charge",
                "battery": "la batterie", "motherboard": "la carte mère"}),
    "fr": ("Pour {part} de votre **{model}** : **{price}** à Casablanca, prix vérifié par un technicien.\n\n"
           "C'est un ordre de grandeur, pas un devis : le technicien le confirme après avoir vu l'appareil. "
           "Envoyez une photo de l'appareil entier et une photo rapprochée du problème.",
           {"microphone": "le micro", "screen": "l'écran", "charging_port": "le connecteur de charge",
            "battery": "la batterie", "motherboard": "la carte mère / le circuit"}),
    "en": ("For the {part} on your **{model}**: **{price}** in Casablanca, price verified by a technician.\n\n"
           "This is an estimate, not a quote: the technician confirms it after seeing the device. "
           "Send one photo of the whole device and one close-up of the problem.",
           {"microphone": "microphone", "screen": "screen", "charging_port": "charging port",
            "battery": "battery", "motherboard": "motherboard / circuit"}),
}


# Nom de la pièce ici -> noms des composants détectés par app.py.
_APP_PARTS = {"screen": {"display"}, "charging_port": {"charging"}, "battery": {"battery"},
              "microphone": {"audio"}, "motherboard": set()}


def instant_price(message: str, norm: str, lang: str, verified: list[dict], components: set[str]) -> str | None:
    """Réponse immédiate, sans modèle, à une question de prix simple couverte par UN prix vérifié.
    Tout le reste (marchandage, plusieurs pièces, récit d'une panne) repart vers le modèle."""
    if len(verified) != 1 or len(message) > 100 or not re.search(PRICE_WORDS, norm) or re.search(HAGGLE_WORDS, norm):
        return None
    row = verified[0]
    if not re.search(PART_PATTERNS[row["component"]], norm) or components - _APP_PARTS[row["component"]]:
        return None
    lo, hi = row["price_min_mad"], row["price_max_mad"]
    price = f"{lo} MAD" if lo == hi else f"{lo}–{hi} MAD"
    text, parts = _INSTANT[lang]
    return text.format(part=parts[row["component"]], model=row["model"], price=price)


def _stem(word: str) -> str:
    """Variantes courantes en darija : préfixes « فال، وال، بال، ال », hamza finale, « تيليفون »."""
    word = re.sub(r"^(?:وال|فال|بال|ال)(?=..)", "", word).rstrip("ء")
    return re.sub(r"^تيلي?فون", "تليفون", word)


def tokens(norm: str) -> set[str]:
    words = re.findall(r"[a-z0-9\u0621-\u064A]{2,}", norm)
    return {_stem(w) for w in words if w not in _STOP}


class Lexical:
    """Mots communs pondérés par leur rareté : recherche par mots-clés sans Elasticsearch."""

    def __init__(self, texts: list[str]) -> None:
        self.docs = [tokens(t) for t in texts]
        df: dict[str, int] = {}
        for doc in self.docs:
            for w in doc:
                df[w] = df.get(w, 0) + 1
        self.idf = {w: math.log(1 + len(self.docs) / n) for w, n in df.items()}

    def scores(self, norm: str) -> list[float]:
        query = tokens(norm)
        return [sum(self.idf[w] for w in query & doc) for doc in self.docs]


def _word(term: str) -> str:
    """Mot arabe entier, avec ses préfixes courants (و ف ب ل ال لا د دال)."""
    stem = term[2:] if term.startswith("ال") and len(term) > 4 else term
    return rf"(?<![\u0600-\u06FF])[وفبد]?(?:دال|لل|ال|لا|ل)?{re.escape(stem)}(?![\u0600-\u06FF])"


# Formes longues d'abord (« بيسي بورطابل » avant « بيسي ») ; à forme égale, le premier sens gagne.
_TERMS = sorted(((form, i) for i, row in enumerate(GLOSSARY) for form in row["darija"]),
                key=lambda t: -len(t[0]))
_SEEN: set = set()
GLOSSARY_PATTERNS = [(re.compile(_word(f)), i) for f, i in _TERMS if not (f in _SEEN or _SEEN.add(f))]


def glossary_matches(text: str) -> list[tuple[str, int]]:
    """(texte sans les mots reconnus, indices des entrées trouvées)."""
    found: list[int] = []
    for pattern, i in GLOSSARY_PATTERNS:
        text, n = pattern.subn(" ", text)
        if n and i not in found:
            found.append(i)
    return found


def glossary_aliases(text: str) -> str:
    """Équivalents français des mots darija du texte."""
    return " ".join(GLOSSARY[i]["fr"] for i in glossary_matches(text))


def glossary_text(row: dict) -> str:
    return f"{' / '.join(row['darija'])} = {row['fr']} = {row['en']}"


def faq_text(row: dict) -> str:
    return " ".join([*(row[k] for k in FAQ_KEYS), *row["keywords"]])


def dialogue_text(row: dict) -> str:
    client = " ".join(f"{t['text_darija']} {t['text_en']}" for t in row["turns"] if t["speaker"] == "client")
    return f"{row['scenario']} {row['device']} {client}"


def doc_text(row: dict) -> str:
    part = row["component"]
    words = {"microphone": "micro microphone ميكرو", "screen": "écran afficheur screen الشاشة",
             "charging_port": "charge connecteur charging port الشارجور", "battery": "batterie battery الباطري",
             "motherboard": "circuit carte mère processeur motherboard processor البروسيسور"}[part]
    return (f"{row['brand']} {row['model']} · {words} · réparation à {row['city']} · prix vérifié par un technicien "
            f"{row['price_min_mad']}–{row['price_max_mad']} MAD · {row['original_label']}")


class Elastic:
    """Client REST minimal (pas de dépendance en plus)."""

    def __init__(self, url: str) -> None:
        self.http = httpx.Client(base_url=url, timeout=3.0)
        self.ready = False
        self.error = ""

    def recreate(self, index: str, mappings: dict, docs: list[tuple[str, dict]]) -> None:
        # Recréer un index prend parfois plus de 3 s (délai des recherches) : délai large au démarrage.
        self.http.delete(f"/{index}", params={"ignore_unavailable": "true"}, timeout=60.0).raise_for_status()
        self.http.put(f"/{index}", json={"mappings": mappings}, timeout=60.0).raise_for_status()
        if not docs:
            return
        body = "".join(json.dumps({"index": {"_id": i}}) + "\n" + json.dumps(d, ensure_ascii=False) + "\n"
                       for i, d in docs)
        r = self.http.post(f"/{index}/_bulk", params={"refresh": "true"}, content=body.encode("utf-8"),
                           headers={"Content-Type": "application/x-ndjson"}, timeout=60.0)
        r.raise_for_status()
        if r.json().get("errors"):
            raise RuntimeError(f"indexation partielle de {index}")

    def search(self, index: str, body: dict) -> list[dict]:
        r = self.http.post(f"/{index}/_search", json=body)
        r.raise_for_status()
        return r.json()["hits"]["hits"]


class PgVectors:
    """Vecteurs rangés dans PostgreSQL + pgvector (table recréée à chaque démarrage)."""

    def __init__(self, url: str) -> None:
        import psycopg

        self.db = psycopg.connect(url, autocommit=True, connect_timeout=2)

    def store(self, rows: list[tuple[str, int, str, list[float]]]) -> None:
        with self.db.transaction():
            self.db.execute("CREATE EXTENSION IF NOT EXISTS vector")
            self.db.execute("DROP TABLE IF EXISTS fixme_vectors")
            self.db.execute("CREATE TABLE fixme_vectors (kind text, ref int, label text, embedding vector(384), "
                            "PRIMARY KEY (kind, ref))")
            with self.db.cursor() as cur:
                cur.executemany("INSERT INTO fixme_vectors VALUES (%s, %s, %s, %s::vector)",
                                [(k, i, label, json.dumps(v)) for k, i, label, v in rows])

    def similarities(self, kind: str, q: list[float]) -> list[float]:
        """Similarité cosinus de chaque ligne, dans l'ordre des données."""
        found = self.db.execute("SELECT 1 - (embedding <=> %s::vector) FROM fixme_vectors WHERE kind = %s ORDER BY ref",
                                (json.dumps(q), kind)).fetchall()
        return [float(r[0]) for r in found]


class Hybrid:
    def __init__(self, normalize) -> None:
        self.normalize = normalize
        self.verified = []
        if VERIFIED_PATH.exists():
            self.verified = [json.loads(x) for x in VERIFIED_PATH.read_text(encoding="utf-8").splitlines() if x.strip()]
        self.model = None
        self.vectors = None
        self.glossary_vectors = None
        self.faq_vectors = None
        self.pg = None
        self.es = Elastic(ES_URL)
        self.faq_lex = Lexical([normalize(faq_text(r)) for r in FAQ])
        self.dialogue_lex = Lexical([normalize(dialogue_text(r)) for r in DIALOGUES])

    # ---------- démarrage ----------

    def start(self, price_rows: list[dict], issues: list[dict]) -> None:
        try:
            from sentence_transformers import SentenceTransformer

            # local_files_only : aucun téléchargement ; sans le modèle en cache, pas de vecteurs.
            model = SentenceTransformer(EMBED_MODEL, local_files_only=True)

            def encode(texts: list[str]):
                return model.encode([f"passage: {t}" for t in texts], normalize_embeddings=True)

            self.vectors = encode([doc_text(r) for r in self.verified])
            self.glossary_vectors = encode([glossary_text(r) for r in GLOSSARY])
            # Une entrée par langue : une question courte ressemble mieux à une seule phrase.
            self.faq_vectors = encode([r[k] for r in FAQ for k in FAQ_KEYS])
            self.model = model  # en dernier : les requêtes arrivées pendant le calcul l'ignorent
        except Exception as e:
            self.model = self.vectors = self.glossary_vectors = self.faq_vectors = None
            log.warning("vecteurs désactivés : %s", type(e).__name__)
        if self.model is not None:
            try:
                pg = PgVectors(PGVECTOR_URL)
                pg.store(self._vector_rows())
                self.pg = pg
            except Exception as e:
                log.warning("pgvector indisponible (%s) : vecteurs en mémoire", type(e).__name__)
        try:
            self._index(price_rows, issues)
            self.es.ready = True
        except Exception as e:
            self.es.error = type(e).__name__
            log.warning("Elasticsearch indisponible (%s) : recherche par mots-clés locale", self.es.error)

    def _vector_rows(self) -> list[tuple[str, int, str, list[float]]]:
        sets = [("verified", [doc_text(r) for r in self.verified], self.vectors),
                ("glossary", [glossary_text(r) for r in GLOSSARY], self.glossary_vectors),
                ("faq", [r[k] for r in FAQ for k in FAQ_KEYS], self.faq_vectors)]
        return [(kind, i, label, v.tolist()) for kind, labels, vectors in sets
                for i, (label, v) in enumerate(zip(labels, vectors))]

    def _similarities(self, kind: str, vectors, message: str) -> list[float]:
        q = self.model.encode([f"query: {message}"], normalize_embeddings=True)[0]
        if self.pg is not None:
            try:
                return self.pg.similarities(kind, q.tolist())
            except Exception as e:
                log.warning("pgvector : %s, vecteurs en mémoire", type(e).__name__)
        return [float(x) for x in vectors @ q]

    def _index(self, price_rows: list[dict], issues: list[dict]) -> None:
        props = {"text": {"type": "text"}}
        if self.vectors is not None:
            props["vector"] = {"type": "dense_vector", "dims": int(self.vectors.shape[1]),
                               "index": True, "similarity": "cosine"}
        docs = []
        for i, row in enumerate(self.verified):
            doc = {"text": doc_text(row)}
            if self.vectors is not None:
                doc["vector"] = self.vectors[i].tolist()
            docs.append((str(i), doc))
        self.es.recreate("fixme_verified", {"properties": props}, docs)
        gprops = {"text": {"type": "text"}}
        if self.glossary_vectors is not None:
            gprops["vector"] = {"type": "dense_vector", "dims": int(self.glossary_vectors.shape[1]),
                                "index": True, "similarity": "cosine"}
        gdocs = []
        for i, row in enumerate(GLOSSARY):
            doc = {"text": glossary_text(row)}
            if self.glossary_vectors is not None:
                doc["vector"] = self.glossary_vectors[i].tolist()
            gdocs.append((str(i), doc))
        self.es.recreate("fixme_glossary", {"properties": gprops}, gdocs)
        self.es.recreate("fixme_faq", {"properties": {"text": {"type": "text"}}},
                         [(str(i), {"text": self.normalize(faq_text(r))}) for i, r in enumerate(FAQ)])
        self.es.recreate("fixme_dialogues", {"properties": {"text": {"type": "text"}}},
                         [(str(i), {"text": self.normalize(dialogue_text(r))}) for i, r in enumerate(DIALOGUES)])
        keyword = {"type": "keyword"}
        self.es.recreate("fixme_prices", {"properties": {"component": keyword, "device_type": keyword}},
                         [(str(i), {"component": r["component"], "device_type": r["device_type"]})
                          for i, r in enumerate(price_rows)])
        self.es.recreate("fixme_issues", {"properties": {"text": {"type": "text"}, "component": keyword,
                                                         "device_type": keyword}},
                         [(str(i), {"text": f"{r['brand']} {r['model']} {r['component']} {r['symptom']}",
                                    "component": r["component"], "device_type": r["device_type"]})
                          for i, r in enumerate(issues)])

    def status(self) -> dict:
        return {"verified_prices": len(self.verified), "glossary_terms": len(GLOSSARY), "faq": len(FAQ), "dialogues": len(DIALOGUES), "vectors": self.vectors is not None,
                "pgvector": self.pg is not None, "elasticsearch": self.es.ready, "elasticsearch_error": self.es.error or None}

    # ---------- recherche ----------

    def _rank(self, message: str) -> tuple[list[int], dict[int, float]]:
        """Classement hybride des prix vérifiés (vecteurs + BM25) et similarités cosinus."""
        rankings, sims = [], {}
        if self.model is not None:
            sims = dict(enumerate(self._similarities("verified", self.vectors, message)))
            rankings.append(sorted(sims, key=sims.get, reverse=True))
        if self.es.ready:
            try:
                hits = self.es.search("fixme_verified", {"size": 10, "_source": False,
                                                         "query": {"match": {"text": self.normalize(message)}}})
                rankings.append([int(h["_id"]) for h in hits])
            except Exception as e:
                log.warning("BM25 indisponible : %s", type(e).__name__)
        ranked = rrf(*rankings) if rankings else []
        return ranked + [i for i in range(len(self.verified)) if i not in ranked], sims

    def verified_prices(self, message: str, brand: str | None, other_parts: set[str]) -> list[dict]:
        """Prix vérifiés qui passent les garde-fous modèle + pièce. `other_parts` : pièces vues par app.py."""
        norm = self.normalize(message)
        brand = detect_brand(norm) or brand  # connaît aussi realme, honor, etc.
        models = {m for m, p in MODEL_PATTERNS.items() if re.search(p, norm)}
        if not models:
            return []
        parts = {c for c, p in PART_PATTERNS.items() if re.search(p, norm)}
        asks_price = bool(re.search(PRICE_WORDS, norm))
        order, sims = self._rank(message)
        out = []
        for i in order:
            row = self.verified[i]
            if row["model"] not in models or (brand and row["brand"].lower() != brand):
                continue
            if parts:
                if row["component"] not in parts:
                    continue
            elif other_parts or not (asks_price or sims.get(i, 0.0) >= VECTOR_MIN_SIM):
                continue
            out.append(row)
        return out

    def glossary(self, message: str, limit: int = 8) -> str:
        """Termes du lexique utiles à la question : mots exacts, sinon recherche hybride."""
        if not re.search(r"[\u0600-\u06FF]", message):
            return ""
        found = glossary_matches(message)
        if not found and self.model is not None:
            sims = self._similarities("glossary", self.glossary_vectors, message)
            rankings = [sorted(range(len(sims)), key=lambda i: -sims[i])[:10]]
            if self.es.ready:
                try:
                    hits = self.es.search("fixme_glossary", {"size": 10, "_source": False,
                                                             "query": {"match": {"text": message}}})
                    rankings.append([int(h["_id"]) for h in hits])
                except Exception as e:
                    log.warning("lexique Elasticsearch indisponible : %s", type(e).__name__)
            found = [i for i in rrf(*rankings) if sims[i] >= GLOSSARY_MIN_SIM][:3]
        if not found:
            return ""
        return ("\n[LEXIQUE DARIJA DE L'ATELIER, pour comprendre et pour répondre avec les mots du client]:\n"
                + "\n".join(f"- {glossary_text(GLOSSARY[i])}" for i in found[:limit]))

    def faq_matches(self, message: str, limit: int = 2) -> list[tuple[float, float, dict]]:
        """Questions proches : sens (vecteurs) + mots communs (+ BM25 si Elasticsearch)."""
        if not FAQ:
            return []
        norm = self.normalize(message)
        lex = self.faq_lex.scores(norm)
        rankings = [sorted((i for i in range(len(FAQ)) if lex[i]), key=lambda i: -lex[i])]
        sims = [0.0] * len(FAQ)
        if self.model is not None:
            flat, n = self._similarities("faq", self.faq_vectors, message), len(FAQ_KEYS)
            sims = [max(flat[i * n:(i + 1) * n]) for i in range(len(FAQ))]
            rankings.append(sorted(range(len(FAQ)), key=lambda i: -sims[i]))
        rankings += self._es_ranking("fixme_faq", norm)
        return [(sims[i], lex[i], FAQ[i]) for i in rrf(*rankings)
                if (lex[i] >= FAQ_MIN_LEX and (self.model is None or sims[i] >= FAQ_MIN_SIM))
                or sims[i] >= FAQ_SURE_SIM][:limit]

    def faq(self, message: str, lang: str) -> str:
        found = self.faq_matches(message)
        if not found:
            return ""
        key = "answer_darija" if lang in ("ar", "darija") else "answer_en"
        return ("\n[RÉPONSES DE RÉFÉRENCE FixMe à des questions proches : reprends-les si elles correspondent "
                "vraiment, sinon ignore-les. Sécurité : ne fais jamais ouvrir au client un appareil branché sur "
                "secteur (télé, récepteur, alimentation), un condensateur peut rester chargé : technicien. "
                "Pour nettoyer une carte, alcool isopropylique, pas de diluant]:\n"
                + "\n".join(f"- Q : {r['question_en']}\n  R : {r[key]}" for _, _, r in found))

    def dialogue(self, message: str, lang: str, verified: list[dict] | None = None) -> str:
        """Exemple de ton : avec le prix vérifié du modèle s'il existe, sinon montants et promesses masqués."""
        if verified and lang in ("ar", "darija"):
            return adapted_dialogue(verified)
        norm = self.normalize(message)
        if lang not in ("ar", "darija") or not DIALOGUES or not re.search(f"{PRICE_WORDS}|{HAGGLE_WORDS}", norm):
            return ""
        lex = self.dialogue_lex.scores(norm)
        rankings = [sorted((i for i in range(len(DIALOGUES)) if lex[i]), key=lambda i: -lex[i])]
        rankings += self._es_ranking("fixme_dialogues", norm)
        best = rrf(*rankings)
        row = DIALOGUES[best[0] if best else 0]
        turns = "\n".join(f"- {'Client' if t['speaker'] == 'client' else 'Technicien'} : {mask(t['text_darija'])}"
                          for t in row["turns"])
        return ("\n[EXEMPLE DE CONVERSATION D'ATELIER, pour le TON en darija seulement. Les [..] sont masqués "
                "exprès : n'invente jamais un prix, une remise, une garantie, un délai ni un diagnostic gratuit. "
                "Tu ne négocies pas : seul le technicien peut changer un prix]:\n" + turns)

    def _es_ranking(self, index: str, text: str) -> list[list[int]]:
        if not self.es.ready:
            return []
        try:
            hits = self.es.search(index, {"size": 10, "_source": False, "query": {"match": {"text": text}}})
            return [[int(h["_id"]) for h in hits]]
        except Exception as e:
            log.warning("%s indisponible : %s", index, type(e).__name__)
            return []

    def format_verified(self, rows: list[dict]) -> str:
        lines = []
        for r in rows:
            lo, hi = r["price_min_mad"], r["price_max_mad"]
            price = f"{lo} MAD" if lo == hi else f"{lo}–{hi} MAD"
            lines.append(f"- {r['model']} · {PART_LABELS[r['component']]} : {price} ({r['city']})")
        return ("\n[PRIX VÉRIFIÉS PAR UN TECHNICIEN — à citer EN PREMIER, montants exacts, "
                "indicatifs et pas un devis]:\n" + "\n".join(lines))

    def price_candidates(self, components: set[str], rows: list[dict]) -> list[dict]:
        """Prix des boutiques lus dans Elasticsearch ; toutes les lignes locales si indisponible."""
        if not self.es.ready or not components:
            return rows
        try:
            hits = self.es.search("fixme_prices", {"size": 5000, "_source": False, "sort": ["_doc"],
                                                   "query": {"terms": {"component": sorted(components)}}})
            return [rows[i] for i in sorted(int(h["_id"]) for h in hits)]
        except Exception as e:
            log.warning("prix Elasticsearch indisponibles : %s", type(e).__name__)
            return rows

    def merge_issues(self, message: str, components: set[str], device_type: str | None,
                     current: list[dict], issues: list[dict], limit: int = 6) -> list[dict]:
        """Fusionne le BM25 d'Elasticsearch avec les pannes déjà trouvées (vecteurs ou mots-clés)."""
        if not self.es.ready or not components:
            return current
        filters = [{"terms": {"component": sorted(components)}}]
        if device_type:
            filters.append({"term": {"device_type": device_type}})
        try:
            hits = self.es.search("fixme_issues", {"size": 20, "_source": False, "query": {"bool": {
                "filter": filters, "should": [{"match": {"text": self.normalize(message)}}]}}})
        except Exception as e:
            log.warning("pannes Elasticsearch indisponibles : %s", type(e).__name__)
            return current
        by_key = {r["symptom"].lower(): r for r in (issues[int(h["_id"])] for h in hits)}
        es_keys = list(by_key)
        by_key.update({r["symptom"].lower(): r for r in current})
        return [by_key[k] for k in rrf([r["symptom"].lower() for r in current], es_keys)][:limit]


# ---------- garde-fou de sortie : montants ----------

# Milliers séparés : un seul chiffre devant (« 1 300 »), sinon « iPhone 13 600 » serait lu 13600.
_NUM = r"(?<!\d)[1-9][ \u00a0\u202f.,]\d{3}(?!\d)|\d+"
_CUR = r"(?:MAD|DHS?|dirhams?|درهم)"
_AMOUNTS = re.compile(rf"(?:({_NUM})\s*(?:-|–|—|à|a|to|et|and|ou|or|و|حتى|ل)\s*)?({_NUM})\s*{_CUR}(?![A-Za-z])", re.I)


def _to_int(text: str) -> int:
    return int(re.sub(r"\D", "", text))


def unverified_amounts(answer: str, context: str) -> list[str]:
    """Montants de la réponse absents de tout ce qui a été fourni au modèle, et devises étrangères."""
    known = {_to_int(n) for n in re.findall(_NUM, context)} | {int(n) for n in re.findall(r"\d+", context)}
    bad = [str(_to_int(n)) for m in _AMOUNTS.finditer(answer) for n in m.groups() if n and _to_int(n) not in known]
    bad += re.findall(r"\$|€|\bUSD\b|\bEUR\b", answer)
    return list(dict.fromkeys(bad))


PRICE_WARNING = {
    "fr": "Attention : un montant ci-dessus n’est pas dans nos prix relevés. Ne vous y fiez pas ; attendez le devis du technicien.",
    "en": "Note: an amount above is not in our recorded prices. Do not rely on it; wait for the technician's quote.",
    "ar": "رد البال: كاين شي مبلغ الفوق ما كاينش فالأثمنة المسجلة عندنا. ما تعتمدش عليه، تسنى الديفي ديال التقني.",
    "darija": "Rred balek : kayn chi taman lfo9 li ma 3andnach f les prix msejlin. Ma t3tamedch 3lih, tsenna devis dial technicien.",
}
