import {expect, test, vi} from 'vitest';
import {once} from 'node:events';
import {settingsSdk} from '../support/streamdeck-settings.mjs';
import {tls,fetch} from './chrome-tls-fixture.mjs';

async function setup(t,saved={}) {
  vi.resetModules();
  const bridge=await import('../../app/src/chrome/chrome-server.ts'),servers=[];
  const driver={saved:structuredClone(saved),starts:0,registrations:[],logs:[],
    async read(){return structuredClone(this.saved);},
    async write(value){if(this.failSave) throw Error('save failed');this.saved=value;},
    start(){this.starts++;if(this.failStart) throw Error('port in use');const server=bridge.startChromeServer(()=>{},{tls,token:'d'.repeat(64),port:0});servers.push(server);return server;},
    async register(id){this.registrations.push(id);return this.registration??{status:'registered',message:'Registered'};}};
  vi.doMock(import('@elgato/streamdeck'),()=>({default:settingsSdk(driver)}));
  vi.doMock(import('../../app/src/chrome/chrome-server.ts'),()=>({
    PORT:bridge.PORT, startChromeServer:()=>driver.start()
  }));
  t.onTestFinished(()=>vi.doUnmock(import('../../app/src/chrome/chrome-server.ts')));
  vi.doMock(import('../../app/src/chrome/chrome-registration.ts'),()=>({
    registerChromeHost:id=>driver.register(id)
  }));
  const services=[];
  const fresh=async()=>{
    vi.resetModules();
    const service=await import('../../app/src/streamdeck/chrome-integration.ts');
    services.push(service);
    return service;
  };
  t.onTestFinished(async()=>{
    const closing=servers.filter(s=>s.listening).map(s=>once(s,'close'));
    for(const s of services) s.stopChromeIntegration();
    await Promise.all(closing);
  });
  const post=(path,body)=>fetch(`https://127.0.0.1:${servers.at(-1).address().port}${path}`,{method:'POST',headers:{authorization:'Bearer '+'d'.repeat(64),'content-type':'application/json'},body:JSON.stringify(body)});
  return {driver,bridge,servers,fresh,service:await fresh(),post};
}

test('Chrome disconnect persists across restart and reconnect retains registration and unrelated preferences',async t=>{
  const id='a'.repeat(32),f=await setup(t,{chromeBridgeEnabled:false,chromeExtensionId:id,icueBridgeEnabled:true,other:42});
  await f.service.initializeChromeIntegration();
  expect(f.driver.starts).toBe(0);
  expect(f.service.chromeIntegrationStatus().state).toBe('disabled');
  expect(f.service.chromeIntegrationStatus().extensionId).toBe(id);
  await f.service.setChromeIntegrationEnabled(true);
  expect(f.service.chromeIntegrationStatus().state).toBe('running');
  await f.service.setChromeIntegrationEnabled(false);
  expect(f.servers[0].listening).toBe(false);
  f.service.stopChromeIntegration();
  const restarted=await f.fresh();await restarted.initializeChromeIntegration();
  expect(f.driver.starts, 'saved off never opens the receive port on startup').toBe(1);
  expect(restarted.chromeIntegrationStatus().state).toBe('disabled');
  expect(f.driver.saved).toStrictEqual({chromeBridgeEnabled:false,chromeExtensionId:id,icueBridgeEnabled:true,other:42});
  expect(f.driver.registrations, 'reconnect never silently registers an extension').toStrictEqual([]);
});

test('Chrome disconnect closes authenticated streams, rejects queued commands and clears sessions immediately',{timeout:5000},async t=>{
  const f=await setup(t);await f.service.initializeChromeIntegration();
  await f.post('/chrome',{tab_id:17,frame_id:0,document_id:'doc',sequence:1,media:{title:'Track'}});
  expect(f.bridge.chromeConnectionStatus().sessions).toBe(1);
  const response=await fetch(`https://127.0.0.1:${f.servers[0].address().port}/chrome/events`,{headers:{authorization:'Bearer '+'d'.repeat(64),'x-sdmc-client':'11111111-1111-4111-8111-111111111111'}});
  const reader=response.body.getReader();await reader.read();
  const failed=expect(f.bridge.chromeCommand(17,0,'doc','Track','play-pause',undefined,'media-1')).rejects.toThrow(/stopped/);
  await f.service.setChromeIntegrationEnabled(false);await failed;
  await reader.read().catch(()=>{});
  await expect(f.bridge.chromeCommand(17,0,'doc','Track','play-pause',undefined,'media-1')).rejects.toThrow(/stopped/);
  await f.service.setChromeIntegrationEnabled(true);
  await f.post('/chrome/status',{});
  expect(f.bridge.chromeConnectionStatus().sessions, 'old targets must not survive reconnect').toBe(0);
  await Promise.all([f.service.setChromeIntegrationEnabled(false),f.service.setChromeIntegrationEnabled(true),f.service.setChromeIntegrationEnabled(false)]);
  expect(f.servers.some(s=>s.listening)).toBe(false);
});

test('Chrome reconfiguration validates IDs, saves only successful registrations and enables reconnect',async t=>{
  const first='a'.repeat(32),second='b'.repeat(32),f=await setup(t,{chromeBridgeEnabled:false,chromeExtensionId:first,other:'keep'});
  await f.service.initializeChromeIntegration();
  for(const id of [undefined,'',first+second,'invalid']) expect((await f.service.configureChromeIntegration(id)).status).toBe('failed');
  expect(f.driver.registrations).toStrictEqual([]);
  f.driver.registration={status:'failed',message:'failed'};
  expect((await f.service.configureChromeIntegration(second)).status).toBe('failed');
  expect(f.driver.saved.chromeExtensionId).toBe(first);
  expect(f.driver.starts).toBe(0);
  f.driver.registration=undefined;
  expect((await f.service.configureChromeIntegration(second)).status).toBe('registered');
  expect(f.service.chromeIntegrationStatus().extensionId).toBe(second);
  expect(f.service.chromeIntegrationStatus().state).toBe('running');
  expect(f.driver.saved).toStrictEqual({chromeBridgeEnabled:true,chromeExtensionId:second,other:'keep'});
  let finish;f.driver.registration=new Promise(resolve=>{finish=resolve;});
  const configuring=f.service.configureChromeIntegration(first);
  expect((await f.service.configureChromeIntegration(second)).status).toBe('failed');
  finish({status:'registered',message:'Registered'});await configuring;
  expect(f.driver.saved.chromeExtensionId).toBe(first);
});

test('Chrome save failures preserve the current connection, and startup errors can be retried',async t=>{
  const f=await setup(t);await f.service.initializeChromeIntegration();
  f.driver.failSave=true;
  await expect(f.service.setChromeIntegrationEnabled(false)).rejects.toThrow(/save failed/);
  expect(f.servers[0].listening).toBe(true);
  f.driver.failSave=false;await f.service.setChromeIntegrationEnabled(false);
  f.driver.failStart=true;await f.service.setChromeIntegrationEnabled(true);
  expect(f.service.chromeIntegrationStatus().state).toBe('error');
  f.driver.failStart=false;await f.service.setChromeIntegrationEnabled(true);
  expect(f.service.chromeIntegrationStatus().state).toBe('running');
  f.driver.saved={chromeBridgeEnabled:false};f.driver.receive({settings:f.driver.saved});
  await once(f.servers.at(-1),'close');
  await new Promise(resolve=>setImmediate(resolve));
  expect(f.service.chromeIntegrationStatus().state).toBe('disabled');
});

test('Chrome waits for settings and never opens a port if shutdown occurs during loading',async t=>{
  const f=await setup(t);let release;f.driver.read=()=>new Promise(resolve=>{release=resolve;});
  const initializing=f.service.initializeChromeIntegration();await new Promise(resolve=>setImmediate(resolve));
  f.service.stopChromeIntegration();release({});await initializing;
  expect(f.driver.starts).toBe(0);
  await expect(f.service.setChromeIntegrationEnabled(true)).rejects.toThrow(/Plugin stopped/);
});
