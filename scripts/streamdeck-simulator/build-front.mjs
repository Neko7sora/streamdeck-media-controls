import {readFileSync, writeFileSync} from "node:fs";
import {gunzipSync} from "node:zlib";
import {build} from "esbuild";
import {chromium} from "playwright";
import sharp from "sharp";

const large = process.argv.includes("--xl");
const packed = readFileSync(new URL(large ? "./xl.mesh.gz" : "./plus.mesh.gz", import.meta.url));
const bytes = gunzipSync(packed);
// Use the same renderer for the default view. Opening the panel then needs
// neither WebGL nor the mesh download until the user actually selects 3D.
const {outputFiles} = await build({absWorkingDir:import.meta.dirname, entryPoints:["model.js"],
  bundle:true, write:false, format:"iife", globalName:"model"});
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage();
  await page.addScriptTag({content:outputFiles[0].text});
  const url = await page.evaluate(({data, large}) => {
    const canvas = document.createElement("canvas");
    canvas.width = large ? 4100 : 1401*2;
    canvas.height = large ? 3660 : 1356*2;
    model.renderer(canvas, Uint8Array.fromBase64(data).buffer, large)(new DOMMatrix());
    return canvas.toDataURL();
  }, {data:bytes.toString("base64"), large});
  const front = await sharp(Buffer.from(url.split(",")[1], "base64")).resize(large ? 2460 : 1681).webp({quality:97}).toBuffer();
  writeFileSync(new URL(large ? "./xl.webp" : "./plus.webp", import.meta.url), front);

  console.log(`Stream Deck +${large ? " XL" : ""}: ${front.length} bytes (front), ${packed.length} bytes (3D)`);
} finally {
  await browser.close();
}
