import {test} from "node:test";
import assert from "node:assert/strict";
import {Hash} from "node:crypto";
import sharp from "sharp";
import {load} from "../support/load.mjs";
const {artwork,applicationIcon,sessionArtwork}=await load("rendering/artwork");

test("key and dial share source checks while keeping independent image dimensions",async t=>{
  const image=async color=>"data:image/png;base64,"+(await sharp({create:{width:180,height:120,channels:3,background:color}}).png().toBuffer()).toString("base64");
  const cover=await image("green"),icon=await image("purple");
  const media=Object.freeze({source:"windows",title:"Track",artwork_data_url:cover,app_icon_data_url:icon});
  const update=t.mock.method(Hash.prototype,"update");
  const read=()=>Promise.all([sessionArtwork(media),sessionArtwork(media,72,40),applicationIcon(media,28),applicationIcon(media,18)]);
  const [first,second]=await Promise.all([read(),read()]);
  assert.deepEqual(first,second);
  const dimensions=await Promise.all(first.map(async url=>{
    const {width,height}=await sharp(Buffer.from(url.split(",")[1],"base64")).metadata();
    return [width,height];
  }));
  assert.deepEqual(dimensions,[[144,96],[60,40],[28,28],[18,18]]);
  for(const input of [cover,icon]) {
    assert.equal(update.mock.calls.filter(call=>call.arguments[0]===input).length,1);
  }
});

test("changing artwork, fallback and icon fields on the same session invalidates only the old sources",async()=>{
  const image=async color=>"data:image/png;base64,"+(await sharp({create:{width:32,height:32,channels:3,background:color}}).png().toBuffer()).toString("base64");
  const a=await image("blue"),b=await image("red");
  const media={source:"chrome",session_id:"same",title:"Track",artwork_data_url:a,fallback_artwork_data_url:b,app_icon_data_url:b};
  assert.equal(await sessionArtwork(media),await artwork(a));
  assert.equal(await applicationIcon(media),await artwork(b,32,32));
  media.artwork_data_url="data:image/png;base64,AAAA";
  media.favicon_data_url=a;
  assert.equal(await sessionArtwork(media),await artwork(b));
  assert.equal(await applicationIcon(media),await artwork(a,32,32));
  media.artwork_data_url="https://example.com/invalid";
  media.fallback_artwork_data_url=null;
  media.favicon_data_url="data:image/png;base64,"+"A".repeat(1_500_001);
  media.app_icon_data_url=null;
  assert.equal(await sessionArtwork(media),undefined);
  assert.equal(await applicationIcon(media),undefined);
  media.artwork_data_url=b;
  assert.equal(await sessionArtwork(media),await artwork(b));
});
test("landscape key artwork keeps both edges and its original aspect ratio",async()=>{
  const png=await sharp({create:{width:200,height:100,channels:3,background:"red"}}).composite([
    {input:{create:{width:24,height:100,channels:3,background:"blue"}},left:0,top:0},
    {input:{create:{width:24,height:100,channels:3,background:"lime"}},left:176,top:0},
  ]).png().toBuffer();
  const result=await artwork(`data:image/png;base64,${png.toString("base64")}`,144);
  const bytes=Buffer.from(result.split(",")[1],"base64");
  const meta=await sharp(bytes).metadata();assert.equal(meta.width,144);assert.equal(meta.height,72);
  const {data,info}=await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const at=(x,y)=>[...data.subarray((y*info.width+x)*3,(y*info.width+x)*3+3)];
  for (const y of [0,36,71]) {
    assert.deepEqual(at(0,y),[0,0,255]);
    assert.deepEqual(at(143,y),[0,255,0]);
  }
  assert.deepEqual(at(72,36),[255,0,0]);
});
test("landscape and portrait artwork are centered on the playback key",async()=>{
  const {controlImage}=await load("rendering/control-image");
  for (const [width,height] of [[144,72],[72,144]]) {
    const source=await sharp({create:{width,height,channels:3,background:"red"}}).png().toBuffer();
    const image=await controlImage("play-pause",undefined,undefined,undefined,false,false,false,{
      artwork:`data:image/png;base64,${source.toString("base64")}`
    });
    const pixels=await sharp(Buffer.from(image.split(",")[1],"base64")).removeAlpha().raw().toBuffer();
    const offset=(i)=>width>height ? (i*144+72)*3 : (72*144+i)*3;
    for (const i of [35,36,107,108]) {
      assert.deepEqual([...pixels.subarray(offset(i),offset(i)+3)],i===35||i===108?[16,16,24]:[255,0,0]);
    }
  }
});
test("Now Playing + displays a 16:9 cover at the full height of its landscape slot",async()=>{
  const png = await sharp({create:{width:160,height:90,channels:3,background:"red"}}).composite([
    {input:{create:{width:16,height:90,channels:3,background:"blue"}},left:0,top:0},
    {input:{create:{width:16,height:90,channels:3,background:"lime"}},left:144,top:0},
  ]).png().toBuffer();
  const result = await artwork(`data:image/png;base64,${png.toString("base64")}`,72,40);
  const {data,info} = await sharp(Buffer.from(result.split(",")[1],"base64")).removeAlpha().raw().toBuffer({resolveWithObject:true});
  assert.deepEqual([info.width,info.height],[71,40]);
  for (const y of [0,39]) {
    const row = data.subarray(y * info.width * 3);
    assert.deepEqual([...row.subarray(3,6)],[0,0,255]);
    assert.deepEqual([...row.subarray(210,213)],[0,255,0]);
  }
});
test("key and dial keep the side panels embedded in the original artwork",async()=>{
  const png=await sharp({create:{width:72,height:40,channels:3,background:"purple"}}).composite([
    {input:{create:{width:22,height:40,channels:3,background:"white"}},left:25,top:0},
  ]).png().toBuffer();
  for (const [width,height] of [[144,undefined],[72,40]]) {
    const result=await artwork(`data:image/png;base64,${png.toString("base64")}`,width,height);
    const {info,data}=await sharp(Buffer.from(result.split(",")[1],"base64")).removeAlpha().raw().toBuffer({resolveWithObject:true});
    assert.deepEqual([info.width,info.height],[width,width*40/72]);
    assert.deepEqual([...data.subarray(0,3)],[128,0,128]);
    assert.deepEqual([...data.subarray(-3)],[128,0,128]);
  }
});
test("malformed, disguised SVG, unsupported and oversized images are refused",async()=>{
  assert.equal(await artwork("data:image/png;base64,AAAA"),undefined);
  assert.equal(await artwork(`data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64")}`),undefined);
  assert.equal(await artwork("https://example.com/cover.png"),undefined);
  assert.equal(await artwork("data:image/png;base64,"+"A".repeat(1_500_001)),undefined);
  const png=await sharp({create:{width:5000,height:5000,channels:3,background:"black"}}).png().toBuffer();
  assert.equal(await artwork(`data:image/png;base64,${png.toString("base64")}`),undefined);
});

test('favicon takes priority, with application icon fallback on missing or broken favicons',async()=>{
 const image=async color=>'data:image/png;base64,'+(await sharp({create:{width:32,height:32,channels:4,background:color}}).png().toBuffer()).toString('base64');
 const app=await image('red'),favicon=await image('blue');
 const media={source:'windows',title:'Track',app_icon_data_url:app,favicon_data_url:favicon};
 assert.equal(await applicationIcon(media),await artwork(favicon,32,32));
 for(const missing of [null,'data:image/png;base64,AAAA']) {
  assert.equal(await applicationIcon({...media,favicon_data_url:missing}),await artwork(app,32,32));
 }
 assert.equal(await applicationIcon(null),undefined);
});
