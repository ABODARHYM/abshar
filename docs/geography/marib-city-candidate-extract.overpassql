/*
 * ABSHER BI — Marib City candidate OSM extraction
 * Source discovery envelope only; NOT an authoritative municipal boundary.
 * BBOX order: south, west, north, east (WGS84).
 * Derived from Paintmaps Marib City sample page:
 * https://tools.paintmaps.com/map-cropping/YE/4-1091925221/samples
 *
 * Run at https://overpass-turbo.eu/
 * Export as GeoJSON. Review tags, names, feature types and geometry before use.
 * OSM data is licensed under ODbL; attribute OpenStreetMap contributors.
 */
[out:json][timeout:90];
(
  way["highway"]["name"](15.351578,45.226292,15.479063,45.381451);
  way["highway"]["name:ar"](15.351578,45.226292,15.479063,45.381451);
  node["place"]["name"](15.351578,45.226292,15.479063,45.381451);
  way["place"]["name"](15.351578,45.226292,15.479063,45.381451);
  relation["place"]["name"](15.351578,45.226292,15.479063,45.381451);
  relation["boundary"="administrative"](15.351578,45.226292,15.479063,45.381451);
);
out body geom;
