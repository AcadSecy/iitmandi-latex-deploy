"""Puts the columns of a matrix in the order that the Word format asks for.

pandoc writes how a column is aligned before how many columns there are. Word
then shows the brackets of the matrix and nothing in them.

    python3 fix-docx-math.py FILE.docx
"""

import os
import re
import sys
import zipfile

path = sys.argv[1]
with zipfile.ZipFile(path) as old, zipfile.ZipFile(path + '.new', 'w') as new:
    for item in old.infolist():
        data = old.read(item)
        if item.filename.startswith('word/') and item.filename.endswith('.xml'):
            data = re.sub(rb'(<m:mcJc [^>]*/>)(\s*)(<m:count [^>]*/>)', rb'\3\2\1', data)
        new.writestr(item, data)
os.replace(path + '.new', path)
