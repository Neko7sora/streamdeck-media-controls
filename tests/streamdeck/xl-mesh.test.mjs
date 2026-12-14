import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {gunzipSync} from "node:zlib";

test("Plus XL has both outer side walls between the front plate and rear bevel", () => {
  const mesh = gunzipSync(readFileSync(new URL("../../scripts/streamdeck-simulator/xl.mesh.gz", import.meta.url)));
  const end = 8 + mesh.readUInt32LE(0)*10;
  // Project the housing triangles onto YZ. Interior faces and the stand
  // must not mask a hole when viewed along the X axis.
  for (const side of [-1, 1]) {
    const missing = new Set([-60, -30, 0, 30, 60]);
    for (let i = 8; i < end && missing.size; i += 30) {
      if (mesh[i+9] !== 0 || side*mesh.readInt16LE(i) < 100*128) continue;
      const vertices = [i, i+10, i+20].map(offset => ({
        x:side*mesh.readInt16LE(offset)/128,
        y:mesh.readInt16LE(offset+2)/128,
        z:mesh.readInt16LE(offset+4)/128
      }));
      if (vertices.some(v => v.x < 100)) continue;
      for (const y of missing) {
        const edges = vertices.map((a, j) => {
          const b = vertices[(j+1)%3];
          return (b.y-a.y)*(-16-a.z) - (b.z-a.z)*(y-a.y);
        });
        if (edges.every(n => n > 0) || edges.every(n => n < 0)) missing.delete(y);
      }
    }
    assert.deepEqual([...missing], [], `Missing wall on X side ${side}`);
  }
});
