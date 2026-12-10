#!/usr/bin/env bash
# Új verzió kiadása: ./scripts/release.sh 1.1.1 "Mi változott"
# Átírja a verziót a bővítményben és az update.json-ban, újracsomagolja a zipet.
# Utána: git add -A && git commit && git push  -> a WordPress felkínálja a frissítést.
set -euo pipefail
V="${1:?verzió kell, pl. 1.1.1}"; NOTE="${2:-Javítások}"
[[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "A verzió formátuma: X.Y.Z"; exit 1; }
cd "$(dirname "$0")/.."
F=wordpress-plugin/mesinasi-ai-kereso/mesinasi-ai-kereso.php
sed -i -E "s|^( \* Version: +).*|\1$V|" "$F"
sed -i -E "s|(define\( 'MESINASI_AI_VERSION', ')[^']+|\1$V|" "$F"
V="$V" NOTE="$NOTE" python3 -I - <<'PY'
import json, os, html
d = json.load(open("update.json", encoding="utf-8"))
d["version"] = os.environ["V"]
d["changelog"] = "<h4>%s</h4><ul><li>%s</li></ul>" % (os.environ["V"], html.escape(os.environ["NOTE"]))
json.dump(d, open("update.json", "w", encoding="utf-8"), ensure_ascii=False, indent=2)
PY
( cd wordpress-plugin && rm -f mesinasi-ai-kereso.zip && zip -qr mesinasi-ai-kereso.zip mesinasi-ai-kereso )
echo "Kész: $V – most commit + push."
