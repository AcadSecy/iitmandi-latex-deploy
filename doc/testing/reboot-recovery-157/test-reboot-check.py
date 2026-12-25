import argparse
import hashlib
import importlib.util
import json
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


class ProjectHashes(unittest.TestCase):
    PROJECT = '0123456789abcdef01234567'
    DOC_REDIS = 'aaaaaaaaaaaaaaaaaaaaaaaa'
    DOC_MONGO = 'bbbbbbbbbbbbbbbbbbbbbbbb'

    @staticmethod
    def digest(lines):
        return hashlib.sha256('\n'.join(lines).encode()).hexdigest()[:12]

    def test_reads_redis_then_mongo_without_calling_document_updater(self):
        calls = []

        def fake_run(cmd, timeout=60, stdin=None):
            calls.append(cmd)
            if cmd[:3] == ['docker', 'exec', 'mongo']:
                eval_script = cmd[-1]
                if 'findOne' not in eval_script:
                    return 0, json.dumps([self.DOC_REDIS, self.DOC_MONGO]) + '\n', ''
                if self.DOC_MONGO in eval_script:
                    return 0, json.dumps({'lines': ['from mongo', 'line 2']}) + '\n', ''
                raise AssertionError('unexpected MongoDB body read: ' + eval_script)
            if cmd[:3] == ['docker', 'exec', 'redis']:
                op, key = cmd[-2], cmd[-1]
                if op == 'GET' and key == 'doclines:' + self.DOC_REDIS:
                    return 0, json.dumps(['from redis', 'unsaved']) + '\n', ''
                if op == 'GET' and key == 'doclines:' + self.DOC_MONGO:
                    return 0, '\n', ''
                if op == 'EXISTS' and key == 'doclines:' + self.DOC_MONGO:
                    return 0, '0\n', ''
            raise AssertionError(f'unexpected command: {cmd!r}')

        with patch.object(rc, 'run', side_effect=fake_run):
            hashes = rc.project_hashes('mongo', 'redis', self.PROJECT)

        self.assertEqual(hashes, {
            self.DOC_REDIS: self.digest(['from redis', 'unsaved']),
            self.DOC_MONGO: self.digest(['from mongo', 'line 2']),
        })
        self.assertFalse(any('3003' in ' '.join(c) or 'curl' in c for c in calls))
        # Only read commands ran against Redis.
        redis_ops = [c[-2] for c in calls if c[:3] == ['docker', 'exec', 'redis']]
        self.assertEqual(redis_ops, ['GET', 'GET', 'EXISTS'])

    def test_redis_error_and_empty_existing_key_do_not_fall_back_to_mongo(self):
        doc_err = 'cccccccccccccccccccccccc'
        doc_empty = 'dddddddddddddddddddddddd'
        calls = []

        def fake_run(cmd, timeout=60, stdin=None):
            calls.append(cmd)
            if cmd[:3] == ['docker', 'exec', 'mongo'] and 'findOne' not in cmd[-1]:
                return 0, json.dumps([doc_err, doc_empty]) + '\n', ''
            if cmd[:3] == ['docker', 'exec', 'redis']:
                op, key = cmd[-2], cmd[-1]
                if op == 'GET' and key == 'doclines:' + doc_err:
                    return 1, '', 'redis down'
                if op == 'GET' and key == 'doclines:' + doc_empty:
                    return 0, '\n', ''
                if op == 'EXISTS' and key == 'doclines:' + doc_empty:
                    return 0, '1\n', ''
            raise AssertionError(f'unexpected command: {cmd!r}')

        with patch.object(rc, 'run', side_effect=fake_run):
            hashes = rc.project_hashes('mongo', 'redis', self.PROJECT)

        self.assertEqual(hashes, {doc_err: 'unreadable', doc_empty: 'unreadable'})
        self.assertFalse(any('findOne' in c[-1] for c in calls if c[:3] == ['docker', 'exec', 'mongo']))

    def test_missing_mongo_doc_and_invalid_project_and_malformed_lines(self):
        def fake_run(cmd, timeout=60, stdin=None):
            if cmd[:3] == ['docker', 'exec', 'mongo']:
                if 'findOne' not in cmd[-1]:
                    return 0, json.dumps([self.DOC_REDIS, self.DOC_MONGO]) + '\n', ''
                return 0, 'null\n', ''
            if cmd[:3] == ['docker', 'exec', 'redis']:
                op, key = cmd[-2], cmd[-1]
                if op == 'GET' and key == 'doclines:' + self.DOC_REDIS:
                    return 0, json.dumps([123]) + '\n', ''
                if op == 'GET' and key == 'doclines:' + self.DOC_MONGO:
                    return 0, '\n', ''
                if op == 'EXISTS' and key == 'doclines:' + self.DOC_MONGO:
                    return 0, '0\n', ''
            raise AssertionError(f'unexpected command: {cmd!r}')

        with patch.object(rc, 'run', side_effect=fake_run):
            self.assertIsNone(rc.project_hashes('mongo', 'redis', 'not-an-id'))
            self.assertEqual(rc.project_hashes('mongo', 'redis', self.PROJECT), {
                self.DOC_REDIS: 'unreadable',
                self.DOC_MONGO: 'unreadable',
            })

    def test_readings_passes_redis_container_to_project_hashes(self):
        args = argparse.Namespace(
            compose_project='iitmandi-latex',
            app='app-c',
            mongo='mongo-c',
            redis='redis-c',
            project=self.PROJECT,
        )
        with patch.object(rc, 'containers', return_value={}), \
             patch.object(rc, 'mongo_counts', return_value={}), \
             patch.object(rc, 'redis_counts', return_value={'keys': 5, 'sessions': 1}), \
             patch.object(rc, 'project_hashes', return_value={self.DOC_REDIS: '0123456789ab'}) as mock_hashes:
            data = rc.readings(args)

        mock_hashes.assert_called_once_with('mongo-c', 'redis-c', self.PROJECT)
        self.assertEqual(data['project'], {self.DOC_REDIS: '0123456789ab'})


if __name__ == '__main__':
    unittest.main()
