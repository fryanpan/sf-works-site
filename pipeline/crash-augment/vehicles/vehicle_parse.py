"""Read an officer's free-text vehicle_make ("Toyota/Highlander/Silver", "TOYT", "HONDA CIVIC/WH") as a clean make and model.

    from vehicle_parse import Matcher
    m = Matcher(vpic_makes, models_for_make)      # see vehicle-fields.py for how both are built
    m.parse("Toyota/Highlander/Silver")
    # Parse(make="TOYOTA", model="Highlander", make_how="vpic", model_how="exact", reason=None)

THE FIELD. DataSF's parties (8gtc-pjc6) and victims (nwes-mmgh) tables have one `vehicle_make` field and no
model field. Before 2018 it mostly holds a make, often as a four-letter NCIC code (TOYT, MERZ, CHEV). Since
2018 it usually holds the officer's make, model and colour, split by slashes, spaces, bars or commas, in
whatever spelling the officer typed.

HOW A STRING IS READ, in order. Nothing is guessed: a step that is not sure leaves the field empty and
says why, in `reason`.

  1. Normalise: upper case, one space between words, separators (/ | , ; \\ and " - ") as segment
     breaks, parenthesised notes and colour words dropped (lookup_key). An engine size is dropped too:
     a displacement (3.0, 2.5L, 1.8T, also when it runs into the model as in 3.0CL) and a cylinder
     count (V6, V-8, I4), so ACURA/3.0CL is an Acura CL. Everything below reads that key.
  2. Make. The longest run of one to three leading words whose letters and digits, squashed together,
     equal a make vPIC lists for cars, trucks, MPVs, buses, motorcycles or low speed vehicles, or an
     alias in make-aliases.csv (NCIC codes, officers' short forms such as MB, HON and TSMR, and misspellings
     seen in the data). Two leading words that together are a body word name no make (MINI VAN is a minivan). A make vPIC lists only
     as a low speed vehicle, or one in NOT_MAKES (ordinary words and bicycle brands that vPIC also lists,
     such as TITAN and COLUMBIA), counts only through an alias. Failing that, the first
     word within one edit of exactly one *common* make (one with at least COMMON_MAKE_ROWS rows spelled
     exactly), for words of five letters or more with the same first letter; in a five-letter word the
     edit may not change a letter (SPART is Spartan, not SMART). Words that are not makes (UNKNOWN, OTHER, BICYCLE,
     colours) give reason "no make named".
     A second, different common make right after the make or after an OR ("TOYOTA OR HONDA", "CHEVY/CHRSYLER")
     leaves the make empty, reason "two makes named": the officer was unsure. A model of the make (DODGE/RAM),
     another name for it, and the pairs in RELATED_MAKES (VESPA/PIAGGIO) are not a second make.
  3. Model, from the words after the make, against vPIC's model names for that make (GetModelsForMake),
     squashed the same way so "RAV-4", "RAV 4" and "Rav4" are one key. Body words before the model are
     skipped (NISSAN/VAN/NV1500), except a bicycle word, which ends the reading. A colour or a load rating run
     onto a word is taken off when what is left is a model of the make and the whole word is not (XC90BLACK,
     ROGUEBLK, TRANSIT250). Tried in order:
       exact      one to three words equal a model name.
       series     a letters-and-number code reduced to its family: C250 to C-Class, RX350 to RX,
                  328 to 328i, G37S to G37, and a code written as two words (GLC 300). Only when the family
                  is a vPIC model of that make.
       abbrev     a word of three or more letters that begins exactly one model name (HIGHLAND, ODYS),
                  or begins several that all extend the shortest (CAM: Camry, Camry Solara -> Camry).
                  Three letters count only when they are the only model word (TOY/CAM, not PRE RUNNER).
       family     a word that is the whole first word of every model it begins, two or more of them
                  vPIC motorcycle models of the make, and no model itself: NINJA is the Ninja family (Ninja 400, Ninja 650, ...), not
                  the Ninja 7 that only begins with it. Motorcycles only, where the weight is by type.
       fuzzy      a word of five or more letters, no digits, with the same first letter as exactly one
                  all-letter model name and within one edit of it, or two with at most one changed
                  letter from seven letters; an adjacent swap is one edit (CORROLLA, PRUIS). Never when
                  the word begins some model name (NINJA is not Ninja 7), and CHEVELLE is not Chevette.
                  Two hits count as one when the longer only extends the shorter (ELENTRA: Elantra, Elantra GT).
     A trim code run onto a model word (EQUINOXLTZ, CAMRYXLE; TRIMS) comes off the same way, but never from a word that
     begins one of the make's model names (FXDLS is the FXDLS / Low Rider S, not an FXD).
  4. The model's own make. When the model words are no model of the named make but exactly a model of one other
     common car maker (model_elsewhere), the model wins: BUICK MARINER is a Mercury Mariner, HONDA/PRIUS a Toyota
     Prius. Only between car makers, only when the named make is common or an alias, and never for NOT_MODEL_WORDS,
     words that are also bicycle or scooter brands or another maker's line (KONA, GIANT, AMIGO, INTERCEPTOR).
  5. The model first (model_first). A string whose first segment names no make is read when that segment is exactly one
     common car maker's model plus only trim, colour or body words, and every later segment is that make or only such
     words: EQUINOX/CHEVY, CAMRY/4D, AVALON. CAMRY/SCHWINN is not read: a word that is no make may be a bicycle brand.
     Both make_how "from_model".
     A generic word (VAN, TRUCK, SEDAN, UNK, a colour) is not a model. When no model is read, a body word in
     the text is kept as Parse.body (FORD/VAN is "van", CHEVROLET/PK "pickup"), which vehicle_class.py and
     vehicle-fields.py read over the officer's body type. Besides vPIC's names, a make's
     models include model-aliases.csv and the models vehicle-classes.csv lists for it (the Hino 268,
     the Lance Cabo), which vPIC does not list.

What it cannot do: tell a model the officer abbreviated beyond recognition from one that vPIC does not
list. Both come back with model None and a reason; vehicle-fields.py then falls back to a body-type weight.
"""

import csv
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ALIASES = os.path.join(HERE, "make-aliases.csv")
MODEL_ALIASES = os.path.join(HERE, "model-aliases.csv")

# A make needs this many rows spelled exactly before a misspelling may be read as it.
COMMON_MAKE_ROWS = 50

SEP = re.compile(r"\s*[/|,;\\]+\s*")
# An engine size, dropped before the dots go so 3.0CL leaves CL, not "3 0CL". Three forms only, because a bare
# number can be the model itself (GENZE/2.0, BMW 5.28i, FORD 5.0 GT):
#   run into a model of two letters or more      3.0CL, 3.2TL
#   with an L or T                                2.5L, 1.8T
#   bare, last in its segment, after a word       HONDA ACCORD 2.4
# and a V cylinder count (V6, V-8, V12). I4 is left alone: it is also BMW's i4.
DISPLACEMENT = re.compile(r"(?<![A-Z0-9.])(?:\d\.\d(?=[A-Z]{2})|\d\.\d[LT](?![A-Z0-9])|(?<=[A-Z0-9] )\d\.\d(?=\s*(?:[/|,;\\]|$)))")
CYLINDERS = re.compile(r"(?<![A-Z0-9])V-?(?:6|8|10|12)(?![A-Z0-9])")
# Colours and colour abbreviations officers write after the model. Stripped before a model is matched.
COLOURS = set("""
BLACK BLK BLAC BLCK BK BL WHITE WHT WHI WHIT WH WT GREY GRAY GRY GRE GR SILVER SLV SIL SILV SLVR SI
RED RD BLUE BLU BLE BU GREEN GRN GN TAN BEIGE BGE BEI BRONZE BRZ GOLD GLD GOL MAROON MAR MRN BURGUNDY
BURGANDY BURG BUR BRN BROWN BRO BRWN ORANGE ORG ONG ORN YELLOW YEL YLW PURPLE PUR PRP PLE PINK PNK TEAL
NAVY CHARCOAL CHAR CREAM CRM CHAMPAGNE CHAMP COPPER CPR BRONZ PEARL SILVR MAGENTA TURQUOISE TURQ
BLA GRA SILVE SLIVER GREE GRAYISH LIGHT LT DARK DK DRK METALLIC MET MULTI MULTICOLOR MULTICOLORED CAMO OLIVE LAVENDER INDIGO VIOLET
COLOR COLORS COLOUR
""".split())
# Words that name no make or model.
GENERIC = set("""
UNK UNKN UNKNOWN UNKOWN UNKWN NONE NA N A NOTSTATED OTHER OTH MISC UNKNOWNMAKE UNKNOWNMODEL NO NOT STATED
VEH VEHICLE AUTO CAR SEDAN SDN 2D 4D 2DR 4DR 4DSD 2DSD COUPE CPE HATCH HATCHBACK WAGON WGN CONV CONVERTIBLE
SUV VAN VN MINIVAN TRUCK TRK PICKUP PICK UP PU BUS MC MOTORCYCLE MOTO MOTORBIKE SCOOTER MOPED BICYCLE BIKE
EBIKE TRAILER CARGO PASSENGER PASS COMMERCIAL TAXI CAB LIMO PARKED HIT AND RUN HITANDRUN
LLC INC CORP CO COMPANY MOTORS MOTOR MFG INDUSTRIES CUSTOM PK CLASS SERIES
""".split())
BICYCLE_WORDS = {"BIKE", "BICYCLE", "EBIKE"}
# Makes written together that name one vehicle: Vespa is Piaggio's scooter line; Freightliner sold the Sprinter.
RELATED_MAKES = {frozenset(p) for p in (("VESPA", "PIAGGIO"), ("FREIGHTLINER", "MERCEDES-BENZ"), ("DODGE", "MERCEDES-BENZ"),
                                        ("DODGE", "RAM"), ("HARLEY-DAVIDSON", "LIVEWIRE"), ("SMART", "MERCEDES-BENZ"),
                                        ("NISSAN", "DATSUN"), ("CHEVROLET", "GEO"), ("MITSUBISHI", "MITSUBISHI FUSO"),
                                        ("MAHINDRA", "GENZE"))}
# Words that begin several motorcycle models but name no family of them (KTM SUPER DUKE, TRIUMPH STREET TRIPLE).
NOT_FAMILIES = {"SUPER", "STREET", "IRON", "SPORT", "ROAD", "GRAND", "NEW", "CUSTOM", "SPECIAL", "CLASSIC"}
# Trim and package codes officers run onto a model (EQUINOXLTZ is an Equinox, CAMRYLE a Camry). Taken off only when what is
# left is a model of the make and the whole word is not, as with a colour.
TRIMS = set("""
LTZ LT LS LX EX EXL SE LE XLE XSE SLT SLE SR5 SXT RT GT GTS SV SL SR XL XLT LTD LIMITED SPORT TOURING TRD HYBRID
PREMIUM BASE DX SI SS RS ST SEL SES ZX2 4X4 4WD AWD 2WD FWD DENALI XD
""".split())
# Words that are a car model of one maker but, written alone or after another make, are more often something else: a
# bicycle or scooter brand (GIANT, KONA, CANYON, AMIGO, BAJA), a body or power word (HYBRID, SEMI, GOLF CART) or another
# make's model or line (an INTERCEPTOR is also a Honda motorcycle, RAPTOR a Ford trim). model_elsewhere never reads them.
NOT_MODEL_WORDS = set("""
GIANT KONA CANYON SANTACRUZ ELECTRA TREK TREKKER ROADMASTER SCHWINN SPECIALIZED CANNONDALE RALEIGH FUJI BIANCHI
AMIGO BAJA BUDDY ROVER MILLER HYBRID SEMI GOLF KING EXECUTIVE ELITE CRUISER INTERCEPTOR RAPTOR SPRINT STRIDER
BOLT FOCUS FUSION QUANTUM RALLY STEALTH ARROW FLEX VOLT INTERSTATE SPYDER GSERIES CROSSFIRE TIGER ELDORADO
""".split())
# Words dropped from the model words wherever they stand: a performance line, not a model ("AMG C63" is a C-Class).
SKIP_WORDS = {"AMG"}
# vPIC makes whose names are also ordinary words or bicycle brands; read as a make only through
# make-aliases.csv. Found in the 2026-11-25 self-check (TITAN BIKE, RHINO/MTN GORGE, COLUMBIA/CROSSTRAIN).
NOT_MAKES = {"TITAN", "RHINO", "WOLF", "BOOM", "ALIEN", "EPIC", "STAR", "RIDLEY", "DIAMONBACK", "COLUMBIA",
             "STINGRAY", "FUSION", "VENOM", "WESTERN", "GOOGLE", "ECO", "USA", "VOLT", "FX", "PURE", "ROVER",
             "STREETCAR", "MANGOSTEEN", "INTI", "ZAP", "OBX", "TROLLEY"}
# Model names vPIC lists that are body words, not models; never matched.
GENERIC_MODELS = {"VAN", "CARGOVAN", "PICKUP", "TRUCK", "BUS", "SEDAN", "WAGON", "COUPE", "CAB", "CHASSIS",
                  "CABCHASSIS", "MOTORHOME", "OTHER", "UNKNOWN", "TRAILER", "CONVERTIBLE", "SUV", "MC"}


def squash(s):
    """Letters and digits only, upper case: the key two spellings of one name share."""
    return re.sub(r"[^A-Z0-9]", "", (s or "").upper())


def clean_model_name(name):
    """vPIC's model name without a parenthesised note: "Prius Prime (PHEV)" -> "Prius Prime"."""
    return re.sub(r"\s*\([^)]*\)", "", name).strip()


def edits(a, b):
    """(edits, substitutions) to turn a into b, an adjacent swap counting as one edit and no substitution.

    Optimal string alignment, minimising edits first and substitutions second. A dropped, doubled or
    swapped letter is the usual typo; a changed letter is as often a different name (SPART is not SMART,
    CHEVELLE is not CHEVETTE), so the fuzzy rules below limit substitutions separately."""
    n, m = len(a), len(b)
    d = [[(0, 0)] * (m + 1) for _ in range(n + 1)]
    for i in range(n + 1):
        d[i][0] = (i, 0)
    for j in range(m + 1):
        d[0][j] = (j, 0)
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            same = a[i - 1] == b[j - 1]
            opts = [(d[i - 1][j][0] + 1, d[i - 1][j][1]), (d[i][j - 1][0] + 1, d[i][j - 1][1]),
                    (d[i - 1][j - 1][0] + (0 if same else 1), d[i - 1][j - 1][1] + (0 if same else 1))]
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                opts.append((d[i - 2][j - 2][0] + 1, d[i - 2][j - 2][1]))
            d[i][j] = min(opts)
    return d[n][m]


def near_make(word, name):
    """A misspelt make: same first letter, one edit, and no changed letter in a five-letter word."""
    if len(word) < 5 or word[0] != name[0] or abs(len(word) - len(name)) > 1:
        return False
    e, subs = edits(word, name)
    return e <= 1 and (len(word) > 5 or subs == 0)


def near_model(word, name):
    """A misspelt model: same first letter; one edit, or two with at most one changed letter from seven letters."""
    if len(word) < 5 or word[0] != name[0] or abs(len(word) - len(name)) > 2:
        return False
    e, subs = edits(word, name)
    return e <= 1 or (len(word) >= 7 and e <= 2 and subs <= 1)


# Body words in the text, and the body they name. vehicle-fields.py reads them over the officer's body type.
BODY_WORDS = {"VAN": "van", "CARGOVAN": "van", "VN": "van", "MINIVAN": "minivan", "PICKUP": "pickup", "PU": "pickup",
              "PK": "pickup", "SUV": "suv", "SCOOTER": "scooter", "MOPED": "moped"}


def body_named(words):
    """The body the words name ("van" for FORD/VAN, "minivan" for MINI VAN, "pickup" for CHEVROLET/PK or PICK UP,
    "scooter", "moped"), the first one written; None when they name none."""
    ws = [squash(w) for w in words]
    for i, w in enumerate(ws):
        if w == "VAN" and i and ws[i - 1] == "MINI":
            return "minivan"
        if w == "UP" and i and ws[i - 1] == "PICK":
            return "pickup"
        if w in BODY_WORDS:
            return BODY_WORDS[w]
    return None


class Parse(object):
    """`body` is the body the words after the make name when they name no model (FORD/VAN is "van"); see body_named."""
    __slots__ = ("make", "model", "make_how", "model_how", "reason", "body")

    def __init__(self, make=None, model=None, make_how=None, model_how=None, reason=None, body=None):
        self.make, self.model, self.make_how, self.model_how, self.reason = make, model, make_how, model_how, reason
        self.body = body

    def __repr__(self):
        return "Parse(%r, %r, %s, %s, %r, %r)" % (self.make, self.model, self.make_how, self.model_how, self.reason,
                                                  self.body)

    def __eq__(self, other):
        return all(getattr(self, k) == getattr(other, k) for k in self.__slots__)


def load_aliases(path=ALIASES):
    """{squashed alias: (make, model prefix or None)} from make-aliases.csv."""
    out = {}
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            out[squash(r["alias"])] = (r["make"].strip().upper(), (r.get("model_prefix") or "").strip() or None)
    return out


def load_model_aliases(path=MODEL_ALIASES):
    """{(make, squashed alias): model} from model-aliases.csv: names officers use that vPIC spells otherwise."""
    out = {}
    if not os.path.exists(path):
        return out
    with open(path, encoding="utf-8", newline="") as fh:
        for r in csv.DictReader(fh):
            out[(r["make"].strip().upper(), squash(r["alias"]))] = r["model"].strip()
    return out


def normalise(raw):
    """The raw string as a list of segments, each a list of upper-case words; [] when it says nothing."""
    s = (raw or "").upper().replace(" ", " ").strip()
    s = re.sub(r"\s+-\s+", "/", s)          # "FORD - F150" is two segments
    s = re.sub(r"\([^)]*\)", " ", s)      # "DUCATI (MOTORCYCLE)", "AMERICAN MOTORS (AMC)"
    s = DISPLACEMENT.sub(" ", s)            # "ACURA/3.0CL" is an Acura CL
    s = CYLINDERS.sub(" ", s)               # "FORD/MUSTANG V6"
    s = re.sub(r"[.]", " ", s)
    segs = []
    for part in SEP.split(s):
        words = [w for w in re.split(r"\s+", part.strip()) if w and w not in {"-", "--"}]
        if words:
            segs.append(words)
    return segs


def lookup_key(raw):
    """The string as the parser reads it: colours dropped, segments joined by "/", words by one space.

    Two raw strings with one key always parse alike, so the committed lookup (make-model-lookup.csv) is
    keyed by it: "Toyota/Highlander/Silver" and "TOYOTA / HIGHLANDER / GRY" are both "TOYOTA/HIGHLANDER".
    """
    segs = []
    for seg in normalise(raw):
        words = [w for w in seg if squash(w) and squash(w) not in COLOURS]
        if words:
            segs.append(" ".join(words))
    return "/".join(segs)


# (parent, badge) pairs an officer writes together: the badge is the make (BMW/MINI COOPER is a MINI Cooper).
BADGE_UNDER_PARENT = {("BMW", "MINI")}
# First words that begin more than one make's name: read only when the rest of the text is a model of exactly one.
SHARED_FIRST_WORDS = {"ROYAL": ("ROYAL ENFIELD", "ROYAL ALLOY")}


class Matcher(object):
    """Parses raw strings against vPIC makes (a {NAME: types} dict) and a models_for(make) -> set callable."""

    def __init__(self, vpic_makes, models_for, common_makes=(), aliases=None, model_aliases=None,
                 moto_models_for=None, extra_models=None):
        self.aliases = load_aliases() if aliases is None else aliases
        self.model_aliases = load_model_aliases() if model_aliases is None else model_aliases
        # moto_models_for(make): vPIC's motorcycle model names for a make, for the family rule. extra_models:
        # {make: {squashed name: model}} from vehicle-classes.csv, models vPIC does not list.
        self.moto_models_for = moto_models_for or (lambda make: set())
        self.extra_models = extra_models or {}
        self.makes = {}
        for name in sorted(vpic_makes):
            types = vpic_makes[name] if isinstance(vpic_makes, dict) else None
            # vPIC's low speed vehicle makers are mostly golf-cart and e-scooter firms with names like
            # ROVER and VOLT; a make it lists only as a low speed vehicle needs an alias.
            if types is not None and set(types) <= {"low speed vehicle (lsv)"}:
                continue
            k = squash(name)
            if k and k not in GENERIC and k not in COLOURS and k not in NOT_MAKES:
                self.makes.setdefault(k, name)
        self.common = sorted({squash(m) for m in common_makes} | {squash(a[0]) for a in self.aliases.values()})
        self.common_exact = {m.upper() for m in common_makes}
        self.models_for = models_for
        self.types = vpic_makes if isinstance(vpic_makes, dict) else {}
        self._index = {}

    # -- makes ---------------------------------------------------------------------------------------
    def _make_of(self, key):
        if key in self.aliases:
            return self.aliases[key] + ("alias",)
        if key in self.makes:
            return self.makes[key], None, "vpic"
        return None

    def find_make(self, words):
        """(make, model prefix, how, words used) for the leading words, or None."""
        # "MINI VAN" is a minivan, not a MINI: two leading words that squash to a body word name no make.
        if len(words) >= 2 and squash("".join(words[:2])) in GENERIC:
            return None
        for n in (3, 2, 1):
            if len(words) >= n:
                hit = self._make_of(squash("".join(words[:n])))
                if hit:
                    return hit[0], hit[1], hit[2], n
        w = squash(words[0]) if words else ""
        if len(w) >= 5 and w not in GENERIC and w not in COLOURS:
            near = [c for c in self.common if near_make(w, c)]
            if len(near) == 1:
                hit = self._make_of(near[0])
                if hit:
                    return hit[0], hit[1], "fuzzy", 1
        return None

    # -- models --------------------------------------------------------------------------------------
    def index(self, make):
        """{squashed model: clean model} for one make, built once."""
        if make not in self._index:
            idx = {}
            for name in sorted(self.models_for(make)):
                clean = clean_model_name(name)
                for k in {squash(clean), squash(name)}:
                    if k and k not in GENERIC_MODELS:
                        idx.setdefault(k, clean)
                # "Scion xB" is also reachable as "xB" once the make alias put "Scion" in front.
            for (mk, alias), model in self.model_aliases.items():
                if mk == make:
                    idx[alias] = model
            # vPIC's own spelling wins where both have the name.
            for k, model in sorted(self.extra_models.get(make, {}).items()):
                idx.setdefault(k, model)
            self._index[make] = idx
        return self._index[make]

    def _series(self, key, idx):
        m = re.match(r"^([A-Z]{1,3})(\d{2,4})([A-Z]{0,3})$", key)
        if m:
            letters = m.group(1)
            if m.group(3) and letters + m.group(2) in idx:
                return idx[letters + m.group(2)]  # G37S is a G37
            for cand in (letters + "CLASS", letters):
                if cand in idx and cand not in GENERIC_MODELS:
                    return idx[cand]
        if re.match(r"^\d{3}$", key):
            hits = sorted({v for k, v in idx.items() if re.match(r"^%s[A-Z]{1,3}$" % key, k)})
            if len(hits) == 1:
                return hits[0]
            if key + "I" in idx:
                return idx[key + "I"]
        return None

    def _family(self, make, word, extended):
        """The family a word names: the whole first word of two or more of the make's motorcycle models."""
        w = squash(word)
        if len(w) < 4 or not w.isalpha() or len(extended) < 2 or w in NOT_FAMILIES or w in self.makes or w in self.aliases:
            return None
        moto = {squash(clean_model_name(m)) for m in self.moto_models_for(make)}
        firsts = set()
        for v in extended:
            parts = clean_model_name(v).split()
            if not parts or squash(parts[0]) != w:
                return None
            firsts.add(parts[0])
        # vPIC's motorcycle list for a make is a little shorter than its full list (Ninja 600 is in one only), so
        # two motorcycle models among the hits are enough to call it a motorcycle family.
        if sum(1 for v in extended if squash(v) in moto) < 2:
            return None
        return sorted(firsts)[0] if len(firsts) == 1 else None

    def _peel_colour(self, word, idx):
        """The word with a colour or a load rating run onto its end taken off (XC90BLACK is XC90, TRANSIT250 a Transit),
        only when what is left is a model of the make, by name or series, and the whole word is not. Otherwise the
        word as it was."""
        k = squash(word)
        if not k or k in idx:
            return word
        m = re.match(r"^([A-Z]{3,})(150|250|350|1500|2500|3500)$", k)
        if m and m.group(1) in idx:
            return m.group(1)  # TRANSIT250 is a Transit: a load rating run onto the model
        for c in sorted(COLOURS, key=lambda c: (-len(c), c)):
            if len(c) >= 2 and k.endswith(c) and len(k) - len(c) >= 2:
                rest = k[:-len(c)]
                if rest in idx or self._series(rest, idx):
                    return rest
        if any(x.startswith(k) for x in idx):
            return word  # FXDLS begins FXDLS / Low Rider S: not an FXD with an LS trim
        m = re.match(r"^([A-Z]{5,})(\d)$", k)
        if m and m.group(1) in idx:
            return m.group(1)  # CARRERA4 is a Carrera: a drive or door count run onto the model
        for c in sorted(TRIMS, key=lambda c: (-len(c), c)):
            if k.endswith(c) and len(k) - len(c) >= 3:
                rest = k[:-len(c)]
                if rest in idx:
                    return rest  # EQUINOXLTZ is an Equinox: a trim run onto the model
        return word

    def find_model(self, make, words, prefix=None):
        """(model, how) from the words after the make, or (None, reason)."""
        idx = self.index(make)
        words = [w for w in words if squash(w) and squash(w) not in COLOURS and squash(w) not in SKIP_WORDS]
        # "MERCEDEZ BENZ ML350": a second word of the make's own name is not the model.
        while words and squash(words[0]) not in idx and (
                squash(words[0]) in self.aliases and self.aliases[squash(words[0])][0] == make
                or squash(words[0]) in {squash(x) for x in re.split(r"[\s-]+", make)}
                or squash(words[0]) in self.common):
            # ...and nor is another make's name ("VESPA/PIAGGIO", "PIAGGIO/VESPA"): Vespa is Piaggio's line.
            words = words[1:]
        if prefix:
            for n in (3, 2, 1):
                if len(words) >= n:
                    k = squash(prefix + "".join(words[:n]))
                    if k in idx:
                        return idx[k], "exact"
            if squash(prefix) in idx:
                return idx[squash(prefix)], "exact"
        # A body word before the model is skipped ("NISSAN/VAN/NV1500"); with nothing after it, no model is named.
        # A bicycle word stops the reading: "HMP BIKE/INNO-A" is a bicycle's model, not a misspelt motorcycle.
        while words and squash(words[0]) in GENERIC and squash(words[0]) not in BICYCLE_WORDS:
            words = words[1:]
        if words and squash(words[0]) in BICYCLE_WORDS:
            return None, "no model named"
        if not words:
            return None, "no model named"
        words = [self._peel_colour(w, idx) for w in words]
        for n in (3, 2, 1):
            if len(words) >= n:
                k = squash("".join(words[:n]))
                if k in idx:
                    return idx[k], "exact"
        first = squash(words[0])
        s = self._series(first, idx)
        if s:
            return s, "series"
        # A series code written as two words: "GLC 300" is a GLC-Class.
        if len(words) >= 2 and first.isalpha() and len(first) <= 3 and squash(words[1]).isdigit():
            s = self._series(first + squash(words[1]), idx)
            if s:
                return s, "series"
        meaningful = [w for w in words if squash(w) not in GENERIC]
        extended = sorted({v for k, v in idx.items() if k.startswith(first)}, key=lambda v: (len(squash(v)), v))
        # A three-letter abbreviation counts only when it is the only model word ("TOY/CAM"), so "PRE RUNNER"
        # is not read as Previa and "CAM OR COR" is not read as Camry.
        if first.isalpha() and (len(first) >= 4 or (len(first) == 3 and len(meaningful) == 1)):
            # One model, or one model that every other hit merely extends (CAM: Camry, Camry Solara).
            if extended and all(squash(h).startswith(squash(extended[0])) for h in extended):
                return extended[0], "abbrev"
        fam = self._family(make, words[0], extended)
        if fam:
            return fam, "family"
        if extended:
            return None, "model abbreviation matches more than one vPIC model"
        # Misspellings are read only in words of letters: in a code like YW125 or CMX500 one character is
        # a different model, not a typo.
        if len(first) >= 5 and first.isalpha():
            near = sorted({v for k, v in idx.items() if len(k) >= 4 and k.isalpha() and near_model(first, k)})
            near.sort(key=lambda v: (len(squash(v)), v))
            if near and all(squash(h).startswith(squash(near[0])) for h in near):
                return near[0], "fuzzy"  # ELENTRA: Elantra, which Elantra GT and Elantra N only extend
            if len(near) > 1:
                return None, "model spelling matches more than one vPIC model"
        return None, "model not in vPIC for this make"

    def _other_make(self, make, rest):
        """A second, different make the officer wrote ("TOYOTA OR HONDA", "CHEVY/CHRSYLER"), or None.

        Read where it stands right after the make or right after an OR. Not when the word is a model of the first make
        (DODGE/RAM), another name of the same make (HARLEY/DAVIDSON, TOYOTA/SCION), a rare make (see below), or a pair in
        RELATED_MAKES whose one names the other's line (VESPA/PIAGGIO)."""
        idx = self.index(make)
        own = {squash(x) for x in re.split(r"[\s-]+", make)}
        spots = [0] + [i + 1 for i, w in enumerate(rest) if w == "OR"]
        for i in spots:
            words = rest[i:i + 3]
            if not words or squash(words[0]) in idx or squash(words[0]) in own or squash(words[0]) in GENERIC:
                continue
            hit = self.find_make(words)
            if not hit or hit[0] == make or frozenset((make, hit[0])) in RELATED_MAKES:
                continue
            # Only a common make (COMMON_MAKE_ROWS rows spelled exactly), by its name, an alias of four letters or more,
            # or a misspelling of seven letters or more (CHRSYLER): rare vPIC makes share names with models (GENESIS,
            # SPYDER, SPARK), and HD or SUB is a model too.
            if hit[2] == "fuzzy":
                sure = len(squash(words[0])) >= 7
            else:
                sure = hit[0] in self.common_exact and (hit[2] == "vpic" or len(squash("".join(words[:hit[3]]))) >= 4)
            if sure:
                return hit[0]
        return None

    def _model_index_all(self):
        """{squashed model: set of (make, model)} over the common makes and every alias's make, built once."""
        if getattr(self, "_all", None) is None:
            makes = {self._make_of(k)[0] for k in self.common if self._make_of(k)}
            makes = {m for m in makes if self.is_car_maker(m)}
            allx = {}
            for make in sorted(makes):
                for k, v in self.index(make).items():
                    allx.setdefault(k, set()).add((make, v))
            self._all = allx
        return self._all

    def is_car_maker(self, make):
        """vPIC lists the make as a maker of cars (types unknown counts as no)."""
        return "car" in (self.types.get(make) or ())

    def model_first(self, segs):
        """(make, model) for a string that starts with a model and names no make before it (EQUINOX/CHEVY, CAMRY/4D).

        Strict, because a lone word is often a bicycle or scooter brand: the first segment is the model plus only trim,
        colour or body words, and every later segment is the model's make (or a related one) or only such words."""
        first = segs[0]
        allx = self._model_index_all()
        for n in (3, 2, 1):
            if len(first) < n:
                continue
            el = self.model_elsewhere(first[:n])
            if not el or squash("".join(first[:n])) not in allx:
                continue
            filler = lambda ws: all(squash(w) in GENERIC or squash(w) in TRIMS or squash(w) in COLOURS for w in ws)
            if not filler(first[n:]):
                return None
            for seg in segs[1:]:
                if filler(seg):
                    continue
                h = self.find_make(seg)
                if not h or (h[0] != el[0] and frozenset((h[0], el[0])) not in RELATED_MAKES) or not filler(seg[h[3]:]):
                    return None
            return el
        return None

    def model_elsewhere(self, words):
        """(make, model) when the leading one to three words are exactly a model of one common make and of no other.

        For a make the officer got wrong (BUICK MARINER: the Mariner is a Mercury) or left out (EQUINOX/CHEVY with the
        model first). Words of four letters or more only, and never a body or generic word, so a short code is not
        read as some make's model."""
        words = [w for w in words if squash(w) and squash(w) not in COLOURS and squash(w) not in SKIP_WORDS]
        if not words or squash(words[0]) in GENERIC or squash(words[0]) in BICYCLE_WORDS:
            return None
        allx = self._model_index_all()
        for n in (3, 2, 1):
            if len(words) >= n:
                k = squash("".join(words[:n]))
                if len(k) >= 4 and k.isalpha() and k not in GENERIC_MODELS and k not in NOT_MODEL_WORDS and k in allx:
                    hits = {m for m, _ in allx[k]}
                    if len(hits) == 1:
                        return sorted(allx[k])[0]
                    return None
        return None

    # -- the whole string ----------------------------------------------------------------------------
    def parse(self, raw):
        """The Parse of a raw string; the same as parse_key(lookup_key(raw))."""
        return self.parse_key(lookup_key(raw))

    def parse_key(self, key):
        segs = [seg.split(" ") for seg in key.split("/") if seg]
        words = [w for seg in segs for w in seg]
        if not words or all(squash(w) in GENERIC for w in words):
            return Parse(reason="no make named", body=body_named(words))
        # A leading generic word ("OTHER/HONDA") is skipped, unless it is a make ("AUTO CAR" is Autocar).
        while len(segs) > 1 and all(squash(w) in GENERIC for w in segs[0]) and not self.find_make(segs[0]):
            segs = segs[1:]
        # The make is read from the first segment when the officer used separators, so a model in the
        # second segment is never taken for part of the make.
        first = segs[0]
        hit = self.find_make(first)
        if not hit:
            # The model first, with the make after it or not at all (EQUINOX/CHEVY): read when the first segment is a
            # model of exactly one common make and no other segment names a different make.
            if any(squash(w) in BICYCLE_WORDS for w in words):
                return Parse(reason="make not recognised", body=body_named(words))
            el = self.model_first(segs)
            if el:
                return Parse(make=el[0], model=el[1], make_how="from_model", model_how="exact")
            # A first word several makes begin with (ROYAL: Royal Enfield or Royal Alloy) names the one whose model
            # the rest of the text is (ROYAL/CONT GT is a Continental GT); otherwise no make.
            cands = SHARED_FIRST_WORDS.get(squash("".join(first)), ())
            rest = [w for seg in segs[1:] for w in seg]
            cands = [self.makes[squash(mk)] for mk in cands if squash(mk) in self.makes]
            reads = [(mk, self.find_model(mk, rest, None)[0]) for mk in cands]
            reads = [(mk, m) for mk, m in reads if m]
            if len(reads) == 1:
                return Parse(make=reads[0][0], model=reads[0][1], make_how="from_model", model_how="exact")
            return Parse(reason="make not recognised", body=body_named(words))
        make, prefix, how, used = hit
        rest = first[used:] + [w for seg in segs[1:] for w in seg]
        other = self._other_make(make, rest)
        if other and (make, other) in BADGE_UNDER_PARENT:
            # BMW/MINI COOPER: the parent company first, then the badge, which is the make vPIC files the model under.
            i = next(i for i in range(len(rest)) if self._make_of(squash(rest[i])) and self._make_of(squash(rest[i]))[0] == other)
            model, mhow = self.find_model(other, rest[i + 1:], None)
            return Parse(make=other, model=model, make_how=how, model_how=mhow if model else None,
                         reason=None if model else mhow)
        if other:
            return Parse(reason="two makes named (%s, %s)" % (make, other))
        model, mhow = self.find_model(make, rest, prefix)
        if model is None and mhow == "model not in vPIC for this make":
            # A model of another make where the officer named this one (BUICK MARINER: the Mariner is a Mercury). The
            # model words are surer than the make: read the model's make.
            el = self.model_elsewhere(rest)
            if el and el[0] != make and self.is_car_maker(make) and (make in self.common_exact or how == "alias"):
                return Parse(make=el[0], model=el[1], make_how="from_model", model_how="exact")
        if model is None:
            return Parse(make=make, make_how=how, reason=mhow, body=body_named(rest))
        return Parse(make=make, model=model, make_how=how, model_how=mhow)
