"""Word charts, redrawn with pgfplots from the numbers kept in the document."""

import math
import re

from .package import NS, local_name

A = '{' + NS['a'] + '}'
C = '{' + NS['c'] + '}'

KINDS = {'barChart', 'bar3DChart', 'lineChart', 'line3DChart', 'scatterChart',
         'pieChart', 'pie3DChart', 'doughnutChart', 'areaChart', 'area3DChart'}
PALETTE = ['4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47',
           '264478', '9E480E', '636363', '997300', '255E91', '43682B']
MARKS = {'circle': '*', 'square': 'square*', 'diamond': 'diamond*',
         'triangle': 'triangle*', 'x': 'x', 'star': 'star', 'plus': '+',
         'dash': '-', 'dot': '*'}
MAX_POINTS = 2000


def val(parent, name, default=None):
    child = parent.find(C + name) if parent is not None else None
    if child is None:
        return default
    return child.get('val', default)


def rich_text(element):
    if element is None:
        return ''
    words = ''.join(t.text or '' for t in element.iter(A + 't'))
    if not words:
        words = ' '.join(v.text or '' for v in element.iter(C + 'v'))
    return ' '.join(words.split())


def cache(element):
    """[value or None] of a series' data, as numbers or as words."""
    if element is None:
        return [], False
    for kind in ('numCache', 'numLit', 'strCache', 'strLit'):
        found = next(element.iter(C + kind), None)
        if found is None:
            continue
        numbers = kind.startswith('num')
        try:
            count = min(int(val(found, 'ptCount', '0') or 0), MAX_POINTS)
        except ValueError:
            return [], False
        values = [None] * count
        for point in found.findall(C + 'pt'):
            try:
                index = int(point.get('idx') or 0)
            except ValueError:
                continue
            text = point.findtext(C + 'v')
            if index >= count or text is None:
                continue
            if numbers:
                try:
                    number = float(text)
                except ValueError:
                    number = None
                values[index] = number if number is None or math.isfinite(number) else None
            else:
                values[index] = ' '.join(text.split())
        return values, numbers
    levels = next(element.iter(C + 'multiLvlStrCache'), None)
    if levels is not None:
        level = levels.find(C + 'lvl')
        points = level.findall(C + 'pt') if level is not None else []
        return [p.findtext(C + 'v') or '' for p in points][:MAX_POINTS], False
    return [], False


def number(value):
    text = f'{value:.6g}'
    return text if 'e' not in text else f'{value:.8f}'.rstrip('0').rstrip('.') if abs(value) < 1e9 and abs(value) > 1e-6 else text


class Series:
    def __init__(self, element, kind, index, color):
        self.kind = kind
        name = element.find(C + 'tx')
        self.name = rich_text(name)
        category = element.find(C + 'cat')
        if category is None:
            category = element.find(C + 'xVal')
        value = element.find(C + 'val')
        if value is None:
            value = element.find(C + 'yVal')
        self.x, self.x_numbers = cache(category)
        self.y, _ = cache(value)
        self.y = [v if isinstance(v, float) else None for v in self.y]
        props = element.find(C + 'spPr')
        self.color = None
        self.hidden_line = False
        if props is not None:
            line = props.find(A + 'ln')
            solid = props.find(A + 'solidFill')
            if solid is not None:
                self.color = color(solid)
            elif line is not None and line.find(A + 'solidFill') is not None:
                self.color = color(line.find(A + 'solidFill'))
            self.hidden_line = line is not None and line.find(A + 'noFill') is not None
        marker = element.find(C + 'marker')
        self.mark = MARKS.get(val(marker, 'symbol', ''), None) if marker is not None else None
        self.color = self.color or PALETTE[index % len(PALETTE)]
        self.smooth = val(element, 'smooth', '0') not in ('0', 'false', None)


def to_pgfplots(tree, width, height, color, escape):
    """The TikZ picture of a chart, or None when it can't be drawn."""
    chart = tree.find(C + 'chart')
    plot = chart.find(C + 'plotArea') if chart is not None else None
    if plot is None:
        return None
    groups = [g for g in plot if local_name(g).endswith('Chart')]
    if not groups or any(local_name(g) not in KINDS for g in groups):
        return None
    series = []
    for group in groups:
        for element in group.findall(C + 'ser'):
            series.append((group, Series(element, local_name(group), len(series), color)))
    series = [(g, s) for g, s in series if any(v is not None for v in s.y)]
    if not series:
        return None
    title = rich_text(chart.find(C + 'title'))
    if not title and len(series) == 1 and chart.find(C + 'title') is not None:
        title = series[0][1].name
    legend = chart.find(C + 'legend') is not None
    if 'pie' in series[0][1].kind or 'doughnut' in series[0][1].kind:
        return pie(series[0][0], series[0][1], title, width, height, legend, color, escape)
    return axis(plot, series, title, legend, width, height, escape)


def define(colors):
    return ''.join(f'\\definecolor{{chart{chr(97 + i)}}}{{HTML}}{{{c}}}%\n'
                   for i, c in enumerate(colors))


def axis(plot, series, title, legend, width, height, escape):
    first_group, first = series[0]
    scatter = first.kind == 'scatterChart'
    if any((s.kind == 'scatterChart') != scatter for _, s in series):
        return None
    horizontal = val(first_group, 'barDir') == 'bar'
    if horizontal and any('bar' not in s.kind for _, s in series):
        return None
    grouping = val(first_group, 'grouping', 'clustered')
    stacked = grouping in ('stacked', 'percentStacked')
    # serAx is only the depth of a 3-D chart
    axes = [a for a in plot if local_name(a) in ('catAx', 'valAx', 'dateAx')]
    titles = {}
    secondary = 0
    for element in axes:
        name = local_name(element)
        place = 'x' if name in ('catAx', 'dateAx') else 'y'
        if scatter:
            place = 'x' if val(element, 'axPos') in ('b', 't') else 'y'
        if place in titles:
            secondary += 1
            continue
        scaling = element.find(C + 'scaling')
        titles[place] = {
            'title': rich_text(element.find(C + 'title')),
            'min': val(scaling, 'min'), 'max': val(scaling, 'max'),
            'log': val(scaling, 'logBase'), 'grid': element.find(C + 'majorGridlines') is not None,
            'reverse': val(scaling, 'orientation') == 'maxMin',
        }
    if secondary:
        # A second scale would be lost
        return None
    category, measure = ('y', 'x') if horizontal else ('x', 'y')
    options = [f'width={min(max(width, 150), 480):.0f}pt',
               f'height={min(max(height, 110), 420):.0f}pt']
    if title:
        options.append(f'title={{{escape(title)}}}')
    x_info, y_info = titles.get('x', {}), titles.get('y', {})
    if x_info.get('title'):
        options.append(f'{category}label={{{escape(x_info["title"])}}}')
    if y_info.get('title'):
        options.append(f'{measure}label={{{escape(y_info["title"])}}}')
    for place, info in ((category, x_info), (measure, y_info)):
        if place == category and not scatter:
            continue
        for limit in ('min', 'max'):
            try:
                options.append(f'{place}{limit}={number(float(info[limit]))}')
            except (KeyError, TypeError, ValueError):
                pass
        if info.get('log'):
            options.append(f'{place}mode=log')
        if info.get('grid'):
            options.append(f'{place}majorgrids')
    bars = [s for _, s in series if 'bar' in s.kind]
    count = max(len(s.y) for _, s in series)
    names = next((s.x for _, s in series if any(v is not None for v in s.x)), [])
    if not scatter:
        labels = [format_label(names[i]) if i < len(names) else str(i + 1) for i in range(count)]
        step = max(1, math.ceil(count / 14))
        shown = [i for i in range(count) if i % step == 0]
        options.append(f'{category}tick={{{",".join(str(i + 1) for i in shown)}}}')
        options.append(f'{category}ticklabels={{{",".join("{" + escape(labels[i]) + "}" for i in shown)}}}')
        longest = max((len(labels[i]) for i in shown), default=0)
        if not horizontal and longest * len(shown) * 5 > width * .85:
            options.append('xticklabel style={rotate=45, anchor=east, font=\\small}')
        options.append(f'enlarge {category} limits={{abs=0.6}}')
        if x_info.get('reverse'):
            options.append(f'{category} dir=reverse')
    if bars:
        across = (height if horizontal else width) * .72
        slots = count * (1 if stacked else len(bars)) * 1.35
        size = min(max(across / max(slots, 1), 1), 28)
        kind = ('xbar' if horizontal else 'ybar') + (' stacked' if stacked else '')
        options.append(kind + ('' if stacked else '=0pt'))
        options.append(f'bar width={size:.1f}pt')
        if not y_info.get('min') and all(v is None or v >= 0 for s in bars for v in s.y) \
                and not y_info.get('log'):
            options.append(f'{measure}min=0')
    if legend and len(series) > 1:
        options.append('legend style={at={(0.5,-0.22)}, anchor=north, legend columns=3, draw=none}')
    options.append('scaled ticks=false')
    options.append(f'{measure}ticklabel style={{/pgf/number format/fixed}}')
    colors = [s.color for _, s in series][:26]
    out = [define(colors), '\\begin{tikzpicture}\n\\begin{axis}[\n  ',
           ',\n  '.join(options), ',\n]\n']
    for index, (_, item) in enumerate(series[:26]):
        paint = f'chart{chr(97 + index)}'
        points = []
        for place, value in enumerate(item.y):
            if value is None:
                continue
            if scatter:
                at = item.x[place] if place < len(item.x) else None
                if not isinstance(at, float):
                    if item.x_numbers:
                        continue
                    at = place + 1
            else:
                at = place + 1
            pair = (value, at) if horizontal else (at, value)
            points.append(f'({number(pair[0])},{number(pair[1])})')
        if 'bar' in item.kind:
            style = f'fill={paint}, draw={paint}'
        elif 'area' in item.kind:
            style = f'fill={paint}, draw={paint}, fill opacity=0.7'
        else:
            style = f'{paint}, thick'
            if bars:
                # In a chart with bars, a line must say that it is one
                style = 'sharp plot, ' + style
            if item.hidden_line:
                style = f'only marks, {paint}'
            style += f', mark={item.mark or ("*" if scatter or item.hidden_line else "none")}, mark size=2pt'
            if item.smooth and not item.hidden_line and not bars:
                style += ', smooth'
        close = ' \\closedcycle' if 'area' in item.kind else ''
        out.append(f'\\addplot[{style}] coordinates {{{wrap(points)}}}{close};\n')
        if legend and len(series) > 1:
            out.append(f'\\addlegendentry{{{escape(item.name or f"Series {index + 1}")}}}\n')
    out.append('\\end{axis}\n\\end{tikzpicture}')
    return ''.join(out)


def wrap(points):
    lines = [' '.join(points[i:i + 6]) for i in range(0, len(points), 6)]
    return lines[0] if len(lines) == 1 else '\n  ' + '\n  '.join(lines) + '\n'


def format_label(value):
    if value is None:
        return ''
    if isinstance(value, float):
        return f'{value:g}'
    return str(value)[:60]


def pie(group, item, title, width, height, legend, color, escape):
    values = [max(v or 0, 0) for v in item.y]
    total = sum(values)
    if not total or len(values) > 26:
        return None
    element = next(e for e in group.findall(C + 'ser') if any(
        v is not None for v in cache(e.find(C + 'val'))[0]))
    colors = [PALETTE[i % len(PALETTE)] for i in range(len(values))]
    for point in element.findall(C + 'dPt'):
        try:
            index = int(val(point, 'idx', '-1'))
        except ValueError:
            continue
        props = point.find(C + 'spPr')
        found = color(props.find(A + 'solidFill')) if props is not None else None
        if found and 0 <= index < len(colors):
            colors[index] = found
    radius = min(max(min(width, height) * .32, 40), 130)
    hole = radius * .5 if 'doughnut' in item.kind else 0
    out = [define(colors), '\\begin{tikzpicture}\n']
    start = 90.0
    for index, value in enumerate(values):
        if not value:
            continue
        sweep = 360 * value / total
        end = start - sweep
        paint = f'fill=chart{chr(97 + index)}, draw=white'
        if sweep > 359.9:
            out.append(f'\\draw[{paint}] (0,0) circle[radius={radius:.1f}pt];\n')
        else:
            out.append(f'\\draw[{paint}] (0,0) -- ({start:.2f}:{radius:.1f}pt) '
                       f'arc[start angle={start:.2f}, end angle={end:.2f}, radius={radius:.1f}pt] -- cycle;\n')
        middle = (start + end) / 2
        share = 100 * value / total
        if share >= 3:
            out.append(f'\\node[font=\\small] at ({middle:.2f}:{radius * (.78 if hole else .68):.1f}pt) '
                       f'{{{share:.0f}\\%}};\n')
        start = end
    if hole:
        out.append(f'\\fill[white] (0,0) circle[radius={hole:.1f}pt];\n')
    if title:
        out.append(f'\\node at (0,{radius + 14:.1f}pt) {{{escape(title)}}};\n')
    for index, value in enumerate(values):
        name = format_label(item.x[index]) if index < len(item.x) else ''
        y = radius - 12 * index - 6
        out.append(f'\\fill[chart{chr(97 + index)}] ({radius + 16:.1f}pt,{y - 3:.1f}pt) rectangle +(7pt,7pt);\n'
                   f'\\node[anchor=west, font=\\small] at ({radius + 25:.1f}pt,{y:.1f}pt) {{{escape(name)}}};\n')
    out.append('\\end{tikzpicture}')
    return re.sub(r'\n+', '\n', ''.join(out))
