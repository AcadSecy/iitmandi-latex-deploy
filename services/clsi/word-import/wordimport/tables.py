"""Word tables to tabular and longtable."""

from .model import Box, Break, Para, Row, Table, Text, plain, walk
from .structure import PICTURES, has, visible

SIZES = ('normalsize', 'small', 'footnotesize', 'scriptsize')
SHRINK = {'normalsize': 1, 'small': .91, 'footnotesize': .82, 'scriptsize': .73}


class Grid:
    """Cells at their columns, with merged cells and lines worked out."""

    def __init__(self, table, narrow=True):
        self.table = table
        rows = []
        for row in table.rows:
            cells = []
            for cell in row.cells:
                if cell.borders.get('hmerge') == 'more' and cells:
                    cells[-1].span += cell.span
                    extra = [b for b in cell.blocks if isinstance(b, Table) or visible(b)]
                    cells[-1].blocks = cells[-1].blocks + extra
                    continue
                cells.append(cell)
            rows.append(cells)
        count = max((sum(c.span for c in cells) + r.before + r.after
                     for cells, r in zip(rows, table.rows)), default=0)
        widths = [max(w, 0) for w in table.grid[:count]]
        known = [w for w in widths if w]
        usual = sum(known) / len(known) if known else 1500
        widths += [usual] * (count - len(widths))
        if not any(widths):
            widths = [usual] * count
        self.edges = [0]
        for width in widths:
            self.edges.append(self.edges[-1] + width)
        placed = []
        for cells, row in zip(rows, table.rows):
            at = row.before
            line = []
            for cell in cells:
                line.append([at, min(at + cell.span, count), cell])
                at += cell.span
            placed.append(line)
        if narrow:
            placed = self.tidy_edges(placed, count)
        used = sorted({e for line in placed for a, b, _ in line for e in (a, b)} |
                      ({0} if not placed or not placed[0] else set()))
        index = {edge: i for i, edge in enumerate(used)}
        self.columns = max(len(used) - 1, 1)
        self.widths = [max(self.edges[used[i + 1]] - self.edges[used[i]], 1)
                       for i in range(len(used) - 1)] or [1]
        self.rows = []
        for line in placed:
            found = []
            for first, last, cell in line:
                a, b = index[first], index[last]
                if a == b:
                    continue
                cell.column, cell.span, cell.rows = a, b - a, 1
                found.append(cell)
            self.rows.append(found)
        self.merge_down()

    def tidy_edges(self, placed, count):
        """Joins column edges that differ by a hair, as hand-drawn ones do."""
        mapping = {}
        last = None
        for edge in range(count + 1):
            if last is not None and self.edges[edge] - self.edges[last] < 110 and \
                    not any(a == last and b == edge or
                            mapping.get(a, a) == last and b == edge
                            for line in placed for a, b, _ in line):
                mapping[edge] = last
            else:
                mapping[edge] = last = edge
        return [[[mapping[a], mapping[b], cell] for a, b, cell in line] for line in placed]

    def merge_down(self):
        owners = {}
        self.covered = {}
        for number, line in enumerate(self.rows):
            now = {}
            for cell in line:
                key = (cell.column, cell.span)
                if cell.merge == 'more' and key in owners:
                    owner = owners[key]
                    owner.rows += 1
                    self.covered[id(cell)] = owner
                    now[key] = owner
                    extra = [b for b in cell.blocks if isinstance(b, Table) or visible(b)]
                    owner.blocks = owner.blocks + extra
                elif cell.merge:
                    now[key] = cell
            owners = now
        self.count = len(self.rows)

    # -- lines ---------------------------------------------------------------

    def at(self, row, column):
        if 0 <= row < len(self.rows):
            for cell in self.rows[row]:
                if cell.column <= column < cell.column + cell.span:
                    return cell
        return None

    def side(self, cell, row, name):
        """Whether the cell itself asks for a line on this side."""
        borders = cell.borders
        if name in borders:
            return borders[name], True
        styled = borders.get('style', {})
        if name in styled:
            return styled[name], False
        table = borders.get('table', {})
        first = {'left': cell.column == 0, 'right': cell.column + cell.span == self.columns,
                 'top': row == 0, 'bottom': row == self.count - 1}[name]
        inner = 'insideV' if name in ('left', 'right') else 'insideH'
        if not first and inner in styled:
            return styled[inner], False
        return table.get(name if first else inner, 0), False

    def between(self, one, two):
        """Two neighbours share one line: what is set by hand decides."""
        found = [f for f in (one, two) if f is not None]
        strong = [value for value, own in found if own]
        if strong:
            return any(strong)
        return any(value for value, _ in found)

    def vertical(self, row, edge):
        """Whether there is a line at the left of column `edge`."""
        before = self.at(row, edge - 1) if edge else None
        after = self.at(row, edge) if edge < self.columns else None
        if before is not None and before is after:
            return False
        return bool(self.between(
            self.side(before, row, 'right') if before is not None else None,
            self.side(after, row, 'left') if after is not None else None))

    def horizontal(self, below, column):
        """Whether there is a line above row `below` in this column."""
        upper = self.at(below - 1, column) if below else None
        lower = self.at(below, column) if below < self.count else None
        if lower is not None and id(lower) in self.covered:
            return False
        return bool(self.between(
            self.side(upper, below - 1, 'bottom') if upper is not None else None,
            self.side(lower, below, 'top') if lower is not None else None))

    def rule(self, below):
        flags = [self.horizontal(below, c) for c in range(self.columns)]
        if all(flags):
            return r'\hline'
        out = []
        start = None
        for column, flag in enumerate(flags + [False]):
            if flag and start is None:
                start = column
            elif not flag and start is not None:
                out.append(f'\\cline{{{start + 1}-{column}}}')
                start = None
        return ''.join(out)


def alignment(cell):
    """The alignment of most of a cell's paragraphs."""
    found = {}
    for block in cell.blocks:
        if isinstance(block, Para) and visible(block):
            align = block.props.get('align') or 'left'
            found[align] = found.get(align, 0) + 1
    best = max(found, key=found.get) if found else None
    return {'center': 'c', 'right': 'r', None: None}.get(best, 'l')


class InParts(str):
    """A table that became text or several tables; no float can hold it."""


class TableWriter:
    def __init__(self, writer):
        self.writer = writer

    def tabular(self, table, ctx, caption=None, above=True):
        """The LaTeX of a table; with a caption, a longtable or a float."""
        grid = Grid(table)
        if not any(grid.rows):
            return ''
        writer = self.writer
        base, command = self.size(table, ctx)
        size = base.get('size') or 10
        parts = self.parts(grid, size, ctx)
        if parts:
            return self.in_parts(parts, ctx, caption, above)
        for line in grid.rows:
            for cell in line:
                if any(isinstance(b, Table) or has(b, PICTURES) or b.number
                       for b in cell.blocks if isinstance(b, (Table, Para))):
                    cell.blocks = writer.structure.inside(cell.blocks)
        wide = self.needs_width(grid, size, ctx)
        long = self.is_long(grid, size, ctx, wide)
        fractions = None
        if wide:
            total = sum(grid.widths)
            share = min(total / 20 / ctx.width, 1) if ctx.width else 1
            if share > .9 or share < .2:
                share = 1
            fractions = [round(share * w / total, 3) for w in grid.widths]
            command = self.shrink(grid, fractions, size, ctx, command)
        inner = ctx.but(table=ctx.table + 1, base=base, notes=None if long else [],
                        lists=0, plain_cells=not wide, bare=False)
        columns = [self.column_alignment(grid, c) for c in range(grid.columns)]
        lines = [self.usual_line(grid, e) for e in range(grid.columns + 1)]
        middle = wide and self.middle(grid)
        spec = self.spec(columns, lines, fractions, 0, grid.columns, middle)
        head = 0
        while head < grid.count - 1 and table.rows[head].header:
            head += 1
        body = []
        for number in range(grid.count):
            rule = grid.rule(number)
            row = self.row(grid, number, columns, lines, fractions, middle, inner)
            if rule:
                body.append(rule)
            body.append(row + r' \\')
            if long and head and number == head - 1:
                under = grid.rule(number + 1)
                body.append((under + '\n' if under else '') + r'\endhead')
        last = grid.rule(grid.count)
        if last:
            body.append(last)
        writer.need('array')
        text = '\n'.join('  ' + line for line in body)
        if long:
            writer.need('longtable')
            top = f'  {caption}\\\\\n' if caption and above else ''
            bottom = f'\n  {caption}' if caption and not above else ''
            place = '[l]' if table.align in (None, 'left', 'both') and not caption else ''
            out = (f'\\begin{{longtable}}{place}{{{spec}}}\n{top}{text}{bottom}\n'
                   f'\\end{{longtable}}')
            if command:
                out = f'{{\\{command}\n{out}\n}}'
            return out
        place = '[t]' if ctx.table else ''
        out = f'\\begin{{tabular}}{place}{{{spec}}}\n{text}\n\\end{{tabular}}'
        if command:
            out = f'{{\\{command}\n{out}}}'
        if inner.notes:
            if ctx.notes is None:
                out += '\n' + writer.flush_notes(inner.notes)
            else:
                ctx.notes.extend(inner.notes)
        return out

    # -- widths ---------------------------------------------------------------

    def size(self, table, ctx):
        """The table's own font size, when most of it has another one."""
        sizes = {}
        for row in table.rows:
            for cell in row.cells:
                for block in cell.blocks:
                    if isinstance(block, Para):
                        for node in walk(block.kids):
                            if isinstance(node, Text):
                                key = node.fmt.get('size') or self.writer.size
                                sizes[key] = sizes.get(key, 0) + len(node.text)
        best = max(sizes, key=sizes.get) if sizes else None
        old = ctx.base.get('size') or self.writer.size
        if best is None or abs(best - old) < .9:
            return dict(ctx.base), ''
        command = self.writer.size_command(best)
        if not command or command.startswith('fontsize'):
            return dict(ctx.base), ''
        return dict(ctx.base, size=best), command

    def needs_width(self, grid, size, ctx):
        """Whether columns need set widths, because text must wrap."""
        natural = [0.0] * grid.columns
        for line in grid.rows:
            for cell in line:
                if id(cell) in grid.covered:
                    continue
                shown = [b for b in cell.blocks if not isinstance(b, Para) or visible(b)]
                if len(shown) > 1 or any(not isinstance(b, Para) for b in shown):
                    return True
                for block in shown:
                    if has(block, PICTURES + (Break,)) or block.number:
                        return True
                    width = len(plain(block.kids)) * size * .5
                    if cell.span == 1:
                        natural[cell.column] = max(natural[cell.column], width)
                    elif width > ctx.width * .95:
                        return True
        return sum(natural) + 12 * grid.columns > ctx.width * .98

    def shrink(self, grid, fractions, size, ctx, command):
        """A smaller size when a word is wider than its column."""
        tight = 1.0
        for line in grid.rows:
            for cell in line:
                share = sum(fractions[cell.column:cell.column + cell.span])
                room = share * ctx.width - 12
                for block in cell.blocks:
                    if isinstance(block, Para) and not has(block, PICTURES):
                        for word in plain(block.kids).split():
                            if len(word) > 30:
                                continue
                            tight = min(tight, max(room, 4) / (len(word) * size * .52 + .1))
        if tight >= 1:
            return command
        start = SIZES.index(command) if command in SIZES else 0
        for name in SIZES[start:]:
            if SHRINK[name] / SHRINK[SIZES[start]] <= tight:
                return name if name != 'normalsize' else command
        return SIZES[-1]

    # -- heights --------------------------------------------------------------

    def is_long(self, grid, size, ctx, wide):
        if ctx.table or ctx.columns > 1 or ctx.lists or ctx.bare:
            return False
        return sum(self.heights(grid, size, ctx.width, wide)) > ctx.height * .72

    def heights(self, grid, size, width, wide=True):
        """About how high each row is, in points."""
        total = sum(grid.widths)
        found = []
        for line in grid.rows:
            most = 0
            for cell in line:
                if cell.rows > 1 or id(cell) in grid.covered:
                    continue
                room = max(sum(grid.widths[cell.column:cell.column + cell.span])
                           / total * width - 12, 10)
                most = max(most, self.block_height(cell.blocks, size, room, wide))
            found.append(max(most, size * 1.25) + 3)
        return found

    def block_height(self, blocks, size, room, wide=True):
        height = 0
        for block in blocks:
            if isinstance(block, Para):
                length = len(plain(block.kids)) * size * .5
                height += (max(1, -(-length // room)) if wide else 1) * size * 1.25
                for node in walk(block.kids):
                    if isinstance(node, PICTURES):
                        height += node.height or 0
                    elif isinstance(node, Box):
                        height += self.block_height(
                            node.blocks or (), size, min(node.width or room, room))
            elif isinstance(block, Table):
                height += sum(self.table_height(block, size, room))
        return height

    def table_height(self, table, size, room):
        """Rows of a table in a cell, without working out its grid."""
        for row in table.rows:
            spans = sum(max(c.span, 1) for c in row.cells) or 1
            yield max((self.block_height(c.blocks, size, max(room * c.span / spans - 12, 10))
                       for c in row.cells), default=0) + 3

    # -- rows that no page can hold ---------------------------------------------

    def parts(self, grid, size, ctx):
        """[(whether it stays a table, rows)] when a table must be taken apart.

        LaTeX never breaks a row across pages, so what is longer than a page
        would run off its end. Such rows become text; in columns, where long
        tables can't stand, the other rows become several tables."""
        if ctx.table:
            return None
        heights = self.heights(grid, size, ctx.width)
        tall = {n for n, height in enumerate(heights) if height > ctx.height * .9}
        split = (ctx.columns > 1 or ctx.lists) and sum(heights) > ctx.height * .8 and \
            len(heights) > 1
        if not tall and not split:
            return None
        # Rows that share a merged cell stay together
        groups = []
        end = 0
        for number, line in enumerate(grid.rows):
            if number >= end:
                groups.append([number])
            else:
                groups[-1].append(number)
            end = max([end, *(number + c.rows for c in line if id(c) not in grid.covered)])
        out = []
        height = 0
        for group in groups:
            loose = any(n in tall for n in group)
            more = sum(heights[n] for n in group)
            if out and out[-1][0] and not loose and not (
                    split and height + more > ctx.height * .6):
                out[-1][1].extend(group)
                height += more
            else:
                out.append([not loose, list(group)])
                height = more
        if len(out) == 1 and out[0][0]:
            return None
        return [(keep, grid, rows) for keep, rows in out]

    def in_parts(self, parts, ctx, caption, above):
        writer = self.writer
        out = []
        for keep, grid, rows in parts:
            if keep:
                cells = [Row(cells=grid.rows[n], header=grid.table.rows[n].header, before=grid.rows[n][0].column
                             if grid.rows[n] else 0, after=0) for n in rows if grid.rows[n]]
                for cell in (c for row in cells for c in row.cells):
                    cell.borders.pop('hmerge', None)
                    if id(cell) in grid.covered:
                        cell.blocks = []
                table = Table(rows=cells, grid=list(grid.widths), align=grid.table.align)
                out.append('\\noindent\n' + self.tabular(table, ctx))
                continue
            writer.report.add('table-text')
            for number in rows:
                for cell in grid.rows[number]:
                    if id(cell) in grid.covered:
                        continue
                    text = writer.flow(writer.structure.inside(cell.blocks), ctx)
                    if text.strip():
                        out.append(text)
        if caption:
            writer.need('caption')
            line = caption.replace('\\caption', '\\captionof{table}', 1)
            line = f'\\begin{{center}}\n{line}\n\\end{{center}}'
            out = [line, *out] if above else [*out, line]
        return InParts('\n\n'.join(out))

    # -- columns ----------------------------------------------------------------

    @staticmethod
    def column_alignment(grid, column):
        found = {}
        for number, line in enumerate(grid.rows):
            for cell in line:
                if cell.column == column and cell.span == 1 and (
                        number or len(grid.rows) < 3):
                    align = alignment(cell)
                    if align:
                        found[align] = found.get(align, 0) + 1
        return max(found, key=found.get) if found else 'l'

    @staticmethod
    def usual_line(grid, edge):
        """A line in most rows at this edge, counting only rows with one."""
        yes = no = 0
        for row in range(grid.count):
            left = grid.at(row, edge - 1) if edge else None
            right = grid.at(row, edge) if edge < grid.columns else None
            if left is right and left is not None:
                continue
            if grid.vertical(row, edge):
                yes += 1
            else:
                no += 1
        return yes >= no and yes > 0

    @staticmethod
    def middle(grid):
        cells = [c for line in grid.rows for c in line]
        return sum(c.valign == 'center' for c in cells) * 2 > len(cells)

    def spec(self, columns, lines, fractions, first, last, middle, align=None):
        out = '|' if lines[first] else ''
        for column in range(first, last):
            out += self.kind(align or columns[column], fractions and fractions[column], middle)
            out += '|' if lines[column + 1] else ''
        return out

    def kind(self, align, fraction, middle):
        if not fraction:
            return align
        name = {'l': 'L', 'c': 'C', 'r': 'R'}[align]
        if middle:
            name = {'L': 'K', 'C': 'M', 'R': 'N'}[name]
        self.writer.need('column-' + name)
        return f'{name}{{{fraction:g}}}'

    # -- rows ---------------------------------------------------------------------

    def row(self, grid, number, columns, lines, fractions, middle, ctx):
        line = grid.rows[number]
        out = []
        at = 0
        fills = {cell.fill for cell in line}
        whole = None
        if len(fills) == 1 and line and line[0].fill and sum(c.span for c in line) == grid.columns:
            whole = line[0].fill
            self.writer.need('colortbl')
        for cell in line:
            while at < cell.column:
                out.append('')
                at += 1
            out.append(self.cell(grid, number, cell, columns, lines, fractions,
                                 middle, ctx, whole is None))
            at = cell.column + cell.span
        while at < grid.columns:
            out.append('')
            at += 1
        # The end of the line after a comment has to stay
        text = ' & '.join(out).rstrip(' ')
        if whole:
            text = f'\\rowcolor[HTML]{{{whole}}} ' + text
        # A cell that starts with [ would be read as the space after \\
        return '{}' + text if text.lstrip().startswith('[') else text

    def cell(self, grid, number, cell, columns, lines, fractions, middle, ctx, paint):
        writer = self.writer
        owner = grid.covered.get(id(cell))
        share = round(sum(fractions[cell.column:cell.column + cell.span]), 3) if fractions else None
        width = (share or cell.span / grid.columns) * ctx.width - 12
        align = alignment(owner or cell) or columns[cell.column]
        text = ''
        filled = cell.fill
        last = owner is not None and number == self.last_row(grid, owner)
        source = cell
        if owner is not None:
            source = owner if last and owner.fill else None
        elif cell.rows > 1 and cell.fill:
            source = None
        if source is not None:
            text = writer.cell_text(source, ctx.but(width=max(width, 10)), align, bool(fractions))
            if source.vertical and text:
                writer.need('graphicx')
                if any(s in text for s in ('\n\n', '\\newline', '\\par}', '\\begin{')):
                    box_width = r'\linewidth' if fractions else f'{max(width, 10):.0f}pt'
                    text = f'\\begin{{minipage}}{{{box_width}}}\n{text}\n\\end{{minipage}}'
                text = f'\\rotatebox{{90}}{{{text}}}'
            if source.rows > 1 and text:
                writer.need('multirow')
                size = -source.rows if source is not cell else source.rows
                text = f'\\multirow{{{size}}}{{{chr(92) + "linewidth" if fractions else "*"}}}{{{text}}}'
        if paint and filled:
            writer.need('colortbl')
            text = f'\\cellcolor[HTML]{{{filled}}}' + (' ' if text[:1].isalpha() else '') + text
        first, end = cell.column, cell.column + cell.span
        left = grid.vertical(number, first) if first == 0 else None
        right = grid.vertical(number, end)
        same = (left is None or left == lines[first]) and right == lines[end]
        if cell.span == 1 and same:
            if not fractions and align != columns[first] and text:
                pass
            else:
                if fractions and align != columns[first] and text:
                    text = {'l': r'\raggedright', 'c': r'\centering', 'r': r'\raggedleft'}[align] + \
                        r'\arraybackslash ' + text
                return text
        spec = ('|' if (left if left is not None else False) else '') + self.kind(
            align if cell.span == 1 or text else 'c', share, middle) + ('|' if right else '')
        if first == 0 and left is None and lines[0]:
            spec = '|' + spec
        return f'\\multicolumn{{{cell.span}}}{{{spec}}}{{{text}}}'

    @staticmethod
    def last_row(grid, owner):
        found = 0
        for number, line in enumerate(grid.rows):
            for cell in line:
                if cell is owner or grid.covered.get(id(cell)) is owner:
                    found = number
        return found
