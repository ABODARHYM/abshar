-- 050: Explicit test-order isolation and audited original-fee verification.
-- Existing rows default to production data; legacy test rows must be identified
-- from trusted fixture/audit evidence before being marked is_test=TRUE.
ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT FALSE;

COMMENT ON COLUMN orders.is_test IS
  'TRUE only for explicitly identified test/fixture orders; excluded from operational finance. Never set from public client input.';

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
