#!/bin/bash
# Puts the handwriting reader's model and Python packages in the directory $1. The image build
# runs it once; nothing is downloaded when the server runs. Each file is checked against its hash.
# The model is InkTeX v4-Mini by Oscar Laredo, CC BY-NC-SA 4.0: non-commercial use, with credit.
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
get model.zip 4d9fed161046c1172922e9904e1ca86c77c1a175cd669b74fd9d4b0b6c774c95 \
  https://github.com/Wosca/inktex/releases/download/v0.8.0-inktex-v4-mini/inktex-v4-mini-onnx-int8.zip
get onnxruntime.whl 99e1074c4b2197accd5073052a465361be17b89c093b8ffb6e6bd8f986c52df8 \
  $wheels/a3/81/55845186c20cba59f614991f4065dea148e48eeb9749893768c85ce64327/onnxruntime-1.32.0-cp312-cp312-manylinux_2_28_x86_64.whl
get numpy.whl 704d819265e5d1064d932968e9ee85fff2103ccc78c05b878c06943ba27b8507 \
  $wheels/99/61/522b973ba38987b22a4a71beaed2ea6ac9fd4f687baaa2bc9a45100625e0/numpy-2.5.5-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
get pillow.whl 42d63be3af4f9b951b199b0a9d23365d37ab14687e6d77b74940432c8515c4ca \
  $wheels/e6/99/fdf65cc539e266ab93546c261bdf98411fe165c6e4e13f9dbf597097192b/pillow-13.0.0-cp312-cp312-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl

mkdir -p "$to/lib" "$to/model"
for wheel in *.whl; do unzip -q "$wheel" -d "$to/lib"; done
unzip -q -j model.zip '*manifest.json' '*encoder_int8.onnx' '*decoder_step_int8.onnx' -d "$to/model"
cat > "$to/NOTICE" <<'NOTICE'
model/ is InkTeX v4-Mini by Oscar Laredo, https://github.com/Wosca/inktex, unchanged.
Licence: CC BY-NC-SA 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/
Non-commercial use only, with credit; changed versions must keep the same licence.
lib/ holds onnxruntime (MIT), numpy (BSD-3-Clause) and Pillow (MIT-CMU), each with its licence.
NOTICE
chmod -R a+rX "$to"
PYTHONPATH="$to/lib" python3 -c 'import onnxruntime, numpy, PIL.Image'
