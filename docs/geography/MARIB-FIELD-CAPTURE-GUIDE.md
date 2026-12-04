# Marib field GIS capture guide

This guide accompanies `marib-field-capture-template.draft.json`. It is a collection template, not an approved map and not an instruction to activate delivery zones.

## What must be collected

- **11 localities:** one closed Polygon or MultiPolygon per real service locality, following an authoritative municipal/GALSUP boundary or a locally confirmed perimeter.
- **10 streets:** the full vehicle-accessible road centerline as LineString/MultiLineString, including connected segments and known one-way/access restrictions.
- **5 landmarks:** one Point per facility/site, used as a reference or pickup/drop-off landmark, not as a delivery boundary.

The template intentionally contains 26 records and no coordinates or geometry. Do not replace a missing boundary with a centroid, point buffer, arbitrary radius, district polygon, or guessed neighborhood outline.

## Evidence to attach to each capture

1. Source title and publisher/authority.
2. Original URL or the name/date of the field survey.
3. Licence and attribution terms for reusable GIS data.
4. Capture timestamp in UTC.
5. Capture method: official GIS, georeferenced official plan, or field GPS trace.
6. Verification status and short notes describing what was checked.

For locality polygons, confirm the perimeter with the municipality/GALSUP or a knowledgeable local verifier. For street centerlines, confirm road continuity, junctions, directionality, and vehicle access. A street name match by itself is not sufficient.

## Coordinate and geometry requirements

- GeoJSON coordinates must use WGS84 longitude/latitude order (EPSG:4326 / OGC:CRS84).
- Locality polygons must be closed rings and valid Polygon/MultiPolygon geometry.
- Road geometry must be connected LineString/MultiLineString data, not a list of approximate waypoints.
- Landmarks must be Point geometry.
- Keep raw source geometry and normalized application geometry traceable to the source object IDs.
- Record OSM attribution and ODbL licence when OSM geometry is used.

## Activation gate

A locality stays disabled until its polygon is source-verified, field-verified, and passes geometry validity and overlap checks. A road stays non-routable until its centerline is checked for connectivity and vehicle access. The system must not calculate operational delivery distances from the current search-envelope extract or from isolated place points.

Delivery distance bands and fees have not been finalized in this GIS task. Any city- and locality-specific distance tiers and their fees must be defined and approved separately before operational pricing is enabled. This capture task does not change prices or activate zones.
