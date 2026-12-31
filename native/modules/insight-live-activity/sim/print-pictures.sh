#!/bin/bash
# Prints pictures into the check's own log as text, for reading where the artifact can't be opened.
#   print-pictures.sh <quality 1-100> <picture>...
set -euo pipefail
quality="$1"; shift
tmp="$(mktemp -d)"
for f in "$@"; do
  [ -f "$f" ] || continue
  name="$(basename "$f" .png)"
  sips -s format jpeg -s formatOptions "$quality" "$f" --out "$tmp/p.jpg" >/dev/null
  base64 -i "$tmp/p.jpg" | tr -d '\n' | fold -w 8000 | awk -v n="$name" '{print "PICTURE " n " " $0}'
  echo
done
