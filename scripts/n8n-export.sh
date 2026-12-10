#!/usr/bin/env bash
# A futó n8n-ből visszamenti a "mesinasi" kezdetű workflow-kat ebbe a repóba.
# Azért kell, mert az n8n Community Editionnek nincs érdemi verziótörténete:
# ha egy workflow-t elrontasz, ez a repo az egyetlen, amihez vissza tudsz nyúlni.
#
# Használat:
#   N8N_URL=https://n8n.connectsoft.hu N8N_API_KEY=xxx ./scripts/n8n-export.sh
#   git add n8n && git commit -m "n8n: workflow mentés"
set -euo pipefail
: "${N8N_URL:?Add meg: N8N_URL}" "${N8N_API_KEY:?Add meg: N8N_API_KEY}"

curl -sfS -H "X-N8N-API-KEY: ${N8N_API_KEY}" \
     "${N8N_URL%/}/api/v1/workflows?limit=250" \
| python3 -I -c '
import json, os, re, sys
d = json.load(sys.stdin)
n = 0
for w in d.get("data", []):
    name = w.get("name", "")
    if not name.lower().startswith("mesinasi"):
        continue
    if "nodes" not in w:
        print("kihagyva (nincs node adat, kérd le egyesével):", name); continue
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    out = {k: w[k] for k in ("name", "nodes", "connections", "settings") if k in w}
    p = os.path.join("n8n", slug + ".json")
    with open(p, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("mentve:", p); n += 1
print(f"kész, {n} workflow")
'
