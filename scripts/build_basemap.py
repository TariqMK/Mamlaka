"""Build the base map files in mamlaka/web/data from Natural Earth GeoJSON.

Usage: uv run --no-project --with "shapely>=2.1" python scripts/build_basemap.py <folder with ne_110m_*, ne_50m_* and ne_10m_*.geojson>
Source: https://github.com/nvkelso/natural-earth-vector (public domain).
base-50m is the map of the world. base-10m is the detailed map for small areas.
"""
import json
import sys
from pathlib import Path

from shapely import STRtree, coverage_simplify, make_valid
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
# The land borders of countries lose details smaller than this, in degrees. Neighbours still fit exactly.
BORDER_DETAIL = 0.01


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


def packed(features):
    """Every ring or line as [x, y, step x, step y, ...] in units of 0.0001 degrees. Steps are short, so the file is small."""
    lines = []
    for feature in features:
        geometry = feature["geometry"]
        if not geometry:
            continue
        parts = geometry["coordinates"]
        if geometry["type"] in ("Polygon", "MultiLineString"):
            parts = [parts]
        elif geometry["type"] == "LineString":
            parts = [[parts]]
        for line in (line for part in parts for line in part):
            points = without_repeats([[round(x * 1e4), round(y * 1e4)] for x, y in line])
            if len(points) > 1:
                lines.append([*points[0], *(b - a for p, q in zip(points, points[1:]) for a, b in zip(p, q))])
    return lines


def polygons(geometry):
    parts = getattr(geometry, "geoms", [geometry])
    return [p for p in parts if p.geom_type == "Polygon" and p.area > 1e-6]


def countries(folder):
    """Exact land borders, and a loose line offshore in place of each coast."""
    known = {f["properties"]["NAME_LONG"]: make_valid(shape(f["geometry"])) for f in read(folder, "50m", "admin_0_countries")}
    parts = {name: [] for name in known}
    detailed = [(f["properties"]["NAME_LONG"], shape(f["geometry"])) for f in read(folder, "10m", "admin_0_countries")]
    # The detailed file has some areas apart, such as military bases. They go to the country that has them in the other file.
    for (name, _), simple in zip(detailed, coverage_simplify([g for _, g in detailed], BORDER_DETAIL)):
        inside = simple.representative_point()
        owner = name if name in known else next((n for n, land in known.items() if land.contains(inside)), None)
        if owner:
            parts[owner].append(make_valid(simple))
    names = list(known)
    shapes = [unary_union(parts[name]) for name in names]
    # Vatican City is thinner than the app can keep in the detailed file. Use the other file, and cut its neighbour to fit.
    for i, name in enumerate(names):
        if shapes[i].area < 1e-5:
            print(f"{name}: shape from the 1:50m file")
            tiny = known[name]
            shapes = [tiny if j == i else land.difference(tiny) if land.intersects(tiny) else land for j, land in enumerate(shapes)]
    tree, world, result = STRtree(shapes), box(-180, -90, 180, 90), []
    for i, (name, land) in enumerate(zip(names, shapes)):
        loose = land.buffer(SEA_MARGIN, quad_segs=2).simplify(SEA_MARGIN / 3)
        others = [shapes[j] for j in tree.query(loose) if j != i]
        whole = unary_union([land, loose.difference(unary_union(others))]).intersection(world)
        rings = []
        for polygon in polygons(whole):
            if not polygon.intersection(land).area:
                continue  # Sea on the far side of a neighbour.
            polygon = orient(polygon)
            for ring in [polygon.exterior, *polygon.interiors]:
                points = [[round(x * 1e5), round(y * 1e5)] for x, y in ring.coords[:-1]]
                points = without_repeats(points)
                if len(points) > 2:
                    rings.append(points)
        result.append({"name": name, "rings": rings})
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
    write("base-10m.json", {k: packed(read(folder, "10m", v)) for k, v in LAYERS.items()})
    data = countries(folder)
    write("countries.json", data)
    sizes = sorted(((sum(map(len, c["rings"])), c["name"]) for c in data), reverse=True)
    print(f"{len(data)} countries, {sum(s for s, _ in sizes)} points. Largest: {sizes[:4]}")


if __name__ == "__main__":
    main()
