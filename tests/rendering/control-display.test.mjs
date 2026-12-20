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
  assert.equal(next({playback_rate:-1}),"tick");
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
