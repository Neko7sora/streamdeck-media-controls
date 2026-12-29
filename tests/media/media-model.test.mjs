import {expect, test} from 'vitest';
import {load} from '../support/load.mjs';
const model=await load('media/media-model');

test('explicit selection accepts the OS current session missing from the session list',()=>{
 for(const source of ['windows','macos']) {
  const current={source,session_id:'current',title:'Current',playback_state:'playing'};
  const other={source,session_id:'other',title:'Other'};
  const snapshot={current,sessions:[other]};
  expect(model.chooseCurrent(snapshot,[],'current')).toBe(current);
  expect(model.chooseCurrent(snapshot,[],'other')).toBe(other);
  expect(model.chooseCurrent(snapshot,[],'removed')).toBe(null);
  expect(model.chooseCurrent({...snapshot,current:null},[],'current')).toBe(null);
 }
});

test('auto selects Windows sessions when the OS has no current session',()=>{
 const old={source:'windows',session_id:'old',title:'Old',playback_state:'paused',timeline:{updated_at:10},observed_at:999};
 const recent={...old,session_id:'recent',title:'Recent',timeline:{updated_at:20},observed_at:1};
 const snapshot={current:null,sessions:[old,recent]};
 expect(model.chooseCurrent(snapshot,[])).toBe(recent);
 const playing={...old,playback_state:'playing'};
 expect(model.chooseCurrent({...snapshot,sessions:[playing,recent]},[])).toBe(playing);
 expect(model.chooseCurrent({...snapshot,current:old},[])).toBe(old);
 expect(model.chooseCurrent(snapshot,[],'removed')).toBe(null);
 expect(model.chooseCurrent(snapshot,[],'old')).toBe(old);
 expect(model.chooseCurrent({current:null,sessions:[]},[])).toBe(null);
});

test('fallback Windows selection retains Chrome metadata enrichment',()=>{
 const win={source:'windows',session_id:'w',app_id:'Chrome',title:'Song',artist:'Artist',playback_state:'playing'};
 const chrome={source:'chrome',session_id:'c',title:'Song',artist:'Artist',album:'Album'};
 const selected=model.chooseCurrent({current:null,sessions:[win]},[chrome]);
 expect(selected.session_id).toBe('w');
 expect(selected.album).toBe('Album');
});

test('Chrome metadata requires a unique Windows Chrome session for the track',()=>{
 const first={source:'windows',session_id:'w1',app_id:'Chrome',title:'Song',artist:'Artist',artwork_data_url:'first-art'};
 const second={...first,session_id:'w2',artwork_data_url:'second-art'};
 const spotify={...first,session_id:'spotify',app_id:'Spotify'};
 const page={source:'chrome',session_id:'c',title:'Song',artist:'Artist',artwork_data_url:'page-art',
  page_url:'https://example.com/song',favicon_data_url:'page-icon',browser_media:{picture_in_picture:true}};
 const snapshot={current:first,sessions:[first,second,spotify]};
 for(const [selection,expected] of [['auto',first],['w1',first],['w2',second]]) {
  expect(model.chooseCurrent(snapshot,[page],selection)).toStrictEqual(expected);
 }
 const remaining={...snapshot,sessions:[first,spotify]};
 const restored=model.chooseCurrent(remaining,[page],'auto','w1');
 expect(restored.session_id).toBe('w1');
 expect(restored.artwork_data_url).toBe('page-art');
 expect(restored.browser_media.picture_in_picture).toBe(true);
 expect(model.chooseCurrent(remaining,[page],'spotify')).toStrictEqual(spotify);
});

test('auto selection stays on the same playing session across alternating updates and OS current changes',()=>{
 let a={source:'windows',session_id:'a',title:'A',playback_state:'playing',timeline:{updated_at:10}};
 let b={...a,session_id:'b',title:'B',timeline:{updated_at:20}};
 let selected=model.chooseCurrent({current:a,sessions:[a,b]},[]);
 for(let tick=0;tick<8;tick++) {
  a={...a,title:`A ${tick}`,timeline:{updated_at:100+tick*2}};
  b={...b,timeline:{updated_at:101+tick*2}};
  selected=model.chooseCurrent({current:tick%2?null:b,sessions:[b,a]},[],'auto',selected.session_id);
  expect(selected.session_id).toBe('a');
  expect(selected.title, 'retained selection must use the latest snapshot').toBe(`A ${tick}`);
 }
 const paused={...a,playback_state:'paused'};
 expect(model.chooseCurrent({current:paused,sessions:[paused,b]},[],'auto','a').session_id).toBe('b');
 expect(model.chooseCurrent({current:b,sessions:[b]},[],'auto','a').session_id).toBe('b');
 expect(model.chooseCurrent({current:null,sessions:[]},[],'auto','a')).toBe(null);
});

test('auto selection retains paused targets and switches to playing media without timestamp churn',()=>{
 const a={source:'chrome',session_id:'a',title:'A',playback_state:'paused',observed_at:10};
 const b={...a,session_id:'b',title:'B',observed_at:20};
 const snapshot={current:null,sessions:[]};
 expect(model.chooseCurrent(snapshot,[a,b],'auto','a')).toBe(a);
 expect(model.chooseCurrent(snapshot,[a,{...b,playback_state:'playing'}],'auto','a').session_id).toBe('b');
 expect(model.chooseCurrent(snapshot,[{...a,playback_state:'playing'},b],'b','a'), 'explicit selection overrides auto').toBe(b);
 expect(model.chooseCurrent(snapshot,[b],'a','b'), 'missing explicit target never falls back').toBe(null);
 const win={source:'windows',session_id:'w',title:'Windows',playback_state:'playing'};
 expect(model.chooseCurrent({current:win,sessions:[win]},[{...a,playback_state:'playing'}],'auto','a').session_id).toBe('a');
 const paused={...win,playback_state:'paused'};
 expect(model.chooseCurrent({current:paused,sessions:[paused]},[{...a,playback_state:'playing'}]).session_id).toBe('a');
});

test('YouTube reload restores Windows artwork while retaining the Chrome control target',()=>{
 const chrome={source:'chrome',session_id:'c',title:'Video',artist:'Channel',playback_state:'playing',artwork_data_url:null,document_id:'reloaded'};
 const win={source:'windows',session_id:'w',app_id:'chrome.exe',title:'Video',artist:'Channel',playback_state:'playing',artwork_data_url:'windows-art'};
 const during=model.chooseCurrent({current:null,sessions:[]},[chrome]);
 const snapshot={current:win,sessions:[win]};
 for(const target of ['auto','c']) {
  const restored=model.chooseCurrent(snapshot,[chrome],target,during.session_id);
  expect(restored.session_id).toBe('c');
  expect(restored.document_id).toBe('reloaded');
  expect(restored.fallback_artwork_data_url).toBe('windows-art');
  expect(restored.field_sources.fallback_artwork_data_url).toBe('windows');
  const own=model.chooseCurrent(snapshot,[{...chrome,artwork_data_url:'chrome-art'}],target,'c');
  expect(own.artwork_data_url).toBe('chrome-art');
  expect(own.fallback_artwork_data_url).toBe('windows-art');
 }
 for(const other of [{...win,artist:'Other'},{...win,app_id:'Spotify'},{...win,artist:''}]) {
  expect(model.chooseCurrent({current:other,sessions:[other]},[chrome],'c').fallback_artwork_data_url).toBe(undefined);
 }
 expect(model.chooseCurrent({current:win,sessions:[win,{...win,session_id:'w2'}]},[chrome],'c').fallback_artwork_data_url).toBe(undefined);
 expect(model.chooseCurrent(snapshot,[chrome,{...chrome,session_id:'c2'}],'c').fallback_artwork_data_url).toBe(undefined);
 expect(model.chooseCurrent(snapshot,[{...chrome,artist:''}],'c').fallback_artwork_data_url).toBe(undefined);
});

test('matches exact music with normalized names',()=>{
 expect(model.sameTrack({source:'windows',title:' Song ',artist:'Artist'},{source:'chrome',title:'song',artist:'artist'})).toBe(true);
 expect(model.sameTrack({source:'windows',title:'Song A'},{source:'chrome',title:'Song B'})).toBe(false);
});
test('does not mix different Windows and Chrome tracks',()=>{
 const windows={source:'windows',app_id:'Chrome',title:'Song A',artist:'Someone',artwork_data_url:'windows'};
 const chrome={source:'chrome',title:'Song B',artwork_data_url:'chrome'};
 expect(model.mergedCurrent(windows,chrome)).toBe(windows);
});
test('Chrome metadata enriches same playing Chrome track only',()=>{
 const windows={source:'windows',app_id:'chrome.exe',title:'Song',artist:'Artist',artwork_data_url:'old'};
 const chrome={source:'chrome',title:'song',artist:'Artist',album:'Album',artwork_data_url:'new'};
 const actual=model.mergedCurrent(windows,chrome);
 expect(actual.album).toBe('Album');
 expect(actual.artwork_data_url).toBe('new');
 expect(actual.source).toBe('windows');
});

test('icons follow the selected app and only uniquely matching Chrome media supplies a favicon',()=>{
 const win={source:'windows',session_id:'w',app_id:'chrome.exe',title:'Song',artist:'Artist',app_icon_data_url:'app'};
 const chrome={source:'chrome',session_id:'c',title:'Song',artist:'Artist',favicon_data_url:'site'};
 const snapshot={current:win,sessions:[win]};
 const merged=model.chooseCurrent(snapshot,[chrome]);
 expect(merged.app_icon_data_url).toBe('app');expect(merged.favicon_data_url).toBe('site');
 const selected=model.chooseCurrent(snapshot,[chrome],'c');
 expect(selected.app_icon_data_url).toBe('app');expect(selected.source).toBe('chrome');expect(selected.session_id).toBe('c');
 expect(model.chooseCurrent(snapshot,[chrome,{...chrome,session_id:'other'}]).favicon_data_url).toBe(undefined);
 expect(model.chooseCurrent({...snapshot,current:{...win,app_id:'Spotify'}},[chrome]).favicon_data_url).toBe(undefined);
 expect(model.chooseCurrent(snapshot,[{...chrome,title:'Different'}]).favicon_data_url).toBe(undefined);
});
test('never merges into non-Chrome media player',()=>{
 const windows={source:'windows',app_id:'Spotify',title:'Song'};
 const chrome={source:'chrome',title:'Song',album:'From browser'};
 expect(model.mergedCurrent(windows,chrome)).toBe(windows);
});

test('artistless TVer videos receive only icons through a unique top-level page title match',()=>{
 const win={source:'windows',session_id:'w',app_id:'Chrome',title:'Episode | TVer',artist:'',album:'',app_icon_data_url:'app',artwork_data_url:'windows-art',timeline:{position_sec:10}};
 const chrome={source:'chrome',session_id:'c',frame_id:0,title:null,page_title:win.title,page_url:'https://tver.jp/episodes/example',browser_media:{element_type:'video'},favicon_data_url:'site',artwork_data_url:'chrome-art',timeline:{position_sec:20}};
 const snapshot={current:win,sessions:[win]};
 for(const selected of ['auto','w']) {
  const actual=model.chooseCurrent(snapshot,[chrome],selected);
  expect(actual.favicon_data_url).toBe('site');
  for(const key of ['title','artist','album','artwork_data_url','timeline','session_id']) expect(actual[key], key).toBe(win[key]);
  for(const key of ['page_url','tab_id','frame_id','document_id','browser_media']) expect(actual[key], key).toBe(undefined);
  expect(actual.field_sources.favicon_data_url).toBe('chrome');
 }
 expect(model.sameTrack(win,chrome)).toBe(false);
 expect(model.chooseCurrent(snapshot,[chrome],'c').app_icon_data_url).toBe('app');
 expect(model.chooseCurrent(snapshot,[{...chrome,title:win.title}]).favicon_data_url).toBe('site');
});

test('icon-only matching rejects ambiguous, conflicting and unrelated video sessions',()=>{
 const win={source:'windows',session_id:'w',app_id:'Chrome',title:'Episode | TVer'};
 const chrome={source:'chrome',session_id:'c',frame_id:0,title:null,page_title:win.title,browser_media:{element_type:'video'},favicon_data_url:'site'};
 const snapshot={current:win,sessions:[win]};
 for(const change of [{frame_id:1},{page_title:'Another episode'},{title:'Different track'},{browser_media:undefined},{artist:'Artist'},{album:'Album'}]) {
  expect(model.chooseCurrent(snapshot,[{...chrome,...change}]), JSON.stringify(change)).toBe(win);
 }
 expect(model.chooseCurrent(snapshot,[chrome,{...chrome,session_id:'c2'}])).toBe(win);
 expect(model.chooseCurrent({...snapshot,sessions:[win,{...win,session_id:'w2'}]},[chrome])).toBe(win);
 expect(model.chooseCurrent(snapshot,[chrome,{...chrome,session_id:'c2'}],'c').app_icon_data_url).toBe(undefined);
 for(const change of [{app_id:'Spotify'},{artist:'Artist'},{album:'Album'}]) {
  const other={...win,...change};
  expect(model.chooseCurrent({current:other,sessions:[other]},[chrome])).toBe(other);
 }
});
test('image validation only permits bounded safe formats',()=>{
 expect(model.safeImage('data:image/png;base64,AAAA')).toBe('data:image/png;base64,AAAA');
 expect(model.safeImage('data:image/svg+xml;base64,AAAA')).toBe(undefined);
 expect(model.safeImage('https://example.org/image.png')).toBe(undefined);
 expect(model.safeImage('data:image/png;base64,AAAA?')).toBe(undefined);
});

test('live Windows position uses provider time and rate, never the poll time',()=>{
 const media={source:'windows',title:'Track',playback_state:'playing',playback_rate:2,observed_at:12000,
  timeline:{updated_at:10000,start_sec:60,position_sec:70,end_sec:120}};
 expect(model.progress(media,13000)).toStrictEqual({position:16,duration:60,percent:16/60*100});
 expect(model.playbackPosition({...media,observed_at:14000},14000)).toBe(78);
 expect(model.playbackPosition({...media,browser_media:{ready_state:2,seeking:true}},14000)).toBe(78);
 expect(media.timeline.position_sec).toBe(70);
 expect(model.playbackPosition({...media,playback_state:'paused'},14000)).toBe(70);
 expect(model.playbackPosition({...media,playback_state:'stopped'},14000)).toBe(70);
 expect(model.playbackPosition({...media,timeline:{...media.timeline,updated_at:null}},14000)).toBe(70);
});

test('position handles unknown values, future clocks, bounds and reverse playback',()=>{
 const media={source:'windows',title:'Track',playback_state:'playing',timeline:{updated_at:10000,position_sec:5,end_sec:10}};
 expect(model.playbackPosition(media,9000)).toBe(5);
 expect(model.playbackPosition(media,30000)).toBe(10);
 expect(model.playbackPosition({...media,playback_rate:-2},14000)).toBe(0);
 expect(model.playbackPosition({...media,playback_rate:0},14000)).toBe(5);
 expect(model.playbackPosition({...media,timeline:{...media.timeline,position_sec:null}},14000)).toBe(null);
 expect(model.progress({...media,timeline:{position_sec:5}},14000).duration).toBe(null);
});

test('Chrome position projects sample time and stops during buffering, seeking or end',()=>{
 const media={source:'chrome',title:'Track',playback_state:'playing',observed_at:13000,
  timeline:{updated_at:10000,position_sec:5,end_sec:100},browser_media:{ready_state:4}};
 expect(model.playbackPosition(media,14000)).toBe(9);
 for(const state of [{ready_state:2},{seeking:true},{ended:true}]) {
  expect(model.playbackPosition({...media,browser_media:state},14000)).toBe(5);
 }
});

test('auto prioritizes playback over tab activity and uses activity to break ties',()=>{
 const snapshot={current:null,sessions:[]};
 const bg={source:'chrome',session_id:'bg',tab_active:false,playback_state:'playing'};
 const fg={...bg,session_id:'fg',tab_active:true};
 const choose=(a,b,previous='bg')=>model.chooseCurrent(snapshot,[a,b],'auto',previous).session_id;
 expect(choose(bg,{...fg,playback_state:'paused'},'fg')).toBe('bg');
 expect(choose(bg,fg)).toBe('fg');
 expect(choose({...bg,playback_state:'paused'},{...fg,playback_state:'paused'})).toBe('fg');
 for(const browser_media of [{ended:true},{ready_state:2},{muted:true},{volume:0}]) {
  expect(choose(bg,{...fg,browser_media},'fg')).toBe('bg');
 }
});
