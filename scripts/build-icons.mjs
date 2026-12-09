import sharp from "sharp";
import {fileURLToPath} from "node:url";
const source=new URL("../assets/plugin-icon.svg",import.meta.url);
for(const [size,suffix] of [[256,""],[512,"@2x"]]) {
  await sharp(fileURLToPath(source)).resize(size,size).png().toFile(fileURLToPath(new URL(`../dev.n7s.media-controls.sdPlugin/imgs/plugin-icon${suffix}.png`,import.meta.url)));
}
console.log("Plugin icons: 256 × 256 and 512 × 512");

const seekArrow='<path d="M55 26a21 21 0 1 0 1 17M55 13v13H42"/>';
const actionGlyphs={
  "playback-time":'<circle cx="36" cy="36" r="22"/><path d="M36 23v13l9 7"/>',
  "seek-forward":seekArrow,
  "seek-backward":`<g transform="translate(72 0) scale(-1 1)">${seekArrow}</g>`
};
for(const [name,glyph] of Object.entries(actionGlyphs)) {
  for(const [suffix,size,key] of [["-icon",20,false],["-icon@2x",40,false],["",72,true],["@2x",144,true]]) {
    const background=key?'<rect width="72" height="72" rx="12" fill="#131c2d"/>':"";
    const svg=`<svg width="${size}" height="${size}" viewBox="0 0 72 72">${background}<g fill="none" stroke="${key?"#59dcf5":"#fff"}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">${glyph}</g></svg>`;
    await sharp(Buffer.from(svg)).png().toFile(fileURLToPath(new URL(`../dev.n7s.media-controls.sdPlugin/imgs/actions/${name}${suffix}.png`,import.meta.url)));
  }
}
console.log("Playback time and seek icons: 20 / 40 px action icons and 72 / 144 px key images");
