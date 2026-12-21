import {test} from "node:test";
import assert from "node:assert/strict";
import {load} from "../support/load.mjs";

const {mediaTargetName,audioTargetName,playbackDisplay}=await load("rendering/control-display");

test("only a visible, advancing position or progress bar needs interpolation",()=>{
  const timeline={position_sec:35,start_sec:10,end_sec:60,updated_at:10000};
  const media={source:"windows",playback_state:"playing",timeline};
  const next=(changes={},settings={})=>playbackDisplay({...media,...changes},settings,11000).next;
  assert.equal(next(),"tick");
  assert.equal(next({},{showProgress:false}),"tick");
  assert.equal(next({},{showPosition:false}),"tick");
  assert.equal(next({},{showPosition:false,showProgress:false}),undefined);
  assert.equal(next({timeline:{...timeline,end_sec:null}}),"tick");
  assert.equal(next({timeline:{...timeline,end_sec:null}},{showPosition:false}),undefined);
  assert.equal(next({playback_rate:-1}),11001);
  for(const changes of [
    {playback_state:"paused"}, {playback_rate:0}, {timeline:null},
    {timeline:{...timeline,updated_at:null}}, {timeline:{...timeline,position_sec:null}},
    {timeline:{...timeline,position_sec:59}}, {playback_rate:-1,timeline:{...timeline,position_sec:11}},
    {source:"chrome",browser_media:{ready_state:2}},
    {source:"chrome",browser_media:{seeking:true}},
    {source:"chrome",browser_media:{ended:true}}
  ]) assert.equal(next(changes),undefined,JSON.stringify(changes));
  assert.equal(playbackDisplay(null,{}).next,undefined);
});

test("whole-second deadlines follow the provider clock, start offset and direction",()=>{
  const next=(position,rate=1,settings={},updated=10000)=>playbackDisplay({
    source:"chrome",playback_state:"playing",playback_rate:rate,
    timeline:{updated_at:updated,position_sec:position,start_sec:10.5,end_sec:60}
  },settings,10000).next;
  assert.equal(next(20.25),10250);
  assert.equal(next(20.25,2),10125);
  assert.equal(next(20.25,0.5),"tick");
  assert.equal(next(20.75,-1),10251,"a reverse clock must cross below the integer");
  assert.equal(next(20.5,-1),10001);
  assert.equal(next(20.25,1,{showPosition:false}),"tick","a bar alone uses the shared poll");
  assert.equal(next(20.25,1,{showProgress:false}),10250);
  assert.equal(next(20.25,1,{},10050),10300,"a future sample starts advancing at its timestamp");
  assert.equal(next(20.25,1,{},11000),"tick");
});

test("target names identify browser sites, Windows apps and the whole PC",()=>{
  assert.equal(mediaTargetName({source:"chrome",page_url:"https://www.youtube.com/watch?v=1"}),"youtube.com · Chrome");
  assert.equal(mediaTargetName({source:"chrome",page_url:"broken"}),"Chrome");
  assert.equal(mediaTargetName({source:"windows",app_id:"C:\\Apps\\Spotify.exe"}),"Spotify");
  assert.equal(mediaTargetName({source:"windows",app_id:"SpotifyAB.SpotifyMusic_hash!App"}),"SpotifyAB.SpotifyMusic");
  assert.equal(mediaTargetName({source:"windows",app_id:"chrome.exe",page_url:"https://tver.jp/episodes/1"}),"tver.jp · chrome");
  assert.equal(mediaTargetName(null),"No target");
  assert.equal(audioTargetName({name:"Speakers"}),"System");
  assert.equal(audioTargetName({name:"Spotify"},"app"),"Spotify");
  assert.equal(audioTargetName(null,"missing"),"No target");
});
