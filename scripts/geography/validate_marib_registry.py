#!/usr/bin/env python3
"""Deterministic safety checks for the Marib draft geography registry."""
import json
from pathlib import Path

PATH = Path("docs/geography/marib-place-registry.draft.json")
data = json.loads(PATH.read_text(encoding="utf-8"))

def require(condition, message):
    if not condition:
        raise SystemExit(f"VALIDATION FAILED: {message}")

sources = data.get("sourceCatalog", [])
records = data.get("records", [])
findings = data.get("sourceFindings", [])
source_ids = [item.get("id") for item in sources]
record_ids = [item.get("id") for item in records]
finding_ids = [item.get("id") for item in findings]

require(data.get("schemaVersion") == 1, "unsupported schemaVersion")
require(data.get("country") == "YE", "country must remain Yemen (YE)")
require(len(source_ids) == len(set(source_ids)), "duplicate source IDs")
require(len(record_ids) == len(set(record_ids)), "duplicate record IDs")
require(len(finding_ids) == len(set(finding_ids)), "duplicate finding IDs")
require(data.get("city", {}).get("boundary") is None, "draft city boundary must not be asserted")
require(data.get("geometryPolicy", {}).get("deliveryActivation") == "prohibited_until_source_and_geometry_are_verified",
        "delivery activation policy was weakened")

source_set = set(source_ids)
record_set = set(record_ids)
for record in records:
    rid = record.get("id", "<missing-id>")
    require(record.get("nameAr"), f"{rid}: Arabic name is required")
    refs = record.get("sourceIds", [])
    require(bool(refs), f"{rid}: at least one source reference is required")
    require(set(refs) <= source_set, f"{rid}: unknown source reference")
    require(record.get("verificationStatus") == "pending_independent_verification",
            f"{rid}: draft record unexpectedly marked verified")
    require(record.get("coordinates") is None, f"{rid}: unverified coordinates must remain null")
    require(record.get("geometry") is None, f"{rid}: unverified geometry must remain null")
    if record.get("entityType") == "delivery_locality_candidate":
        require(record.get("boundary") is None, f"{rid}: unverified locality boundary must remain null")
        require(record.get("deliveryEnabled") is False, f"{rid}: candidate locality must remain disabled")
    point = record.get("osmCandidatePoint")
    if point is not None:
        require(point.get("status") == "candidate_point_only_not_boundary",
                f"{rid}: OSM point must remain explicitly candidate-only")
        require(point.get("sourceId") in refs and point.get("sourceId") in source_set,
                f"{rid}: OSM point source provenance is missing")
        lat, lon = point.get("latitude"), point.get("longitude")
        require(isinstance(lat, (int, float)) and -90 <= lat <= 90, f"{rid}: invalid candidate latitude")
        require(isinstance(lon, (int, float)) and -180 <= lon <= 180, f"{rid}: invalid candidate longitude")

for finding in findings:
    require(set(finding.get("sourceIds", [])) <= source_set,
            f"{finding.get('id')}: unknown source reference")
    require(set(finding.get("recordIds", [])) <= record_set,
            f"{finding.get('id')}: unknown record reference")

require(len(records) > 0 and len(sources) > 0, "registry must not be empty")
print("Marib geography registry validation: PASS")
print(f"sources={len(sources)} records={len(records)} findings={len(findings)}")
print(f"streets={sum(r.get('entityType') == 'street' for r in records)} "
      f"locality_candidates={sum(r.get('entityType') == 'delivery_locality_candidate' for r in records)} "
      f"landmarks={sum(r.get('entityType') == 'landmark' for r in records)}")
print(f"osm_candidate_points={sum(bool(r.get('osmCandidatePoint')) for r in records)}")
print("safety=all candidate records unverified; no locality enabled; no unverified geometry promoted")
