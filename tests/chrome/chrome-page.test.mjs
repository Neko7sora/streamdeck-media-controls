import {expect, test} from "vitest";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {load} from "../support/load.mjs";
import {worker} from './worker-harness.mjs';
import sharp from 'sharp';
import {rasterWorkerHooks} from './raster-worker-harness.mjs';
const {playbackPosition}=await load("media/media-model");
const source=readFileSync(new URL("../../app/chrome-extension/page-main.js",import.meta.url),"utf8");
function page(players=[],icons=[],modern=true,options={}) {
  const messages=[],events=new Map(),session=options.session??{metadata:null,playbackState:"none",setPositionState(){},setActionHandler:options.register??(()=>{})};
  const address=new URL(options.url??'https://example.test');
  const window={origin:address.origin,postMessage(v,targetOrigin){expect(targetOrigin).toBe(this.origin);messages.push(v);},addEventListener(name,fn){events.set(name,fn);}};
  let tick,now=10000;
  const context={window,queueMicrotask,navigator:{mediaSession:session},document:{title:"Private page title",baseURI:options.baseURI??address.href,
    head:{querySelectorAll(selector){
      expect(selector).toBe('meta[property^="og:"]');
      return (options.og??[]).map(([property,content])=>({getAttribute:name=>({property,content})[name]}));
    }},querySelectorAll(selector){
    if(selector==='audio,video') return players;
    const relations=Array.from(selector.matchAll(/\[rel(~?)="([^"]+)"\]/g));
    return icons.filter(icon=>relations.some(([,token,rel])=>token?(icon.rel??'icon').split(/\s+/).includes(rel):(icon.rel??'icon')===rel));
  },addEventListener(){}},location:address,setInterval(fn){tick=fn;},Date:{now:()=>now},Number,Array,URL};
  vm.runInNewContext(source,context);
  if(modern) events.get('message')({source:window,origin:address.origin,data:{kind:'__streamdeck_media_metadata_v1___transport',protocol:2}});
  return {session,messages,events,window,address,tick:()=>tick(),advance:ms=>{now+=ms;}};
}
function player(src='https://media.test/private-a?token=secret') {
  return {currentSrc:src,tagName:'AUDIO',readyState:4,paused:false,ended:false,seeking:false,
    currentTime:10,duration:100,playbackRate:1,seekable:{length:1,start:()=>0,end:()=>100},
    pause(){this.paused=true;},async play(){this.paused=false;}};
}
async function command(p,media,operation='play-pause',extra={}) {
  await p.events.get('message')({source:p.window,origin:'https://example.test',data:{kind:'__streamdeck_media_metadata_v1___command',
    command:{id:'command',title:media.title,target_id:media.browser_media?.target_id,command:operation,...extra}}});
  return p.messages.at(-1).ok;
}
test("metadata assignments publish the latest track without a player event or discovery tick",async()=>{
  class Session {
    #metadata=null;
    get metadata(){return this.#metadata;}
    set metadata(value){if(value===false) throw TypeError("invalid metadata");this.#metadata=value;}
  }
  const session=new Session(),element=player();
  element.paused=true;
  const p=page([element],[],true,{session});
  const original=p.messages.at(-1).media;
  session.metadata={title:"Intermediate"};
  const final={title:"Next",artist:"Artist"};
  session.metadata=final;
  await Promise.resolve();
  expect(session.metadata).toBe(final);
  expect(p.messages.length).toBe(2);
  expect(p.messages.at(-1).media.title).toBe("Next");
  expect(p.messages.at(-1).media.browser_media.target_id).not.toBe(original.browser_media.target_id);
  expect(()=>{session.metadata=false;}).toThrow(/invalid metadata/);
  session.metadata=final;
  await Promise.resolve();
  expect(p.messages.length, "no duplicate or rejected assignment").toBe(2);
  session.metadata=null;
  await Promise.resolve();
  expect(p.messages.at(-1).media.title).toBe("");
});

test("a managed Media Session keeps discovery when it cannot be wrapped",()=>{
  let metadata=null;
  const session=Object.preventExtensions(Object.create({get metadata(){return metadata;},set metadata(v){metadata=v;}}));
  const p=page([],[],true,{session});
  session.metadata={title:"Still observed"};
  p.tick();
  expect(p.messages.at(-1).media.title).toBe("Still observed");
});

test("empty pages do not invent track titles; setPositionState reset clears stale position",()=>{
  const p=page();expect(p.messages.at(-1).media.title).toBe("");
  p.session.metadata={title:"Track",artist:"Artist",artwork:[]};
  p.session.setPositionState({position:45,duration:100});
  p.tick();expect(p.messages.at(-1).media.timeline.position_sec).toBe(45);
  p.events.get("message")({source:p.window,origin:"https://example.test",data:{kind:"__streamdeck_media_metadata_v1___command",command:{id:"1",title:"Track",command:"play-pause"}}});
  expect(p.messages.at(-1).ok).toBe(false);
  p.session.setPositionState();
  p.tick();expect(p.messages.at(-1).media.timeline.position_sec).toBe(undefined);
  p.session.setPositionState({position:70,duration:100});
  p.session.metadata={title:"New track",artist:"Artist",artwork:[]};
  p.tick();expect(p.messages.at(-1).media.timeline.position_sec).toBe(undefined);
});
test("ambiguous media elements do not enable arbitrary controls",()=>{
  const element={currentSrc:"a",readyState:4,paused:false,ended:false};
  const p=page([element,{...element,currentSrc:"b"}]);
  expect(p.messages.at(-1).media.title).toBe("");
});

test('observed Media Session position advances at its rate and holds across pause/resume',()=>{
 const p=page();p.session.metadata={title:'Track',artwork:[]};p.session.playbackState='playing';
 p.session.setPositionState({position:10,duration:100,playbackRate:2});
 p.advance(2000);p.tick();expect(playbackPosition({...p.messages.at(-1).media,source:'chrome'},12000)).toBe(14);
 expect(p.messages.at(-1).media.timeline.updated_at, 'normal playback uses local interpolation').toBe(10000);
 p.session.playbackState='paused';p.tick();
 p.advance(5000);p.tick();expect(p.messages.at(-1).media.timeline.position_sec).toBe(14);
 p.session.playbackState='playing';p.tick();
 p.advance(1000);p.tick();expect(playbackPosition({...p.messages.at(-1).media,source:'chrome'},18000)).toBe(16);
 p.session.setPositionState({duration:100});
 expect(p.messages.at(-1).media.timeline.position_sec).toBe(0);
 expect(p.messages.at(-1).media.playback_rate).toBe(1);
 p.session.setPositionState({});p.tick();expect(p.messages.at(-1).media.timeline.position_sec).toBe(undefined);
});

test('HTML media position, duration, timestamp and seek range are sampled together',()=>{
 const ranges={length:1,start:()=>5,end:()=>90};
 const player={currentSrc:'a',tagName:'VIDEO',readyState:4,paused:false,ended:false,seeking:false,
  currentTime:15,duration:100,playbackRate:1.5,seekable:ranges,buffered:ranges};
 const p=page([player]);
 expect(p.messages.at(-1).media.timeline.position_sec).toBe(15);
 expect(p.messages.at(-1).media.timeline.end_sec).toBe(100);
 expect(p.messages.at(-1).media.timeline.min_seek_sec).toBe(5);
 expect(p.messages.at(-1).media.timeline.max_seek_sec).toBe(90);
 p.advance(1000);player.currentTime=16.5;p.tick();
 expect(playbackPosition({...p.messages.at(-1).media,source:'chrome'},11000)).toBe(16.5);
 expect(p.messages.at(-1).media.timeline.updated_at).toBe(10000);
 player.currentTime=40;p.tick();expect(p.messages.at(-1).media.timeline.position_sec, 'a position discontinuity resynchronizes immediately').toBe(40);
});

test('page favicons follow link changes without replacing media artwork',()=>{
 const icons=[{href:'https://example.test/icon.ico',sizes:{value:'32x32'},type:'image/x-icon'}];
 const p=page([],icons);p.session.metadata={title:'Track',artwork:[{src:'https://example.test/album.png'}]};
 p.tick();expect(p.messages.at(-1).media.favicon_candidates[0].src).toBe(icons[0].href);
 expect(p.messages.at(-1).media.artwork_candidates[0].src).toBe('https://example.test/album.png');
 icons[0].href='https://example.test/changed.png';p.tick();
 expect(p.messages.at(-1).media.favicon_candidates[0].src).toBe(icons[0].href);
});

function openGraphFixture(url='https://example.test/watch?v=current',tagName='VIDEO') {
 const element={...player(),tagName:'VIDEO'};
 element.tagName=tagName;
 const og=[['og:title','Current video'],['og:url',url],
  ['og:image','https://cdn.test/original.jpg'],['og:image:width','1280'],['og:image:height','720'],['og:image:type','image/jpeg']];
 const players=[element],options={url,og},p=page(players,[],true,options);
 p.session.metadata={title:'Current video',artwork:[{src:'https://cdn.test/thumbnail.jpg',sizes:'320x180',type:'image/jpeg'}]};
 p.tick();
 return {p,element,players,og,options};
}

test('Open Graph supplies artwork across sites and audio/video without site-specific APIs',()=>{
 for(const url of ['https://example.test/watch?v=current','https://www.youtube.com/watch?v=abcdefghijk']) for(const tagName of ['AUDIO','VIDEO']) {
  const {p}=openGraphFixture(url,tagName),media=p.messages.at(-1).media;
  expect(media.artwork_candidates[0].src).toBe(p.session.metadata.artwork[0].src);
  expect({...media.artwork_candidates[1]}).toStrictEqual({src:'https://cdn.test/original.jpg',sizes:'1280x720',type:'image/jpeg',source:'opengraph'});
  expect(media.title).toBe('Current video');
  expect(media.artist, 'artwork enrichment must not invent metadata').toBe('');
 }
});

test('canonical OGP URLs permit extra playback parameters but reject different video identities',()=>{
 const canonical='https://www.youtube.com/watch?v=abcdefghijk';
 for(const suffix of ['&t=90s','&list=playlist&index=2','&feature=shared']) {
  const {p,og}=openGraphFixture(canonical+suffix);og[1][1]=canonical;p.tick();
  expect(p.messages.at(-1).media.artwork_candidates.length, suffix).toBe(2);
 }
 for(const url of ['https://www.youtube.com/watch?v=other123456&t=90s',canonical+'&v=other123456',
  'https://other.test/watch?v=abcdefghijk','https://www.youtube.com/playlist?v=abcdefghijk']) {
  const {p,og}=openGraphFixture(url);og[1][1]=canonical;p.tick();
  expect(p.messages.at(-1).media.artwork_candidates.length, url).toBe(1);
 }
});

test('Open Graph rejects stale SPA URLs, mismatched or missing titles and ambiguous players',()=>{
 for(const mismatch of ['url','title','missing-url','missing-title','missing-media-title','no-player','ambiguous']) {
  const {p,og,players}=openGraphFixture();
  if(mismatch==='url') p.address.search='?v=next';
  if(mismatch==='title') og[0][1]='Previous video';
  if(mismatch==='missing-url') og.splice(1,1);
  if(mismatch==='missing-title') og.shift();
  if(mismatch==='missing-media-title') p.session.metadata.title='';
  if(mismatch==='no-player') players.length=0;
  if(mismatch==='ambiguous') players.push(player('other'));
  p.tick();
  const candidates=p.messages.at(-1).media.artwork_candidates;
  expect(candidates.length, mismatch).toBe(1);
  expect(candidates[0].src, mismatch).toBe(p.session.metadata.artwork[0].src);
 }
});

test('Open Graph groups structured image properties and resolves relative and secure URLs',()=>{
 const {p,og}=openGraphFixture();
 og.splice(2,Infinity,
  ['og:image:width','999'], // Orphan structured properties are ignored.
  ['og:image','http://cdn.test/insecure.jpg'],['og:image:secure_url','https://cdn.test/secure.jpg'],
  ['og:image:width','800'],['og:image:height','600'],['og:image:type','image/png'],
  ['og:image:url','/relative.jpg'],
  ['og:image','/last.jpg'],['og:image:width','400'],['og:image:height','300'],
  ['og:video','https://cdn.test/video.mp4'],['og:image:width','100']);
 p.tick();
 expect(Array.from(p.messages.at(-1).media.artwork_candidates,a=>({...a}))).toStrictEqual([
  {...p.session.metadata.artwork[0]},
  {src:'https://cdn.test/secure.jpg',sizes:'800x600',type:'image/png',source:'opengraph'},
  {src:'https://example.test/relative.jpg',sizes:'',type:'',source:'opengraph'},
  {src:'https://example.test/last.jpg',sizes:'400x300',type:'',source:'opengraph'}
 ]);
 p.address.hash='#chapter';p.tick();
 expect(p.messages.at(-1).media.artwork_candidates.length, 'fragments do not change page identity').toBe(4);
});

test('Open Graph ignores invalid image URLs and bounds dimensions, strings and candidates',()=>{
 const {p,og}=openGraphFixture();
 for(const src of ['', 'https://[', 'http://cdn.test/plain.jpg', 'javascript:alert(1)', 'data:image/png;base64,AA==',
  'https://user:password@cdn.test/private.jpg','https://cdn.test/'+ 'x'.repeat(2048)]) {
  og.splice(2,Infinity,['og:image',src]);p.tick();
  expect(p.messages.at(-1).media.artwork_candidates.length, src).toBe(1);
 }
 for(const dimension of ['0','-1','16385','1.5','1e3','Infinity','100junk']) {
  og.splice(2,Infinity,['og:image','/valid.jpg'],['og:image:width',dimension],['og:image:height','720']);p.tick();
  expect(p.messages.at(-1).media.artwork_candidates[1].sizes, dimension).toBe('');
 }
 og.splice(2,Infinity,['og:image','/valid.jpg'],['og:image:secure_url','https://['],['og:image:type','x'.repeat(100)]);p.tick();
 expect(p.messages.at(-1).media.artwork_candidates[1].src).toBe('https://example.test/valid.jpg');
 expect(p.messages.at(-1).media.artwork_candidates[1].type.length).toBe(50);
 og.splice(2,Infinity,...Array.from({length:30},(_,i)=>['og:image',`/cover-${i}.jpg`]));p.tick();
 const candidates=p.messages.at(-1).media.artwork_candidates;
 expect(candidates.length).toBe(16);
 expect(candidates[0].src, 'Media Session retains its slot at the candidate limit').toBe(p.session.metadata.artwork[0].src);
 expect(candidates.at(-1).src).toBe('https://example.test/cover-14.jpg');
 og.splice(2,Infinity,...Array.from({length:126},()=>['og:description','unused']),['og:image','/beyond-limit.jpg']);p.tick();
 expect(p.messages.at(-1).media.artwork_candidates.length, 'only the first 128 OGP tags are inspected').toBe(1);
});

test('Open Graph missing or malformed metadata leaves Media Session artwork available',()=>{
 for(const url of [undefined,'','https://[','https://other.test/watch?v=current','/watch?v=previous','x'.repeat(2049)]) {
  const {p,og}=openGraphFixture();og[1][1]=url;p.tick();
  expect(p.messages.at(-1).media.artwork_candidates.length).toBe(1);
 }
 const {p,og}=openGraphFixture();og.length=0;p.tick();
 expect(p.messages.at(-1).media.artwork_candidates[0].src).toBe(p.session.metadata.artwork[0].src);
 const idle=page([],[],true,{og:[['og:title','Unrelated page'],['og:url','https://example.test'],['og:image','/cover.jpg']]});
 expect({...idle.messages.at(-1).media}, 'OGP does not create a media session').toStrictEqual({title:''});
});

test('Open Graph original artwork reaches the shared bridge without being reduced to the Media Session thumbnail',async()=>{
 const {p}=openGraphFixture();
 const original=await sharp({create:{width:1280,height:720,channels:3,background:'#226688'}}).jpeg().toBuffer();
 const thumbnail=await sharp(original).resize(320,180).jpeg().toBuffer();
 const hooks=rasterWorkerHooks();
 const w=worker(true,url=>url==='https://cdn.test/original.jpg'||url==='https://cdn.test/thumbnail.jpg'
  ?new Response(url.endsWith('/original.jpg')?original:thumbnail,{headers:{'content-type':'image/jpeg'}}):new Response(null,{status:404}),hooks);
 w.send(p.messages.at(-1).media);
 // The thumbnail is published before the asynchronous OGP comparison finishes.
 for(let i=0;i<100&&(!w.requests.length||w.busy());i++) await new Promise(resolve=>setTimeout(resolve,10));
 expect(w.busy(), 'artwork processing must complete before inspecting the final update').toBe(0);
 const delivered=w.requests.map(request=>JSON.parse(request.options.body)).map(body=>body.media).filter(media=>media?.artwork_data_url).at(-1);
 expect(delivered, 'completed artwork is published without another page event').toBeTruthy();
 const image=await sharp(Buffer.from(delivered.artwork_data_url.split(',')[1],'base64')).metadata();
 expect([image.width,image.height]).toStrictEqual([1280,720]);
 expect(w.images.filter(image=>image.url.startsWith('https://cdn.test/')).map(image=>image.url)).toStrictEqual(['https://cdn.test/thumbnail.jpg','https://cdn.test/original.jpg']);
 hooks.assertClosed();
});

test('TVer style precomposed touch icons are collected for videos without Media Session metadata',()=>{
 const icons=[{rel:'apple-touch-icon-precomposed',href:'https://tver.jp/apple-touch-icon-precomposed.png'},
  {rel:'icon',href:'https://tver.jp/favicon.ico'},
  {rel:'manifest',href:'https://tver.jp/manifest.webmanifest'}];
 const player={currentSrc:'video',tagName:'VIDEO',readyState:4,paused:false,ended:false,currentTime:1,duration:10,seekable:{length:0}};
 const p=page([player],icons),media=p.messages.at(-1).media;
 expect(media.title).toBe('');
 expect(Array.from(media.favicon_candidates,a=>a.src)).toStrictEqual(icons.slice(0,2).map(a=>a.href));
 expect(media.artwork_candidates.length).toBe(0);
});

test('media target IDs stay stable across timeline and playback changes without exposing source URLs',async()=>{
 const element=player(),p=page([element]);
 const first=p.messages.at(-1).media,id=first.browser_media.target_id;
 expect(id).toMatch(/^[A-Za-z0-9_-]{1,100}$/);
 expect(JSON.stringify(first).includes(element.currentSrc)).toBe(false);
 p.advance(1000);element.currentTime=11;element.playbackRate=1.5;element.duration=120;p.tick();
 expect(p.messages.at(-1).media.browser_media.target_id).toBe(id);
 expect(await command(p,first)).toBe(true);expect(element.paused).toBe(true);
 expect(p.messages.at(-2).media.browser_media.target_id).toBe(id);
 expect(await command(p,first)).toBe(true);expect(element.paused).toBe(false);
 expect(await command(p,first,'seek',{position:40})).toBe(true);expect(element.currentTime).toBe(40);
 expect(await command(p,first,'stop')).toBe(true);expect(element.paused).toBe(true);expect(element.currentTime).toBe(0);
 expect(p.messages.at(-2).media.browser_media.target_id).toBe(id);
});

test('queued commands cannot operate a different track with the same title',async()=>{
 for(const field of ['title','artist','album']) {
  const element=player(),p=page([element]);
  p.session.metadata={title:'Same title',artist:'Artist A',album:'Album A',artwork:[]};p.tick();
  const previous=p.messages.at(-1).media;
  p.session.metadata={...p.session.metadata,[field]:'Changed'};
  expect(await command(p,previous), field).toBe(false);
  expect(element.paused, `${field}: stale command must not pause the new track`).toBe(false);
  const fresh=p.messages.findLast(message=>message.media).media;
  expect(fresh.browser_media.target_id, field).not.toBe(previous.browser_media.target_id);
  expect(await command(p,fresh), `${field}: fresh commands remain available`).toBe(true);
 }
});

test('same-title and untitled source replacements invalidate queued commands',async()=>{
 for(const titled of [false,true]) for(const replace of ['source','element','stream']) {
  const players=[player()],p=page(players);
  if(titled) p.session.metadata={title:'Same title',artist:'Artist',artwork:[]};
  p.tick();const previous=p.messages.at(-1).media;
  if(replace==='source') players[0].currentSrc='https://media.test/private-b?token=secret';
  else if(replace==='element') players[0]=player();
  else players[0].srcObject={};
  expect(await command(p,previous), `${titled}/${replace}`).toBe(false);
  expect(players[0].paused).toBe(false);
  const fresh=p.messages.findLast(message=>message.media).media;
  expect(fresh.browser_media.target_id).not.toBe(previous.browser_media.target_id);
  expect(await command(p,fresh)).toBe(true);
 }
});

test('ambiguous selection expires an old media target and commands without target IDs are rejected',async()=>{
 const element=player(),players=[element],p=page(players),previous=p.messages.at(-1).media;
 expect(await command(p,previous,'play-pause',{target_id:undefined})).toBe(false);
 expect(element.paused).toBe(false);
 players.push(player('other'));p.tick();
 expect(await command(p,previous)).toBe(false);
 players.pop();p.tick();
 const fresh=p.messages.at(-1).media;
 expect(fresh.browser_media.target_id).not.toBe(previous.browser_media.target_id);
 expect(await command(p,previous)).toBe(false);
 expect(await command(p,fresh)).toBe(true);
});

test('idle pages send no recurring traffic; normal playback resynchronizes every five seconds',()=>{
 const idle=page(),element=player(),playing=page([element]);
 for(let second=1;second<=60;second++) {
   idle.advance(1000);idle.tick();playing.advance(1000);element.currentTime=10+second;playing.tick();
 }
 expect(idle.messages.length).toBe(1);
 expect(playing.messages.length).toBe(13);
 element.paused=true;playing.tick();expect(playing.messages.at(-1).media.playback_state).toBe('paused');
 element.currentTime=5;playing.tick();expect(playing.messages.at(-1).media.timeline.position_sec).toBe(5);
});

test('older transport retains one-second command polling while modern transport is negotiated',()=>{
 const element=player(),p=page([element],[],false);
 for(let second=1;second<=5;second++) {p.advance(1000);element.currentTime=10+second;p.tick();}
 expect(p.messages.length).toBe(6);
});

test("track commands follow successful Media Session registrations and the displayed player",async()=>{
  const audio=player(),calls=[];
  const p=page([audio],[],true,{register(action,handler){if(handler===false) throw TypeError();}});
  const latest=()=>p.messages.findLast(m=>m.media).media;
  expect(latest().controls.next).toBe(false);
  p.session.setActionHandler("nexttrack",({action})=>calls.push(action));
  await Promise.resolve();
  expect(latest().controls.next).toBe(true);
  expect(latest().controls.previous).toBe(false);
  expect(()=>p.session.setActionHandler("nexttrack",false)).toThrow();
  expect(await command(p,latest(),"next")).toBe(true);
  p.session.setActionHandler("previoustrack",({action})=>calls.push(action));
  await Promise.resolve();
  expect(await command(p,latest(),"previous")).toBe(true);
  const old=latest();
  p.session.setActionHandler("nexttrack",null);
  await Promise.resolve();
  expect(latest().controls.next).toBe(false);
  expect(await command(p,old,"next")).toBe(false);
  audio.currentSrc="https://media.test/new";
  expect(await command(p,old,"previous")).toBe(false);
  expect(calls).toStrictEqual(["nexttrack","previoustrack"]);
  const ambiguous=page([player(),player()]);
  ambiguous.session.setActionHandler("nexttrack",()=>expect.fail(undefined));
  await Promise.resolve();
  expect(ambiguous.messages.at(-1).media.controls?.next??false).toBe(false);
});

test("replacing a track handler in one turn never publishes a temporary loss of controls",async()=>{
  const audio=player(),calls=[],p=page([audio]);
  p.session.setActionHandler("nexttrack",()=>calls.push("old"));
  await Promise.resolve();
  const displayed=p.messages.at(-1).media;
  const before=p.messages.length;
  p.session.setActionHandler("nexttrack",null);
  p.session.setPositionState({duration:100,position:10});
  p.session.setActionHandler("nexttrack",()=>calls.push("new"));
  await Promise.resolve();
  expect(p.messages.length, "no change to the published controls").toBe(before);
  expect(await command(p,displayed,"next")).toBe(true);
  expect(calls).toStrictEqual(["new"]);
  expect(audio.paused).toBe(false);
});

test("prototype registration and removal affect only the current Media Session",async()=>{
  class Session {
    setActionHandler(action,handler) {
      if(handler===false) throw new TypeError();
      return action;
    }
  }
  const session=new Session(),other=new Session(),calls=[];
  const p=page([player()],[],true,{session});
  const register=Session.prototype.setActionHandler;
  const latest=()=>p.messages.findLast(m=>m.media).media;
  expect(register.call(session,"nexttrack",({action})=>calls.push(action))).toBe("nexttrack");
  register.call(other,"nexttrack",null);
  expect(()=>session.setActionHandler("nexttrack",false)).toThrow(TypeError);
  await Promise.resolve();
  expect(latest().controls.next).toBe(true);
  expect(await command(p,latest(),"next")).toBe(true);
  const old=latest();
  register.call(session,"nexttrack",null);
  await Promise.resolve();
  expect(latest().controls.next).toBe(false);
  expect(await command(p,old,"next")).toBe(false);
  expect(calls).toStrictEqual(["nexttrack"]);
});

test('an ended element cannot report playback even if paused is false',()=>{
 const p=page([{...player(),ended:true}]);
 expect(p.messages.at(-1).media.playback_state).toBe('paused');
});

test('speed ticks accumulate on the targeted player and stay within bounds',async()=>{
 const element=player(),p=page([element]),first=p.messages.at(-1).media;
 expect(first.controls.rate).toBe(true);
 for(const [ticks,expected] of [[1,1.25],[2,1.75],[-40,0.1],[1,0.25],[-1,0.1],[4,1],[40,10],[-36,1]]) {
  expect(await command(p,first,'rate',{ticks})).toBe(true);
  expect(element.playbackRate).toBe(expected);
 }
 for(const ticks of [0,1.5,41,'1']) expect(await command(p,first,'rate',{ticks})).toBe(false);
 expect(await command(p,first,'rate',{ticks:-1,target_id:'stale'})).toBe(false);
 expect(element.playbackRate).toBe(1);
});

test('speed steps are validated and fractional adjustments stay on the selected scale',async()=>{
 const element=player(),p=page([element]),first=p.messages.at(-1).media;
 const adjust=(ticks,step_hundredths)=>command(p,first,'rate',{ticks,step_hundredths});
 for(const step of [5,10,20,25,50,100]) {
  expect(await adjust(1,step)).toBe(true);
  expect(element.playbackRate).toBe((100+step)/100);
  expect(await adjust(-1,step)).toBe(true);
  expect(element.playbackRate).toBe(1);
 }
 for(const bad of [null,0,-5,3,101,'10']) expect(await adjust(1,bad)).toBe(false);
 expect(element.playbackRate).toBe(1);
 await adjust(-20,5);
 expect(element.playbackRate).toBe(0.1);
 await adjust(1,5);
 expect(element.playbackRate).toBe(0.15);
 for(let i=0;i<17;i++) await adjust(1,5);
 expect(element.playbackRate).toBe(1);
});

test('one press resets only the matching player to normal speed without resuming it',async()=>{
 const element=player(),p=page([element]),first=p.messages.at(-1).media;
 element.paused=true;
 for(const rate of [0.1,1,1.37,10]) {
  element.playbackRate=rate;
  expect(await command(p,first,'rate-reset',{target_id:'stale'})).toBe(false);
  expect(element.playbackRate).toBe(rate);
  expect(await command(p,first,'rate-reset')).toBe(true);
  expect(element.playbackRate).toBe(1);
  expect(element.paused).toBe(true);
 }
});
