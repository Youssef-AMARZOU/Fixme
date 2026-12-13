"""Affiche les vecteurs du démo : python backend/show_vectors.py ["ma question"]"""
import logging
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
sys.stdout.reconfigure(encoding="utf-8")
logging.disable(logging.CRITICAL)

from hybrid import DIALOGUES, EMBED_MODEL, FAQ, FAQ_KEYS, GLOSSARY, Hybrid  # noqa: E402


def simple(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text.lower()) if unicodedata.category(c) != "Mn")


def show(title: str, labels: list[str], vectors) -> None:
    print(f"\n=== {title} : {len(labels)} vecteurs x {vectors.shape[1]} dimensions ===")
    for i, (label, v) in enumerate(zip(labels, vectors)):
        head = " ".join(f"{x:+.3f}" for x in v[:6])
        print(f"{i:>3}  {label[:48]:<48}  [{head} ...]  norme={float((v @ v) ** 0.5):.2f}")


print(f"Modèle : {EMBED_MODEL} (calcul local). Chargement, environ 1 à 2 minutes...", flush=True)
h = Hybrid(simple)
h.start([], [])
if h.model is None:
    sys.exit("Modèle d'embeddings indisponible dans ce Python (sentence_transformers manquant).")

show("PRIX VÉRIFIÉS PAR UN TECHNICIEN",
     [f"{r['model']} | {r['component']} | {r['price_min_mad']}-{r['price_max_mad']} MAD" for r in h.verified],
     h.vectors)
show("QUESTIONS FRÉQUENTES (4 formulations chacune)",
     [f"Q{r['id']} {k.removeprefix('question_')} | {r['question_en']}" for r in FAQ for k in FAQ_KEYS], h.faq_vectors)
show("LEXIQUE DARIJA (10 premiers)", [f"{r['fr']} = {r['en']}" for r in GLOSSARY[:10]], h.glossary_vectors[:10])
print(f"... et {len(GLOSSARY) - 10} autres termes. Dialogues ({len(DIALOGUES)}) : recherche par mots, sans vecteurs.")

question = sys.argv[1] if len(sys.argv) > 1 else "how much to replace the screen of an iPhone 13 Pro?"
q = h.model.encode([f"query: {question}"], normalize_embeddings=True)[0]
print(f"\n=== Proximité avec la question : {question} ===")
for score, row in sorted(((float(v @ q), r) for v, r in zip(h.vectors, h.verified)), key=lambda x: -x[0]):
    print(f"  cosinus {score:.3f}  {row['model']} | {row['component']} | {row['price_min_mad']}-{row['price_max_mad']} MAD")
print("\nElasticsearch :", "connecté" if h.es.ready else "non lancé (recherche par mots-clés locale)")
