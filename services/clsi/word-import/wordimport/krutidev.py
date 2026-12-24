"""Hindi typed in Kruti Dev and DevLys, turned into Unicode.

These fonts draw Hindi letters in the places of Latin ones: the file says
"fgUnh" and only the font makes it look like हिन्दी. Letters are also stored in
the order they are typed on a Remington keyboard: the short i comes before its
consonant and the r above a letter comes after it. Both are put in order here.
"""

import re

HALANT, NUKTA = '\u094d', '\u093c'
SHORT_I, R_ABOVE = '\x01', '\x02'

LETTERS = {
    # consonants; the ones that end in a halant become whole with "k"
    'd': 'क', 'D': 'क्', '[': 'ख्', 'x': 'ग', 'X': 'ग्', '?': 'घ्', 'Ä': 'घ', '³': 'ङ',
    'p': 'च', 'P': 'च्', 'N': 'छ', 't': 'ज', 'T': 'ज्', '>': 'झ', '÷': 'झ्', 'Ö': 'झ्', '¥': 'ञ',
    'V': 'ट', 'B': 'ठ', 'M': 'ड', '<': 'ढ', '.': 'ण्', 'r': 'त', 'R': 'त्', 'F': 'थ्', 'n': 'द',
    '/': 'ध्', 'è': 'ध्', 'Ë': 'ध्', 'u': 'न', 'U': 'न्', 'i': 'प', 'I': 'प्', 'Q': 'फ', '¶': 'फ्',
    'c': 'ब', 'C': 'ब्', 'H': 'भ्', 'Ò': 'भ', 'e': 'म', 'E': 'म्', ';': 'य', '¸': 'य्', 'j': 'र',
    'y': 'ल', 'Y': 'ल्', 'G': 'ळ', 'o': 'व', 'O': 'व्', "'": 'श्', 'Ü': 'श्', '"': 'ष्',
    'l': 'स', 'L': 'स्', 'g': 'ह', 'º': 'ह्',
    # joined consonants
    '{': 'क्ष्', '=': 'त्र', '«': 'त्र्', 'K': 'ज्ञ', 'J': 'श्र', 'Ù': 'त्त्', 'ä': 'क्त', '–': 'दृ',
    '—': 'कृ', 'Ñ': 'कृ', 'é': 'न्न', '™': 'न्न्', 'à': 'ह्न', 'á': 'ह्य', 'â': 'हृ', 'ã': 'ह्म',
    'í': 'द्द', 'Ì': 'द्द', '|': 'द्य', '}': 'द्व', 'Ø': 'क्र', 'Ý': 'फ्र', 'æ': 'द्र', 'ç': 'प्र',
    'Á': 'प्र', '#': 'रु', ':': 'रू', 'ô': 'क्क', 'ê': 'ट्ट', 'Í': 'ट्ट', 'ë': 'ट्ठ', 'Î': 'ट्ठ',
    'ì': 'ड्ड', 'Ï': 'ड्ड', 'ï': 'ड्ढ', 'Ô': 'ड्ढ', ')': 'द्ध', 'î': '्य', 'Ó': '्य', 'ª': '्र', 'z': '्र',
    # vowels
    'v': 'अ', 'b': 'इ', 'Ã': 'ईं', 'm': 'उ', 'Å': 'ऊ', ',': 'ए', '_': 'ऋ', 'k': 'ा', 'h': 'ी', 'È': 'ीं',
    'q': 'ु', 'w': 'ू', '`': 'ृ', 's': 'े', 'S': 'ै', 'a': 'ं', '¡': 'ँ', '%': 'ः', 'W': 'ॅ', '‚': 'ॉ',
    '~': HALANT, '+': NUKTA, '·': 'ऽ', 'f': SHORT_I, 'Z': R_ABOVE, '±': R_ABOVE + 'ं',
    'Æ': 'र्' + SHORT_I, 'Ç': SHORT_I + 'ं', '¯': SHORT_I + 'ं', 'É': 'र्' + SHORT_I + 'ं', 'Ê': 'ी' + R_ABOVE,
    # digits and marks
    'å': '०', 'ƒ': '१', '„': '२', '…': '३', '†': '४', '‡': '५', 'ˆ': '६', '‰': '७', 'Š': '८', '‹': '९',
    '^': '‘', '*': '’', 'Þ': '“', 'ß': '”', '(': ';', '¼': '(', '½': ')', '¿': '{', 'À': '}', '¾': '=',
    'A': '।', '-': '.', '&': '-', 'Œ': '॰', 'ñ': '॰', ']': ',', '@': '/', '\\': '?', '¬': '-',
}
CONSONANT = f'[क-ह]{NUKTA}?'
CLUSTER = f'{CONSONANT}(?:{HALANT}{CONSONANT})*'
SIGNS = '[\u093e-\u094c\u0901-\u0903]*'
JOINED = [
    (HALANT + NUKTA, NUKTA + HALANT), (HALANT + 'ा', ''),
    ('ाे', 'ो'), ('ाै', 'ौ'), ('ाॅ', 'ॉ'), ('अा', 'आ'), ('अो', 'ओ'), ('अौ', 'औ'), ('अॉ', 'ऑ'), ('आे', 'ओ'),
    ('आै', 'औ'), ('आॅ', 'ऑ'), ('एे', 'ऐ'), ('इ' + R_ABOVE, 'ई'),
]


def to_unicode(text):
    # Word may store the letters of such a font in a private area
    text = ''.join(chr(ord(c) - 0xF000) if '\uf020' <= c <= '\uf0ff' else c for c in text)
    out = ''.join(LETTERS.get(c, c) for c in text)
    # a halant and its "k", also with a nukta between them
    out = out.replace(HALANT + NUKTA + 'ा', NUKTA)
    for old, new in JOINED:
        out = out.replace(old, new)
    # The anusvara of "fa" stands after the short i
    out = re.sub(f'{SHORT_I}(ं?)({CLUSTER})', r'\2ि\1', out)
    out = re.sub(f'({CLUSTER})({SIGNS}){R_ABOVE}', r'र्\1\2', out)
    return out.replace(SHORT_I, 'ि').replace(R_ABOVE, 'र्')
