#!/usr/bin/env bash
set -Eeuo pipefail

API_URL="${API_URL:-http://127.0.0.1:3000/api/v1}"
export API_URL

if [[ "${API_URL}" == *"abshar-p7g4.onrender.com"* ]]; then
  echo "BLOCKED: E2E tests are never allowed to target Production." >&2
  exit 2
fi

API_HOST="${API_URL#*://}"
API_HOST="${API_HOST%%/*}"
API_HOST="${API_HOST%%:*}"

case "${API_HOST}" in
  localhost|127.0.0.1|::1)
    if [[ "${E2E_DATABASE_ISOLATED:-}" != "YES" ]]; then
      echo "ERROR: Set E2E_DATABASE_ISOLATED=YES only after confirming API_URL uses a disposable test database." >&2
      exit 2
    fi
    ;;
  absher-bi-backend-staging.onrender.com)
    if [[ "${E2E_ALLOW_STAGING_MUTATIONS:-}" != "YES" ]]; then
      echo "ERROR: Staging E2E mutates data. Set E2E_ALLOW_STAGING_MUTATIONS=YES only after confirming dedicated test fixtures." >&2
      exit 2
    fi
    ;;
  *)
    echo "BLOCKED: E2E target host is not an approved local or Staging host: ${API_HOST}" >&2
    exit 2
    ;;
esac

if [[ "${E2E_TEST_FIXTURES_READY:-}" != "YES" ]]; then
  echo "ERROR: Set E2E_TEST_FIXTURES_READY=YES only after provisioning the dedicated test customer, store, driver, admin, address, and product." >&2
  exit 2
fi

if ! command -v curl >/dev/null 2>&1; then
  echo "ERROR: curl is required." >&2
  exit 127
fi

echo "ABSHER BI — guarded E2E test runner"
echo "Target host: ${API_HOST}"
echo "Production targets are blocked; shared data is never cleaned or deleted."

if ! curl --fail --silent --show-error "${API_URL%/}/health" >/dev/null; then
  echo "ERROR: Backend health check failed at ${API_URL%/}/health" >&2
  exit 1
fi

run_suite() {
  local label="$1"
  local file="$2"
  echo
  echo "▶ ${label}"
  npx jest --config test/jest-e2e.json "${file}" --runInBand --forceExit --detectOpenHandles
  echo "PASS: ${label}"
}

run_suite "Full Order Flow" "test/e2e/full-flow.spec.ts"
run_suite "RBAC Matrix" "test/e2e/rbac.spec.ts"
run_suite "Smart Dispatch" "test/e2e/smart-dispatch.spec.ts"

echo
echo "ALL E2E SUITES PASSED"
