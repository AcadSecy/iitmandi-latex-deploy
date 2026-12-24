"""Drawn shapes, redrawn with TikZ."""

import math

from .model import Para
from .structure import visible
from .text import one_line

BOXES = {
    'rect', 'flowChartProcess', 'flowChartPredefinedProcess', 'textBox',
    'flowChartInternalStorage', 'actionButtonBlank', 'frame', 'bevel',
}
ROUND = {
    'roundRect': 6, 'flowChartAlternateProcess': 6, 'flowChartTerminator': 99,
    'round2SameRect': 5, 'round1Rect': 4, 'round2DiagRect': 5, 'plaque': 5,
    'wedgeRoundRectCallout': 6,
}
ELLIPSES = {'ellipse', 'flowChartConnector', 'flowChartOnlineStorage', 'donut',
            'wedgeEllipseCallout', 'cloud', 'cloudCallout', 'smileyFace', 'sun'}
# Corners in parts of the width and the height, from the top left
POLYGONS = {
    'triangle': ((.5, 0), (1, 1), (0, 1)), 'rtTriangle': ((0, 0), (1, 1), (0, 1)),
    'flowChartExtract': ((.5, 0), (1, 1), (0, 1)),
    'flowChartMerge': ((0, 0), (1, 0), (.5, 1)),
    'diamond': ((.5, 0), (1, .5), (.5, 1), (0, .5)),
    'flowChartDecision': ((.5, 0), (1, .5), (.5, 1), (0, .5)),
    'parallelogram': ((.2, 0), (1, 0), (.8, 1), (0, 1)),
    'flowChartInputOutput': ((.2, 0), (1, 0), (.8, 1), (0, 1)),
    'trapezoid': ((.2, 0), (.8, 0), (1, 1), (0, 1)),
    'flowChartManualOperation': ((0, 0), (1, 0), (.8, 1), (.2, 1)),
    'flowChartManualInput': ((0, .2), (1, 0), (1, 1), (0, 1)),
    'hexagon': ((.2, 0), (.8, 0), (1, .5), (.8, 1), (.2, 1), (0, .5)),
    'flowChartPreparation': ((.2, 0), (.8, 0), (1, .5), (.8, 1), (.2, 1), (0, .5)),
    'pentagon': ((.5, 0), (1, .38), (.81, 1), (.19, 1), (0, .38)),
    'homePlate': ((0, 0), (.8, 0), (1, .5), (.8, 1), (0, 1)),
    'chevron': ((0, 0), (.75, 0), (1, .5), (.75, 1), (0, 1), (.25, .5)),
    'rightArrow': ((0, .25), (.65, .25), (.65, 0), (1, .5), (.65, 1), (.65, .75), (0, .75)),
    'leftArrow': ((1, .25), (.35, .25), (.35, 0), (0, .5), (.35, 1), (.35, .75), (1, .75)),
    'upArrow': ((.25, 1), (.25, .35), (0, .35), (.5, 0), (1, .35), (.75, .35), (.75, 1)),
    'downArrow': ((.25, 0), (.25, .65), (0, .65), (.5, 1), (1, .65), (.75, .65), (.75, 0)),
    'leftRightArrow': ((0, .5), (.2, 0), (.2, .25), (.8, .25), (.8, 0), (1, .5), (.8, 1),
                       (.8, .75), (.2, .75), (.2, 1)),
    'upDownArrow': ((.5, 0), (1, .2), (.75, .2), (.75, .8), (1, .8), (.5, 1), (0, .8),
                    (.25, .8), (.25, .2), (0, .2)),
    'flowChartOffpageConnector': ((0, 0), (1, 0), (1, .8), (.5, 1), (0, .8)),
    'octagon': ((.29, 0), (.71, 0), (1, .29), (1, .71), (.71, 1), (.29, 1), (0, .71), (0, .29)),
    'plus': ((.33, 0), (.67, 0), (.67, .33), (1, .33), (1, .67), (.67, .67), (.67, 1),
             (.33, 1), (.33, .67), (0, .67), (0, .33), (.33, .33)),
    'star5': tuple((.5 + r * math.sin(a), .5 - r * math.cos(a)) for a, r in (
        (i * math.pi / 5, .5 if i % 2 == 0 else .2) for i in range(10))),
}
DASHES = {'dash': 'dashed', 'lgDash': 'dashed', 'sysDash': 'densely dashed',
          'dot': 'dotted', 'sysDot': 'densely dotted', 'dashDot': 'dash dot',
          'lgDashDot': 'dash dot', 'sysDashDot': 'densely dash dot',
          'lgDashDotDot': 'dash dot dot', 'sysDashDotDot': 'dash dot dot'}


def number(value):
    return f'{value + 0:.1f}'.rstrip('0').rstrip('.').replace('-0', '0') if abs(value) < .05 \
        else f'{value:.1f}'.rstrip('0').rstrip('.')


def place(x, y):
    return f'({number(x)},{number(-y)})'


def tikz(writer, drawing, ctx):
    writer.need('tikz')
    writer.need('xcolor')
    out = [r'\begin{tikzpicture}[x=1pt, y=1pt, >=Triangle]']
    for shape in drawing.shapes:
        out += draw(writer, shape, ctx)
    out.append(r'\end{tikzpicture}')
    return '\n'.join(out)


def paint(shape, line=True, fill=True):
    options = []
    if fill and shape.fill:
        options.append(f'fill={{rgb,255:red,{int(shape.fill[:2], 16)};green,'
                       f'{int(shape.fill[2:4], 16)};blue,{int(shape.fill[4:], 16)}}}')
    if line and shape.line:
        if shape.line != '000000':
            options.append(f'draw={{rgb,255:red,{int(shape.line[:2], 16)};green,'
                           f'{int(shape.line[2:4], 16)};blue,{int(shape.line[4:], 16)}}}')
        else:
            options.append('draw')
        if abs((shape.line_width or .75) - .4) > .4:
            options.append(f'line width={number(shape.line_width)}pt')
        if shape.dash in DASHES:
            options.append(DASHES[shape.dash])
    return options


def turned(shape, points):
    """Corners after flipping and turning around the middle."""
    cx, cy = shape.x + shape.w / 2, shape.y + shape.h / 2
    angle = math.radians(shape.angle or 0)
    cos, sin = math.cos(angle), math.sin(angle)
    found = []
    for px, py in points:
        px = 1 - px if shape.flip_h else px
        py = 1 - py if shape.flip_v else py
        dx, dy = (px - .5) * shape.w, (py - .5) * shape.h
        found.append((cx + dx * cos - dy * sin, cy + dx * sin + dy * cos))
    return found


def draw(writer, shape, ctx):
    kind = shape.kind or 'rect'
    if kind == 'picture':
        from .model import Missing, Pic
        node = shape.pic
        inner = ctx.but(width=max(shape.w, 1), table=1, notes=[])
        if isinstance(node, (Pic, Missing)):
            latex = writer.picture(node, inner).replace(
                r'\linewidth', f'{number(shape.w)}pt')
            return [f'\\node[inner sep=0pt] at {place(shape.x + shape.w / 2, shape.y + shape.h / 2)} {{{latex}}};']
        return []
    connector = kind == 'line' or 'Connector' in kind and not kind.startswith('flowChart')
    if connector:
        out = connect(shape, kind)
        if written(shape):
            out.append(on_line(writer, shape, ctx))
        return out
    out = []
    options = paint(shape)
    if options:
        look = ', '.join(options)
        if kind == 'custom':
            path = custom(shape)
            if path:
                out.append(f'\\path[{look}] {path};')
        elif kind in POLYGONS:
            corners = turned(shape, POLYGONS[kind])
            out.append(f'\\path[{look}] ' + ' -- '.join(place(*c) for c in corners) + ' -- cycle;')
        elif kind in ELLIPSES:
            out.append(f'\\path[{look}] {place(shape.x + shape.w / 2, shape.y + shape.h / 2)} '
                       f'ellipse[x radius={number(shape.w / 2)}pt, y radius={number(shape.h / 2)}pt'
                       + (f', rotate={number(-(shape.angle or 0))}' if shape.angle else '') + '];')
        elif shape.angle and round(shape.angle) % 180 not in (0,):
            corners = turned(shape, ((0, 0), (1, 0), (1, 1), (0, 1)))
            out.append(f'\\path[{look}] ' + ' -- '.join(place(*c) for c in corners) + ' -- cycle;')
        else:
            if kind in ROUND:
                radius = min(ROUND[kind], shape.w / 2, shape.h / 2)
                look += f', rounded corners={number(radius)}pt'
            out.append(f'\\path[{look}] {place(shape.x, shape.y)} rectangle '
                       f'{place(shape.x + shape.w, shape.y + shape.h)};')
    if written(shape):
        out.append(label(writer, shape, ctx))
    return out


def written(shape):
    return any(not isinstance(b, Para) or visible(b) for b in shape.blocks or ())


def on_line(writer, shape, ctx):
    """The word on a connector, such as the Yes and No of a flow chart."""
    inner = ctx.but(table=ctx.table + 1, notes=[], lists=0, base=dict(ctx.base), plain_cells=False)
    blocks = [Para(kids=b.kids, props=dict(b.props, align='left'), base=b.base, number=b.number)
              if isinstance(b, Para) else b for b in shape.blocks]
    text = one_line(writer.flow(writer.structure.inside(blocks), inner))
    return (f'\\node[fill=white, inner sep=1pt] at '
            f'{place(shape.x + shape.w / 2, shape.y + shape.h / 2)} {{{text}}};')


def label(writer, shape, ctx):
    width = max(shape.w - 6, 8)
    if (shape.kind or '') in ('diamond', 'flowChartDecision', 'triangle'):
        width = max(shape.w * .7, 8)
    base = dict(ctx.base)
    inner = ctx.but(width=width, table=ctx.table + 1, notes=[], lists=0, base=base,
                    plain_cells=False)
    blocks = []
    alignments = set()
    for block in shape.blocks:
        if isinstance(block, Para):
            if not visible(block):
                continue
            alignments.add(block.props.get('align') or 'left')
            block = Para(kids=block.kids, props=dict(block.props, align='left'),
                         base=block.base, number=block.number)
        blocks.append(block)
    align = 'center' if 'center' in alignments else 'right' if alignments == {'right'} else 'left'
    text = writer.flow(writer.structure.inside(blocks), inner)
    turn = f', rotate={number(-shape.angle)}' if shape.angle else ''
    return (f'\\node[text width={number(width)}pt, align={align}, inner sep=0pt{turn}] at '
            f'{place(shape.x + shape.w / 2, shape.y + shape.h / 2)} {{{text}}};')


def connect(shape, kind):
    options = paint(shape, fill=False) or ['draw']
    arrow = {(True, True): '<->', (True, False): '<-', (False, True): '->'}.get(
        (bool(shape.head), bool(shape.tail)))
    if arrow:
        options.append(arrow)
    if kind == 'bentConnector2':
        points = ((0, 0), (1, 0), (1, 1))
    elif kind.startswith('bentConnector'):
        bend = (shape.adjust or {}).get('adj1', 50000) / 100000 if isinstance(
            shape.adjust, dict) else .5
        points = ((0, 0), (bend, 0), (bend, 1), (1, 1))
    else:
        points = ((0, 0), (1, 1))
    corners = [place(*p) for p in turned(shape, points)]
    look = ', '.join(options)
    if kind.startswith('curvedConnector'):
        middle = [place(*p) for p in turned(shape, ((.5, 0), (.5, 1)))]
        return [f'\\path[{look}] {corners[0]} .. controls {middle[0]} and {middle[1]} .. {corners[1]};']
    return [f'\\path[{look}] ' + ' -- '.join(corners) + ';']


def custom(shape):
    out = []
    for name, points in shape.adjust or ():
        corners = [place(*p) for p in turned(shape, points)]
        if name == 'moveTo' and corners:
            out.append(corners[0])
        elif not out:
            return ''
        elif name == 'lnTo' and corners:
            out.append('-- ' + corners[0])
        elif name == 'cubicBezTo' and len(corners) == 3:
            out.append(f'.. controls {corners[0]} and {corners[1]} .. {corners[2]}')
        elif name == 'quadBezTo' and len(corners) == 2:
            out.append(f'.. controls {corners[0]} .. {corners[1]}')
        elif name == 'close':
            out.append('-- cycle')
    lines = [' '.join(out[i:i + 8]) for i in range(0, len(out), 8)]
    return '\n  '.join(lines)
