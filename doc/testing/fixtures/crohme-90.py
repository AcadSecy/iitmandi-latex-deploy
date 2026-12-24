#!/usr/bin/env python3
"""Reads the CROHME 2019 test formulas (real handwriting, as pictures) with the panel's own reader.

    python3 crohme-90.py DATA MODEL [--count 400] [--out report.json]

DATA is a folder with caption.txt (name, tab, LaTeX) and img/NAME.bmp: data/2019 in the data.zip of
https://github.com/Green-Wood/CoMER. The set is CC BY-NC-SA: do not commit it. MODEL is
/opt/handwriting/model of the server image; set PYTHONPATH to /opt/handwriting/lib, or install
onnxruntime, numpy and Pillow. A reading counts only when every symbol is right, after the
normalising of math-benchmark-131.py.
"""
import argparse
import importlib.util
import json
import random
import re
import sys
import time
from multiprocessing import Pool
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[2] / 'services/web/modules/handwriting-input/recognizer'))
# Other spellings of the same symbols
SAME = [(r'\\(ldots|cdots|dots)\b', r'\\ldots'), (r'\\lt\b', '<'), (r'\\gt\b', '>'), (r'\\to\b', r'\\rightarrow'),
        (r'\\varphi\b', r'\\phi'), (r'\\limits\b|\\mbox\b|\\mathrm\b|\\text\b', ''),
        (r'\^\s*\{\s*((?:\\prime\s*)+)\}', lambda m: "'" * m[1].count('prime')),
        (r'\\(left|right|big|Big|bigg|Bigg)\b\s*\.?', '')]
reader = benchmark = None


def same(latex):
    for old, new in SAME:
        latex = re.sub(old, new, latex)
    return benchmark.normalise(latex)


def start(model):
    global reader, benchmark
    import picture_reader
    spec = importlib.util.spec_from_file_location('benchmark', HERE / 'math-benchmark-131.py')
    benchmark = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(benchmark)
    reader = picture_reader.PictureReader(model, 1)


def read(case):
    import numpy as np
    from PIL import Image
    name, want, path = case
    begun = time.monotonic()
    found = reader.picture(np.asarray(Image.open(path).convert('L')))
    took = time.monotonic() - begun
    wrong = benchmark.levenshtein(same(want), same(found['latex']))
    return {'name': name, 'want': want, 'got': found['latex'], 'confidence': found['confidence'], 'wrong': wrong,
            'offered': any(same(o) == same(want) for o in found['others']), 'seconds': took}


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('data', type=Path)
    parser.add_argument('model')
    parser.add_argument('--count', type=int, default=400)
    parser.add_argument('--out', type=Path)
    args = parser.parse_args()
    cases = []
    for line in (args.data / 'caption.txt').read_text().splitlines():
        name, want = line.split('\t')
        cases.append((name, want, args.data / 'img' / f'{name}.bmp'))
    random.Random(7).shuffle(cases)
    with Pool(4, start, (args.model,)) as pool:
        found = pool.map(read, cases[:args.count], chunksize=4)
    share = lambda some: f'{100 * sum(some) / len(found):.1f}%'
    times = sorted(f['seconds'] for f in found)
    print(f"{len(found)} formulas: exact {share(f['wrong'] == 0 for f in found)}, "
          f"at most one symbol wrong {share(f['wrong'] <= 1 for f in found)}, "
          f"exact or offered below {share(f['wrong'] == 0 or f['offered'] for f in found)}, "
          f"median {times[len(times) // 2]:.2f} s, p90 {times[int(0.9 * len(times))]:.2f} s")
    if args.out:
        args.out.write_text(json.dumps(found, indent=1))


if __name__ == '__main__':
    main()
