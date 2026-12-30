import {expect, test, vi} from "vitest";
import {Hash} from "node:crypto";
import sharp from "sharp";
import {artwork,artworkLoadingImage,applicationIcon,sessionArtwork} from "../../app/src/rendering/artwork.ts";
import {controlImage} from "../../app/src/rendering/control-image.ts";

test("key and dial share source checks while keeping independent image dimensions",async()=>{
  const image=async color=>"data:image/png;base64,"+(await sharp({create:{width:180,height:120,channels:3,background:color}}).png().toBuffer()).toString("base64");
  const cover=await image("green"),icon=await image("purple");
  const media=Object.freeze({source:"windows",title:"Track",artwork_data_url:cover,app_icon_data_url:icon});
  const update=vi.spyOn(Hash.prototype,"update");
  const read=()=>Promise.all([sessionArtwork(media),sessionArtwork(media,72,40),applicationIcon(media,28),applicationIcon(media,18)]);
  const [first,second]=await Promise.all([read(),read()]);
  expect(first).toStrictEqual(second);
  const dimensions=await Promise.all(first.map(async url=>{
    const {width,height}=await sharp(Buffer.from(url.split(",")[1],"base64")).metadata();
    return [width,height];
  }));
  expect(dimensions).toStrictEqual([[144,96],[60,40],[28,28],[18,18]]);
  for(const input of [cover,icon]) {
    expect(update.mock.calls.filter(call=>call[0]===input).length).toBe(1);
  }
});

test("loading placeholders fit the key and dial and vanish once loading stops",async()=>{
  const media={artwork_loading:true};
  for (const [width,height,expected] of [[144,undefined,144],[72,40,40]]) {
    const url=await sessionArtwork(media,width,height);
    const info=await sharp(Buffer.from(url.split(",")[1],"base64")).metadata();
    expect([info.format,info.width,info.height]).toEqual(["png",expected,expected]);
  }
  media.artwork_loading=false;
  expect(await sessionArtwork(media)).toBeUndefined();
});

test("failed placeholder renders can be retried and successful renders are shared",async()=>{
  const label='A & B <"loading">';
  const render=vi.spyOn(sharp.prototype,"toBuffer").mockRejectedValueOnce(Error("render failed"));
  await expect(artworkLoadingImage(label)).rejects.toThrow("render failed");
  const retry=artworkLoadingImage(label);
  expect(artworkLoadingImage(label)).toBe(retry);
  await expect(retry).resolves.toMatch(/^data:image\/png;base64,/);
  expect(render).toHaveBeenCalledTimes(2);
});

test("wide dial artwork has transparent padding balanced to the nearest pixel",async()=>{
  const png=await sharp({create:{width:144,height:34,channels:3,background:"red"}}).png().toBuffer();
  const url=await artwork("data:image/png;base64,"+png.toString("base64"),72,40);
  const {data,info}=await sharp(Buffer.from(url.split(",")[1],"base64")).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  expect([info.width,info.height]).toEqual([72,40]);
  const alpha=row=>data[row*72*4+3];
  expect([alpha(10),alpha(11),alpha(27),alpha(28)]).toEqual([0,255,255,0]);
});

test("changing artwork, fallback and icon fields on the same session invalidates only the old sources",async()=>{
  const image=async color=>"data:image/png;base64,"+(await sharp({create:{width:32,height:32,channels:3,background:color}}).png().toBuffer()).toString("base64");
  const a=await image("blue"),b=await image("red");
  const media={source:"chrome",session_id:"same",title:"Track",artwork_data_url:a,fallback_artwork_data_url:b,app_icon_data_url:b};
  expect(await sessionArtwork(media)).toBe(await artwork(a));
  expect(await applicationIcon(media)).toBe(await artwork(b,32,32));
  media.artwork_data_url="data:image/png;base64,AAAA";
  media.favicon_data_url=a;
  expect(await sessionArtwork(media)).toBe(await artwork(b));
  expect(await applicationIcon(media)).toBe(await artwork(a,32,32));
  media.artwork_data_url="https://example.com/invalid";
  media.fallback_artwork_data_url=null;
  media.favicon_data_url="data:image/png;base64,"+"A".repeat(1_500_001);
  media.app_icon_data_url=null;
  expect(await sessionArtwork(media)).toBe(undefined);
  expect(await applicationIcon(media)).toBe(undefined);
  media.artwork_data_url=b;
  expect(await sessionArtwork(media)).toBe(await artwork(b));
});
test("landscape key artwork keeps both edges and its original aspect ratio",async()=>{
  const png=await sharp({create:{width:200,height:100,channels:3,background:"red"}}).composite([
    {input:{create:{width:24,height:100,channels:3,background:"blue"}},left:0,top:0},
    {input:{create:{width:24,height:100,channels:3,background:"lime"}},left:176,top:0},
  ]).png().toBuffer();
  const result=await artwork(`data:image/png;base64,${png.toString("base64")}`,144);
  const bytes=Buffer.from(result.split(",")[1],"base64");
  const meta=await sharp(bytes).metadata();expect(meta.width).toBe(144);expect(meta.height).toBe(72);
  const {data,info}=await sharp(bytes).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const at=(x,y)=>[...data.subarray((y*info.width+x)*3,(y*info.width+x)*3+3)];
  for (const y of [0,36,71]) {
    expect(at(0,y)).toStrictEqual([0,0,255]);
    expect(at(143,y)).toStrictEqual([0,255,0]);
  }
  expect(at(72,36)).toStrictEqual([255,0,0]);
});
test("landscape and portrait artwork are centered on the playback key",async()=>{
  for (const [width,height] of [[144,72],[72,144]]) {
    const source=await sharp({create:{width,height,channels:3,background:"red"}}).png().toBuffer();
    const image=await controlImage("play-pause",undefined,undefined,undefined,false,false,false,{
      artwork:`data:image/png;base64,${source.toString("base64")}`
    });
    const pixels=await sharp(Buffer.from(image.split(",")[1],"base64")).removeAlpha().raw().toBuffer();
    const offset=(i)=>width>height ? (i*144+72)*3 : (72*144+i)*3;
    for (const i of [35,36,107,108]) {
      expect([...pixels.subarray(offset(i),offset(i)+3)]).toStrictEqual(i===35||i===108?[16,16,24]:[255,0,0]);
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
  expect([info.width,info.height]).toStrictEqual([71,40]);
  for (const y of [0,39]) {
    const row = data.subarray(y * info.width * 3);
    expect([...row.subarray(3,6)]).toStrictEqual([0,0,255]);
    expect([...row.subarray(210,213)]).toStrictEqual([0,255,0]);
  }
});
test("key and dial keep the side panels embedded in the original artwork",async()=>{
  const png=await sharp({create:{width:72,height:40,channels:3,background:"purple"}}).composite([
    {input:{create:{width:22,height:40,channels:3,background:"white"}},left:25,top:0},
  ]).png().toBuffer();
  for (const [width,height] of [[144,undefined],[72,40]]) {
    const result=await artwork(`data:image/png;base64,${png.toString("base64")}`,width,height);
    const {info,data}=await sharp(Buffer.from(result.split(",")[1],"base64")).removeAlpha().raw().toBuffer({resolveWithObject:true});
    expect([info.width,info.height]).toStrictEqual([width,width*40/72]);
    expect([...data.subarray(0,3)]).toStrictEqual([128,0,128]);
    expect([...data.subarray(-3)]).toStrictEqual([128,0,128]);
  }
});
test("malformed, disguised SVG, unsupported and oversized images are refused",async()=>{
  expect(await artwork("data:image/png;base64,AAAA")).toBe(undefined);
  expect(await artwork(`data:image/png;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString("base64")}`)).toBe(undefined);
  expect(await artwork("https://example.com/cover.png")).toBe(undefined);
  expect(await artwork("data:image/png;base64,"+"A".repeat(1_500_001))).toBe(undefined);
  const png=await sharp({create:{width:5000,height:5000,channels:3,background:"black"}}).png().toBuffer();
  expect(await artwork(`data:image/png;base64,${png.toString("base64")}`)).toBe(undefined);
});

test('favicon takes priority, with application icon fallback on missing or broken favicons',async()=>{
 const image=async color=>'data:image/png;base64,'+(await sharp({create:{width:32,height:32,channels:4,background:color}}).png().toBuffer()).toString('base64');
 const app=await image('red'),favicon=await image('blue');
 const media={source:'windows',title:'Track',app_icon_data_url:app,favicon_data_url:favicon};
 expect(await applicationIcon(media)).toBe(await artwork(favicon,32,32));
 for(const missing of [null,'data:image/png;base64,AAAA']) {
  expect(await applicationIcon({...media,favicon_data_url:missing})).toBe(await artwork(app,32,32));
 }
 expect(await applicationIcon(null)).toBe(undefined);
});
