#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 gate/build.py
test -s dist/hub/index.html && test -s dist/404.html
