# OCHA Yemen COD-AB source acquisition

The primary source for administrative boundaries is the UN OCHA / Yemen CSO COD-AB dataset on HDX:

- Dataset: https://data.humdata.org/dataset/cod-ab-yem
- HDX CKAN metadata API: https://data.humdata.org/api/3/action/package_show?id=cod-ab-yem
- OCHA COD FAQ: https://knowledge.base.unocha.org/wiki/spaces/imtoolbox/pages/2493153411/COD+FAQ
- OCHA COD-AB distribution guidance: https://knowledge.base.unocha.org/wiki/spaces/imtoolbox/pages/2557378679

OCHA describes HDX datasets as collections of individual resources. Resource records contain the actual file or live-service URL; therefore, do not guess a filename or construct a download URL from a third-party mirror.

## Safe acquisition

From the repository root, run:

```sh
python scripts/geography/acquire_ocha_codab_hdx.py
```

The script queries the HDX CKAN `package_show` endpoint, lists the resource metadata, prefers a GeoJSON resource and then a Shapefile ZIP, downloads one selected resource, and writes a provenance sidecar containing the exact resource URL, retrieval time, byte count, and SHA-256.

If resource selection needs to be explicit, copy the resource ID printed by the script and run:

```sh
python scripts/geography/acquire_ocha_codab_hdx.py --resource-id RESOURCE_ID
```

The default output directory is `output/ocha-codab-source/`. Existing files are never overwritten. The default download limit is 100 MiB; adjust only after inspecting the HDX resource list:

```sh
python scripts/geography/acquire_ocha_codab_hdx.py --max-mb 200
```

## Required review after download

1. Confirm the dataset title, publisher, resource format, license, and resource URL in the provenance sidecar.
2. Verify the downloaded file opens and determine its CRS and geometry types.
3. Inspect the actual attribute schema; identify the admin-level name and P-code fields rather than assuming field names.
4. Match the Marib governorate code `YE26` and the candidate Marib City district code `YE2612` directly in the original OCHA resource.
5. Check polygon validity and the administrative parent-child relationship. Record evidence and any discrepancy.
6. Only after direct verification, update the draft registry and validator in a separate reviewed change.

## Safety boundary

The script only acquires a source artifact. It does not extract or transform geometry, update the draft JSON, seed any database, run migrations, or activate delivery zones. The Marib City administrative-district polygon is administrative context only; it is not the built-up urban boundary or delivery coverage. Do not promote the draft records to verified based solely on a successful download or checksum.
