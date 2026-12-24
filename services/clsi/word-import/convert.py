#!/usr/bin/env python3
"""Turns a Word document into a LaTeX project, inside the compile sandbox.

    python3 -I convert.py INPUT.docx OUTPUT.zip REPORT.json [NAME]

REPORT.json always gets written. It says either
{"ok": true, "engine": ..., "counts": ..., "items": [...]} or
{"ok": false, "code": ..., "message": ...}. See README.md.
"""

import json
import os
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from wordimport.convert import convert  # noqa: E402
from wordimport.errors import ImportRefused  # noqa: E402

MAX_OUTPUT = 49 * 1024 * 1024


def main():
    source, target, report, *rest = sys.argv[1:]
    name = rest[0] if rest else os.path.basename(source)
    try:
        project = convert(source, name)
        size = sum(len(data) for data in project.files.values())
        if size > MAX_OUTPUT:
            raise ImportRefused('too-large', 'project')
        with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as archive:
            for file, data in sorted(project.files.items()):
                info = zipfile.ZipInfo(file, (2000, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                archive.writestr(info, data)
        found = {'ok': True, 'engine': project.engine, 'files': sorted(project.files),
                 **project.report.summary()}
    except ImportRefused as refused:
        found = {'ok': False, 'code': refused.code, 'message': refused.message}
        print(refused, file=sys.stderr)
    with open(report, 'w', encoding='utf-8') as file:
        json.dump(found, file, ensure_ascii=False)


if __name__ == '__main__':
    main()
