#!/usr/bin/env python3
"""Acquire the original Yemen OCHA COD-AB resource from HDX for manual verification.

This script downloads a source artifact and records provenance + SHA-256 only.
It does not extract geometry, edit the draft registry, seed a database, or enable zones.
"""
import argparse
import hashlib
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DATASET_ID = "cod-ab-yem"
API_URL = "https://data.humdata.org/api/3/action/package_show"
USER_AGENT = "ABSHER-BI-CODAB-Acquisition/1.0 (source verification; no automated import)"
MAX_BYTES = 100 * 1024 * 1024


def request_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=45) as response:
        return json.loads(response.read().decode("utf-8"))


def safe_name(value):
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", value or "ocha-codab-resource").strip("._")
    return name[:140] or "ocha-codab-resource"


def classify(resource):
    fmt = str(resource.get("format") or "").lower()
    name = str(resource.get("name") or resource.get("description") or "").lower()
    url = str(resource.get("url") or "").lower()
    text = " ".join((fmt, name, url))
    if "geojson" in text or ".geojson" in text:
        return 0
    if "shapefile" in text or ".shp" in text or ".zip" in text:
        return 1
    if "geodatabase" in text or "filegdb" in text or ".gdb" in text:
        return 2
    return 9


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--resource-id", help="Select an exact HDX resource ID; otherwise prefer GeoJSON then Shapefile ZIP.")
    parser.add_argument("--output-dir", default="output/ocha-codab-source", help="Destination directory (default: output/ocha-codab-source)")
    parser.add_argument("--max-mb", type=int, default=100, help="Maximum download size in MiB (default: 100)")
    args = parser.parse_args()
    if args.max_mb < 1 or args.max_mb > 500:
        parser.error("--max-mb must be between 1 and 500")

    api_url = API_URL + "?" + urllib.parse.urlencode({"id": DATASET_ID})
    payload = request_json(api_url)
    if payload.get("success") is not True or not isinstance(payload.get("result"), dict):
        raise RuntimeError("HDX package_show did not return a successful dataset result")
    dataset = payload["result"]
    title = str(dataset.get("title") or "")
    resources = dataset.get("resources") or []
    if not resources:
        raise RuntimeError("HDX dataset has no listed resources")

    print("DATASET_ID=" + DATASET_ID)
    print("DATASET_TITLE=" + title)
    print("LICENSE=" + str(dataset.get("license_title") or dataset.get("license_id") or "NOT_STATED"))
    print("RESOURCES:")
    for resource in resources:
        print(json.dumps({
            "id": resource.get("id"), "name": resource.get("name"),
            "format": resource.get("format"), "url": resource.get("url"),
            "size": resource.get("size"), "last_modified": resource.get("last_modified")
        }, ensure_ascii=False))

    if args.resource_id:
        selected = [r for r in resources if str(r.get("id")) == args.resource_id]
        if len(selected) != 1:
            raise RuntimeError("The requested resource ID was not found exactly once")
        resource = selected[0]
    else:
        eligible = [r for r in resources if classify(r) < 9 and r.get("url")]
        if not eligible:
            raise RuntimeError("No GeoJSON, Shapefile, or geodatabase resource with a download URL was found")
        eligible.sort(key=lambda r: (classify(r), str(r.get("name") or "")))
        resource = eligible[0]

    source_url = resource.get("download_url") or resource.get("url")
    if not source_url or not str(source_url).startswith("https://"):
        raise RuntimeError("Selected resource does not provide a secure HTTPS download URL")
    advertised_size = resource.get("size")
    limit = args.max_mb * 1024 * 1024
    if isinstance(advertised_size, (int, float)) and advertised_size > limit:
        raise RuntimeError("Advertised resource size exceeds --max-mb; inspect resources and choose a smaller resource")

    out_dir = Path(args.output_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    original_name = resource.get("name") or source_url.rsplit("/", 1)[-1].split("?", 1)[0]
    filename = safe_name(original_name)
    if "." not in filename:
        fmt = str(resource.get("format") or "").lower()
        filename += ".geojson" if "geojson" in fmt else ".zip"
    destination = out_dir / filename
    if destination.exists():
        raise RuntimeError("Refusing to overwrite existing file: " + str(destination))

    req = urllib.request.Request(source_url, headers={"User-Agent": USER_AGENT})
    digest = hashlib.sha256()
    total = 0
    with urllib.request.urlopen(req, timeout=90) as response, destination.open("xb") as output:
        final_url = response.geturl()
        if not final_url.startswith("https://"):
            raise RuntimeError("Download redirected to a non-HTTPS URL")
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            total += len(chunk)
            if total > limit:
                raise RuntimeError("Downloaded resource exceeded --max-mb; partial file retained for inspection")
            digest.update(chunk)
            output.write(chunk)

    metadata = {
        "datasetId": DATASET_ID,
        "datasetTitle": title,
        "datasetUrl": "https://data.humdata.org/dataset/" + DATASET_ID,
        "datasetApiUrl": api_url,
        "publisher": dataset.get("organization", {}).get("title") if isinstance(dataset.get("organization"), dict) else None,
        "licenseTitle": dataset.get("license_title"),
        "licenseId": dataset.get("license_id"),
        "resourceId": resource.get("id"),
        "resourceName": resource.get("name"),
        "resourceFormat": resource.get("format"),
        "resourceUrl": source_url,
        "finalDownloadUrl": final_url,
        "retrievedAtUtc": datetime.now(timezone.utc).isoformat(),
        "file": str(destination),
        "bytes": total,
        "sha256": digest.hexdigest(),
        "verificationStatus": "downloaded_not_yet_content_verified",
        "safety": [
            "Source artifact only; not imported into the application or any database.",
            "Verify the dataset publisher, resource metadata, CRS, geometry validity, and YE26/YE2612 attributes before changing the draft registry.",
            "Administrative district geometry is not an urban boundary or delivery zone."
        ]
    }
    sidecar = destination.with_name(destination.name + ".provenance.json")
    if sidecar.exists():
        raise RuntimeError("Refusing to overwrite existing provenance file: " + str(sidecar))
    sidecar.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("DOWNLOAD_PATH=" + str(destination))
    print("PROVENANCE_PATH=" + str(sidecar))
    print("BYTES=" + str(total))
    print("SHA256=" + digest.hexdigest())
    print("STATUS=DOWNLOADED_NOT_CONTENT_VERIFIED")
    print("NO_DATABASE_WRITE=TRUE")


if __name__ == "__main__":
    try:
        main()
    except (urllib.error.URLError, TimeoutError, OSError, ValueError, RuntimeError) as exc:
        print("ERROR=" + str(exc), file=sys.stderr)
        sys.exit(1)
