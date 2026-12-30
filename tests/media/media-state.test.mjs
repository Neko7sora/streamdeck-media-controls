import {expect, afterEach, test, vi} from "vitest";
import * as state from "../../app/src/media/media-state.ts";
import * as model from "../../app/src/media/media-model.ts";
import * as validation from "../../app/src/media/media-validation.ts";
import {startNative} from "../../app/src/native/native-client.ts";

vi.mock(import("../../app/src/native/native-client.ts"), () => ({startNative:vi.fn()}));

async function withNativeSnapshots(...snapshots) {
  vi.resetModules();
  vi.mocked(startNative).mockImplementation(receive=>{
    const [first,...rest]=snapshots;
    receive(first);
    for(const next of rest) queueMicrotask(()=>receive(next));
    return ()=>{};
  });
  return import("../../app/src/media/media-state.ts");
}

afterEach(()=>vi.useRealTimers());

test('display interpolation ticks do not trigger inspector collection work; state changes and expiry do',()=>{
  const frames=[];
  let changes=0;const stopFrame=state.subscribe(update=>frames.push(update)),stopChanges=state.subscribeChanges(()=>changes++);
  state.publish(false);expect(frames).toStrictEqual(["tick"]);expect(changes).toBe(0);
  state.ingestChrome(33,0,{title:'Track'},1,'doc');expect(changes).toBe(1);
  state.chromeSessions(Date.now()+state.CHROME_TTL);expect(changes).toBe(2);
  expect(frames, "a read that expires a session also refreshes static keys").toStrictEqual(["tick","change","change"]);
  expect(state.ingestChrome(33,0,null,2,'doc')).toBe(true);
  expect(state.ingestChrome(33,0,{title:''},3,'doc')).toBe(true);
  expect(frames.length).toBe(3);expect(changes).toBe(2);
  stopFrame();stopChanges();
});

test("the 250 ms poll promotes an expired Chrome session to one display change",async t=>{
  const media=await withNativeSnapshots({current:null,sessions:[]});
  vi.useFakeTimers({toFake:["Date","setInterval","clearInterval"],now:10000});
  const frames=[];
  t.onTestFinished(media.startMediaPolling(expect.fail));
  t.onTestFinished(media.subscribe(update=>frames.push(update)));
  media.ingestChrome(1,0,{title:"Track"},1,"doc");
  vi.advanceTimersByTime(media.CHROME_TTL-250);
  expect(frames[0]).toBe("change");
  expect(frames.slice(1).every(update=>update==="tick")).toBeTruthy();
  frames.length=0;
  vi.advanceTimersByTime(250);
  expect(frames).toStrictEqual(["change"]);
  expect(media.currentMedia()).toBe(null);
  vi.advanceTimersByTime(250);
  expect(frames).toStrictEqual(["change","tick"]);
});

test("a heartbeat extends only its own cached session across staggered expirations",async t=>{
  const media=await withNativeSnapshots();
  vi.useFakeTimers({toFake:["Date"],now:10000});
  const first="chrome:1:0:a",second="chrome:2:0:b";
  media.ingestChrome(1,0,{title:"First"},1,"a");
  vi.setSystemTime(11000);
  media.ingestChrome(2,0,{title:"Second"},1,"b");
  vi.setSystemTime(12000);
  media.ingestChrome(1,0,{title:"First"},2,"a");
  const cached=media.currentMedia(first);
  expect(cached.title).toBe("First");
  expect(media.currentMedia(second).title).toBe("Second");
  const changes=[];
  t.onTestFinished(media.subscribeChanges(()=>changes.push(media.chromeSessions().map(item=>item.title))));
  vi.setSystemTime(10000+media.CHROME_TTL);
  expect(media.currentMedia(first)).toBe(cached);
  expect(changes).toStrictEqual([]);
  vi.setSystemTime(11000+media.CHROME_TTL);
  expect(media.currentMedia(second)).toBeNull();
  expect(media.currentMedia(first).title).toBe("First");
  vi.setSystemTime(12000+media.CHROME_TTL);
  expect(media.currentMedia(first)).toBeNull();
  expect(changes).toStrictEqual([["First"],[]]);
});

test("shared Windows and Chrome display data changes on every new sample, ambiguity or expiry",async t=>{
  const native={source:"windows",session_id:"windows",title:"Track",artist:"Artist",app_id:"chrome.exe",
    artwork_data_url:"data:image/png;base64,AAAA",controls:{toggle:true}};
  const media=await withNativeSnapshots({current:native,sessions:[native]});
  vi.useFakeTimers({toFake:["Date","setInterval","clearInterval"],now:10000});
  t.onTestFinished(media.startMediaPolling(expect.fail));
  const page={title:"Track",artist:"Artist",artwork_data_url:"data:image/png;base64,AQ==",controls:{toggle:false}};
  const tab="chrome:1:0:doc";
  media.ingestChrome(1,0,page,1,"doc");
  const auto=media.currentMedia(),chosen=media.currentMedia(tab);
  expect(auto.artwork_data_url).toBe(page.artwork_data_url);
  expect(auto.controls.toggle).toBe(true);
  expect(chosen.fallback_artwork_data_url).toBe(native.artwork_data_url);
  media.publish(false);
  expect(media.currentMedia(), "the same merged item is shared between display ticks").toBe(auto);
  expect(media.currentMedia(tab)).toBe(chosen);
  const updated={...page,artwork_data_url:"data:image/png;base64,Ag==",controls:{toggle:true}};
  media.ingestChrome(1,0,updated,2,"doc");
  expect(media.currentMedia().artwork_data_url).toBe(updated.artwork_data_url);
  expect(media.currentMedia(tab).controls.toggle).toBe(true);
  media.ingestChrome(2,0,updated,1,"other");
  expect(media.currentMedia().artwork_data_url, "ambiguous tabs cannot enrich Windows").toBe(native.artwork_data_url);
  expect(media.currentMedia(tab).fallback_artwork_data_url).toBe(undefined);
  media.ingestChrome(2,0,null,2,"other");
  expect(media.currentMedia().artwork_data_url).toBe(updated.artwork_data_url);
  expect(media.currentMedia(tab).session_id).toBe(tab);
  vi.setSystemTime(10000+media.CHROME_TTL); // No interval callback before the next command.
  expect(media.currentMedia(tab), "a cached command target cannot outlive its document").toBe(null);
  expect(media.currentMedia().artwork_data_url).toBe(native.artwork_data_url);
});

test("native updates replace both automatic and pinned results before notifying subscribers",async t=>{
  const first={source:"windows",session_id:"player",title:"First",controls:{toggle:true}};
  const next={...first,title:"Next",controls:{toggle:false}};
  const media=await withNativeSnapshots({current:first,sessions:[first]},{current:next,sessions:[next]},{current:null,sessions:[]});
  const results=[];
  t.onTestFinished(media.subscribeChanges(()=>{
    const auto=media.currentMedia(),pinned=media.currentMedia("player");
    results.push([auto?.title,pinned?.title,pinned?.controls.toggle]);
  }));
  t.onTestFinished(media.startMediaPolling(expect.fail));
  await Promise.resolve();
  expect(results).toStrictEqual([["First","First",true],["Next","Next",false],[undefined,undefined,undefined]]);
  expect(media.currentMedia("player")).toBe(null);
});

test("frame isolation, out-of-order rejection, explicit clear and expiry",()=>{
  expect(state.ingestChrome(1,0,{title:"Music",artist:"A",playback_state:"playing"},20)).toBe(true);
  state.ingestChrome(1,1,{title:""},21);
  expect(state.currentMedia().title).toBe("Music");
  state.ingestChrome(1,0,{title:"Old"},19);
  expect(state.currentMedia().title).toBe("Music");
  expect(state.availableSessions().length).toBe(1);
  state.ingestChrome(1,2,{title:"Other",playback_state:"paused"},30);
  expect(state.currentMedia("chrome:1:2").title).toBe("Other");
  expect(state.currentMedia("chrome:99:0")).toBe(null);
  state.ingestChrome(1,0,null,31);
  expect(state.currentMedia().title).toBe("Other");
  state.chromeSessions(Date.now()+state.CHROME_TTL+1);
  expect(state.currentMedia()).toBe(null);
  state.ingestChrome(2,0,{title:"Before navigation"},40,"doc1");
  state.ingestChrome(2,0,{title:"After navigation"},41,"doc2");
  expect(state.currentMedia("chrome:2:0:doc1")).toBe(null);
  expect(state.currentMedia("chrome:2:0:doc2").title).toBe("After navigation");
  state.ingestChrome(2,0,{title:"Late old document"},40,"doc1");
  state.ingestChrome(2,0,null,41,"doc1");
  expect(state.currentMedia("chrome:2:0:doc1")).toBe(null);
  expect(state.currentMedia("chrome:2:0:doc2").title).toBe("After navigation");
  state.chromeSessions(Date.now()+state.CHROME_TTL+1);
});
test("matching is conservative when artist missing, albums differ or tabs ambiguous",()=>{
  const w={source:"windows",app_id:"chrome.exe",title:"Song",artist:"Artist",session_id:"w"};
  const c={source:"chrome",title:"Song",artist:"Artist",session_id:"c",album:"Album"};
  expect(model.sameTrack(w,{...c,artist:""})).toBe(false);
  expect(model.sameTrack({...w,album:"Another"},c)).toBe(false);
  expect(model.chooseCurrent({current:w,sessions:[w]},[c,{...c,session_id:"c2"}])).toBe(w);
  expect(model.chooseCurrent({current:w,sessions:[w]},[c]).album).toBe("Album");
  expect(model.chooseCurrent({current:w,sessions:[w]},[c],"disconnected")).toBe(null);
});

test('Chrome profiles isolate matching tab IDs, sequences, navigation and removal',()=>{
  const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const session=(client,document='doc')=>`chrome:${client}:7:0:${document}`;
  state.ingestChrome(7,0,{title:'Profile A'},100,'doc',a);
  state.ingestChrome(7,0,{title:'Profile B'},1,'doc',b);
  expect(state.currentMedia(session(a)).title).toBe('Profile A');
  expect(state.currentMedia(session(b)).title).toBe('Profile B');
  expect(state.currentMedia(session(a)).client_id).toBe(a);
  state.ingestChrome(7,0,{title:'B navigated'},2,'next',b);
  expect(state.currentMedia(session(b))).toBe(null);
  expect(state.currentMedia(session(b,'next')).title).toBe('B navigated');
  expect(state.currentMedia(session(a)).title).toBe('Profile A');
  state.ingestChrome(7,0,null,3,'next',b);
  expect(state.currentMedia(session(b,'next'))).toBe(null);
  expect(state.currentMedia(session(a)).title).toBe('Profile A');
  state.ingestChrome(7,0,null,101,'doc',a);
});

test("auto target is shared and stable while Chrome tabs publish alternating heartbeats",()=>{
 let now=100000;
 vi.spyOn(Date,"now").mockImplementation(()=>now);
 try {
  const a={title:"A",playback_state:"playing"},b={title:"B",playback_state:"playing"};
  state.ingestChrome(10,0,a,1,"doc-a");
  expect(state.currentMedia().session_id).toBe("chrome:10:0:doc-a");
  state.ingestChrome(11,0,b,1,"doc-b");
  for(let tick=2;tick<8;tick++) {
   now+=1000;
   state.ingestChrome(11,0,b,tick,"doc-b");
   expect(state.currentMedia().session_id).toBe("chrome:10:0:doc-a");
   expect(state.currentMedia("chrome:11:0:doc-b").title).toBe("B");
   now+=100;
   state.ingestChrome(10,0,{...a,title:`A ${tick}`,timeline:{position_sec:tick}},tick,"doc-a");
   expect(state.currentMedia().title).toBe(`A ${tick}`);
   expect(state.currentMedia().timeline.position_sec).toBe(tick);
  }
  state.ingestChrome(10,0,{...a,playback_state:"paused"},8,"doc-a");
  expect(state.currentMedia().session_id).toBe("chrome:11:0:doc-b");
  state.ingestChrome(10,0,a,9,"doc-a");
  expect(state.currentMedia().session_id).toBe("chrome:11:0:doc-b");
  state.ingestChrome(11,0,null,10,"doc-b");
  expect(state.currentMedia().session_id).toBe("chrome:10:0:doc-a");
  now+=state.CHROME_TTL;
  expect(state.currentMedia()).toBe(null);
  state.ingestChrome(10,0,a,11,"new-document");
  expect(state.currentMedia("chrome:10:0:doc-a")).toBe(null);
  expect(state.currentMedia().session_id).toBe("chrome:10:0:new-document");
 } finally {
  state.chromeSessions(now+state.CHROME_TTL);
  state.currentMedia();
 }
});
test("timeline distinguishes unavailable from zero and uses start offsets",()=>{
  expect(model.progress(null)).toStrictEqual({position:null,duration:null,percent:null});
  expect(model.progress({timeline:{start_sec:60,position_sec:90,end_sec:120}})).toStrictEqual({position:30,duration:60,percent:50});
  expect(model.progress({timeline:{position_sec:0,end_sec:0}}).percent).toBe(null);
});
test("untrusted media fields are individually sanitized",()=>{
  expect(validation.validateMedia([],"chrome")).toBe(null);
  const m=validation.validateMedia({title:"a".repeat(1000),timeline:{position_sec:Infinity,end_sec:"5"},controls:{toggle:true,seek:"true"},browser_media:{volume:100,muted:"false",seekable_ranges:[[0,2],[2,1],[0,Infinity]]},artwork_candidates:[{src:"https://example.com",sizes:{bad:true}}]},"chrome");
  expect(m.title.length).toBe(500);expect(m.timeline.position_sec).toBe(null);expect(m.timeline.end_sec).toBe(null);
  expect(m.controls).toStrictEqual({toggle:true});expect(m.browser_media.volume).toBe(undefined);expect(m.browser_media.muted).toBe(undefined);
  expect(m.browser_media.seekable_ranges).toStrictEqual([[0,2]]);expect(m.artwork_candidates[0].sizes).toBe("");
  expect(()=>validation.validateSnapshot({sessions:"wrong"})).toThrow();
  expect(()=>validation.validateSnapshot({current:null,sessions:Array(129).fill({})})).toThrow();
});

test('Chrome media target IDs survive ingestion and malformed IDs are not accepted',()=>{
 const media={title:'Track',browser_media:{element_type:'audio',target_id:'media-12'}};
 state.ingestChrome(21,0,media,1,'document');
 expect(state.currentMedia('chrome:21:0:document').browser_media.target_id).toBe('media-12');
 state.ingestChrome(21,0,{...media,browser_media:{...media.browser_media,target_id:'media-13'}},2,'document');
 expect(state.currentMedia('chrome:21:0:document').browser_media.target_id, 'the same page can replace its media element').toBe('media-13');
 for(const target_id of [undefined,null,12,'','x'.repeat(101),'https://private.test/media']) {
  expect(validation.validateMedia({...media,browser_media:{...media.browser_media,target_id}},'chrome').browser_media.target_id).toBe(undefined);
 }
 expect(validation.validateMedia(media,'windows').browser_media).toBe(undefined);
 state.clearChromeSessions();
 expect(state.currentMedia('chrome:21:0:document'), 'disconnect clears cached targets immediately').toBe(null);
});

test('subscriber failures are isolated and expiry checks avoid re-entrancy',()=>{
 state.ingestChrome(35,0,{title:"Expiring"},1,"doc");
 let delivered=0,changes=0,depth=0,maxDepth=0;
 const stopBad=state.subscribe(()=>{throw new Error('listener failed');});
 const stopGood=state.subscribe(()=>{delivered++;});
 const stopBadChange=state.subscribeChanges(()=>{throw new Error('change failed');});
 const stopReentrant=state.subscribeChanges(()=>{
   changes++;
   maxDepth=Math.max(maxDepth,++depth);
   state.chromeSessions(Date.now()+state.CHROME_TTL);
   depth--;
 });
 try {
   state.publish(true);
   expect(delivered).toBe(2);
   expect(changes, "expiry queues a second notification").toBe(2);
   expect(maxDepth, "the current notification finishes before the next one starts").toBe(1);
 } finally {
   stopBad();stopGood();stopBadChange();stopReentrant();
 }
});
