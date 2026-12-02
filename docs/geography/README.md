# Marib City Place Registry (Draft)

This folder contains a **non-production draft registry** of place names supplied by the project owner. It is a controlled inventory for validation, not a verified GIS dataset.

## Contents

- `marib-place-registry.draft.json`: 10 streets, 12 neighborhood/locality candidates, and 5 landmarks (the twelfth candidate, Jaw Al Naseem, was discovered in the 2022 institutional report).
- Names, descriptions, and source notes are preserved from the user-provided inventory dated 2026-12-02.
- The registry now records independent corroboration for several area/sector names and parts of the main road network, while preserving unresolved classification and geometry questions.

## Source-based findings

| Candidate / name | Independent evidence found | What it supports | What it does not prove |
|---|---|---|---|
| المجمع (Almojmaa) | Executive Unit for IDPs report (Jan–Jun 2022); reported Marib City Awqaf circular (25 May 2026) | Name appears as a Marib City area and a service sector | Legal neighborhood boundary or delivery polygon |
| الروضة (Alrawda) | Executive Unit report (2022); reported Awqaf circular (2026) | Area and service-sector name | That it is identical to the old disabled delivery-zone row |
| المطار (Almatar) | Executive Unit report (2022); reported Awqaf circular (2026) | City area and service sector | Exact geometry or street alignment |
| حي الشركة (Alshareka) | Executive Unit report (2022); reported Awqaf circular (2026) | Candidate match between Alshareka / الشركة | That all spellings denote exactly the same boundary |
| جفينة (Aljufainah) | Executive Unit report (2022); reported Awqaf circular (2026); OSM place node surfaced by Mapcarta | Strong name-level corroboration and one mapped hamlet point | A neighborhood polygon; the OSM point is not a boundary |
| جو النسيم (Jaw Al Naseem) | Executive Unit report (Jan–Jun 2022) | Listed as one of six Marib City areas | Current status, precise extent, and present-day neighborhood count |
| الميل | Reported Awqaf circular (2026) | A named sub-place (أبو ناب/الميل) within قطاع الروضة | A standalone neighborhood |
| الخسيف | Reported Awqaf circular (2026); OSM-derived map index | Name appears in rural-sector context and as a mapped place candidate | Inclusion in the central urban service area |
| الفاو | Executive Unit report (2022); reported Awqaf circular (2026) | Name appears as a southern-outskirts sector and in rural-sector context | That it is a central Marib City neighborhood |

The Executive Unit report lists six Marib City areas: Aljufainah, Almatar, Almojmaa, Alrawda, Alshareka, and Jaw Al Naseem. Jaw Al Naseem was therefore added as a separately sourced candidate (not user-provided); the report's 12 neighborhoods and 8 camps are historical 2022 counts only. It also places Al Faw among the southern city-outskirts sectors. These are humanitarian/operational classifications from 2022, not a current municipal cadastral register.

The 25 May 2026 Awqaf item is a news report relaying an official circular from the Marib City Awqaf and Guidance Office. It groups prayer locations into service sectors (المجمع، الروضة، المطار والشركة، الجفينة، الريف). This is useful evidence of current local service-sector usage, but service sectors must not be mistaken for legal neighborhood boundaries.

The following user-provided names remain unresolved against a reliable exact-name source: صحن الجن، حاجبة، حصون الأشراف. Similar-sounding names must not be silently merged.

## Road-name corroboration

- The Marib Governorate website reported expansion and paving of a Sana'a Street segment from the southern city entrance to the Sirwah Street intersection in February 2021.
- Saba News reported works on 40th Street / the southern-western ring-road corridor in July 2019.
- A 2017 local roads report lists Sirwah Street, 40th Street and numbered airport streets among Marib road projects.
- A business contact page gives a Marib address on 26th September Street; this is supporting evidence of the name's use, not an official road registry.
- The exact centerlines and full continuity of these roads are still unverified. The names Aden Street, Governorate Street, Al-Arsh Street and Sahn Al-Watan Road still need stronger independent confirmation.

## Important constraints

- No coordinates, street lines, neighborhood polygons, or delivery coverage geometries are asserted.
- OCHA COD-AB is suitable for governorate/district administrative boundaries, not internal Marib neighborhoods.
- UN-Habitat's 2021 profile and reproduced masterplan are historical planning references; the map is not a current digital GIS boundary layer.
- OpenStreetMap and third-party OSM-derived place lists are candidate matching sources; every match requires local review and attribution.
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
