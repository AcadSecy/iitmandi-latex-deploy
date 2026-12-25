"""Where the lines of ruled tables run, and which of their cells are joined.

Only the lines count here, not the text. Lines that touch each other belong to
one table. They cut its area into small fields, and fields without a line
between them are one cell, so a cell can take up several rows and columns.
Anything whose cells are not all rectangles is not a table but a drawing.
"""

SNAP = 3.0  # points: lines closer than this are one line, or touch
NARROW = 6.0  # points: no column is narrower
MAX_LINES = 4000
MAX_FIELDS = 6000


class Grid:
    """A ruled table: its box, the positions of its lines, and its cells.

    A cell is (row, column, rows, columns, box). ruled holds the numbers of
    the rows with a line above them, from 1 on.
    """

    def __init__(self, box, across, down, cells):
        self.box, self.across, self.down, self.cells = box, across, down, cells

    @property
    def rows(self):
        return len(self.down) - 1

    @property
    def columns(self):
        return len(self.across) - 1


def find_grids(rules, frames):
    """The ruled tables of a page. rules are thin boxes, frames those of drawn rectangles."""
    found = read_lines(*lines_of(rules))
    # Cells can also be drawn as rectangles, or only be coloured
    free = [f for f in frames if f[2] - f[0] > 8 and f[3] - f[1] > 5 and not any(touches(f, grid.box) for grid in found)]
    free = [f for f in free if not any(f is not other and within(f, other) for other in free)]
    if len(free) >= 4:
        edges = []
        for x0, y0, x1, y1 in free[:MAX_LINES // 4]:
            edges += [(x0, y0, x1, y0), (x0, y1, x1, y1), (x0, y0, x0, y1), (x1, y0, x1, y1)]
        loose = [r for r in rules if not any(touches(r, grid.box) for grid in found)]
        found += read_lines(*lines_of([*loose, *edges]))
    return sorted(found, key=lambda grid: (grid.box[1], grid.box[0]))


def touches(a, b):
    return min(a[2], b[2]) - max(a[0], b[0]) > 0 and min(a[3], b[3]) - max(a[1], b[1]) > 0


def within(a, b):
    """Whether a lies in b and is smaller: the background of the text in a coloured cell."""
    return a[0] >= b[0] - 1 and a[1] >= b[1] - 1 and a[2] <= b[2] + 1 and a[3] <= b[3] + 1 and \
        (a[2] - a[0]) + (a[3] - a[1]) < (b[2] - b[0]) + (b[3] - b[1]) - 2


def lines_of(rules):
    """Lines across and down as (from, to, position), with the pieces of each joined."""
    across, down = [], []
    for x0, y0, x1, y1 in rules[:MAX_LINES]:
        if x1 - x0 >= y1 - y0:
            across.append((x0, x1, (y0 + y1) / 2))
        else:
            down.append((y0, y1, (x0 + x1) / 2))
    return join_pieces(across), join_pieces(down)


def join_pieces(lines, gap=4.0):
    """One line for all the pieces at one position that follow each other."""
    groups = []
    for line in sorted(lines, key=lambda l: l[2]):
        if groups and line[2] - groups[-1][-1][2] < 1.0 and line[2] - groups[-1][0][2] < 2.0:
            groups[-1].append(line)
        else:
            groups.append([line])
    result = []
    for group in groups:
        joined = []
        for start, end, at in sorted(group):
            if joined and start - joined[-1][1] < gap:
                joined[-1][1] = max(joined[-1][1], end)
            else:
                joined.append([start, end, at])
        result += [tuple(line) for line in joined]
    return result


def read_lines(across, down):
    """A Grid for each group of lines that touch."""
    down = sorted((line for line in down if line[1] - line[0] > 4), key=lambda l: l[2])
    across = [line for line in across if line[1] - line[0] > 8]
    parent = list(range(len(across) + len(down)))

    def root(index):
        while parent[index] != index:
            parent[index] = parent[parent[index]]
            index = parent[index]
        return index

    places = [line[2] for line in down]
    for number, (x0, x1, y) in enumerate(across):
        for index in range(first_from(places, x0 - SNAP), len(down)):
            y0, y1, x = down[index]
            if x > x1 + SNAP:
                break
            if y0 - SNAP <= y <= y1 + SNAP:
                parent[root(len(across) + index)] = root(number)
    groups = {}
    for index in range(len(parent)):
        kind = groups.setdefault(root(index), ([], []))
        kind[index >= len(across)].append(across[index] if index < len(across) else down[index - len(across)])
    result = []
    for flat, upright in groups.values():
        grid = make_grid(flat, upright) if len(flat) >= 2 and upright else None
        if grid:
            result.append(grid)
    return result


def first_from(values, target):
    low, high = 0, len(values)
    while low < high:
        half = (low + high) // 2
        if values[half] < target:
            low = half + 1
        else:
            high = half
    return low


def places_of(values, least):
    """The distinct positions among values: those closer than least are one."""
    result = []
    for value in sorted(values):
        if result and value - result[-1][-1] < least:
            result[-1].append(value)
        else:
            result.append([value])
    return [sum(group) / len(group) for group in result]


def nearest(places, value):
    return min(range(len(places)), key=lambda index: abs(places[index] - value))


def make_grid(flat, upright):
    """The Grid that lines across (flat) and down (upright) form, or None."""
    xs = places_of([*(l[2] for l in upright), min(l[0] for l in flat), max(l[1] for l in flat)], NARROW)
    ys = places_of([*(l[2] for l in flat), min(l[0] for l in upright), max(l[1] for l in upright)], SNAP)
    columns, rows = len(xs) - 1, len(ys) - 1
    if columns < 2 or rows < 1 or columns * rows > MAX_FIELDS:
        return None
    # wall[row][i]: a line down at xs[i] beside the row; floor[i][column]: a line across at ys[i]
    wall = [[False] * (columns + 1) for _ in range(rows)]
    for y0, y1, x in upright:
        index = nearest(xs, x)
        for row in range(rows):
            if min(y1, ys[row + 1]) - max(y0, ys[row]) > 0.6 * (ys[row + 1] - ys[row]):
                wall[row][index] = True
    floor = [[False] * columns for _ in range(rows + 1)]
    for x0, x1, y in flat:
        index = nearest(ys, y)
        for column in range(columns):
            if min(x1, xs[column + 1]) - max(x0, xs[column]) > 0.6 * (xs[column + 1] - xs[column]):
                floor[index][column] = True
    owner, cells = {}, []
    for row in range(rows):
        for column in range(columns):
            if (row, column) in owner:
                continue
            # The largest field to the right and down without a line in it
            wide = 1
            while column + wide < columns and not wall[row][column + wide]:
                wide += 1
            high = 1
            while row + high < rows and not any(floor[row + high][column:column + wide]):
                high += 1
            fields = [(r, c) for r in range(row, row + high) for c in range(column, column + wide)]
            if any(field in owner for field in fields):
                return None
            for r in range(row, row + high):
                # a line that ends inside the cell, or none where the cell ends
                if any(wall[r][column + 1:column + wide]) or column and not wall[r][column] or \
                        column + wide < columns and not wall[r][column + wide]:
                    return None
            for r in range(row + 1, row + high):
                if any(floor[r][column:column + wide]):
                    return None
            if row + high < rows and not all(floor[row + high][column:column + wide]):
                return None
            for field in fields:
                owner[field] = len(cells)
            cells.append((row, column, high, wide, (xs[column], ys[row], xs[column + wide], ys[row + high])))
    if len(cells) < 2 or all(cell[3] == columns for cell in cells):
        return None  # a box, or boxes one under another
    return Grid((xs[0], ys[0], xs[-1], ys[-1]), xs, ys, cells)
