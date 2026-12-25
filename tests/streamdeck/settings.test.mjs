import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inspector,displayFields} from './settings-harness.mjs';

test('iCUE switch uses plugin-wide settings, waits for confirmation, and handles failure and disconnect',()=>{
  const pi=inspector({mediaTarget:'A'},{language:'en'});
  const toggle=pi.elements.get('icue-enabled');
  assert.equal(toggle.disabled,true,'do not guess the saved global preference');
  pi.receive('sendToPropertyInspector',{icueIntegration:{enabled:true,ready:true,state:'running'}});
  assert.equal(toggle.disabled,false);assert.equal(toggle.checked,true);
  pi.change('icue-enabled',false);
  const request=pi.messages.at(-1).payload;
  assert.equal(request.request,'setIcueIntegration');assert.equal(request.enabled,false);
  assert.equal(toggle.disabled,true);assert.equal(toggle.checked,true,'retain the confirmed preference while saving');
  assert.equal(pi.messages.some(message=>message.event==='setSettings'),false,'the action settings must remain untouched');
  pi.receive('sendToPropertyInspector',{response:'icueIntegration',requestId:'old',icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  assert.equal(toggle.disabled,true);
  pi.receive('sendToPropertyInspector',{response:'icueIntegration',requestId:request.requestId,failed:false,icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  assert.equal(toggle.checked,false);assert.equal(toggle.disabled,false);
  assert.equal(pi.elements.get('icue-status').textContent,'iCUE bridge is off.');
  pi.change('icue-enabled',true);
  pi.receive('sendToPropertyInspector',{response:'icueIntegration',requestId:pi.messages.at(-1).payload.requestId,failed:true,icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  assert.equal(toggle.checked,false);assert.match(pi.elements.get('icue-status').textContent,/Could not save/);
  pi.change('icue-enabled',true);pi.timeout();
  assert.equal(toggle.disabled,true);assert.equal(pi.messages.at(-1).payload.request,'options');
  pi.receive('sendToPropertyInspector',{icueIntegration:{enabled:true,ready:true,state:'running'}});
  assert.equal(toggle.checked,true);assert.equal(toggle.disabled,false);
  assert.equal(pi.elements.get('icue-status').textContent,'iCUE bridge is running.','a fresh state clears the unconfirmed message');
  pi.advance(6100);assert.equal(toggle.disabled,true,'a silent plugin cannot accept another toggle');
  pi.receive('sendToPropertyInspector',{response:'alive'});pi.poll();assert.equal(toggle.disabled,false);
  pi.close();assert.equal(toggle.disabled,true);
  pi.open();assert.equal(toggle.disabled,true,'reopening waits for the current preference');
  pi.receive('sendToPropertyInspector',{icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  assert.equal(toggle.checked,false);assert.equal(toggle.disabled,false);
});

test('action settings are revealed after configuration and setup help opens through Stream Deck',()=>{
  const pi=inspector({},{language:'en',action:'dev.n7s.media-controls.mute'});
  assert.equal(pi.elements.get('action-settings').hidden,false);
  assert.equal(pi.elements.get('media-settings').hidden,true);
  const guide=pi.elements.get('setup-guide');guide.href='https://example.com/setup#chrome';
  pi.click('setup-guide');
  assert.equal(pi.messages.at(-1).event,'openUrl');
  assert.equal(pi.messages.at(-1).payload.url,guide.href);
  assert.equal(pi.messages.some(message=>message.event==='setSettings'),false);
});

test('appearance count follows supported fields even while its disclosure is closed',()=>{
  for(const [action,count] of [['now-playing-dial',10],['play-pause',7],['playback-time',5],['seek-forward',3],['seek-backward',3],['mute',4],['volume-dial',5]]) {
    const pi=inspector({},{action:`dev.n7s.media-controls.${action}`,language:'en'});
    const appearance=pi.elements.get('appearance-settings');appearance.open=false;
    assert.equal(pi.elements.get('display-summary').textContent,`${count} / ${count} visible`);
    assert.equal(pi.elements.get('show-all').disabled,true);
    pi.receive('sendToPropertyInspector',{sessions:[]});
    assert.equal(appearance.open,false);
    assert.equal(pi.elements.get('display-summary').textContent,`${count} / ${count} visible`);
    appearance.open=true;pi.change('scroll-text',false);
    assert.equal(appearance.open,true);
  }
});

test('show all restores only applicable display settings in one save and preserves newer changes',()=>{
  const hidden=Object.fromEntries(Object.values(displayFields).map(key=>[key,false]));
  const saved={...hidden,mediaTarget:'A',audioTarget:'app',scrollText:false,extra:'preserved'};
  const pi=inspector(saved,{action:'dev.n7s.media-controls.play-pause',language:'en'});
  const initial=pi.messages.at(-1).payload;
  assert.equal(pi.elements.get('display-summary').textContent,'0 / 7 visible');
  const before=pi.messages.filter(message=>message.event==='setSettings').length;
  pi.click('show-all');
  const expected={...saved,showControlIcon:true,showTarget:true,showTitle:true,showAppIcon:true,
    showArtist:true,showArtwork:true,showPiP:true};
  assert.deepEqual(pi.messages.at(-1).payload,expected);
  assert.equal(pi.messages.filter(message=>message.event==='setSettings').length,before+1);
  assert.equal(pi.elements.get('show-all').disabled,true);
  pi.receive('sendToPropertyInspector',{settingsRevision:initial.settingsRevision,settings:saved});
  assert.equal(pi.elements.get('display-summary').textContent,'7 / 7 visible');
  pi.receive('didReceiveSettings',{settings:{...saved,globalKeys:true}});
  assert.equal(pi.elements.get('display-summary').textContent,'0 / 3 visible');
  pi.click('show-all');
  assert.equal(pi.messages.at(-1).payload.showAppIcon,false);
  assert.equal(pi.elements.get('display-summary').textContent,'3 / 3 visible');
  pi.change('global',false);
  assert.equal(pi.elements.get('display-summary').textContent,'3 / 7 visible');
  pi.close();const messages=pi.messages.length;
  assert.equal(pi.elements.get('show-all').disabled,true);
  pi.click('show-all');assert.equal(pi.messages.length,messages);
  pi.open();assert.equal(pi.elements.get('show-all').disabled,false);
});

test('Chrome setup link opens and focuses setup without registering or overriding its disclosure',()=>{
  const pi=inspector();
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'disconnected'}});
  assert.equal(pi.elements.get('chrome-setup-link').hidden,false);
  const messages=pi.messages.length;
  pi.click('chrome-setup-link');
  assert.equal(pi.elements.get('chrome-setup').open,true);
  assert.equal(pi.elements.get('chrome-setup-summary').focused,true);
  assert.equal(pi.messages.length,messages);
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:0}});
  assert.equal(pi.elements.get('chrome-setup-link').hidden,false);
  assert.equal(pi.elements.get('chrome-setup').open,true);
  pi.close();assert.equal(pi.elements.get('chrome-setup-link').hidden,false);
});

test('action heading identifies the edited key and follows the Stream Deck language',()=>{
  assert.equal(inspector({},{action:'dev.n7s.media-controls.play-pause'}).elements.get('action-heading').textContent,'再生 / 一時停止');
  assert.equal(inspector({},{action:'dev.n7s.media-controls.volume-dial',language:'en'}).elements.get('action-heading').textContent,'Volume dial');
});
test("settings are editable only while connected so unsaved changes are never shown as applied",()=>{
  const pi=inspector({globalKeys:true},{connect:false});
  const assertDisabled=disabled=>{
    for(const id of ["media","audio","global","dial-mode","seek-step","scroll-text",...Object.keys(displayFields)]) assert.equal(pi.elements.get(id).disabled,disabled,id);
  };
  assertDisabled(true);
  pi.change("global",false);
  assert.equal(pi.elements.get("global").checked,true);
  assert.equal(pi.messages.length,0);
  pi.open();
  assertDisabled(false);
  pi.change("global",false);
  assert.deepEqual(pi.messages.at(-1).payload,{globalKeys:false});
  pi.close();
  assertDisabled(true);
  const count=pi.messages.length;
  pi.change("global",true);
  assert.equal(pi.elements.get("global").checked,false);
  assert.equal(pi.messages.length,count);
  assert.match(pi.elements.get("status").textContent,/接続が切れました/);
});

test('scrolling defaults on for every action and saved toggles survive stale replies and reconnects',()=>{
  for(const action of ['now-playing-dial','play-pause','previous','next','stop','mute','volume-up','volume-down','volume-dial']) {
    const options={action:`dev.n7s.media-controls.${action}`},saved={mediaTarget:'A',showTitle:false,extra:'preserved'};
    const pi=inspector(saved,options),initial=pi.messages.at(-1).payload;
    assert.equal(pi.elements.get('scroll-text').checked,true);
    assert.equal(pi.elements.get('scroll-help').hidden,false);
    pi.change('scroll-text',false);
    const expected={...saved,scrollText:false};
    assert.deepEqual(pi.messages.at(-1).payload,expected);
    pi.receive('sendToPropertyInspector',{settingsRevision:initial.settingsRevision,settings:saved});
    assert.equal(pi.elements.get('scroll-text').checked,false);
    const reopened=inspector(expected,options);
    assert.equal(reopened.elements.get('scroll-text').checked,false);
    reopened.change('scroll-text',true);
    assert.deepEqual(reopened.messages.at(-1).payload,{...expected,scrollText:true});
    pi.close();const count=pi.messages.length;
    pi.change('scroll-text',true);
    assert.equal(pi.elements.get('scroll-text').checked,false);
    assert.equal(pi.messages.length,count);
    pi.receive('didReceiveSettings',{settings:{...expected,scrollText:true}});
    assert.equal(pi.elements.get('scroll-text').checked,true);
  }
});

test('display settings default to visible and show only items supported by each action',()=>{
  for(const action of ["now-playing-dial","play-pause","previous","next","stop","mute","volume-up","volume-down","volume-dial"]) {
    const pi=inspector({},{action:`dev.n7s.media-controls.${action}`});
    const nowPlaying=action==='now-playing-dial',volume=['mute','volume-up','volume-down','volume-dial'].includes(action),volumeDial=action==='volume-dial';
    assert.equal(pi.elements.get("display-settings").hidden,false);
    const playbackDetails=nowPlaying||action==='play-pause';
    assert.equal(pi.elements.get("dial-display-settings").hidden,action!=='now-playing-dial');
    for(const [id,visible] of [
      ['control-icon-setting',!nowPlaying&&!volumeDial],['scope-setting',volumeDial],['target-setting',!nowPlaying],
      ['title-setting',nowPlaying||!volume],['artist-setting',playbackDetails],['artwork-setting',playbackDetails],
      ['app-icon-setting',nowPlaying||!volume],['volume-setting',volume],['status-setting',nowPlaying||volume],['volume-bar-setting',volumeDial]
    ]) assert.equal(pi.elements.get(id).hidden,!visible,`${action}: ${id}`);
    for(const id of Object.keys(displayFields)) assert.equal(pi.elements.get(id).checked,true);
  }
});

test('control display toggles save per action, survive stale replies and restore after reconnect',()=>{
  for(const action of ['play-pause','previous','next','stop','mute','volume-up','volume-down','volume-dial']) {
    const saved={mediaTarget:'A',audioTarget:'app',extra:'preserved'};
    const pi=inspector(saved,{action:`dev.n7s.media-controls.${action}`});
    const request=pi.messages.at(-1).payload;
    const expected={...saved};
    for(const [id,key] of Object.entries(displayFields)) {
      pi.change(id,false);expected[key]=false;
      assert.deepEqual(pi.messages.at(-1).payload,expected);
    }
    pi.receive('sendToPropertyInspector',{settingsRevision:request.settingsRevision,settings:saved});
    const reopened=inspector(expected,{action:`dev.n7s.media-controls.${action}`});
    for(const id of Object.keys(displayFields)) {
      assert.equal(pi.elements.get(id).checked,false);
      assert.equal(reopened.elements.get(id).checked,false);
    }
    pi.change('global',true);
    assert.equal(pi.elements.get('display-settings').hidden,false);
    if(action==='play-pause') {
      assert.equal(pi.elements.get('app-icon-setting').hidden,true);
      assert.equal(pi.elements.get('title-label').textContent,'操作対象の説明');
    }
  }
});

test('target controls match the operation and global mode without discarding saved targets',()=>{
  for(const name of ['play-pause','previous','next','stop','mute','volume-up','volume-down','volume-dial']) {
    const isVolume=['mute','volume-up','volume-down','volume-dial'].includes(name);
    const pi=inspector({mediaTarget:'A',audioTarget:'app'},{action:`dev.n7s.media-controls.${name}`});
    assert.equal(pi.elements.get('media-settings').hidden,isVolume,name);
    assert.equal(pi.elements.get('audio-settings').hidden,!isVolume,name);
    assert.equal(pi.elements.get('now-playing-help').hidden,true);
    pi.change('global',true);
    assert.equal(pi.elements.get('media-settings').hidden,true);
    assert.equal(pi.elements.get('audio-settings').hidden,true);
    assert.match(pi.elements.get('target-note').textContent,isVolume?/PC全体/:/Windows/);
    pi.change('global',false);
    assert.equal(pi.elements.get('media').value,'A');
    assert.equal(pi.elements.get('audio').value,'app');
  }
});

test('Play / Pause preserves the hidden volume target and Now Playing + exposes it',()=>{
  const saved={mediaTarget:'A',audioTarget:'app'};
  const key=inspector(saved,{action:'dev.n7s.media-controls.play-pause'});
  const dial=inspector(saved,{action:'dev.n7s.media-controls.now-playing-dial'});
  assert.equal(key.elements.get('media-settings').hidden,false);
  assert.equal(key.elements.get('audio-settings').hidden,true);
  assert.equal(dial.elements.get('audio-settings').hidden,false);
  assert.notEqual(key.elements.get('target-note').textContent,dial.elements.get('target-note').textContent);
  key.change('scroll-text',false);
  assert.deepEqual(key.messages.at(-1).payload,{...saved,scrollText:false});
});

test('Playback Time restores only timeline fields and ignores a saved legacy mode',()=>{
  const saved={showDialInfo:false,showPosition:false,globalKeys:true};
  const pi=inspector(saved,{action:'dev.n7s.media-controls.playback-time',language:'en'});
  assert.match(pi.elements.get('target-note').textContent,/1× playback speed/);
  assert.equal(pi.elements.get('dial-display-settings').hidden,false);
  assert.equal(pi.elements.get('media-settings').hidden,false);
  for(const id of ['dial-info-setting','dial-settings','audio-settings','now-playing-help','progress-display-note','global-settings','scrolling-settings']) {
    assert.equal(pi.elements.get(id).hidden,true,id);
  }
  assert.equal(pi.elements.get('display-summary').textContent,'4 / 5 visible');
  pi.click('show-all');
  assert.deepEqual(pi.messages.at(-1).payload,{...saved,showPosition:true,showDuration:true,showProgress:true,showTimeLabels:true,showPlaybackRate:true});
});

test('hide all preserves the target and other preferences',()=>{
  const pi=inspector({mediaTarget:'chrome:1:0:doc',dialMode:'volume',scrollText:false},{language:'en'});
  pi.click('hide-all');
  const saved=pi.messages.at(-1).payload;
  assert.equal(saved.mediaTarget,'chrome:1:0:doc');
  assert.equal(saved.dialMode,'volume');
  assert.equal(saved.scrollText,false);
  assert.equal(saved.showPiP,false);
  assert.equal(Object.hasOwn(saved,'showSeekAmount'),false);
  assert.equal(pi.elements.get('display-summary').textContent,'0 / 10 visible');
  assert.equal(pi.elements.get('hide-all').disabled,true);
});

test('Seek keys expose a per-press step even when old settings specify dial volume mode',()=>{
  for(const name of ['seek-forward','seek-backward']) {
    const saved={dialMode:'volume',globalKeys:true,mediaTarget:'A'};
    const pi=inspector(saved,{action:`dev.n7s.media-controls.${name}`,language:'en'});
    for(const id of ['dial-settings','seek-settings','media-settings']) assert.equal(pi.elements.get(id).hidden,false,id);
    for(const id of ['dial-mode-settings','global-settings','dial-display-settings']) assert.equal(pi.elements.get(id).hidden,true,id);
    assert.equal(pi.elements.get('seek-step-label').textContent,'Seconds per key press');
    assert.equal(pi.elements.get('seek-step').value,'5');
    pi.change('seek-step','30');
    assert.deepEqual(pi.messages.at(-1).payload,{...saved,seekStep:30});
    assert.equal(pi.elements.get('speed-key-setting').hidden,false);
    pi.change('speed-key','adjust');
    assert.equal(pi.messages.at(-1).payload.speedKey,true);
    assert.equal(pi.elements.get('speed-settings').hidden,false);
    assert.equal(pi.elements.get('speed-step').value,'0.25');
    pi.change('speed-step','0.05');
    assert.equal(pi.messages.at(-1).payload.speedStep,0.05);
    assert.match(pi.elements.get('target-note').textContent,/0[.]05×/);
    assert.equal(pi.elements.get('seek-settings').hidden,true);
    assert.match(pi.elements.get('speed-key').children[1].textContent,name==='seek-forward'?/Increase/:/Decrease/);
    pi.change('speed-key','seek');
    assert.equal(pi.elements.get('speed-settings').hidden,true);
    assert.equal(pi.elements.get('seek-step').value,'30');
  }
});

test('display toggles persist independently, survive stale options, and restore saved values on reconnect',()=>{
  const saved={mediaTarget:"A",audioTarget:"app",showArtist:false,showProgress:false,extra:"preserved"};
  const pi=inspector(saved);
  assert.equal(pi.elements.get("show-artist").checked,false);
  assert.equal(pi.elements.get("progress-display-note").hidden,false);
  const initial=pi.messages.at(-1).payload;
  const expected={...saved};
  for(const [id,key] of Object.entries(displayFields)) {
    pi.change(id,false);expected[key]=false;
    assert.deepEqual(pi.messages.at(-1).payload,expected);
  }
  pi.receive("sendToPropertyInspector",{settingsRevision:initial.settingsRevision,settings:saved});
  for(const id of Object.keys(displayFields)) assert.equal(pi.elements.get(id).checked,false,id);
  pi.change("show-progress",true);expected.showProgress=true;
  assert.equal(pi.elements.get("progress-display-note").hidden,true);
  assert.deepEqual(pi.messages.at(-1).payload,expected);
  const reopened=inspector(expected);
  for(const [id,key] of Object.entries(displayFields)) assert.equal(reopened.elements.get(id).checked,expected[key]);
  pi.close();const count=pi.messages.length;
  pi.change("show-title",true);
  assert.equal(pi.elements.get("show-title").checked,false);
  assert.equal(pi.messages.length,count);
  pi.receive("didReceiveSettings",{settings:{...expected,showTitle:true}});
  assert.equal(pi.elements.get("show-title").checked,true);
});

test('Chrome connection is independent of registration and distinguishes idle, receiving and disconnected',()=>{
  const pi=inspector();
  const receive=chromeConnection=>pi.receive('sendToPropertyInspector',{chromeConnection});
  receive({state:'disconnected',sessions:0});
  assert.match(pi.elements.get('chrome-connection-title').textContent,/未接続/);
  pi.elements.get('chrome-extension-id').value='a'.repeat(32);pi.click('register-chrome');const request=pi.messages.at(-1).payload;
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:request.requestId,status:'registered',message:'登録しました。'});
  assert.match(pi.elements.get('chrome-connection-title').textContent,/未接続/);
  receive({state:'connected',sessions:0});
  assert.equal(pi.elements.get('chrome-connection').dataset.state,'connected');
  assert.match(pi.elements.get('chrome-connection-detail').textContent,/連携は正常/);
  receive({state:'connected',sessions:2});
  assert.match(pi.elements.get('chrome-connection-detail').textContent,/2 セッション/);
  pi.close();
  assert.equal(pi.elements.get('chrome-connection').dataset.state,'unavailable');
});

test('a silent plugin clears a connected indicator even when the inspector socket stays open',()=>{
  const pi=inspector();
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:1}});
  pi.advance(6001);
  assert.equal(pi.elements.get('chrome-connection').dataset.state,'unavailable');
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:0}});
  assert.equal(pi.elements.get('chrome-connection').dataset.state,'connected');
  const silent=inspector();silent.advance(6001);
  assert.equal(silent.elements.get('chrome-connection').dataset.state,'unavailable');
});

test("inspector loads saved targets immediately and edits only the changed setting",()=>{
  const saved={mediaTarget:"windows:missing",audioTarget:"audio:missing",globalKeys:true,dialMode:"volume",seekStep:12,extra:"preserved"};
  const pi=inspector(saved);
  assert.equal(pi.elements.get("media").value,saved.mediaTarget);
  assert.equal(pi.elements.get("audio").value,saved.audioTarget);
  assert.equal(pi.elements.get("global").checked,true);
  assert.equal(pi.elements.get("dial-mode").value,"volume");
  pi.change("global",false);
  assert.deepEqual(pi.messages.at(-1).payload,{...saved,globalKeys:false});
  pi.change("seek-step","10");
  assert.deepEqual(pi.messages.at(-1).payload,{...saved,globalKeys:false,seekStep:10});
});

test("custom seek steps show the actual saved value and preserve options during polling",()=>{
  for(const step of [12,1.5,59.75]) {
    const saved={seekStep:step,mediaTarget:"A"};
    const pi=inspector(saved);
    const select=pi.elements.get("seek-step");
    const options=[...select.children];
    assert.equal(select.value,String(step));
    assert.equal(select.children.find(option=>option.value===String(step)).textContent,`${step}秒`);
    assert.deepEqual(select.children.map(option=>Number(option.value)),[1,5,10,30,60,step].sort((a,b)=>a-b));
    pi.change("scroll-text",false);
    assert.deepEqual(pi.messages.at(-1).payload,{...saved,scrollText:false});
    for(let i=0;i<3;i++) {
      const request=pi.poll();
      pi.receive("sendToPropertyInspector",{settingsRevision:request.settingsRevision,settings:{...saved,scrollText:false}});
      assert.equal(select.value,String(step));
      select.children.forEach((option,index)=>assert.equal(option,options[index],"unchanged options must retain their DOM nodes"));
    }
    const reopened=inspector({...saved,scrollText:false});
    assert.equal(reopened.elements.get("seek-step").value,String(step));
  }
});

test("switching custom seek steps to a preset saves the new value and removes the custom option",()=>{
  const pi=inspector({seekStep:12,mediaTarget:"A"});
  const select=pi.elements.get("seek-step");
  pi.change("seek-step","10");
  assert.equal(select.value,"10");
  assert.deepEqual(pi.messages.at(-1).payload,{seekStep:10,mediaTarget:"A"});
  assert.deepEqual(select.children.map(option=>option.value),["1","5","10","30","60"]);
  pi.receive("didReceiveSettings",{settings:{seekStep:2.5,mediaTarget:"A"}});
  assert.equal(select.value,"2.5");
  assert.equal(select.children.find(option=>option.value==="2.5").textContent,"2.5秒");
  assert.equal(select.children.some(option=>option.value==="12"),false);
});

test("seek step bounds and invalid values match the plugin fallback",()=>{
  for(const step of [1,60]) {
    const select=inspector({seekStep:step}).elements.get("seek-step");
    assert.equal(select.value,String(step));
    assert.equal(select.children.length,5);
  }
  for(const step of [undefined,null,"12",0,0.5,-1,60.5,61,NaN,Infinity,-Infinity]) {
    const pi=inspector({seekStep:step});
    const select=pi.elements.get("seek-step");
    assert.equal(select.value,"5",String(step));
    assert.deepEqual(select.children.map(option=>option.value),["1","5","10","30","60"]);
    pi.change("seek-step","30");
    assert.deepEqual(pi.messages.at(-1).payload,{seekStep:30});
  }
});

test("Chrome registration runs on click, blocks duplicate clicks, and keeps selected sessions intact",()=>{
  const pi=inspector({mediaTarget:"A",audioTarget:"app"});
  pi.receive("sendToPropertyInspector",{sessions:[{id:"A",label:"Track A",details:"Track details"}],audio:[{id:"app",label:"Player"}]});
  pi.poll();assert.ok(pi.messages.every(message=>message.payload?.request!=="registerChromeHost"));
  pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");
  const request=pi.messages.at(-1).payload;
  assert.equal(request.request,"registerChromeHost");assert.equal(pi.elements.get("register-chrome").disabled,true);
  const count=pi.messages.length;pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");assert.equal(pi.messages.length,count);
  pi.receive("sendToPropertyInspector",{response:"chromeHostRegistration",requestId:request.requestId,status:"not-found",message:"拡張機能が見つかりません。"});
  assert.equal(pi.elements.get("register-chrome").disabled,false);
  assert.match(pi.elements.get("chrome-registration-status").textContent,/見つかりません/);
  assert.equal(pi.elements.get("details").textContent,"Track details");
  assert.equal(pi.elements.get("media").value,"A");assert.equal(pi.elements.get("audio").value,"app");
  pi.poll();assert.equal(pi.messages.at(-1).payload.request,"options","regular options refresh must not register a host");
  pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");const next=pi.messages.at(-1).payload;
  assert.notEqual(next.requestId,request.requestId);
  pi.receive("sendToPropertyInspector",{response:"chromeHostRegistration",requestId:request.requestId,message:"Old reply"});
  assert.equal(pi.elements.get("register-chrome").disabled,true,"stale replies cannot finish a newer attempt");
  pi.receive("sendToPropertyInspector",{response:"chromeHostRegistration",requestId:next.requestId,status:"registered",message:"登録しました。"});
  assert.equal(pi.elements.get("chrome-registration-status").textContent,"登録しました。");
  assert.equal(pi.elements.get("register-chrome").disabled,false);
});

test("registration timeout and disconnect report a result without retrying",()=>{
  const pi=inspector();pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");
  const count=pi.messages.length;pi.timeout();assert.equal(pi.messages.length,count);
  assert.equal(pi.elements.get("register-chrome").disabled,false);
  assert.match(pi.elements.get("chrome-registration-status").textContent,/応答/);
  pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");pi.close();
  assert.equal(pi.elements.get("register-chrome").disabled,true);
  assert.match(pi.elements.get("chrome-registration-status").textContent,/開き直して/);
  const closedCount=pi.messages.length;pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");pi.timeout();assert.equal(pi.messages.length,closedCount);
});

test('registration validation focuses the invalid field and clears feedback while correcting it',()=>{
  for(const language of ['en','ja']) {
    const pi=inspector({},{language}),input=pi.elements.get('chrome-extension-id');
    assert.equal(input.attributes['aria-invalid'],'false','do not show an error before interaction');
    for(const value of ['', 'a'.repeat(31), 'a'.repeat(33), 'z'.repeat(32)]) {
      input.value=value;const before=pi.messages.length;
      assert.equal(pi.submit(),true,'prevent navigation for invalid submissions');
      assert.equal(pi.messages.length,before);
      assert.equal(input.attributes['aria-invalid'],'true');
      assert.equal(input.focused,true);assert.equal(input.validityReported,true);
      assert.match(input.validationMessage,/32/);
      assert.equal(pi.elements.get('chrome-registration-status').dataset.state,'invalid');
      input.value='b';input.listeners.input();
      assert.equal(input.attributes['aria-invalid'],'false');
      assert.equal(input.validationMessage,'');
      assert.equal(pi.elements.get('chrome-registration-status').textContent,'');
    }
    input.value=`  ${'b'.repeat(32)}\n`;
    assert.equal(pi.submit(),true,'prevent navigation for valid submissions too');
    assert.equal(pi.messages.at(-1).payload.extensionId,'b'.repeat(32));
    assert.equal(input.value,'b'.repeat(32));assert.equal(input.readOnly,true);
    const before=pi.messages.length;pi.submit();assert.equal(pi.messages.length,before);
  }
});

test('registration input unlocks only after the current reply, timeout or disconnect',()=>{
  const pi=inspector(),input=pi.elements.get('chrome-extension-id');
  input.value='a'.repeat(32);pi.submit();const first=pi.messages.at(-1).payload;
  assert.equal(input.readOnly,true);
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:first.requestId,message:'Registered'});
  assert.equal(input.readOnly,false);
  pi.submit();const second=pi.messages.at(-1).payload;
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:first.requestId,message:'Old reply'});
  assert.equal(input.readOnly,true);
  pi.timeout();assert.equal(input.readOnly,false);
  pi.submit();assert.equal(input.readOnly,true);
  pi.close();assert.equal(input.readOnly,false);assert.equal(pi.elements.get('register-chrome').disabled,true);
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:second.requestId,message:'Late reply'});
  assert.notEqual(pi.elements.get('chrome-registration-status').textContent,'Late reply');
});

test("settings updates retain newly selected or disconnected targets until options catch up",()=>{
  const pi=inspector();
  pi.receive("sendToPropertyInspector",{sessions:[{id:"A",label:"Track A"}],audio:[]});
  pi.receive("didReceiveSettings",{settings:{mediaTarget:"B",audioTarget:"app",dialMode:"seek",seekStep:5}});
  assert.equal(pi.elements.get("media").value,"B");
  assert.equal(pi.elements.get("audio").value,"app");
  assert.match(pi.elements.get("media").children.find(option=>option.value==="B").textContent,/切断済み/);
  pi.change("seek-step","30");
  assert.equal(pi.messages.at(-1).payload.mediaTarget,"B");
  assert.equal(pi.messages.at(-1).payload.audioTarget,"app");
  pi.receive("sendToPropertyInspector",{sessions:[{id:"B",label:"Track B",details:"Current media"}],audio:[{id:"app",label:"Player"}]});
  assert.equal(pi.elements.get("media").value,"B");
  assert.equal(pi.elements.get("media").children.find(option=>option.value==="B").textContent,"Track B");
  assert.equal(pi.elements.get("details").textContent,"Current media");
});

test("delayed options update lists without undoing a local setting change",()=>{
  const saved={mediaTarget:"A",audioTarget:"app",globalKeys:true,extra:"preserved"};
  const pi=inspector(saved);
  const initial=pi.messages.at(-1).payload;
  assert.deepEqual(initial,{request:"options",settingsRevision:0});
  pi.change("global",false);
  pi.receive("sendToPropertyInspector",{settingsRevision:initial.settingsRevision,settings:saved,
    sessions:[{id:"A",label:"Track A",details:"Fresh list"},{id:"B",label:"Track B"}],audio:[{id:"app",label:"Player"}]});
  assert.equal(pi.elements.get("global").checked,false);
  assert.equal(pi.elements.get("media").children.find(option=>option.value==="B").textContent,"Track B");
  assert.equal(pi.elements.get("details").textContent,"Fresh list");
  pi.change("seek-step","10");
  assert.deepEqual(pi.messages.at(-1).payload,{...saved,globalKeys:false,seekStep:10});
  assert.equal(pi.poll().settingsRevision,2);
});

test("current options reflect initial and plugin settings while old responses cannot undo received settings",()=>{
  const pi=inspector();
  const initial=pi.messages.at(-1).payload;
  pi.receive("sendToPropertyInspector",{settingsRevision:initial.settingsRevision,
    settings:{mediaTarget:"A",audioTarget:"app",extra:"initial"},sessions:[{id:"A",label:"Track A"}]});
  assert.equal(pi.elements.get("media").value,"A");
  const beforeUpdate=pi.poll();
  pi.receive("didReceiveSettings",{settings:{mediaTarget:"B",audioTarget:"app",extra:"new"}});
  pi.receive("sendToPropertyInspector",{settingsRevision:beforeUpdate.settingsRevision,
    settings:{mediaTarget:"A",extra:"stale"},sessions:[{id:"B",label:"Track B",details:"Updated options"}]});
  assert.equal(pi.elements.get("media").value,"B");
  assert.equal(pi.elements.get("details").textContent,"Updated options");
  const current=pi.poll();
  assert.ok(current.settingsRevision>beforeUpdate.settingsRevision);
  // A long press can update plugin settings without a preceding PI settings event.
  pi.receive("sendToPropertyInspector",{settingsRevision:current.settingsRevision,
    settings:{mediaTarget:"C",audioTarget:"app",extra:"long press"},sessions:[{id:"C",label:"Track C"}]});
  assert.equal(pi.elements.get("media").value,"C");
  pi.receive("sendToPropertyInspector",{settingsRevision:current.settingsRevision,
    settings:{mediaTarget:"B",extra:"earlier poll"},sessions:[{id:"C",label:"Track C"}]});
  assert.equal(pi.elements.get("media").value,"C","a second response from the older revision cannot undo the plugin update");
  pi.change("global",true);
  assert.deepEqual(pi.messages.at(-1).payload,{mediaTarget:"C",audioTarget:"app",extra:"long press",globalKeys:true});
});

test('push inspector preserves partial collections, sends only lightweight liveness probes, and detects silence',()=>{
 const pi=inspector({mediaTarget:'A'});
 pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Track',details:'Details'}],audio:[{id:'app',label:'Player'}],chromeConnection:{state:'connected',sessions:1}});
 const start=pi.messages.length;
 for(let i=0;i<3;i++) pi.advance(1000);
 assert.deepEqual(pi.messages.slice(start).map(m=>m.payload.request),['alive']);
 pi.receive('sendToPropertyInspector',{protocol:2,response:'alive',chromeConnection:{state:'connected',sessions:1}});
 assert.equal(pi.elements.get('details').textContent,'Details');
 assert.equal(pi.elements.get('audio').children.some(o=>o.value==='app'),true);
 pi.receive('sendToPropertyInspector',{protocol:2,response:'optionsChanged',audio:[]});
 assert.equal(pi.elements.get('details').textContent,'Details');
 pi.advance(6001);assert.equal(pi.elements.get('chrome-connection').dataset.state,'unavailable');
});

test('a restarted plugin restores the inspector subscription without losing local edits or retrying registration',()=>{
  const pi=inspector({mediaTarget:'A',audioTarget:'app'});
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Track A'}],audio:[{id:'app',label:'Player'}]});
  pi.advance(6001);
  const beforeRecovery=pi.messages.length;
  pi.receive('sendToPropertyInspector',{protocol:2,response:'alive',optionsRequired:true,chromeConnection:{state:'connected',sessions:1}});
  assert.equal(pi.messages.length,beforeRecovery+1);
  const request=pi.messages.at(-1).payload;
  assert.equal(request.request,'options','a new plugin needs a full subscription handshake');
  pi.change('scroll-text',false);
  pi.receive('sendToPropertyInspector',{protocol:2,settingsRevision:request.settingsRevision,
    settings:{mediaTarget:'A',audioTarget:'app'},sessions:[{id:'B',label:'Track B'}],audio:[]});
  assert.equal(pi.elements.get('scroll-text').checked,false,'a delayed recovery reply must preserve local edits');
  assert.equal(pi.elements.get('media').value,'A','a missing saved target must stay selected');
  assert.equal(pi.elements.get('media').children.some(option=>option.value==='B'),true);
  assert.equal(pi.elements.get('audio').value,'app');
  const watch=pi.messages.at(-1).payload;
  assert.deepEqual(watch,{request:'watch',settingsRevision:request.settingsRevision+1},'recovery must resynchronize the revision after local edits');
  pi.receive('sendToPropertyInspector',{response:'settingsChanged',settingsRevision:watch.settingsRevision,
    settings:{mediaTarget:'B',audioTarget:'app',scrollText:false}});
  assert.equal(pi.elements.get('media').value,'B','a subsequent dial selection must reach the recovered inspector');
  assert.equal(pi.elements.get('scroll-text').checked,false);
  pi.receive('sendToPropertyInspector',{protocol:2,response:'optionsChanged',sessions:[{id:'C',label:'Track C'}]});
  assert.equal(pi.elements.get('media').children.some(option=>option.value==='C'),true);
  const afterRecovery=pi.messages.length;
  pi.advance(3000);
  assert.deepEqual(pi.messages.slice(afterRecovery).map(message=>message.payload.request),['alive']);
  assert.equal(pi.messages.some(message=>message.payload?.request==='registerChromeHost'),false);
});

test('target warnings wait for each collection and survive unrelated partial updates',()=>{
  const pi=inspector({mediaTarget:'A',audioTarget:'app'});
  const warning=pi.elements.get('target-warning');
  assert.equal(warning.hidden,true,'saved targets are not disconnected before their lists arrive');
  pi.receive('sendToPropertyInspector',{protocol:2,audio:[{id:'app',label:'Player'}]});
  assert.equal(warning.hidden,true,'receiving audio does not mark pending media as missing');
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[]});
  assert.equal(warning.hidden,false);
  assert.equal(pi.elements.get('media').dataset.state,'missing');
  assert.equal(pi.elements.get('audio').dataset.state,'available');
  assert.equal(pi.elements.get('media').value,'A','the warning must preserve the saved target');
  pi.receive('sendToPropertyInspector',{protocol:2,response:'alive',chromeConnection:{state:'connected',sessions:0}});
  assert.equal(warning.hidden,false,'a liveness response must not erase a missing-target warning');
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Track A'}]});
  assert.equal(warning.hidden,true,'returning media resolves its warning');
  pi.receive('sendToPropertyInspector',{protocol:2,audio:[]});
  assert.equal(warning.hidden,false);
  assert.equal(pi.elements.get('media').dataset.state,'available');
  assert.equal(pi.elements.get('audio').dataset.state,'missing');
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Updated track'}]});
  assert.equal(warning.hidden,false,'a media-only update must retain the audio collection state');
  pi.change('audio','master');
  assert.equal(warning.hidden,true,'choosing the system target resolves missing audio');
  assert.equal(pi.messages.findLast(message=>message.event==='setSettings').payload.audioTarget,'master');
  pi.change('media','auto');
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[],audio:[]});
  assert.equal(warning.hidden,true,'automatic and system defaults remain valid with empty collections');
});

test('disconnected targets warn only when used by the current action',()=>{
  for(const [name,visibleTarget,hiddenTarget,available] of [
    ['play-pause','media','audio',{sessions:[{id:'A',label:'Track A'}],audio:[]}],
    ['volume-up','audio','media',{sessions:[],audio:[{id:'app',label:'Player'}]}]
  ]) {
    const pi=inspector({mediaTarget:'A',audioTarget:'app'},{action:`dev.n7s.media-controls.${name}`});
    const warning=pi.elements.get('target-warning');
    pi.receive('sendToPropertyInspector',available);
    assert.equal(pi.elements.get(hiddenTarget).dataset.state,'missing');
    assert.equal(warning.hidden,true,`${name}: a hidden target must not cause a warning`);
    pi.receive('sendToPropertyInspector',{sessions:[],audio:[]});
    assert.equal(pi.elements.get(visibleTarget).dataset.state,'missing');
    assert.equal(warning.hidden,false,`${name}: the active target is now missing`);
    pi.change('global',true);
    assert.equal(warning.hidden,true,`${name}: Windows now chooses the target`);
    pi.change('global',false);
    assert.equal(warning.hidden,false,`${name}: returning to the saved target restores the warning`);
    pi.receive('sendToPropertyInspector',available);
    assert.equal(warning.hidden,true,`${name}: reconnecting clears the warning without reselection`);
    assert.equal(pi.elements.get('media').value,'A');
    assert.equal(pi.elements.get('audio').value,'app');
  }
});

test('dial guidance follows custom seek steps, volume mode and the visible progress control',()=>{
  const pi=inspector({seekStep:12},{language:'en'});
  const help=pi.elements.get('now-playing-help');
  assert.match(help.textContent,/12 s per tick/);
  assert.match(help.textContent,/Tap the bottom timeline area/);
  pi.change('seek-step','30');
  assert.match(help.textContent,/30 s per tick/);
  assert.doesNotMatch(help.textContent,/12 s per tick/);
  pi.change('dial-mode','rate');
  assert.match(help.textContent,/0[.]1–10×.*0[.]25×/);
  assert.equal(pi.elements.get('seek-settings').hidden,true);
  assert.equal(pi.messages.at(-1).payload.dialMode,'rate');
  pi.change('speed-step','0.5');
  assert.match(help.textContent,/0[.]5×/);
  assert.equal(pi.messages.at(-1).payload.speedStep,0.5);
  pi.change('dial-mode','volume');
  assert.match(help.textContent,/adjust the selected volume target/);
  assert.doesNotMatch(help.textContent,/s per tick/);
  assert.equal(pi.elements.get('seek-settings').hidden,true);
  pi.change('show-progress',false);
  assert.doesNotMatch(help.textContent,/Tap the bottom timeline area/,'hidden progress must not advertise seek taps');
  assert.match(help.textContent,/Press to play \/ pause/);
  assert.equal(pi.elements.get('progress-display-note').hidden,false);
  pi.change('dial-mode','seek');
  assert.match(help.textContent,/30 s per tick/,'switching modes retains the selected step');
  assert.doesNotMatch(help.textContent,/Tap the bottom timeline area/);
  pi.change('show-progress',true);
  assert.match(help.textContent,/Tap the bottom timeline area/);
  assert.equal(pi.elements.get('progress-display-note').hidden,true);
});

test('saved legacy mode is discoverable without reopening advanced controls on every update',()=>{
  const options={action:'dev.n7s.media-controls.play-pause'};
  assert.equal(inspector({},options).elements.get('global-settings').open,false);
  const pi=inspector({globalKeys:true,mediaTarget:'A'},options);
  const advanced=pi.elements.get('global-settings');
  assert.equal(advanced.hidden,false);
  assert.equal(advanced.open,true,'a saved legacy setting must remain visible on first open');
  advanced.open=false;
  pi.receive('sendToPropertyInspector',{sessions:[{id:'A',label:'Track A'}]});
  assert.equal(advanced.open,false,'live options must respect the user collapsing the section');
  pi.change('scroll-text',false);
  assert.equal(advanced.open,false,'saving an unrelated preference must preserve disclosure state');
  assert.equal(pi.messages.at(-1).payload.globalKeys,true);
});

test('Chrome registration requires an explicit valid ID and forwards exactly that ID',()=>{
  const pi=inspector();const before=pi.messages.length;
  for(const id of ['', 'invalid', 'A'.repeat(32), 'a'.repeat(32)+','+'b'.repeat(32)]) {
    pi.elements.get('chrome-extension-id').value=id;pi.click('register-chrome');
    assert.equal(pi.messages.length,before);assert.equal(pi.elements.get('register-chrome').disabled,false);
  }
  pi.elements.get('chrome-extension-id').value='b'.repeat(32);pi.click('register-chrome');
  assert.equal(pi.messages.at(-1).payload.extensionId,'b'.repeat(32));
});

test('deep link setup fills the extension ID and waits for explicit registration',()=>{
  for(const payload of [{response:'chromeSetup',extensionId:'a'.repeat(32)},{chromeSetupExtensionId:'a'.repeat(32)}]) {
    const pi=inspector();
    const count=pi.messages.length;
    pi.receive('sendToPropertyInspector',payload);
    assert.equal(pi.elements.get('chrome-extension-id').value,'a'.repeat(32));
    assert.equal(pi.elements.get('chrome-setup').open,true);
    assert.equal(pi.messages.length,count);
    pi.receive('sendToPropertyInspector',{response:'chromeSetup',extensionId:'invalid'});
    assert.equal(pi.elements.get('chrome-extension-id').value,'a'.repeat(32));
  }
});

test('deep link setup clears stale validation feedback without registering or hiding registration results',()=>{
  for(const payload of [{response:'chromeSetup',extensionId:'a'.repeat(32)},{chromeSetupExtensionId:'a'.repeat(32)}]) {
    const pi=inspector(),input=pi.elements.get('chrome-extension-id'),status=pi.elements.get('chrome-registration-status');
    pi.submit();
    assert.equal(status.dataset.state,'invalid');
    const count=pi.messages.length;
    pi.receive('sendToPropertyInspector',payload);
    assert.equal(input.validationMessage,'');
    assert.equal(input.attributes['aria-invalid'],'false');
    assert.equal(input.focused,true);
    assert.equal(status.textContent,'');
    assert.equal(status.dataset.state,undefined);
    assert.equal(pi.messages.length,count,'receiving an ID must not register automatically');
    status.textContent='Registration result';
    pi.receive('sendToPropertyInspector',payload);
    assert.equal(status.textContent,'Registration result');
  }
});

test('Chrome switch confirms disconnect and reconnect without changing action settings or registration',()=>{
  const pi=inspector({mediaTarget:'saved-target'},{language:'en'}),toggle=pi.elements.get('chrome-enabled'),id='a'.repeat(32);
  assert.equal(toggle.disabled,true);
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id},chromeConnection:{state:'connected',sessions:1}});
  assert.equal(toggle.disabled,false);assert.equal(toggle.checked,true);
  assert.equal(pi.elements.get('chrome-extension-id').value,id);
  assert.equal(pi.elements.get('chrome-setup-link').hidden,false);
  pi.change('chrome-enabled',false);
  const request=pi.messages.at(-1).payload;
  assert.equal(request.request,'setChromeIntegration');assert.equal(request.enabled,false);
  assert.equal(toggle.disabled,true);assert.equal(toggle.checked,true);
  assert.equal(pi.elements.get('register-chrome').disabled,true);
  const count=pi.messages.length;pi.click('register-chrome');assert.equal(pi.messages.length,count);
  pi.receive('sendToPropertyInspector',{response:'chromeIntegration',requestId:'old',chromeIntegration:{enabled:false,ready:true,state:'disabled'}});
  assert.equal(toggle.disabled,true);
  pi.receive('sendToPropertyInspector',{response:'chromeIntegration',requestId:request.requestId,chromeIntegration:{enabled:false,ready:true,state:'disabled',extensionId:id},chromeConnection:{state:'unavailable'}});
  assert.equal(toggle.checked,false);assert.equal(toggle.disabled,false);
  assert.equal(pi.elements.get('chrome-connection-title').textContent,'Chrome: Integration off');
  assert.equal(pi.elements.get('chrome-extension-id').value,id);
  pi.change('chrome-enabled',true);
  pi.receive('sendToPropertyInspector',{response:'chromeIntegration',requestId:pi.messages.at(-1).payload.requestId,failed:true,chromeIntegration:{enabled:false,ready:true,state:'disabled'}});
  assert.equal(toggle.checked,false);assert.match(pi.elements.get('chrome-integration-status').textContent,/Could not save/);
  pi.change('chrome-enabled',true);pi.timeout();
  assert.equal(toggle.disabled,true);assert.equal(pi.messages.at(-1).payload.request,'options');
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id},chromeConnection:{state:'disconnected'}});
  assert.equal(toggle.disabled,false);assert.equal(toggle.checked,true);
  assert.match(pi.elements.get('chrome-integration-status').textContent,/Integration is on/);
  assert.equal(pi.elements.get('media').value,'saved-target');
  assert.equal(pi.messages.some(m=>m.event==='setSettings'||m.payload?.request==='registerChromeHost'),false);
  pi.advance(6100);assert.equal(toggle.disabled,true);
  pi.close();assert.equal(toggle.disabled,true);
  pi.open();assert.equal(toggle.disabled,true);
});

test('Chrome saved ID refresh never overwrites an edited or deep-linked ID and registering blocks disconnect',()=>{
  const id='a'.repeat(32),next='b'.repeat(32),pi=inspector({},{language:'en'});
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id}});
  const field=pi.elements.get('chrome-extension-id');
  field.value=next;field.listeners.input();
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id}});
  assert.equal(field.value,next);
  pi.click('register-chrome');
  assert.equal(pi.messages.at(-1).payload.extensionId,next);
  assert.equal(pi.elements.get('chrome-enabled').disabled,true);
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:pi.messages.at(-1).payload.requestId,status:'registered',message:'Registered',chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:next}});
  assert.equal(pi.elements.get('chrome-enabled').disabled,false);
  field.value='';field.listeners.input();
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:next}});
  assert.equal(field.value,'','clearing the field is an edit, too');
  pi.receive('sendToPropertyInspector',{response:'chromeSetup',extensionId:id});
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:next}});
  assert.equal(field.value,id);
});

test('chromeSetupExtensionId is ignored on non-options messages and after manual edits without stealing focus',()=>{
  const id='a'.repeat(32),typed='b'.repeat(32);
  const pi=inspector({},{language:'en'});
  const field=pi.elements.get('chrome-extension-id');
  pi.receive('sendToPropertyInspector',{response:'optionsChanged',chromeSetupExtensionId:id});
  assert.equal(field.value,'');
  assert.notEqual(field.focused,true);
  assert.notEqual(pi.elements.get('chrome-setup').open,true);
  field.value=typed;field.listeners.input();
  pi.receive('sendToPropertyInspector',{chromeSetupExtensionId:id});
  assert.equal(field.value,typed,'options recovery must not overwrite an edited ID');
  assert.notEqual(field.focused,true);
  pi.receive('sendToPropertyInspector',{response:'chromeSetup',extensionId:id});
  assert.equal(field.value,id,'explicit deep link still fills and focuses');
  assert.equal(field.focused,true);
});
