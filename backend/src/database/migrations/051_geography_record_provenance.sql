-- 051: Per-record source provenance for cities and delivery localities.
-- Additive only: preserve existing IDs, links, coordinates and legacy verification state.
ALTER TABLE cities
  ADD COLUMN IF NOT EXISTS source_name varchar(160),
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS source_updated_at date;

ALTER TABLE districts
  ADD COLUMN IF NOT EXISTS source_name varchar(160),
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS source_updated_at date;

ALTER TABLE areas
  ADD COLUMN IF NOT EXISTS source_name varchar(160),
  ADD COLUMN IF NOT EXISTS source_url text,
  ADD COLUMN IF NOT EXISTS source_updated_at date;

CREATE INDEX IF NOT EXISTS cities_source_status_idx
  ON cities (is_active, governorate_id, source_updated_at);

CREATE INDEX IF NOT EXISTS districts_source_status_idx
  ON districts (is_active, city_id, source_updated_at);

CREATE INDEX IF NOT EXISTS areas_source_status_idx
  ON areas (is_active, district_id, source_updated_at);

COMMENT ON COLUMN cities.source_name IS
  'Authoritative source name for this city; NULL means legacy/unverified.';
COMMENT ON COLUMN districts.source_name IS
  'Authoritative source name for this delivery locality; NULL means legacy/unverified.';
COMMENT ON COLUMN areas.source_name IS
  'Authoritative source name for this locality area; NULL means legacy/unverified.';
