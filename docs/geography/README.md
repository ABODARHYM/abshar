# Marib City Place Registry (Draft)

This folder contains a **non-production draft registry** of place names supplied by the project owner. It is a controlled inventory for validation, not a verified GIS dataset.

## Contents

- `marib-place-registry.draft.json`: 10 streets, 13 neighborhood/locality candidates, and 5 landmarks. The candidate set includes Jaw Al Naseem (2022 report) and Al-Shabwani wa al-Maghawir (2025 field-observation study); the latter is a combined label pending disambiguation.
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

## New field-observation and OSM findings

A peer-reviewed Marib urban study (DOI: 10.1016/j.jum.2026.100566; accepted 24 July 2026) reports structured field observations conducted in seven neighborhoods between October and November 2025. It names Al-Rawda, Al-Sharika, Al-Shabwani wa al-Maghawir, Al-Jufaynah, Al-Matar, Al-Majma, and Al-Mil. This materially strengthens name-level corroboration for several user-provided candidates, but it does not publish neighborhood polygons. The combined label Al-Shabwani wa al-Maghawir must be disambiguated before it is split or used operationally.

The Paintmaps Marib City sample page exposes a discovery bounding box (15.351578, 45.226292, 15.479063, 45.381451), a list of OSM-derived place-name/point leads, and a suggested Overpass boundary query. The box is only a search envelope and must not be treated as the official city boundary. Selected point leads for Al-Khusayf, Al-Jufaynah, and Al-Faww are stored in the JSON under `osmCandidatePoint`, separate from verified `coordinates`; they must not be used for routing, distance calculation, or delivery activation.

A reproducible Overpass query is included as `marib-city-candidate-extract.overpassql`. It requests named highway ways, place features, and administrative-boundary relations in the discovery envelope. **It has not yet been executed or independently validated.** A WFP/GeoNode Yemen-wide streets-and-pathways dataset also exists and is OSM-derived, but its WFS download endpoints returned a gateway error during this check; it is a fallback source, not yet acquired.

## Executed OSM extraction results (2026-12-02)

The reproducible Overpass extraction workflow completed successfully (GitHub Actions run 46815706578). Snapshot timestamp: 2026-12-02T05:15:42Z; endpoint: `https://overpass-api.de/api/interpreter`.

- 128 raw OSM elements returned in the Marib City discovery envelope.
- 38 named highway-way features exported as candidate road centerlines.
- 86 named place point features exported.
- 4 administrative/place relations preserved in the raw response.
- GeoJSON output validation passed. The GIS validation package separately clips road centerlines to the discovery envelope; this is a display/analysis clip only, not a city boundary.
- Five user-provided locality names have direct Arabic-name candidate point matches: الفاو (OSM node 5340564748, place=village), الخسيف (1226953534, village), الجفينة (6936989126, hamlet), حاجبة (1226953258, farm), and حصون الأشراف (1217718290, locality). These are point candidates only; Hajbah's OSM classification is farm, not a neighborhood.
- The named OSM route `طريق صنعاء خولان مأرب` is a corridor candidate for the wider Sana'a connection, not a verified match to the precise urban شارع صنعاء.
- OSM `الطريق الدائري لمأرب` features are in the northern portion of the discovery envelope and are **not** accepted as شارع الأربعين / the southern ring road.
- No exact OSM name match was found for streets 3–10 in the current extract. This is not proof those streets do not exist; they may be unnamed, differently named, or mapped outside this envelope.

OSM relation 9869990 provides a valid polygon for **مديرية مدينة مأرب** (admin_level=6; source tag GNS). It is an administrative district context polygon only. It must not be used as the urban built-up boundary, a neighborhood polygon, or a delivery-zone polygon.

The executed GIS outputs (raw OSM JSON, roads GeoJSON, place-points GeoJSON, administrative-district GeoJSON, and match/validation report) are bundled as a downloadable run artifact for 30 days. Preserve ODbL attribution to OpenStreetMap contributors and comply with share-alike requirements.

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
4. Execute the Overpass query, preserve raw OSM IDs/tags/licence metadata, clip only for analysis (not to infer official limits), and manually match candidate street names and centerlines.
5. Verify landmark coordinates and current names from authoritative or institutional sources.
6. Build a reviewed import file, validate uniqueness and hierarchy, then test on Staging only.
7. Enable delivery zones and pricing only after separate operational approval and complete coverage/pricing validation.


## Administrative reference (draft, not importable)

- `marib-admin-codab-reference.draft.json` records the Marib governorate P-code `YE26` and the Marib City administrative-district P-code `YE2612`, alongside the 14 district-code references under Marib.
- The primary dataset is UN OCHA / Yemen CSO COD-AB (Admin 1: 22 governorates; Admin 2: 335 districts; source dataset dates recorded in the draft). OCHA P-code guidance explains that P-codes uniquely identify administrative units.
- The P-code/name cross-reference is independently cross-checked against the Open Admin Data Yemen index and humanitarian reporting that uses `YE2612` for Marib City. It remains a candidate until the original OCHA GeoJSON/Shapefile resource is downloaded and the codes are matched directly in that source.
- No boundary, centroid, city urban edge, neighborhood geometry, or delivery polygon is included. The Marib City administrative district must never be treated as the built-up city boundary or a delivery zone.
- The registry validator checks the code hierarchy, uniqueness, pending status, null geometry, and non-importable flag. No database write or Production activation is part of this documentation change.


## User-described street, locality, and landmark relationships

The draft registry now stores a separate `relationshipRegistry` based only on the owner's supplied descriptions. It records:
- Sana'a Street's described connection with Al-Majma, the western/southern and northern neighborhood contexts, and the eastern markets behind the airport.
- The described route order from 40th Street through Governorate Street and Sirwah Street to the northern entrance (Al-Mail).
- The stated intersections of Governorate Street and Sirwah Street with Sana'a Street.
- Airport Street's stated proximity to the Al-Matar locality.
- The Military Hospital's stated landmark role in Al-Majma.
- The reported commercial activity on 26 September Street.

These are **textual relationships only**. They do not assert centerlines, intersections as GIS coordinates, street connectivity, travel directions, polygons, or routable paths. No road geometry or neighborhood boundary is inferred from the descriptions. All links remain non-routable and all locality candidates remain disabled pending independent GIS/field verification.


## Marib user-list to OSM match audit (2026-12-04)

A reproducible audit of the archived 2026-12-02 Overpass candidate artifact is documented in [MARIB-LOCALITY-ROAD-MATCH-AUDIT-20261204.md](./MARIB-LOCALITY-ROAD-MATCH-AUDIT-20261204.md). It found five name matches among the eleven user-listed localities, but all five are OSM point objects (not neighborhood polygons). The extract did not provide exact name matches for the ten user-listed street labels; similarly named Sana'a-route and ring-road line segments remain candidates only.

The audit also records the UN-Habitat Marib Urban Profile / GALSUP masterplan as a historical planning reference. The report states that its neighborhood names were identified by a GALSUP representative, warns that names can conflict, and notes that masterplan roads projected on Al Jufaineh camp had become irrelevant to rapid development. Do not treat this historical scanned map as a current digital delivery boundary layer.

No service-area polygon, routable road network, delivery activation, pricing change, or database write is approved by this audit.


## Field capture template

The blank [Marib field capture template](./marib-field-capture-template.draft.json) contains exactly the owner's ten streets, eleven localities, and five landmarks. The [field capture guide](./MARIB-FIELD-CAPTURE-GUIDE.md) specifies the evidence and geometry requirements. The template contains no geometry and explicitly prohibits routing or delivery activation. Locality polygons, road centerlines, and landmark points must be collected and verified separately.
