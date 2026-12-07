"""The upload limit the app advertises must fit through the Institute proxy.

The proxy in front of latex.iitmandi.ac.in refuses request bodies over
13107200 bytes (README, "Upload limits"; #164). The upload dialogs check a
file against MAX_UPLOAD_SIZE before sending it, so the largest file they
accept, with its form fields, has to stay under the proxy's limit. Otherwise
files in between fail with "Upload failed" and no reason."""
import importlib.util
from pathlib import Path
import unittest

SCRIPT = Path(__file__).with_name('deploy.py')
spec = importlib.util.spec_from_file_location('latex_deploy', SCRIPT)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

# Raise only after DCS confirms a larger SecRequestBodyLimit on the proxy.
PROXY_REQUEST_LIMIT = 13107200
# Room for the form fields and part headers sent with the file (under 1 KiB).
FORM_ALLOWANCE = 64 * 1024


class UploadLimit(unittest.TestCase):
    def test_largest_accepted_file_fits_through_the_proxy(self):
        mib = int(m.env(Path(__file__).with_name('server.env'))['MAX_UPLOAD_SIZE'])
        self.assertLessEqual(mib * 1024 * 1024 + FORM_ALLOWANCE, PROXY_REQUEST_LIMIT,
                             f'MAX_UPLOAD_SIZE={mib} lets the dialogs send files the proxy refuses')


if __name__ == '__main__':
    unittest.main()
