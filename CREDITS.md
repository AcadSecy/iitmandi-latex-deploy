# CREDITS

This project includes ideas and adapted code from several open-source projects.\
In most cases the original code has been modified, optimized, or extended.

## Symbol palette

The Symbol palette feature is based on the
[original Overleaf implementation](https://github.com/overleaf/web/tree/master/frontend/js/features/symbol-palette)

The original code was slightly improved, particularly in the parts related to keyboard input.

## LDAP authentication

LDAP authentication was inspired by [this project](https://github.com/smhaller/ldap-overleaf-sl).

The project provided the idea and part of the implementation for adding LDAP users to the user's contacts.

## Real-time track changes and comments

The Track Changes and Comments feature exists largely in the original Overleaf codebase.\
The missing parts were implemented based on [this code](https://github.com/ertuil/overleaf).

The referenced code was fixed, optimized, and extended.

## Sandboxed compiles

The Sandboxed Compiles feature was until recently largely present in the original Overleaf codebase.\
The missing parts were implemented in this project.

## Import file from external URL

The "From External URL" feature exists in the original Overleaf code.\
The missing proxy component was implemented in this project.

## Git integration

The Git integration feature includes parts of the frontend code
from [here](https://github.com/ayaka-notes/overleaf-pro/tree/feat-git-bridge)

## GitHub synchronization

The GitHub synchronization feature includes parts of the frontend code and the OAuth2 backend implementation
from [here](https://github.com/ayaka-notes/overleaf-pro/commit/06a30fe9a0ed75e5ab40b50a8a4e94f43161cf71).

## Sign Up page

The Sign Up page is based on [this code](https://github.com/ayaka-notes/overleaf-pro/tree/feat-public-registeration).

## Python script runner

The Python script runner feature is the original Overleaf implementation, which
[was hidden behind a paywall](https://github.com/overleaf/overleaf/commit/b90a8500d5df763d1a9b00352928a79c7e247de7) in later releases.

## Handwriting recognition models and data

The server image includes optional models, data and Python packages under
`/opt/handwriting` (with `/opt/handwriting/NOTICE` and `/opt/handwriting/licenses/`).
Both features that use them are switched off by default:

- **InkTeX v4-Mini** by Oscar Laredo
  ([github.com/Wosca/inktex](https://github.com/Wosca/inktex)), unchanged,
  licensed under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/)
  (non-commercial use only, with credit; changed versions must keep the same
  licence). The stroke preprocessing and drawing steps in
  `services/web/modules/handwriting-input/recognizer/ink_reader.py` are ported
  from InkTeX under the MIT licence.
- **PP-OCRv6 small** (detection and recognition) from
  [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) by Baidu, shipped
  unchanged in [RapidOCR 3.10.1](https://github.com/RapidAI/RapidOCR),
  licensed under [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
  (see also `MODEL_LICENSES.md` in `/opt/handwriting/text/`).
- **wordfreq 3.1.1** English word list by Robyn Speer
  ([github.com/rspeer/wordfreq](https://github.com/rspeer/wordfreq)),
  unchanged, licensed under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)
  (attribution required; changed versions must keep the same licence).
- Runtime packages: **onnxruntime** (MIT), **numpy** (BSD-3-Clause) and
  **Pillow** (MIT-CMU).

# Acknowledgments

Thanks to the users of the project for valuable feedback, suggestions,
and help in identifying and fixing bugs.
