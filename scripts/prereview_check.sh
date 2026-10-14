#!/usr/bin/env bash
# Standing pre-review verification for the Apple App Review submission.
#
# WHY THIS EXISTS
# Gate 4a was verified once, at 2026-09-29T14:42:41Z. The reviewer may not open
# the app for days. A single reading is a perishable precondition — true when
# taken, unknown afterwards — which is the exact shape that has cost this
# project time repeatedly. Run this instead of trusting the old reading.
#
# It reports CURRENT values AND anything that changed since the baseline.
#
# Usage:
#   ./scripts/prereview_check.sh                       # baseline = Gate 4a
#   ./scripts/prereview_check.sh 2026-09-30T09:00:00Z  # custom baseline
#
# Exit 0 = all checks pass. Exit 1 = something needs your attention.

set -uo pipefail

BASELINE="${1:-2026-09-29T14:42:41Z}"
APP=househeld-prod-api
HH=f2a6f171-bed4-4700-b898-6312f43a93b3
SERIES=2000001236861649
SUBMISSION=0b7f8248-52b0-43b0-8938-5fad08e18943
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "=============================================================="
echo " PRE-REVIEW CHECK        $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo " baseline (Gate 4a)      $BASELINE"
echo "=============================================================="

FAIL=0

# ---------------------------------------------------------------- 1-6, 8 (server)
PY=$(cat <<PYEOF
from django.utils import timezone
from datetime import datetime, timezone as tz
from apps.users.models import User, Household
from apps.subscriptions.models import (HouseholdSubscription, AppleBindingConflict,
                                       AppleClientError, _sandbox_window_open)
from apps.subscriptions.apple import resolve_household, VerifiedAppleTransaction
from django.conf import settings

BASE = datetime.fromisoformat("${BASELINE}".replace("Z", "+00:00"))
HH = "${HH}"
SERIES = "${SERIES}"
bad = 0

def check(label, ok, detail):
    global bad
    if not ok: bad += 1
    print(f"  [{'PASS' if ok else 'FAIL'}] {label:34} {detail}")

h = Household.objects.get(id=HH)
s = HouseholdSubscription.objects.get(household_id=HH)
s.refresh_from_db()

print("-- 1. demo household entitlement --")
check("is_entitled False",      s.is_entitled is False,     f"is_entitled={s.is_entitled}")
check("apple_entitled False",   s.apple_entitled is False,  f"apple_entitled={s.apple_entitled}")
check("stripe_entitled False",  s.stripe_entitled is False, f"stripe_entitled={s.stripe_entitled}")
check("otid empty",             s.apple_original_transaction_id == "", f"otid={s.apple_original_transaction_id!r}")
check("account_token None",     s.apple_account_token is None, f"token={s.apple_account_token}")

print("-- 2. credentials --")
u = User.objects.get(email="review@demo.household")
pw_ok = u.check_password("${DEMO_PW:-__unset__}")
pw_bad = u.check_password("${DEMO_PW:-__unset__}" + "X")
if "${DEMO_PW:-}" == "":
    print("  [SKIP] password                       DEMO_PW not exported — see note at foot")
else:
    check("password valid", pw_ok and not pw_bad, f"correct={pw_ok} wrong={pw_bad} (wrong must be False)")
check("master PIN 4829",   h.check_master_pin("4829") and not h.check_master_pin("1111"),
      f"4829={h.check_master_pin('4829')} 1111={h.check_master_pin('1111')} (1111 must be False)")

print("-- 3. profiles --")
profs = sorted((p.name, p.role) for p in h.profiles.all())
check("Dad(admin) + Emma(member)", profs == [("Dad","admin"),("Emma","member")], f"{profs}")

print("-- 4. client-error / drain rows since baseline --")
rows = AppleClientError.objects.filter(created_at__gt=BASE).order_by("created_at")
drain = [r for r in rows if r.stage.startswith("drain")]
check("no NEW drain rows", len(drain) == 0,
      f"{len(drain)} drain, {rows.count()} total client-error rows since baseline")
for r in rows:
    print(f"        CHANGED {r.created_at.isoformat()}  {r.stage}/{r.code}  {r.message[:60]}")

print("-- 5. binding conflicts since baseline --")
cf = AppleBindingConflict.objects.filter(created_at__gt=BASE)
check("no NEW conflicts", cf.count() == 0, f"{cf.count()} since baseline; {AppleBindingConflict.objects.count()} ever")
for c in cf:
    print(f"        CHANGED {c.created_at.isoformat()}  series={c.apple_original_transaction_id} "
          f"incumbent={c.incumbent_household_id} claimant={c.claimant_household_id}")

print("-- 6. series resolution --")
def txn(o):
    return VerifiedAppleTransaction(original_transaction_id=o, product_id="x",
                                    expires_at=None, environment="Sandbox")
r = resolve_household(txn(SERIES))
ctrl = resolve_household(txn("no-such-series"), fallback=h)
check("series NOT Carter", r is None or str(r.id) != HH, f"resolves to: {r}")
check("CONTROL resolver live", ctrl is not None and str(ctrl.id) == HH, f"fallback arm -> {ctrl}")

print("-- 8. sandbox window --")
check("APPLE_IAP_SANDBOX_UNTIL open", _sandbox_window_open() is True,
      f"until={settings.APPLE_IAP_SANDBOX_UNTIL!r} open={_sandbox_window_open()}")

print(f"SERVER_FAILURES={bad}")
PYEOF
)

# ONE dyno invocation — capture, then display and parse from the same output.
# Running it twice would double the cost and, worse, could show you one reading
# while grading a different one.
SERVER_OUT=$(heroku run --no-tty -a "$APP" -- python manage.py shell -c "$PY" 2>&1)
echo "$SERVER_OUT" | grep -vE "^Running |^ ›|objects imported|SERVER_FAILURES=|^$" || true

SERVER_BAD=$(echo "$SERVER_OUT" | grep -oE "SERVER_FAILURES=[0-9]+" | cut -d= -f2)
if [ -z "${SERVER_BAD:-}" ]; then
  echo "  [FAIL] server block                  did not complete — no SERVER_FAILURES marker"
  echo "$SERVER_OUT" | tail -5
  FAIL=1
elif [ "$SERVER_BAD" != "0" ]; then
  FAIL=1
fi

# ------------------------------------------------------------------- 7 (ASC)
cat > /tmp/_prereview_asc.mjs <<'JSEOF'
import { createSign, createPrivateKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
const KEY_ID='ZYS87CN7P3', ISSUER='0f8748ef-5a5b-45c8-a47e-514ef2fbe6fb';
const KEY_PATH=process.argv[2], SUB=process.argv[3];
const b64=b=>Buffer.from(b).toString('base64').replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function token(){
  const now=Math.floor(Date.now()/1000);
  const si=`${b64(JSON.stringify({alg:'ES256',kid:KEY_ID,typ:'JWT'}))}.`+
           `${b64(JSON.stringify({iss:ISSUER,iat:now,exp:now+600,aud:'appstoreconnect-v1'}))}`;
  const sg=createSign('SHA256'); sg.update(si);
  return `${si}.${b64(sg.sign({key:createPrivateKey(readFileSync(KEY_PATH,'utf8')),dsaEncoding:'ieee-p1363'}))}`;
}
const get=async p=>{
  const r=await fetch(`https://api.appstoreconnect.apple.com${p}`,{headers:{Authorization:`Bearer ${token()}`}});
  if(!r.ok) throw new Error(`${r.status} ${p}`);
  return r.json();
};
let bad=0;
const chk=(l,ok,d)=>{ if(!ok) bad++; console.log(`  [${ok?'PASS':'FAIL'}] ${l.padEnd(34)} ${d}`); };
console.log('-- 7. ASC submission --');
const s=await get(`/v1/reviewSubmissions/${SUB}`);
const st=s.data.attributes.state;
chk('submission WAITING_FOR_REVIEW', st==='WAITING_FOR_REVIEW', `${st}  submitted=${s.data.attributes.submittedDate}`);
const it=await get(`/v1/reviewSubmissions/${SUB}/items?limit=20`);
const states=it.data.map(i=>i.attributes.state);
chk('4 items present', states.length===4, `${states.length} items`);
chk('all items READY_FOR_REVIEW', states.every(x=>x==='READY_FOR_REVIEW'), states.join(', '));
const subs=await get('/v1/subscriptionGroups/22385200/subscriptions?limit=10');
for(const p of subs.data){
  const a=p.attributes;
  chk(`  ${p.id} ${a.productId.split('.').pop()}`, a.state==='WAITING_FOR_REVIEW', a.state);
}
console.log(`ASC_FAILURES=${bad}`);
process.exit(bad?1:0);
JSEOF

node /tmp/_prereview_asc.mjs "$ROOT/AuthKey_ZYS87CN7P3.p8" "$SUBMISSION" || FAIL=1

echo "=============================================================="
if [ "$FAIL" = "0" ]; then
  echo " ALL CHECKS PASS — safe to leave the submission as-is"
else
  echo " ★ SOMETHING CHANGED — read the FAIL lines above before acting"
fi
echo "=============================================================="
echo
echo "Note: the demo password is not stored in this repo (gitleaks blocks it,"
echo "and a production App Review credential does not belong in git). To include"
echo "the password check, export it for the run only:"
echo "  DEMO_PW='<from ASC -> App Review Information>' ./scripts/prereview_check.sh"
exit $FAIL
