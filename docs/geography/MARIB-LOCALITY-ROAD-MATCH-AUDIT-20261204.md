# Marib user-list to OSM candidate match audit — 2026-12-04

## Purpose and scope

This audit compares the owner's exact list of ten streets and eleven localities against the archived OpenStreetMap Overpass candidate extract created on 2026-12-02. It is a name/tag discovery exercise only. It does not certify road identity, road connectivity, neighborhood boundaries, or delivery coverage.

Source artifact:
- Workflow run: https://github.com/ABODARHYM/abshar/actions/runs/46815706578
- Artifact: `marib-osm-candidate-gis` (artifact ID `15573900603`)
- SHA-256: `1d46ad4cc55dc1a0d1be6838e2583049b7a2ff2d56de58422f2471af31447957`
- Captured: 2026-12-02 05:15:42 UTC
- License: ODbL 1.0; attribution: © OpenStreetMap contributors
- Extract: 128 raw elements, 38 named highway ways, 86 named place points, 4 relations.
- Search envelope only: south 15.351578, west 45.226292, north 15.479063, east 45.381451. This rectangle is not a city boundary.

## Locality matching

Five of the eleven user-listed locality names have OSM name matches in this snapshot. Each is a point object, not a polygon:

| User locality | OSM object | OSM place tag | Match status |
|---|---:|---|---|
| حصون الأشراف | node 1217718290 | locality | Name match; point only |
| حاجبة | node 1226953258 | farm | Name match; point only |
| الخسيف | node 1226953534 | village | Name match; point only |
| الفاو | node 5340564748 | village | Name match; point only |
| جفينة / الجفينة | node 6936989126 | hamlet | Close spelling/name match; point only |

No exact place-name match was found in this snapshot for: المجمع، الروضة، المطار (خلف المطار)، حي شركة النفط، صحن الجن، الميل.

**Important:** OSM's `place=village/farm/hamlet/locality` tags describe mapped point features. They do not prove the named feature is a municipal neighborhood or define its perimeter. Do not turn these points into circles, buffers, or delivery polygons.

## Street matching

The extract contains:
- `طريق صنعاء خولان مأرب` and `طريق صنعاء - مارب` line segments. These are candidate corridors related to the Sana'a route, not a confirmed full centerline for the locally described شارع صنعاء.
- `الطريق الدائري لمأرب` line segments. These are candidate ring-road segments, not proof that they are identical to شارع الأربعين (الدائري الجنوبي).
- Other named lines include طريق الفاو - الخسيف، طريق الوادي - الخسيف، طريق حضرموت - مأرب، طريق سد مارب، طريق مأرب - عتق، شارع الخياطين.

No exact OSM name match was found for the ten street labels as supplied by the owner:
شارع صنعاء، شارع الأربعين، شارع المحافظة، شارع 26 سبتمبر، شارع صرواح، طريق صحن الوطن، طريق حي شركة النفط، شارع العرش، شارع المطار، شارع عدن.

This is not proof that the streets do not exist; it means the current extract does not provide a reliable exact-name match. The local road project sources already recorded in the registry remain useful textual corroboration, but do not supply full GIS centerlines.

## Independent urban-planning reference

The UN-Habitat *Marib Urban Profile* (March 2021) records that the neighborhood names shown in Figure 10 were identified by a GALSUP representative and that the boundaries followed masterplan divisions provided by GALSUP. The report itself warns that names may conflict with other sources. Figure 47 (page 58) reproduces a cadastral/planning street and land-use map studied in July 2020. Figure 48 (page 61) notes that masterplan roads projected on Al Jufaineh camp had become irrelevant to rapid urban development.

These are useful historical planning references, not current georeferenced delivery polygons. The source report is available at https://unhabitat.org/marib-urban-profile and the masterplan figure at https://unhabitat.org/sites/default/files/2021/04/210408_marib_small.pdf#page=58.

## Decisions and next validation gate

1. Preserve the user's eleven localities and ten street labels exactly as the authoritative service-area vocabulary.
2. Keep OSM node matches as candidate points with source IDs; do not assign them neighborhood boundaries.
3. Keep OSM road ways as candidate linework; confirm identity and connectivity against current local road conditions before routing use.
4. Obtain a current official/municipal GIS layer or georeferenced GALSUP masterplan, then cross-check it with recent OSM linework and local field confirmation.
5. Only after a polygon is independently verified may a locality be considered for delivery coverage. Road centerlines must be connected and routable before distance-based price calculation.
6. Do not change the previously approved distance-band fees, activate zones, or write to Staging/Production as part of this evidence audit.

## Reproducibility

The archived artifact is temporary and expires 2027-01-01. Refresh the OSM extraction before operational use and record a new retrieval timestamp, artifact checksum, source attribution, and feature counts. Do not use the current search-envelope bbox as a service boundary.
