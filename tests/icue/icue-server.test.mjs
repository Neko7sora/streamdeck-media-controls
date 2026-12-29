import {expect, test} from 'vitest';
import {once} from 'node:events';
import {createHmac} from 'node:crypto';
import {connect} from 'node:tls';
import {load} from '../support/load.mjs';
import {tls, httpsFetch as fetch} from '../support/tls-fixture.mjs';
import {icueBackend} from './icue-backend.mjs';
const {startIcueServer} = await load('icue/icue-server');
const token = 'c'.repeat(64);
async function setup(t, identity = tls) {
  const f = icueBackend(), server = startIcueServer(f.backend, {token, tls:identity, port:0});
  await once(server, 'listening');
  const url = `https://127.0.0.1:${server.address().port}`;
  t.onTestFinished(async () => {server.closeAllConnections(); await new Promise(resolve => server.close(resolve));});
  const headers = {authorization:`Bearer ${token}`, origin:'null'};
  const command = (view, command, value) => fetch(url + '/command', {method:'POST', headers:{...headers, 'content-type':'application/json'}, body:JSON.stringify({view, command, value})});
  async function snapshot(media = 'auto', audio = 'master') {
    const response = await fetch(`${url}/events?${new URLSearchParams({media,audio})}`, {headers});
    const reader = response.body.getReader(), decoder = new TextDecoder(); let line = '';
    while (!line.includes('\n')) {const next = await reader.read(); expect(next.done).toBe(false); line += decoder.decode(next.value);}
    await reader.cancel(); return JSON.parse(line.split('\n')[0]);
  }
  return {...f, server, url, headers, command, snapshot};
}
test('iCUE HTTPS requires auth, exact loopback Host and null origin; preflights do not authorize commands', async t => {
  const f = await setup(t);
  expect((await fetch(f.url+'/events')).status).toBe(401);
  expect((await fetch(f.url+'/events',{headers:{...f.headers,origin:'https://evil.example'}})).status).toBe(403);
  expect((await fetch(f.url+'/events',{headers:{...f.headers,host:'127.0.0.1:1'}})).status).toBe(403);
  expect((await fetch(f.url+'/events',{method:'OPTIONS',headers:{origin:'null','access-control-request-method':'GET','access-control-request-headers':'authorization'}})).status).toBe(204);
  expect((await fetch(f.url+'/events',{method:'OPTIONS',headers:{origin:'null','access-control-request-method':'DELETE'}})).status).toBe(403);
  expect((await f.command('bogus','play-pause')).status).toBe(409);
  const state = await f.snapshot();
  expect(state.media.title).toBe('Track A'); expect(state.media.position >= 30).toBe(true);
  expect(state.audio.volume).toBe(.5); expect(state.sessions.length).toBe(2);
  expect((await f.command(state.view+'x','play-pause')).status).toBe(409);
  const expired = JSON.parse(Buffer.from(state.view.split('.')[0],'base64url').toString());
  expired.expires = Date.now()-1;
  const body = Buffer.from(JSON.stringify(expired)).toString('base64url');
  const receipt = body+'.'+createHmac('sha256',token).update(body).digest('base64url');
  expect((await f.command(receipt,'play-pause')).status).toBe(409);
  expect(f.calls.length).toBe(0);
});
test('iCUE selects a post-quantum certificate when supported and RSA for legacy clients', async t => {
  const {createBridgeIdentity} = await load('native/bridge-identity');
  const pq = createBridgeIdentity('iCUE bridge test');
  const ca = [pq.cert, tls.cert];
  const {server} = await setup(t, {cert:ca, key:[pq.key, tls.key]});
  for (const [options, expected] of [
    [{}, 'ml-dsa-65'],
    [{minVersion:'TLSv1.3', ecdhCurve:'X25519MLKEM768', sigalgs:'mldsa65'}, 'ml-dsa-65'],
    [{minVersion:'TLSv1.3', ecdhCurve:'X25519', sigalgs:'rsa_pss_rsae_sha256:rsa_pkcs1_sha256'}, 'rsa'],
    [{maxVersion:'TLSv1.2', ecdhCurve:'X25519'}, 'rsa'],
  ]) {
    const client = connect({...options, host:'127.0.0.1', port:server.address().port, ca});
    try {
      await once(client, 'secureConnect');
      expect(client.getPeerX509Certificate().publicKey.asymmetricKeyType).toBe(expected);
    } finally {
      client.destroy();
    }
  }
});
test('iCUE commands retain displayed media identity, reject track/session races and check current capabilities', async t => {
  const f = await setup(t); const state = await f.snapshot();
  expect((await f.command(state.view,'play-pause')).status).toBe(200);
  expect(f.calls.pop()).toStrictEqual({command:'play-pause',session_id:f.windows.session_id});
  f.windows.title = 'Track B';
  expect((await f.command(state.view,'next')).status).toBe(409);
  const fresh = await f.snapshot();
  f.setCurrent(f.chrome);
  expect((await f.command(fresh.view,'next')).status).toBe(409);
  f.setCurrent(f.windows); f.windows.controls.next = false;
  expect((await f.command(fresh.view,'next')).status).toBe(409);
  const selected = await f.snapshot('disconnected');
  expect(selected.media).toBe(null); expect((await f.command(selected.view,'stop')).status).toBe(409);
  expect(f.calls.length).toBe(0);
});

test('iCUE Qt file:// origin can preflight and authenticate; other file origins and remote sites remain rejected', async t => {
  const f = await setup(t);
  const preflight = await fetch(f.url+'/events',{method:'OPTIONS',headers:{origin:'file://',
    'access-control-request-method':'GET','access-control-request-headers':'authorization'}});
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe('file://');
  expect((await fetch(f.url+'/events',{headers:{origin:'file://'}})).status).toBe(401);
  const response = await fetch(f.url+'/events',{headers:{...f.headers,origin:'file://'}});
  expect(response.status).toBe(200);expect(response.headers.get('access-control-allow-origin')).toBe('file://');
  expect(response.headers.get('vary')).toBe('Origin');
  const reader=response.body.getReader();expect((await reader.read()).done).toBe(false);await reader.cancel();
  for (const origin of ['file://evil.example','file:///some/page','https://evil.example','http://localhost:39762']) {
    const denied=await fetch(f.url+'/events',{headers:{...f.headers,origin}});
    expect(denied.status).toBe(403);expect(denied.headers.get('access-control-allow-origin')).toBe(null);
  }
});
test('iCUE seeks use absolute provider ranges and Chrome document identity, with no global fallback', async t => {
  const f = await setup(t); const state = await f.snapshot(f.chrome.session_id);
  expect((await f.command(state.view,'seek',55)).status).toBe(200);
  expect(f.calls.pop()).toStrictEqual({source:'chrome',session_id:f.chrome.session_id,command:'seek',position:70});
  expect((await f.command(state.view,'next')).status).toBe(409);
  expect((await f.command(state.view,'seek','55')).status).toBe(409);
  f.chrome.browser_media.target_id = 'replacement';
  expect((await f.command(state.view,'seek',15)).status).toBe(409);
  expect(f.calls.length).toBe(0);
});
test('iCUE volume and mute stay on the selected audio session and reject missing/unknown metadata', async t => {
  const f = await setup(t); const state = await f.snapshot('auto',f.audio.id);
  expect((await f.command(state.view,'volume',.75)).status).toBe(200);
  expect(f.calls.pop()).toStrictEqual({command:'volume',target:f.audio.id,value:.75});
  expect((await f.command(state.view,'mute')).status).toBe(200);
  expect(f.calls.pop().target).toBe(f.audio.id);
  expect((await f.command(state.view,'volume',1.1)).status).toBe(409);
  f.audio.pid++;
  expect((await f.command(state.view,'mute')).status).toBe(409);
  f.master.volume = null; f.master.muted = null;
  const unknown = await f.snapshot();
  expect((await f.command(unknown.view,'volume',.5)).status).toBe(409);
  expect((await f.command(unknown.view,'mute')).status).toBe(409);
  expect(f.calls.length).toBe(0);
});
test('iCUE streams deliver large artwork intact, sanitize URLs, push changes and release subscribers', {timeout:10000}, async t => {
  const f = await setup(t);
  f.windows.artwork_data_url = 'data:image/png;base64,'+'A'.repeat(200000);
  f.windows.favicon_data_url = 'https://untrusted.example/icon.png';
  const [[, serverResponse], response] = await Promise.all([
    once(f.server, 'request', {signal:t.signal}),
    fetch(f.url+'/events',{headers:f.headers}),
  ]);
  const reader = response.body.getReader();
  let pending = ''; const decoder = new TextDecoder();
  const next = async () => {
    while (!pending.includes('\n')) {const value = await reader.read(); pending += decoder.decode(value.value);}
    const end = pending.indexOf('\n'), line = pending.slice(0,end); pending = pending.slice(end+1); return JSON.parse(line);
  };
  const initial = await next();
  expect(initial.media.artwork_data_url.length).toBe(200022); expect(initial.media.favicon_data_url).toBe(undefined);
  f.windows.title = 'Updated'; f.emit(); f.emit();
  expect((await next()).media.title).toBe('Updated');
  const closed = once(serverResponse, 'close', {signal:t.signal});
  await Promise.all([closed, reader.cancel()]);
  expect(f.listeners.size).toBe(0);
});
