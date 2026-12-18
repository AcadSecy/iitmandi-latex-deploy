"""Pix2Text MFR 1.5 (ONNX) as a recogniser for doc/testing/fixtures/math-benchmark-131.py (#90).

    python3 doc/testing/fixtures/math-benchmark-131.py run MANIFEST \
        --recogniser doc/testing/fixtures/pix2text-90.py:Recogniser \
        --option weights=DIR [--option threads=N]

DIR holds encoder_model.onnx, decoder_model.onnx, tokenizer.json and the JSON configs from
breezedeus/pix2text-mfr-1.5. Needs onnxruntime, tokenizers, Pillow and numpy; downloads nothing.
Preprocessing follows preprocessor_config.json (RGB, 384x384 bicubic, scale to [-1, 1]); decoding is
greedy, as generation_config.json sets no beams.
"""
import json
from pathlib import Path


class Recogniser:
    name = 'pix2text-mfr-1.5'

    def __init__(self, weights, threads='0', max_tokens='512'):
        self.dir = Path(weights)
        self.threads = int(threads)
        self.max_tokens = int(max_tokens)

    def load(self):
        import numpy as np
        import onnxruntime as ort
        from tokenizers import Tokenizer
        self.np = np
        opts = ort.SessionOptions()
        if self.threads:
            opts.intra_op_num_threads = self.threads
            opts.inter_op_num_threads = 1
        self.encoder = ort.InferenceSession(str(self.dir / 'encoder_model.onnx'), opts, providers=['CPUExecutionProvider'])
        self.decoder = ort.InferenceSession(str(self.dir / 'decoder_model.onnx'), opts, providers=['CPUExecutionProvider'])
        self.tokenizer = Tokenizer.from_file(str(self.dir / 'tokenizer.json'))
        pre = json.loads((self.dir / 'preprocessor_config.json').read_text())
        gen = json.loads((self.dir / 'generation_config.json').read_text())
        self.size = (pre['size']['width'], pre['size']['height'])
        self.mean, self.std = pre['image_mean'], pre['image_std']
        self.start, self.eos = gen['decoder_start_token_id'], gen['eos_token_id']

    def pixels(self, image):
        from PIL import Image
        np = self.np
        img = Image.open(image).convert('RGB').resize(self.size, Image.BICUBIC)
        x = np.asarray(img, dtype=np.float32) / 255.0
        x = (x - np.array(self.mean, dtype=np.float32)) / np.array(self.std, dtype=np.float32)
        return x.transpose(2, 0, 1)[None]

    def recognise(self, image):
        np = self.np
        hidden = self.encoder.run(None, {'pixel_values': self.pixels(image)})[0]
        ids = [self.start]
        for _ in range(self.max_tokens):
            logits = self.decoder.run(None, {'input_ids': np.array([ids], dtype=np.int64),
                                             'encoder_hidden_states': hidden})[0]
            token = int(logits[0, -1].argmax())
            if token == self.eos:
                break
            ids.append(token)
        return self.tokenizer.decode(ids[1:], skip_special_tokens=True).strip()

    def describe(self):
        import onnxruntime
        return {'name': self.name, 'weights': str(self.dir), 'onnxruntime': onnxruntime.__version__,
                'threads': self.threads or 'onnxruntime default', 'decoding': 'greedy'}

    def close(self):
        self.encoder = self.decoder = None
