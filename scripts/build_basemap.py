"""Build the base map files in mamlaka/web/data from Natural Earth GeoJSON.

Usage: python scripts/build_basemap.py <folder with ne_110m_*.geojson and ne_50m_*.geojson>
Needs shapely. Source: https://github.com/nvkelso/natural-earth-vector (public domain).
"""
import json
import sys
from pathlib import Path

from shapely import STRtree, make_valid
from shapely.geometry import box, shape
from shapely.geometry.polygon import orient
from shapely.ops import unary_union

OUT = Path(__file__).resolve().parent.parent / "mamlaka" / "web" / "data"
LAYERS = {
    "land": "land",
    "lakes": "lakes",
    "rivers": "rivers_lake_centerlines",
    "borders": "admin_0_boundary_lines_land",
}
# Country shapes get a loose edge this many degrees out to sea. The coastline trim hides it.
SEA_MARGIN = 0.25


def read(folder, scale, name):
    text = (folder / f"ne_{scale}_{name}.geojson").read_text(encoding="utf-8-sig")
    return json.loads(text)["features"]


def rounded(value, digits):
    if isinstance(value, (list, tuple)):
        return [rounded(v, digits) for v in value]
    return round(value, digits)


def without_repeats(line):
    return [p for i, p in enumerate(line) if i == 0 or p != line[i - 1]]


def collect(features, digits):
    """Join features into one list of polygons or lines, each a list of rings or points."""
    parts = []
    for feature in features:
        geometry = feature["geometry"]
        if not geometry:
            continue
        kind, coordinates = geometry["type"], rounded(geometry["coordinates"], digits)
        single = not kind.startswith("Multi")
        for part in [coordinates] if single else coordinates:
            if kind.endswith("Polygon"):
                rings = [r for r in map(without_repeats, part) if len(r) > 3]
                if rings:
                    parts.append(rings)
            elif len(without_repeats(part)) > 1:
                parts.append(without_repeats(part))
    return parts


def polygons(geometry):
    parts = getattr(geometry, "geoms", [geometry])
    return [p for p in parts if p.geom_type == "Polygon" and p.area > 1e-6]


def countries(folder):
    """Exact land borders, and a loose line offshore in place of each coast."""
    features = read(folder, "50m", "admin_0_countries")
    shapes = [make_valid(shape(f["geometry"])) for f in features]
    tree, world, result = STRtree(shapes), box(-180, -90, 180, 90), []
    for i, (feature, land) in enumerate(zip(features, shapes)):
        loose = land.buffer(SEA_MARGIN, quad_segs=2).simplify(SEA_MARGIN / 3)
        others = [shapes[j] for j in tree.query(loose) if j != i]
        whole = unary_union([land, loose.difference(unary_union(others))]).intersection(world)
        rings = []
        for polygon in polygons(whole):
            polygon = orient(polygon)
            for ring in [polygon.exterior, *polygon.interiors]:
                points = [[round(x * 1e5), round(y * 1e5)] for x, y in ring.coords[:-1]]
                points = without_repeats(points)
                if len(points) > 2:
                    rings.append(points)
        result.append({"name": feature["properties"]["NAME_LONG"], "rings": rings})
    return sorted(result, key=lambda c: c["name"])


def write(name, data):
    path = OUT / name
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"{name}: {path.stat().st_size / 1e6:.2f} MB")


def main():
    folder = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    for scale, digits in (("110m", 2), ("50m", 3)):
        write(f"base-{scale}.json", {k: collect(read(folder, scale, v), digits) for k, v in LAYERS.items()})
    data = countries(folder)
    write("countries.json", data)
    sizes = sorted(((sum(map(len, c["rings"])), c["name"]) for c in data), reverse=True)
    print(f"{len(data)} countries, {sum(s for s, _ in sizes)} points. Largest: {sizes[:4]}")


if __name__ == "__main__":
    main()
