import {expect, test} from 'vitest';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, writeFile, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join, relative, isAbsolute} from 'node:path';
import {load,mockModules} from '../support/load.mjs';
import {tls, httpsFetch as fetch} from '../support/tls-fixture.mjs';
import {icueBackend} from './icue-backend.mjs';

async function setup(t) {
  const root = fileURLToPath(new URL('../.generated/', import.meta.url));
  await mkdir(root, {recursive:true});
  const directory = await mkdtemp(join(root, 'icue-runtime-'));
  await mkdir(join(directory, 'StreamDeckMediaControls'));
  const previous = process.env.LOCALAPPDATA;
  process.env.LOCALAPPDATA = directory;
  const fixture = icueBackend();
  globalThis.__icueRuntime = {...fixture, tls, credentialLoads:0, chromeCalls:[]};
  t.onTestFinished(async () => {
    if (previous === undefined) delete process.env.LOCALAPPDATA;
    else process.env.LOCALAPPDATA = previous;
    delete globalThis.__icueRuntime;
    const inside = relative(root, directory);
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error('Unsafe test cleanup path');
    await rm(directory, {recursive:true, force:true, maxRetries:5, retryDelay:100});
  });
  const mocks = {
    state:`const b=globalThis.__icueRuntime.backend;export const currentMedia=b.media,availableSessions=b.sessions,audioTarget=b.audio,audioTargets=b.audioTargets,subscribeChanges=b.subscribe;`,
    native:`export const nativeCommand=globalThis.__icueRuntime.backend.native;`,
    chrome:`const d=globalThis.__icueRuntime;export const chromeConnectionStatus=d.backend.chromeStatus;export async function chromeCommand(...args){d.chromeCalls.push(args);}`,
    credentials:`export function loadIcueTls(){const d=globalThis.__icueRuntime;d.credentialLoads++;return d.tls;}`
  };
  const ports=mockModules({
    "media-state.js":mocks.state,
    "native-client.js":mocks.native,
    "chrome-server.js":mocks.chrome,
    "icue-credentials.js":mocks.credentials
  });
  const runtime = await load('icue/icue-runtime', [ports]);
  const servers = [];
  t.onTestFinished(async () => {
    for (const server of servers) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
  });
  const start = options => {const result = runtime.startIcueBridge(options); servers.push(result.server); return result;};
  return {...fixture, start, driver:globalThis.__icueRuntime,
    tokenFile:join(directory, 'StreamDeckMediaControls', 'icue-token.txt')};
}

test('embedded iCUE bridge reuses the shared media/Chrome backend and the standalone token', async t => {
  const f = await setup(t);
  const token = 'c'.repeat(64);
  await writeFile(f.tokenFile, token+'\n');
  const {server, tokenFile} = f.start({port:0});
  expect(tokenFile).toBe(f.tokenFile);
  await once(server, 'listening');
  const url = `https://127.0.0.1:${server.address().port}`;
  expect((await fetch(url+'/events')).status).toBe(401);
  const response = await fetch(url+'/events?media='+encodeURIComponent(f.chrome.session_id), {
    headers:{authorization:`Bearer ${token}`, origin:'null'}});
  const reader = response.body.getReader();
  let data = '';
  while (!data.includes('\n')) data += new TextDecoder().decode((await reader.read()).value);
  const state = JSON.parse(data.split('\n')[0]);
  expect(state.media.title).toBe(f.chrome.title);
  expect(state.chrome).toStrictEqual({state:'connected'});
  const result = await fetch(url+'/command', {method:'POST',
    headers:{authorization:`Bearer ${token}`, origin:'null', 'content-type':'application/json'},
    body:JSON.stringify({view:state.view, command:'play-pause'})});
  expect(result.status).toBe(200);
  expect(f.driver.chromeCalls).toStrictEqual([[1, 0, 'doc', 'Browser Track', 'play-pause', undefined, 'media-1', undefined]]);
  await reader.cancel();
  expect(await readFile(f.tokenFile, 'utf8')).toBe(token+'\n');
  const duplicate = f.start({port:server.address().port});
  const [error] = await once(duplicate.server, 'error');
  expect(error.code).toBe('EADDRINUSE');
  expect(f.driver.credentialLoads).toBe(2);
  expect(await readFile(f.tokenFile, 'utf8')).toBe(token+'\n');
});

test('embedded iCUE bridge creates a separate token and fails closed on a damaged existing token', async t => {
  const f = await setup(t);
  const {server} = f.start({port:0});
  await once(server, 'listening');
  const token = (await readFile(f.tokenFile, 'utf8')).trim();
  expect(token).toMatch(/^[a-f0-9]{64}$/);
  expect(token, 'Chrome and iCUE must use different tokens').not.toBe('a'.repeat(64));
  await writeFile(f.tokenFile, 'damaged');
  expect(() => f.start({port:0})).toThrow(/Invalid iCUE token/);
  expect(await readFile(f.tokenFile, 'utf8')).toBe('damaged');
});
