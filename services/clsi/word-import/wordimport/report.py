"""What the person is told: kept, changed and left out."""

ORDER = ('left-out', 'check', 'changed', 'kept')


class Report:
    def __init__(self):
        self.items = {}
        self.counts = {}

    def add(self, code, detail=None, count=1):
        entry = self.items.setdefault(code, {'count': 0, 'details': []})
        entry['count'] += count
        if detail:
            detail = ' '.join(str(detail).split())[:80]
            if detail and detail not in entry['details'] and len(entry['details']) < 5:
                entry['details'].append(detail)

    def count(self, name, number=1):
        self.counts[name] = self.counts.get(name, 0) + number

    def lines(self):
        """[(kind, sentence, details)], the most important first."""
        found = []
        for code, entry in self.items.items():
            if code not in SENTENCES:
                raise KeyError(code)
            kind, one, many = SENTENCES[code]
            number = entry['count']
            text = one if number == 1 else many.format(n=number)
            found.append((kind, text, entry['details']))
        found.sort(key=lambda item: ORDER.index(item[0]))
        return found

    def summary(self):
        return {
            'counts': self.counts,
            'items': [
                {'kind': kind, 'text': text, 'details': details}
                for kind, text, details in self.lines()
            ],
        }


SENTENCES = {
    # Left out: the project lacks something the Word file has
    'picture-format': (
        'left-out',
        '1 picture is in a format that LaTeX can’t use. A frame marks its place: save the picture as PNG and put it there.',
        '{n} pictures are in a format that LaTeX can’t use. Frames mark their places: save the pictures as PNG and put them there.'),
    'picture-damaged': (
        'left-out',
        '1 picture is damaged or missing in the Word file. A frame marks its place.',
        '{n} pictures are damaged or missing in the Word file. Frames mark their places.'),
    'picture-linked': (
        'left-out',
        '1 picture is only linked in the Word file, not stored in it. A frame marks its place.',
        '{n} pictures are only linked in the Word file, not stored in it. Frames mark their places.'),
    'shape': (
        'left-out',
        '1 drawn shape without text, such as a line or an arrow, was left out.',
        '{n} drawn shapes without text, such as lines and arrows, were left out.'),
    'smartart': (
        'left-out',
        '1 SmartArt graphic has no drawing in the file; only its text was kept.',
        '{n} SmartArt graphics have no drawing in the file; only their text was kept.'),
    'chart': (
        'left-out',
        '1 chart is of a kind that can’t be redrawn. A frame marks its place: save it from Word as a picture.',
        '{n} charts are of a kind that can’t be redrawn. Frames mark their places: save them from Word as pictures.'),
    'object': (
        'left-out',
        '1 embedded object (a file inside the document) was left out.',
        '{n} embedded objects (files inside the document) were left out.'),
    'equation-old': (
        'left-out',
        '1 old equation (Equation Editor or MathType) couldn’t be read. A picture or a frame marks its place.',
        '{n} old equations (Equation Editor or MathType) couldn’t be read. Pictures or frames mark their places.'),
    'page-border': (
        'left-out', 'The page border was left out.', 'The page borders were left out.'),
    'hidden': (
        'left-out',
        'Hidden text was left out, as Word doesn’t print it.',
        'Hidden text was left out in {n} places, as Word doesn’t print it.'),
    'emoji': (
        'left-out',
        '1 emoji was replaced by its name in brackets.',
        '{n} emoji were replaced by their names in brackets.'),
    'unknown-char': (
        'left-out',
        '1 character of a symbol font isn’t known and was left out.',
        '{n} characters of symbol fonts aren’t known and were left out.'),
    'external-part': (
        'left-out',
        '1 part that is stored outside the document was not fetched.',
        '{n} parts that are stored outside the document were not fetched.'),
    'macros': (
        'left-out', 'The document’s macros were left out and never run.',
        'The document’s macros were left out and never run.'),
    # Check: it is there, but the person should look at it
    'tracked': (
        'check',
        'The document has 1 tracked change. The text is as if every change were accepted.',
        'The document has {n} tracked changes. The text is as if every change were accepted.'),
    'legacy-hindi': (
        'check',
        'Some text uses an old Hindi font such as Kruti Dev and was turned into Unicode. Compare it with the original.',
        'Text in {n} places uses an old Hindi font such as Kruti Dev and was turned into Unicode. Compare it with the original.'),
    'legacy-font': (
        'check',
        'Some text uses an old font for an Indian language that can’t be read as Unicode. Type it again.',
        'Text in {n} places uses an old font for an Indian language that can’t be read as Unicode. Type it again.'),
    'numbers-differ': (
        'check',
        'LaTeX numbers 1 caption differently from the Word file.',
        'LaTeX numbers {n} captions differently from the Word file.'),
    'reference-lost': (
        'check',
        '1 cross-reference points to something that isn’t in the document. Its text was kept.',
        '{n} cross-references point to something that isn’t in the document. Their text was kept.'),
    'citations': (
        'check',
        '1 reference from the document’s citation manager is in references.bib. Check its details there.',
        '{n} references from the document’s citation manager are in references.bib. Check their details there.'),
    'textbox': (
        'check',
        '1 text box was placed in the text where it is anchored.',
        '{n} text boxes were placed in the text where they are anchored.'),
    'table-text': (
        'check',
        '1 part of a table was longer than a page, so its cells follow one another as text.',
        '{n} parts of tables were longer than a page, so their cells follow one another as text.'),
    'chart-redrawn': (
        'check',
        '1 chart was redrawn with pgfplots from its numbers. Compare it with the original.',
        '{n} charts were redrawn with pgfplots from their numbers. Compare them with the original.'),
    'drawing-redrawn': (
        'check',
        '1 drawing was redrawn with TikZ. Compare it with the original.',
        '{n} drawings were redrawn with TikZ. Compare them with the original.'),
    'mathtype': (
        'check',
        '1 equation from Equation Editor or MathType was turned into LaTeX. Compare it with the original.',
        '{n} equations from Equation Editor or MathType were turned into LaTeX. Compare them with the original.'),
    'right-to-left': (
        'check',
        'The document has text that runs from right to left. Check its order.',
        'The document has text that runs from right to left. Check its order.'),
    # Changed: the same content in LaTeX's way
    'comments': (
        'changed',
        '1 comment from Word is in the source after a % sign. It isn’t printed.',
        '{n} comments from Word are in the source after % signs. They aren’t printed.'),
    'references-linked': (
        'changed',
        '1 typed reference, such as “Figure 2” or “[3]”, now follows its number by itself.',
        '{n} typed references, such as “Figure 2” or “[3]”, now follow their numbers by themselves.'),
    'picture-converted': (
        'changed',
        '1 picture was converted to a format that LaTeX reads.',
        '{n} pictures were converted to a format that LaTeX reads.'),
    'toc': (
        'changed', 'The table of contents and similar lists are made by LaTeX.',
        'The table of contents and similar lists are made by LaTeX.'),
    'toc-stale': (
        'check',
        'The table of contents names headings that the document doesn’t have, so it was kept as text.',
        'The table of contents names headings that the document doesn’t have, so it was kept as text.'),
    'fonts': (
        'changed',
        'Only the main font was kept. Other fonts in the text were not.',
        'Only the main font was kept. Other fonts in the text were not.'),
    'watermark': (
        'changed', 'The watermark is set at the top of main.tex.',
        'The watermark is set at the top of main.tex.'),
    'citation-unread': (
        'check',
        '1 citation could not be rebuilt. Any text it showed was kept.',
        '{n} citations could not be rebuilt. Any text they showed was kept.'),
    'field': (
        'changed',
        '1 automatic field was kept as the text it showed.',
        '{n} automatic fields were kept as the text they showed.'),
    'form': (
        'changed',
        'Form fields were kept as the text they showed.',
        'Form fields were kept as the text they showed.'),
    'math-font': (
        'changed', 'Equations use the font that goes with the text.',
        'Equations use the font that goes with the text.'),
}
