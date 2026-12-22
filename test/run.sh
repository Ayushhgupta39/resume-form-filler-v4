#!/bin/sh
# All checks. Run from the repo root: sh test/run.sh
set -e
cd "$(dirname "$0")/.."

echo "== syntax =="
for f in canon.js content.js panel.js bg.js; do
  node --check "$f" && echo "  ok   $f"
done

echo
echo "== manifest =="
python3 -c "import json;json.load(open('manifest.json'));print('  ok   manifest.json is valid JSON')"

echo
node test/scope.test.js
echo
node test/load.test.js
echo
node test/canon.test.js

echo
echo "All checks passed."
