// Offline conversion only. See docs/development.md for the optional STEP reader.
import {createHash} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {createRequire} from "node:module";
import {gzipSync} from "node:zlib";
import {build} from "esbuild";
import {chromium} from "playwright";
import sharp from "sharp";

if (!process.argv[2]) throw new Error("Pass the path to stream-deck-stp-1.stp");
const input = readFileSync(process.argv[2]);
// Face indices below are specific to this revision and the pinned tessellator.
if (createHash("sha256").update(input).digest("hex") !== "aae6ab2187a0286f1f8de7e2d01e03957414a8be66616f94185506c16079ff84") {
  throw new Error("Expected stream-deck-stp-1.stp (STREAM_DECK-PLUS_MAIN-AS-140348_ASM).");
}
const require = createRequire(new URL("../../tests/.generated/step/package.json", import.meta.url));
if (require("occt-import-js/package.json").version !== "0.0.23") throw new Error("Expected occt-import-js 0.0.23");
const occt = await require("occt-import-js")();
const {success, meshes} = occt.ReadStepFile(input, {
  linearDeflectionType:"absolute_value", linearDeflection:0.07, angularDeflection:0.26
});
if (!success || meshes.map(m => m.brep_faces.length).join() !== "16144,12,12,1220,599") {
  throw new Error("Unexpected Stream Deck + assembly");
}

// Align the inclined front plate with XY, with its centre at the origin.
// Each vertex is XYZ in 1/256 mm (int16), unit normal (signed bytes) and material.
const tilt = 40.327 * Math.PI / 180;
const c = Math.cos(tilt), s = Math.sin(tilt);
function surfaces(part, material, ranges) {
  const {attributes, index, brep_faces:faces} = meshes[part];
  const p = attributes.position.array, n = attributes.normal.array;
  return Buffer.concat(ranges.map(([first, last]) => {
    const start = faces[first].first*3, end = (faces[last].last + 1)*3;
    const buffer = Buffer.alloc((end-start)*10);
    for (let i = start; i < end; i++) {
      const k = index.array[i]*3, offset = (i-start)*10;
      buffer.writeInt16LE(Math.round(p[k]*256), offset);
      buffer.writeInt16LE(Math.round((c*p[k+1] - s*p[k+2] - 35.568)*256), offset+2);
      buffer.writeInt16LE(Math.round((s*p[k+1] + c*p[k+2] - 7.391)*256), offset+4);
      buffer.writeInt8(Math.round(n[k]*127), offset+6);
      buffer.writeInt8(Math.round((c*n[k+1] - s*n[k+2])*127), offset+7);
      buffer.writeInt8(Math.round((s*n[k+1] + c*n[k+2])*127), offset+8);
      buffer[offset+9] = material;
    }
    return buffer;
  }));
}

// Select exterior CAD surfaces. Store only one copy of the repeated keys and dials.
const body = Buffer.concat([
  surfaces(0, 0, [[785,1529],[3555,3745],[3891,3910],[16132,16143]]), // housing, rear port, dial wells
  surfaces(0, 2, [[3237,3306]]), // touch glass
  surfaces(0, 3, [[3746,3890]]), // raised lettering
  surfaces(3, 5, [[0,240],[280,400],[525,650],[700,760],[810,875],[930,1020],[1100,1219]]), // stand
  surfaces(4, 1, [[4,4]]) // backing under the keys
]);
const key = Buffer.concat([surfaces(0, 6, [[3045,3068]]), surfaces(4, 1, [[269,311]])]);
const knob = surfaces(0, 4, [[10434,13615]]);
const counts = Buffer.alloc(8);
counts.writeUInt32LE(body.length/10);
counts.writeUInt32LE(key.length/10, 4);
const bytes = Buffer.concat([counts, body, key, knob]);
const packed = gzipSync(bytes, {level:9});

// Use the same renderer for the default view. Opening the panel then needs
// neither WebGL nor the mesh download until the user actually selects 3D.
const {outputFiles} = await build({absWorkingDir:import.meta.dirname, entryPoints:["model.js"],
  bundle:true, write:false, format:"iife", globalName:"model"});
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage();
  await page.addScriptTag({content:outputFiles[0].text});
  const url = await page.evaluate(data => {
    const canvas = document.createElement("canvas");
    canvas.width = 1401*2;
    canvas.height = 1356*2;
    model.renderer(canvas, Uint8Array.fromBase64(data).buffer)(new DOMMatrix());
    return canvas.toDataURL();
  }, bytes.toString("base64"));
  const front = await sharp(Buffer.from(url.split(",")[1], "base64")).resize(1681).webp({quality:97}).toBuffer();
  writeFileSync(new URL("./plus.webp", import.meta.url), front);
  writeFileSync(new URL("./plus.mesh.gz", import.meta.url), packed);
  console.log(`Stream Deck +: ${front.length} bytes (front), ${packed.length} bytes (3D)`);
} finally {
  await browser.close();
}
