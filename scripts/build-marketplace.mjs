import {build} from "rolldown";
import sharp from "sharp";
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {marketplaceImagePaths,marketplaceOutputPaths} from "./marketplace-paths.mjs";

// Render original vector artwork and the real key renderer. No device mockups,
// third-party album covers, captured user metadata or generative image assets.
const root=fileURLToPath(new URL("../",import.meta.url));
const mediaSources=[
  "assets/plugin-icon.svg", "app/src/plugin/manifest.json",
  "docs/marketplace/listing.en.json", "scripts/build-marketplace.mjs", "scripts/marketplace-paths.mjs",
  "app/src/rendering/control-image.ts", "app/src/rendering/pip-badge.ts", "app/src/rendering/scrolling-text.ts", "app/src/rendering/display-font.ts",
  "app/src/rendering/display-guidelines.ts", "app/src/plugin.ts",
  "app/src/streamdeck/configured-action.ts", "app/src/streamdeck/control-actions.ts", "app/src/streamdeck/now-playing-actions.ts", "app/src/streamdeck/action-settings.ts",
  ...["play-pause","previous","next","stop","mute","volume-down","volume-up"].map(name=>`app/src/plugin/imgs/actions/${name}@2x.png`)
];
const read=path=>readFileSync(resolve(root,path));
const escape=value=>String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const text=(x,y,value,size=32,color="#f1f5fb",weight=400,anchor="start")=>`<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" font-family="Segoe UI, sans-serif">${escape(value)}</text>`;
const rect=(x,y,width,height,fill="#172436",radius=24)=>`<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"/>`;
const svg=(width,height,body)=>Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`);

export async function buildMarketplace() {
  const listing=JSON.parse(read("docs/marketplace/listing.en.json"));
  const images=marketplaceImagePaths(listing);
  const out=resolve(root,"assets/marketplace");mkdirSync(out,{recursive:true});
  const outputPaths=marketplaceOutputPaths(root,images);
  // An in-memory bundle resolves the renderer's .js TypeScript imports without
  // starting Stream Deck, the native helper or the browser bridge.
  const bundled=await build({
    cwd:root,input:"marketplace-renderers",platform:"node",external:["sharp"],write:false,
    output:{format:"cjs"},
    transform:{define:{"import.meta.url":JSON.stringify(new URL("../app/src/plugin/bin/plugin.js",import.meta.url).href)}},
    plugins:[{name:"marketplace-renderers",
      resolveId(id){if(id==="marketplace-renderers") return resolve(root,"marketplace-renderers.js");},
      load(id){if(id===resolve(root,"marketplace-renderers.js")) return 'export {controlImage} from "./app/src/rendering/control-image.ts"; export {ScrollingText} from "./app/src/rendering/scrolling-text.ts";';}
    }]
  });
  const {createRequire}=await import("node:module");
  const module={exports:{}};
  new Function("module","exports","require",bundled.output[0].code)(module,module.exports,createRequire(new URL("../package.json",import.meta.url)));
  const {controlImage,ScrollingText}=module.exports;
  const scrolling=new ScrollingText();
  const line=async(field,value,width,height,fontSize,scale=2,align="left")=>(await scrolling.frame("sample",field,value,{width,height,fontSize,scale,scroll:false,align},"sample",0)).image;
  const title=await line("title","Daylight",128,24,22);
  const artist=await line("artist","Sample",128,22,18);
  const target=await line("target","Music",128,18,16);
  const chrome=await line("target","Chrome",128,18,16);
  const cover=await sharp(svg(144,144,`<rect width="144" height="144" fill="#145d70"/><circle cx="106" cy="37" r="27" fill="#f3c987"/><path d="M0 95 53 42 144 133V144H0Z" fill="#72b9b0"/><path d="M0 131 67 73 144 110V144H0Z" fill="#253d64"/>`)).png().toBuffer();
  const data=bytes=>`data:image/png;base64,${bytes.toString("base64")}`;
  const decode=url=>Buffer.from(url.split(",")[1],"base64");
  const artwork=data(cover);
  const previews={
    playing:decode(await controlImage("play-pause",target,title,undefined,true,true,false,{artwork,artist})),
    paused:decode(await controlImage("play-pause",target,title,undefined,true,false,false,{artwork,artist})),
    pip:decode(await controlImage("play-pause",chrome,title,undefined,true,true,true,{artwork,artist})),
    artwork:decode(await controlImage("play-pause",undefined,undefined,undefined,false,false,false,{artwork})),
    text:decode(await controlImage("play-pause",target,title,undefined,false,false,false,{artist}))
  };
  async function write(index,buffer) {
    writeFileSync(outputPaths[index],buffer);
  }
  await write(0,await sharp(read("assets/plugin-icon.svg")).resize(288,288).png().toBuffer());
  const frame=(title,subtitle,body)=>svg(1920,960,
    rect(0,0,1920,960,"#0b1422",0)+`<circle cx="1810" cy="50" r="470" fill="#102537"/>`+
    text(96,80,listing.name,28,"#72d9e4",600)+
    text(96,174,title,68,"#f1f5fb",600)+text(96,234,subtitle,34,"#b3c4d8")+body);
  const scaled=async(input,size)=>sharp(input).resize(size,size,{kernel:"lanczos3"}).png().toBuffer();
  const key=(name)=>read(`app/src/plugin/imgs/actions/${name}@2x.png`);

  const hero=svg(1920,960,rect(0,0,1920,960,"#0b1422",0)+
    `<circle cx="1490" cy="442" r="500" fill="#102b3d"/>`+
    text(96,352,listing.name,104,"#f1f5fb",600)+
    text(100,436,"Playback and volume on Stream Deck",42,"#c8d6e6")+
    rect(100,568,740,2,"#294454",0)+
    text(100,650,"Windows 11+ (x64)  /  macOS 13+",42,"#a2ebef",600)+
    text(100,708,"Stream Deck 7.1 or later",34,"#b3c4d8")+
    rect(1120,128,600,600,"#1b3649",40)+
    text(1420,880,"Rendered preview with sample media",28,"#b3c4d8",400,"middle"));
  await write(1,await sharp(hero).composite([
    {input:await scaled(previews.playing,552),left:1144,top:152},
    ...await Promise.all(["previous","play-pause","next","volume-up"].map(async(name,i)=>({input:await scaled(key(name),96),left:1162+i*140,top:747})))
  ]).png().toBuffer());

  async function writeKeyGallery(index,title,subtitle,examples) {
    const cards=examples.map(([,label],i)=>{
      const x=160+i*560;
      return rect(x,294,480,530)+text(x+240,788,label,32,"#c8d6e6",600,"middle");
    }).join("");
    const keys=await Promise.all(examples.map(async([name],i)=>({
      input:await scaled(previews[name],432),left:184+i*560,top:318
    })));
    const caption=text(960,896,"Rendered previews with sample media",28,"#b3c4d8",400,"middle");
    await write(index,await sharp(frame(title,subtitle,cards+caption)).composite(keys).png().toBuffer());
  }
  await writeKeyGallery(2,"Play / Pause","The optional Chrome integration shows a PiP badge for Picture-in-Picture video.",
    [["playing","Playing"],["paused","Paused"],["pip","Chrome Picture-in-Picture"]]);

  const controls=[["previous","Previous Track"],["play-pause","Play / Pause"],["next","Next Track"],["stop","Stop"],["volume-down","Volume Down"],["mute","Toggle Mute"],["volume-up","Volume Up"]];
  let cards="";const overlays=[];
  for(let i=0;i<controls.length;i++) {
    const [name,label]=controls[i],x=i<4?236+i*376:424+(i-4)*376,y=i<4?294:576;
    cards+=rect(x,y,320,248)+text(x+160,y+210,label,32,"#c8d6e6",600,"middle");
    overlays.push({input:await scaled(key(name),144),left:x+88,top:y+24});
  }
  await write(3,await sharp(frame("Playback and volume","Choose playback and volume targets separately.",cards)).composite(overlays).png().toBuffer());

  await writeKeyGallery(4,"Customize Play / Pause","Choose which details to show and whether text scrolls.",
    [["playing","Full details"],["artwork","Artwork only"],["text","Text only"]]);
  writeFileSync(resolve(root,"docs/marketplace/description.en.txt"),listing.description+"\n");
  writeFileSync(resolve(out,"provenance.json"),JSON.stringify({sources:mediaSources,outputs:images,sample:{title:"Daylight",artist:"Sample",artwork:"Original geometric SVG in scripts/build-marketplace.mjs"},method:"Plugin controlImage + ScrollingText; original bundled control icons. Enlarged key previews, no physical device representation.",aiDisclosure:listing.aiDisclosure},null,2)+"\n");
  console.log(`Marketplace media: 288 × 288 icon, thumbnail and ${listing.gallery.length} gallery images (1920 × 960)`);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) await buildMarketplace();
