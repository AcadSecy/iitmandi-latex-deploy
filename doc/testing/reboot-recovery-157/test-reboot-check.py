import argparse
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    'reboot_check', Path(__file__).with_name('reboot-check.py')
)
rc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rc)


class TimelineTimestamps(unittest.TestCase):
    def test_docker_log_timestamps_parse_with_any_fraction_length(self):
        lines = [
            '2026-12-12T07:54:59Z Ready to accept connections',
            '2026-12-12T07:55:00.5Z DB loaded from append only file',
            '2026-12-12T07:55:01.123456789Z Ready to accept connections',
        ]
        found = {
            'iitmandi-latex-redis': {
                'service': 'redis',
                'image_id': 'sha256:abc',
                'status': 'running',
                'started_at': None,
                'restart_count': 0,
                'health': None,
                'restart_policy': 'unless-stopped',
            }
        }
        args = argparse.Namespace(compose_project='iitmandi-latex', app='iitmandi-latex')

        def fake_run(cmd, timeout=60, stdin=None):
            if cmd[:2] == ['docker', 'logs']:
                return 0, '\n'.join(lines) + '\n', ''
            return 0, '', ''

        with patch.object(rc, 'unit_times', return_value={}), \
             patch.object(rc, 'containers', return_value=found), \
             patch.object(rc, 'run', side_effect=fake_run):
            rows = rc.timeline(args, rc.parse_time('2026-12-12T07:54:00Z'), rc.parse_time('2026-12-12T07:56:00Z'))

        self.assertEqual(len(rows), 3)
        self.assertAlmostEqual(rows[0][0], rc.parse_time('2026-12-12T07:54:59Z'), places=6)
        self.assertAlmostEqual(rows[1][0], rc.parse_time('2026-12-12T07:55:00.5Z'), places=6)
        self.assertAlmostEqual(rows[2][0], rc.parse_time('2026-12-12T07:55:01.123456789Z'), places=6)


if __name__ == '__main__':
    unittest.main()
