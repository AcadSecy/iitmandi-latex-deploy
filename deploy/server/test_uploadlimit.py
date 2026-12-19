"""Chunked upload sizing must fit through the Institute proxy.

The proxy in front of latex.iitmandi.ac.in refuses request bodies over
13107200 bytes (README, "Upload limits"; #164). Uploads larger than
UPLOAD_CHUNK_RAW_BYTES are split into chunks, base64-encoded, and posted to
/upload-chunk before finalizing up to MAX_UPLOAD_SIZE MiB. Each encoded chunk
request, with its multipart form fields, must fit under both the proxy's limit
and the app nginx limit, and MAX_UPLOAD_SIZE must remain >= 50 MiB to advertise
the chunked upload limit."""
import importlib.util
import math
from pathlib import Path
import re
import unittest

SCRIPT = Path(__file__).with_name('deploy.py')
spec = importlib.util.spec_from_file_location('latex_deploy', SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

SHARED_CONSTANTS = (
    Path(__file__).resolve().parents[2]
    / 'services'
    / 'web'
    / 'shared'
    / 'upload-bypass.mjs'
)

# Raise only after DCS confirms a larger SecRequestBodyLimit on the proxy.
PROXY_REQUEST_LIMIT = 13107200
# Room for the form fields and part headers sent with the chunk (under 1 KiB).
FORM_ALLOWANCE = 64 * 1024
MIN_CHUNKED_MAX_UPLOAD_MIB = 50


def read_chunk_raw_bytes() -> int:
    source = SHARED_CONSTANTS.read_text(encoding='utf-8')
    match = re.search(
        r'export\s+const\s+UPLOAD_CHUNK_RAW_BYTES\s*=\s*([0-9_*\s]+)',
        source,
    )
    if not match:
        raise AssertionError(
            f'UPLOAD_CHUNK_RAW_BYTES constant not found in {SHARED_CONSTANTS}'
        )
    value = 1
    for part in match.group(1).split('*'):
        value *= int(part.strip().replace('_', ''))
    return value


class UploadLimit(unittest.TestCase):
    def test_encoded_chunk_fits_through_proxy_and_app_nginx(self):
        mib = int(m.env(Path(__file__).with_name('server.env'))['MAX_UPLOAD_SIZE'])
        raw_chunk_bytes = read_chunk_raw_bytes()
        encoded_chunk_bytes = math.ceil(raw_chunk_bytes / 3) * 4
        request_bytes = encoded_chunk_bytes + FORM_ALLOWANCE

        self.assertLessEqual(
            request_bytes,
            PROXY_REQUEST_LIMIT,
            f'encoded chunk ({request_bytes} B) exceeds proxy limit ({PROXY_REQUEST_LIMIT} B)',
        )
        self.assertLessEqual(
            request_bytes,
            mib * 1024 * 1024,
            f'encoded chunk ({request_bytes} B) exceeds app nginx limit ({mib} MiB)',
        )

    def test_max_upload_size_supports_chunked_uploads(self):
        mib = int(m.env(Path(__file__).with_name('server.env'))['MAX_UPLOAD_SIZE'])
        raw_chunk_bytes = read_chunk_raw_bytes()

        self.assertGreaterEqual(
            mib,
            MIN_CHUNKED_MAX_UPLOAD_MIB,
            f'MAX_UPLOAD_SIZE={mib} is below advertised {MIN_CHUNKED_MAX_UPLOAD_MIB} MiB limit',
        )
        self.assertLess(
            raw_chunk_bytes,
            mib * 1024 * 1024,
            f'chunk size ({raw_chunk_bytes} B) must be smaller than MAX_UPLOAD_SIZE ({mib} MiB)',
        )


if __name__ == '__main__':
    unittest.main()
