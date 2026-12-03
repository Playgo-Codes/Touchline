#!/usr/bin/env bash
# Touchline full verification: unit tests, build, deploy dry-run, live smoke
set -uo pipefail

BASE_URL="${TOUCHLINE_URL:-https://touchline.mgyf97n49t.workers.dev}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

PASS=0
FAIL=0
step() { echo; echo "======================================================================"; echo " $1"; echo "======================================================================"; }
ok()   { echo "  OK  $1"; PASS=$((PASS+1)); }
bad()  { echo "  FAIL $1"; FAIL=$((FAIL+1)); }

step "1. Environment"
echo "  root: $ROOT"
echo "  node: $(node -v 2>/dev/null || echo missing)"
echo "  npm:  $(npm -v 2>/dev/null || echo missing)"
echo "  base: $BASE_URL"
git rev-parse --short HEAD 2>/dev/null | awk '{print "  commit: "$0}'
git log -1 --pretty=%s 2>/dev/null | awk '{print "  subject: "$0}'

step "2. npm ci (if node_modules incomplete)"
if [ ! -d node_modules/esbuild ] || [ ! -d node_modules/wrangler ]; then
  npm ci || { bad "npm ci"; exit 1; }
  ok "npm ci"
else
  ok "node_modules present"
fi

step "3. npm test (full unit suite)"
TEST_LOG="$(mktemp)"
if npm test >"$TEST_LOG" 2>&1; then
  tail -30 "$TEST_LOG"
  ok "npm test"
else
  tail -60 "$TEST_LOG"
  bad "npm test"
fi
grep -E 'tests |pass |fail |duration|ℹ |# tests|# pass|# fail' "$TEST_LOG" | tail -15 || true

step "4. npm run build"
BUILD_LOG="$(mktemp)"
if npm run build >"$BUILD_LOG" 2>&1; then
  tail -20 "$BUILD_LOG"
  ok "build"
  if [ -f dist/server/index.js ]; then
    ok "dist/server/index.js exists ($(wc -c < dist/server/index.js) bytes)"
  else
    bad "dist/server/index.js missing"
  fi
else
  tail -40 "$BUILD_LOG"
  bad "build"
fi

step "5. deploy:check (wrangler dry-run)"
DRY_LOG="$(mktemp)"
if npm run deploy:check >"$DRY_LOG" 2>&1; then
  tail -25 "$DRY_LOG"
  ok "deploy:check dry-run"
else
  tail -30 "$DRY_LOG"
  echo "  (dry-run may fail without Cloudflare credentials; not blocking local verify)"
  bad "deploy:check (credentials or config)"
fi

step "6. Live smoke — /health"
HEALTH_JSON="$(mktemp)"
if curl -fsS --max-time 25 "$BASE_URL/health" -o "$HEALTH_JSON"; then
  python3 - "$HEALTH_JSON" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
print("  watchdog:", d.get("watchdog"))
print("  feedState:", d.get("feedState"))
print("  feedOnline:", d.get("feedOnline"))
print("  providerCount:", d.get("providerCount"))
print("  providersHealthy:", d.get("providersHealthy"))
print("  providersStale:", d.get("providersStale"))
print("  checkedAt:", d.get("checkedAt"))
print("  lastSuccess:", d.get("lastSuccess"))
print("  keys:", ", ".join(sorted(d.keys())))
if "providersHealthy" in d:
    print("  deploy-marker: NEW health module present")
else:
    print("  deploy-marker: OLD health module (redeploy needed)")
PY
  ok "/health reachable"
else
  bad "/health request failed"
fi

step "7. Live smoke — /schedule coverage"
SCHED_JSON="$(mktemp)"
HTTP=$(curl -sS --max-time 45 -o "$SCHED_JSON" -w "%{http_code}" "$BASE_URL/schedule" || echo "000")
echo "  HTTP $HTTP"
if [ "$HTTP" = "200" ]; then
  python3 - "$SCHED_JSON" <<'PY'
import json,sys
from collections import Counter
d=json.load(open(sys.argv[1]))
m=d.get("matches") or []
up=[x for x in m if x.get("status")=="upcoming"]
with_probs=[x for x in up if isinstance(x.get("probs"),list) and len(x["probs"])==3]
pending=[x for x in up if x.get("analysisPending")]
no_reason=[x for x in pending if not x.get("predictionReason")]
print("  analysedAt:", d.get("analysedAt"))
print("  forecastState:", d.get("forecastState"))
print("  feed.state:", (d.get("feed") or {}).get("state"))
print("  total:", len(m))
print("  upcoming:", len(up))
print("  withProbs:", len(with_probs))
print("  pending:", len(pending))
print("  pendingNoReason:", len(no_reason))
print("  models:", Counter((x.get("model") or "none") for x in up).most_common(10))
print("  evidenceTiers:", Counter((x.get("evidenceTier") or "none") for x in up).most_common(8))
for x in up[:3]:
    print("  sample:", x.get("league"), "|", x.get("home"), "vs", x.get("away"),
          "| pending=", x.get("analysisPending"), "| model=", x.get("model"),
          "| reason=", (x.get("predictionReason") or "")[:70])
PY
  ok "/schedule reachable"
else
  bad "/schedule HTTP $HTTP"
fi

step "8. Live smoke — /analysis-health (may require auth)"
AH_CODE=$(curl -sS --max-time 20 -o /tmp/ah.json -w "%{http_code}" "$BASE_URL/analysis-health" || echo "000")
echo "  HTTP $AH_CODE"
if [ "$AH_CODE" = "200" ]; then
  python3 -c "import json;d=json.load(open('/tmp/ah.json'));print(json.dumps({k:d.get(k) for k in ['state','upcoming','verified','analysedAt','acceptance']},indent=2))" 2>/dev/null || head -c 500 /tmp/ah.json
  ok "/analysis-health"
elif [ "$AH_CODE" = "401" ] || [ "$AH_CODE" = "403" ]; then
  echo "  auth required (expected for some environments)"
  ok "/analysis-health protected"
else
  bad "/analysis-health HTTP $AH_CODE"
fi

step "9. Live smoke — /agent-status (partial)"
AS_CODE=$(curl -sS --max-time 20 -o /tmp/as.json -w "%{http_code}" "$BASE_URL/agent-status" || echo "000")
echo "  HTTP $AS_CODE"
if [ "$AS_CODE" = "200" ]; then
  python3 - <<'PY'
import json
d=json.load(open('/tmp/as.json'))
tasks=d.get('tasks') or {}
print("  tasks:", len(tasks))
for name,t in list(tasks.items())[:12]:
    print(f"  - {name}: state={t.get('state')} health={t.get('healthState')} failReason={(t.get('failureReason') or '')[:50]}")
PY
  ok "/agent-status"
else
  echo "  (optional) HTTP $AS_CODE"
fi

step "10. Summary"
echo "  passed steps: $PASS"
echo "  failed steps: $FAIL"
if [ "$FAIL" -eq 0 ]; then
  echo "  RESULT: ALL CHECKS GREEN"
  exit 0
else
  echo "  RESULT: SOME CHECKS FAILED — review above (deploy may still be pending)"
  exit 1
fi
