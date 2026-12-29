import {expect, afterEach, test, vi} from "vitest";
import {load} from "../support/load.mjs";

afterEach(()=>vi.useRealTimers());

test("idle host probes continue without visible actions and stop on shutdown",async t=>{
  const {startStreamDeckKeepalive}=await load("streamdeck/streamdeck-keepalive");
  vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
  let calls=0;
  const errors=[];
  const stop=startStreamDeckKeepalive(async()=>{calls++;},message=>errors.push(message));t.onTestFinished(stop);
  expect(calls).toBe(0);
  for(let minute=0;minute<10;minute++) {
    for(let quarter=0;quarter<4;quarter++) {vi.advanceTimersByTime(15000);await Promise.resolve();}
  }
  expect(calls).toBe(40);expect(errors).toStrictEqual([]);
  stop();stop();vi.advanceTimersByTime(60000);await Promise.resolve();
  expect(calls).toBe(40);
});

test("an unanswered host probe stays bounded and resumes after a late reply",async t=>{
  const {startStreamDeckKeepalive}=await load("streamdeck/streamdeck-keepalive");
  vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
  let calls=0,reply;
  const stop=startStreamDeckKeepalive(()=>{calls++;return new Promise(resolve=>{reply=resolve;});},()=>{});t.onTestFinished(stop);
  vi.advanceTimersByTime(15000);expect(calls).toBe(1);
  vi.advanceTimersByTime(3600000);expect(calls).toBe(1);
  reply({});await Promise.resolve();
  vi.advanceTimersByTime(15000);expect(calls).toBe(2);
  stop();reply({});await Promise.resolve();
  vi.advanceTimersByTime(60000);expect(calls).toBe(2);
});

test("probe failures are handled and late failures after shutdown stay quiet",async t=>{
  const {startStreamDeckKeepalive}=await load("streamdeck/streamdeck-keepalive");
  vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
  const errors=[];let calls=0,reject;
  const stop=startStreamDeckKeepalive(()=>{
    calls++;if(calls===1) throw Error("unavailable");
    return new Promise((_,fail)=>{reject=fail;});
  },message=>errors.push(message));t.onTestFinished(stop);
  vi.advanceTimersByTime(15000);await Promise.resolve();
  expect(errors).toStrictEqual(["Stream Deck keepalive: Error: unavailable"]);
  vi.advanceTimersByTime(15000);expect(calls).toBe(2);
  stop();reject(Error("closed"));await Promise.resolve();
  expect(errors.length).toBe(1);
});
