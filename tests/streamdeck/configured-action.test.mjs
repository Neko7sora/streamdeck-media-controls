import {test} from "node:test";
import assert from "node:assert/strict";
import {setImmediate} from "node:timers/promises";
import {load} from "../support/load.mjs";

const ports={name:"display-ports",setup(build){
  build.onResolve({filter:/^@elgato\/streamdeck$|\/property-inspector\.js$/},()=>({path:"sdk",namespace:"test"}));
  build.onLoad({filter:/.*/,namespace:"test"},()=>({contents:`
    export class SingletonAction {actions=[];}
    export async function notifySettingsChanged() {}
    export default {logger:{warn(){}}};
  `}));
}};
const {ConfiguredAction}=await load("streamdeck/configured-action",[ports]);

function setup(t,render) {
  let now=0;
  t.mock.timers.enable({apis:["setTimeout","Date"],now:10000});
  t.mock.method(performance,"now",()=>now);
  const visual=new ConfiguredAction();
  visual.render=render;
  const appear=async(id,settings={})=>{
    const action={id,isKey:()=>false,isDial:()=>true,async setSettings(){}};
    visual.actions.push(action);
    await visual.onWillAppear({action,payload:{settings}});
    await setImmediate();
    return action;
  };
  const advance=async ms=>{
    await setImmediate();
    now+=ms;
    t.mock.timers.tick(ms);
    await setImmediate();
  };
  return {visual,appear,advance};
}

test("a slow display does not stall another copy of the same action",async t=>{
  const gate=Promise.withResolvers(),renders=[];
  const {visual,appear,advance}=setup(t,async({id},settings)=>{
    renders.push([id,settings.audioTarget]);
    if(id==="slow") await gate.promise;
  });
  t.after(gate.resolve);
  await appear("slow",{audioTarget:"first"});
  const fast=await appear("fast",{audioTarget:"second"});
  assert.deepEqual(renders,[["slow","first"],["fast","second"]]);
  visual.refresh();
  await advance(20); // The fast display is already waiting for its 100 ms budget.
  for(let i=0;i<30;i++) visual.onDidReceiveSettings({action:fast,payload:{settings:{audioTarget:String(i)}}});
  await advance(79);
  assert.equal(renders.length,2);
  await advance(1);
  assert.deepEqual(renders.slice(2),[["fast","29"]]);
  gate.resolve();
  await advance(100);
  assert.deepEqual(renders.slice(3),[["slow","first"]],"each display collects only its own pending updates");
});

test("a reused context waits for its old send without inheriting queued work or retries",async t=>{
  const gate=Promise.withResolvers(),renders=[];
  const {visual,appear,advance}=setup(t,async(_action,{audioTarget})=>{
    renders.push(audioTarget);
    if(audioTarget==="old") await gate.promise;
  });
  t.after(gate.resolve);
  const old=await appear("dial",{audioTarget:"old"});
  visual.onDidReceiveSettings({action:old,payload:{settings:{audioTarget:"discarded"}}});
  visual.onWillDisappear({action:old});
  await appear("dial",{audioTarget:"new"});
  assert.deepEqual(renders,["old"]);
  gate.reject(Error("old display disconnected"));
  await advance(250);
  visual.refresh("tick");
  await advance(250);
  assert.deepEqual(renders,["old","new"]);
});

test("settings, gestures and scrolling refresh only the affected display",async t=>{
  const renders=[];
  const {visual,appear,advance}=setup(t,async({id})=>{renders.push(id);});
  const dial=await appear("dial");
  await appear("other");
  await advance(100);
  renders.length=0;
  visual.onDidReceiveSettings({action:dial,payload:{settings:{audioTarget:"app"}}});
  await advance(100);
  await visual.updateSettings(dial,current=>({...current,mediaTarget:"next"}));
  await advance(100);
  await visual.scrolling.frame("dial","title","A very long song title",{width:35,height:20,fontSize:16},"track",0);
  await advance(1500);
  visual.animate();
  await advance(100);
  visual.onWillDisappear({action:dial});
  visual.animate();
  await advance(100);
  assert.deepEqual(renders,["dial","dial","dial"]);
});

test("interpolation ticks skip static displays but retry failed sends",async t=>{
  const renders=[];
  const {visual,appear,advance}=setup(t,async({id})=>{
    renders.push(id);
    if(id==="retry" && renders.filter(value=>value===id).length===1) throw Error("disconnected");
    if(id==="playing") return {sent:true,next:"tick"};
  });
  await appear("static");
  await appear("retry");
  await appear("playing");
  await advance(250);
  const initial=renders.length;
  visual.refresh("tick");
  await advance(250);
  visual.refresh("tick");
  await advance(250);
  assert.deepEqual(renders.slice(initial),["retry","playing","playing"]);
  visual.refresh();
  await advance(250);
  assert.deepEqual(renders.slice(-3),["static","retry","playing"]);
});

test("a second boundary takes priority over an interpolation tick without delaying after a no-op",async t=>{
  const renders=[];
  const {visual,appear,advance}=setup(t,async()=>{
    renders.push(Date.now());
    if(renders.length===1) return {sent:true,next:"tick"};
    if(renders.length===2) return {sent:false,next:10300};
    if(renders.length===3) return {sent:true,next:10330};
    return {sent:true};
  });
  await appear("time");
  await advance(250);
  visual.refresh("tick");
  await advance(25);
  visual.refresh("tick");
  await advance(24);
  assert.deepEqual(renders,[10000,10250]);
  await advance(1);
  assert.deepEqual(renders,[10000,10250,10300],"do not wait for the next 250 ms poll");
  await advance(30);
  await advance(69);
  assert.equal(renders.length,3,"actual sends still respect the 100 ms limit");
  await advance(1);
  assert.equal(renders.at(-1),10400);
});

test("pausing, disappearing and reusing a context cancel its pending second",async t=>{
  const renders=[];
  let playing=true;
  const {visual,appear,advance}=setup(t,async({id})=>{
    renders.push(id);
    return {sent:true,next:playing?Date.now()+200:undefined};
  });
  await appear("pause");
  const removed=await appear("removed");
  const replaced=await appear("reused");
  await advance(120);
  playing=false;
  visual.onWillDisappear({action:removed});
  visual.onWillDisappear({action:replaced});
  visual.refresh();
  await appear("reused");
  await advance(300);
  visual.refresh("tick");
  await advance(300);
  assert.deepEqual(renders,["pause","removed","reused","pause","reused"]);
});
