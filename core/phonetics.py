"""Phoneme-level reading analysis (axis B): our own G2P + CTC posteriors + GOP + phonetic edit ops.

Pipeline for one word (all pure numpy, testable without models):
1. `g2p_variants`: vocalized Arabic word -> expected phoneme sequences (pause form, full form,
   with/without hamzat al-wasl). Symbols follow the scheme of the phoneme model
   `MostafaMaroof/wav2vec2-arabic-phoneme-asr` (Halabi / IqraEval style).
2. `class_logprobs`: model frame logits -> log posteriors over merged phoneme classes
   (emphatic vowel allophones A/AA/I/U merged with a/aa/i/u, sh=$, th=^, sil and | merged into blank).
3. `ctc_viterbi`: forced alignment of each variant; the best-scoring variant is the expected reading.
4. GOP per expected phoneme: best frame margin log p(expected) - log p(best competitor).
5. Free greedy decoding + phonetic edit alignment (substitution, deletion, insertion, adjacent swap,
   vowel length, gemination) -> operations. An operation is kept only when the forced-alignment GOP of
   the expected phoneme also says it is weak, so free-decoding noise alone never raises an error.

STATUS: thresholds below are uncalibrated engineering guesses (version `PH_VERSION`). They must be
calibrated from teacher labels; confidence is shown to teachers as a band marked "uncalibrated".
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Dict, Iterable, List, Optional, Sequence, Tuple

import numpy as np

PH_VERSION = "ph-0.1"

# ---------------------------------------------------------------- phoneme inventory
SHORT_VOWELS = ("a", "i", "u")
LONG_VOWELS = ("aa", "ii", "uu")
VOWELS = set(SHORT_VOWELS + LONG_VOWELS)
WILDCARD = "?"  # unknown short vowel (letter left without a mark): any of a/i/u

BASE_CONSONANTS = (
    "<", "b", "t", "^", "j", "H", "x", "d", "*", "r", "z", "s", "$", "S", "D", "T", "Z",
    "E", "g", "f", "q", "k", "l", "m", "n", "h", "w", "y", "p", "v",
)

LETTER_TO_CONS: Dict[str, str] = {
    "ء": "<", "أ": "<", "إ": "<", "ؤ": "<", "ئ": "<",
    "ب": "b", "ت": "t", "ث": "^", "ج": "j", "ح": "H", "خ": "x", "د": "d", "ذ": "*",
    "ر": "r", "ز": "z", "س": "s", "ش": "$", "ص": "S", "ض": "D", "ط": "T", "ظ": "Z",
    "ع": "E", "غ": "g", "ف": "f", "ق": "q", "ك": "k", "ل": "l", "م": "m", "ن": "n",
    "ه": "h", "و": "w", "ي": "y", "ة": "t", "پ": "p", "ڤ": "v", "گ": "g",
}

CONS_TO_LETTER: Dict[str, str] = {
    "<": "ء", "b": "ب", "t": "ت", "^": "ث", "j": "ج", "H": "ح", "x": "خ", "d": "د", "*": "ذ",
    "r": "ر", "z": "ز", "s": "س", "$": "ش", "S": "ص", "D": "ض", "T": "ط", "Z": "ظ", "E": "ع",
    "g": "غ", "f": "ف", "q": "ق", "k": "ك", "l": "ل", "m": "م", "n": "ن", "h": "ه", "w": "و",
    "y": "ي", "p": "پ", "v": "ڤ",
}

SUN_LETTERS = set("تثدذرزسشصضطظلن")

FATHA, DAMMA, KASRA = "َ", "ُ", "ِ"
FATHATAN, DAMMATAN, KASRATAN = "ً", "ٌ", "ٍ"
SHADDA, SUKUN, DAGGER_ALIF = "ّ", "ْ", "ٰ"
MADDA, HAMZA_ABOVE, HAMZA_BELOW = "ٓ", "ٔ", "ٕ"
WASLA_ALIF, TATWEEL = "ٱ", "ـ"
MARKS = {FATHA, DAMMA, KASRA, FATHATAN, DAMMATAN, KASRATAN, SHADDA, SUKUN, DAGGER_ALIF, MADDA, HAMZA_ABOVE, HAMZA_BELOW}
VOWEL_MARK = {FATHA: "a", DAMMA: "u", KASRA: "i", FATHATAN: "a", DAMMATAN: "u", KASRATAN: "i"}
TANWEEN = {FATHATAN, DAMMATAN, KASRATAN}
ARABIC_LETTERS = set(LETTER_TO_CONS) | {"ا", "آ", "ى", WASLA_ALIF}

# Documented Kuwaiti/Gulf realizations (AGENTS.md): qaf -> [g], jim -> [y]. The model's `g` also covers
# ghayn, and some speakers render qaf as k/j: kept as an unvalidated assumption, sent to the teacher.
DIALECT_PHONE_PAIRS = {("q", "g"), ("q", "k"), ("q", "j"), ("j", "y"), ("g", "q")}

# Irregular spellings: key = undiacritized word, value = phonemes (pause form).
LEXICON: Dict[str, str] = {
    "هذا": "h aa * aa", "هذه": "h aa * i h", "هذان": "h aa * aa n", "هذين": "h aa * a y n",
    "ذلك": "* aa l i k", "ذلكم": "* aa l i k u m", "لكن": "l aa k i n", "الله": "< a l l aa h",
    "هؤلاء": "h aa < u l aa <", "أولئك": "< u l aa < i k", "طه": "T aa h aa",
}


def gem(cons: str) -> str:
    return cons + cons


def base_of(tok: str) -> str:
    """Consonant base of a (possibly geminate) token, e.g. 'bb' -> 'b'."""
    if tok in VOWELS or tok == WILDCARD:
        return tok
    if len(tok) == 2 and tok[0] == tok[1]:
        return tok[0]
    return tok


def is_vowel(tok: str) -> bool:
    return tok in VOWELS or tok == WILDCARD


def strip_marks(word: str) -> str:
    return "".join(c for c in word if c not in MARKS and c != TATWEEL)


# ---------------------------------------------------------------- G2P
@dataclass
class _Unit:
    ch: str
    vowel: Optional[str] = None
    tanween: bool = False
    sukun: bool = False
    shadda: bool = False
    dagger: bool = False


def _parse(word: str) -> List[_Unit]:
    units: List[_Unit] = []
    for c in word:
        if c == TATWEEL:
            continue
        if c in MARKS:
            if not units:
                continue
            u = units[-1]
            if c in VOWEL_MARK:
                u.vowel = VOWEL_MARK[c]
                u.tanween = c in TANWEEN
            elif c == SHADDA:
                u.shadda = True
            elif c == SUKUN:
                u.sukun = True
            elif c == DAGGER_ALIF:
                u.dagger = True
            elif c == MADDA and u.ch == "ا":
                u.ch = "آ"
            elif c == HAMZA_ABOVE and u.ch == "ا":
                u.ch = "أ"
            elif c == HAMZA_BELOW and u.ch == "ا":
                u.ch = "إ"
            continue
        if c in ARABIC_LETTERS:
            units.append(_Unit("ا" if c == WASLA_ALIF else c))
    return units


@dataclass
class G2PResult:
    full: List[str]
    pause: List[List[str]]  # one or more pause renderings
    wasl_len: int = 0  # leading tokens that are an optional hamzat al-wasl ("<", vowel)
    has_wildcard: bool = False


def _article_span(units: List[_Unit]) -> Tuple[int, int]:
    """Return (alif_index, lam_index) of the definite article, or (-1, -1)."""
    for start in range(0, 3):
        if start + 2 >= len(units):
            break
        if any(units[j].ch not in "وفبك" for j in range(start)):
            break  # only clitic letters may precede the article
        alif, lam = units[start], units[start + 1]
        stem_len = len(units) - (start + 2)
        if start and stem_len < 2:
            break  # "والد" is a word, not wa + al + d
        if alif.ch == "ا" and alif.vowel is None and lam.ch == "ل" and lam.vowel is None and not lam.shadda:
            return start, start + 1
    return -1, -1


def g2p(word: str) -> G2PResult:
    """Vocalized Arabic word -> expected phonemes (full + pause renderings)."""
    bare = strip_marks(word)
    if bare in LEXICON:
        toks = LEXICON[bare].split()
        wl = 2 if bare == "الله" else 0
        return G2PResult(full=list(toks), pause=[list(toks)], wasl_len=wl)

    units = _parse(word)
    if not units:
        return G2PResult(full=[], pause=[[]])

    out: List[str] = []
    unit_start: List[int] = []
    art_alif, art_lam = _article_span(units)
    silent: set = set()
    force_gem: set = set()
    wasl_len = 0
    if art_alif >= 0:
        if art_alif > 0:
            silent.add(art_alif)
        nxt = units[art_lam + 1]
        if nxt.ch in SUN_LETTERS:
            silent.add(art_lam)
            force_gem.add(art_lam + 1)
        else:
            units[art_lam].sukun = True
    # "لل" + sun letter with shadda (لِلشَّارِعِ): second lam is silent
    for k in range(1, len(units) - 1):
        u = units[k]
        if u.ch == "ل" and u.vowel is None and not u.sukun and not u.shadda and units[k + 1].shadda and units[k + 1].ch in SUN_LETTERS:
            silent.add(k)

    wildcard = False
    n = len(units)
    for k, u in enumerate(units):
        unit_start.append(len(out))
        if k in silent:
            continue
        last = k == n - 1
        nxt = units[k + 1] if not last else None
        prev_tok = out[-1] if out else None

        # ---- alif family
        if u.ch == "ا":
            if k == 0:  # hamzat al-wasl at word start
                v = "a" if k == art_alif else (u.vowel or "i")
                out.extend(["<", v])
                wasl_len = 2
            elif prev_tok in ("uu",) or (prev_tok == "n" and k >= 1 and units[k - 1].tanween):
                pass  # waw al-jamaa alif / tanween-fath carrier
            elif prev_tok == "a":
                out[-1] = "aa"
            elif prev_tok is None or prev_tok in VOWELS:
                out.append("aa")
            elif prev_tok == WILDCARD:
                out[-1] = "aa"
            else:
                out.append("aa")
            continue
        if u.ch == "آ":
            out.extend(["<", "aa"])
            continue
        if u.ch == "ى":
            if prev_tok == "n" and k >= 1 and units[k - 1].tanween:
                pass
            elif prev_tok in ("a", WILDCARD):
                out[-1] = "aa"
            else:
                out.append("aa")
            continue

        # ---- weak letters as long vowels
        if u.ch in "وي" and not u.shadda and (u.vowel is None) and not (k == 0):
            long_v, short_v = ("uu", "u") if u.ch == "و" else ("ii", "i")
            if prev_tok == short_v or prev_tok == WILDCARD:
                out[-1] = long_v
                continue
            if prev_tok is not None and prev_tok not in VOWELS and not u.sukun:
                out.append(long_v)  # unvocalized consonant + weak letter: read as long vowel
                continue
            # after fatha (diphthong) or explicit sukun: consonant
            out.append("w" if u.ch == "و" else "y")
            continue

        # ---- consonants (incl. hamza seats, ta marbuta)
        cons = LETTER_TO_CONS.get(u.ch)
        if cons is None:
            continue
        out.append(gem(cons) if (u.shadda or k in force_gem) else cons)
        vowel = u.vowel
        if vowel is None and u.ch == "إ":
            vowel = "i"
        if vowel is None and u.ch == "أ" and k == 0:
            vowel = "a"
        if vowel is not None:
            out.append(vowel)
            if u.tanween:
                out.append("n")
        elif not u.sukun and not last:
            # unmarked consonant: infer from the next letter, else unknown vowel
            if nxt is not None and nxt.ch in ("ا", "ى") and nxt.vowel is None:
                out.append("a")
            elif nxt is not None and nxt.ch in "وي" and nxt.vowel is None and not nxt.shadda:
                pass  # the weak letter becomes the long vowel
            elif k in silent or (k == art_lam):
                pass
            else:
                out.append(WILDCARD)
                wildcard = True
        if u.dagger:
            if out and out[-1] == "a":
                out[-1] = "aa"
            else:
                out.append("aa")

    full = out
    pause = _pause_forms(units, unit_start, full)
    return G2PResult(full=full, pause=pause, wasl_len=wasl_len, has_wildcard=wildcard)


def _pause_forms(units: List[_Unit], unit_start: List[int], full: List[str]) -> List[List[str]]:
    """Waqf: drop the final case vowel; fathatan -> aa; ta marbuta -> h or nothing."""
    if not full:
        return [[]]
    last = units[-1]
    if last.ch == "ة":
        pre = full[: unit_start[-1]]
        return [pre + ["h"], pre]
    toks = list(full)
    if last.ch in ("ا", "ى") and len(units) >= 2 and units[-2].tanween and toks[-2:] == ["a", "n"]:
        return [toks[:-2] + ["aa"]]
    if last.tanween and toks and toks[-1] == "n":
        if last.vowel == "a":
            return [toks[:-2] + ["aa"]]
        return [toks[:-2]]
    if toks[-1] in SHORT_VOWELS or toks[-1] == WILDCARD:
        return [toks[:-1]]
    return [toks]


def g2p_variants(word: str) -> List[Tuple[str, List[str]]]:
    """All plausible renderings: pause/full x with/without hamzat al-wasl. First = default."""
    r = g2p(word)
    cands: List[Tuple[str, List[str]]] = []
    for i, p in enumerate(r.pause):
        cands.append((f"pause{i or ''}", p))
    cands.append(("full", r.full))
    if r.wasl_len:
        for name, toks in list(cands):
            cands.append((name + "_nowasl", toks[r.wasl_len:]))
    units = _parse(word)
    if len(units) > 2 and units[0].ch == "و" and units[0].vowel == "a":
        # conjunction wa- reduced to a glide in connected speech ("...mu w-qalaman")
        for name, toks in list(cands):
            if toks[:2] == ["w", "a"]:
                cands.append((name + "_wglide", ["w"] + toks[2:]))
    seen, uniq = set(), []
    for name, toks in cands:
        key = tuple(toks)
        if toks and key not in seen:
            seen.add(key)
            uniq.append((name, toks))
    return uniq


# ---------------------------------------------------------------- posterior classes
MODEL_TOKEN_TO_CLASS = {
    "A": "a", "AH": "a", "AA": "aa", "I": "i", "II": "ii", "U": "u", "UU": "uu",
    "sh": "$", "th": "^", "sil": None, "|": None,
    "[PAD]": None, "[UNK]": None, "<pad>": None, "<unk>": None, "<ctc>": None, "<s>": None, "</s>": None,
}


# Glides: consonantal w/y and the vowels u/i are one gesture in connected speech ("...m u wa-q..." is
# often emitted as "u q"). For scoring an expected w/y, its vowel counterparts count as the same sound.
GLIDES: Dict[str, Tuple[str, ...]] = {"w~": ("w", "u", "uu"), "y~": ("y", "i", "ii")}
GLIDE_OF = {"w": "w~", "y": "y~"}


def build_classes() -> List[str]:
    classes = ["<blank>"] + list(SHORT_VOWELS) + list(LONG_VOWELS)
    for c in BASE_CONSONANTS:
        classes.append(c)
        classes.append(gem(c))
    classes.append(WILDCARD)
    classes.extend(GLIDES)
    return classes


CLASSES: List[str] = build_classes()
CLASS_INDEX: Dict[str, int] = {c: i for i, c in enumerate(CLASSES)}
_WILD_IDX = CLASS_INDEX[WILDCARD]
_PSEUDO = {CLASS_INDEX[WILDCARD]} | {CLASS_INDEX[g] for g in GLIDES}
_MEMBERS = {CLASS_INDEX[g]: [CLASS_INDEX[m] for m in ms] for g, ms in GLIDES.items()}


def _logsumexp(x: np.ndarray, axis: int) -> np.ndarray:
    m = np.max(x, axis=axis, keepdims=True)
    m = np.where(np.isfinite(m), m, 0.0)
    return np.squeeze(m, axis=axis) + np.log(np.sum(np.exp(x - m), axis=axis))


def class_logprobs(logits: np.ndarray, id2tok: Dict[int, str]) -> np.ndarray:
    """Model logits (T x V) -> log posteriors over CLASSES (T x C). Missing classes get -inf."""
    logits = np.asarray(logits, dtype=np.float64)
    lp = logits - _logsumexp(logits, axis=1)[:, None]
    members: Dict[int, List[int]] = {}
    for vid, tok in id2tok.items():
        if vid >= lp.shape[1]:
            continue
        cls = MODEL_TOKEN_TO_CLASS.get(tok, tok)
        ci = 0 if cls is None else CLASS_INDEX.get(cls)
        if ci is None:
            continue
        members.setdefault(ci, []).append(vid)
    out = np.full((lp.shape[0], len(CLASSES)), -np.inf)
    for ci, vids in members.items():
        out[:, ci] = _logsumexp(lp[:, vids], axis=1)
    out[:, _WILD_IDX] = _logsumexp(out[:, [CLASS_INDEX[v] for v in SHORT_VOWELS]], axis=1)
    for gi, ms in _MEMBERS.items():
        out[:, gi] = _logsumexp(out[:, ms], axis=1)
    return out


# ---------------------------------------------------------------- CTC forced alignment
NEG = -1e30


def ctc_viterbi(lp: np.ndarray, target: Sequence[int], free_edges: bool = False) -> Tuple[float, Optional[np.ndarray]]:
    """Best CTC path. Returns (log score, state per frame): 2k+1 = target k, even = blank, -1 = outside.

    free_edges: the word may start and end anywhere in the window; frames outside it are "filler"
    scored at the best class of that frame, so phonemes of neighbouring words leaking into the
    window are not forced onto this word.
    """
    T = lp.shape[0]
    L = len(target)
    if L == 0:
        return float(np.sum(lp[:, 0])), np.zeros(T, dtype=np.int64)
    S = 2 * L + 1
    ext = np.zeros(S, dtype=np.int64)
    ext[1::2] = target
    need = L + sum(1 for a, b in zip(target, target[1:]) if a == b)
    if T < need:
        return NEG, None
    lpe = np.where(np.isfinite(lp), lp, NEG)
    skip_ok = np.zeros(S, dtype=bool)
    for s in range(3, S, 2):
        skip_ok[s] = ext[s] != ext[s - 2]
    if free_edges:
        cols = [i for i in range(lp.shape[1]) if i not in _PSEUDO]
        fill = np.max(lpe[:, cols], axis=1)
        prefix = np.concatenate(([0.0], np.cumsum(fill)))  # prefix[t] = filler score of frames < t
    dp = np.full(S, NEG)
    dp[0] = lpe[0, 0]
    dp[1] = lpe[0, ext[1]]
    bp = np.zeros((T, S), dtype=np.int8)  # 0 stay, 1 from s-1, 2 from s-2, 3 entered from filler
    best_end, best_end_t, best_end_s = NEG, T - 1, S - 1
    if free_edges:
        for s_end in (S - 1, S - 2):
            v = dp[s_end] + (prefix[T] - prefix[1])
            if v > best_end:
                best_end, best_end_t, best_end_s = v, 0, s_end
    for t in range(1, T):
        prev1 = np.concatenate(([NEG], dp[:-1]))
        prev2 = np.concatenate(([NEG, NEG], dp[:-2]))
        prev2 = np.where(skip_ok, prev2, NEG)
        cand = [dp, prev1, prev2]
        if free_edges:
            enter = np.full(S, NEG)
            enter[0] = enter[1] = prefix[t]
            cand.append(enter)
        stack = np.stack(cand)
        arg = np.argmax(stack, axis=0)
        dp = stack[arg, np.arange(S)] + lpe[t, ext]
        bp[t] = arg
        if free_edges:
            for s_end in (S - 1, S - 2):
                v = dp[s_end] + (prefix[T] - prefix[t + 1])
                if v > best_end:
                    best_end, best_end_t, best_end_s = v, t, s_end
    if free_edges:
        score, t_end, s = float(best_end), best_end_t, best_end_s
    else:
        s = S - 1 if dp[S - 1] >= dp[S - 2] else S - 2
        score, t_end = float(dp[s]), T - 1
    if score <= NEG / 2:
        return NEG, None
    states = np.full(T, -1, dtype=np.int64)
    t = t_end
    while t >= 0:
        states[t] = s
        move = int(bp[t, s]) if t > 0 else 3
        if move == 3:
            break
        s -= move
        t -= 1
    return score, states


def greedy_decode(lp: np.ndarray) -> List[Tuple[str, int, int, float]]:
    """Free decoding: (class, first_frame, last_frame, peak log posterior) per emitted phoneme."""
    cols = [i for i in range(len(CLASSES)) if i not in _PSEUDO]
    sub = lp[:, cols]
    best = np.argmax(sub, axis=1)
    out: List[Tuple[str, int, int, float]] = []
    prev = -1
    for t, b in enumerate(best):
        ci = cols[b]
        if ci != prev and ci != 0:
            out.append((CLASSES[ci], t, t, float(lp[t, ci])))
        elif ci == prev and ci != 0 and out:
            c, f0, _, pk = out[-1]
            out[-1] = (c, f0, t, max(pk, float(lp[t, ci])))
        prev = ci
    return out


# ---------------------------------------------------------------- phonetic edit alignment
def sub_cost(e: str, o: str) -> Tuple[float, str]:
    if e == o or (e == WILDCARD and o in SHORT_VOWELS) or (e in GLIDE_OF and o in GLIDES[GLIDE_OF[e]]):
        return 0.0, "match"
    ev, ov = is_vowel(e), is_vowel(o)
    if ev and ov:
        if e[0] == o[0]:
            return 0.4, "vowel_length"
        return 0.5, "vowel"
    if ev != ov:
        return 1.3, "mixed"
    if base_of(e) == base_of(o):
        return 0.4, "gemination"
    if (base_of(e), base_of(o)) in DIALECT_PHONE_PAIRS:
        return 0.3, "dialect"
    return 0.8, "consonant"


def indel_cost(tok: str) -> float:
    return 0.6 if is_vowel(tok) else 1.0


@dataclass
class Op:
    op: str  # sub | del | ins | swap
    kind: str  # vowel | vowel_length | gemination | dialect | consonant | mixed
    exp_idx: int = -1  # index into expected (first of two for swap)
    obs_idx: int = -1
    exp: str = ""
    obs: str = ""


def edit_ops(expected: Sequence[str], observed: Sequence[str]) -> List[Op]:
    n, m = len(expected), len(observed)
    D = np.zeros((n + 1, m + 1))
    for i in range(1, n + 1):
        D[i, 0] = D[i - 1, 0] + indel_cost(expected[i - 1])
    for j in range(1, m + 1):
        D[0, j] = D[0, j - 1] + indel_cost(observed[j - 1])
    for i in range(1, n + 1):
        for j in range(1, m + 1):
            c, _ = sub_cost(expected[i - 1], observed[j - 1])
            best = min(D[i - 1, j - 1] + c, D[i - 1, j] + indel_cost(expected[i - 1]), D[i, j - 1] + indel_cost(observed[j - 1]))
            if (
                i > 1 and j > 1
                and expected[i - 1] == observed[j - 2] and expected[i - 2] == observed[j - 1]
                and expected[i - 1] != expected[i - 2]
                and not is_vowel(expected[i - 1]) and not is_vowel(expected[i - 2])
            ):
                best = min(best, D[i - 2, j - 2] + 0.8)
            D[i, j] = best
    ops: List[Op] = []
    i, j = n, m
    while i > 0 or j > 0:
        if (
            i > 1 and j > 1
            and expected[i - 1] == observed[j - 2] and expected[i - 2] == observed[j - 1]
            and expected[i - 1] != expected[i - 2]
            and not is_vowel(expected[i - 1]) and not is_vowel(expected[i - 2])
            and np.isclose(D[i, j], D[i - 2, j - 2] + 0.8)
        ):
            ops.append(Op("swap", "consonant", i - 2, j - 2, expected[i - 2] + expected[i - 1], observed[j - 2] + observed[j - 1]))
            i, j = i - 2, j - 2
            continue
        if i > 0 and j > 0:
            c, kind = sub_cost(expected[i - 1], observed[j - 1])
            if np.isclose(D[i, j], D[i - 1, j - 1] + c):
                if kind != "match":
                    ops.append(Op("sub", kind, i - 1, j - 1, expected[i - 1], observed[j - 1]))
                i, j = i - 1, j - 1
                continue
        if i > 0 and np.isclose(D[i, j], D[i - 1, j] + indel_cost(expected[i - 1])):
            tok = expected[i - 1]
            ops.append(Op("del", "vowel" if is_vowel(tok) else "consonant", i - 1, j, tok, ""))
            i -= 1
            continue
        tok = observed[j - 1]
        ops.append(Op("ins", "vowel" if is_vowel(tok) else "consonant", i, j - 1, "", tok))
        j -= 1
    ops.reverse()
    return ops


# ---------------------------------------------------------------- word analysis
GOP_THRESHOLD_CONS = -1.0  # uncalibrated
GOP_THRESHOLD_VOWEL = -3.0  # vowels are the model's main confusion (and get reduced in fast speech)
INS_MIN_LOGP = -0.5  # inserted consonant must be emitted with p > ~0.6


def _thr(tok: str) -> float:
    return GOP_THRESHOLD_VOWEL if is_vowel(tok) else GOP_THRESHOLD_CONS


@dataclass
class WordPhonemes:
    expected: List[str]
    variant: str
    observed: List[str]
    gop: List[Optional[float]]
    ops: List[dict] = field(default_factory=list)
    kind: str = "ok"  # ok | vowel | consonant | dialect | swap | omission | addition | unclear
    band: str = "high"  # high | medium | low (uncalibrated)
    strength: float = 0.0
    weak: List[int] = field(default_factory=list)
    score_per_frame: float = 0.0
    version: str = PH_VERSION

    def as_dict(self) -> dict:
        return {
            "expected": " ".join(self.expected),
            "variant": self.variant,
            "observed": " ".join(self.observed),
            "gop": [None if g is None else round(g, 2) for g in self.gop],
            "ops": self.ops,
            "kind": self.kind,
            "band": self.band,
            "strength": round(self.strength, 2),
            "weak": self.weak,
            "score_per_frame": round(self.score_per_frame, 3),
            "version": self.version,
        }


def phone_gop(lp: np.ndarray, states: np.ndarray, target: Sequence[int]) -> List[Optional[float]]:
    """Per target phoneme: max over its frames of log p(expected) - max log p(any other class).

    Blank is a competitor too: otherwise a phoneme that was never said can be parked on a silent
    frame where every non-blank class is equally unlikely and look acceptable.
    """
    out: List[Optional[float]] = []
    nonblank = np.ones(lp.shape[1], dtype=bool)
    nonblank[list(_PSEUDO)] = False
    for k, ci in enumerate(target):
        frames = np.where(states == 2 * k + 1)[0]
        if len(frames) == 0:
            out.append(None)
            continue
        if ci == _WILD_IDX:
            out.append(None)
            continue
        mask = nonblank.copy()
        mask[ci] = False
        mask[_MEMBERS.get(ci, [])] = False
        sub = lp[frames]
        comp = np.max(np.where(mask[None, :], sub, -np.inf), axis=1)
        out.append(float(np.max(sub[:, ci] - comp)))
    return out


def choose_variant(lp: np.ndarray, variants: List[Tuple[str, List[str]]]):
    best = None
    for name, toks in variants:
        tgt = [CLASS_INDEX[GLIDE_OF.get(t, t)] for t in toks if t in CLASS_INDEX]
        score, states = ctc_viterbi(lp, tgt, free_edges=True)
        if states is None:
            continue
        if best is None or score > best[0] + 1e-6:
            best = (score, name, toks, tgt, states)
    return best


def analyze_word_lp(lp: np.ndarray, vocalized_word: str, tashkeel_source: str = "teacher",
                    strict_final_vowel: bool = False) -> Optional[WordPhonemes]:
    """Full phoneme analysis of one word from its slice of class log posteriors.

    strict_final_vowel (letter-sound task): the vowel on the final letter IS the target ("بَ" = b + a),
    so only the full form is scored and the final short vowel is never exempted as a case ending.
    Default (reading) behaviour is unchanged.
    """
    if strict_final_vowel:
        full = g2p(vocalized_word).full
        variants = [("full", full)] if full else []
    else:
        variants = g2p_variants(vocalized_word)
    if not variants or lp.shape[0] < 2:
        return None
    best = choose_variant(lp, variants)
    if best is None:
        return None
    score, name, toks, tgt, states = best
    gop = phone_gop(lp, states, tgt)
    inside = np.where(states >= 0)[0]
    f0 = max(0, int(inside[0]) - 1) if len(inside) else 0
    f1 = min(lp.shape[0], int(inside[-1]) + 2) if len(inside) else lp.shape[0]
    decoded = greedy_decode(lp[f0:f1])  # only the frames the word occupies: neighbours are not "observed"
    observed = [d[0] for d in decoded]
    ops = edit_ops(toks, observed)
    # case ending (final short vowel / tanween of the full form) is not a decoding error: never reported
    case_idx = set()
    if name.startswith("full") and toks and not strict_final_vowel:
        if toks[-1] in SHORT_VOWELS:
            case_idx.add(len(toks) - 1)
        elif toks[-1] == "n" and len(toks) >= 2 and toks[-2] in SHORT_VOWELS:
            case_idx.update({len(toks) - 2, len(toks) - 1})
    ops = [o for o in ops if o.exp_idx not in case_idx or o.op == "ins"]

    weak = [k for k, g in enumerate(gop) if g is not None and g < _thr(toks[k])]
    kept: List[Op] = []
    for o in ops:
        if o.op == "ins":
            # edges: neighbouring words leak into the padded window; inserted short vowels are model jitter
            if o.exp_idx <= 0 or o.exp_idx >= len(toks) or o.kind == "vowel":
                continue
            if decoded[o.obs_idx][3] < INS_MIN_LOGP:
                continue
            kept.append(o)
        elif o.op == "swap":
            g1, g2 = gop[o.exp_idx], gop[o.exp_idx + 1]
            if (g1 is not None and g1 < _thr(toks[o.exp_idx]) / 2) or (g2 is not None and g2 < _thr(toks[o.exp_idx + 1]) / 2):
                kept.append(o)
        else:
            g = gop[o.exp_idx]
            if g is not None and g < _thr(o.exp):
                kept.append(o)

    res = WordPhonemes(expected=list(toks), variant=name, observed=observed, gop=gop, weak=weak,
                       score_per_frame=score / max(lp.shape[0], 1))
    res.ops = [o.__dict__ for o in kept]
    if kept:
        strengths = [abs(gop[o.exp_idx]) for o in kept if o.op != "ins" and gop[o.exp_idx] is not None]
        res.strength = max(strengths) if strengths else 1.0
        kinds = {o.op if o.op in ("swap",) else (o.kind if o.op == "sub" else ("omission" if o.op == "del" else "addition")) for o in kept}
        cons_del = any(o.op == "del" and o.kind == "consonant" for o in kept)
        cons_ins = any(o.op == "ins" and o.kind == "consonant" for o in kept)
        if "swap" in kinds:
            res.kind = "swap"
        elif "consonant" in kinds or "mixed" in kinds:
            res.kind = "consonant"
        elif cons_del:
            res.kind = "omission"
        elif cons_ins:
            res.kind = "addition"
        elif kinds <= {"dialect"}:
            res.kind = "dialect"
        elif kinds & {"vowel", "vowel_length", "gemination", "omission", "addition"}:
            res.kind = "vowel"
        else:
            res.kind = "consonant"
        if res.kind == "dialect":
            res.band = "low"
        elif res.strength >= 4.0:
            res.band = "high"
        elif res.strength >= 2.0:
            res.band = "medium"
        else:
            res.band = "low"
        if res.kind == "vowel" and tashkeel_source != "teacher" and res.band == "high":
            res.band = "medium"  # automatic diacritics may themselves be wrong
    else:
        strong_weak = [k for k in weak if gop[k] is not None and gop[k] < 2 * _thr(toks[k])]
        if strong_weak:
            res.kind = "unclear"
            res.band = "low"
            res.strength = max(abs(gop[k]) for k in strong_weak)
        else:
            valid = [g for g in gop if g is not None]
            m = min(valid) if valid else 0.0
            res.band = "high" if m >= 0.0 else ("medium" if m >= -1.0 else "low")
    return res


_ARTICLE_RE = re.compile(r"^(?:[وفبك]?ال|لل)")


def lenient_indices(word: str, expected: Sequence[str]) -> List[int]:
    """Expected-token indices left out of the word-quality judgement: the hamzat al-wasl ("<" + vowel at a
    bare-alif start) and the lam of the definite article before moon letters. Children and dialects realise
    them variably ("el-", "il-", dropped) and they carry no decoding difficulty of interest; on ASMDD the
    article lam alone was the most frequent phoneme in false alarms on correctly read words."""
    bare = strip_marks(word)
    toks = list(expected)
    if not toks or bare == "الله":
        return []
    idx: List[int] = []
    i = 0
    if bare.startswith("ا") and toks[0] == "<":
        idx += [0, 1] if len(toks) > 1 and toks[1] in VOWELS | {WILDCARD} else [0]
        i = len(idx)
    if _ARTICLE_RE.match(bare):
        start = i + (1 if bare.startswith("لل") or bare[0] in "وفبك" else 0)
        for j in range(start, min(start + 3, len(toks))):
            if toks[j] == "l":
                idx.append(j)
                break
            if toks[j] not in VOWELS:
                if j > start or bare[0] not in "وفبكل":
                    break  # sun letter (assimilated lam) or no article lam in this rendering
    return sorted(set(idx))


def align_passage(lp: np.ndarray, vocalized_words: Sequence[str],
                  strict_final_vowel: bool = False) -> List[Optional[Tuple[int, int]]]:
    """Forced alignment of the whole passage on the phoneme model (alternative to MMS boundaries).

    Returns per word (first_frame, last_frame) of its phonemes, or None if alignment failed.
    strict_final_vowel: align the full form (final vowel included), as the letter-sound task requires.
    """
    target: List[int] = []
    bounds: List[Tuple[int, int]] = []
    for w in vocalized_words:
        if strict_final_vowel:
            toks = g2p(w).full
        else:
            vs = g2p_variants(w)
            toks = vs[0][1] if vs else []
        s = len(target)
        target.extend(CLASS_INDEX[t] for t in toks if t in CLASS_INDEX)
        bounds.append((s, len(target)))
    _, states = ctc_viterbi(lp, target)
    if states is None:
        return [None] * len(vocalized_words)
    lab = np.where(states % 2 == 1, (states - 1) // 2, -1)
    spans: List[Optional[Tuple[int, int]]] = []
    for s, e in bounds:
        frames = np.where((lab >= s) & (lab < e))[0]
        spans.append((int(frames[0]), int(frames[-1])) if len(frames) and e > s else None)
    return spans


# ---------------------------------------------------------------- display helpers
_SHORT_TO_MARK = {"a": FATHA, "i": KASRA, "u": DAMMA}
_LONG_TO_LETTER = {"aa": "ا", "ii": "ي", "uu": "و"}


def tokens_to_arabic(tokens: Iterable[str]) -> str:
    """Approximate vocalized Arabic rendering of phoneme tokens (for teacher display)."""
    out: List[str] = []
    for t in tokens:
        if t in _SHORT_TO_MARK:
            if out:
                out.append(_SHORT_TO_MARK[t])
            continue
        if t in _LONG_TO_LETTER:
            if out and t == "aa":
                out.append(FATHA)
            out.append(_LONG_TO_LETTER[t])
            continue
        if t == WILDCARD:
            continue
        b = base_of(t)
        letter = CONS_TO_LETTER.get(b)
        if not letter:
            continue
        if b == "<":
            letter = "أ"
        out.append(letter)
        if b != t:
            out.append(SHADDA)
    return "".join(out)


def token_letter(tok: str) -> str:
    if tok in _LONG_TO_LETTER:
        return _LONG_TO_LETTER[tok]
    if tok in _SHORT_TO_MARK:
        return {"a": "َ", "i": "ِ", "u": "ُ"}[tok]
    return CONS_TO_LETTER.get(base_of(tok), "")


_AR_WORD_RE = re.compile(r"[ء-ي٠-ٰٱ]+")


def split_words(text: str) -> List[str]:
    return [w for w in text.split() if _AR_WORD_RE.search(w)]
