"""Reasons for refusing a file, with the words the person sees."""

MESSAGES = {
    'old-doc': (
        'This is an older Word file (.doc). Open it in Word or LibreOffice, '
        'choose Save As, pick Word Document (.docx), and import that file.'
    ),
    'protected': (
        'This file is protected with a password. Open it in Word, remove the '
        'password under File, Info, Protect Document, save it, and import it '
        'again.'
    ),
    'rights-managed': (
        'This file is protected with your organisation’s rights management. '
        'Save a copy without that protection and import the copy.'
    ),
    'damaged': (
        'This file is damaged or incomplete. If Word can open it, choose '
        'Save As to make a new copy and import the copy.'
    ),
    'empty': 'This file is empty.',
    'rtf': (
        'This is a Rich Text (.rtf) file. Open it in Word, choose Save As, '
        'pick Word Document (.docx), and import that file.'
    ),
    'odt': (
        'This is an OpenDocument file. Open it in LibreOffice or Word, choose '
        'Save As, pick Word Document (.docx), and import that file.'
    ),
    'pdf': (
        'This is a PDF, not a Word file. If you have the Word file it was '
        'made from, import that one.'
    ),
    'excel': 'This is an Excel file. Only Word documents (.docx) can be imported.',
    'powerpoint': (
        'This is a PowerPoint file. Only Word documents (.docx) can be imported.'
    ),
    'not-word': 'This is not a Word document. Only .docx files can be imported.',
    'too-large': (
        'This document is too large to import. Split it into parts, or '
        'compress its pictures in Word (Picture Format, Compress Pictures), '
        'and try again.'
    ),
    'too-complex': (
        'This document is too complicated to import in one go. Split it into '
        'parts and import them one by one.'
    ),
    'no-content': 'There is nothing to import: the document has no text or pictures.',
}


class ImportRefused(Exception):
    def __init__(self, code, detail=''):
        super().__init__(f'{code}: {detail}' if detail else code)
        self.code = code
        self.message = MESSAGES[code]
