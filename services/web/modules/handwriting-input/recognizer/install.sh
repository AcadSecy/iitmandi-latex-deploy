#!/bin/bash
# Puts the handwriting readers' models and Python packages in the directory $1. The image build
# runs it once; nothing is downloaded when the server runs. Each file is checked against its hash.
# Bundled models/data: InkTeX v4-Mini (CC BY-NC-SA 4.0), PP-OCRv6 small via RapidOCR (Apache-2.0),
# and wordfreq's English word list (CC BY-SA 4.0); see $1/NOTICE and $1/licenses/.
set -euo pipefail
to=$1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

get() { # name, sha256, address
  curl -fsSL --retry 5 --retry-all-errors -o "$1" "$3"
  echo "$2  $1" | sha256sum -c -
}
wheels=https://files.pythonhosted.org/packages
get model.zip fc4b95b49ff613b8cc383b80b2db237a8e705ef53eac3c4c307fd781788718a2 \
  https://github.com/Wosca/inktex/releases/download/v0.8.0-inktex-v4-mini/inktex-v4-mini-onnx-int8.zip
# 1.28.0 on purpose: from 1.29.0 on, onnxruntime's packages send usage data to Microsoft
get onnxruntime.whl 0a83bdb70d143cede762b677789bf2a7acca54b3fb82565601d5c30695aa933c \
  $wheels/95/df/5486ab03e9be288d5268867054c8b04bebcf95bfd12e801c05cc67703dab/onnxruntime-1.28.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
get numpy.whl 704d819265e5d1064d932968e9ee85fff2103ccc78c05b878c06943ba27b8507 \
  $wheels/99/61/522b973ba38987b22a4a71beaed2ea6ac9fd4f687baaa2bc9a45100625e0/numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
get pillow.whl 42d63be3af4f9b951b199b0a9d23365d37ab14687e6d77b74940432c8515c4ca \
  $wheels/e6/99/fdf65cc539e266ab93546c261bdf98411fe165c6e4e13f9dbf597097192b/pillow-13.0.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
# For whole pages: only a few files of these two are kept
get rapidocr.zip 2ee479ab844a802aaffb22b8dd3ae05b5a5f73094578cfdd533c16bf8431a31d \
  $wheels/95/6b/9867b4316ef83931a631470c9a79145a4f1206866085363b012b7bf58c75/rapidocr-3.10.1-py3-none-any.whl
get wordfreq.zip 4b1c6ecffc6198be3396d5cf871c4423ca71c907c231348d352dd54d62b97473 \
  $wheels/24/61/62835c475d69872d30689f284497853fe33fe1d6dd18f57346d13305861d/wordfreq-3.1.1-py3-none-any.whl

mkdir -p "$to/lib" "$to/model" "$to/text" "$to/licenses"
for wheel in *.whl; do unzip -q "$wheel" -d "$to/lib"; done
unzip -q -j model.zip '*manifest.json' '*encoder_int8.onnx' '*decoder_step_int8.onnx' -d "$to/model"
unzip -q -j rapidocr.zip '*PP-OCRv6_det_small.onnx' '*PP-OCRv6_rec_small.onnx' '*MODEL_LICENSES.md' -d "$to/text"
unzip -q -j wordfreq.zip '*large_en.msgpack.gz' -d "$to/text"
# Keep any licence or notice files shipped in the archives without failing if an archive omits them
copy_licences() {
  local archive=$1 dest=$2
  local -a files=()
  mapfile -t files < <(unzip -Z1 "$archive" | grep -iE '(^|/)(licen[cs]e|notice|copying)([^/]*)$' | grep -viE '\.onnx$' || true)
  if [ "${#files[@]}" -gt 0 ]; then
    mkdir -p "$dest"
    unzip -q -o "$archive" "${files[@]}" -d "$dest"
  fi
}
copy_licences model.zip "$to/licenses/model"
copy_licences rapidocr.zip "$to/licenses/rapidocr"
copy_licences wordfreq.zip "$to/licenses/wordfreq"
cat > "$to/NOTICE" <<'NOTICE'
model/ is InkTeX v4-Mini by Oscar Laredo, https://github.com/Wosca/inktex, unchanged.
Licence: CC BY-NC-SA 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/
Non-commercial use only, with credit; changed versions must keep the same licence.
text/PP-OCRv6_*.onnx are PaddleOCR's models (Baidu, https://github.com/PaddlePaddle/PaddleOCR),
as RapidOCR 3.10.1 (https://github.com/RapidAI/RapidOCR) ships them, unchanged.
Licence: Apache-2.0, https://www.apache.org/licenses/LICENSE-2.0 (see also text/MODEL_LICENSES.md).
text/large_en.msgpack.gz is the English list of wordfreq 3.1.1 by Robyn Speer,
https://github.com/rspeer/wordfreq, unchanged.
Licence: CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/
Attribution required; changed versions must keep the same licence.
lib/ holds onnxruntime (MIT), numpy (BSD-3-Clause) and Pillow (MIT-CMU), each with its licence.
Any licence or notice files shipped inside the model and data archives are under licenses/.
NOTICE
chmod -R a+rX "$to"
PYTHONPATH="$to/lib" python3 -c 'import onnxruntime, numpy, PIL.Image'
if grep -q Microsoft12Applications6Events "$to"/lib/onnxruntime/capi/*.so; then
  echo 'this onnxruntime sends usage data' >&2
  exit 1
fi
