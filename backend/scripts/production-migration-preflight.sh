#!/usr/bin/env bash
set -Eeuo pipefail
set +x

# Read-only Production preflight plus a local custom-format backup.
# This script NEVER runs migrations or writes to PostgreSQL.

URL_FILE="$HOME/neon-url.txt"
DATABASE_URL="${DATABASE_URL:-}"

if [[ -z "$DATABASE_URL" && -s "$URL_FILE" ]]; then
  URL_LINE="$(grep -m 1 -E 'DATABASE_URL=|postgres(ql)?://' "$URL_FILE" || true)"
  URL_LINE="${URL_LINE#export }"
  URL_LINE="${URL_LINE#DATABASE_URL=}"
  URL_LINE="$(printf '%s' "$URL_LINE" | tr -d '\047\042')"
  DATABASE_URL="$URL_LINE"
fi

if [[ -z "$DATABASE_URL" ]]; then
  read -rsp "Production Neon External Database URL: " DATABASE_URL
  echo
fi

if [[ ! "$DATABASE_URL" =~ ^postgres(ql)?://.+@.+/.+ ]] || [[ "$DATABASE_URL" != *"neon.tech"* ]]; then
  echo "STOP: DATABASE_URL is not a Neon PostgreSQL URL."
  exit 2
fi

export PGSSLMODE=require PGCONNECT_TIMEOUT=20
command -v psql >/dev/null 2>&1 || { echo "STOP: psql is not installed."; exit 127; }
command -v pg_dump >/dev/null 2>&1 || { echo "STOP: pg_dump is not installed; install the Termux postgresql package."; exit 127; }
command -v pg_restore >/dev/null 2>&1 || { echo "STOP: pg_restore is not installed."; exit 127; }

mkdir -p "$HOME/storage/downloads"
STAMP="$(date +%Y%m%d-%H%M%S)"
REPORT="$HOME/storage/downloads/ABSHER-PRODUCTION-PREFLIGHT-$STAMP.txt"
BACKUP="$HOME/storage/downloads/ABSHER-PRODUCTION-BEFORE-032-050-$STAMP.dump"
exec > >(tee "$REPORT") 2>&1

finish() {
  local code=$?
  chmod 600 "$REPORT" "$BACKUP" 2>/dev/null || true
  echo
  echo "EXIT_CODE=$code"
  echo "REPORT=$REPORT"
  if [[ -s "$BACKUP" ]]; then
    echo "BACKUP=$BACKUP"
    echo "BACKUP_BYTES=$(wc -c < "$BACKUP" | tr -d ' ')"
    echo "BACKUP_RESTORE_LIST=PASS"
  fi
  exit "$code"
}
trap finish EXIT

echo "===== ABSHER BI PRODUCTION READ-ONLY PREFLIGHT ====="
date

DB_NAME="$(psql "$DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c 'SELECT current_database()')"
DB_VERSION="$(psql "$DATABASE_URL" -X -qAt -v ON_ERROR_STOP=1 -c 'SHOW server_version')"
echo "DATABASE=$DB_NAME"
echo "POSTGRES_VERSION=$DB_VERSION"
if [[ "$DB_NAME" != "neondb" ]]; then
  echo "STOP: Expected Production database neondb; refusing to continue."
  exit 3
fi

echo
echo "===== LOCAL PRODUCTION BACKUP ====="
pg_dump --no-owner --no-privileges --format=custom --file "$BACKUP" "$DATABASE_URL"
pg_restore --list "$BACKUP" >/dev/null
echo "BACKUP_CREATED=YES"
echo "BACKUP_RESTORE_LIST=PASS"

echo
echo "===== READ-ONLY DATABASE AND MIGRATION LEDGER ====="
psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 <<'SQL'
\pset pager off
BEGIN READ ONLY;

SELECT current_database() AS database_name, current_setting('server_version') AS postgres_version,
       current_setting('TimeZone') AS session_timezone;

SELECT name, checksum, applied_at
FROM schema_migrations
ORDER BY name;

SELECT
  to_regclass('public.store_applications') IS NOT NULL AS store_applications_exists,
  (SELECT count(*) FROM information_schema.columns
   WHERE table_schema='public' AND table_name='store_applications') AS column_count,
  (SELECT count(*) FROM pg_constraint
   WHERE conrelid=to_regclass('public.store_applications')) AS constraint_count,
  (SELECT count(*) FROM pg_indexes
   WHERE schemaname='public' AND tablename='store_applications') AS index_count;

SELECT column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema='public' AND table_name='store_applications'
ORDER BY ordinal_position;

\echo '===== MIGRATION 032 FINANCE PREFLIGHT ====='
SELECT
  (SELECT count(*) FROM commissions
   WHERE store_amount + commission_amount <> order_amount
      OR platform_amount <> commission_amount
      OR driver_amount <> delivery_fee) AS commission_equation_mismatches,
  (SELECT count(*) FROM (
     SELECT type, order_id
     FROM transactions
     WHERE order_id IS NOT NULL
       AND type IN ('cod_collection', 'store_earning', 'commission')
     GROUP BY type, order_id
     HAVING count(*) > 1
   ) d) AS duplicate_order_ledger_groups,
  (SELECT count(*) FROM (
     SELECT settlement_id
     FROM transactions
     WHERE settlement_id IS NOT NULL
       AND type='settlement_payout' AND direction='debit'
     GROUP BY settlement_id
     HAVING count(*) > 1
   ) d) AS duplicate_settlement_payout_groups;

WITH settlement_mapping AS (
  SELECT s.id,
         s.party_type,
         s.party_id,
         s.gross_amount,
         s.commission_amount,
         s.net_amount,
         COALESCE((
           SELECT count(*)
           FROM commissions c
           JOIN orders o ON o.id=c.order_id
           WHERE o.status='delivered'
             AND o.delivered_at >= s.period_start
             AND o.delivered_at < (s.period_end + INTERVAL '1 day')
             AND ((s.party_type='store' AND c.store_id=s.party_id)
               OR (s.party_type='driver' AND o.driver_id=s.party_id))
         ),0) AS candidate_count,
         COALESCE((
           SELECT CASE WHEN s.party_type='store' THEN sum(c2.store_amount)
                       ELSE sum(c2.driver_amount) END
           FROM commissions c2
           JOIN orders o2 ON o2.id=c2.order_id
           WHERE o2.status='delivered'
             AND o2.delivered_at >= s.period_start
             AND o2.delivered_at < (s.period_end + INTERVAL '1 day')
             AND ((s.party_type='store' AND c2.store_id=s.party_id)
               OR (s.party_type='driver' AND o2.driver_id=s.party_id))
         ),0) AS candidate_net,
         COALESCE((
           SELECT sum(c3.commission_amount)
           FROM commissions c3
           JOIN orders o3 ON o3.id=c3.order_id
           WHERE o3.status='delivered'
             AND o3.delivered_at >= s.period_start
             AND o3.delivered_at < (s.period_end + INTERVAL '1 day')
             AND ((s.party_type='store' AND c3.store_id=s.party_id)
               OR (s.party_type='driver' AND o3.driver_id=s.party_id))
         ),0) AS candidate_commission
  FROM settlements s
  WHERE s.status <> 'cancelled'
)
SELECT
  count(*) FILTER (WHERE candidate_count > 0
    AND (candidate_net IS DISTINCT FROM net_amount
      OR candidate_commission IS DISTINCT FROM commission_amount
      OR candidate_net IS DISTINCT FROM gross_amount)) AS settlement_mapping_mismatches,
  count(*) FILTER (WHERE candidate_count > 0) AS settlements_with_delivered_commissions
FROM settlement_mapping;

WITH candidate_links AS (
  SELECT s.id AS settlement_id, s.party_type, c.id AS commission_id
  FROM settlements s
  JOIN commissions c ON TRUE
  JOIN orders o ON o.id=c.order_id
  WHERE s.status <> 'cancelled'
    AND o.status='delivered'
    AND o.delivered_at >= s.period_start
    AND o.delivered_at < (s.period_end + INTERVAL '1 day')
    AND ((s.party_type='store' AND c.store_id=s.party_id)
      OR (s.party_type='driver' AND o.driver_id=s.party_id))
    AND EXISTS (
      SELECT 1
      FROM commissions c2 JOIN orders o2 ON o2.id=c2.order_id
      WHERE o2.status='delivered'
        AND o2.delivered_at >= s.period_start
        AND o2.delivered_at < (s.period_end + INTERVAL '1 day')
        AND ((s.party_type='store' AND c2.store_id=s.party_id)
          OR (s.party_type='driver' AND o2.driver_id=s.party_id))
      HAVING
        (CASE WHEN s.party_type='store' THEN COALESCE(sum(c2.store_amount),0)
              ELSE COALESCE(sum(c2.driver_amount),0) END)=s.gross_amount
        AND COALESCE(sum(c2.commission_amount),0)=s.commission_amount
        AND (CASE WHEN s.party_type='store' THEN COALESCE(sum(c2.store_amount),0)
                  ELSE COALESCE(sum(c2.driver_amount),0) END)=s.net_amount
    )
)
SELECT count(*) AS duplicate_active_commission_reservations
FROM (
  SELECT commission_id, party_type
  FROM candidate_links
  GROUP BY commission_id, party_type
  HAVING count(*) > 1
) duplicates;

\echo '===== MIGRATION 040 YEMEN-TIMEZONE PREFLIGHT ====='
WITH utc_map AS (
  SELECT s.id,
    COALESCE((
      SELECT array_agg(c.id ORDER BY c.id)
      FROM commissions c JOIN orders o ON o.id=c.order_id
      WHERE ((s.party_type='store' AND c.store_id=s.party_id)
          OR (s.party_type='driver' AND o.driver_id=s.party_id))
        AND o.status='delivered'
        AND o.delivered_at >= s.period_start
        AND o.delivered_at < (s.period_end + INTERVAL '1 day')
        AND (CASE WHEN s.party_type='store' THEN c.store_amount ELSE c.driver_amount END) > 0
    ), ARRAY[]::uuid[]) AS commission_ids
  FROM settlements s WHERE s.status <> 'cancelled'
),
aden_map AS (
  SELECT s.id,
    COALESCE((
      SELECT array_agg(c.id ORDER BY c.id)
      FROM commissions c JOIN orders o ON o.id=c.order_id
      WHERE ((s.party_type='store' AND c.store_id=s.party_id)
          OR (s.party_type='driver' AND o.driver_id=s.party_id))
        AND o.status='delivered'
        AND o.delivered_at >= (s.period_start::timestamp AT TIME ZONE 'Asia/Aden')
        AND o.delivered_at < ((s.period_end + 1)::timestamp AT TIME ZONE 'Asia/Aden')
        AND (CASE WHEN s.party_type='store' THEN c.store_amount ELSE c.driver_amount END) > 0
    ), ARRAY[]::uuid[]) AS commission_ids
  FROM settlements s WHERE s.status <> 'cancelled'
)
SELECT count(*) AS utc_vs_yemen_reservation_differences
FROM utc_map u JOIN aden_map a ON a.id=u.id
WHERE u.commission_ids IS DISTINCT FROM a.commission_ids;

WITH yemen_totals AS (
  SELECT s.id, s.status, s.party_type, s.gross_amount, s.commission_amount, s.net_amount,
         COALESCE(t.expected_gross,0)::numeric(14,2) AS expected_gross,
         COALESCE(t.expected_commission,0)::numeric(14,2) AS expected_commission,
         COALESCE(t.expected_net,0)::numeric(14,2) AS expected_net
  FROM settlements s
  LEFT JOIN LATERAL (
    SELECT
      sum(CASE WHEN s.party_type='store' THEN c.order_amount ELSE c.driver_amount END)::numeric(14,2) AS expected_gross,
      sum(CASE WHEN s.party_type='store' THEN c.commission_amount ELSE 0 END)::numeric(14,2) AS expected_commission,
      sum(CASE WHEN s.party_type='store' THEN c.store_amount ELSE c.driver_amount END)::numeric(14,2) AS expected_net
    FROM commissions c
    JOIN orders o ON o.id=c.order_id
    WHERE o.status='delivered'
      AND o.delivered_at >= (s.period_start::timestamp AT TIME ZONE 'Asia/Aden')
      AND o.delivered_at < ((s.period_end + 1)::timestamp AT TIME ZONE 'Asia/Aden')
      AND ((s.party_type='store' AND c.store_id=s.party_id)
        OR (s.party_type='driver' AND o.driver_id=s.party_id))
      AND (CASE WHEN s.party_type='store' THEN c.store_amount ELSE c.driver_amount END) > 0
  ) t ON true
  WHERE s.status <> 'cancelled'
)
SELECT
  count(*) FILTER (WHERE expected_net IS DISTINCT FROM net_amount) AS settlement_net_mismatches,
  count(*) FILTER (WHERE status IN ('pending','approved') AND
    (expected_gross IS DISTINCT FROM gross_amount
      OR expected_commission IS DISTINCT FROM commission_amount
      OR expected_net IS DISTINCT FROM net_amount)) AS pending_approved_rows_to_audit_and_correct
FROM yemen_totals;

SELECT s.id, s.party_type, s.status,
       s.gross_amount AS old_gross, s.commission_amount AS old_commission, s.net_amount AS old_net
FROM settlements s
WHERE s.status IN ('pending','approved')
ORDER BY s.created_at
LIMIT 20;

SELECT
  count(*) FILTER (WHERE s.status='paid' AND NOT EXISTS (
    SELECT 1 FROM transactions t
    WHERE t.settlement_id=s.id AND t.type='settlement_payout'
      AND t.direction='debit' AND t.account_type=s.party_type
      AND t.account_id=s.party_id AND t.amount=s.net_amount
  )) AS paid_settlements_without_matching_payout,
  count(*) FILTER (WHERE s.status<>'paid' AND EXISTS (
    SELECT 1 FROM transactions t
    WHERE t.settlement_id=s.id AND t.type='settlement_payout'
  )) AS nonpaid_settlements_with_payout
FROM settlements s;

WITH paid_currency AS (
  SELECT s.id, count(DISTINCT o.currency) AS currency_count, min(o.currency::text) AS expected_currency
  FROM settlements s
  JOIN commissions c ON TRUE
  JOIN orders o ON o.id=c.order_id
  WHERE s.status='paid'
    AND o.status='delivered'
    AND o.delivered_at >= (s.period_start::timestamp AT TIME ZONE 'Asia/Aden')
    AND o.delivered_at < ((s.period_end + 1)::timestamp AT TIME ZONE 'Asia/Aden')
    AND ((s.party_type='store' AND c.store_id=s.party_id)
      OR (s.party_type='driver' AND o.driver_id=s.party_id))
    AND (CASE WHEN s.party_type='store' THEN c.store_amount ELSE c.driver_amount END) > 0
  GROUP BY s.id
)
SELECT
  count(*) FILTER (WHERE currency_count <> 1) AS paid_settlements_with_ambiguous_currency,
  count(*) FILTER (WHERE currency_count=1 AND EXISTS (
    SELECT 1 FROM transactions t
    WHERE t.settlement_id=paid_currency.id AND t.type='settlement_payout'
      AND t.direction='debit' AND t.currency::text IS DISTINCT FROM paid_currency.expected_currency
  )) AS paid_payout_currency_mismatches
FROM paid_currency;

\echo '===== MIGRATION 038/041 ORIGINAL DELIVERY FEE PREFLIGHT ====='
SELECT
  EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='orders'
      AND column_name='original_delivery_fee'
  ) AS original_delivery_fee_column_already_exists,
  count(*) FILTER (WHERE delivery_fee=0) AS zero_customer_fee_orders,
  count(*) FILTER (WHERE delivery_fee<0) AS negative_customer_fee_orders
FROM orders;

-- Migration 038 sets an unrecoverable original fee to NULL. Quantify the exact
-- rows before Production migration; when 035 has not run yet, its backfill is
-- delivery_fee, so zero-fee rows are the only rows 038 will null at that point.
DO $preflight$
DECLARE
  has_original_fee boolean;
  affected_rows bigint;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='orders'
      AND column_name='original_delivery_fee'
  ) INTO has_original_fee;

  IF has_original_fee THEN
    EXECUTE
      'SELECT count(*) FROM orders
       WHERE original_delivery_fee = 0
          OR (original_delivery_fee IS NOT NULL
              AND original_delivery_fee < delivery_fee)'
      INTO affected_rows;
  ELSE
    SELECT count(*) INTO affected_rows FROM orders WHERE delivery_fee = 0;
  END IF;

  RAISE NOTICE 'MIGRATION_038_ROWS_TO_SET_UNKNOWN_ORIGINAL_FEE=%', affected_rows;
END
$preflight$;

\echo '===== MIGRATION 050 TEST FIXTURE TARGETS ====='
SELECT id, email, status
FROM users
WHERE email='store@example.com';

SELECT id, slug, name_ar, is_active
FROM stores
WHERE slug IN (
  'albaraka-restaurant','alshaibani-1','albukhari-1','alsultan-1','alnokhba-1',
  'alfajr-1','alshifa-1','aljazirah-1','freshveggies-1','alsabah-1','redsea-1'
)
ORDER BY slug;

SELECT order_number, customer_id, store_id, status
FROM orders
WHERE order_number='AB261119000003'
   OR store_id IN (
     SELECT id FROM stores WHERE slug IN (
       'albaraka-restaurant','alshaibani-1','albukhari-1','alsultan-1','alnokhba-1',
       'alfajr-1','alshifa-1','aljazirah-1','freshveggies-1','alsabah-1','redsea-1'
     )
   )
   OR customer_id IN (SELECT id FROM users WHERE email='store@example.com')
ORDER BY order_number;

ROLLBACK;
SQL

echo
echo "PREFLIGHT_MODE=READ_ONLY"
echo "DATABASE_WRITES=NO"
echo "MIGRATIONS_APPLIED=NO"
echo "Do not run migrations until this report has been reviewed."
