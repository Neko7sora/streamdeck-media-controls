"""Convert the Plus XL STEP revision to the simulator's packed triangle format."""
import gzip
import hashlib
import struct
import sys
from pathlib import Path

from OCP.BRep import BRep_Tool
from OCP.BRepMesh import BRepMesh_IncrementalMesh
from OCP.STEPControl import STEPControl_Reader
from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
from OCP.TopExp import TopExp_Explorer
from OCP.TopLoc import TopLoc_Location
from OCP.TopoDS import TopoDS

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != "8d820d78f5baa74698439454a247671a4c54a430b7526506de746a68054a1679":
    raise ValueError("Expected render-asset-stream-deck-xl-1.stp")

reader = STEPControl_Reader()
reader.ReadFile(str(source))
reader.TransferRoots()
shape = reader.OneShape()
BRepMesh_IncrementalMesh(shape, .07, False, .26, True)
body, key, dial = bytearray(), bytearray(), bytearray()


def material(i):
    # Only one keycap and one knurled dial are instanced by the renderer.
    if 3262 <= i <= 6448:
        return dial, 4
    if 24715 <= i <= 24733:
        return key, 1
    if 19461 <= i <= 19616:
        return body, 3
    if 24299 <= i <= 24307:
        return body, 2
    # Keep the full housing. The right wall and its bevels occur after
    # the left wall in STEP traversal order, interleaved with internal faces.
    if i in (3227, 24617) or 19457 <= i <= 24486:
        return body, 0
    if 29864 <= i <= 32674:
        return body, 5


def append(face, output, surface):
    location = TopLoc_Location()
    mesh = BRep_Tool.Triangulation_s(face, location)
    if surface == 5 and mesh.NbTriangles() > 1000:  # Omit threaded fasteners.
        return
    transform = location.Transformation()
    mesh.ComputeNormals()
    sign = -1 if face.Orientation() == TopAbs_REVERSED else 1
    vertices = [None]
    for j in range(1, mesh.NbNodes() + 1):
        x, y, z = mesh.Node(j).Transformed(transform).Coord()
        if output is key:
            x -= 7 * 19.308
            y += 3 * 19.308
        normal = mesh.Normal(j).Transformed(transform).Coord()
        # The stand extends beyond 128 mm, so use 1/128 mm for XL.
        vertices.append(struct.pack("<hhhbbbB", round(x * 128), round((y + 26.852) * 128),
                                    round((z - 3.61) * 128), *(round(n * sign * 127) for n in normal), surface))
    for j in range(1, mesh.NbTriangles() + 1):
        for index in mesh.Triangle(j).Get():
            output.extend(vertices[index])


faces = TopExp_Explorer(shape, TopAbs_FACE)
index = 0
while faces.More():
    selection = material(index)
    if selection:
        append(TopoDS.Face(faces.Current()), *selection)
    faces.Next()
    index += 1
if index != 32675:
    raise ValueError("Unexpected face count")
header = struct.pack("<II", len(body) // 10, len(key) // 10)
Path(__file__).with_name("xl.mesh.gz").write_bytes(gzip.compress(header + body + key + dial, mtime=0))
