import {expect, test} from 'vitest';
import {load} from '../support/load.mjs';
const {MediaSeeking,seekPosition}=await load('media/media-seek');
const media={source:'windows',session_id:'A',title:'Track',playback_state:'paused',controls:{seek:true},
 timeline:{updated_at:10000,start_sec:10,position_sec:50,end_sec:110,min_seek_sec:10,max_seek_sec:110}};

test('rapid ticks accumulate and coalesce while one seek is pending',async()=>{
 const dial=new MediaSeeking(),sent=[];
 let release;
 const send=async position=>{sent.push(position);if(sent.length===1) await new Promise(resolve=>{release=resolve;});};
 const first=dial.seekBy('dial',media,5,send,10000);
 const second=dial.seekBy('dial',media,15,send,10010);
 const third=dial.seekBy('dial',media,-5,send,10020);
 expect(sent).toStrictEqual([55]);
 release();await Promise.all([first,second,third]);
 expect(sent).toStrictEqual([55,65]);
 // Repeated GSMTC polling is not a new position sample.
 await dial.seekBy('dial',{...media,observed_at:10500},5,send,10500);
 expect(sent.at(-1)).toBe(70);
 // A true provider update replaces the cached target.
 await dial.seekBy('dial',{...media,timeline:{...media.timeline,updated_at:11000,position_sec:80}},5,send,11000);
 expect(sent.at(-1)).toBe(85);
});

test('keys and dials share in-flight seeks only within the same session',async()=>{
 const seeking=new MediaSeeking(),sent=[],gate=Promise.withResolvers();
 const send=async position=>{sent.push(['A',position]);await gate.promise;};
 const first=seeking.seekBy('dial',media,5,send,10000);
 const back=seeking.seekBy('back',media,-10,send,10001);
 seeking.clear('dial'); // The key now owns the queued destination.
 await seeking.seekBy('other',{...media,session_id:'B'},10,async p=>sent.push(['B',p]),10002);
 expect(sent).toStrictEqual([['A',55],['B',60]]);
 gate.resolve();
 await Promise.all([first,back]);
 expect(sent).toStrictEqual([['A',55],['B',60],['A',45]]);
});

test('a dial changing sessions drops its queued seek on the old session',async()=>{
 const seeking=new MediaSeeking(),sent=[],gate=Promise.withResolvers();
 const send=async position=>{sent.push(['A',position]);await gate.promise;};
 const first=seeking.seekBy('key',media,5,send,10000);
 const queued=seeking.seekTo('dial',media,80,send,10001);
 const switched=seeking.seekBy('dial',{...media,session_id:'B'},-5,async p=>sent.push(['B',p]),10002);
 gate.resolve();
 await Promise.all([first,queued,switched]);
 expect(sent).toStrictEqual([['A',55],['B',45]]);
});

test('position samples observed while seeking do not discard later accumulated ticks',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const send=async position=>{sent.push(position);if(sent.length===1) await new Promise(resolve=>{release=resolve;});};
 const first=dial.seekBy('dial',media,5,send,10000);
 // The provider reports the first seek before the next queued seek finishes.
 const acknowledged={...media,timeline:{...media.timeline,updated_at:10001,position_sec:55}};
 const second=dial.seekBy('dial',acknowledged,5,send,10001);
 release();await Promise.all([first,second]);
 await dial.seekBy('dial',acknowledged,5,send,10002);
 expect(sent, 'an already-observed sample must not rewind the accumulated target').toStrictEqual([55,60,65]);
 // An external position change after the queue drains still replaces the base.
 const moved={...media,timeline:{...media.timeline,updated_at:10003,position_sec:80}};
 await dial.seekBy('dial',moved,5,send,10003);
 expect(sent.at(-1)).toBe(85);
});

test('seek bounds respect nonzero starts, browser gaps and unsupported sessions',()=>{
 expect(seekPosition(media,-100)).toBe(10);
 expect(seekPosition(media,500)).toBe(110);
 const browser={...media,source:'chrome',browser_media:{seekable_ranges:[[10,30],[60,110]]}};
 expect(seekPosition(browser,40)).toBe(30);
 expect(seekPosition(browser,55)).toBe(60);
 expect(()=>seekPosition({...media,controls:{seek:false}},50)).toThrow(/unavailable/);
 expect(()=>seekPosition({...media,timeline:{min_seek_sec:10,max_seek_sec:10}},50)).toThrow(/unavailable/);
 expect(()=>seekPosition(media,NaN)).toThrow(/unavailable/);
});

test('browser seeks stay within both the timeline and the reported ranges',()=>{
 const browser={...media,source:'chrome',browser_media:{seekable_ranges:[[0,20],[90,150]]}};
 expect(seekPosition(browser,0)).toBe(10);
 expect(seekPosition(browser,150)).toBe(110);
 expect(()=>seekPosition({...browser,browser_media:{seekable_ranges:[[120,150]]}},100)).toThrow(/unavailable/);
});

test('a tick following a tap in a gap starts from the snapped position',async()=>{
 const seeking=new MediaSeeking(),sent=[],gate=Promise.withResolvers();
 const browser={...media,source:'chrome',browser_media:{seekable_ranges:[[10,30],[60,110]]}};
 const send=async position=>{sent.push(position);await gate.promise;};
 const tap=seeking.seekTo('dial',browser,50,send,10000);
 const tick=seeking.seekBy('dial',browser,5,send,10001);
 expect(sent).toStrictEqual([60]);
 gate.resolve();
 await Promise.all([tap,tick]);
 expect(sent).toStrictEqual([60,65]);
 await seeking.seekTo('dial',browser,40,send,10002);
 await seeking.seekBy('back',browser,-5,send,10003);
 expect(sent.slice(2)).toStrictEqual([30,25]);
});

test('a single reverse tick moves away from the actual seekable limits',async()=>{
 const seeking=new MediaSeeking(),sent=[],send=async position=>{sent.push(position);};
 const browser={...media,source:'chrome',browser_media:{seekable_ranges:[[0,5],[20,90],[115,120]]}};
 for(const [index,delta] of [200,-5,-200,5].entries()) {
  await seeking.seekBy('dial',browser,delta,send,10000+index);
 }
 expect(sent).toStrictEqual([90,85,20,25]);
});

test('small ticks accumulate across browser seek gaps without repeating the same command',async()=>{
 const dial=new MediaSeeking(),sent=[],send=async p=>{sent.push(p);};
 const browser={...media,source:'chrome',timeline:{...media.timeline,position_sec:30},
  browser_media:{seekable_ranges:[[10,30],[60,110]]}};
 for(let tick=0;tick<4;tick++) await dial.seekBy('dial',browser,5,send,10000+tick);
 expect(sent).toStrictEqual([30,60]);
 for(let tick=0;tick<4;tick++) await dial.seekBy('dial',browser,-5,send,10010+tick);
 expect(sent).toStrictEqual([30,60,30]);
 // Overshooting the outer limits must not accumulate unreachable time.
 await dial.seekBy('dial',browser,500,send,10020);
 await dial.seekBy('dial',browser,-5,send,10021);
 expect(sent.slice(-2)).toStrictEqual([110,105]);
 await dial.seekBy('dial',browser,-500,send,10022);
 await dial.seekBy('dial',browser,5,send,10023);
 expect(sent.slice(-2)).toStrictEqual([10,15]);
});

test('paused browser heartbeats preserve gap accumulation until the position or ranges change',async()=>{
 const dial=new MediaSeeking(),sent=[],send=async p=>{sent.push(p);};
 const browser={...media,source:'chrome',timeline:{...media.timeline,position_sec:30},
  browser_media:{seekable_ranges:[[10,30],[60,110]]}};
 for(let tick=0;tick<4;tick++) {
  const now=10000+tick*1000;
  await dial.seekBy('dial',{...browser,timeline:{...browser.timeline,updated_at:now}},5,send,now);
 }
 expect(sent).toStrictEqual([30,60]);
 const moved={...browser,timeline:{...browser.timeline,position_sec:80,updated_at:14000}};
 await dial.seekBy('dial',moved,-5,send,14000);
 expect(sent.at(-1)).toBe(75);
 const newRanges={...moved,browser_media:{seekable_ranges:[[10,30],[80,110]]}};
 await dial.seekBy('dial',newRanges,5,send,14001);
 expect(sent.at(-1)).toBe(85);
});

test('queued seeks use the latest browser ranges while a command is pending',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const browser={...media,source:'chrome',timeline:{...media.timeline,position_sec:30},
  browser_media:{seekable_ranges:[[10,30],[60,110]]}};
 const send=async p=>{sent.push(p);if(sent.length===1) await new Promise(resolve=>{release=resolve;});};
 const first=dial.seekBy('dial',browser,5,send,10000);
 const next={...browser,browser_media:{seekable_ranges:[[10,30],[80,110]]}};
 const second=dial.seekBy('dial',next,30,send,10001);
 release();await Promise.all([first,second]);
 expect(sent).toStrictEqual([30,80]);
});

test('failed operations, track changes, disappearance and stale targets reset the base',async()=>{
 const dial=new MediaSeeking(),sent=[],send=async p=>{sent.push(p);};
 await expect(dial.seekBy('dial',media,5,async()=>{throw Error('rejected');},10000)).rejects.toThrow(/rejected/);
 await dial.seekBy('dial',media,5,send,10001);expect(sent.at(-1)).toBe(55);
 await dial.seekBy('dial',{...media,title:'New track'},5,send,10002);expect(sent.at(-1)).toBe(55);
 dial.clear('dial');
 await dial.seekBy('dial',media,-5,send,10003);expect(sent.at(-1)).toBe(45);
 await dial.seekBy('dial',media,5,send,13000);expect(sent.at(-1)).toBe(55);
 await expect(dial.seekBy('dial',{...media,timeline:{...media.timeline,position_sec:null}},5,send,13001)).rejects.toThrow(/position unavailable/);
 expect(sent.length).toBe(4);
});

test('clearing an in-flight dial prevents queued seeks after disappearance',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const first=dial.seekBy('dial',media,5,async p=>{sent.push(p);await new Promise(resolve=>{release=resolve;});},10000);
 const second=dial.seekBy('dial',media,5,async()=>expect.fail('overlapping command'),10001);
 dial.clear('dial');release();await Promise.all([first,second]);
 expect(sent).toStrictEqual([55]);
});

test('track changes wait for the previous seek and discard its accumulated destination',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const first=dial.seekBy('dial',media,5,async p=>{sent.push(['old',p]);await new Promise(resolve=>{release=resolve;});},10000);
 const queued=dial.seekBy('dial',media,10,async()=>expect.fail('old queued callback'),10001);
 const changed={...media,title:'New track',timeline:{...media.timeline,position_sec:20}};
 const next=dial.seekBy('dial',changed,5,async p=>{sent.push(['new',p]);},10002);
 expect(sent).toStrictEqual([['old',55]]);
 release();await Promise.all([first,queued,next]);
 expect(sent).toStrictEqual([['old',55],['new',25]]);
});

test('same-metadata Chrome target changes reset accumulated seeks and replace waiting ticks',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const old={...media,source:'chrome',browser_media:{target_id:'media-1'}};
 const send=async p=>{sent.push(p);};
 await dial.seekBy('dial',old,5,send,10000);
 const changed={...old,browser_media:{target_id:'media-2'}};
 await dial.seekBy('dial',changed,5,send,10001);
 expect(sent, 'a new media source starts at its own position').toStrictEqual([55,55]);
 const first=dial.seekBy('dial',changed,5,async p=>{sent.push(p);await new Promise(resolve=>{release=resolve;});},10002);
 const queued=dial.seekBy('dial',changed,5,async()=>expect.fail('old queued callback'),10003);
 const replacement={...changed,browser_media:{target_id:'media-3'},timeline:{...media.timeline,position_sec:20}};
 const next=dial.seekBy('dial',replacement,5,send,10004);
 release();await Promise.all([first,queued,next]);
 expect(sent).toStrictEqual([55,55,60,25]);
});

test('clearing and reusing a dial waits for its in-flight command',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const first=dial.seekBy('dial',media,5,async p=>{sent.push(p);await new Promise(resolve=>{release=resolve;});},10000);
 const queued=dial.seekBy('dial',media,5,async()=>expect.fail('old queued callback'),10001);
 dial.clear('dial');
 const next=dial.seekBy('dial',media,15,async p=>{sent.push(p);},10002);
 expect(sent).toStrictEqual([55]);
 release();await Promise.all([first,queued,next]);
 expect(sent).toStrictEqual([55,65]);
});

test('an older failed seek cannot delete a replacement or reject its waiting ticks',async()=>{
 const dial=new MediaSeeking(),sent=[];let reject;
 const first=dial.seekBy('dial',media,5,async p=>{sent.push(['old',p]);await new Promise((_resolve,rejectSeek)=>{reject=rejectSeek;});},10000);
 const failed=expect(first).rejects.toThrow(/old seek failed/);
 const changed={...media,title:'New track',timeline:{...media.timeline,position_sec:20}};
 const next=dial.seekBy('dial',changed,5,async p=>{sent.push(['new',p]);},10001);
 const ticks=dial.seekBy('dial',changed,5,async()=>expect.fail('overlapping replacement'),10002);
 expect(sent).toStrictEqual([['old',55]]);
 reject(new Error('old seek failed'));await Promise.all([failed,next,ticks]);
 expect(sent).toStrictEqual([['old',55],['new',30]]);
 await dial.seekBy('dial',changed,5,async p=>{sent.push(['new',p]);},10003);
 expect(sent).toStrictEqual([['old',55],['new',30],['new',35]]);
});

test('a replacement cleared while waiting never sends its queued seek',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const first=dial.seekBy('dial',media,5,async p=>{sent.push(p);await new Promise(resolve=>{release=resolve;});},10000);
 dial.clear('dial');
 const discarded=dial.seekBy('dial',media,15,async()=>expect.fail('cleared replacement'),10001);
 dial.clear('dial');
 const latest=dial.seekBy('dial',media,-5,async p=>{sent.push(p);},10002);
 release();await Promise.all([first,discarded,latest]);
 expect(sent).toStrictEqual([55,45]);
});

test('touch seeks replace queued rotation and later ticks start at the tapped position',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const send=async p=>{sent.push(p);if(sent.length===1) await new Promise(resolve=>{release=resolve;});};
 const first=dial.seekBy('dial',media,5,send,10000);
 const queued=dial.seekBy('dial',media,10,send,10001);
 const tap=dial.seekTo('dial',media,80,send,10002);
 const tick=dial.seekBy('dial',media,-5,send,10003);
 expect(sent).toStrictEqual([55]);
 release();await Promise.all([first,queued,tap,tick]);
 expect(sent).toStrictEqual([55,75]);
 await dial.seekBy('dial',media,5,send,10004);
 expect(sent).toStrictEqual([55,75,80]);
});

test('rapid taps keep the latest position and remain ordered after a failed command',async()=>{
 const dial=new MediaSeeking(),sent=[];let reject;
 const first=dial.seekTo('dial',media,20,async p=>{sent.push(p);await new Promise((_resolve,r)=>{reject=r;});},10000);
 const failed=expect(first).rejects.toThrow(/failed/);
 const discarded=dial.seekTo('dial',media,40,async()=>expect.fail('outdated tap'),10001);
 const last=dial.seekTo('dial',media,90,async p=>{sent.push(p);},10002);
 expect(sent).toStrictEqual([20]);
 reject(Error('failed'));await Promise.all([failed,discarded,last]);
 expect(sent).toStrictEqual([20,90]);
});

test('touch seeks support unknown current position and browser gaps, and cancel on disappearance',async()=>{
 const dial=new MediaSeeking(),sent=[];let release;
 const browser={...media,source:'chrome',timeline:{...media.timeline,position_sec:null},
  browser_media:{seekable_ranges:[[10,30],[60,110]]}};
 const first=dial.seekTo('dial',browser,50,async p=>{sent.push(p);await new Promise(resolve=>{release=resolve;});},10000);
 const next=dial.seekTo('dial',browser,100,async()=>expect.fail('hidden action'),10001);
 dial.clear('dial');release();await Promise.all([first,next]);
 expect(sent).toStrictEqual([60]);
 await expect(dial.seekTo('dial',browser,NaN,async()=>expect.fail('invalid position'))).rejects.toThrow(/unavailable/);
 await expect(dial.seekTo('dial',{...media,controls:{seek:false}},50,async()=>expect.fail('unsupported seek'))).rejects.toThrow(/unavailable/);
});

test('a tick arriving as the previous send resolves is delivered and awaited',async()=>{
 const dial=new MediaSeeking(),sent=[];
 let release;
 const send=position=>{
  sent.push(position);
  return new Promise(resolve=>{release=resolve;});
 };
 const first=dial.seekBy('dial',media,5,send,10000);
 release();
 // The send continuation runs before this tick, but its caller has not resumed yet.
 const next=Promise.resolve().then(()=>dial.seekBy('dial',media,5,send,10001));
 await first;
 expect(sent).toStrictEqual([55,60]);
 release();
 await next;
});

test('paused macOS polls with unchanged position preserve rapid seek steps',async()=>{
 const dial=new MediaSeeking(),sent=[],send=async p=>{sent.push(p);};
 const poll=(updated_at,position_sec)=>({...media,source:'macos',timeline:{...media.timeline,updated_at,position_sec}});
 await dial.seekBy('dial',poll(10000,50),5,send,10000);
 await dial.seekBy('dial',poll(10500,50),5,send,10500);
 await dial.seekBy('dial',poll(11000,80),-5,send,11000);
 expect(sent).toStrictEqual([55,60,75]);
});
