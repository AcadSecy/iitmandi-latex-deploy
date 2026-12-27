"""Shapes that stand loose on a Word page.

A flow chart in Word is often not one drawing: every box, arrow and label is
a shape of its own, placed on the page. Shapes that stand together are put
into one drawing here; the others stay text boxes and pictures."""

import re

from .model import (Box, Break, Drawing, Mark, Node, Para, Remark, Rule, Tab,
                    Table, Text, plain, walk)

NEAR = 40           # points between two shapes that still belong together
LINE = 16           # points that an empty paragraph takes
MARGIN = 72         # points from the edge of the page to the text
LINES = ('line', 'straightConnector1')


class Loose(Node):
    """One shape or picture with its place, and what it is on its own."""
    __slots__ = ('shape', 'paper', 'alone')


def is_line(shape):
    return shape.kind in LINES or 'Connector' in (shape.kind or '') and \
        not shape.kind.startswith('flowChart')


def has_text(shape):
    if shape.kind == 'group':
        return any(has_text(s) for s in shape.adjust)
    return any(isinstance(b, Table) or plain(b.kids).strip() for b in shape.blocks or ()
               if isinstance(b, (Para, Table)))


def placed(shape, paper, alone):
    """`paper`: heights count from the top of the page, not the paragraph."""
    return Loose(shape=shape, paper=paper, alone=alone)


CAPTION = re.compile(r'\s*(?:fig(?:ure|\.)?|table|चित्र|तालिका)\s*[\d.]+', re.I)


def fits(shape):
    """Whether a shape can be a part of a drawing."""
    blocks = shape.blocks or ()
    if any(not isinstance(b, Para) for b in blocks):
        return False
    words = ' '.join(plain(b.kids) for b in blocks)
    if len(words.split()) > 60 or CAPTION.match(words):
        return False
    return not any((b.props or {}).get('style') == 'Caption' for b in blocks)


def gather(blocks, report):
    """Replaces the Loose nodes of some paragraphs."""
    group = []
    height = 0
    for block in blocks:
        if not isinstance(block, Para):
            settle(group, report)
            group, height = [], 0
            continue
        loose = [k for k in block.kids if isinstance(k, Loose)]
        if group and not loose and shows(block):
            settle(group, report)
            group, height = [], 0
            continue
        for node in loose:
            if not node.paper:
                node.shape.y += height
            group.append((node, block))
        height += LINE
        if loose and shows(block):
            settle(group, report)
            group, height = [], 0
    settle(group, report)
    room = 0
    for block in list(blocks):
        if not isinstance(block, Para):
            room = 0
            continue
        block.kids = alone(block.kids)
        drawn = [k for k in block.kids if isinstance(k, Drawing) and k.anchored is False]
        if drawn:
            room = max(k.height for k in drawn) + 2 * LINE
            drawing = block
        elif room > 0 and not shows(block) and not (block.props or {}).get('pagebreak') and \
                not any(isinstance(k, (Mark, Break)) for k in walk(block.kids)):
            # Empty paragraphs that made room for the drawing
            drawing.kids += [k for k in walk(block.kids) if isinstance(k, Remark)]
            blocks.remove(block)
            room -= LINE
        else:
            room = 0


def shows(para):
    return any(not isinstance(n, (Loose, Tab, Break, Mark, Remark)) and not (
        isinstance(n, Text) and not n.text.strip()) and getattr(n, 'kids', None) is None
               for n in walk(para.kids))


def shows_text(para):
    return bool(plain(para.kids).strip())


def alone(kids):
    out = []
    for node in kids:
        if isinstance(node, Loose):
            out.extend(node.alone())
        else:
            if getattr(node, 'kids', None):
                node.kids = alone(node.kids)
            out.append(node)
    return out


def reach(shape):
    return (shape.x - NEAR / 2, shape.y - NEAR / 2,
            shape.x + shape.w + NEAR / 2, shape.y + shape.h + NEAR / 2)


def settle(group, report):
    """Finds the shapes of a group that stand together."""
    for paper in (False, True):
        left = [g for g in group if bool(g[0].paper) == paper and fits(g[0].shape)]
        while left:
            cluster, todo = [], [left.pop(0)]
            while todo:
                current = todo.pop()
                cluster.append(current)
                a = reach(current[0].shape)
                near = []
                for other in left:
                    b = reach(other[0].shape)
                    if a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]:
                        near.append(other)
                for other in near:
                    left.remove(other)
                todo += near
            if belongs([c[0].shape for c in cluster]):
                combine([g for g in group if g in cluster], report)


def belongs(shapes):
    if len(shapes) < 2 or len(shapes) > 300:
        return False
    pictures = [s for s in shapes if s.kind == 'picture']
    if pictures:
        # Labels and arrows on a picture; a text box beside one is text
        first = pictures[0]
        others = [s for s in shapes if s.kind != 'picture']
        if not others or not all(
                first.x - 6 <= s.x + s.w / 2 <= first.x + first.w + 6 and
                first.y - 6 <= s.y + s.h / 2 <= first.y + first.h + 6 for s in others):
            return False
    bare = [s for s in shapes if is_line(s) or not has_text(s) and s.kind != 'picture']
    if not bare and not pictures and len(shapes) < 3:
        return False
    width = max(s.x + s.w for s in shapes) - min(s.x for s in shapes)
    height = max(s.y + s.h for s in shapes) - min(s.y for s in shapes)
    return 0 < width < 1700 and 0 < height < 1700 and max(width, height) > 20


def combine(cluster, report):
    shapes = []
    for node, _ in cluster:
        if node.shape.kind == 'group':
            for shape in node.shape.adjust:
                shape.x += node.shape.x
                shape.y += node.shape.y
                shapes.append(shape)
        else:
            shapes.append(node.shape)
    # Arrows end at the edge of a box, so they are drawn after the boxes
    shapes.sort(key=is_line)
    x, y = min(s.x for s in shapes), min(s.y for s in shapes)
    for shape in shapes:
        shape.x -= x
        shape.y -= y
    drawing = Drawing(shapes=shapes, anchored=False, alt='',
                      width=max(s.x + s.w for s in shapes), height=max(s.y + s.h for s in shapes))
    report.add('drawing-redrawn')
    report.count('drawings')
    for index, (node, para) in enumerate(cluster):
        at = next(i for i, k in enumerate(para.kids) if k is node)
        para.kids[at:at + 1] = [drawing] if index == 0 else []
        if index == 0 and x > MARGIN + 30 and not shows_text(para):
            para.props = dict(para.props or {}, align='center')


def by_itself(shape, width, report, anchored):
    """What a shape is when nothing else stands beside it."""
    if has_text(shape) or any(isinstance(b, Table) for b in shape.blocks or ()):
        report.add('textbox')
        return [Box(blocks=shape.blocks, width=width or shape.w, line=shape.line,
                    fill=shape.fill, anchored=anchored)]
    if is_line(shape) or shape.h < 3 or shape.w < 3:
        if shape.h < 6 and shape.w > 60 and shape.line and not shape.head and not shape.tail:
            return [Rule(width=shape.w)]
        report.add('shape')
        return []
    if not shape.line and not shape.fill or shape.h > 500 or shape.w > 700:
        # Nothing to see, or a frame around the page
        if shape.line or shape.fill:
            report.add('shape')
        return []
    report.add('drawing-redrawn')
    report.count('drawings')
    shape.x = shape.y = 0
    return [Drawing(shapes=[shape], width=shape.w, height=shape.h, anchored=True, alt='')]
