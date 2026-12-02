#!/usr/bin/env python3
"""Extract candidate OSM roads and place features for Marib City.
Discovery envelope only. Does not infer municipal or delivery-zone boundaries.
"""
import json, os, sys, time, urllib.parse, urllib.request, urllib.error
from datetime import datetime, timezone

BBOX = (15.351578, 45.226292, 15.479063, 45.381451)  # south,west,north,east
S,W,N,E = BBOX
QUERY = f"""[out:json][timeout:180];
(
 way["highway"]["name"]({S},{W},{N},{E});
 way["highway"]["name:ar"]({S},{W},{N},{E});
 node["place"]["name"]({S},{W},{N},{E});
 way["place"]["name"]({S},{W},{N},{E});
 relation["place"]["name"]({S},{W},{N},{E});
 relation["boundary"="administrative"]["name"]({S},{W},{N},{E});
);
out body geom;"""
ENDPOINTS = [
 "https://overpass-api.de/api/interpreter",
 "https://overpass.kumi.systems/api/interpreter",
 "https://overpass.private.coffee/api/interpreter",
]
HEADERS = {"User-Agent":"ABSHER-BI-Marib-Geography-Research/1.0 (OpenStreetMap attribution; contact via repository)"}

def fetch():
    data = urllib.parse.urlencode({"data": QUERY}).encode()
    errors=[]
    for endpoint in ENDPOINTS:
        for attempt in range(3):
            try:
                req=urllib.request.Request(endpoint, data=data, headers={**HEADERS,"Content-Type":"application/x-www-form-urlencoded"})
                with urllib.request.urlopen(req, timeout=240) as response:
                    payload=response.read()
                parsed=json.loads(payload)
                if "elements" not in parsed: raise ValueError("Overpass response missing elements")
                return parsed, endpoint
            except Exception as exc:
                errors.append(f"{endpoint} attempt {attempt+1}: {type(exc).__name__}: {exc}")
                time.sleep(3*(attempt+1))
    raise RuntimeError("All Overpass endpoints failed: " + " | ".join(errors))

def props(el):
    tags=el.get("tags",{})
    return {"osm_type":el.get("type"),"osm_id":el.get("id"),"osm_version":el.get("version"),
            "tags":tags,"name":tags.get("name") or tags.get("name:ar") or tags.get("name:en"),
            "name_ar":tags.get("name:ar"),"name_en":tags.get("name:en"),
            "highway":tags.get("highway"),"place":tags.get("place"),
            "source":"OpenStreetMap contributors","license":"ODbL-1.0"}

def make_feature(el):
    typ=el.get("type"); tags=el.get("tags",{})
    if typ=="node" and "lat" in el and "lon" in el:
        geom={"type":"Point","coordinates":[el["lon"],el["lat"]]}
    elif typ=="way":
        pts=el.get("geometry") or []
        coords=[[p["lon"],p["lat"]] for p in pts if "lon" in p and "lat" in p]
        if len(coords)<2: return None
        if tags.get("place") and len(coords)>=4 and coords[0]==coords[-1]:
            geom={"type":"Polygon","coordinates":[coords]}
        else: geom={"type":"LineString","coordinates":coords}
    else:
        return None
    return {"type":"Feature","id":f"osm-{typ}-{el.get('id')}","properties":props(el),"geometry":geom}

def main():
    raw, endpoint=fetch()
    os.makedirs("output",exist_ok=True)
    with open("output/marib-overpass-raw.json","w",encoding="utf-8") as f: json.dump(raw,f,ensure_ascii=False,separators=(",",":"))
    roads=[]; places=[]; boundary_relations=[]
    for el in raw["elements"]:
        tags=el.get("tags",{})
        feat=make_feature(el)
        if feat is None:
            if el.get("type")=="relation" and (tags.get("boundary")=="administrative" or tags.get("place")):
                boundary_relations.append({"type":"relation","id":el.get("id"),"tags":tags,"members":el.get("members",[])})
            continue
        if tags.get("highway") and (tags.get("name") or tags.get("name:ar")):
            roads.append(feat)
        if tags.get("place") and (tags.get("name") or tags.get("name:ar") or tags.get("name:en")):
            places.append(feat)
    def fc(features):
        return {"type":"FeatureCollection","name":"Marib City OSM candidate extraction","source":"OpenStreetMap contributors","license":"ODbL-1.0","bbox_search_only":[W,S,E,N],"features":features}
    with open("output/marib-city-candidate-roads.geojson","w",encoding="utf-8") as f: json.dump(fc(roads),f,ensure_ascii=False,separators=(",",":"))
    with open("output/marib-city-candidate-places.geojson","w",encoding="utf-8") as f: json.dump(fc(places),f,ensure_ascii=False,separators=(",",":"))
    report={"extracted_at_utc":datetime.now(timezone.utc).isoformat(),"overpass_endpoint":endpoint,
      "query_bbox_south_west_north_east":list(BBOX),"bbox_is_search_envelope_only":True,
      "raw_element_count":len(raw["elements"]),"named_highway_features":len(roads),
      "named_place_features":len(places),"boundary_or_place_relations_preserved_raw":len(boundary_relations),
      "relation_records":boundary_relations,"road_name_samples":[x["properties"] for x in roads[:100]],
      "place_name_samples":[x["properties"] for x in places[:100]],
      "limitations":["OSM coverage is volunteer-mapped and may be incomplete.","No city/neighborhood legal boundaries are inferred.",
       "Features are candidates only; local name/route validation is required before production use.",
       "OSM-derived data must retain ODbL attribution and share-alike obligations."]}
    with open("output/marib-osm-extraction-report.json","w",encoding="utf-8") as f: json.dump(report,f,ensure_ascii=False,indent=2)
    print(json.dumps({k:report[k] for k in ["extracted_at_utc","overpass_endpoint","raw_element_count","named_highway_features","named_place_features","boundary_or_place_relations_preserved_raw"]},ensure_ascii=False))
    if not roads and not places: raise RuntimeError("Overpass returned no usable named road/place features")

if __name__=="__main__": main()
