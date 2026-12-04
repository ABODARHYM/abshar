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

# Administrative COD-AB reference remains a non-importable candidate until the
# original OCHA resource is downloaded, checksummed, and attribute-validated.
ADMIN_REFERENCE_PATH = Path("docs/geography/marib-admin-codab-reference.draft.json")
admin_reference = json.loads(ADMIN_REFERENCE_PATH.read_text(encoding="utf-8"))
admin_units = admin_reference.get("administrativeUnits", [])
admin_codes = [unit.get("pcode") for unit in admin_units]
require(admin_reference.get("countryCode") == "YE", "admin reference country must remain Yemen")
require(len(admin_codes) == len(set(admin_codes)), "duplicate administrative P-codes")
require(any(u.get("level") == 1 and u.get("pcode") == "YE26" for u in admin_units),
        "Marib governorate P-code YE26 is required")
marib_city = [u for u in admin_units if u.get("pcode") == "YE2612"]
require(len(marib_city) == 1, "Marib City district P-code YE2612 must occur exactly once")
require(marib_city[0].get("parentPcode") == "YE26", "Marib City must remain linked to Marib governorate")
require(len([u for u in admin_units if u.get("level") == 2]) == 14,
        "expected 14 Marib governorate district code references")
require(all(u.get("recordStatus") == "candidate_code_cross_reference_not_yet_matched_to_primary_resource"
            for u in admin_units), "admin units must not be promoted to verified")
geometry_policy = admin_reference.get("geometryPolicy", {})
require(geometry_policy.get("governorateBoundary") is None, "unverified governorate geometry must remain null")
require(geometry_policy.get("districtBoundary") is None, "unverified district geometry must remain null")
require(geometry_policy.get("centroids") is None, "unverified centroids must remain null")
require(geometry_policy.get("doNotInferUrbanBoundaryFromDistrict") is True,
        "district polygon must not be treated as urban boundary")
require(geometry_policy.get("doNotUseAdministrativeDistrictAsDeliveryZone") is True,
        "administrative district must not be used as delivery coverage")
require(admin_reference.get("importReadiness", {}).get("ready") is False,
        "admin reference must remain non-importable")
print(f"admin_reference_units={len(admin_units)} marib_governorate=YE26 marib_city_district=YE2612")


# Validate the non-geometric relationship registry.
relationship_registry = data.get("relationshipRegistry", {})
relationships = relationship_registry.get("relationships", [])
contexts = relationship_registry.get("describedContexts", [])
relationship_ids = [item.get("id") for item in relationships]
context_ids = [item.get("id") for item in contexts]
require(relationship_registry.get("schemaVersion") == 1, "relationship registry schemaVersion must be 1")
require(relationship_registry.get("status") == "draft_user_description_only",
        "relationships must remain draft user-description-only")
require(len(relationship_ids) == len(set(relationship_ids)), "duplicate relationship IDs")
require(len(context_ids) == len(set(context_ids)), "duplicate described-context IDs")
require(relationship_registry.get("evidencePolicy", {}).get("geometry") == "not_georeferenced",
        "user-described relationships must not be promoted to geometry")
require(relationship_registry.get("evidencePolicy", {}).get("routing") == "not_routable",
        "user-described relationships must not be used for routing")
require(relationship_registry.get("evidencePolicy", {}).get("deliveryActivation")
        == "prohibited_until_independent_geometry_and_field_verification",
        "relationship registry must prohibit delivery activation")
for relation in relationships:
    rid = relation.get("id", "<missing-id>")
    require(relation.get("fromRecordId") in record_set, f"{rid}: unknown fromRecordId")
    require(relation.get("toRecordId") in record_set, f"{rid}: unknown toRecordId")
    require(bool(relation.get("description")), f"{rid}: description is required")
    refs = relation.get("sourceIds", [])
    require(bool(refs) and set(refs) <= source_set, f"{rid}: source provenance is missing or unknown")
for context in contexts:
    cid = context.get("id", "<missing-id>")
    require(context.get("recordId") in record_set, f"{cid}: unknown recordId")
    require(bool(context.get("context")), f"{cid}: context is required")
    refs = context.get("sourceIds", [])
    require(bool(refs) and set(refs) <= source_set, f"{cid}: source provenance is missing or unknown")
print(f"relationship_links={len(relationships)} described_contexts={len(contexts)}")
print("relationship_safety=user-described links only; no geometry, routing, or delivery activation")


# Keep the archived OSM match audit explicit and non-operational.
osm_source_id = "OSM-OVERPASS-CANDIDATE-ARTIFACT-2026-12-02"
osm_source = next((item for item in sources if item.get("id") == osm_source_id), None)
require(osm_source is not None, "archived OSM candidate artifact source is required")
require(osm_source.get("license") == "ODbL-1.0", "OSM ODbL attribution metadata is required")
require(osm_source.get("artifactSha256") == "1d46ad4cc55dc1a0d1be6838e2583049b7a2ff2d56de58422f2471af31447957",
        "archived OSM artifact checksum changed")
require(osm_source.get("coverage", {}).get("note")
        == "Search envelope only, not a legal city boundary or delivery coverage.",
        "OSM search envelope must not be treated as a boundary")
osm_audit = next((item for item in findings if item.get("id") == "FINDING-USER-LIST-OSM-MATCH-AUDIT-2026-12-04"), None)
require(osm_audit is not None, "user-list OSM match audit finding is required")
require(osm_audit.get("status") == "partial_osm_name_matches_only_no_delivery_geometry_approved",
        "OSM match audit must remain non-operational")
require(osm_source_id in osm_audit.get("sourceIds", []), "OSM audit source provenance is required")
require(set(osm_audit.get("recordIds", [])) <= record_set, "OSM audit references unknown records")
print("osm_match_audit=PASS; candidate points and roads are not delivery geometry")


# Validate the blank field-capture template independently of the draft registry.
CAPTURE_TEMPLATE_PATH = Path("docs/geography/marib-field-capture-template.draft.json")
capture_template = json.loads(CAPTURE_TEMPLATE_PATH.read_text(encoding="utf-8"))
capture_records = capture_template.get("records", [])
expected_capture_ids = {
    r.get("id") for r in records
    if r.get("entityType") in {"street", "landmark"}
    or (r.get("entityType") == "delivery_locality_candidate"
        and r.get("id", "").startswith("MARIB-LOCALITY-")
        and int(r.get("id", "").rsplit("-", 1)[-1]) <= 11)
}
capture_ids = [item.get("recordId") for item in capture_records]
require(capture_template.get("schemaVersion") == 1, "unsupported field-capture template schema")
require(capture_template.get("status") == "blank_field_capture_template",
        "field-capture template must remain a blank draft")
require(set(capture_ids) == expected_capture_ids and len(capture_ids) == len(set(capture_ids)),
        "field-capture template must contain exactly the ten streets, eleven owner-listed localities, and five landmarks")
require(capture_template.get("safety", {}).get("deliveryActivationAllowed") is False,
        "field-capture template must not permit delivery activation")
require(capture_template.get("safety", {}).get("routingAllowed") is False,
        "field-capture template must not permit routing")
for item in capture_records:
    rid = item.get("recordId", "<missing-record-id>")
    require(item.get("geometry") is None, f"{rid}: capture template geometry must remain empty")
    require(item.get("captureStatus") == "not_captured", f"{rid}: template must remain uncaptured")
    require(item.get("verificationStatus") == "not_verified", f"{rid}: template must remain unverified")
    require(item.get("deliveryActivationAllowed") is False, f"{rid}: delivery activation must remain disabled")
print(f"field_capture_template=PASS records={len(capture_records)}")
