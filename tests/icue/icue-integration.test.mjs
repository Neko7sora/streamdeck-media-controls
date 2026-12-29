import {expect, test} from 'vitest';
import {once} from 'node:events';
import {load,mockModules} from '../support/load.mjs';
import {tls, httpsFetch as fetch} from '../support/tls-fixture.mjs';
import {icueBackend} from './icue-backend.mjs';
const {startIcueServer} = await load('icue/icue-server');

async function setup(t, saved = {}) {
  const fixture = icueBackend(), servers = [];
  const driver = {saved:structuredClone(saved), starts:0, writes:[], logs:[],
    async read() {return structuredClone(this.saved);},
    async write(value) {if (this.failSave) throw new Error('save failed'); this.saved=value; this.writes.push(value);},
    start() {
      this.starts++;
      if (this.failStart) throw new Error('credentials unavailable');
      const server = startIcueServer(fixture.backend, {tls, token:'c'.repeat(64), port:0});
      servers.push(server); return {server, tokenFile:'test-token-file'};
    }};
  globalThis.__icueIntegrationTest = driver;
  const mocks = {sdk:`const d=globalThis.__icueIntegrationTest;export default {
    settings:{getGlobalSettings:()=>d.read(),setGlobalSettings:v=>d.write(v),
      onDidReceiveGlobalSettings(fn){d.receive=fn;return {dispose(){d.disposed=true;}};}},
    logger:{info:s=>d.logs.push(s),error:s=>d.logs.push(s)}};`,
    runtime:`export const startIcueBridge=()=>globalThis.__icueIntegrationTest.start();`};
  const ports=mockModules({
    "@elgato/streamdeck":mocks.sdk,
    "icue-runtime.js":mocks.runtime
  });
  const services = [];
  const fresh = async () => {const service=await load('streamdeck/icue-integration',[ports]); services.push(service); return service;};
  t.onTestFinished(async () => {
    const closing=servers.filter(server=>server.listening).map(server=>once(server,'close'));
    for (const service of services) service.stopIcueIntegration();
    await Promise.all(closing);
    delete globalThis.__icueIntegrationTest;
  });
  return {driver, fixture, servers, fresh, service:await fresh()};
}

test('saved global off prevents startup and survives plugin reload without changing other settings', async t => {
  const f=await setup(t,{icueBridgeEnabled:false,other:'keep'});
  await f.service.initializeIcueIntegration();
  expect(f.driver.starts).toBe(0);
  expect(f.service.icueIntegrationStatus().state).toBe('disabled');
  await f.service.setIcueIntegrationEnabled(true);
  expect(f.service.icueIntegrationStatus().state).toBe('running');
  expect(f.driver.saved.other).toBe('keep');
  await f.service.setIcueIntegrationEnabled(false);
  expect(f.servers[0].listening).toBe(false);
  f.service.stopIcueIntegration();
  const restarted=await f.fresh();
  await restarted.initializeIcueIntegration();
  expect(f.driver.starts, 'saved off must not transiently open a port after restarting').toBe(1);
  expect(restarted.icueIntegrationStatus().enabled).toBe(false);
  expect(f.driver.disposed).toBe(true);
});

test('switching off closes authenticated iCUE streams and rapid toggles leave only the final state', {timeout:5000}, async t => {
  const f=await setup(t);
  await f.service.initializeIcueIntegration();
  expect(f.service.icueIntegrationStatus().state).toBe('running');
  const server=f.servers[0];
  const released=new Promise(resolve=>{
    const subscribe=f.fixture.backend.subscribe;
    f.fixture.backend.subscribe=callback=>{const unsubscribe=subscribe(callback);return ()=>{unsubscribe();resolve();};};
  });
  const response=await fetch(`https://127.0.0.1:${server.address().port}/events`,{
    headers:{authorization:'Bearer '+'c'.repeat(64), origin:'null'}});
  const reader=response.body.getReader();await reader.read();
  expect(f.fixture.listeners.size).toBe(1);
  const closed=once(server,'close');
  await f.service.setIcueIntegrationEnabled(false);await closed;
  await released;
  expect(f.fixture.listeners.size).toBe(0);
  await reader.cancel().catch(()=>{});
  await Promise.all([f.service.setIcueIntegrationEnabled(true),f.service.setIcueIntegrationEnabled(false),
    f.service.setIcueIntegrationEnabled(true),f.service.setIcueIntegrationEnabled(false)]);
  expect(f.servers.some(server=>server.listening)).toBe(false);
  expect(f.driver.saved.icueBridgeEnabled).toBe(false);
  expect(f.service.icueIntegrationStatus().state).toBe('disabled');
});

test('save failures retain the running bridge; startup errors remain recoverable and global events apply', async t => {
  const f=await setup(t,{other:42});
  await f.service.initializeIcueIntegration();
  f.driver.failSave=true;
  await expect(f.service.setIcueIntegrationEnabled(false)).rejects.toThrow(/save failed/);
  expect(f.service.icueIntegrationStatus().state).toBe('running');
  expect(f.servers[0].listening).toBe(true);
  f.driver.failSave=false;
  await f.service.setIcueIntegrationEnabled(false);
  f.driver.failStart=true;
  await f.service.setIcueIntegrationEnabled(true);
  expect(f.service.icueIntegrationStatus().state).toBe('error');
  f.driver.failStart=false;
  await f.service.setIcueIntegrationEnabled(true);
  expect(f.service.icueIntegrationStatus().state).toBe('running');
  const closed=once(f.servers.at(-1),'close');
  f.driver.saved={other:42,icueBridgeEnabled:false};
  f.driver.receive({settings:f.driver.saved});await closed;
  await new Promise(resolve=>setImmediate(resolve));
  expect(f.service.icueIntegrationStatus().state).toBe('disabled');
  expect(f.driver.saved.other).toBe(42);
});

test('shutdown during an initial settings read never starts a bridge', async t => {
  const f=await setup(t);
  let release;
  f.driver.read=()=>new Promise(resolve=>{release=resolve;});
  const initializing=f.service.initializeIcueIntegration();
  await new Promise(resolve=>setImmediate(resolve));
  f.service.stopIcueIntegration();release({});await initializing;
  expect(f.driver.starts).toBe(0);
  await expect(f.service.setIcueIntegrationEnabled(true)).rejects.toThrow(/Plugin stopped/);
});
