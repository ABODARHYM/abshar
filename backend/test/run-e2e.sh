#!/usr/bin/env bash
set -Eeuo pipefail

# API_URL must point to the backend API prefix (default: local backend).
API_URL="${API_URL:-http://127.0.0.1:3000/api/v1}"
export API_URL

echo "════════════════════════════════════════════════════"
echo "ABSHER BI — E2E test runner"
echo "API_URL=$API_URL"
echo "════════════════════════════════════════════════════"

if ! command -v curl >/dev/null 2>&1; then
  echo "ERROR: curl is required." >&2
  exit 127
fi

if ! curl --fail --silent --show-error "${API_URL%/}/health" >/dev/null; then
  echo "ERROR: Backend health check failed at ${API_URL%/}/health" >&2
  exit 1
fi

run_suite() {
  local label="$1"
  local file="$2"
  echo
  echo "▶ $label"
  # Do not pipe through tail: preserve Jest's exit status and full diagnostics.
  npx jest --config test/jest-e2e.json "$file" --runInBand --forceExit --detectOpenHandles
  echo "PASS: $label"
}

echo
echo "NOTE: E2E test accounts and required fixture data must already exist."
echo "This runner does not clean, delete, or modify database fixtures."

run_suite "Full Order Flow" "test/e2e/full-flow.spec.ts"
run_suite "RBAC Matrix" "test/e2e/rbac.spec.ts"
run_suite "Smart Dispatch" "test/e2e/smart-dispatch.spec.ts"

echo
echo "ALL E2E SUITES PASSED"
