"""Aucun prix vérifié -> parcours en deux étapes, par modèles de texte :
1. on propose d'aider à rédiger un poste pour les techniciens ; 2. après un « oui », le poste prêt à publier."""
import re

CATS = {  # type d'appareil détecté -> mot employé à l'étape 1
    "darija_latin": {"phone": "téléphone", "laptop": "PC", "tablet": "tablette", None: "appareil"},
    "darija_arabe": {"phone": "تليفون", "laptop": "بيسي", "tablet": "طابليت", None: "جهاز"},
    "ar": {"phone": "الهاتف", "laptop": "الحاسوب", "tablet": "الجهاز اللوحي", None: "الجهاز"},
    "fr": {"phone": "ce téléphone", "laptop": "ce PC", "tablet": "cette tablette", None: "cet appareil"},
    "en": {"phone": "phone", "laptop": "laptop", "tablet": "tablet", None: "device"},
}

CATEGORIE_MOTS = {
    "phone": r"تليفون|تيليفون|تلفون|هاتف|بورطابل|جوال|\b(telephone|tilifoun|phone|smartphone|iphone|bortable)\b",
    "laptop": r"حاسوب|بيسي|لابتوب|\b(pc|laptop|ordinateur|macbook)\b",
    "tablet": r"طابليت|تابليت|جهاز لوحي|اللوحي|\b(tablette|tablet|ipad)\b",
}
CATEGORIE_BLOC = {"telephone": "phone", "pc": "laptop", "tablette": "tablet"}

VIDE = {
    "darija_latin": "[zid hna]",
    "darija_arabe": "ما محددش (زيدو هنا)",
    "ar": "غير محدد (يرجى إضافته)",
    "fr": "À préciser",
    "en": "To be specified",
}

ETAPE_1 = {
    "darija_latin": (
        "Ma3andich taman m2akad dial had {cat} daba, "
        "t9dar t-publier post l les techniciens FixMe bach y3tiwk devis.\n\n"
        "Wach tbghi n3awnk t-kteb chi post mzn ?"
    ),
    "darija_arabe": (
        "ماعنديش ثمن مأكد ديال هاد {cat} دابا، "
        "تقدر تحط بوسط للتقنيين ديال FixMe باش يعطيوك دوفي.\n\n"
        "واش تبغي نعاونك تكتب شي بوسط مزيان؟"
    ),
    "ar": (
        "لا يتوفر لديّ سعر مؤكّد لهذا {cat} حالياً، "
        "يمكنك نشر طلب لتقنيي FixMe للحصول على عرض سعر.\n\n"
        "هل تودّ أن أساعدك في صياغة طلب واضح؟"
    ),
    "fr": (
        "Je n'ai pas encore de tarif vérifié pour {cat}. "
        "Vous pouvez publier une demande auprès des techniciens FixMe pour recevoir un devis.\n\n"
        "Voulez-vous que je vous aide à rédiger une bonne annonce ?"
    ),
    "en": (
        "I don't have a verified price for this {cat} yet. "
        "You can post your request to FixMe technicians to get a quote.\n\n"
        "Want me to help you put together a clear post?"
    ),
}

TEMPLATES_POSTE = {
    "fr": (
        "Voici le brouillon de votre demande, prêt à être publié :\n\n"
        "TITRE\n"
        "Réparation {PANNE} — {APPAREIL} (Casablanca)\n\n"
        "DESCRIPTION\n"
        "Recherche technicien sur Casablanca pour diagnostic et réparation ({PANNE}{SYMPTOME_INLINE}) sur {APPAREIL}. "
        "Merci d'indiquer le tarif estimé en MAD, le délai d'intervention, la disponibilité de la pièce et s'il y a une garantie.\n\n"
        "Vous pouvez ajouter des photos pour recevoir des devis plus précis :\n"
        "• {PHOTO_1}\n"
        "• {PHOTO_2}"
    ),
    "darija_latin": (
        "Hada brouillon wajed t-publier directement :\n\n"
        "TITRE\n"
        "Islah {PANNE} — {APPAREIL} (Casablanca)\n\n"
        "DESCRIPTION\n"
        "Salam, kan9elleb 3la technicien f Casa bach yslah {PANNE} f {APPAREIL}{SYMPTOME_INLINE}. "
        "Bghit n3rf les prix, ch7al ghadir dial lwa9t, wach la pièce kayna o wach kayna garantie.\n\n"
        "T9dar tzid des photos bach takhod devis m2akad b zrba :\n"
        "• {PHOTO_1}\n"
        "• {PHOTO_2}"
    ),
    "darija_arabe": (
        "هادا نص الطلب واجد للنشر مباشرة :\n\n"
        "العنوان\n"
        "إصلاح {PANNE} — {APPAREIL} (الدار البيضاء)\n\n"
        "الوصف\n"
        "كنقلب على تقني فالدار البيضاء لإصلاح {PANNE} فـ {APPAREIL}{SYMPTOME_INLINE}. "
        "المرجو إرسال الثمن بالدرهم، مدة الإصلاح وتوفر القطعة، وواش كاين الضمان.\n\n"
        "تقدر تزيد تصاور باش يجيك دوفي مأكد بالزربة :\n"
        "• {PHOTO_1}\n"
        "• {PHOTO_2}"
    ),
    "ar": (
        "إليك مسودة الطلب جاهزة للنشر :\n\n"
        "العنوان\n"
        "إصلاح {PANNE} — {APPAREIL} (الدار البيضاء)\n\n"
        "الوصف\n"
        "مطلوب تقني صيانة في الدار البيضاء لإصلاح عطل {PANNE} في جهاز {APPAREIL}{SYMPTOME_INLINE}. "
        "يرجى تحديد التكلفة بالدرهم، مدة التنفيذ وتوفر القطعة، وهل يوجد ضمان.\n\n"
        "يمكنك إضافة صور للحصول على عروض أسعار أدق :\n"
        "• {PHOTO_1}\n"
        "• {PHOTO_2}"
    ),
    "en": (
        "Here is your repair brief, ready to publish:\n\n"
        "TITLE\n"
        "{PANNE} Repair — {APPAREIL} (Casablanca)\n\n"
        "DESCRIPTION\n"
        "Looking for a technician in Casablanca to repair a {PANNE} issue on {APPAREIL}{SYMPTOME_INLINE}. "
        "Please share your quote in MAD, turnaround time, part availability, and whether there is a warranty.\n\n"
        "You can add photos to get faster, more accurate quotes:\n"
        "• {PHOTO_1}\n"
        "• {PHOTO_2}"
    ),
}

# Photos conseillées selon la pièce : (français, darija arabe, arabe, anglais) ; la darija latine a sa table.
PHOTOS = {
    "display": (("écran allumé, vu de face", "gros plan de la zone abîmée"),
                ("الشاشة شاعلة من القدام", "تصويرة قريبة ديال البلاصة الخاسرة"),
                ("الشاشة وهي مضاءة من الأمام", "صورة مقرّبة للمنطقة المتضررة"),
                ("screen switched on, front view", "close-up of the damaged area")),
    "battery": (("dos et côtés de l'appareil", "écran montrant le niveau de batterie"),
                ("الظهر والجناب ديال الجهاز", "الشاشة اللي كتبين نسبة الباطري"),
                ("ظهر الجهاز وجوانبه", "الشاشة التي تعرض مستوى البطارية"),
                ("back and sides of the device", "screen showing the battery level")),
    "charging": (("gros plan du port de charge", "câble et chargeur utilisés"),
                 ("تصويرة قريبة ديال منفذ الشحن", "الكابل والشارجور اللي كتستعمل"),
                 ("صورة مقرّبة لمنفذ الشحن", "الكابل والشاحن المستعملان"),
                 ("close-up of the charging port", "cable and charger used")),
    "camera": (("gros plan de l'objectif", "photo prise avec la caméra (défaut visible)"),
               ("تصويرة قريبة ديال الكاميرا", "تصويرة خارجة من الكاميرا فيها المشكل"),
               ("صورة مقرّبة للعدسة", "صورة ملتقطة بالكاميرا تُظهر العيب"),
               ("close-up of the lens", "a picture taken with the camera showing the fault")),
    None: (("appareil vu de face", "dos avec le modèle visible (sans IMEI)"),
           ("الجهاز من القدام", "الظهر فين باين الموديل (بلا IMEI)"),
           ("الجهاز من الأمام", "الظهر مع ظهور الطراز (دون رقم IMEI)"),
           ("front of the device", "back showing the model (no IMEI)")),
}
PHOTOS_DARIJA = {
    "display": ("tswira dial l'écran cha3el, mn l9eddam", "tswira 9riba dial blassa li mherrsa"),
    'battery': ("tswira dial dhar w jnab dial l'appareil", "tswira fiha pourcentage dial batterie"),
    'charging': ("tswira 9riba dial port de charge", "câble w chargeur li katkhdem bihom"),
    'camera': ("tswira 9riba dial caméra", "tswira khrjat mn caméra fiha l mochkil"),
    None: ("tswira dial l'appareil mn l9eddam", "tswira mn lor fiha lmodèle (bla IMEI)"),
}
PANNES_DARIJA = {"display": "l'écran", "touch": "tactile", "battery": "batterie", "charging": "port de charge",
                 "power": "allumage", "thermal": "skhouniya", "audio": "son / micro", "camera": "caméra"}
COLONNE_PHOTO = {"fr": 0, "darija_arabe": 1, "ar": 2, "en": 3}

SECURITE = {
    "darija_latin": "Rred balek : 7bess charge, tfi l'appareil, ma t7elloch, w ddih 3nd technicien.",
    "darija_arabe": "رد البال: حبس الشارج، طفي الجهاز، ما تحلوش، وديه عند تقني.",
    "ar": "حفاظاً على سلامتك، أوقف الشحن وأطفئ الجهاز ولا تحاول فتحه، وخذه إلى تقني.",
    "fr": "Par sécurité, arrêtez de charger l'appareil, éteignez-le, ne l'ouvrez pas et confiez-le à un technicien.",
    "en": "For safety, stop charging the device, switch it off, do not open it, and take it to a technician.",
}
MOTS_INTERDITS = ["garantie", "garanti", "warranty", "guarantee", "ضمان", "daman"]
REGEX_PRIX = re.compile(r"\b\d+\s*(mad|dh|dhs|dirham|dirhams|درهم)\b", re.IGNORECASE)

PANNES = {  # composant détecté par app.py -> (latin, arabe, anglais)
    "display": ("Écran / afficheur", "الشاشة", "Screen"),
    "touch": ("Tactile", "اللمس", "Touch"),
    "battery": ("Batterie", "البطارية", "Battery"),
    "charging": ("Connecteur de charge", "منفذ الشحن", "Charging port"),
    "power": ("Allumage", "التشغيل", "Power"),
    "thermal": ("Surchauffe", "السخونة", "Overheating"),
    "audio": ("Son / micro", "الصوت / الميكرو", "Sound / microphone"),
    "camera": ("Caméra", "الكاميرا", "Camera"),
}
# Le message ne sert de « symptôme » que s'il décrit une panne, pas pour une simple question de prix.
SYMPTOMES = (r"cass|fissur|noir|gonfl|chauff|surchauff|ne (s'|se )?\w+ (pas|plus)|\b(marche|charge|allume) (pas|plus)|"
             r"broken|crack|black|swollen|overheat|not (charging|working|turning)|won't|dead|"
             r"mhrr?es|mherres|khaser|khsser|ma ?ki|kaytfa|مهرس|خاسر|كحل|ما ?كي|كيطفا|سخون|منفوخ")
MODELE = (r"\b(iphone|ipad|macbook|galaxy|samsung|redmi|xiaomi|poco|oppo|huawei|infinix|tecno|realme|honor|msi)"
          r"(?: (?:galaxy|note|pro|plus|max|ultra|mini|lite|tab|mi|se|air|hot|smart|spark|camon|pova|reno|nova|[a-z]?\d{1,3}[a-z]?))*\b")
DARIJA_ARABE = (r"شحال|بشحال|ديال|غادي|واش|بغيت|عندي|دابا|بزاف|فيه|كيدير|كاين|كيفاش|تيليفون|تلفون|"
                r"عافاك|خاسر|مهرس|كيشارج|كيشعل|كيطف|شنو|علاش|طاح|خدام|مزيان")
OUI = (r"^\W*(oui|ouais|ah|iyeh|ayeh|wah|ewa|wakha|mzyan|ok|okay|d['’]?accord|yes|yeah|yep|sure|please|"
       r"help me|bghit|نعم|اه|أه|آه|ايه|أيه|إيه|واخا|مزيان|أجل|بلى|بغيت)\b")


def variante(langue: str, message: str) -> str:
    """Langue de app.py (ar, darija, fr, en) -> clé des modèles de texte."""
    if langue == "ar":
        return "darija_arabe" if re.search(DARIJA_ARABE, message) else "ar"
    if langue == "darija":
        return "darija_latin"
    return langue if langue in ("fr", "en") else "fr"


def accepte(message: str) -> bool:
    return len(message) <= 200 and bool(re.search(OUI, message.strip().lower()))


def nettoyer_champ(valeur: str | None, langue: str) -> str:
    if not valeur or valeur.strip().upper() in {"NULL", "NONE", "NON_PRECISE", "N/A"}:
        return VIDE[langue]
    texte = " ".join(valeur.replace("<", " ").replace(">", " ").split())
    # Bloque toute fuite de prix ou de garantie dans les champs extraits
    if REGEX_PRIX.search(texte) or any(m in texte.lower() for m in MOTS_INTERDITS):
        return VIDE[langue]
    return texte[:120]


def categorie(message: str, detectee: str | None, champs: dict | None = None) -> str | None:
    """Type d'appareil : mot du message, puis détection de app.py, puis CATEGORIE du bloc extrait."""
    bas = message.lower()
    for nom, motif in CATEGORIE_MOTS.items():
        if re.search(motif, bas):
            return nom
    return detectee or CATEGORIE_BLOC.get((champs or {}).get("CATEGORIE", "").lower())


def etape_1(langue: str, type_appareil: str | None) -> str:
    cats = CATS[langue]
    return ETAPE_1[langue].format(cat=cats.get(type_appareil, cats[None]))


def cite(valeur: str | None, message: str, allow_image: bool = False) -> str | None:
    """Valeur extraite par le modèle : seulement si elle figure dans le message, sauf si une photo a été fournie."""
    texte = " ".join((valeur or "").split())
    if texte.upper() in {"", "NULL", "NONE", "NON_PRECISE", "N/A"}:
        return None
    if texte.lower() not in message.lower() and not allow_image:
        return None
    return texte


def symptome_court(message: str) -> str:
    """Les seuls mots qui décrivent la panne, sans répéter l'appareil ni la pièce."""
    bas = message.lower()
    trouve = re.search(SYMPTOMES, bas)
    if not trouve:
        return ""
    debut = bas.rfind(" ", 0, trouve.start()) + 1
    fin = trouve.end() + len(re.match(r"\S*", bas[trouve.end():]).group(0))
    return bas[debut:fin].strip(" ?؟!,.")


def etape_2(langue: str, message: str, norm: str, components: set[str],
            champs: dict | None = None, has_images: bool = False) -> tuple[str, dict]:
    """(annonce prête à publier, dossier_draft). `norm` : message normalisé par app.py."""
    champs = champs or {}
    # La mention la plus précise : « oui, c'est un Redmi Note 12 » complète un « redmi » de la question.
    modele = max(re.finditer(MODELE, norm), key=lambda m: len(m.group(0)), default=None)
    appareil = (modele.group(0).title().replace("Iphone", "iPhone").replace("Ipad", "iPad") if modele
                else cite(champs.get("APPAREIL"), message, has_images))
    # Si l'appareil n'est pas identifié mais la catégorie est connue (ex. photo), l'utiliser
    if not appareil and has_images:
        cat = (champs or {}).get("CATEGORIE", "").lower()
        if cat in ("telephone", "pc", "tablette"):
            appareil = {"telephone": "téléphone", "pc": "PC", "tablette": "tablette"}[cat]
    colonne = {"darija_arabe": 1, "ar": 1, "en": 2}.get(langue, 0)
    noms = PANNES_DARIJA if langue == "darija_latin" else {c: v[colonne] for c, v in PANNES.items()}
    panne = ", ".join(noms[c] for c in sorted(components) if c in noms) or cite(champs.get("PANNE"), message, has_images)
    # Éviter « À préciser » dans le brouillon quand une photo a été fournie mais le défaut n'est pas identifié
    if panne is None and has_images:
        panne = "diagnostic"
    symptome = symptome_court(message) or cite(champs.get("SYMPTOME"), message, has_images) or ""
    piece = next((c for c in sorted(components) if c in PHOTOS), None)
    photos = PHOTOS_DARIJA[piece] if langue == "darija_latin" else PHOTOS[piece][COLONNE_PHOTO[langue]]

    appareil_sur = nettoyer_champ(appareil, langue)
    panne_sure = nettoyer_champ(panne, langue)
    inline = nettoyer_champ(symptome, langue)
    if inline == VIDE[langue] or inline.lower() == panne_sure.lower():
        inline = ""
    else:
        inline = f", {inline}" if langue == "fr" else f" ({inline})"  # la phrase française a déjà des parenthèses
    post = TEMPLATES_POSTE[langue].format(APPAREIL=appareil_sur, PANNE=panne_sure, SYMPTOME_INLINE=inline,
                                          PHOTO_1=photos[0], PHOTO_2=photos[1])
    dossier = {
        "title": next(line for line in post.split("\n") if " — " in line),
        "device": None if appareil_sur == VIDE[langue] else appareil_sur,
        "issue": None if panne_sure == VIDE[langue] else panne_sure,
        "city": "Casablanca",
        "recommended_photos": list(photos),
    }
    return post, dossier
