#!/usr/bin/env python3
"""
Build the offline Philippines search, geocoding, and reverse-geocoding SQLite database
(`ph_search.sqlite`) directly from Geofabrik's `philippines-latest.osm.pbf`.

Features:
- Two-pass extraction using `pyosmium` + `shapely.STRtree` build-time spatial joins.
- Stamps every POI, address, place, and named road with its containing
  Barangay (admin_level=10), City/Municipality (admin_level=8),
  Province (admin_level=5), and Region (admin_level=4).
- Populates FTS5 (`unicode61 remove_diacritics 2`) + R*Tree spatial indexes for:
  - Fast prefix autocomplete & BM25 + importance ranking (`places_fts`)
  - Bounding-box / nearby category queries (`places_rtree`)
  - Offline tap-to-reverse-geocode (`roads_rtree`, `places_rtree`, `barangays_rtree`)
- Enriches `alt_names` with Philippines-specific abbreviations, Tagalog synonyms,
  and local landmark aliases (QC, BGC, EDSA, NCR, Brgy, Sta., Sto., SM, PITX, etc.).

Usage:
  python build_search_db.py \
    --input philippines-latest.osm.pbf \
    --output output/ph_search.sqlite \
    --gzip
"""

from __future__ import annotations

import argparse
import datetime as dt
import gzip
import hashlib
import os
import re
import shutil
import sqlite3
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

import osmium
from shapely import wkb as shapely_wkb
from shapely.geometry import Point
from shapely.strtree import STRtree

# ---------------------------------------------------------------------------
# Philippines-specific normalization, alias enrichment, and category mapping
# ---------------------------------------------------------------------------

PH_TOKEN_ALIASES: Dict[str, List[str]] = {
    "quezon city": ["QC", "Kyusi"],
    "bonifacio global city": ["BGC", "Global City", "Fort Bonifacio", "The Fort"],
    "fort bonifacio": ["BGC", "Bonifacio Global City"],
    "epifanio de los santos avenue": ["EDSA"],
    "circumferential road 5": ["C5", "C-5"],
    "circumferential road 4": ["C4", "EDSA"],
    "circumferential road 3": ["C3", "C-3"],
    "north luzon expressway": ["NLEX"],
    "south luzon expressway": ["SLEX"],
    "subic-clark-tarlac expressway": ["SCTEX"],
    "tarlac-pangasinan-la union expressway": ["TPLEX"],
    "cavite-laguna expressway": ["CALAX"],
    "manila-cavite expressway": ["CAVITEX"],
    "cebu-cordova link expressway": ["CCLEX"],
    "metro manila skyway": ["Skyway"],
    "national capital region": ["NCR", "Metro Manila"],
    "metro manila": ["NCR", "National Capital Region"],
    "paranaque integrated terminal exchange": ["PITX"],
    "ninoy aquino international airport": ["NAIA", "MNL"],
    "mactan-cebu international airport": ["MCIA", "CEB"],
    "clark international airport": ["CRK"],
    "university of the philippines": ["UP"],
    "ateneo de manila university": ["ADMU", "Ateneo"],
    "de la salle university": ["DLSU", "La Salle"],
    "university of santo tomas": ["UST"],
    "makati central business district": ["Makati CBD"],
    "ortigas center": ["Ortigas"],
    "sm mall of asia": ["MOA", "SM MOA"],
    "mall of asia": ["MOA", "SM MOA"],
    "sm megamall": ["Megamall"],
    "sm north edsa": ["SM North"],
    "tri-noma": ["Trinoma"],
    "trinoma": ["TriNoma"],
    "barangay": ["Brgy", "Bgry"],
    "santa": ["Sta", "Sta."],
    "santo": ["Sto", "Sto."],
    "poblacion": ["Pob", "Pob."],
    "subdivision": ["Subd", "Subd."],
    "village": ["Vill", "Vill."],
    "avenue": ["Ave"],
    "boulevard": ["Blvd"],
    "hospital": ["Ospital"],
    "public market": ["Palengke"],
    "church": ["Simbahan"],
    "school": ["Paaralan"],
    "mount": ["Mt", "Mt.", "Bundok"],
    "mountain": ["Mt", "Mt.", "Bundok"],
    "volcano": ["Bulkan", "Mount", "Mt"],
    "falls": ["Waterfall", "Talon"],
    "waterfall": ["Falls", "Talon"],
    "lake": ["Lawa"],
    "beach": ["Dagat"],
    "island": ["Isla"],
}

PH_BRAND_ALIASES: Dict[str, List[str]] = {
    "sm": ["SM Supermalls", "ShoeMart"],
    "jollibee": ["Jabee"],
    "7-eleven": ["711", "7-11", "Seven Eleven"],
    "mercury drug": ["Mercury", "Pharmacy", "Botika"],
    "watsons": ["Pharmacy", "Botika"],
    "petron": ["Gas Station", "Gasolinahan"],
    "shell": ["Gas Station", "Gasolinahan"],
    "caltex": ["Gas Station", "Gasolinahan"],
    "seaoil": ["Gas Station", "Gasolinahan"],
    "cleanfuel": ["Gas Station", "Gasolinahan"],
    "unioil": ["Gas Station", "Gasolinahan"],
    "bdo": ["Banco de Oro", "ATM", "Bank"],
    "bpi": ["Bank of the Philippine Islands", "ATM", "Bank"],
    "metrobank": ["ATM", "Bank"],
    "landbank": ["LBP", "ATM", "Bank"],
    "alfamart": ["Convenience Store", "Minimart"],
    "ministop": ["Uncle John's", "Convenience Store"],
    "uncle john's": ["Ministop", "Convenience Store"],
}

AMENITY_TO_CATEGORY: Dict[str, str] = {
    "fuel": "gas",
    "charging_station": "gas",
    "restaurant": "food",
    "fast_food": "food",
    "cafe": "food",
    "food_court": "food",
    "bakery": "food",
    "bar": "food",
    "pub": "food",
    "ice_cream": "food",
    "hospital": "hospital",
    "clinic": "hospital",
    "doctors": "hospital",
    "dentist": "hospital",
    "pharmacy": "pharmacy",
    "atm": "atm",
    "bank": "atm",
    "money_transfer": "atm",
    "parking": "parking",
    "parking_space": "parking",
    "motorcycle_parking": "parking",
    "bus_station": "transit",
    "ferry_terminal": "transit",
    "taxi": "transit",
    "marketplace": "mall",
    "police": "landmark",
    "fire_station": "landmark",
    "townhall": "landmark",
    "courthouse": "landmark",
    "post_office": "landmark",
    "place_of_worship": "landmark",
    "school": "landmark",
    "college": "landmark",
    "university": "landmark",
    "library": "landmark",
    "community_centre": "landmark",
}

SHOP_TO_CATEGORY: Dict[str, str] = {
    "mall": "mall",
    "department_store": "mall",
    "supermarket": "mall",
    "wholesale": "mall",
    "convenience": "convenience",
    "kiosk": "convenience",
    "general": "convenience",
    "bakery": "food",
    "coffee": "food",
    "chemist": "pharmacy",
    "hardware": "landmark",
    "car_repair": "gas",
    "motorcycle_repair": "gas",
    "tyres": "gas",
}

TOURISM_TO_CATEGORY: Dict[str, str] = {
    "hotel": "lodging",
    "motel": "lodging",
    "hostel": "lodging",
    "guest_house": "lodging",
    "resort": "lodging",
    "apartment": "lodging",
    "chalet": "lodging",
    "camp_site": "lodging",
    "caravan_site": "lodging",
    "alpine_hut": "lodging",
    "wilderness_hut": "lodging",
    "attraction": "landmark",
    "museum": "landmark",
    "viewpoint": "landmark",
    "picnic_site": "landmark",
    "theme_park": "landmark",
    "zoo": "landmark",
    "monument": "landmark",
    "information": "landmark",
}

NATURAL_IMPORTANCE: Dict[str, int] = {
    "volcano": 86,
    "peak": 78,
    "mountain_range": 82,
    "ridge": 68,
    "saddle": 64,
    "hill": 60,
    "cliff": 58,
    "valley": 62,
    "cave_entrance": 66,
    "beach": 70,
    "bay": 66,
    "cape": 62,
    "peninsula": 64,
    "spring": 62,
    "hot_spring": 68,
    "geyser": 64,
    "water": 64,
    "wetland": 56,
    "archipelago": 72,
}

HISTORIC_LANDMARKS = {
    "monument",
    "memorial",
    "castle",
    "fort",
    "ruins",
    "archaeological_site",
    "heritage",
    "landmark",
    "church",
    "lighthouse",
    "battlefield",
}

HIGHWAY_IMPORTANCE: Dict[str, int] = {
    "motorway": 55,
    "trunk": 50,
    "primary": 44,
    "secondary": 38,
    "tertiary": 32,
    "residential": 22,
    "unclassified": 20,
    "living_street": 18,
    "service": 12,
    "pedestrian": 15,
}

PLACE_IMPORTANCE: Dict[str, int] = {
    "region": 95,
    "province": 92,
    "city": 90,
    "municipality": 82,
    "town": 80,
    "suburb": 72,
    "quarter": 68,
    "village": 62,
    "neighbourhood": 56,
    "hamlet": 48,
    "isolated_dwelling": 42,
    "island": 75,
    "islet": 52,
}

ROUTABLE_HIGHWAYS = set(HIGHWAY_IMPORTANCE.keys()) | {
    "motorway_link",
    "trunk_link",
    "primary_link",
    "secondary_link",
    "tertiary_link",
}

SPACE_RE = re.compile(r"\s+")


def clean_text(value: Optional[str]) -> str:
    if not value:
        return ""
    return SPACE_RE.sub(" ", value).strip()


def build_alt_names(name: str, tags: osmium.osm.TagList) -> str:
    aliases: List[str] = []
    seen = {name.lower()}

    for key in ("alt_name", "short_name", "loc_name", "official_name", "old_name", "name:en", "name:tl", "brand", "operator", "ref"):
        raw = tags.get(key)
        if not raw:
            continue
        for part in re.split(r"[;|/]", raw):
            part = clean_text(part)
            if part and part.lower() not in seen:
                seen.add(part.lower())
                aliases.append(part)

    lower_name = name.lower()
    for needle, extras in PH_TOKEN_ALIASES.items():
        if needle in lower_name:
            for extra in extras:
                if extra.lower() not in seen:
                    seen.add(extra.lower())
                    aliases.append(extra)

    for needle, extras in PH_BRAND_ALIASES.items():
        if re.search(rf"\b{re.escape(needle)}\b", lower_name):
            for extra in extras:
                if extra.lower() not in seen:
                    seen.add(extra.lower())
                    aliases.append(extra)

    # Expand abbreviated "Brgy." / "Sta." / "Sto." in names for bidirectional matching
    if re.search(r"\bbrgy\.?\b", lower_name):
        expanded = re.sub(r"\bbrgy\.?\b", "Barangay", name, flags=re.IGNORECASE)
        if expanded.lower() not in seen:
            seen.add(expanded.lower())
            aliases.append(expanded)
    if re.search(r"\bsta\.?\b", lower_name):
        expanded = re.sub(r"\bsta\.?\b", "Santa", name, flags=re.IGNORECASE)
        if expanded.lower() not in seen:
            seen.add(expanded.lower())
            aliases.append(expanded)
    if re.search(r"\bsto\.?\b", lower_name):
        expanded = re.sub(r"\bsto\.?\b", "Santo", name, flags=re.IGNORECASE)
        if expanded.lower() not in seen:
            seen.add(expanded.lower())
            aliases.append(expanded)
    if re.search(r"\bmt\.?\b", lower_name):
        expanded = re.sub(r"\bmt\.?\b", "Mount", name, flags=re.IGNORECASE)
        if expanded.lower() not in seen:
            seen.add(expanded.lower())
            aliases.append(expanded)
    if re.search(r"\bmount\b", lower_name):
        shortened = re.sub(r"\bmount\b", "Mt", name, flags=re.IGNORECASE)
        if shortened.lower() not in seen:
            seen.add(shortened.lower())
            aliases.append(shortened)

    return " | ".join(aliases)


def classify_poi(tags: osmium.osm.TagList) -> Tuple[Optional[str], int]:
    """Return (category, base_importance) or (None, 0) if not a searchable POI/place."""
    amenity = tags.get("amenity")
    if amenity in AMENITY_TO_CATEGORY:
        cat = AMENITY_TO_CATEGORY[amenity]
        imp = 65 if amenity in ("hospital", "bus_station", "ferry_terminal", "university") else 45
        return cat, imp

    shop = tags.get("shop")
    if shop in SHOP_TO_CATEGORY:
        cat = SHOP_TO_CATEGORY[shop]
        imp = 70 if shop == "mall" else (55 if shop in ("department_store", "supermarket") else 42)
        return cat, imp

    tourism = tags.get("tourism")
    if tourism in TOURISM_TO_CATEGORY:
        cat = TOURISM_TO_CATEGORY[tourism]
        imp = 62 if tourism in ("hotel", "resort", "attraction", "museum") else 48
        return cat, imp

    aeroway = tags.get("aeroway")
    if aeroway in ("aerodrome", "terminal"):
        return "transit", 85

    railway = tags.get("railway")
    if railway in ("station", "halt", "tram_stop", "subway_entrance"):
        return "transit", 74

    public_transport = tags.get("public_transport")
    if public_transport in ("station", "stop_position", "platform") and tags.get("name"):
        return "transit", 52

    if tags.get("highway") == "bus_stop" and tags.get("name"):
        return "transit", 40

    healthcare = tags.get("healthcare")
    if healthcare:
        if healthcare == "pharmacy":
            return "pharmacy", 48
        return "hospital", 55

    leisure = tags.get("leisure")
    if leisure in ("park", "stadium", "sports_centre", "resort", "marina", "nature_reserve", "beach_resort", "water_park", "garden"):
        return "landmark", 58 if leisure in ("nature_reserve", "park") else 54

    natural = tags.get("natural")
    if natural in NATURAL_IMPORTANCE and tags.get("name"):
        return "landmark", NATURAL_IMPORTANCE[natural]

    if tags.get("waterway") == "waterfall" and tags.get("name"):
        return "landmark", 70

    if tags.get("mountain_pass") == "yes" and tags.get("name"):
        return "landmark", 66

    boundary = tags.get("boundary")
    if boundary in ("national_park", "protected_area") and tags.get("name"):
        return "landmark", 78 if boundary == "national_park" else 68

    historic = tags.get("historic")
    if historic in HISTORIC_LANDMARKS and tags.get("name"):
        return "landmark", 62

    office = tags.get("office")
    if office in ("government", "diplomatic"):
        return "landmark", 58

    place = tags.get("place")
    if place in PLACE_IMPORTANCE:
        return "place", PLACE_IMPORTANCE[place]

    # Named building/address fallback
    if tags.get("addr:housenumber") and tags.get("addr:street"):
        return "address", 30

    if tags.get("building") and tags.get("name"):
        return "landmark", 35

    return None, 0


def compute_importance(base_importance: int, tags: osmium.osm.TagList) -> int:
    score = base_importance
    if tags.get("wikidata") or tags.get("wikipedia"):
        score += 12
    ele = tags.get("ele")
    if ele and tags.get("natural") in ("peak", "volcano", "ridge"):
        try:
            meters = float(re.sub(r"[^\d.]", "", ele))
            if meters >= 2000:
                score += 14
            elif meters >= 1000:
                score += 9
            elif meters >= 400:
                score += 4
        except ValueError:
            pass
    if tags.get("brand"):
        score += 6
    if tags.get("opening_hours"):
        score += 2
    if tags.get("phone") or tags.get("website"):
        score += 2
    pop = tags.get("population")
    if pop:
        try:
            p = int(re.sub(r"[^\d]", "", pop))
            if p >= 500_000:
                score += 15
            elif p >= 100_000:
                score += 10
            elif p >= 20_000:
                score += 5
        except ValueError:
            pass
    return min(score, 100)


# ---------------------------------------------------------------------------
# Pass 1: Extract Philippine administrative boundary polygons
# ---------------------------------------------------------------------------

@dataclass
class AdminRecord:
    osm_id: int
    admin_level: int
    name: str
    admin_type: str
    geom: object  # shapely geometry
    centroid_lat: float
    centroid_lon: float
    bbox: Tuple[float, float, float, float]  # min_lon, min_lat, max_lon, max_lat


class AdminBoundaryHandler(osmium.SimpleHandler):
    def __init__(self) -> None:
        super().__init__()
        self.wkb_factory = osmium.geom.WKBFactory()
        self.by_level: Dict[int, List[AdminRecord]] = {4: [], 5: [], 8: [], 10: []}

    def area(self, a: osmium.osm.Area) -> None:
        if a.tags.get("boundary") != "administrative":
            return
        level_raw = a.tags.get("admin_level")
        if level_raw not in ("4", "5", "8", "10"):
            return
        name = clean_text(a.tags.get("name"))
        if not name:
            return
        try:
            wkb = self.wkb_factory.create_multipolygon(a)
            geom = shapely_wkb.loads(wkb, hex=True)
            if geom.is_empty:
                return
            if not geom.is_valid:
                geom = geom.buffer(0)
                if geom.is_empty:
                    return
            rep = geom.representative_point()
            bbox = geom.bounds  # (minx=min_lon, miny=min_lat, maxx=max_lon, maxy=max_lat)
            level = int(level_raw)
            admin_type = clean_text(a.tags.get("admin_type:PH") or a.tags.get("place") or "")
            self.by_level[level].append(
                AdminRecord(
                    osm_id=a.orig_id(),
                    admin_level=level,
                    name=name,
                    admin_type=admin_type,
                    geom=geom,
                    centroid_lat=rep.y,
                    centroid_lon=rep.x,
                    bbox=bbox,
                )
            )
        except Exception:
            return


class AdminSpatialIndex:
    def __init__(self, by_level: Dict[int, List[AdminRecord]]) -> None:
        self.records: Dict[int, List[AdminRecord]] = by_level
        self.trees: Dict[int, Optional[STRtree]] = {}
        for level, recs in by_level.items():
            if recs:
                self.trees[level] = STRtree([r.geom for r in recs])
            else:
                self.trees[level] = None

    def lookup_level(self, level: int, pt: Point) -> str:
        tree = self.trees.get(level)
        if tree is None:
            return ""
        recs = self.records[level]
        candidate_idxs = tree.query(pt, predicate="intersects")
        for idx in candidate_idxs:
            return recs[int(idx)].name
        return ""

    def lookup_all(self, lat: float, lon: float) -> Tuple[str, str, str, str]:
        pt = Point(lon, lat)
        barangay = self.lookup_level(10, pt)
        city = self.lookup_level(8, pt)
        province = self.lookup_level(5, pt)
        region = self.lookup_level(4, pt)
        return barangay, city, province, region


# ---------------------------------------------------------------------------
# Pass 2: Extract POIs, places, addresses, and named road segments
# ---------------------------------------------------------------------------

class SearchDataHandler(osmium.SimpleHandler):
    def __init__(
        self,
        conn: sqlite3.Connection,
        admin_index: AdminSpatialIndex,
        batch_size: int = 5000,
    ) -> None:
        super().__init__()
        self.conn = conn
        self.admin_index = admin_index
        self.batch_size = batch_size

        self.place_rows: List[Tuple] = []
        self.road_rows: List[Tuple] = []
        self.places_inserted = 0
        self.roads_inserted = 0
        self._seen_osm_places: set[Tuple[str, int]] = set()

    def _queue_place(
        self,
        osm_type: str,
        osm_id: int,
        lat: float,
        lon: float,
        tags: osmium.osm.TagList,
    ) -> None:
        key = (osm_type, osm_id)
        if key in self._seen_osm_places:
            return

        category, base_imp = classify_poi(tags)
        if not category:
            return

        name = clean_text(tags.get("name"))
        street = clean_text(tags.get("addr:street"))
        housenumber = clean_text(tags.get("addr:housenumber"))

        if not name:
            if category == "address" and housenumber and street:
                name = f"{housenumber} {street}"
            elif tags.get("brand"):
                name = clean_text(tags.get("brand"))
            else:
                return

        self._seen_osm_places.add(key)

        brgy, city, province, region = self.admin_index.lookup_all(lat, lon)
        if not brgy:
            brgy = clean_text(tags.get("addr:barangay") or tags.get("addr:suburb") or tags.get("addr:quarter"))
        if not city:
            city = clean_text(tags.get("addr:city") or tags.get("addr:municipality") or tags.get("addr:town"))
        if not province:
            province = clean_text(tags.get("addr:province") or tags.get("addr:state"))

        alt_names = build_alt_names(name, tags)
        importance = compute_importance(base_imp, tags)
        address_parts = [p for p in (street, brgy, city, province) if p]
        address_text = ", ".join(address_parts)

        self.place_rows.append(
            (
                f"{osm_type}/{osm_id}",
                name,
                alt_names,
                category,
                street,
                brgy,
                city,
                province,
                region,
                address_text,
                round(lat, 6),
                round(lon, 6),
                importance,
            )
        )
        if len(self.place_rows) >= self.batch_size:
            self.flush_places()

    def _queue_road(self, w: osmium.osm.Way) -> None:
        highway = w.tags.get("highway")
        if highway not in ROUTABLE_HIGHWAYS:
            return
        name = clean_text(w.tags.get("name"))
        ref = clean_text(w.tags.get("ref"))
        if not name and not ref:
            return
        display_name = name or ref

        coords: List[Tuple[float, float]] = []
        for n in w.nodes:
            if n.location.valid():
                coords.append((n.location.lat, n.location.lon))
        if not coords:
            return

        mid_lat, mid_lon = coords[len(coords) // 2]
        lats = [c[0] for c in coords]
        lons = [c[1] for c in coords]
        min_lat, max_lat = min(lats), max(lats)
        min_lon, max_lon = min(lons), max(lons)

        brgy, city, province, region = self.admin_index.lookup_all(mid_lat, mid_lon)
        alt_names = build_alt_names(display_name, w.tags)

        self.road_rows.append(
            (
                w.id,
                display_name,
                ref,
                alt_names,
                highway,
                brgy,
                city,
                province,
                region,
                round(mid_lat, 6),
                round(mid_lon, 6),
                round(min_lat, 6),
                round(max_lat, 6),
                round(min_lon, 6),
                round(max_lon, 6),
            )
        )
        if len(self.road_rows) >= self.batch_size:
            self.flush_roads()

    def node(self, n: osmium.osm.Node) -> None:
        if not n.tags or not n.location.valid():
            return
        self._queue_place("node", n.id, n.location.lat, n.location.lon, n.tags)

    def way(self, w: osmium.osm.Way) -> None:
        if not w.tags:
            return
        if w.tags.get("highway"):
            self._queue_road(w)
            return

        # Closed way / building / mall / hospital centroid
        # Note: osmium>=4.0 CWayNodeList does not support Python slicing (w.nodes[:-1]).
        node_count = len(w.nodes)
        if node_count >= 3 and w.is_closed():
            lat_sum = 0.0
            lon_sum = 0.0
            count = 0
            limit = node_count - 1
            for idx, n in enumerate(w.nodes):
                if idx >= limit:
                    break
                if n.location.valid():
                    lat_sum += n.location.lat
                    lon_sum += n.location.lon
                    count += 1
            if count > 0:
                self._queue_place("way", w.id, lat_sum / count, lon_sum / count, w.tags)

    def flush_places(self) -> None:
        if not self.place_rows:
            return
        cur = self.conn.cursor()
        cur.executemany(
            """
            INSERT INTO places (
              osm_id, name, alt_names, category, street, barangay, city, province, region,
              address_text, lat, lon, importance
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            self.place_rows,
        )
        self.places_inserted += len(self.place_rows)
        self.place_rows.clear()

    def flush_roads(self) -> None:
        if not self.road_rows:
            return
        cur = self.conn.cursor()
        for row in self.road_rows:
            (
                osm_id,
                name,
                ref,
                alt_names,
                highway,
                brgy,
                city,
                province,
                region,
                lat,
                lon,
                min_lat,
                max_lat,
                min_lon,
                max_lon,
            ) = row
            cur.execute(
                """
                INSERT INTO roads (
                  osm_id, name, ref, alt_names, highway, barangay, city, province, region, lat, lon
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (osm_id, name, ref, alt_names, highway, brgy, city, province, region, lat, lon),
            )
            road_id = cur.lastrowid
            cur.execute(
                "INSERT INTO roads_rtree (id, min_lat, max_lat, min_lon, max_lon) VALUES (?, ?, ?, ?, ?)",
                (road_id, min_lat, max_lat, min_lon, max_lon),
            )
        self.roads_inserted += len(self.road_rows)
        self.road_rows.clear()

    def flush_all(self) -> None:
        self.flush_places()
        self.flush_roads()


# ---------------------------------------------------------------------------
# SQLite Schema Creation & Indexing
# ---------------------------------------------------------------------------

SCHEMA_SQL = """
PRAGMA page_size = 4096;
PRAGMA journal_mode = OFF;
PRAGMA synchronous = OFF;
PRAGMA temp_store = MEMORY;

CREATE TABLE metadata (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  osm_id TEXT NOT NULL,
  name TEXT NOT NULL,
  alt_names TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  street TEXT NOT NULL DEFAULT '',
  barangay TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  province TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  address_text TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lon REAL NOT NULL,
  importance INTEGER NOT NULL DEFAULT 0
);

CREATE VIRTUAL TABLE places_fts USING fts5(
  name,
  alt_names,
  address_text,
  category,
  content='places',
  content_rowid='id',
  tokenize='unicode61 remove_diacritics 2'
);

CREATE VIRTUAL TABLE places_rtree USING rtree(
  id,
  min_lat, max_lat,
  min_lon, max_lon
);

CREATE TABLE roads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  osm_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  alt_names TEXT NOT NULL DEFAULT '',
  highway TEXT NOT NULL,
  barangay TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  province TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lon REAL NOT NULL
);

CREATE VIRTUAL TABLE roads_rtree USING rtree(
  id,
  min_lat, max_lat,
  min_lon, max_lon
);

CREATE TABLE barangays (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  osm_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  province TEXT NOT NULL DEFAULT '',
  region TEXT NOT NULL DEFAULT '',
  lat REAL NOT NULL,
  lon REAL NOT NULL
);

CREATE VIRTUAL TABLE barangays_rtree USING rtree(
  id,
  min_lat, max_lat,
  min_lon, max_lon
);
"""


def populate_barangays(conn: sqlite3.Connection, admin_index: AdminSpatialIndex) -> int:
    cur = conn.cursor()
    count = 0
    for rec in admin_index.records.get(10, []):
        pt = Point(rec.centroid_lon, rec.centroid_lat)
        city = admin_index.lookup_level(8, pt)
        province = admin_index.lookup_level(5, pt)
        region = admin_index.lookup_level(4, pt)
        min_lon, min_lat, max_lon, max_lat = rec.bbox

        cur.execute(
            """
            INSERT INTO barangays (osm_id, name, city, province, region, lat, lon)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (rec.osm_id, rec.name, city, province, region, round(rec.centroid_lat, 6), round(rec.centroid_lon, 6)),
        )
        bid = cur.lastrowid
        cur.execute(
            "INSERT INTO barangays_rtree (id, min_lat, max_lat, min_lon, max_lon) VALUES (?, ?, ?, ?, ?)",
            (bid, round(min_lat, 6), round(max_lat, 6), round(min_lon, 6), round(max_lon, 6)),
        )
        count += 1

        # Also index barangays as searchable places so users can search "Brgy. San Antonio" directly
        alt_names = f"Brgy {rec.name} | Barangay {rec.name}"
        addr = ", ".join(p for p in (city, province) if p)
        cur.execute(
            """
            INSERT INTO places (
              osm_id, name, alt_names, category, street, barangay, city, province, region,
              address_text, lat, lon, importance
            ) VALUES (?, ?, ?, 'place', '', ?, ?, ?, ?, ?, ?, ?, 64)
            """,
            (
                f"relation/{rec.osm_id}",
                rec.name,
                alt_names,
                rec.name,
                city,
                province,
                region,
                addr,
                round(rec.centroid_lat, 6),
                round(rec.centroid_lon, 6),
            ),
        )

    # Also index Regions (4), Provinces (5), and Cities/Municipalities (8) from admin polygons
    level_meta = {4: (94, "Region"), 5: (90, "Province"), 8: (82, "City / Municipality")}
    for level, (imp, label) in level_meta.items():
        for rec in admin_index.records.get(level, []):
            pt = Point(rec.centroid_lon, rec.centroid_lat)
            city = rec.name if level == 8 else ""
            province = rec.name if level == 5 else admin_index.lookup_level(5, pt)
            region = rec.name if level == 4 else admin_index.lookup_level(4, pt)
            addr = ", ".join(p for p in (province if level == 8 else "", region if level != 4 else "Philippines") if p)
            cur.execute(
                """
                INSERT INTO places (
                  osm_id, name, alt_names, category, street, barangay, city, province, region,
                  address_text, lat, lon, importance
                ) VALUES (?, ?, ?, 'place', '', '', ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"relation/{rec.osm_id}",
                    rec.name,
                    f"{rec.name} {label}",
                    city,
                    province,
                    region,
                    addr,
                    round(rec.centroid_lat, 6),
                    round(rec.centroid_lon, 6),
                    imp,
                ),
            )
    return count


def populate_major_roads_into_places(conn: sqlite3.Connection) -> int:
    """
    Deduplicate major named roads per (name, city) and add them into `places`
    so users can search street names like "EDSA", "Katipunan Ave", or "Osmena Blvd".
    """
    cur = conn.cursor()
    cur.execute(
        """
        INSERT INTO places (
          osm_id, name, alt_names, category, street, barangay, city, province, region,
          address_text, lat, lon, importance
        )
        SELECT
          'road/' || MIN(osm_id),
          name,
          MAX(alt_names),
          'street',
          name,
          MAX(barangay),
          city,
          MAX(province),
          MAX(region),
          TRIM(
            CASE WHEN city != '' AND MAX(province) != '' THEN city || ', ' || MAX(province)
                 WHEN city != '' THEN city
                 ELSE MAX(province)
            END
          ),
          ROUND(AVG(lat), 6),
          ROUND(AVG(lon), 6),
          CASE
            WHEN MAX(highway) IN ('motorway', 'trunk') THEN 60
            WHEN MAX(highway) = 'primary' THEN 52
            WHEN MAX(highway) = 'secondary' THEN 44
            WHEN MAX(highway) = 'tertiary' THEN 38
            ELSE 28
          END
        FROM roads
        WHERE name != ''
        GROUP BY LOWER(name), LOWER(city)
        """
    )
    return cur.rowcount


def finalize_indexes(conn: sqlite3.Connection, source_name: str, stats: Dict[str, int]) -> None:
    cur = conn.cursor()
    print("[search-db] Building places_rtree spatial index...")
    cur.execute(
        """
        INSERT INTO places_rtree (id, min_lat, max_lat, min_lon, max_lon)
        SELECT id, lat, lat, lon, lon FROM places
        """
    )
    print("[search-db] Building places_fts FTS5 index...")
    cur.execute("INSERT INTO places_fts(places_fts) VALUES ('rebuild')")
    cur.execute("INSERT INTO places_fts(places_fts) VALUES ('optimize')")

    print("[search-db] Creating secondary indexes...")
    cur.execute("CREATE INDEX idx_places_category ON places(category)")
    cur.execute("CREATE INDEX idx_places_importance ON places(importance DESC)")
    cur.execute("CREATE INDEX idx_roads_name ON roads(name)")

    meta = {
        "schema_version": "1",
        "built_at_utc": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_pbf": source_name,
        "attribution": "© OpenStreetMap contributors (ODbL)",
        **{k: str(v) for k, v in stats.items()},
    }
    cur.executemany("INSERT OR REPLACE INTO metadata (key, value) VALUES (?, ?)", meta.items())
    conn.commit()

    print("[search-db] Running ANALYZE & VACUUM...")
    cur.execute("ANALYZE")
    cur.execute("VACUUM")
    conn.commit()


def gzip_file(src: Path, dest: Path) -> Tuple[int, str]:
    sha = hashlib.sha256()
    with src.open("rb") as f_in, gzip.open(dest, "wb", compresslevel=9) as f_out:
        while True:
            chunk = f_in.read(1024 * 1024)
            if not chunk:
                break
            f_out.write(chunk)
    with dest.open("rb") as f_gz:
        while True:
            chunk = f_gz.read(1024 * 1024)
            if not chunk:
                break
            sha.update(chunk)
    return dest.stat().st_size, sha.hexdigest()


def main() -> int:
    parser = argparse.ArgumentParser(description="Build offline PH SQLite search & geocoding DB from OSM PBF.")
    parser.add_argument("--input", required=True, help="Path to philippines-latest.osm.pbf")
    parser.add_argument("--output", required=True, help="Destination path for ph_search.sqlite")
    parser.add_argument("--gzip", action="store_true", help="Also emit <output>.gz compressed pack")
    args = parser.parse_args()

    input_path = Path(args.input).resolve()
    output_path = Path(args.output).resolve()
    if not input_path.exists():
        print(f"[search-db] ERROR: Input file not found: {input_path}", file=sys.stderr)
        return 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    if output_path.exists():
        output_path.unlink()

    t0 = time.time()
    print(f"[search-db] Pass 1/2: Extracting PH admin boundaries from {input_path.name}...")
    admin_handler = AdminBoundaryHandler()
    admin_handler.apply_file(str(input_path), locations=True, idx="flex_mem")

    admin_counts = {lvl: len(recs) for lvl, recs in admin_handler.by_level.items()}
    print(f"[search-db] Admin polygons extracted: {admin_counts} ({time.time() - t0:.1f}s)")
    admin_index = AdminSpatialIndex(admin_handler.by_level)

    conn = sqlite3.connect(str(output_path))
    conn.executescript(SCHEMA_SQL)

    brgy_count = populate_barangays(conn, admin_index)
    print(f"[search-db] Indexed {brgy_count} barangays.")

    t1 = time.time()
    print(f"[search-db] Pass 2/2: Extracting POIs, places, addresses, and roads...")
    search_handler = SearchDataHandler(conn, admin_index)
    search_handler.apply_file(str(input_path), locations=True, idx="flex_mem")
    search_handler.flush_all()
    conn.commit()
    print(
        f"[search-db] Extracted {search_handler.places_inserted} POIs/places and "
        f"{search_handler.roads_inserted} road segments ({time.time() - t1:.1f}s)."
    )

    dedup_roads = populate_major_roads_into_places(conn)
    print(f"[search-db] Added {dedup_roads} deduplicated street search entries.")

    total_places = conn.execute("SELECT COUNT(*) FROM places").fetchone()[0]
    stats = {
        "places_count": total_places,
        "roads_count": search_handler.roads_inserted,
        "barangays_count": brgy_count,
    }
    finalize_indexes(conn, input_path.name, stats)
    conn.close()

    raw_mb = output_path.stat().st_size / (1024 * 1024)
    print(f"[search-db] Done! {output_path} = {raw_mb:.1f} MB in {time.time() - t0:.1f}s.")

    if args.gzip:
        gz_path = Path(f"{output_path}.gz")
        print(f"[search-db] Compressing -> {gz_path}...")
        gz_bytes, gz_sha = gzip_file(output_path, gz_path)
        print(f"[search-db] Compressed: {gz_bytes / (1024 * 1024):.1f} MB (sha256: {gz_sha[:16]}...)")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
