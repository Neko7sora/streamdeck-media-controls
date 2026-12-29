import {expect, test} from "vitest";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source=readFileSync(new URL("../../app/chrome-extension/localization.js",import.meta.url),"utf8")+'\n'+readFileSync(new URL("../../app/chrome-extension/options.js",import.meta.url),"utf8");
const flush=()=>new Promise(setImmediate);
function deferred(){
  let resolve,reject;
  const promise=new Promise((done,fail)=>{resolve=done;reject=fail;});
  return {promise,resolve,reject};
}
function options({language="ja",load=Promise.resolve({}),write=async()=>{},connect,connection=Promise.resolve({state:'disabled'}),extensionId="a".repeat(32),manifest=()=>({name:"Installed Media Bridge",version:"1.2.3"}),clipboard={writeText:async()=>{}}}={}){
  const elements=new Map(["enabled","token","status","save","connection","connection-title","connection-detail","retry-connection","setup","setup-summary","extension-id","extension-name","extension-version","copy-extension-id","copy-id-status","open-streamdeck"].map(id=>[id,{
    dataset:{},
    checked:false,value:"",textContent:"",disabled:false,open:id==="setup",listeners:{},
    addEventListener(event,fn){this.listeners[event]=fn;},focus(){this.focused=true;},select(){this.selected=true;}
  }]));
  const writes=[];
  const timers=new Map();let nextTimer=0,poll,now=1000;
  vm.runInNewContext(source,{navigator:{clipboard},Date:{now:()=>now},setInterval(fn){poll=fn;},setTimeout(fn){timers.set(++nextTimer,fn);return nextTimer;},clearTimeout(id){timers.delete(id);},document:{documentElement:{},querySelectorAll:()=>[],getElementById:id=>elements.get(id)},chrome:{i18n:{getUILanguage:()=>language},runtime:{id:extensionId,getManifest:manifest,connect,async sendMessage(){return typeof connection==="function"?connection():connection;}},storage:{local:{
    get:()=>load,
    set(value){writes.push({...value});return write(value);}
  }}}});
  return {elements,writes,poll:()=>poll(),advance(ms,runPoll=true){now+=ms;if(runPoll) poll();},timeout(){for(const [id,fn] of timers){timers.delete(id);fn();}},change(value){elements.get("enabled").checked=value;elements.get("enabled").listeners.change();},save:()=>elements.get("save").listeners.click(),retry:()=>elements.get("retry-connection").listeners.click(),toggleSetup(){elements.get("setup-summary").listeners.click();elements.get("setup").open=!elements.get("setup").open;}};
}
function statusPort(){
  let receive,onDisconnect;
  return {sent:[],disconnected:false,onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(fn){onDisconnect=fn;}},
    postMessage(message){this.sent.push(message);},receive(message){receive(message);},
    disconnect(){this.disconnected=true;onDisconnect();}};
}
function assertDisabled(page,disabled,saveDisabled=disabled){
  expect(page.elements.get("enabled").disabled, "enabled").toBe(disabled);
  expect(page.elements.get("save").disabled, "save").toBe(saveDisabled);
}

test('setup reads the installed extension identity even while settings and connection are unavailable',async()=>{
  for(const extensionId of ['iagfcpchjohmpnnlcgppdcadehinhdpa','p'.repeat(32)]) {
    const page=options({extensionId,load:Promise.reject(Error('storage unavailable')),connection:Promise.reject(Error('worker unavailable'))});
    await flush();
    expect(page.elements.get('extension-id').value).toBe(extensionId);
    expect(page.elements.get('extension-name').textContent).toBe('Installed Media Bridge');
    expect(page.elements.get('extension-version').textContent).toBe('1.2.3');
    expect(page.elements.get('copy-extension-id').disabled).toBe(false);
    expect(page.elements.get('open-streamdeck').href).toBe(`streamdeck://plugins/message/dev.n7s.media-controls/chrome/setup?extensionId=${extensionId}`);
    expect(page.writes).toStrictEqual([]);
  }
});

test('copy writes only the actual extension ID and reports completion after the write',async()=>{
  const copied=[],pending=deferred();
  const page=options({clipboard:{writeText(value){copied.push(value);return pending.promise;}}});
  const button=page.elements.get('copy-extension-id');
  // Even a modified input cannot substitute another ID in the copy operation.
  page.elements.get('extension-id').value='b'.repeat(32);
  const copying=button.listeners.click();
  expect(button.disabled).toBe(true);
  expect(page.elements.get('copy-id-status').textContent).toBe('');
  await button.listeners.click();
  expect(copied).toStrictEqual(['a'.repeat(32)]);
  pending.resolve();await copying;
  expect(button.disabled).toBe(false);
  expect(page.elements.get('copy-id-status').textContent).toMatch(/コピーしました/);
  expect(page.writes).toStrictEqual([]);
});

test('unavailable or denied clipboard selects the ID for manual copying and permits retry',async()=>{
  for(const clipboard of [undefined,{writeText:async()=>{throw Error('denied');}}]) {
    const page=options({clipboard:clipboard??{}});
    await page.elements.get('copy-extension-id').listeners.click();
    const input=page.elements.get('extension-id');
    expect(input.focused).toBe(true);expect(input.selected).toBe(true);
    expect(page.elements.get('copy-id-status').textContent).toMatch(/コピーできませんでした/);
    expect(page.elements.get('copy-extension-id').disabled).toBe(false);
  }
});

test('missing extension metadata stays unknown without blocking settings',async()=>{
  const page=options({manifest:()=>{throw Error('extension reloaded');}});
  await flush();
  for(const id of ['extension-name','extension-version']) expect(page.elements.get(id).textContent).toBe('取得できません');
  expect(page.elements.get('extension-id').value).toBe('取得できません');
  expect(page.elements.get('copy-extension-id').disabled).toBe(true);
  assertDisabled(page,false,true);
});

test('English and unsupported Chrome languages use English connection and save messages',async()=>{
  for(const language of ['en-US','de']) {
    const page=options({language,connection:Promise.resolve({state:'connected'})});
    await flush();
    expect(page.elements.get('connection-title').textContent).toBe('Connected to Stream Deck');
    page.change(true);
    await page.save();
    expect(page.elements.get('status').textContent).toBe('Settings saved.');
  }
});

test('popup receives pushed changes and ignores an older status request after a push',async()=>{
  const gate=deferred(),sent=[];let receive,disconnect;
  const port={onMessage:{addListener(fn){receive=fn;}},onDisconnect:{addListener(fn){disconnect=fn;}},postMessage(value){sent.push(value);}};
  const page=options({connection:gate.promise,connect:()=>port});
  receive({state:'connected'});gate.resolve({state:'disabled'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('connected');
  page.poll();expect(sent.at(-1).type).toBe('status');
  receive({state:'disabled'});expect(page.elements.get('connection').dataset.state).toBe('disabled');
  disconnect();expect(page.elements.get('connection').dataset.state).toBe('unavailable');
});

test('a disconnected status port invalidates pending replies before reconnecting',async()=>{
  const pending=deferred(),ports=[statusPort(),statusPort()];let connections=0,requests=0;
  const page=options({connect:()=>ports[connections++],connection:()=>++requests===1?pending.promise:Promise.resolve({state:'disabled'})});
  ports[0].disconnect();
  expect(page.elements.get('connection').dataset.state).toBe('unavailable');
  pending.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state, 'pre-disconnect replies must not restore connected status').toBe('unavailable');
  page.poll();await flush();
  expect(connections).toBe(2);
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
  ports[0].receive({state:'connected'});
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
  ports[1].receive({state:'connected'});
  expect(page.elements.get('connection').dataset.state).toBe('connected');
});

test('a silent status port is released and replaced while settings edits are preserved',async()=>{
  const pending=deferred(),ports=[statusPort(),statusPort()];let connections=0,requests=0;
  const page=options({connect:()=>ports[connections++],connection:()=>++requests===1?Promise.resolve({state:'connected'}):pending.promise});
  await flush();ports[0].receive({state:'connected'});page.change(true);
  page.advance(5000);
  expect(connections, 'a healthy port should be reused').toBe(1);
  expect(ports[0].sent.at(-1).type).toBe('status');
  page.advance(5000);
  expect(ports[0].disconnected).toBe(true);
  expect(connections, 'a silent port must not permanently suppress reconnects').toBe(2);
  expect(page.elements.get('connection').dataset.state).toBe('unavailable');
  ports[1].receive({state:'disabled'});
  ports[0].disconnect();ports[0].receive({state:'connected'});
  pending.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
  expect(page.elements.get('enabled').checked).toBe(true);
  expect(page.elements.get('save').disabled).toBe(false);
  expect(page.elements.get('status').dataset.state).toBe('dirty');
  expect(page.writes).toStrictEqual([]);
});

test('a failed status-port send reconnects immediately without accepting its pending reply',async()=>{
  const pending=deferred(),ports=[statusPort(),statusPort()];let connections=0,requests=0;
  ports[0].postMessage=()=>{throw Error('port closed');};
  const page=options({connect:()=>ports[connections++],connection:()=>++requests===1?pending.promise:Promise.resolve({state:'disabled'})});
  page.poll();await flush();
  expect(ports[0].disconnected).toBe(true);
  expect(connections).toBe(2);
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
  pending.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
});

test('manual retry replaces a silent status port before starting a fresh connection check',async()=>{
  const pending=deferred(),ports=[statusPort(),statusPort()];let connections=0,requests=0;
  const page=options({connect:()=>ports[connections++],connection:()=>++requests===1?Promise.resolve({state:'connected'}):pending.promise});
  await flush();page.advance(8000,false);page.retry();
  expect(ports[0].disconnected).toBe(true);
  expect(connections).toBe(2);
  expect(page.elements.get('connection').dataset.state).toBe('checking');
  expect(page.elements.get('retry-connection').disabled).toBe(true);
  ports[0].receive({state:'disabled'});
  pending.resolve({state:'connected'});await flush();
  page.advance(2000);
  expect(page.elements.get('connection').dataset.state).toBe('connected');
  expect(connections, 'the next poll should keep the replacement port').toBe(2);
  expect(ports[1].sent.at(-1).type).toBe('status');
});

test('popup shows live connection, disabled sending and connection failures separately from saved settings',async()=>{
  for(const [state,label] of [['connected','接続済み'],['disabled','送信は無効'],['disconnected','未接続']]) {
    const page=options({load:Promise.resolve({enabled:true}),connection:Promise.resolve({state})});await flush();
    expect(page.elements.get('connection').dataset.state).toBe(state);
    expect(page.elements.get('connection-title').textContent.includes(label)).toBeTruthy();
    expect(page.elements.get('status').textContent).toBe('');
  }
  const failure=deferred();const page=options({connection:failure.promise});failure.reject(Error('worker unavailable'));await flush();
  expect(page.elements.get('connection').dataset.state).toBe('unavailable');
  expect(page.elements.get('connection-title').textContent).toMatch(/確認できません/);
  expect(page.elements.get('connection-detail').textContent).not.toMatch(/連携を登録/);
});

test('missing or malformed worker responses do not claim that Stream Deck is disconnected',async()=>{
  for(const response of [undefined,{}, {state:'unknown'}]) {
    const page=options({connection:Promise.resolve(response)});await flush();
    expect(page.elements.get('connection').dataset.state).toBe('unavailable');
    expect(page.elements.get('connection-title').textContent).not.toMatch(/未接続/);
  }
});

test('a stalled connection check expires, ignores late success and recovers on the next poll',async()=>{
  const initial=deferred(),stalled=deferred();let calls=0;
  const page=options({connection:()=>++calls===1?initial.promise:calls===2?stalled.promise:Promise.resolve({state:'disconnected'})});
  initial.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('connected');
  page.poll();page.poll();
  expect(calls, 'polling must not accumulate requests while the worker is silent').toBe(2);
  page.timeout();
  expect(page.elements.get('connection').dataset.state).toBe('unavailable');
  stalled.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state, 'an expired reply cannot revive a connected indicator').toBe('unavailable');
  page.poll();await flush();
  expect(page.elements.get('connection').dataset.state).toBe('disconnected');
});

test('manual connection retry gives immediate progress and can recover without changing settings',async()=>{
  const retried=deferred();let calls=0;
  const page=options({load:Promise.resolve({enabled:true}),connection:()=>++calls===1?Promise.resolve({state:'disconnected'}):retried.promise});
  await flush();
  expect(page.elements.get('retry-connection').disabled).toBe(false);
  page.retry();
  expect(calls).toBe(2);
  expect(page.elements.get('connection').dataset.state).toBe('checking');
  expect(page.elements.get('retry-connection').disabled).toBe(true);
  retried.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('connected');
  expect(page.elements.get('retry-connection').disabled).toBe(false);
  expect(page.writes).toStrictEqual([]);
});

test('manual connection retry times out and offers recovery again',async()=>{
  const stalled=deferred();let calls=0;
  const page=options({connection:()=>++calls===1?Promise.resolve({state:'disconnected'}):stalled.promise});
  await flush();page.retry();page.timeout();
  expect(page.elements.get('connection').dataset.state).toBe('unavailable');
  expect(page.elements.get('retry-connection').disabled).toBe(false);
  stalled.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('unavailable');
});

test('setup collapses when connected and reopens for disconnected users',async()=>{
  let state='connected';
  const page=options({connection:async()=>({state})});
  expect(page.elements.get('setup').open).toBe(true);
  await flush();
  expect(page.elements.get('setup').open).toBe(false);
  page.retry();
  expect(page.elements.get('setup').open, 'checking must not flash open the instructions').toBe(false);
  await flush();state='disconnected';page.poll();await flush();
  expect(page.elements.get('setup').open).toBe(true);
});

test('connection updates preserve a setup disclosure manually opened or closed',async()=>{
  for(const initial of ['connected','disconnected']) {
    let state=initial;
    const page=options({connection:async()=>({state})});await flush();
    page.toggleSetup();
    const chosen=page.elements.get('setup').open;
    state=initial==='connected'?'disconnected':'connected';
    page.poll();await flush();
    expect(page.elements.get('setup').open).toBe(chosen);
    state=initial;page.poll();await flush();
    expect(page.elements.get('setup').open).toBe(chosen);
  }
});

test('saving settings starts a new connection check and an older response cannot undo it',async()=>{
  const earlier=deferred(),latest=deferred();let calls=0;
  const page=options({load:Promise.resolve({enabled:true}),connection:()=>++calls===1?earlier.promise:latest.promise});
  await flush();page.elements.get('enabled').checked=false;
  await page.save();
  expect(calls, 'saving must not wait for the previous connection check').toBe(2);
  latest.resolve({state:'disabled'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
  earlier.resolve({state:'connected'});await flush();
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
  page.timeout();
  expect(page.elements.get('connection').dataset.state).toBe('disabled');
});

test("options cannot overwrite saved settings before their initial read finishes",async()=>{
  const load=deferred(),page=options({load:load.promise});
  assertDisabled(page,true);
  await page.save();
  expect(page.writes.length).toBe(0);
  load.resolve({enabled:true});
  await flush();
  assertDisabled(page,false,true);
  expect(page.elements.get("enabled").checked).toBe(true);
  page.elements.get("enabled").checked=false;
  await page.save();
  expect(page.writes).toStrictEqual([{enabled:false}]);
});

test("failed initial reads keep controls disabled and never save empty defaults",async()=>{
  const load=deferred(),page=options({load:load.promise});
  load.reject(new Error("Storage unavailable"));
  await flush();
  assertDisabled(page,true);
  expect(page.elements.get("status").textContent).toMatch(/読み込めませんでした/);
  await page.save();
  expect(page.writes.length).toBe(0);
});

test("options serialize saves without a pairing token",async()=>{
  const write=deferred(),page=options({write:()=>write.promise});
  await flush();
  page.elements.get("enabled").checked=true;
  const saved=page.save();
  assertDisabled(page,true);
  await page.save();
  expect(page.writes).toStrictEqual([{enabled:true}]);
  write.resolve();
  await saved;
  assertDisabled(page,false,true);
  expect(page.elements.get("status").textContent).toMatch(/保存しました/);
});

test("failed saves preserve edits and release the form for retry",async()=>{
  let attempts=0;
  const page=options({write:async()=>{if(++attempts===1) throw new Error("Storage unavailable");}});
  await flush();
  page.elements.get("enabled").checked=true;
  page.elements.get("token").value="c".repeat(64);
  await page.save();
  assertDisabled(page,false);
  expect(page.elements.get("enabled").checked).toBe(true);
  expect(page.elements.get("status").textContent).toMatch(/保存できませんでした/);
  await page.save();
  expect(page.writes.length).toBe(2);
  expect(page.elements.get("status").textContent).toMatch(/保存しました/);
});

test("Save is available only for changes and returning to the saved value clears the pending message",async()=>{
  const page=options();
  await flush();
  assertDisabled(page,false,true);
  await page.save();
  expect(page.writes.length, 'unchanged settings must not write storage').toBe(0);

  page.change(true);
  assertDisabled(page,false,false);
  expect(page.elements.get('status').dataset.state).toBe('dirty');
  expect(page.elements.get('status').textContent).toBeTruthy();
  page.change(false);
  assertDisabled(page,false,true);
  expect(page.elements.get('status').textContent).toBe('');

  page.change(true);
  await page.save();
  assertDisabled(page,false,true);
  expect(page.elements.get('status').dataset.state).toBe('saved');
  await page.save();
  expect(page.writes.length, 'saved settings must not be written again').toBe(1);
  page.change(false);
  assertDisabled(page,false,false);
  expect(page.elements.get('status').dataset.state).toBe('dirty');
  page.change(true);
  assertDisabled(page,false,true);
  expect(page.elements.get('status').textContent).toBe('');
});
