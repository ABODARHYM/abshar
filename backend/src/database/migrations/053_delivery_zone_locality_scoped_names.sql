-- 053: Scope operational delivery-zone names to city and locality.
-- Preserve legacy city/name uniqueness while allowing the same zone label in
-- distinct verified localities within one city.

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM delivery_zones
    WHERE city_id IS NOT NULL
    GROUP BY city_id, COALESCE(district_id, '00000000-0000-0000-0000-000000000000'::uuid), LOWER(BTRIM(name_en))
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate delivery-zone names exist within a city/locality; resolve them before applying migration 053';
  END IF;
END;
$migration$;

ALTER TABLE delivery_zones
  DROP CONSTRAINT IF EXISTS delivery_zones_city_name_en_key;

CREATE UNIQUE INDEX IF NOT EXISTS delivery_zones_legacy_city_name_en_unique
  ON delivery_zones (city, name_en)
  WHERE city_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS delivery_zones_city_locality_name_en_unique
  ON delivery_zones (
    city_id,
    COALESCE(district_id, '00000000-0000-0000-0000-000000000000'::uuid),
    LOWER(BTRIM(name_en))
  )
  WHERE city_id IS NOT NULL;
