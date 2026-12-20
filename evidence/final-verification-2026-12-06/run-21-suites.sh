#!/usr/bin/env bash
# Run the 21 suites named in deliverables/production-reconciliation-2026-12-12/16-verification-evidence.md
# against the CURRENT checkout, recording the exact command, exit code and counts.
#
# Deliberately does not `|| true` anything and does not treat "0 assertions" as a pass: a suite
# that reports no counts is flagged, because a green exit code from a suite that asserted nothing
# is the failure mode this whole exercise exists to eliminate.
set -u
cd "$(dirname "$0")/../.." || exit 1
OUT=${OUT:-/tmp/suites}
mkdir -p "$OUT"
: > "$OUT/summary.txt"

declare -a SUITES=(
  "test:migrations"
  "test:production-fidelity"
  "test:baseline-fidelity"
  "test:base-schema-single-source"
  "test:privilege-regression"
  "test:loose-sql-provenance"
  "test:threat-model-facts"
  "test:purge-hardening"
  "test:anon-grant-guard"
  "test:ledger-integrity"
  "test:logical-completeness"
  "test:dr-drill"
  "test:security-remediation"
  "test:default-privilege-owners"
  "test:schema-inventory"
  "verify:package"
  "verify:ledger-sql"
  "verify:extension-schema"
  "test:coverage-gate"
  "test:backup"
  "test:backup:scenarios"
)

fail=0
printf '%-32s %-6s %-8s %s\n' SUITE EXIT PASSED NOTE | tee -a "$OUT/summary.txt"
printf '%s\n' "----------------------------------------------------------------------------" | tee -a "$OUT/summary.txt"

for s in "${SUITES[@]}"; do
  f="$OUT/${s//:/-}.log"
  npm run --silent "$s" >"$f" 2>&1
  code=$?
  # Extract whatever pass/fail counts the suite prints; keep the note short and factual.
  # Counts come from three different reporters in this repo, so extract each form explicitly
  # rather than one loose regex: TAP-style "# pass N / # fail N", JSON {"ok":true} entries, and
  # prose "N passed". A suite that prints none of these is flagged rather than assumed green.
  passed=$(grep -oE "^# pass [0-9]+" "$f" | tail -1 | grep -oE "[0-9]+")
  failed=$(grep -oE "^# fail [0-9]+" "$f" | tail -1 | grep -oE "[0-9]+")
  if [ -z "${passed:-}" ]; then
    passed=$(grep -cE '"ok": ?true' "$f")
    failed=$(grep -cE '"ok": ?false' "$f")
  fi
  if [ -z "${passed:-}" ] || [ "${passed:-0}" -eq 0 ]; then
    passed=$(grep -oiE "[0-9]+ (assertions?|checks?) (passed|ok)|(passed|ok)[: ]+[0-9]+" "$f" | tail -1 | grep -oE "[0-9]+")
  fi
  # Two more reporters: `PASS <description>` lines (test:migrations) and `<name>.test OK`
  # (test:backup). Both assert real things; neither uses the other formats.
  if [ -z "${passed:-}" ] || [ "${passed:-0}" -eq 0 ]; then
    passed=$(grep -cE "^PASS " "$f")
  fi
  if [ -z "${passed:-}" ] || [ "${passed:-0}" -eq 0 ]; then
    passed=$(grep -cE "\.test OK$" "$f")
  fi
  note=""
  [ -n "${failed:-}" ] && [ "${failed:-0}" != "0" ] && note="reported ${failed} failed"
  # No measurable count is a finding, not a pass.
  if [ -z "${passed:-}" ] || [ "${passed:-0}" -eq 0 ]; then note="${note:+$note; }NO MEASURABLE COUNTS"; fi
  if [ "$code" -ne 0 ]; then
    note="${note:+$note; }EXIT $code"
    fail=$((fail + 1))
  fi
  printf '%-32s %-6s %-8s %s\n' "$s" "$code" "${passed:--}" "${note:-ok}" | tee -a "$OUT/summary.txt"
done

echo "$fail" > "$OUT/failures.count"
echo | tee -a "$OUT/summary.txt"
echo "suites=${#SUITES[@]} failed=$fail" | tee -a "$OUT/summary.txt"
exit "$fail"
