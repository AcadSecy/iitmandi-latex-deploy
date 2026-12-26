"""Post-recognition disambiguation for handwritten math tokens.

Uses neighbour glyph sizes (when stroke alignment is unambiguous) and formula
context to fix common shape confusions:
- large drawn x read as X
- small drawn o (or o inside cos/cot/log) read as 0
- tall drawn l (or l inside ln/log/lim, or differential dl) read as 1

Standard library only, so unit tests run without numpy or Pillow.
"""
import math
import re
from statistics import median

LOWER_XHEIGHT = set('acemnorsuvwxz')
LOWER_ALPHA = set('abcdefghijklmnopqrstuvwxyz')
UPPER_ALPHA = set('ABCDEFGHIJKLMNOPQRSTUVWXYZ')
DIGITS = set('0123456789')
# Full-height glyphs without descenders, for comparing digit 0 against small o
CAP_AND_DIGIT = DIGITS | UPPER_ALPHA | set('bdhklt')
# All glyphs that reach cap/digit height or extend below the baseline
FULL_HEIGHT = CAP_AND_DIGIT | set('fgjpqy')

LAYOUT = {'{', '}', '^', '_', '&', r'\\', r'\begin', r'\end'}
MATH_FUNCS = {
    r'\sin', r'\cos', r'\tan', r'\cot', r'\sec', r'\csc',
    r'\log', r'\ln', r'\lim', r'\max', r'\min', r'\exp',
    r'\sinh', r'\cosh', r'\tanh',
}
SINGLE_GLYPH_COMMANDS = {
    r'\alpha', r'\beta', r'\gamma', r'\delta', r'\epsilon', r'\varepsilon',
    r'\zeta', r'\eta', r'\theta', r'\vartheta', r'\iota', r'\kappa',
    r'\lambda', r'\mu', r'\nu', r'\xi', r'\pi', r'\varpi', r'\rho',
    r'\sigma', r'\tau', r'\upsilon', r'\phi', r'\varphi', r'\chi', r'\psi',
    r'\omega', r'\Gamma', r'\Delta', r'\Theta', r'\Lambda', r'\Xi', r'\Pi',
    r'\Sigma', r'\Phi', r'\Psi', r'\Omega', r'\pm', r'\mp', r'\times', r'\div',
    r'\cdot', r'\leq', r'\geq', r'\le', r'\ge', r'\neq', r'\ne', r'\approx',
    r'\equiv', r'\sim', r'\simeq', r'\cong', r'\propto', r'\in', r'\notin',
    r'\subset', r'\subseteq', r'\supset', r'\supseteq', r'\infty', r'\partial',
    r'\nabla', r'\to', r'\rightarrow', r'\leftarrow', r'\Rightarrow',
    r'\Leftrightarrow', r'\forall', r'\exists', r'\emptyset', r'\varnothing',
    r'\ell',
}
UPPER_CONTEXT_BEFORE = {
    r'\in', r'\notin', r'\subset', r'\subseteq', r'\supset', r'\supseteq',
    r'\setminus', r'\cup', r'\cap', r'\mathbb', r'\mathbf', r'\mathcal',
    r'\mathrm', r'\text', r'\det',
}
UPPER_CONTEXT_AFTER = {
    r'\sim', r'\perp', r'\subset', r'\subseteq', r'\supset', r'\supseteq',
}
INTEGRALS = {r'\int', r'\iint', r'\iiint', r'\oint'}
DIFFERENTIAL_ENDS = {
    ',', ')', ']', '}', '=', '+', '-', ';', ':', r'\\', '&', r'\,', r'\;', r'\quad', r'\end',
}
TEXT_COMMANDS = {
    r'\text', r'\textrm', r'\textbf', r'\textit', r'\texttt', r'\textsf',
    r'\mathrm', r'\operatorname', r'\label', r'\ref', r'\eqref',
    r'\begin', r'\end',
}
# (pattern, replacement, requires_non_digit_before, requires_arg_after)
FUNC_FIXES = (
    (('c', '0', 's'), r'\cos', False, False),
    (('c', '0', 't'), r'\cot', False, False),
    (('l', '0', 'g'), r'\log', False, False),
    (('1', 'o', 'g'), r'\log', True, True),
    (('1', '0', 'g'), r'\log', True, True),
    (('1', 'i', 'm'), r'\lim', True, True),
    (('1', 'n'), r'\ln', True, True),
)

# Relative height thresholds
X_OVER_LOWER = 1.35
X_OVER_FULL = 1.30
O_UNDER_CAP = 0.62
L_OVER_DIGIT = 1.35


def join(tokens):
    """Join LaTeX tokens, adding a space where a command meets a letter."""
    out, before = '', ''
    for token in tokens:
        if re.fullmatch(r'\\[A-Za-z]+', before) and token[:1].isalpha():
            out += ' '
        out += token
        before = token
    return out


def _starts_arg(token):
    return (
        token in ('(', '{', '[')
        or (len(token) == 1 and (token in LOWER_ALPHA or token in UPPER_ALPHA or token in DIGITS))
        or token.startswith('\\')
    )


def _text_mask(tokens):
    """True for indices inside text, label, operatorname, or begin/end brace args."""
    mask = [False] * len(tokens)
    stack = []
    pending_text = False
    for i, (tok, _) in enumerate(tokens):
        if pending_text:
            pending_text = False
            if tok == '{':
                stack.append(True)
                mask[i] = True
                continue
        if tok in TEXT_COMMANDS:
            pending_text = True
            mask[i] = bool(stack and any(stack))
            continue
        if tok == '{':
            stack.append(False)
            mask[i] = any(stack)
            continue
        if tok == '}':
            mask[i] = any(stack)
            if stack:
                stack.pop()
            continue
        mask[i] = any(stack)
    return mask


def _fix_functions(tokens):
    text_mask = _text_mask(tokens)
    out = []
    n = len(tokens)
    i = 0
    while i < n:
        matched = False
        if not text_mask[i]:
            for pattern, cmd, no_digit_before, need_arg in FUNC_FIXES:
                size = len(pattern)
                if i + size > n or any(text_mask[i:i + size]):
                    continue
                if tuple(t for t, _ in tokens[i:i + size]) != pattern:
                    continue
                prev_tok = out[-1][0] if out else None
                next_tok = tokens[i + size][0] if i + size < n else None
                if cmd in (r'\lim', r'\log') and next_tok == '_':
                    pass
                else:
                    if no_digit_before and prev_tok in (DIGITS | {'.'}):
                        continue
                    if need_arg and (next_tok is None or not _starts_arg(next_tok)):
                        continue
                sure = min(p for _, p in tokens[i:i + size])
                out.append((cmd, sure))
                i += size
                matched = True
                break
        if not matched:
            out.append(tokens[i])
            i += 1
    return out


def _script_info(tokens):
    """Return (depths, in_sub) for each token index, tracking ^ and _ groups."""
    n = len(tokens)
    depths = [0] * n
    in_sub = [False] * n
    stack = []  # 'sup', 'sub', or 'plain'
    pending = None
    for i, (tok, _) in enumerate(tokens):
        if pending is not None:
            if tok == '{':
                stack.append(pending)
                pending = None
                depths[i] = sum(1 for k in stack if k != 'plain')
                in_sub[i] = 'sub' in stack
                continue
            depths[i] = sum(1 for k in stack if k != 'plain') + 1
            in_sub[i] = pending == 'sub' or 'sub' in stack
            pending = None
            continue
        if tok == '{':
            stack.append('plain')
            depths[i] = sum(1 for k in stack if k != 'plain')
            in_sub[i] = 'sub' in stack
            continue
        if tok == '}':
            if stack:
                stack.pop()
            depths[i] = sum(1 for k in stack if k != 'plain')
            in_sub[i] = 'sub' in stack
            continue
        if tok in ('^', '_'):
            depths[i] = sum(1 for k in stack if k != 'plain')
            in_sub[i] = 'sub' in stack
            pending = 'sup' if tok == '^' else 'sub'
            continue
        depths[i] = sum(1 for k in stack if k != 'plain')
        in_sub[i] = 'sub' in stack
    return depths, in_sub


def _cluster_heights(strokes):
    """Group strokes left to right by horizontal overlap and return each height."""
    boxes = []
    for stroke in strokes:
        xs, ys = [], []
        for point in stroke:
            try:
                x, y = float(point[0]), float(point[1])
            except (TypeError, ValueError, IndexError):
                continue
            if math.isfinite(x) and math.isfinite(y):
                xs.append(x)
                ys.append(y)
        if xs:
            boxes.append((min(xs), min(ys), max(xs), max(ys)))
    if not boxes:
        return []
    spans = [max(y1 - y0, x1 - x0) for x0, y0, x1, y1 in boxes if max(y1 - y0, x1 - x0) > 0]
    tol = 0.02 * median(spans) if spans else 0.0
    boxes.sort(key=lambda b: b[0])
    clusters = [list(boxes[0])]
    for x0, y0, x1, y1 in boxes[1:]:
        last = clusters[-1]
        aw = last[2] - last[0]
        bw = x1 - x0
        overlap = min(last[2], x1) - max(last[0], x0)
        narrow = min(aw, bw)
        same = (
            (narrow <= tol and x0 <= last[2] + tol)
            or (narrow > tol and overlap > 0.2 * narrow)
        )
        if same:
            last[2] = max(last[2], x1)
            last[1] = min(last[1], y0)
            last[3] = max(last[3], y1)
        else:
            clusters.append([x0, y0, x1, y1])
    return [c[3] - c[1] for c in clusters]


def _align_heights(tokens, strokes):
    """Map visible token indices to stroke cluster heights when unambiguous."""
    if not strokes:
        return None
    visible = []
    for i, (tok, _) in enumerate(tokens):
        if tok in LAYOUT:
            continue
        if len(tok) == 1 or tok in SINGLE_GLYPH_COMMANDS:
            visible.append(i)
        else:
            return None
    heights = _cluster_heights(strokes)
    if len(heights) != len(visible):
        return None
    return dict(zip(visible, heights))


def _prev_non_brace(tokens, i):
    j = i - 1
    while j >= 0 and tokens[j][0] in ('{', '}'):
        j -= 1
    return tokens[j][0] if j >= 0 else None


def _next_non_brace(tokens, i):
    j = i + 1
    while j < len(tokens) and tokens[j][0] in ('{', '}'):
        j += 1
    return tokens[j][0] if j < len(tokens) else None


def _sup_tokens(tokens, i):
    """Tokens in the superscript directly following index i, or None."""
    if i + 1 >= len(tokens) or tokens[i + 1][0] != '^':
        return None
    if i + 2 >= len(tokens):
        return None
    if tokens[i + 2][0] != '{':
        return [tokens[i + 2][0]]
    out, depth = [], 0
    for j in range(i + 2, len(tokens)):
        tok = tokens[j][0]
        if tok == '{':
            depth += 1
            continue
        if tok == '}':
            depth -= 1
            if depth == 0:
                return out
            continue
        out.append(tok)
    return out


def _is_upper_x_context(tokens, i):
    prev_tok = _prev_non_brace(tokens, i)
    next_tok = _next_non_brace(tokens, i)
    if prev_tok in UPPER_CONTEXT_BEFORE or next_tok in UPPER_CONTEXT_AFTER:
        return True
    sup = _sup_tokens(tokens, i)
    if sup in (['T'], [r'\top'], [r'\mathsf', 'T'], ['-', '1']):
        return True
    return False


def _is_func_arg(tokens, i):
    prev_tok = _prev_non_brace(tokens, i)
    if prev_tok in MATH_FUNCS:
        return True
    if prev_tok == '(' and i >= 2:
        j = i - 2
        while j >= 0 and tokens[j][0] in ('{', '}'):
            j -= 1
        if j >= 0 and tokens[j][0] in MATH_FUNCS:
            return True
    return False


def _is_frac_diff_one(tokens, i):
    return (
        i >= 6
        and tokens[i - 1][0] == 'd'
        and tokens[i - 2][0] == '{'
        and tokens[i - 3][0] == '}'
        and tokens[i - 4][0] == 'd'
        and tokens[i - 5][0] == '{'
        and tokens[i - 6][0] in (r'\frac', r'\dfrac', r'\tfrac')
    )


def refine(tokens, strokes=None):
    """Return tokens with likely X/x, 0/o and 1/l confusions corrected."""
    tokens = list(tokens or ())
    if not tokens:
        return []
    tokens = _fix_functions(tokens)
    text_mask = _text_mask(tokens)
    depths, in_sub = _script_info(tokens)
    heights = _align_heights(tokens, strokes)

    has_other_upper = any(
        not text_mask[j] and len(t) == 1 and t in UPPER_ALPHA and t != 'X'
        for j, (t, _) in enumerate(tokens)
    )
    has_lower_x = any(not text_mask[j] and t == 'x' for j, (t, _) in enumerate(tokens))
    has_base_lower = any(
        not text_mask[j] and depths[j] == 0 and len(t) == 1 and t in LOWER_ALPHA and t != 'x'
        for j, (t, _) in enumerate(tokens)
    )
    any_upper_x_context = any(
        not text_mask[j] and t == 'X' and _is_upper_x_context(tokens, j)
        for j, (t, _) in enumerate(tokens)
    )

    out = list(tokens)
    seen_integral = False
    for i, (tok, sure) in enumerate(tokens):
        if text_mask[i]:
            continue
        if tok in INTEGRALS:
            seen_integral = True
            continue
        if tok in (r'\\', r'\end') or (tok == '=' and depths[i] == 0):
            seen_integral = False
            continue
        if tok == 'X':
            if has_other_upper or has_lower_x or any_upper_x_context or in_sub[i]:
                continue
            if heights is not None:
                h = heights[i]
                if h <= 0:
                    continue
                lower_h = [
                    heights[j] for j in heights
                    if j != i and depths[j] == depths[i] and tokens[j][0] in LOWER_XHEIGHT
                ]
                full_h = [
                    heights[j] for j in heights
                    if j != i and depths[j] == depths[i] and tokens[j][0] in FULL_HEIGHT
                ]
                if lower_h and h >= X_OVER_LOWER * median(lower_h):
                    continue
                if full_h and h >= X_OVER_FULL * median(full_h):
                    continue
                if lower_h or full_h:
                    out[i] = ('x', sure)
            elif has_base_lower or _is_func_arg(tokens, i):
                out[i] = ('x', sure)
        elif tok == '0':
            if heights is None or depths[i] > 0:
                continue
            prev_raw = tokens[i - 1][0] if i > 0 else None
            next_raw = tokens[i + 1][0] if i + 1 < len(tokens) else None
            if prev_raw in (DIGITS | {'.'}) or next_raw in (DIGITS | {'.'}):
                continue
            cap_h = [
                heights[j] for j in heights
                if j != i and depths[j] == 0 and tokens[j][0] in CAP_AND_DIGIT
            ]
            if cap_h and 0 < heights[i] <= O_UNDER_CAP * median(cap_h):
                out[i] = ('o', sure)
        elif tok == '1':
            if depths[i] > 0:
                continue
            prev_raw = tokens[i - 1][0] if i > 0 else None
            next_raw = tokens[i + 1][0] if i + 1 < len(tokens) else None
            if prev_raw in (DIGITS | {'.'}) or next_raw in (DIGITS | {'.'}):
                continue
            is_diff = _is_frac_diff_one(tokens, i) or (
                seen_integral
                and prev_raw == 'd'
                and (next_raw is None or next_raw in DIFFERENTIAL_ENDS)
            )
            if is_diff:
                out[i] = ('l', sure)
            elif heights is not None:
                digit_h = [
                    heights[j] for j in heights
                    if j != i and depths[j] == 0 and tokens[j][0] in DIGITS
                ]
                if digit_h and heights[i] >= L_OVER_DIGIT * median(digit_h):
                    out[i] = ('l', sure)
    return out


def apply(found, strokes=None):
    """Apply refine() to a Reader result dict, preserving the old reading in others."""
    tokens = found.get('tokens') or []
    refined = refine(tokens, strokes)
    if refined == tokens:
        return found
    old = found.get('latex', '')
    new = join(t for t, _ in refined)
    others = [o for o in found.get('others', []) if o != new]
    if old and old != new and old not in others:
        others.insert(0, old)
    return {**found, 'tokens': refined, 'latex': new, 'others': others}
