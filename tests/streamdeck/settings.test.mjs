import {expect, test} from 'vitest';
import {inspector,displayFields} from './settings-harness.mjs';

test('iCUE switch uses plugin-wide settings, waits for confirmation, and handles failure and disconnect',()=>{
  const pi=inspector({mediaTarget:'A'},{language:'en'});
  const toggle=pi.elements.get('icue-enabled');
  expect(toggle.disabled, 'do not guess the saved global preference').toBe(true);
  pi.receive('sendToPropertyInspector',{icueIntegration:{enabled:true,ready:true,state:'running'}});
  expect(toggle.disabled).toBe(false);expect(toggle.checked).toBe(true);
  pi.change('icue-enabled',false);
  const request=pi.messages.at(-1).payload;
  expect(request.request).toBe('setIcueIntegration');expect(request.enabled).toBe(false);
  expect(toggle.disabled).toBe(true);expect(toggle.checked, 'retain the confirmed preference while saving').toBe(true);
  expect(pi.messages.some(message=>message.event==='setSettings'), 'the action settings must remain untouched').toBe(false);
  pi.receive('sendToPropertyInspector',{response:'icueIntegration',requestId:'old',icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  expect(toggle.disabled).toBe(true);
  pi.receive('sendToPropertyInspector',{response:'icueIntegration',requestId:request.requestId,failed:false,icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  expect(toggle.checked).toBe(false);expect(toggle.disabled).toBe(false);
  expect(pi.elements.get('icue-status').textContent).toBe('iCUE bridge is off.');
  pi.change('icue-enabled',true);
  pi.receive('sendToPropertyInspector',{response:'icueIntegration',requestId:pi.messages.at(-1).payload.requestId,failed:true,icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  expect(toggle.checked).toBe(false);expect(pi.elements.get('icue-status').textContent).toMatch(/Could not save/);
  pi.change('icue-enabled',true);pi.timeout();
  expect(toggle.disabled).toBe(true);expect(pi.messages.at(-1).payload.request).toBe('options');
  pi.receive('sendToPropertyInspector',{icueIntegration:{enabled:true,ready:true,state:'running'}});
  expect(toggle.checked).toBe(true);expect(toggle.disabled).toBe(false);
  expect(pi.elements.get('icue-status').textContent, 'a fresh state clears the unconfirmed message').toBe('iCUE bridge is running.');
  pi.advance(6100);expect(toggle.disabled, 'a silent plugin cannot accept another toggle').toBe(true);
  pi.receive('sendToPropertyInspector',{response:'alive'});pi.poll();expect(toggle.disabled).toBe(false);
  pi.close();expect(toggle.disabled).toBe(true);
  pi.open();expect(toggle.disabled, 'reopening waits for the current preference').toBe(true);
  pi.receive('sendToPropertyInspector',{icueIntegration:{enabled:false,ready:true,state:'disabled'}});
  expect(toggle.checked).toBe(false);expect(toggle.disabled).toBe(false);
});

test('action settings are revealed after configuration and setup help opens through Stream Deck',()=>{
  const pi=inspector({},{language:'en',action:'dev.n7s.media-controls.mute'});
  expect(pi.elements.get('action-settings').hidden).toBe(false);
  expect(pi.elements.get('media-settings').hidden).toBe(true);
  const guide=pi.elements.get('setup-guide');guide.href='https://example.com/setup#chrome';
  pi.click('setup-guide');
  expect(pi.messages.at(-1).event).toBe('openUrl');
  expect(pi.messages.at(-1).payload.url).toBe(guide.href);
  expect(pi.messages.some(message=>message.event==='setSettings')).toBe(false);
});

test('appearance count follows supported fields even while its disclosure is closed',()=>{
  for(const [action,count] of [['now-playing-dial',10],['play-pause',7],['playback-time',5],['seek-forward',3],['seek-backward',3],['mute',4],['volume-dial',5]]) {
    const pi=inspector({},{action:`dev.n7s.media-controls.${action}`,language:'en'});
    const appearance=pi.elements.get('appearance-settings');appearance.open=false;
    expect(pi.elements.get('display-summary').textContent).toBe(`${count} / ${count} visible`);
    expect(pi.elements.get('show-all').disabled).toBe(true);
    pi.receive('sendToPropertyInspector',{sessions:[]});
    expect(appearance.open).toBe(false);
    expect(pi.elements.get('display-summary').textContent).toBe(`${count} / ${count} visible`);
    appearance.open=true;pi.change('scroll-text',false);
    expect(appearance.open).toBe(true);
  }
});

test('show all restores only applicable display settings in one save and preserves newer changes',()=>{
  const hidden=Object.fromEntries(Object.values(displayFields).map(key=>[key,false]));
  const saved={...hidden,mediaTarget:'A',audioTarget:'app',scrollText:false,extra:'preserved'};
  const pi=inspector(saved,{action:'dev.n7s.media-controls.play-pause',language:'en'});
  const initial=pi.messages.at(-1).payload;
  expect(pi.elements.get('display-summary').textContent).toBe('0 / 7 visible');
  const before=pi.messages.filter(message=>message.event==='setSettings').length;
  pi.click('show-all');
  const expected={...saved,showControlIcon:true,showTarget:true,showTitle:true,showAppIcon:true,
    showArtist:true,showArtwork:true,showPiP:true};
  expect(pi.messages.at(-1).payload).toStrictEqual(expected);
  expect(pi.messages.filter(message=>message.event==='setSettings').length).toBe(before+1);
  expect(pi.elements.get('show-all').disabled).toBe(true);
  pi.receive('sendToPropertyInspector',{settingsRevision:initial.settingsRevision,settings:saved});
  expect(pi.elements.get('display-summary').textContent).toBe('7 / 7 visible');
  pi.receive('didReceiveSettings',{settings:{...saved,globalKeys:true}});
  expect(pi.elements.get('display-summary').textContent).toBe('0 / 3 visible');
  pi.click('show-all');
  expect(pi.messages.at(-1).payload.showAppIcon).toBe(false);
  expect(pi.elements.get('display-summary').textContent).toBe('3 / 3 visible');
  pi.change('global',false);
  expect(pi.elements.get('display-summary').textContent).toBe('3 / 7 visible');
  pi.close();const messages=pi.messages.length;
  expect(pi.elements.get('show-all').disabled).toBe(true);
  pi.click('show-all');expect(pi.messages.length).toBe(messages);
  pi.open();expect(pi.elements.get('show-all').disabled).toBe(false);
});

test('Chrome setup link opens and focuses setup without registering or overriding its disclosure',()=>{
  const pi=inspector();
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'disconnected'}});
  expect(pi.elements.get('chrome-setup-link').hidden).toBe(false);
  const messages=pi.messages.length;
  pi.click('chrome-setup-link');
  expect(pi.elements.get('chrome-setup').open).toBe(true);
  expect(pi.elements.get('chrome-setup-summary').focused).toBe(true);
  expect(pi.messages.length).toBe(messages);
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:0}});
  expect(pi.elements.get('chrome-setup-link').hidden).toBe(false);
  expect(pi.elements.get('chrome-setup').open).toBe(true);
  pi.close();expect(pi.elements.get('chrome-setup-link').hidden).toBe(false);
});

test('action heading identifies the edited key and follows the Stream Deck language',()=>{
  expect(inspector({},{action:'dev.n7s.media-controls.play-pause'}).elements.get('action-heading').textContent).toBe('再生 / 一時停止');
  expect(inspector({},{action:'dev.n7s.media-controls.volume-dial',language:'en'}).elements.get('action-heading').textContent).toBe('Volume dial');
});
test("settings are editable only while connected so unsaved changes are never shown as applied",()=>{
  const pi=inspector({globalKeys:true},{connect:false});
  const assertDisabled=disabled=>{
    for(const id of ["media","audio","global","dial-mode","seek-step","scroll-text",...Object.keys(displayFields)]) expect(pi.elements.get(id).disabled, id).toBe(disabled);
  };
  assertDisabled(true);
  pi.change("global",false);
  expect(pi.elements.get("global").checked).toBe(true);
  expect(pi.messages.length).toBe(0);
  pi.open();
  assertDisabled(false);
  pi.change("global",false);
  expect(pi.messages.at(-1).payload).toStrictEqual({globalKeys:false});
  pi.close();
  assertDisabled(true);
  const count=pi.messages.length;
  pi.change("global",true);
  expect(pi.elements.get("global").checked).toBe(false);
  expect(pi.messages.length).toBe(count);
  expect(pi.elements.get("status").textContent).toMatch(/接続が切れました/);
});

test('scrolling defaults on for every action and saved toggles survive stale replies and reconnects',()=>{
  for(const action of ['now-playing-dial','play-pause','previous','next','stop','mute','volume-up','volume-down','volume-dial']) {
    const options={action:`dev.n7s.media-controls.${action}`},saved={mediaTarget:'A',showTitle:false,extra:'preserved'};
    const pi=inspector(saved,options),initial=pi.messages.at(-1).payload;
    expect(pi.elements.get('scroll-text').checked).toBe(true);
    expect(pi.elements.get('scroll-help').hidden).toBe(false);
    pi.change('scroll-text',false);
    const expected={...saved,scrollText:false};
    expect(pi.messages.at(-1).payload).toStrictEqual(expected);
    pi.receive('sendToPropertyInspector',{settingsRevision:initial.settingsRevision,settings:saved});
    expect(pi.elements.get('scroll-text').checked).toBe(false);
    const reopened=inspector(expected,options);
    expect(reopened.elements.get('scroll-text').checked).toBe(false);
    reopened.change('scroll-text',true);
    expect(reopened.messages.at(-1).payload).toStrictEqual({...expected,scrollText:true});
    pi.close();const count=pi.messages.length;
    pi.change('scroll-text',true);
    expect(pi.elements.get('scroll-text').checked).toBe(false);
    expect(pi.messages.length).toBe(count);
    pi.receive('didReceiveSettings',{settings:{...expected,scrollText:true}});
    expect(pi.elements.get('scroll-text').checked).toBe(true);
  }
});

test('display settings default to visible and show only items supported by each action',()=>{
  for(const action of ["now-playing-dial","play-pause","previous","next","stop","mute","volume-up","volume-down","volume-dial"]) {
    const pi=inspector({},{action:`dev.n7s.media-controls.${action}`});
    const nowPlaying=action==='now-playing-dial',volume=['mute','volume-up','volume-down','volume-dial'].includes(action),volumeDial=action==='volume-dial';
    expect(pi.elements.get("display-settings").hidden).toBe(false);
    const playbackDetails=nowPlaying||action==='play-pause';
    expect(pi.elements.get("dial-display-settings").hidden).toBe(action!=='now-playing-dial');
    for(const [id,visible] of [
      ['control-icon-setting',!nowPlaying&&!volumeDial],['scope-setting',volumeDial],['target-setting',!nowPlaying],
      ['title-setting',nowPlaying||!volume],['artist-setting',playbackDetails],['artwork-setting',playbackDetails],
      ['app-icon-setting',nowPlaying||!volume],['volume-setting',volume],['status-setting',nowPlaying||volume],['volume-bar-setting',volumeDial]
    ]) expect(pi.elements.get(id).hidden, `${action}: ${id}`).toBe(!visible);
    for(const id of Object.keys(displayFields)) expect(pi.elements.get(id).checked).toBe(true);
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
      expect(pi.messages.at(-1).payload).toStrictEqual(expected);
    }
    pi.receive('sendToPropertyInspector',{settingsRevision:request.settingsRevision,settings:saved});
    const reopened=inspector(expected,{action:`dev.n7s.media-controls.${action}`});
    for(const id of Object.keys(displayFields)) {
      expect(pi.elements.get(id).checked).toBe(false);
      expect(reopened.elements.get(id).checked).toBe(false);
    }
    pi.change('global',true);
    expect(pi.elements.get('display-settings').hidden).toBe(false);
    if(action==='play-pause') {
      expect(pi.elements.get('app-icon-setting').hidden).toBe(true);
      expect(pi.elements.get('title-label').textContent).toBe('操作対象の説明');
    }
  }
});

test('target controls match the operation and global mode without discarding saved targets',()=>{
  for(const name of ['play-pause','previous','next','stop','mute','volume-up','volume-down','volume-dial']) {
    const isVolume=['mute','volume-up','volume-down','volume-dial'].includes(name);
    const pi=inspector({mediaTarget:'A',audioTarget:'app'},{action:`dev.n7s.media-controls.${name}`});
    expect(pi.elements.get('media-settings').hidden, name).toBe(isVolume);
    expect(pi.elements.get('audio-settings').hidden, name).toBe(!isVolume);
    expect(pi.elements.get('now-playing-help').hidden).toBe(true);
    pi.change('global',true);
    expect(pi.elements.get('media-settings').hidden).toBe(true);
    expect(pi.elements.get('audio-settings').hidden).toBe(true);
    expect(pi.elements.get('target-note').textContent).toMatch(isVolume?/PC全体/:/Windows/);
    pi.change('global',false);
    expect(pi.elements.get('media').value).toBe('A');
    expect(pi.elements.get('audio').value).toBe('app');
  }
});

test('Play / Pause preserves the hidden volume target and Now Playing + exposes it',()=>{
  const saved={mediaTarget:'A',audioTarget:'app'};
  const key=inspector(saved,{action:'dev.n7s.media-controls.play-pause'});
  const dial=inspector(saved,{action:'dev.n7s.media-controls.now-playing-dial'});
  expect(key.elements.get('media-settings').hidden).toBe(false);
  expect(key.elements.get('audio-settings').hidden).toBe(true);
  expect(dial.elements.get('audio-settings').hidden).toBe(false);
  expect(key.elements.get('target-note').textContent).not.toBe(dial.elements.get('target-note').textContent);
  key.change('scroll-text',false);
  expect(key.messages.at(-1).payload).toStrictEqual({...saved,scrollText:false});
});

test('Playback Time restores only timeline fields and ignores a saved legacy mode',()=>{
  const saved={showDialInfo:false,showPosition:false,globalKeys:true};
  const pi=inspector(saved,{action:'dev.n7s.media-controls.playback-time',language:'en'});
  expect(pi.elements.get('target-note').textContent).toMatch(/1× playback speed/);
  expect(pi.elements.get('dial-display-settings').hidden).toBe(false);
  expect(pi.elements.get('media-settings').hidden).toBe(false);
  for(const id of ['dial-info-setting','dial-settings','audio-settings','now-playing-help','progress-display-note','global-settings','scrolling-settings']) {
    expect(pi.elements.get(id).hidden, id).toBe(true);
  }
  expect(pi.elements.get('display-summary').textContent).toBe('4 / 5 visible');
  pi.click('show-all');
  expect(pi.messages.at(-1).payload).toStrictEqual({...saved,showPosition:true,showDuration:true,showProgress:true,showTimeLabels:true,showPlaybackRate:true});
});

test('hide all preserves the target and other preferences',()=>{
  const pi=inspector({mediaTarget:'chrome:1:0:doc',dialMode:'volume',scrollText:false},{language:'en'});
  pi.click('hide-all');
  const saved=pi.messages.at(-1).payload;
  expect(saved.mediaTarget).toBe('chrome:1:0:doc');
  expect(saved.dialMode).toBe('volume');
  expect(saved.scrollText).toBe(false);
  expect(saved.showPiP).toBe(false);
  expect(Object.hasOwn(saved,'showSeekAmount')).toBe(false);
  expect(pi.elements.get('display-summary').textContent).toBe('0 / 10 visible');
  expect(pi.elements.get('hide-all').disabled).toBe(true);
});

test('Seek keys expose a per-press step even when old settings specify dial volume mode',()=>{
  for(const name of ['seek-forward','seek-backward']) {
    const saved={dialMode:'volume',globalKeys:true,mediaTarget:'A'};
    const pi=inspector(saved,{action:`dev.n7s.media-controls.${name}`,language:'en'});
    for(const id of ['dial-settings','seek-settings','media-settings']) expect(pi.elements.get(id).hidden, id).toBe(false);
    for(const id of ['dial-mode-settings','global-settings','dial-display-settings']) expect(pi.elements.get(id).hidden, id).toBe(true);
    expect(pi.elements.get('seek-step-label').textContent).toBe('Seconds per key press');
    expect(pi.elements.get('seek-step').value).toBe('5');
    pi.change('seek-step','30');
    expect(pi.messages.at(-1).payload).toStrictEqual({...saved,seekStep:30});
    expect(pi.elements.get('speed-key-setting').hidden).toBe(false);
    pi.change('speed-key','adjust');
    expect(pi.messages.at(-1).payload.speedKey).toBe(true);
    expect(pi.elements.get('speed-settings').hidden).toBe(false);
    expect(pi.elements.get('speed-step').value).toBe('0.25');
    pi.change('speed-step','0.05');
    expect(pi.messages.at(-1).payload.speedStep).toBe(0.05);
    expect(pi.elements.get('target-note').textContent).toMatch(/0[.]05×/);
    expect(pi.elements.get('seek-settings').hidden).toBe(true);
    expect(pi.elements.get('speed-key').children[1].textContent).toMatch(name==='seek-forward'?/Increase/:/Decrease/);
    pi.change('speed-key','seek');
    expect(pi.elements.get('speed-settings').hidden).toBe(true);
    expect(pi.elements.get('seek-step').value).toBe('30');
  }
});

test('display toggles persist independently, survive stale options, and restore saved values on reconnect',()=>{
  const saved={mediaTarget:"A",audioTarget:"app",showArtist:false,showProgress:false,extra:"preserved"};
  const pi=inspector(saved);
  expect(pi.elements.get("show-artist").checked).toBe(false);
  expect(pi.elements.get("progress-display-note").hidden).toBe(false);
  const initial=pi.messages.at(-1).payload;
  const expected={...saved};
  for(const [id,key] of Object.entries(displayFields)) {
    pi.change(id,false);expected[key]=false;
    expect(pi.messages.at(-1).payload).toStrictEqual(expected);
  }
  pi.receive("sendToPropertyInspector",{settingsRevision:initial.settingsRevision,settings:saved});
  for(const id of Object.keys(displayFields)) expect(pi.elements.get(id).checked, id).toBe(false);
  pi.change("show-progress",true);expected.showProgress=true;
  expect(pi.elements.get("progress-display-note").hidden).toBe(true);
  expect(pi.messages.at(-1).payload).toStrictEqual(expected);
  const reopened=inspector(expected);
  for(const [id,key] of Object.entries(displayFields)) expect(reopened.elements.get(id).checked).toBe(expected[key]);
  pi.close();const count=pi.messages.length;
  pi.change("show-title",true);
  expect(pi.elements.get("show-title").checked).toBe(false);
  expect(pi.messages.length).toBe(count);
  pi.receive("didReceiveSettings",{settings:{...expected,showTitle:true}});
  expect(pi.elements.get("show-title").checked).toBe(true);
});

test('Chrome connection is independent of registration and distinguishes idle, receiving and disconnected',()=>{
  const pi=inspector();
  const receive=chromeConnection=>pi.receive('sendToPropertyInspector',{chromeConnection});
  receive({state:'disconnected',sessions:0});
  expect(pi.elements.get('chrome-connection-title').textContent).toMatch(/未接続/);
  pi.elements.get('chrome-extension-id').value='a'.repeat(32);pi.click('register-chrome');const request=pi.messages.at(-1).payload;
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:request.requestId,status:'registered',message:'登録しました。'});
  expect(pi.elements.get('chrome-connection-title').textContent).toMatch(/未接続/);
  receive({state:'connected',sessions:0});
  expect(pi.elements.get('chrome-connection').dataset.state).toBe('connected');
  expect(pi.elements.get('chrome-connection-detail').textContent).toMatch(/連携は正常/);
  receive({state:'connected',sessions:2});
  expect(pi.elements.get('chrome-connection-detail').textContent).toMatch(/2 セッション/);
  pi.close();
  expect(pi.elements.get('chrome-connection').dataset.state).toBe('unavailable');
});

test('a silent plugin clears a connected indicator even when the inspector socket stays open',()=>{
  const pi=inspector();
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:1}});
  pi.advance(6001);
  expect(pi.elements.get('chrome-connection').dataset.state).toBe('unavailable');
  pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:0}});
  expect(pi.elements.get('chrome-connection').dataset.state).toBe('connected');
  const silent=inspector();silent.advance(6001);
  expect(silent.elements.get('chrome-connection').dataset.state).toBe('unavailable');
});

test("inspector loads saved targets immediately and edits only the changed setting",()=>{
  const saved={mediaTarget:"windows:missing",audioTarget:"audio:missing",globalKeys:true,dialMode:"volume",seekStep:12,extra:"preserved"};
  const pi=inspector(saved);
  expect(pi.elements.get("media").value).toBe(saved.mediaTarget);
  expect(pi.elements.get("audio").value).toBe(saved.audioTarget);
  expect(pi.elements.get("global").checked).toBe(true);
  expect(pi.elements.get("dial-mode").value).toBe("volume");
  pi.change("global",false);
  expect(pi.messages.at(-1).payload).toStrictEqual({...saved,globalKeys:false});
  pi.change("seek-step","10");
  expect(pi.messages.at(-1).payload).toStrictEqual({...saved,globalKeys:false,seekStep:10});
});

test("custom seek steps show the actual saved value and preserve options during polling",()=>{
  for(const step of [12,1.5,59.75]) {
    const saved={seekStep:step,mediaTarget:"A"};
    const pi=inspector(saved);
    const select=pi.elements.get("seek-step");
    const options=[...select.children];
    expect(select.value).toBe(String(step));
    expect(select.children.find(option=>option.value===String(step)).textContent).toBe(`${step}秒`);
    expect(select.children.map(option=>Number(option.value))).toStrictEqual([1,5,10,30,60,step].sort((a,b)=>a-b));
    pi.change("scroll-text",false);
    expect(pi.messages.at(-1).payload).toStrictEqual({...saved,scrollText:false});
    for(let i=0;i<3;i++) {
      const request=pi.poll();
      pi.receive("sendToPropertyInspector",{settingsRevision:request.settingsRevision,settings:{...saved,scrollText:false}});
      expect(select.value).toBe(String(step));
      select.children.forEach((option,index)=>expect(option, "unchanged options must retain their DOM nodes").toBe(options[index]));
    }
    const reopened=inspector({...saved,scrollText:false});
    expect(reopened.elements.get("seek-step").value).toBe(String(step));
  }
});

test("switching custom seek steps to a preset saves the new value and removes the custom option",()=>{
  const pi=inspector({seekStep:12,mediaTarget:"A"});
  const select=pi.elements.get("seek-step");
  pi.change("seek-step","10");
  expect(select.value).toBe("10");
  expect(pi.messages.at(-1).payload).toStrictEqual({seekStep:10,mediaTarget:"A"});
  expect(select.children.map(option=>option.value)).toStrictEqual(["1","5","10","30","60"]);
  pi.receive("didReceiveSettings",{settings:{seekStep:2.5,mediaTarget:"A"}});
  expect(select.value).toBe("2.5");
  expect(select.children.find(option=>option.value==="2.5").textContent).toBe("2.5秒");
  expect(select.children.some(option=>option.value==="12")).toBe(false);
});

test("seek step bounds and invalid values match the plugin fallback",()=>{
  for(const step of [1,60]) {
    const select=inspector({seekStep:step}).elements.get("seek-step");
    expect(select.value).toBe(String(step));
    expect(select.children.length).toBe(5);
  }
  for(const step of [undefined,null,"12",0,0.5,-1,60.5,61,NaN,Infinity,-Infinity]) {
    const pi=inspector({seekStep:step});
    const select=pi.elements.get("seek-step");
    expect(select.value, String(step)).toBe("5");
    expect(select.children.map(option=>option.value)).toStrictEqual(["1","5","10","30","60"]);
    pi.change("seek-step","30");
    expect(pi.messages.at(-1).payload).toStrictEqual({seekStep:30});
  }
});

test("Chrome registration runs on click, blocks duplicate clicks, and keeps selected sessions intact",()=>{
  const pi=inspector({mediaTarget:"A",audioTarget:"app"});
  pi.receive("sendToPropertyInspector",{sessions:[{id:"A",label:"Track A",details:"Track details"}],audio:[{id:"app",label:"Player"}]});
  pi.poll();expect(pi.messages.every(message=>message.payload?.request!=="registerChromeHost")).toBeTruthy();
  pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");
  const request=pi.messages.at(-1).payload;
  expect(request.request).toBe("registerChromeHost");expect(pi.elements.get("register-chrome").disabled).toBe(true);
  const count=pi.messages.length;pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");expect(pi.messages.length).toBe(count);
  pi.receive("sendToPropertyInspector",{response:"chromeHostRegistration",requestId:request.requestId,status:"not-found",message:"拡張機能が見つかりません。"});
  expect(pi.elements.get("register-chrome").disabled).toBe(false);
  expect(pi.elements.get("chrome-registration-status").textContent).toMatch(/見つかりません/);
  expect(pi.elements.get("details").textContent).toBe("Track details");
  expect(pi.elements.get("media").value).toBe("A");expect(pi.elements.get("audio").value).toBe("app");
  pi.poll();expect(pi.messages.at(-1).payload.request, "regular options refresh must not register a host").toBe("options");
  pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");const next=pi.messages.at(-1).payload;
  expect(next.requestId).not.toBe(request.requestId);
  pi.receive("sendToPropertyInspector",{response:"chromeHostRegistration",requestId:request.requestId,message:"Old reply"});
  expect(pi.elements.get("register-chrome").disabled, "stale replies cannot finish a newer attempt").toBe(true);
  pi.receive("sendToPropertyInspector",{response:"chromeHostRegistration",requestId:next.requestId,status:"registered",message:"登録しました。"});
  expect(pi.elements.get("chrome-registration-status").textContent).toBe("登録しました。");
  expect(pi.elements.get("register-chrome").disabled).toBe(false);
});

test("registration timeout and disconnect report a result without retrying",()=>{
  const pi=inspector();pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");
  const count=pi.messages.length;pi.timeout();expect(pi.messages.length).toBe(count);
  expect(pi.elements.get("register-chrome").disabled).toBe(false);
  expect(pi.elements.get("chrome-registration-status").textContent).toMatch(/応答/);
  pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");pi.close();
  expect(pi.elements.get("register-chrome").disabled).toBe(true);
  expect(pi.elements.get("chrome-registration-status").textContent).toMatch(/開き直して/);
  const closedCount=pi.messages.length;pi.elements.get("chrome-extension-id").value="a".repeat(32);pi.click("register-chrome");pi.timeout();expect(pi.messages.length).toBe(closedCount);
});

test('registration validation focuses the invalid field and clears feedback while correcting it',()=>{
  for(const language of ['en','ja']) {
    const pi=inspector({},{language}),input=pi.elements.get('chrome-extension-id');
    expect(input.attributes['aria-invalid'], 'do not show an error before interaction').toBe('false');
    for(const value of ['', 'a'.repeat(31), 'a'.repeat(33), 'z'.repeat(32)]) {
      input.value=value;const before=pi.messages.length;
      expect(pi.submit(), 'prevent navigation for invalid submissions').toBe(true);
      expect(pi.messages.length).toBe(before);
      expect(input.attributes['aria-invalid']).toBe('true');
      expect(input.focused).toBe(true);expect(input.validityReported).toBe(true);
      expect(input.validationMessage).toMatch(/32/);
      expect(pi.elements.get('chrome-registration-status').dataset.state).toBe('invalid');
      input.value='b';input.listeners.input();
      expect(input.attributes['aria-invalid']).toBe('false');
      expect(input.validationMessage).toBe('');
      expect(pi.elements.get('chrome-registration-status').textContent).toBe('');
    }
    input.value=`  ${'b'.repeat(32)}\n`;
    expect(pi.submit(), 'prevent navigation for valid submissions too').toBe(true);
    expect(pi.messages.at(-1).payload.extensionId).toBe('b'.repeat(32));
    expect(input.value).toBe('b'.repeat(32));expect(input.readOnly).toBe(true);
    const before=pi.messages.length;pi.submit();expect(pi.messages.length).toBe(before);
  }
});

test('registration input unlocks only after the current reply, timeout or disconnect',()=>{
  const pi=inspector(),input=pi.elements.get('chrome-extension-id');
  input.value='a'.repeat(32);pi.submit();const first=pi.messages.at(-1).payload;
  expect(input.readOnly).toBe(true);
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:first.requestId,message:'Registered'});
  expect(input.readOnly).toBe(false);
  pi.submit();const second=pi.messages.at(-1).payload;
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:first.requestId,message:'Old reply'});
  expect(input.readOnly).toBe(true);
  pi.timeout();expect(input.readOnly).toBe(false);
  pi.submit();expect(input.readOnly).toBe(true);
  pi.close();expect(input.readOnly).toBe(false);expect(pi.elements.get('register-chrome').disabled).toBe(true);
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:second.requestId,message:'Late reply'});
  expect(pi.elements.get('chrome-registration-status').textContent).not.toBe('Late reply');
});

test("settings updates retain newly selected or disconnected targets until options catch up",()=>{
  const pi=inspector();
  pi.receive("sendToPropertyInspector",{sessions:[{id:"A",label:"Track A"}],audio:[]});
  pi.receive("didReceiveSettings",{settings:{mediaTarget:"B",audioTarget:"app",dialMode:"seek",seekStep:5}});
  expect(pi.elements.get("media").value).toBe("B");
  expect(pi.elements.get("audio").value).toBe("app");
  expect(pi.elements.get("media").children.find(option=>option.value==="B").textContent).toMatch(/切断済み/);
  pi.change("seek-step","30");
  expect(pi.messages.at(-1).payload.mediaTarget).toBe("B");
  expect(pi.messages.at(-1).payload.audioTarget).toBe("app");
  pi.receive("sendToPropertyInspector",{sessions:[{id:"B",label:"Track B",details:"Current media"}],audio:[{id:"app",label:"Player"}]});
  expect(pi.elements.get("media").value).toBe("B");
  expect(pi.elements.get("media").children.find(option=>option.value==="B").textContent).toBe("Track B");
  expect(pi.elements.get("details").textContent).toBe("Current media");
});

test("delayed options update lists without undoing a local setting change",()=>{
  const saved={mediaTarget:"A",audioTarget:"app",globalKeys:true,extra:"preserved"};
  const pi=inspector(saved);
  const initial=pi.messages.at(-1).payload;
  expect(initial).toStrictEqual({request:"options",settingsRevision:0});
  pi.change("global",false);
  pi.receive("sendToPropertyInspector",{settingsRevision:initial.settingsRevision,settings:saved,
    sessions:[{id:"A",label:"Track A",details:"Fresh list"},{id:"B",label:"Track B"}],audio:[{id:"app",label:"Player"}]});
  expect(pi.elements.get("global").checked).toBe(false);
  expect(pi.elements.get("media").children.find(option=>option.value==="B").textContent).toBe("Track B");
  expect(pi.elements.get("details").textContent).toBe("Fresh list");
  pi.change("seek-step","10");
  expect(pi.messages.at(-1).payload).toStrictEqual({...saved,globalKeys:false,seekStep:10});
  expect(pi.poll().settingsRevision).toBe(2);
});

test("current options reflect initial and plugin settings while old responses cannot undo received settings",()=>{
  const pi=inspector();
  const initial=pi.messages.at(-1).payload;
  pi.receive("sendToPropertyInspector",{settingsRevision:initial.settingsRevision,
    settings:{mediaTarget:"A",audioTarget:"app",extra:"initial"},sessions:[{id:"A",label:"Track A"}]});
  expect(pi.elements.get("media").value).toBe("A");
  const beforeUpdate=pi.poll();
  pi.receive("didReceiveSettings",{settings:{mediaTarget:"B",audioTarget:"app",extra:"new"}});
  pi.receive("sendToPropertyInspector",{settingsRevision:beforeUpdate.settingsRevision,
    settings:{mediaTarget:"A",extra:"stale"},sessions:[{id:"B",label:"Track B",details:"Updated options"}]});
  expect(pi.elements.get("media").value).toBe("B");
  expect(pi.elements.get("details").textContent).toBe("Updated options");
  const current=pi.poll();
  expect(current.settingsRevision>beforeUpdate.settingsRevision).toBeTruthy();
  // A long press can update plugin settings without a preceding PI settings event.
  pi.receive("sendToPropertyInspector",{settingsRevision:current.settingsRevision,
    settings:{mediaTarget:"C",audioTarget:"app",extra:"long press"},sessions:[{id:"C",label:"Track C"}]});
  expect(pi.elements.get("media").value).toBe("C");
  pi.receive("sendToPropertyInspector",{settingsRevision:current.settingsRevision,
    settings:{mediaTarget:"B",extra:"earlier poll"},sessions:[{id:"C",label:"Track C"}]});
  expect(pi.elements.get("media").value, "a second response from the older revision cannot undo the plugin update").toBe("C");
  pi.change("global",true);
  expect(pi.messages.at(-1).payload).toStrictEqual({mediaTarget:"C",audioTarget:"app",extra:"long press",globalKeys:true});
});

test('push inspector preserves partial collections, sends only lightweight liveness probes, and detects silence',()=>{
 const pi=inspector({mediaTarget:'A'});
 pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Track',details:'Details'}],audio:[{id:'app',label:'Player'}],chromeConnection:{state:'connected',sessions:1}});
 const start=pi.messages.length;
 for(let i=0;i<3;i++) pi.advance(1000);
 expect(pi.messages.slice(start).map(m=>m.payload.request)).toStrictEqual(['alive']);
 pi.receive('sendToPropertyInspector',{protocol:2,response:'alive',chromeConnection:{state:'connected',sessions:1}});
 expect(pi.elements.get('details').textContent).toBe('Details');
 expect(pi.elements.get('audio').children.some(o=>o.value==='app')).toBe(true);
 pi.receive('sendToPropertyInspector',{protocol:2,response:'optionsChanged',audio:[]});
 expect(pi.elements.get('details').textContent).toBe('Details');
 pi.advance(6001);expect(pi.elements.get('chrome-connection').dataset.state).toBe('unavailable');
});

test('a restarted plugin restores the inspector subscription without losing local edits or retrying registration',()=>{
  const pi=inspector({mediaTarget:'A',audioTarget:'app'});
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Track A'}],audio:[{id:'app',label:'Player'}]});
  pi.advance(6001);
  const beforeRecovery=pi.messages.length;
  pi.receive('sendToPropertyInspector',{protocol:2,response:'alive',optionsRequired:true,chromeConnection:{state:'connected',sessions:1}});
  expect(pi.messages.length).toBe(beforeRecovery+1);
  const request=pi.messages.at(-1).payload;
  expect(request.request, 'a new plugin needs a full subscription handshake').toBe('options');
  pi.change('scroll-text',false);
  pi.receive('sendToPropertyInspector',{protocol:2,settingsRevision:request.settingsRevision,
    settings:{mediaTarget:'A',audioTarget:'app'},sessions:[{id:'B',label:'Track B'}],audio:[]});
  expect(pi.elements.get('scroll-text').checked, 'a delayed recovery reply must preserve local edits').toBe(false);
  expect(pi.elements.get('media').value, 'a missing saved target must stay selected').toBe('A');
  expect(pi.elements.get('media').children.some(option=>option.value==='B')).toBe(true);
  expect(pi.elements.get('audio').value).toBe('app');
  const watch=pi.messages.at(-1).payload;
  expect(watch, 'recovery must resynchronize the revision after local edits').toStrictEqual({request:'watch',settingsRevision:request.settingsRevision+1});
  pi.receive('sendToPropertyInspector',{response:'settingsChanged',settingsRevision:watch.settingsRevision,
    settings:{mediaTarget:'B',audioTarget:'app',scrollText:false}});
  expect(pi.elements.get('media').value, 'a subsequent dial selection must reach the recovered inspector').toBe('B');
  expect(pi.elements.get('scroll-text').checked).toBe(false);
  pi.receive('sendToPropertyInspector',{protocol:2,response:'optionsChanged',sessions:[{id:'C',label:'Track C'}]});
  expect(pi.elements.get('media').children.some(option=>option.value==='C')).toBe(true);
  const afterRecovery=pi.messages.length;
  pi.advance(3000);
  expect(pi.messages.slice(afterRecovery).map(message=>message.payload.request)).toStrictEqual(['alive']);
  expect(pi.messages.some(message=>message.payload?.request==='registerChromeHost')).toBe(false);
});

test('target warnings wait for each collection and survive unrelated partial updates',()=>{
  const pi=inspector({mediaTarget:'A',audioTarget:'app'});
  const warning=pi.elements.get('target-warning');
  expect(warning.hidden, 'saved targets are not disconnected before their lists arrive').toBe(true);
  pi.receive('sendToPropertyInspector',{protocol:2,audio:[{id:'app',label:'Player'}]});
  expect(warning.hidden, 'receiving audio does not mark pending media as missing').toBe(true);
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[]});
  expect(warning.hidden).toBe(false);
  expect(pi.elements.get('media').dataset.state).toBe('missing');
  expect(pi.elements.get('audio').dataset.state).toBe('available');
  expect(pi.elements.get('media').value, 'the warning must preserve the saved target').toBe('A');
  pi.receive('sendToPropertyInspector',{protocol:2,response:'alive',chromeConnection:{state:'connected',sessions:0}});
  expect(warning.hidden, 'a liveness response must not erase a missing-target warning').toBe(false);
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Track A'}]});
  expect(warning.hidden, 'returning media resolves its warning').toBe(true);
  pi.receive('sendToPropertyInspector',{protocol:2,audio:[]});
  expect(warning.hidden).toBe(false);
  expect(pi.elements.get('media').dataset.state).toBe('available');
  expect(pi.elements.get('audio').dataset.state).toBe('missing');
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[{id:'A',label:'Updated track'}]});
  expect(warning.hidden, 'a media-only update must retain the audio collection state').toBe(false);
  pi.change('audio','master');
  expect(warning.hidden, 'choosing the system target resolves missing audio').toBe(true);
  expect(pi.messages.findLast(message=>message.event==='setSettings').payload.audioTarget).toBe('master');
  pi.change('media','auto');
  pi.receive('sendToPropertyInspector',{protocol:2,sessions:[],audio:[]});
  expect(warning.hidden, 'automatic and system defaults remain valid with empty collections').toBe(true);
});

test('disconnected targets warn only when used by the current action',()=>{
  for(const [name,visibleTarget,hiddenTarget,available] of [
    ['play-pause','media','audio',{sessions:[{id:'A',label:'Track A'}],audio:[]}],
    ['volume-up','audio','media',{sessions:[],audio:[{id:'app',label:'Player'}]}]
  ]) {
    const pi=inspector({mediaTarget:'A',audioTarget:'app'},{action:`dev.n7s.media-controls.${name}`});
    const warning=pi.elements.get('target-warning');
    pi.receive('sendToPropertyInspector',available);
    expect(pi.elements.get(hiddenTarget).dataset.state).toBe('missing');
    expect(warning.hidden, `${name}: a hidden target must not cause a warning`).toBe(true);
    pi.receive('sendToPropertyInspector',{sessions:[],audio:[]});
    expect(pi.elements.get(visibleTarget).dataset.state).toBe('missing');
    expect(warning.hidden, `${name}: the active target is now missing`).toBe(false);
    pi.change('global',true);
    expect(warning.hidden, `${name}: Windows now chooses the target`).toBe(true);
    pi.change('global',false);
    expect(warning.hidden, `${name}: returning to the saved target restores the warning`).toBe(false);
    pi.receive('sendToPropertyInspector',available);
    expect(warning.hidden, `${name}: reconnecting clears the warning without reselection`).toBe(true);
    expect(pi.elements.get('media').value).toBe('A');
    expect(pi.elements.get('audio').value).toBe('app');
  }
});

test('dial guidance follows custom seek steps, volume mode and the visible progress control',()=>{
  const pi=inspector({seekStep:12},{language:'en'});
  const help=pi.elements.get('now-playing-help');
  expect(help.textContent).toMatch(/12 s per tick/);
  expect(help.textContent).toMatch(/Tap the bottom timeline area/);
  pi.change('seek-step','30');
  expect(help.textContent).toMatch(/30 s per tick/);
  expect(help.textContent).not.toMatch(/12 s per tick/);
  pi.change('dial-mode','rate');
  expect(help.textContent).toMatch(/0[.]1–10×.*0[.]25×/);
  expect(pi.elements.get('seek-settings').hidden).toBe(true);
  expect(pi.messages.at(-1).payload.dialMode).toBe('rate');
  pi.change('speed-step','0.5');
  expect(help.textContent).toMatch(/0[.]5×/);
  expect(pi.messages.at(-1).payload.speedStep).toBe(0.5);
  pi.change('dial-mode','volume');
  expect(help.textContent).toMatch(/adjust the selected volume target/);
  expect(help.textContent).not.toMatch(/s per tick/);
  expect(pi.elements.get('seek-settings').hidden).toBe(true);
  pi.change('show-progress',false);
  expect(help.textContent, 'hidden progress must not advertise seek taps').not.toMatch(/Tap the bottom timeline area/);
  expect(help.textContent).toMatch(/Press to play \/ pause/);
  expect(pi.elements.get('progress-display-note').hidden).toBe(false);
  pi.change('dial-mode','seek');
  expect(help.textContent, 'switching modes retains the selected step').toMatch(/30 s per tick/);
  expect(help.textContent).not.toMatch(/Tap the bottom timeline area/);
  pi.change('show-progress',true);
  expect(help.textContent).toMatch(/Tap the bottom timeline area/);
  expect(pi.elements.get('progress-display-note').hidden).toBe(true);
});

test('saved legacy mode is discoverable without reopening advanced controls on every update',()=>{
  const options={action:'dev.n7s.media-controls.play-pause'};
  expect(inspector({},options).elements.get('global-settings').open).toBe(false);
  const pi=inspector({globalKeys:true,mediaTarget:'A'},options);
  const advanced=pi.elements.get('global-settings');
  expect(advanced.hidden).toBe(false);
  expect(advanced.open, 'a saved legacy setting must remain visible on first open').toBe(true);
  advanced.open=false;
  pi.receive('sendToPropertyInspector',{sessions:[{id:'A',label:'Track A'}]});
  expect(advanced.open, 'live options must respect the user collapsing the section').toBe(false);
  pi.change('scroll-text',false);
  expect(advanced.open, 'saving an unrelated preference must preserve disclosure state').toBe(false);
  expect(pi.messages.at(-1).payload.globalKeys).toBe(true);
});

test('Chrome registration requires an explicit valid ID and forwards exactly that ID',()=>{
  const pi=inspector();const before=pi.messages.length;
  for(const id of ['', 'invalid', 'A'.repeat(32), 'a'.repeat(32)+','+'b'.repeat(32)]) {
    pi.elements.get('chrome-extension-id').value=id;pi.click('register-chrome');
    expect(pi.messages.length).toBe(before);expect(pi.elements.get('register-chrome').disabled).toBe(false);
  }
  pi.elements.get('chrome-extension-id').value='b'.repeat(32);pi.click('register-chrome');
  expect(pi.messages.at(-1).payload.extensionId).toBe('b'.repeat(32));
});

test('deep link setup fills the extension ID and waits for explicit registration',()=>{
  for(const payload of [{response:'chromeSetup',extensionId:'a'.repeat(32)},{chromeSetupExtensionId:'a'.repeat(32)}]) {
    const pi=inspector();
    const count=pi.messages.length;
    pi.receive('sendToPropertyInspector',payload);
    expect(pi.elements.get('chrome-extension-id').value).toBe('a'.repeat(32));
    expect(pi.elements.get('chrome-setup').open).toBe(true);
    expect(pi.messages.length).toBe(count);
    pi.receive('sendToPropertyInspector',{response:'chromeSetup',extensionId:'invalid'});
    expect(pi.elements.get('chrome-extension-id').value).toBe('a'.repeat(32));
  }
});

test('deep link setup clears stale validation feedback without registering or hiding registration results',()=>{
  for(const payload of [{response:'chromeSetup',extensionId:'a'.repeat(32)},{chromeSetupExtensionId:'a'.repeat(32)}]) {
    const pi=inspector(),input=pi.elements.get('chrome-extension-id'),status=pi.elements.get('chrome-registration-status');
    pi.submit();
    expect(status.dataset.state).toBe('invalid');
    const count=pi.messages.length;
    pi.receive('sendToPropertyInspector',payload);
    expect(input.validationMessage).toBe('');
    expect(input.attributes['aria-invalid']).toBe('false');
    expect(input.focused).toBe(true);
    expect(status.textContent).toBe('');
    expect(status.dataset.state).toBe(undefined);
    expect(pi.messages.length, 'receiving an ID must not register automatically').toBe(count);
    status.textContent='Registration result';
    pi.receive('sendToPropertyInspector',payload);
    expect(status.textContent).toBe('Registration result');
  }
});

test('Chrome switch confirms disconnect and reconnect without changing action settings or registration',()=>{
  const pi=inspector({mediaTarget:'saved-target'},{language:'en'}),toggle=pi.elements.get('chrome-enabled'),id='a'.repeat(32);
  expect(toggle.disabled).toBe(true);
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id},chromeConnection:{state:'connected',sessions:1}});
  expect(toggle.disabled).toBe(false);expect(toggle.checked).toBe(true);
  expect(pi.elements.get('chrome-extension-id').value).toBe(id);
  expect(pi.elements.get('chrome-setup-link').hidden).toBe(false);
  pi.change('chrome-enabled',false);
  const request=pi.messages.at(-1).payload;
  expect(request.request).toBe('setChromeIntegration');expect(request.enabled).toBe(false);
  expect(toggle.disabled).toBe(true);expect(toggle.checked).toBe(true);
  expect(pi.elements.get('register-chrome').disabled).toBe(true);
  const count=pi.messages.length;pi.click('register-chrome');expect(pi.messages.length).toBe(count);
  pi.receive('sendToPropertyInspector',{response:'chromeIntegration',requestId:'old',chromeIntegration:{enabled:false,ready:true,state:'disabled'}});
  expect(toggle.disabled).toBe(true);
  pi.receive('sendToPropertyInspector',{response:'chromeIntegration',requestId:request.requestId,chromeIntegration:{enabled:false,ready:true,state:'disabled',extensionId:id},chromeConnection:{state:'unavailable'}});
  expect(toggle.checked).toBe(false);expect(toggle.disabled).toBe(false);
  expect(pi.elements.get('chrome-connection-title').textContent).toBe('Chrome: Integration off');
  expect(pi.elements.get('chrome-extension-id').value).toBe(id);
  pi.change('chrome-enabled',true);
  pi.receive('sendToPropertyInspector',{response:'chromeIntegration',requestId:pi.messages.at(-1).payload.requestId,failed:true,chromeIntegration:{enabled:false,ready:true,state:'disabled'}});
  expect(toggle.checked).toBe(false);expect(pi.elements.get('chrome-integration-status').textContent).toMatch(/Could not save/);
  pi.change('chrome-enabled',true);pi.timeout();
  expect(toggle.disabled).toBe(true);expect(pi.messages.at(-1).payload.request).toBe('options');
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id},chromeConnection:{state:'disconnected'}});
  expect(toggle.disabled).toBe(false);expect(toggle.checked).toBe(true);
  expect(pi.elements.get('chrome-integration-status').textContent).toMatch(/Integration is on/);
  expect(pi.elements.get('media').value).toBe('saved-target');
  expect(pi.messages.some(m=>m.event==='setSettings'||m.payload?.request==='registerChromeHost')).toBe(false);
  pi.advance(6100);expect(toggle.disabled).toBe(true);
  pi.close();expect(toggle.disabled).toBe(true);
  pi.open();expect(toggle.disabled).toBe(true);
});

test('Chrome saved ID refresh never overwrites an edited or deep-linked ID and registering blocks disconnect',()=>{
  const id='a'.repeat(32),next='b'.repeat(32),pi=inspector({},{language:'en'});
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id}});
  const field=pi.elements.get('chrome-extension-id');
  field.value=next;field.listeners.input();
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:id}});
  expect(field.value).toBe(next);
  pi.click('register-chrome');
  expect(pi.messages.at(-1).payload.extensionId).toBe(next);
  expect(pi.elements.get('chrome-enabled').disabled).toBe(true);
  pi.receive('sendToPropertyInspector',{response:'chromeHostRegistration',requestId:pi.messages.at(-1).payload.requestId,status:'registered',message:'Registered',chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:next}});
  expect(pi.elements.get('chrome-enabled').disabled).toBe(false);
  field.value='';field.listeners.input();
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:next}});
  expect(field.value, 'clearing the field is an edit, too').toBe('');
  pi.receive('sendToPropertyInspector',{response:'chromeSetup',extensionId:id});
  pi.receive('sendToPropertyInspector',{chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:next}});
  expect(field.value).toBe(id);
});

test('chromeSetupExtensionId is ignored on non-options messages and after manual edits without stealing focus',()=>{
  const id='a'.repeat(32),typed='b'.repeat(32);
  const pi=inspector({},{language:'en'});
  const field=pi.elements.get('chrome-extension-id');
  pi.receive('sendToPropertyInspector',{response:'optionsChanged',chromeSetupExtensionId:id});
  expect(field.value).toBe('');
  expect(field.focused).not.toBe(true);
  expect(pi.elements.get('chrome-setup').open).not.toBe(true);
  field.value=typed;field.listeners.input();
  pi.receive('sendToPropertyInspector',{chromeSetupExtensionId:id});
  expect(field.value, 'options recovery must not overwrite an edited ID').toBe(typed);
  expect(field.focused).not.toBe(true);
  pi.receive('sendToPropertyInspector',{response:'chromeSetup',extensionId:id});
  expect(field.value, 'explicit deep link still fills and focuses').toBe(id);
  expect(field.focused).toBe(true);
});
