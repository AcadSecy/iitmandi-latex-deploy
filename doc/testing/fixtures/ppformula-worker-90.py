#!/usr/bin/env python3
"""PP-FormulaNet plus S as a worker for math-benchmark-131.py (#90), run in its own environment.

    python3 doc/testing/fixtures/math-benchmark-131.py run MANIFEST --recogniser worker \
        --option argv='VENV/bin/python doc/testing/fixtures/ppformula-worker-90.py WEIGHTS_DIR [THREADS]'
    VENV/bin/python doc/testing/fixtures/ppformula-worker-90.py WEIGHTS_DIR [THREADS] --serve PORT

Loads PaddleOCR's FormulaRecognition from WEIGHTS_DIR (PaddlePaddle/PP-FormulaNet_plus-S), prints
{"ready": true, ...}, then answers each {"image": path} line with {"tex": ...} or {"error": ...}.
--serve PORT instead answers POST {"strokes"} like pix2text-strokes-90.py, rendering the ink first.
"""
import json
import os
import sys
import threading

weights = sys.argv[1]
threads = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2].isdigit() else '6'
os.environ.setdefault('OMP_NUM_THREADS', threads)
import paddle  # noqa: E402
import paddleocr  # noqa: E402
from paddleocr import FormulaRecognition  # noqa: E402

model = FormulaRecognition(model_name='PP-FormulaNet_plus-S', model_dir=weights, device='cpu',
                           cpu_threads=int(threads), enable_mkldnn=True)


predict_lock = threading.Lock()  # the Paddle predictor is not safe to call from two threads


def recognise(image):
    with predict_lock:
        result = list(model.predict(input=image, batch_size=1))[0]
    return result['rec_formula']


def describe():
    return {'name': 'pp-formulanet-plus-s', 'weights': weights, 'paddle': paddle.__version__,
            'paddleocr': paddleocr.__version__, 'threads': threads}


if '--serve' in sys.argv:
    import importlib.util
    import pathlib
    import tempfile
    from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
    port = int(sys.argv[sys.argv.index('--serve') + 1])
    spec = importlib.util.spec_from_file_location('render', pathlib.Path(__file__).with_name('stroke-render-90.py'))
    render = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(render)

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            try:
                strokes = render.read_strokes(self)
            except ValueError as error:
                return render.reply(self, 400, {'error': str(error)})
            with tempfile.NamedTemporaryFile(suffix='.png') as f:
                render.render(strokes).save(f.name)
                render.reply(self, 200, {'latex': recognise(f.name), 'confidence': None})

        def log_message(self, *_):
            pass

    print(json.dumps({'ready': True, **describe()}), flush=True)
    ThreadingHTTPServer(('127.0.0.1', port), Handler).serve_forever()

print(json.dumps({'ready': True, **describe()}), flush=True)
for line in sys.stdin:
    try:
        print(json.dumps({'tex': recognise(json.loads(line)['image'])}), flush=True)
    except Exception as error:  # report to the harness, keep serving
        print(json.dumps({'error': f'{type(error).__name__}: {error}'}), flush=True)
