import {expect, afterEach, test, vi} from "vitest";
import {EventEmitter} from "node:events";
import {PassThrough,Writable} from "node:stream";
import {setImmediate} from "node:timers/promises";
import {load,mockModules} from "../support/load.mjs";

async function harness(platform="win32") {
  const driver={children:[],spawn(...args){
    const child=new EventEmitter();
    child.spawnArgs=args;child.killed=false;child.writes=[];child.nextWriteError=undefined;
    child.stdin=new Writable({write(bytes,_encoding,callback){
      child.writes.push(JSON.parse(bytes.toString()));
      callback(child.nextWriteError);
    }});
    child.stdout=new PassThrough();child.stderr=new PassThrough();
    child.kill=()=>{child.killed=true;return true;};
    child.output=value=>child.stdout.write(JSON.stringify(value)+"\n");
    driver.children.push(child);return child;
  }};
  globalThis.__nativeClientTest=driver;
  const mocks=mockModules({
    "node:child_process":"const driver=globalThis.__nativeClientTest;export const spawn=(...args)=>driver.spawn(...args);"
  });
  try {return {driver,client:await load("native/native-client",[mocks],{"process.platform":JSON.stringify(platform)})};}
  finally {delete globalThis.__nativeClientTest;}
}

const snapshot={current:null,sessions:[],audio:null};

afterEach(()=>vi.useRealTimers());

test("native commands expire at the client timeout and cannot override their expiry",async t=>{
  const {driver,client}=await harness();
  const now=1_000_000;
  vi.useFakeTimers({toFake:["setTimeout","setInterval","Date","clearInterval","clearTimeout"],now});
  const stop=client.startNative(()=>{},()=>{});t.onTestFinished(stop);
  const child=driver.children[0];
  let settled=false;
  const command=client.nativeCommand({command:"mute",target:"master",expires_at:now+60000});
  void command.then(()=>{settled=true;},()=>{settled=true;});
  const pending=expect(command).rejects.toThrow(/timed out/);
  expect(child.writes[0].expires_at).toBe(now+5000);
  vi.advanceTimersByTime(4999);
  await Promise.resolve();
  expect(settled).toBe(false);
  expect(Date.now()).toBe(child.writes[0].expires_at-1);
  vi.advanceTimersByTime(1);
  await pending;
  expect(settled).toBe(true);
  // A late reply to the expired request must not settle a subsequent command.
  const recovered=client.nativeCommand({command:"next",session_id:"new"});
  expect(child.writes[1].expires_at).toBe(now+10000);
  child.output({reply:child.writes[0].id,ok:false,error:"Command expired before execution"});
  child.output({reply:child.writes[1].id,ok:true});
  await recovered;
});

test("a broken native input pipe rejects commands and restarts without unhandled stream errors",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
  const snapshots=[],errors=[];
  const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));
  t.onTestFinished(stop);
  const old=driver.children[0];old.output(snapshot);
  const pending=expect(client.nativeCommand({command:"next",session_id:"old"})).rejects.toThrow(/disconnected/);
  old.nextWriteError=new Error("simulated EPIPE");
  const failed=expect(client.nativeCommand({command:"next",session_id:"old"})).rejects.toThrow(/EPIPE/);
  await Promise.all([pending,failed]);await setImmediate();
  expect(old.killed).toBe(true);
  expect(errors).toStrictEqual(["Windows helper input: simulated EPIPE"]);
  expect(snapshots.length).toBe(2);
  await expect(client.nativeCommand({command:"next"})).rejects.toThrow(/unavailable/);
  vi.advanceTimersByTime(3000);
  expect(driver.children.length).toBe(2);
  const replacement=driver.children[1];
  const recovered=client.nativeCommand({command:"next",session_id:"new"});
  // Old process events must not clear a replacement's pending command or restart it.
  old.output(snapshot);old.emit("close",1);old.emit("error",new Error("late failure"));
  replacement.output({reply:replacement.writes[0].id,ok:true});
  await recovered;
  expect(snapshots.length).toBe(2);expect(errors.length).toBe(1);
  vi.advanceTimersByTime(3000);
  expect(driver.children.length).toBe(2);
});

test("stopping native polling immediately rejects pending commands and suppresses late output and restarts",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
  const snapshots=[],errors=[];
  const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));
  t.onTestFinished(stop);
  const child=driver.children[0];child.output(snapshot);
  const rejected=expect(client.nativeCommand({command:"next"})).rejects.toThrow(/disconnected/);
  stop();stop();await rejected;
  await expect(client.nativeCommand({command:"next"})).rejects.toThrow(/unavailable/);
  child.output(snapshot);child.emit("close",0);child.stderr.write("late stderr");
  child.stdin.emit("error",new Error("late EPIPE"));
  child.stdout.emit("error",new Error("late output failure"));
  vi.advanceTimersByTime(30000);
  expect(child.killed).toBe(true);expect(driver.children.length).toBe(1);
  expect(snapshots.length).toBe(1);expect(errors).toStrictEqual([]);
});

test("stopping an older polling instance cannot kill or reject commands of a newer helper",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
  const stopOld=client.startNative(()=>{},()=>{});t.onTestFinished(stopOld);
  const oldPending=expect(client.nativeCommand({command:"next"})).rejects.toThrow(/disconnected/);
  const stopNew=client.startNative(()=>{},()=>{});t.onTestFinished(stopNew);
  const replacement=driver.children[1];
  const newPending=client.nativeCommand({command:"previous"});
  stopOld();await oldPending;
  expect(driver.children[0].killed).toBe(true);expect(replacement.killed).toBe(false);
  driver.children[0].emit("close",0);
  replacement.output({reply:replacement.writes[0].id,ok:true});await newPending;
});

test("commands reject an ended input stream before writing",async t=>{
  const {driver,client}=await harness();
  const stop=client.startNative(()=>{},()=>{});t.onTestFinished(stop);
  const child=driver.children[0];child.stdin.end();
  await expect(client.nativeCommand({command:"next"})).rejects.toThrow(/unavailable/);
  expect(child.writes.length).toBe(0);
});

test("a failed native delta clears stale media and restarts from a complete snapshot",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","Date","clearInterval","clearTimeout"],now:1_000_000});
  const snapshots=[],errors=[];
  const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));t.onTestFinished(stop);
  const old=driver.children[0];
  old.output({native_wire:2,reset:true,changes:{current:"old",sessions:[{session_id:"old",title:"Old track"}],audio:null},images:{}});
  expect(snapshots.at(-1).current.title).toBe("Old track");
  const pending=expect(client.nativeCommand({command:"next",session_id:"old"})).rejects.toThrow(/disconnected/);
  // A missing image invalidates the delta base. Subsequent empty heartbeats
  // cannot reconstruct it, so keeping this helper alive would freeze old media.
  old.output({native_wire:2,changes:{sessions:[{session_id:"old",title:"Lost update",artwork_data_url:{image:"missing"}}]},images:{}});
  expect(old.killed).toBe(true);
  await pending;
  expect(snapshots.at(-1)).toStrictEqual(snapshot);
  expect(errors[0]).toMatch(/Missing native image/);
  old.output({native_wire:2,changes:{},images:{}});
  old.output({...snapshot,sessions:[{title:"Late output"}]});
  expect(snapshots.length).toBe(2);
  await expect(client.nativeCommand({command:"next",session_id:"old"})).rejects.toThrow(/unavailable/);
  vi.advanceTimersByTime(2999);expect(driver.children.length).toBe(1);
  vi.advanceTimersByTime(1);expect(driver.children.length).toBe(2);
  const replacement=driver.children[1];
  replacement.output({native_wire:2,reset:true,changes:{current:"new",sessions:[{session_id:"new",title:"Recovered",artwork_data_url:{image:"1"}}],audio:null},images:{1:"data:image/png;base64,AQ=="}});
  expect(snapshots.at(-1).current.title).toBe("Recovered");
  expect(snapshots.at(-1).current.artwork_data_url).toBe("data:image/png;base64,AQ==");
  const recovered=client.nativeCommand({command:"next",session_id:"new"});
  replacement.output({reply:replacement.writes[0].id,ok:true});await recovered;
});

for(const line of ["{broken JSON}",JSON.stringify({current:null,sessions:"invalid"})]) {
  test("malformed native JSON and invalid snapshots trigger one recovery and discard the rest of the chunk"+": "+line,async t=>{
    const {driver,client}=await harness();
    vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
    const snapshots=[],errors=[];
    const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));t.onTestFinished(stop);
    const child=driver.children[0];
    child.stdout.write(line+"\n"+JSON.stringify({...snapshot,sessions:[{title:"Stale output"}]})+"\n");
    expect(child.killed).toBe(true);
    expect(snapshots).toStrictEqual([snapshot]);
    expect(errors.length).toBe(1);
    expect(errors[0]).toMatch(/^Native output:/);
    child.emit("close",1);
    vi.advanceTimersByTime(3000);expect(driver.children.length).toBe(2);
    driver.children[1].output({...snapshot,sessions:[{title:"Recovered"}]});
    expect(snapshots.at(-1).sessions[0].title).toBe("Recovered");
  });
}

test("snapshot callback failures do not restart a healthy helper or prevent protocol recovery",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
  const errors=[];
  const stop=client.startNative(()=>{throw Error("Display subscriber failed");},value=>errors.push(value));t.onTestFinished(stop);
  const child=driver.children[0];child.output(snapshot);
  expect(child.killed).toBe(false);
  expect(errors[0]).toMatch(/Native snapshot callback:.*Display subscriber failed/);
  const command=client.nativeCommand({command:"mute",target:"master"});
  child.output({reply:child.writes[0].id,ok:true});await command;
  child.stdout.write("invalid JSON\n");
  expect(child.killed).toBe(true);
  vi.advanceTimersByTime(3000);expect(driver.children.length).toBe(2);
  driver.children[1].output(snapshot);
  expect(driver.children[1].killed).toBe(false);
});

test("oversized complete native lines are rejected before publishing their contents",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
  const snapshots=[],errors=[];
  const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));t.onTestFinished(stop);
  const child=driver.children[0];
  const pending=expect(client.nativeCommand({command:"next"})).rejects.toThrow(/disconnected/);
  // Trailing JSON whitespace keeps this a valid snapshot, so an unbounded
  // readline parser would publish it before a later data listener checks size.
  const oversized=Buffer.alloc(64_000_002,32);
  oversized.write(JSON.stringify({...snapshot,sessions:[{title:"Must not be published"}]}));
  oversized[oversized.length-1]=10;
  child.stdout.write(oversized);
  await pending;
  expect(snapshots).toStrictEqual([snapshot]);
  expect(errors).toStrictEqual(["Windows helper output exceeded limit"]);
  expect(child.killed).toBe(true);
  vi.advanceTimersByTime(3000);
  expect(driver.children.length).toBe(2);
  driver.children[1].output({...snapshot,sessions:[{title:"Recovered"}]});
  expect(snapshots.at(-1).sessions[0].title).toBe("Recovered");
});

test("native line limits include a partial line after the last newline in each chunk",async t=>{
  const {driver,client}=await harness();
  vi.useFakeTimers({toFake:["setTimeout","setInterval","clearInterval","clearTimeout"]});
  const snapshots=[],errors=[];
  const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));t.onTestFinished(stop);
  const child=driver.children[0];
  const first=Buffer.concat([Buffer.from(JSON.stringify(snapshot)+"\n"),Buffer.alloc(32_000_001,32)]);
  child.stdout.write(first);
  expect(child.killed).toBe(false);
  const second=Buffer.concat([Buffer.alloc(32_000_000,32),Buffer.from(JSON.stringify({...snapshot,sessions:[{title:"Too large"}]})+"\n")]);
  child.stdout.write(second);
  expect(child.killed).toBe(true);
  expect(snapshots.length).toBe(2);
  expect(snapshots.every(value=>value.sessions.length===0)).toBeTruthy();
  expect(errors).toStrictEqual(["Windows helper output exceeded limit"]);
});

test("native JSON lines preserve split UTF-8, CRLF, batched lines and a final unterminated line",async t=>{
  const {driver,client}=await harness();
  const snapshots=[],errors=[];
  const stop=client.startNative(value=>snapshots.push(value),value=>errors.push(value));t.onTestFinished(stop);
  const child=driver.children[0];
  const line=title=>JSON.stringify({...snapshot,sessions:[{title}]});
  const unicode=Buffer.from(line("日本語")+"\r\n");
  const split=unicode.indexOf(Buffer.from("日"))+1;
  child.stdout.write(unicode.subarray(0,split));
  expect(snapshots.length).toBe(0);
  child.stdout.write(unicode.subarray(split,unicode.length-1));
  expect(snapshots.length).toBe(0);
  child.stdout.write(Buffer.from("\n"+line("Second")+"\n"+line("Final")));
  expect(snapshots.map(value=>value.sessions[0].title)).toStrictEqual(["日本語","Second"]);
  child.stdout.end();await setImmediate();
  expect(snapshots.map(value=>value.sessions[0].title)).toStrictEqual(["日本語","Second","Final"]);
  expect(errors).toStrictEqual([]);
});


test("macOS starts the bundled Node helper and retains the macOS source",async t=>{
  const {driver,client}=await harness("darwin"),received=[];
  const stop=client.startNative(value=>received.push(value),()=>{});t.onTestFinished(stop);
  const child=driver.children[0];
  expect(child.spawnArgs[0]).toBe(process.execPath);
  expect(child.spawnArgs[1][0]).toMatch(/[\\/]native[\\/]media-info\.mjs$/);
  child.output({current:{session_id:"macos:app:42:track",title:"Track"},sessions:[{session_id:"macos:app:42:track",title:"Track"}]});
  expect(received[0].current.source).toBe("macos");
  const command=client.nativeCommand({command:"pause",session_id:"macos:app:42:track"});
  child.output({reply:child.writes[0].id,ok:true});await command;
});
