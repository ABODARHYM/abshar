-- 054: Store delivery price per road kilometer for each zone distance band.
-- Keep delivery_fee untouched for compatibility with already deployed clients.
-- New pricing code reads fee_per_km and calculates the fee from exact route distance.

ALTER TABLE delivery_zone_distance_tiers
  ADD COLUMN IF NOT EXISTS fee_per_km numeric(12,2) NOT NULL DEFAULT 250;

ALTER TABLE delivery_zone_distance_tiers
  ADD CONSTRAINT delivery_zone_distance_tiers_fee_per_km_positive_check
  CHECK (fee_per_km > 0) NOT VALID;

ALTER TABLE delivery_zone_distance_tiers
  VALIDATE CONSTRAINT delivery_zone_distance_tiers_fee_per_km_positive_check;

COMMENT ON COLUMN delivery_zone_distance_tiers.fee_per_km IS
  'Delivery price in Yemeni rials per exact road kilometer; total fee is rounded to the nearest whole rial.';

COMMENT ON COLUMN delivery_zone_distance_tiers.delivery_fee IS
  'Legacy fixed-band fee retained for backward compatibility; new pricing uses fee_per_km.';
