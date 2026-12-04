-- 055: Seed source-backed Marib city sectors as admin-only localities.
-- The Executive Unit for IDP Camps, Marib annual 2021 report and
-- semi-annual Jan-Jun 2022 report list these six city sectors.
-- Names are source-backed; their precise neighborhood boundaries are NOT verified.
-- Keep coordinates NULL and source_status imported_unverified so they remain
-- unavailable to public geography and delivery eligibility until reviewed.

DO $migration$
DECLARE
  v_city_id uuid;
  v_source_name constant text := 'Executive Unit for IDP Camps - Marib (2021 annual report; 2022 semi-annual report)';
  v_source_url constant text := 'https://www.exu-marib.com/wp-content/uploads/2022/09/SEMI-ANNUAL-REPORT-EXU-MARIB-2022.pdf';
BEGIN
  SELECT id INTO v_city_id FROM cities WHERE slug = 'marib' LIMIT 1;
  IF v_city_id IS NULL THEN
    RAISE NOTICE 'Marib city not found; skipping Marib sector seed';
    RETURN;
  END IF;

  INSERT INTO districts (
    city_id, name_ar, name_en, slug, latitude, longitude, sort_order,
    locality_type, source_status, source_name, source_url, source_updated_at, is_active
  )
  VALUES
    (v_city_id, 'قطاع الجفينة', 'Al Jufainah Sector', 'sector-al-jufainah', NULL, NULL, 20,
      'locality', 'imported_unverified', v_source_name, v_source_url, NULL, true),
    (v_city_id, 'قطاع المطار', 'Al Matar Sector', 'sector-al-matar', NULL, NULL, 21,
      'locality', 'imported_unverified', v_source_name, v_source_url, NULL, true),
    (v_city_id, 'قطاع المجمع', 'Al Mujamma Sector', 'sector-al-mujamma', NULL, NULL, 22,
      'locality', 'imported_unverified', v_source_name, v_source_url, NULL, true),
    (v_city_id, 'قطاع الروضة', 'Al Rawdah Sector', 'sector-al-rawdah', NULL, NULL, 23,
      'locality', 'imported_unverified', v_source_name, v_source_url, NULL, true),
    (v_city_id, 'قطاع الشركة', 'Al Shareka Sector', 'sector-al-shareka', NULL, NULL, 24,
      'locality', 'imported_unverified', v_source_name, v_source_url, NULL, true),
    (v_city_id, 'قطاع جو النسيم', 'Jaw Al Naseem Sector', 'sector-jaw-al-naseem', NULL, NULL, 25,
      'locality', 'imported_unverified', v_source_name, v_source_url, NULL, true)
  ON CONFLICT (city_id, slug) DO NOTHING;
END
$migration$;
