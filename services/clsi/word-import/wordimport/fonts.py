"""The document's font, as a free font of the same look."""

import re

# Word's name: (pdfLaTeX packages, files for LuaLaTeX, serif?)
TERMES = (r'\usepackage{newtxtext, newtxmath}',
          ('texgyretermes', '-regular.otf -bold.otf -italic.otf -bolditalic.otf'), True)
HEROS = (r'\usepackage{helvet}' + '\n' + r'\renewcommand{\familydefault}{\sfdefault}',
         ('texgyreheros', '-regular.otf -bold.otf -italic.otf -bolditalic.otf'), False)
CARLITO = (r'\usepackage[sfdefault, lf]{carlito}',
           ('Carlito', '-Regular.ttf -Bold.ttf -Italic.ttf -BoldItalic.ttf'), False)
CALADEA = (r'\usepackage{caladea}',
           ('Caladea', '-Regular.ttf -Bold.ttf -Italic.ttf -BoldItalic.ttf'), True)
PAGELLA = (r'\usepackage{newpxtext, newpxmath}',
           ('texgyrepagella', '-regular.otf -bold.otf -italic.otf -bolditalic.otf'), True)
SCHOLA = (r'\usepackage{tgschola}',
          ('texgyreschola', '-regular.otf -bold.otf -italic.otf -bolditalic.otf'), True)
BONUM = (r'\usepackage{tgbonum}',
         ('texgyrebonum', '-regular.otf -bold.otf -italic.otf -bolditalic.otf'), True)
GARAMOND = (r'\usepackage{ebgaramond}',
            ('EBGaramond', '-Regular.otf -Bold.otf -Italic.otf -BoldItalic.otf'), True)
GELASIO = (r'\usepackage{gelasio}',
           ('Gelasio', '-Regular.otf -Bold.otf -Italic.otf -BoldItalic.otf'), True)
MODERN = (r'\usepackage{lmodern}', None, True)

FONTS = [
    (r'times|tinos|liberation serif|termes|nimbus roman|cg times', TERMES),
    (r'calibri|carlito|aptos|segoe|corbel|candara|gill sans|open sans|noto sans|lato|roboto|'
     r'nirmala|mangal|aparajita|trebuchet', CARLITO),
    (r'arial|helvetica|liberation sans|verdana|tahoma|univers|arimo|microsoft sans', HEROS),
    (r'cambria|caladea|constantia', CALADEA),
    (r'palatino|book antiqua|pagella|palladio', PAGELLA),
    (r'century schoolbook|schoolbook|century$', SCHOLA),
    (r'bookman', BONUM), (r'garamond', GARAMOND), (r'georgia|gelasio', GELASIO),
    (r'latin modern|computer modern|cmu|lm ?roman', MODERN),
]

SHOBHIKA = r'\babelfont[hindi]{%s}[Renderer=HarfBuzz, BoldFont=Shobhika-Bold.otf]{Shobhika-Regular.otf}'

# babel's name, serif font, sans font. Shobhika is in every TeX Live.
SCRIPT_FONTS = {
    'Devanagari': ('hindi', 'Shobhika', 'Noto Sans Devanagari'),
    'Bengali': ('bengali', 'Noto Serif Bengali', 'Noto Sans Bengali'),
    'Gurmukhi': ('punjabi', 'Noto Serif Gurmukhi', 'Noto Sans Gurmukhi'),
    'Gujarati': ('gujarati', 'Noto Serif Gujarati', 'Noto Sans Gujarati'),
    'Oriya': ('odia', 'Noto Sans Oriya', 'Noto Sans Oriya'),
    'Tamil': ('tamil', 'Noto Serif Tamil', 'Noto Sans Tamil'),
    'Telugu': ('telugu', 'Noto Serif Telugu', 'Noto Sans Telugu'),
    'Kannada': ('kannada', 'Noto Serif Kannada', 'Noto Sans Kannada'),
    'Malayalam': ('malayalam', 'Noto Serif Malayalam', 'Noto Sans Malayalam'),
    'Sinhala': ('sinhala', 'Noto Serif Sinhala', 'Noto Sans Sinhala'),
    'Thai': ('thai', 'Noto Serif Thai', 'Noto Sans Thai'),
    'Tibetan': ('tibetan', 'Noto Serif Tibetan', 'Noto Serif Tibetan'),
    'Arabic': ('arabic', 'Noto Naskh Arabic', 'Noto Sans Arabic'),
    'Hebrew': ('hebrew', 'Noto Serif Hebrew', 'Noto Sans Hebrew'),
    'Cyrillic': ('russian', 'Liberation Serif', 'Liberation Sans'),
    'CJK': ('chinese', 'FandolSong', 'FandolHei'),
    'Japanese': ('japanese', 'HaranoAjiMincho', 'HaranoAjiGothic'),
    'Korean': ('korean', 'UnBatang', 'UnDotum'),
}


# Scripts whose letters babel doesn't know by itself (its luababel.def)
RANGES = {
    'Gujarati': r"\directlua{Babel.script_blocks['Gujr'] = {{0x0A80, 0x0AFF}}}",
    'Gurmukhi': r"\directlua{Babel.script_blocks['Guru'] = {{0x0A00, 0x0A7F}}}",
}


def known(font):
    for pattern, found in FONTS:
        if re.search(pattern, font or '', re.I):
            return found
    return None


def font_setup(font, escape, body):
    found = known(font)
    name = re.sub(r'[^\w -]', '', font or '')
    note = f'% The Word file uses {name}; this is a free font like it' if name else None
    if found is None:
        found = MODERN if not re.search(r'sans|gothic|bahn|futura|avenir|inter|poppins|mont', font or '', re.I) \
            else CARLITO
    if found is CALADEA and 'Vietnamese' in escape.known:
        found = TERMES  # Caladea has no Vietnamese letters
    pdf, files, serif = found
    if not escape.unicode:
        out = [r'\usepackage[T1]{fontenc}']
        if re.search(r'\\text(?:numero|celsius|ohm|estimated|won|naira)', body):
            out.append(r'\usepackage{textcomp}')
        if note:
            out.append(note)
        out.append(pdf)
        return out
    out = [r'% Compile with LuaLaTeX: the text has scripts that pdfLaTeX cannot set',
           r'\usepackage{fontspec}']
    if note:
        out.append(note)
    if files:
        base, ends = files
        regular, bold, italic, both = ends.split()
        out.append(f'\\setmainfont{{{base}}}[UprightFont=*{regular}, BoldFont=*{bold},\n'
                   f'  ItalicFont=*{italic}, BoldItalicFont=*{both}]')
    direction = 'bidi=basic, ' if escape.scripts & {'Arabic', 'Hebrew'} else ''
    out.append(f'\\usepackage[{direction}english]{{babel}}')
    for script in sorted(escape.scripts):
        language, with_serifs, without = SCRIPT_FONTS[script]
        if script in RANGES:
            out.append(RANGES[script])
        out.append(f'\\babelprovide[import, onchar=ids fonts]{{{language}}}')
        chosen = with_serifs if serif else without
        if chosen == 'Shobhika':
            line = SHOBHIKA
        elif script == 'Korean':
            line = f'\\babelfont[{language}]{{%s}}[BoldFont={chosen}Bold.ttf]{{{chosen}.ttf}}'
        elif script in ('CJK', 'Japanese'):
            line = f'\\babelfont[{language}]{{%s}}[BoldFont={chosen}-Bold.otf]{{{chosen}-Regular.otf}}'
        elif script == 'Cyrillic':
            line = f'\\babelfont[{language}]{{%s}}{{{chosen}}}'
        else:
            line = f'\\babelfont[{language}]{{%s}}[Renderer=HarfBuzz]{{{chosen}}}'
        lines = [line % family for family in ('rm', 'sf', 'tt')]
        if script == 'Devanagari' and line != SHOBHIKA:
            # Not every TeX Live has this font, and the project can be compiled elsewhere
            out.append(f'\\IfFontExistsTF{{{chosen}}}{{%')
            out += ['  ' + one for one in lines]
            out.append('}{% where that font is missing')
            out += ['  ' + SHOBHIKA % family for family in ('rm', 'sf', 'tt')]
            out.append('}')
        else:
            out += lines
    return out
