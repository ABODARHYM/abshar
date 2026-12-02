-- 052: Enforce city/locality consistency and verified ancestry when a delivery zone is activated.
-- Existing rows are not rewritten; legacy zones remain preserved but cannot be newly activated.

CREATE OR REPLACE FUNCTION enforce_delivery_zone_geography()
RETURNS trigger AS $guard$
DECLARE
  validate_locality boolean;
BEGIN
  validate_locality := NEW.is_active;
  IF TG_OP = 'INSERT' THEN
    validate_locality := true;
  ELSE
    validate_locality := validate_locality
      OR NEW.city_id IS DISTINCT FROM OLD.city_id
      OR NEW.district_id IS DISTINCT FROM OLD.district_id;
  END IF;

  IF NEW.district_id IS NOT NULL AND validate_locality THEN
    IF NOT EXISTS (
      SELECT 1 FROM districts d
      WHERE d.id = NEW.district_id AND d.city_id = NEW.city_id
    ) THEN
      RAISE EXCEPTION 'Delivery locality must belong to the selected city'
        USING ERRCODE = '23514',
              CONSTRAINT = 'delivery_zones_locality_city_match';
    END IF;
  END IF;

  IF NEW.is_active AND NOT EXISTS (
    SELECT 1
    FROM cities c
    JOIN governorates g ON g.id = c.governorate_id
    WHERE c.id = NEW.city_id
      AND c.is_active = true
      AND g.is_active = true
      AND NULLIF(BTRIM(c.source_name), '') IS NOT NULL
      AND NULLIF(BTRIM(c.source_url), '') IS NOT NULL
      AND c.source_updated_at IS NOT NULL
      AND NULLIF(BTRIM(g.source_name), '') IS NOT NULL
      AND NULLIF(BTRIM(g.source_url), '') IS NOT NULL
      AND g.source_updated_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Delivery zone requires an active, sourced city and governorate'
      USING ERRCODE = '23514',
            CONSTRAINT = 'delivery_zones_verified_geography_required';
  END IF;

  IF NEW.is_active AND NEW.district_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM districts d
    WHERE d.id = NEW.district_id
      AND d.city_id = NEW.city_id
      AND d.is_active = true
      AND COALESCE(to_jsonb(d)->>'source_status', 'legacy_unverified') IN ('verified', 'community_verified')
      AND NULLIF(BTRIM(d.source_name), '') IS NOT NULL
      AND NULLIF(BTRIM(d.source_url), '') IS NOT NULL
      AND d.source_updated_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Delivery locality requires active, complete source provenance'
      USING ERRCODE = '23514',
            CONSTRAINT = 'delivery_zones_verified_locality_required';
  END IF;

  RETURN NEW;
END;
$guard$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS delivery_zones_geography_guard ON delivery_zones;
CREATE TRIGGER delivery_zones_geography_guard
  BEFORE INSERT OR UPDATE OF city_id, district_id, is_active
  ON delivery_zones
  FOR EACH ROW
  EXECUTE FUNCTION enforce_delivery_zone_geography();
