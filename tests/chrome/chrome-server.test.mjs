import {expect, test} from "vitest";
import {once} from "node:events";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {load} from "../support/load.mjs";
import {tls,fetch,pinPath} from './chrome-tls-fixture.mjs';
const bridge=await load("chrome/chrome-server");
test("loopback bridge authenticates, validates, routes exact-frame commands and acknowledges errors",async t=>{
  const token="a".repeat(64),server=bridge.startChromeServer(()=>{},{token,tls,port:0});
  await once(server,"listening");
  t.onTestFinished(()=>{server.closeAllConnections();server.close();});
  const address=server.address();expect(address.address).toBe("127.0.0.1");
  const base=`https://127.0.0.1:${address.port}`;
  await expect(fetch(base+'/chrome/events',{maxVersion:'TLSv1.2'})).rejects.toMatchObject({code:'EPROTO'});
  await expect(fetch(base+'/chrome/events',{ecdhCurve:'X25519'})).rejects.toMatchObject({code:'EPROTO'});
  await expect(fetch(base+'/chrome/events',{sigalgs:'rsa_pss_rsae_sha256'})).rejects.toMatchObject({code:'EPROTO'});
  const post=(path,body,auth=token)=>fetch(base+path,{method:"POST",headers:{"content-type":"application/json","authorization":`Bearer ${auth}`},body:typeof body==="string"?body:JSON.stringify(body)});
  expect(bridge.chromeConnectionStatus().state).toBe('disconnected');
  expect((await post('/chrome/status',{},'wrong')).status).toBe(401);
  expect((await post('/chrome/status',[])).status).toBe(400);
  expect(bridge.chromeConnectionStatus().state).toBe('disconnected');
  expect((await post('/chrome/status',{})).status).toBe(200);
  const live=bridge.chromeConnectionStatus();
  expect(live.state).toBe('connected');expect(live.sessions).toBe(0);
  expect(bridge.chromeConnectionStatus(live.lastSeen+14999).state).toBe('connected');
  expect(bridge.chromeConnectionStatus(live.lastSeen+15000).state).toBe('disconnected');
  expect((await post("/chrome",{},"wrong")).status).toBe(401);
  expect((await fetch(base+"/token")).status).toBe(404);
  expect((await fetch(base+"/chrome",{method:"POST",headers:{authorization:`Bearer ${token}`,"content-type":"text/plain"},body:"{}"})).status).toBe(415);
  for(const invalid of ["{",[],{tab_id:-1,frame_id:0,sequence:1,media:{}},{tab_id:1,sequence:1,media:{}},{tab_id:1,frame_id:0,sequence:1,media:42}]) expect((await post("/chrome",invalid)).status).toBe(400);
  const update=(frame)=>({tab_id:9,frame_id:frame,document_id:"document",sequence:Date.now(),media:{title:"Song",artist:"Artist"}});
  await expect(bridge.chromeCommand(9,1,"document","Song","play-pause")).rejects.toThrow(/reload the extension and media page/);
  const command=bridge.chromeCommand(9,1,"document","Song","play-pause",undefined,"media-1");
  const other=await (await post("/chrome",update(0))).json();expect(other.commands).toStrictEqual([]);
  const reply=await (await post("/chrome",update(1))).json();expect(reply.commands.length).toBe(1);expect(reply.commands[0].frame_id).toBe(1);expect(reply.commands[0].target_id).toBe("media-1");
  expect((await (await post("/chrome",update(1))).json()).commands).toStrictEqual([]);
  await post("/chrome/result",{id:reply.commands[0].id,ok:true});await command;
  const failed=bridge.chromeCommand(9,1,"document","Song","next",undefined,"media-1");const rejected=expect(failed).rejects.toThrow(/unavailable|rejected/);
  const next=await (await post("/chrome",update(1))).json();await post("/chrome/result",{id:next.commands[0].id,ok:false});await rejected;
  expect((await post("/chrome",{...update(1),media:null})).status).toBe(200);
});
test("Windows pairing token has a restricted DACL and survives bridge restart",{skip:process.platform!=="win32"},async t=>{
  const root=await mkdtemp(fileURLToPath(new URL("../.generated/token-",import.meta.url)));
  const original=process.env.LOCALAPPDATA;process.env.LOCALAPPDATA=root;
  t.onTestFinished(async()=>{if(original===undefined) delete process.env.LOCALAPPDATA;else process.env.LOCALAPPDATA=original;await rm(root,{recursive:true,force:true});});
  const path=join(root,"StreamDeckMediaControls/chrome-token.txt");
  for(let i=0;i<2;i++){
    const server=bridge.startChromeServer(()=>{},{port:0});await once(server,"listening");
    const token=(await readFile(path,"utf8")).trim();expect(token).toMatch(/^[a-f0-9]{64}$/);
    const directory=join(root,'StreamDeckMediaControls'),certificate=await readFile(pinPath(directory));
    expect((await fetch(`https://127.0.0.1:${server.address().port}/chrome/status`,{ca:certificate,method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:'{}'})).status).toBe(200);
    const script=`$ErrorActionPreference='Stop';$a=[IO.File]::GetAccessControl($env:SDMC_TEST_FILE); $s=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; if(-not $a.AreAccessRulesProtected -and -not $a.Access[0].IsInherited){exit 1}; foreach($r in $a.Access){$id=$r.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value; if($id -ne $s -and $id -ne 'S-1-5-18'){exit 2}}`;
    for(const file of [path,pinPath(directory),join(directory,'chrome-pqc','private-key.pem')]) execFileSync(join(process.env.SystemRoot,"System32/WindowsPowerShell/v1.0/powershell.exe"),["-NoProfile","-NonInteractive","-Command",script],{windowsHide:true,env:{...process.env,SDMC_TEST_FILE:file}});
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    if(i===0) {t.token=token;t.certificate=certificate;} else {expect(token).toBe(t.token);expect(certificate).toStrictEqual(t.certificate);}
  }
});

test('profile namespaces isolate polling, acknowledgements and reconnected command streams',{timeout:10000},async t=>{
  const token='c'.repeat(64),server=bridge.startChromeServer(()=>{},{token,tls,port:0});
  await once(server,'listening');
  const base=`https://127.0.0.1:${server.address().port}`;
  const a='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',b='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const oldHost='11111111-1111-4111-8111-111111111111',newHost='22222222-2222-4222-8222-222222222222';
  const controllers=[];
  t.onTestFinished(()=>{for(const controller of controllers) controller.abort();server.closeAllConnections();server.close();});
  const post=async(path,body,host)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`,...(host?{'x-sdmc-client':host}:{})},body:JSON.stringify(body)});
  const update=(client,sequence=1)=>({protocol:2,client_id:client,tab_id:90,frame_id:0,document_id:'same-doc',sequence,base:null,media:{title:client===a?'Profile A':'Profile B'},images:{}});
  await post('/chrome/status',{});
  const initial=bridge.chromeConnectionStatus().sessions;
  for(const invalid of [null,17,'','bad:id','a'.repeat(1000)]) expect((await post('/chrome',{...update(a),client_id:invalid})).status).toBe(400);
  expect((await post('/chrome',update(a))).status).toBe(200);
  expect((await post('/chrome',update(b))).status).toBe(200);
  expect(bridge.chromeConnectionStatus().sessions, 'matching tab and document IDs coexist').toBe(initial+2);
  const pending=bridge.chromeCommand(90,0,'same-doc','Profile A','play-pause',undefined,'media-1',a);
  let completed=false;pending.then(()=>{completed=true;});
  expect((await (await post('/chrome',update(b,2))).json()).commands).toStrictEqual([]);
  const reply=await (await post('/chrome',update(a,2))).json();
  expect(reply.commands.length).toBe(1);expect(reply.commands[0].client_id).toBe(a);
  const result={id:reply.commands[0].id,ok:true};
  await post('/chrome/result',{...result,client_id:b});
  expect(completed, 'another profile cannot acknowledge the operation').toBe(false);
  await post('/chrome/result',result);
  expect(completed, 'legacy results cannot acknowledge namespaced operations').toBe(false);
  await post('/chrome/result',{...result,client_id:a});await pending;

  const subscribe=async host=>{
    const controller=new AbortController();controllers.push(controller);
    const response=await fetch(base+'/chrome/events',{headers:{authorization:`Bearer ${token}`,'x-sdmc-client':host},signal:controller.signal});
    const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
    return async()=>{
      while(!buffer.includes('\n')) {const value=await reader.read();expect(value.done).toBe(false);buffer+=decoder.decode(value.value,{stream:true});}
      const end=buffer.indexOf('\n'),event=JSON.parse(buffer.slice(0,end));buffer=buffer.slice(end+1);return event;
    };
  };
  // A native-host restart replaces only the transport owner, not the profile identity.
  const oldEvents=await subscribe(oldHost);expect((await oldEvents()).event).toBe('ready');
  await post('/chrome',update(a,3),oldHost);
  const newEvents=await subscribe(newHost);expect((await newEvents()).event).toBe('ready');
  await post('/chrome',{...update(a,4),base:3,media:{playback_state:'paused'}},newHost);
  await post('/chrome',update(a,3),oldHost);
  expect(bridge.chromeConnectionStatus().sessions, 'host reconnects preserve the existing session').toBe(initial+2);
  // A second profile's navigation must not delete A's stream owner or delta base.
  await post('/chrome',{...update(b,3),document_id:'next-doc'},oldHost);
  const pushed=bridge.chromeCommand(90,0,'same-doc','Profile A','stop',undefined,'media-1',a);
  const event=await newEvents();expect(event.event).toBe('command');expect(event.command.client_id).toBe(a);
  await post('/chrome/result',{id:event.command.id,ok:true,client_id:a},newHost);await pushed;
  const delta=await (await post('/chrome',{...update(a,5),base:4,media:{title:'Still A'}},newHost)).json();
  expect(delta.ok).toBe(true);expect(delta.resync).toBe(undefined);
  await post('/chrome',{...update(b,4),document_id:'next-doc',media:null},oldHost);
  expect(bridge.chromeConnectionStatus().sessions).toBe(initial+1);
  await post('/chrome',{...update(a,6),media:null},newHost);
  await post('/chrome',update(a,5),oldHost);
  expect(bridge.chromeConnectionStatus().sessions, 'delayed data cannot revive cleared media').toBe(initial);
  const badClient=await fetch(base+'/chrome/events',{headers:{authorization:`Bearer ${token}`,'x-sdmc-client':'-'.repeat(36)}});
  expect(badClient.status).toBe(400);
  await post('/chrome',{...update(a,10),document_id:'doc-seq-old'},oldHost);
  await post('/chrome',{...update(a,13),document_id:'doc-seq-new'},newHost);
  expect(bridge.chromeConnectionStatus().sessions).toBe(initial+1);
  await post('/chrome',{...update(a,11),document_id:'doc-seq-old'},oldHost);
  const navigatedDelta=await (await post('/chrome',{...update(a,14),document_id:'doc-seq-new',base:13,media:{title:'New page'}},newHost)).json();
  expect(navigatedDelta.ok, 'a delayed update must leave the current document delta base intact').toBe(true);
  await post('/chrome',{...update(a,12),document_id:'doc-seq-old',media:null},oldHost);
  expect(bridge.chromeConnectionStatus().sessions, 'a delayed clear must leave the current document visible').toBe(initial+1);
  await post('/chrome',{...update(a,15),document_id:'doc-seq-new',media:null},newHost);
  expect(bridge.chromeConnectionStatus().sessions).toBe(initial);
});
