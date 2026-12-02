# Marib City Place Registry (Draft)

This folder contains a **non-production draft registry** of place names supplied by the project owner. It is a controlled inventory for validation, not a verified GIS dataset.

## Contents

- `marib-place-registry.draft.json`: 10 streets, 11 neighborhood/locality candidates, and 5 landmarks.
- Names, descriptions, and source notes are preserved from the user-provided inventory dated 2026-12-02.

## Important constraints

- No coordinates, street lines, neighborhood polygons, or delivery coverage geometries are asserted.
- OCHA COD-AB is suitable for governorate/district administrative boundaries, not internal Marib neighborhoods.
- UN-Habitat's 2021 profile and reproduced masterplan are historical planning references; the map is not a current digital GIS boundary layer.
- OpenStreetMap is a candidate road-matching source; every match requires local review and attribution.
- The records must not be seeded directly into Production or activated as delivery zones.
- The six legacy unverified delivery zones remain separate and disabled; do not reuse their IDs for these candidate names.
- No delivery prices or distance-tier amounts are included.

## Validation sequence

1. Match the governorate and administrative district using OCHA COD-AB.
2. Obtain/verify current locality names and boundaries with GALSUP or a current municipal source and local field confirmation.
3. Match street names to OSM geometry and verify spelling/alignment locally.
4. Verify landmark coordinates and current names from authoritative or institutional sources.
5. Build a reviewed import file, validate uniqueness and hierarchy, then test on Staging only.
6. Enable delivery zones and pricing only after separate operational approval and complete coverage/pricing validation.
