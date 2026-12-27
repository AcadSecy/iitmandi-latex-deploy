"""Pictures, text boxes, drawings, charts and embedded objects."""

import re

from . import charts, mtef
from .images import PictureProblem
from .loose import MARGIN, by_itself, has_text, placed
from .model import (Box, Chart, Drawing, Eq, Missing, Para, Pic, Rule, Shape,
                    Text, Break)
from .package import NS, local_name, q
from .styles import VAL, W, integer

A = '{' + NS['a'] + '}'
WP = '{' + NS['wp'] + '}'
WPS = '{' + NS['wps'] + '}'
WPG = '{' + NS['wpg'] + '}'
PIC = '{' + NS['pic'] + '}'
V = '{' + NS['v'] + '}'
O = '{' + NS['o'] + '}'
C = '{' + NS['c'] + '}'
DSP = '{' + NS['dsp'] + '}'
EMU = 12700
MAX_SHAPES = 400

CONNECTORS = ('line', 'straightConnector1', 'bentConnector2', 'bentConnector3',
              'bentConnector4', 'bentConnector5', 'curvedConnector2',
              'curvedConnector3', 'curvedConnector4', 'curvedConnector5')


class DrawingReader:
    def __init__(self, reader):
        self.reader = reader
        self.report = reader.report
        self.images = reader.images
        self.colors = scheme_colors(reader.package.xml(
            reader.package.related(reader.part, 'theme')))

    def read(self, element, paragraph):
        if element.tag == W + 'drawing':
            return self.drawing(element)
        return self.vml(element)

    # -- pictures -----------------------------------------------------------

    def picture(self, relation_id, width, height, alt='', external=None, **looks):
        """A Pic, or a frame with the reason why there is none."""
        relation = self.reader.relationship(relation_id)
        problem = None
        if relation is None:
            problem = 'picture-linked' if external else 'picture-damaged'
        elif relation.external:
            problem = 'picture-linked'
        else:
            try:
                file, natural_width, natural_height = self.images.add(relation.target)
                self.report.count('pictures')
                return Pic(file=file, width=width or natural_width,
                           height=height or natural_height, alt=alt, **looks)
            except PictureProblem as found:
                problem = found.code
        self.report.add(problem, alt)
        return Missing(why=problem, width=width, height=height, alt=alt)

    # -- DrawingML ----------------------------------------------------------

    def drawing(self, element):
        out = []
        for frame in element:
            if frame.tag not in (WP + 'inline', WP + 'anchor'):
                continue
            extent = frame.find(WP + 'extent')
            width = height = 0
            if extent is not None:
                width = integer(extent.get('cx'), 0) / EMU
                height = integer(extent.get('cy'), 0) / EMU
            props = frame.find(WP + 'docPr')
            alt = ''
            if props is not None:
                if props.get('hidden') in ('1', 'true'):
                    continue
                alt = props.get('descr') or props.get('title') or ''
            data = frame.find(f'{A}graphic/{A}graphicData')
            if data is None:
                continue
            anchored = frame.tag == WP + 'anchor'
            for item in data:
                out.extend(self.graphic(item, width, height, alt, anchored, frame))
        return out

    def graphic(self, item, width, height, alt, anchored, frame):
        name = local_name(item)
        if item.tag == PIC + 'pic':
            pic = self.pic(item, width, height, alt, anchored)
            if not anchored:
                return [pic]
            return self.loose(Shape(kind='picture', w=width, h=height, pic=pic, angle=0),
                              frame, width, lambda: [pic])
        if item.tag == C + 'chart':
            return [self.chart(item, width, height, alt)]
        if name == 'relIds':
            return self.smartart(item, width, height, alt, anchored)
        if name in ('wgp', 'wpc', 'lockedCanvas'):
            shapes = []
            origin = self.group_transform(item, Transform())
            if name == 'wpc':
                origin = Transform()
            self.group(item, origin, shapes)
            if not anchored or not any(shapes):
                return self.composed(shapes, width, height, anchored, alt)
            return self.loose(
                Shape(kind='group', w=width, h=height, adjust=shapes, angle=0), frame, width,
                lambda: self.composed(shapes, width, height, anchored, alt))
        if item.tag == WPS + 'wsp':
            return self.single(item, width, height, anchored, alt, frame)
        self.report.add('shape')
        return []

    def pic(self, item, width, height, alt, anchored=False):
        blip = item.find(f'{PIC}blipFill/{A}blip')
        crop = None
        source = item.find(f'{PIC}blipFill/{A}srcRect')
        if source is not None:
            crop = tuple(integer(source.get(side), 0) / 100000
                         for side in ('l', 't', 'r', 'b'))
            if not any(crop) or crop[0] + crop[2] >= .99 or crop[1] + crop[3] >= .99:
                crop = None
        looks = {}
        transform = item.find(f'{PIC}spPr/{A}xfrm')
        if transform is not None:
            angle = integer(transform.get('rot'), 0) / 60000 % 360
            looks['angle'] = round(angle, 1) if angle > .05 else None
            looks['flip'] = transform.get('flipH') in ('1', 'true')
        if blip is None:
            self.report.add('picture-damaged', alt)
            return Missing(why='picture-damaged', width=width, height=height, alt=alt)
        embed = blip.get(q('r:embed'))
        return self.picture(embed or blip.get(q('r:link')), width, height, alt,
                            external=not embed, crop=crop, anchored=anchored, **looks)

    def chart(self, item, width, height, alt):
        relation = self.reader.relationship(item.get(q('r:id')))
        tree = None
        if relation is not None and not relation.external:
            tree = self.reader.package.xml(relation.target)
        latex = None
        if tree is not None:
            latex = charts.to_pgfplots(tree, width, height, self.color,
                                       self.reader.omml.text)
        if latex is None:
            self.report.add('chart', alt)
            return Missing(why='chart', width=width, height=height, alt=alt)
        self.report.add('chart-redrawn', alt)
        self.report.count('charts')
        return Chart(latex=latex, width=width, height=height, alt=alt)

    def smartart(self, item, width, height, alt, anchored):
        reader = self.reader
        relation = reader.relationship(item.get(q('r:dm')))
        data = None
        if relation is not None and not relation.external:
            data = reader.package.xml(relation.target)
        if data is None:
            self.report.add('smartart', alt)
            return []
        drawing = None
        for extension in data.iter(DSP + 'dataModelExt'):
            relation = reader.relationship(extension.get('relId'))
            if relation is not None and not relation.external:
                drawing = reader.package.xml(relation.target)
        if drawing is not None:
            shapes = []
            tree = drawing.find(DSP + 'spTree')
            if tree is not None:
                self.group(tree, Transform(), shapes)
            made = self.composed(shapes, width, height, anchored, alt)
            if made:
                return made
        self.report.add('smartart', alt)
        out = []
        for point in data.iter(q('dgm:pt')):
            words = ''.join(t.text or '' for t in point.iter(A + 't')).strip()
            if words:
                if out:
                    out.append(Break(kind='line'))
                out.append(Text(text=words, fmt={}))
        return out

    # -- shapes -------------------------------------------------------------

    def group_transform(self, element, outer):
        props = element.find(WPG + 'grpSpPr')
        if props is None:
            props = element.find(DSP + 'grpSpPr')
        frame = props.find(A + 'xfrm') if props is not None else None
        if frame is None:
            return outer
        offset, size = point(frame, 'off'), point(frame, 'ext')
        inner, inner_size = point(frame, 'chOff'), point(frame, 'chExt')
        if not inner_size or not inner_size[0] or not inner_size[1] or not size:
            return outer
        if element.tag in (WPG + 'wgp',):
            # The drawing starts at its own corner, wherever that is
            offset = (0, 0)
        sx, sy = size[0] / inner_size[0], size[1] / inner_size[1]
        return outer.then(offset[0] - inner[0] * sx, offset[1] - inner[1] * sy, sx, sy)

    def group(self, element, transform, shapes):
        for child in element:
            if len(shapes) >= MAX_SHAPES:
                return
            name = local_name(child)
            if name in ('wsp', 'sp', 'cxnSp'):
                shape = self.shape(child, transform)
                if shape is not None:
                    shapes.append(shape)
            elif name in ('grpSp', 'wgp'):
                self.group(child, self.group_transform(child, transform), shapes)
            elif child.tag == PIC + 'pic':
                frame = child.find(f'{PIC}spPr/{A}xfrm')
                box = transform.box(frame)
                if box:
                    pic = self.pic(child, box[2], box[3], '')
                    shapes.append(Shape(kind='picture', x=box[0], y=box[1], w=box[2],
                                        h=box[3], pic=pic, angle=0))
            elif child.tag.endswith('}AlternateContent'):
                chosen = self.reader.alternative(child)
                if chosen is not None:
                    self.group(chosen, transform, shapes)
            elif name == 'graphicFrame':
                self.report.add('shape')

    def shape(self, element, transform):
        prefix = element.tag.rsplit('}', 1)[0] + '}'
        props = element.find(prefix + 'spPr')
        if props is None:
            return None
        frame = props.find(A + 'xfrm')
        box = transform.box(frame) if frame is not None else None
        if box is None:
            return None
        geometry = props.find(A + 'prstGeom')
        kind = geometry.get('prst') if geometry is not None else None
        points = None
        if kind is None:
            custom = props.find(A + 'custGeom')
            points = custom_path(custom) if custom is not None else None
            kind = 'custom' if points else 'rect'
        adjust = {}
        if geometry is not None:
            for guide in geometry.iter(A + 'gd'):
                match = re.fullmatch(r'val (-?\d+)', guide.get('fmla') or '')
                if match:
                    adjust[guide.get('name')] = int(match.group(1))
        style = element.find(prefix + 'style')
        fill = self.fill(props, style, 'fillRef')
        line = props.find(A + 'ln')
        color, width, dash, head, tail = None, .75, None, None, None
        if style is not None:
            reference = style.find(A + 'lnRef')
            if reference is not None and reference.get('idx') != '0':
                color = self.color(reference)
        if line is not None:
            if line.find(A + 'noFill') is not None:
                color = None
            elif line.find(A + 'solidFill') is not None:
                color = self.color(line.find(A + 'solidFill')) or '000000'
            elif color is None and line.get('w') and prefix != DSP:
                color = '000000'
            if line.get('w'):
                width = max(integer(line.get('w'), 9525) / EMU, .25)
            preset = line.find(A + 'prstDash')
            dash = preset.get('val') if preset is not None else None
            ends = [line.find(A + n) for n in ('headEnd', 'tailEnd')]
            head, tail = (e is not None and e.get('type') not in (None, 'none')
                          for e in ends)
        blocks = self.shape_text(element, prefix)
        angle = integer(frame.get('rot'), 0) / 60000 % 360
        return Shape(
            kind=kind, x=box[0], y=box[1], w=box[2], h=box[3], angle=angle,
            flip_h=frame.get('flipH') in ('1', 'true'),
            flip_v=frame.get('flipV') in ('1', 'true'),
            fill=fill, line=color, line_width=width,
            dash=dash if dash not in ('solid', None) else None,
            head=head, tail=tail, blocks=blocks, adjust=points or adjust)

    def shape_text(self, element, prefix):
        content = element.find(f'{WPS}txbx/{W}txbxContent')
        if content is not None:
            return self.reader.story(self.reader.part, content)
        body = element.find(prefix + 'txBody')
        if body is None:
            return None
        blocks = []
        for item in body.findall(A + 'p'):
            kids = []
            for run in item:
                if run.tag in (A + 'r', A + 'fld'):
                    words = ''.join(t.text or '' for t in run.findall(A + 't'))
                    fmt = {}
                    props = run.find(A + 'rPr')
                    if props is not None:
                        size = integer(props.get('sz'))
                        if size:
                            fmt['size'] = size / 100
                        fmt['b'] = props.get('b') in ('1', 'true')
                        fmt['i'] = props.get('i') in ('1', 'true')
                        solid = props.find(A + 'solidFill')
                        if solid is not None:
                            fmt['color'] = self.color(solid) or ''
                    if words:
                        kids.append(Text(text=words, fmt=fmt))
                elif run.tag == A + 'br':
                    kids.append(Break(kind='line'))
            blocks.append(Para(kids=kids, props={'align': 'center'}, base={}))
        return blocks if any(b.kids for b in blocks) else None

    def fill(self, props, style, reference):
        if props.find(A + 'noFill') is not None:
            return None
        solid = props.find(A + 'solidFill')
        if solid is not None:
            return self.color(solid)
        gradient = props.find(A + 'gradFill')
        if gradient is not None:
            stop = gradient.find(f'{A}gsLst/{A}gs')
            return self.color(stop) if stop is not None else None
        if style is not None:
            element = style.find(A + reference)
            if element is not None and element.get('idx') != '0':
                return self.color(element)
        return None

    def color(self, element):
        """The colour inside an element, as RRGGBB, or None."""
        for child in element if element is not None else ():
            name = local_name(child)
            value = None
            if name == 'srgbClr':
                value = (child.get('val') or '').upper()
            elif name == 'sysClr':
                value = (child.get('lastClr') or '').upper()
            elif name == 'schemeClr':
                value = self.colors.get(child.get('val'))
            elif name == 'prstClr':
                value = {'black': '000000', 'white': 'FFFFFF', 'red': 'FF0000',
                         'green': '008000', 'blue': '0000FF', 'yellow': 'FFFF00',
                         'gray': '808080'}.get(child.get('val'))
            if value and re.fullmatch(r'[0-9A-F]{6}', value):
                return adjust_color(value, child)
        return None

    def single(self, item, width, height, anchored, alt, frame):
        shape = self.shape(item, Transform())
        if shape is None:
            blocks = self.shape_text(item, WPS)
            return [Box(blocks=blocks, width=width, anchored=anchored)] if blocks else []
        fill = item.find(f'{WPS}spPr/{A}blipFill/{A}blip')
        if fill is not None and fill.get(q('r:embed')) and not has_text(shape):
            return [self.picture(fill.get(q('r:embed')), width, height, alt,
                                 anchored=anchored)]
        return self.loose(
            shape, frame, width, lambda: by_itself(shape, width, self.report, anchored))

    def loose(self, shape, frame, width, alone):
        """A shape that may be a part of a drawing made of loose shapes."""
        place = anchor_place(frame) if frame.tag == WP + 'anchor' else None
        if place is None:
            return alone()
        shape.x, shape.y, paper = place
        return [placed(shape, paper, alone)]

    def composed(self, shapes, width, height, anchored, alt):
        shapes = [s for s in shapes if s is not None]
        if not shapes:
            return []
        pictures = [s for s in shapes if s.kind == 'picture']
        if len(pictures) == len(shapes) == 1:
            pic = pictures[0].pic
            pic.alt = pic.alt or alt
            return [pic]
        self.report.add('drawing-redrawn', alt)
        self.report.count('drawings')
        return [Drawing(shapes=shapes, width=width, height=height,
                        anchored=anchored, alt=alt)]

    # -- VML and embedded objects ---------------------------------------------

    def vml(self, element):
        out = []
        equation = self.ole(element)
        if equation is not None:
            return equation
        for child in element:
            self.vml_item(child, out, element.tag == W + 'object')
        return out

    def ole(self, element):
        """An equation of Equation Editor or MathType, or None."""
        item = element.find('.//' + O + 'OLEObject')
        if item is None:
            return None
        program = item.get('ProgID') or ''
        if not program.startswith('Equation'):
            if program.startswith(('Word.', 'Excel.', 'PowerPoint.', 'Package',
                                   'AcroExch', 'Visio')):
                # Its picture shows what is inside
                if element.find('.//' + V + 'imagedata') is None:
                    self.report.add('object', program)
            return None
        relation = self.reader.relationship(item.get(q('r:id')))
        latex = None
        if relation is not None and not relation.external:
            data = self.reader.package.media(relation.target)
            if data:
                latex = mtef.from_ole(data, self.reader.omml.text)
        if latex:
            self.report.add('mathtype')
            self.report.count('equations')
            return [Eq(latex=latex, display=False, plain='')]
        if latex == '':
            return []
        self.report.add('equation-old')
        return None

    def vml_item(self, item, out, embedded):
        name = local_name(item)
        if item.tag.startswith(O) or item.tag.startswith(W):
            return
        if name == 'shapetype':
            return
        looks = vml_style(item.get('style'))
        if looks.get('visibility') == 'hidden' or looks.get('display') == 'none':
            return
        if item.get(O + 'hr') in ('t', 'true'):
            out.append(Rule(width=None))
            return
        width, height = css(looks.get('width')), css(looks.get('height'))
        loose = looks.get('position') == 'absolute'
        if item.find(V + 'imagedata') is not None:
            pic = self.vml_picture(item, looks, width, height)
            place = vml_place(looks) if loose else None
            if place:
                out.append(placed(Shape(kind='picture', x=place[0], y=place[1], w=width, h=height,
                                        pic=pic, angle=0), place[2], lambda: [pic]))
            else:
                out.append(pic)
            return
        words = item.find(V + 'textpath')
        if words is not None and words.get('string'):
            out.append(Box(blocks=[Para(kids=[Text(text=words.get('string'), fmt={'b': True})],
                                        props={'align': 'center'}, base={})],
                           width=width, anchored=loose))
            return
        if name == 'group':
            shapes = []
            self.vml_group(item, vml_scale(item, looks), shapes)
            def group():
                return self.composed(shapes, width, height, loose, item.get('alt') or '')
            place = vml_place(looks) if loose and shapes else None
            if place is None:
                out.extend(group())
            else:
                out.append(placed(Shape(kind='group', x=place[0], y=place[1], w=width, h=height,
                                        adjust=shapes, angle=0), place[2], group))
            return
        if name not in VML_KINDS:
            return
        shape = self.vml_shape(item, looks, Transform())
        if shape is None:
            return
        place = vml_place(looks) if loose else None
        if name == 'line':
            place = shape.x, shape.y, vml_paper(looks)

        def alone():
            return by_itself(shape, shape.w, self.report, loose)
        if place is None:
            out.extend(alone())
        else:
            shape.x, shape.y, paper = place
            out.append(placed(shape, paper, alone))

    def vml_picture(self, item, looks, width, height):
        image = item.find(V + 'imagedata')
        crop = []
        for side in ('cropleft', 'croptop', 'cropright', 'cropbottom'):
            value = image.get(side) or '0'
            try:
                crop.append(float(value[:-1]) / 65536 if value.endswith('f') else float(value))
            except ValueError:
                crop.append(0)
        valid = any(crop) and all(0 <= c < 1 for c in crop) and \
            crop[0] + crop[2] < .99 and crop[1] + crop[3] < .99
        return self.picture(
            image.get(q('r:id')) or image.get(q('r:pict')), width, height,
            item.get('alt') or image.get(O + 'title') or '',
            external=bool(image.get(q('r:href'))),
            crop=tuple(crop) if valid else None,
            anchored=looks.get('position') == 'absolute')

    def vml_group(self, group, transform, shapes):
        for item in group:
            if len(shapes) >= MAX_SHAPES:
                return
            name = local_name(item)
            looks = vml_style(item.get('style'))
            if not item.tag.startswith(V) or name == 'shapetype' or \
                    looks.get('visibility') == 'hidden':
                continue
            if name == 'group':
                self.vml_group(item, vml_scale(item, looks, transform), shapes)
                continue
            if name not in VML_KINDS:
                continue
            shape = self.vml_shape(item, looks, transform)
            if shape is None:
                continue
            if item.find(V + 'imagedata') is not None:
                shape.kind = 'picture'
                shape.pic = self.vml_picture(item, looks, shape.w, shape.h)
                shape.blocks = None
            shapes.append(shape)

    def vml_shape(self, item, looks, transform):
        """A Shape from a VML shape; places in a group are plain numbers."""
        name = local_name(item)
        flip = looks.get('flip') or ''
        if name == 'line':
            ends = [[css(v) for v in re.split(r'[ ,]+', (item.get(k) or '0,0').strip())]
                    for k in ('from', 'to')]
            if any(len(e) != 2 for e in ends):
                return None
            (x0, y0), (x1, y1) = ends
            left, top, width, height = min(x0, x1), min(y0, y1), abs(x1 - x0), abs(y1 - y0)
            kind = 'line'
            flips = (x1 < x0) != ('x' in flip), (y1 < y0) != ('y' in flip)
        else:
            left, top = css(looks.get('left')), css(looks.get('top'))
            width, height = css(looks.get('width')), css(looks.get('height'))
            number = re.search(r'_t(\d+)$', item.get('type') or '')
            number = int(item.get(O + 'spt') or 0) if number is None and \
                (item.get(O + 'spt') or '0').isdigit() else int(number.group(1)) if number else 0
            kind = VML_KINDS[name] or VML_NUMBERS.get(number, 'rect')
            flips = 'x' in flip, 'y' in flip
        x, y = transform.x + left * transform.sx, transform.y + top * transform.sy
        width, height = abs(width * transform.sx), abs(height * transform.sy)
        if not all(abs(v) < 20000 for v in (x, y, width, height)) or not (width or height):
            return None
        try:
            angle = looks.get('rotation') or '0'
            angle = (float(angle[:-2]) / 65536 if angle.endswith('fd') else float(angle)) % 360
        except ValueError:
            angle = 0
        content = item.find(f'{V}textbox/{W}txbxContent')
        blocks = self.reader.story(self.reader.part, content) if content is not None else None
        stroke = item.find(V + 'stroke')
        ends = [(stroke.get(k) or 'none') if stroke is not None else 'none'
                for k in ('startarrow', 'endarrow')]
        line = vml_color(item.get('strokecolor')) or '000000'
        fill = vml_color(item.get('fillcolor'))
        if (item.get('stroked') or 't').lower() in ('f', 'false'):
            line = None
        if (item.get('filled') or 't').lower() in ('f', 'false'):
            fill = None
        dash = stroke.get('dashstyle') if stroke is not None else None
        return Shape(kind=kind, x=x, y=y, w=width, h=height, angle=angle,
                     flip_h=flips[0], flip_v=flips[1], fill=fill, line=line,
                     line_width=css(item.get('strokeweight')) or .75,
                     dash=VML_DASHES.get((dash or '').lower().replace(' ', '')),
                     head=ends[0] != 'none', tail=ends[1] != 'none', blocks=blocks, adjust={})


VML_KINDS = {'rect': 'rect', 'oval': 'ellipse', 'roundrect': 'roundRect', 'line': 'line',
             'shape': None}
VML_NUMBERS = {
    2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle',
    7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5',
    13: 'rightArrow', 15: 'homePlate', 20: 'line', 32: 'straightConnector1',
    33: 'bentConnector2', 34: 'bentConnector3', 38: 'curvedConnector3', 55: 'chevron',
    56: 'pentagon', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow',
    70: 'upDownArrow', 109: 'flowChartProcess', 110: 'flowChartDecision',
    111: 'flowChartInputOutput', 116: 'flowChartTerminator', 117: 'flowChartPreparation',
    118: 'flowChartManualInput', 119: 'flowChartManualOperation', 120: 'flowChartConnector',
    127: 'flowChartExtract', 128: 'flowChartMerge', 176: 'flowChartAlternateProcess',
    177: 'flowChartOffpageConnector',
}
VML_DASHES = {'dash': 'dash', 'longdash': 'lgDash', 'shortdash': 'sysDash', 'dot': 'dot',
              'shortdot': 'sysDot', '11': 'sysDot', 'dashdot': 'dashDot',
              'longdashdot': 'lgDashDot', 'shortdashdot': 'sysDashDot'}
COLOR_NAMES = {'black': '000000', 'white': 'FFFFFF', 'red': 'FF0000', 'green': '008000',
               'blue': '0000FF', 'yellow': 'FFFF00', 'gray': '808080', 'silver': 'C0C0C0'}


def vml_color(text):
    """"#4f81bd [3204]" and "red", as RRGGBB."""
    word = (text or '').strip().split(' ')[0].lower()
    if re.fullmatch(r'#[0-9a-f]{6}', word):
        return word[1:].upper()
    if re.fullmatch(r'#[0-9a-f]{3}', word):
        return ''.join(c * 2 for c in word[1:]).upper()
    return COLOR_NAMES.get(word)


def vml_scale(group, looks, outer=None):
    """From the numbers inside a group to points."""
    def pair(name, usual):
        values = re.findall(r'-?\d+', group.get(name) or '')
        return (float(values[0]), float(values[1])) if len(values) == 2 else usual
    width, height = css(looks.get('width')), css(looks.get('height'))
    across, down = pair('coordsize', (1000, 1000))
    x, y = pair('coordorigin', (0, 0))
    left, top = (css(looks.get('left')), css(looks.get('top'))) if outer else (0, 0)
    sx, sy = width / across if across else 1, height / down if down else 1
    return (outer or Transform()).then(left - x * sx, top - y * sy, sx, sy)


def vml_paper(looks):
    return looks.get('mso-position-vertical-relative') in ('page', 'margin')


def vml_place(looks):
    """(x, y, from the top of the page) of a loose shape, or None."""
    if (looks.get('mso-position-horizontal') or 'absolute') != 'absolute' or \
            (looks.get('mso-position-vertical') or 'absolute') != 'absolute':
        return None
    x = css(looks.get('margin-left') or looks.get('left'))
    y = css(looks.get('margin-top') or looks.get('top'))
    if looks.get('mso-position-horizontal-relative') != 'page':
        x += MARGIN
    if looks.get('mso-position-vertical-relative') == 'margin':
        y += MARGIN
    return x, y, vml_paper(looks)


def anchor_place(frame):
    """(x, y, from the top of the page) of a loose shape, or None."""
    found = []
    for name in ('positionH', 'positionV'):
        position = frame.find(WP + name)
        offset = position.find(WP + 'posOffset') if position is not None else None
        value = integer((offset.text or '').strip()) if offset is not None else None
        if value is None or abs(value) > 5e7:
            return None
        value /= EMU
        origin = position.get('relativeFrom') or ''
        if name == 'positionH' and origin not in ('page', 'leftMargin') or \
                name == 'positionV' and origin == 'margin':
            value += MARGIN
        found.append(value)
    return found[0], found[1], origin in ('page', 'margin', 'topMargin')


class Transform:
    """Places shapes of a group: scale, then move."""

    def __init__(self, x=0.0, y=0.0, sx=1.0, sy=1.0):
        self.x, self.y, self.sx, self.sy = x, y, sx, sy

    def then(self, x, y, sx, sy):
        return Transform(self.x + x * self.sx, self.y + y * self.sy,
                         self.sx * sx, self.sy * sy)

    def box(self, frame):
        if frame is None:
            return None
        offset, size = point(frame, 'off'), point(frame, 'ext')
        if offset is None or size is None:
            return None
        found = ((self.x + offset[0] * self.sx) / EMU, (self.y + offset[1] * self.sy) / EMU,
                 size[0] * self.sx / EMU, size[1] * self.sy / EMU)
        return found if all(abs(v) < 20000 for v in found) else None


def point(frame, name):
    element = frame.find(A + name)
    if element is None:
        return None
    if name.lower().endswith('ext'):
        return integer(element.get('cx'), 0), integer(element.get('cy'), 0)
    return integer(element.get('x'), 0), integer(element.get('y'), 0)


def custom_path(custom):
    """[(command, points in parts of one)] of a free-form shape."""
    path = custom.find(f'{A}pathLst/{A}path')
    if path is None:
        return None
    width, height = integer(path.get('w'), 0), integer(path.get('h'), 0)
    if not width or not height:
        return None
    found = []
    for step in path:
        name = local_name(step)
        points = []
        for item in step.findall(A + 'pt'):
            x, y = integer(item.get('x')), integer(item.get('y'))
            if x is None or y is None:
                return None
            points.append((x / width, y / height))
        if name in ('moveTo', 'lnTo', 'cubicBezTo', 'quadBezTo', 'close'):
            found.append((name, points))
        else:
            return None
        if len(found) > 3000:
            return None
    return found or None


def scheme_colors(theme):
    colors = {'tx1': '000000', 'bg1': 'FFFFFF', 'dk1': '000000', 'lt1': 'FFFFFF',
              'accent1': '4472C4', 'accent2': 'ED7D31', 'accent3': 'A5A5A5',
              'accent4': 'FFC000', 'accent5': '5B9BD5', 'accent6': '70AD47',
              'dk2': '44546A', 'lt2': 'E7E6E6'}
    scheme = theme.find('.//' + A + 'clrScheme') if theme is not None else None
    for child in scheme if scheme is not None else ():
        for color in child:
            value = (color.get('val') if color.tag == A + 'srgbClr'
                     else color.get('lastClr') or '')
            if value and re.fullmatch(r'[0-9A-Fa-f]{6}', value):
                colors[local_name(child)] = value.upper()
    colors.update(tx1=colors['dk1'], bg1=colors['lt1'], tx2=colors['dk2'],
                  bg2=colors['lt2'])
    return colors


def adjust_color(value, element):
    parts = [int(value[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    for change in element:
        name = local_name(change)
        amount = integer(change.get('val'), 100000) / 100000
        if name == 'lumMod':
            parts = scale_light(parts, amount, 0)
        elif name == 'lumOff':
            parts = scale_light(parts, 1, amount)
        elif name == 'tint':
            parts = [1 - (1 - p) * amount for p in parts]
        elif name == 'shade':
            parts = [p * amount for p in parts]
    return ''.join(f'{round(min(max(p, 0), 1) * 255):02X}' for p in parts)


def scale_light(parts, factor, offset):
    import colorsys
    h, l, s = colorsys.rgb_to_hls(*parts)
    return list(colorsys.hls_to_rgb(h, min(max(l * factor + offset, 0), 1), s))


def vml_style(text):
    return {key.strip().lower(): value.strip() for key, _, value in
            (part.partition(':') for part in (text or '').split(';')) if value}


def css(value):
    """A CSS length in points."""
    match = re.fullmatch(r'(-?[\d.]+)\s*(pt|px|in|cm|mm|pc)?', value or '')
    if not match:
        return 0
    try:
        return float(match.group(1)) * {
            'pt': 1, 'px': .75, 'in': 72, 'cm': 28.346, 'mm': 2.8346, 'pc': 12
        }.get(match.group(2), 1)
    except ValueError:
        return 0
