-- 056: Delivery rates must be explicitly configured by an administrator.
-- Preserve all existing tier values and historical order snapshots; only remove
-- the schema default so newly created tiers cannot silently inherit 250 YER/km.

ALTER TABLE delivery_zone_distance_tiers
  ALTER COLUMN fee_per_km DROP DEFAULT;

COMMENT ON COLUMN delivery_zone_distance_tiers.fee_per_km IS
  'Delivery price in Yemeni rials per road kilometer; must be explicitly set per zone distance tier.';
