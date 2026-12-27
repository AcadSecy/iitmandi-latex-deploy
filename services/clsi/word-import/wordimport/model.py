"""What the reader makes of a document and the writer turns into LaTeX."""


class Node:
    __slots__ = ()

    def __init__(self, **values):
        for name in self.__slots__:
            setattr(self, name, values.get(name))

    def __repr__(self):
        return type(self).__name__ + '(' + ', '.join(
            f'{n}={getattr(self, n)!r}' for n in self.__slots__
            if getattr(self, n)) + ')'


# ---------------------------------------------------------------- inline

class Text(Node):
    __slots__ = ('text', 'fmt')


class Eq(Node):
    # number: as printed in Word, such as '3.1'
    __slots__ = ('latex', 'display', 'number', 'marks', 'plain', 'rows')


class Pic(Node):
    # Sizes are in points; crop is left, top, right, bottom in parts of one
    __slots__ = ('file', 'width', 'height', 'crop', 'angle', 'flip', 'alt',
                 'anchored', 'side')


class Missing(Node):
    """A picture that can't be used, kept as a frame of its size."""
    __slots__ = ('why', 'width', 'height', 'alt')


class Note(Node):
    __slots__ = ('blocks', 'kind')


class Break(Node):
    __slots__ = ('kind',)


class Tab(Node):
    __slots__ = ('kind',)


class Link(Node):
    __slots__ = ('url', 'anchor', 'kids')


class Ref(Node):
    __slots__ = ('kind', 'target', 'switches', 'kids')


class Seq(Node):
    __slots__ = ('label', 'kids')


class Mark(Node):
    __slots__ = ('name',)


class Cite(Node):
    # items: list of (key, prefix, suffix, locator, only the year)
    __slots__ = ('items', 'kids')


class Auto(Node):
    __slots__ = ('kind',)


class Remark(Node):
    __slots__ = ('text', 'author')


class Box(Node):
    """A text box: its paragraphs, and how it looks."""
    __slots__ = ('blocks', 'width', 'line', 'fill', 'anchored')


class Drawing(Node):
    """Shapes at their places, in points from the top left corner."""
    __slots__ = ('shapes', 'width', 'height', 'anchored', 'alt')


class Shape(Node):
    __slots__ = ('kind', 'x', 'y', 'w', 'h', 'angle', 'flip_h', 'flip_v',
                 'fill', 'line', 'line_width', 'dash', 'head', 'tail',
                 'blocks', 'pic', 'bare', 'adjust')


class Chart(Node):
    __slots__ = ('latex', 'width', 'height', 'alt')


class Rule(Node):
    __slots__ = ('width',)


# ----------------------------------------------------------------- blocks

class Para(Node):
    __slots__ = ('kids', 'props', 'base', 'number', 'field', 'joins', 'role',
                 'level', 'extra')


class Cell(Node):
    __slots__ = ('blocks', 'span', 'merge', 'borders', 'fill', 'valign',
                 'width', 'vertical', 'column', 'rows')


class Row(Node):
    __slots__ = ('cells', 'header', 'before', 'after', 'height')


class Table(Node):
    __slots__ = ('rows', 'grid', 'align', 'width', 'style', 'indent',
                 'look', 'floating')


class Section(Node):
    """The end of a section, with the page settings of what came before."""
    __slots__ = ('props',)


def walk(nodes):
    """Every inline node, those inside links and fields included."""
    for node in nodes:
        yield node
        kids = getattr(node, 'kids', None)
        if kids:
            yield from walk(kids)


def plain(nodes):
    """The text of inline nodes, as someone would read it."""
    out = []
    for node in nodes:
        if isinstance(node, Text):
            out.append(node.text)
        elif isinstance(node, Tab):
            out.append('\t')
        elif isinstance(node, Break):
            out.append('\n')
        elif isinstance(node, Eq):
            out.append(node.plain or '')
        elif getattr(node, 'kids', None):
            out.append(plain(node.kids))
    return ''.join(out)
