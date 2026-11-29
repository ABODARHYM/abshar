-- 050: Explicit test-order isolation and audited original-fee verification.
-- Existing rows default to production data; legacy test rows must be identified
-- from trusted fixture/audit evidence before being marked is_test=TRUE.
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT FALSE;
ALTER TABLE stores
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT FALSE;
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT FALSE;

-- Identify demo fixtures from explicit seed migrations, not naming heuristics.
UPDATE users SET is_test = TRUE WHERE email = 'store@example.com';
UPDATE stores SET is_test = TRUE
WHERE slug IN (
  'albaraka-restaurant',
  'alshaibani-1', 'albukhari-1', 'alsultan-1', 'alnokhba-1',
  'alfajr-1', 'alshifa-1', 'aljazirah-1', 'freshveggies-1',
  'alsabah-1', 'redsea-1'
);
UPDATE orders o SET is_test = TRUE
WHERE o.order_number = 'AB261119000003'
   OR o.customer_id IN (SELECT u.id FROM users u WHERE u.is_test IS TRUE)
   OR o.store_id IN (SELECT s.id FROM stores s WHERE s.is_test IS TRUE);

COMMENT ON COLUMN orders.is_test IS
  'TRUE only for explicitly identified test/fixture orders; excluded from operational finance. Never set from public client input.';
COMMENT ON COLUMN users.is_test IS 'TRUE only for explicitly identified test accounts; never set from public registration input.';
COMMENT ON COLUMN stores.is_test IS 'TRUE only for explicitly identified demo/test stores; never set from public store registration input.';

-- Permit a one-time, audited transition from an unverified fee to verified.
-- Once verified, neither the fee nor its provenance flag can be changed.
CREATE OR REPLACE FUNCTION prevent_order_original_delivery_fee_change()
RETURNS TRIGGER AS $$
BEGIN
  IF OLD.original_delivery_fee_verified IS TRUE THEN
    IF NEW.original_delivery_fee IS DISTINCT FROM OLD.original_delivery_fee
       OR NEW.original_delivery_fee_verified IS DISTINCT FROM OLD.original_delivery_fee_verified THEN
      RAISE EXCEPTION 'Verified original delivery fee is immutable';
    END IF;
  ELSIF NEW.original_delivery_fee IS DISTINCT FROM OLD.original_delivery_fee
        AND NEW.original_delivery_fee_verified IS NOT TRUE THEN
    RAISE EXCEPTION 'Original delivery fee can only change during audited verification';
  END IF;

  IF NEW.original_delivery_fee_verified IS TRUE
     AND NEW.original_delivery_fee IS NULL THEN
    RAISE EXCEPTION 'Verified original delivery fee cannot be NULL';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS orders_original_delivery_fee_immutable ON orders;
CREATE TRIGGER orders_original_delivery_fee_immutable
  BEFORE UPDATE OF original_delivery_fee, original_delivery_fee_verified ON orders
  FOR EACH ROW
  EXECUTE FUNCTION prevent_order_original_delivery_fee_change();
