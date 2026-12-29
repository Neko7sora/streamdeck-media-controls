import {expect, test} from "vitest";
import {load} from "../support/load.mjs";

const {mediaTargetName,audioTargetName,playbackDisplay}=await load("rendering/control-display");

test("only a visible, advancing position or progress bar needs interpolation",()=>{
  const timeline={position_sec:35,start_sec:10,end_sec:60,updated_at:10000};
  const media={source:"windows",playback_state:"playing",timeline};
  const next=(changes={},settings={})=>playbackDisplay({...media,...changes},settings,11000).next;
  expect(next()).toBe("tick");
  expect(next({},{showProgress:false})).toBe("tick");
  expect(next({},{showPosition:false})).toBe("tick");
  expect(next({},{showPosition:false,showProgress:false})).toBe(undefined);
  expect(next({timeline:{...timeline,end_sec:null}})).toBe("tick");
  expect(next({timeline:{...timeline,end_sec:null}},{showPosition:false})).toBe(undefined);
  expect(next({playback_rate:-1})).toBe(11001);
  for(const changes of [
    {playback_state:"paused"}, {playback_rate:0}, {timeline:null},
    {timeline:{...timeline,updated_at:null}}, {timeline:{...timeline,position_sec:null}},
    {timeline:{...timeline,position_sec:59}}, {playback_rate:-1,timeline:{...timeline,position_sec:11}},
    {source:"chrome",browser_media:{ready_state:2}},
    {source:"chrome",browser_media:{seeking:true}},
    {source:"chrome",browser_media:{ended:true}}
  ]) expect(next(changes), JSON.stringify(changes)).toBe(undefined);
  expect(playbackDisplay(null,{}).next).toBe(undefined);
});

test("whole-second deadlines follow the provider clock, start offset and direction",()=>{
  const next=(position,rate=1,settings={},updated=10000)=>playbackDisplay({
    source:"chrome",playback_state:"playing",playback_rate:rate,
    timeline:{updated_at:updated,position_sec:position,start_sec:10.5,end_sec:60}
  },settings,10000).next;
  expect(next(20.25)).toBe(10250);
  expect(next(20.25,2)).toBe(10125);
  expect(next(20.25,0.5)).toBe("tick");
  expect(next(20.75,-1), "a reverse clock must cross below the integer").toBe(10251);
  expect(next(20.5,-1)).toBe(10001);
  expect(next(20.25,1,{showPosition:false}), "a bar alone uses the shared poll").toBe("tick");
  expect(next(20.25,1,{showProgress:false})).toBe(10250);
  expect(next(20.25,1,{},10050), "a future sample starts advancing at its timestamp").toBe(10300);
  expect(next(20.25,1,{},11000)).toBe("tick");
});

test("target names identify browser sites, Windows apps and the whole PC",()=>{
  expect(mediaTargetName({source:"chrome",page_url:"https://www.youtube.com/watch?v=1"})).toBe("youtube.com · Chrome");
  expect(mediaTargetName({source:"chrome",page_url:"broken"})).toBe("Chrome");
  expect(mediaTargetName({source:"windows",app_id:"C:\\Apps\\Spotify.exe"})).toBe("Spotify");
  expect(mediaTargetName({source:"windows",app_id:"SpotifyAB.SpotifyMusic_hash!App"})).toBe("SpotifyAB.SpotifyMusic");
  expect(mediaTargetName({source:"windows",app_id:"chrome.exe",page_url:"https://tver.jp/episodes/1"})).toBe("tver.jp · chrome");
  expect(mediaTargetName(null)).toBe("No target");
  expect(audioTargetName({name:"Speakers"})).toBe("System");
  expect(audioTargetName({name:"Spotify"},"app")).toBe("Spotify");
  expect(audioTargetName(null,"missing")).toBe("No target");
});
