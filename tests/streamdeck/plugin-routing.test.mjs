import {expect, test} from "vitest";
import sharp from "sharp";
import {readFileSync} from "node:fs";
import {load,mockModules} from "../support/load.mjs";
test("Playback actions operate the session last sent to the display and reject removed sessions",async()=>{
  const a={source:"windows",session_id:"A",title:"Track",controls:{toggle:true}},b={...a,session_id:"B"};
  const driver={instances:[],commands:[],mediaKeys:[],audioRequests:[],inspectorReplies:[],current:a,sessions:[a,b]};globalThis.__mediaTest=driver;
  const mocks={
    sdk:`const d=globalThis.__mediaTest;export class SingletonAction{actions=[];} export function action(){return c=>c;} export default {info:{application:{language:"ja"}},system:{onDidReceiveDeepLink(fn){d.onDeepLink=fn;}},actions:{registerAction(a){d.instances.push(a);}},ui:{get action(){return d.inspectorAction;},onSendToPlugin(fn){d.onSendToPlugin=fn;},async sendToPropertyInspector(payload){d.inspectorReplies.push(payload);}},settings:{async getGlobalSettings(){return d.globalSettings??{};},async setGlobalSettings(value){d.globalSettings=value;},onDidReceiveGlobalSettings(fn){d.onGlobalSettings=fn;return {dispose(){}};}},logger:{warn(){},error(){},info(){}},async connect(){}};`,
    state:`const d=globalThis.__mediaTest;export function currentMedia(id="auto"){return id==="auto"?d.current:d.sessions.find(x=>x.session_id===id)??null;}export function availableSessions(){return d.sessions;}export function audioTarget(id){d.audioRequests.push(id);return d.audioById?d.audioById[id??"master"]??null:"audio" in d?d.audio:{name:id,volume:0.5,muted:false};}export function audioTargets(){return [];}export function subscribe(){}export function subscribeChanges(fn){d.onStateChanged=fn;}export function startMediaPolling(){return ()=>{};}`,
    native:`export async function nativeCommand(c){const d=globalThis.__mediaTest;d.commands.push(c);await d.command?.(c);}`,
    chrome:`import {EventEmitter} from 'node:events';export const PORT=39761;export function chromeConnectionStatus(){return {state:"connected",lastSeen:123,sessions:0};}export function startChromeServer(){const d=globalThis.__mediaTest;const s=new EventEmitter();s.close=callback=>{s.listening=false;d.chromeCloses=(d.chromeCloses??0)+1;callback?.();};s.closeAllConnections=()=>{};queueMicrotask(()=>{s.listening=true;s.emit('listening');});return s;}export async function chromeCommand(...args){const d=globalThis.__mediaTest;if(!d.chromeCommands) throw Error("Unexpected Chrome command");d.chromeCommands.push(args);await d.chromeCommand?.(...args);}`,
    icue:`import {EventEmitter} from 'node:events';export function startIcueBridge(){const d=globalThis.__mediaTest;d.icueStarts=(d.icueStarts??0)+1;d.icueServer=new EventEmitter();d.icueServer.close=callback=>{d.icueServer.listening=false;d.icueCloses=(d.icueCloses??0)+1;callback?.();};d.icueServer.closeAllConnections=()=>{d.icueConnectionsClosed=true;};queueMicrotask(()=>{d.icueServer.listening=true;d.icueServer.emit('listening');});return {server:d.icueServer,tokenFile:'test-token-path'};}`,
    registration:`export function registerChromeHost(){const d=globalThis.__mediaTest;d.registrations=(d.registrations??0)+1;return d.registration??Promise.resolve({status:"registered",message:"Registered"});}export function stopChromeRegistration(){}`,
    art:`export async function sessionArtwork(m){await globalThis.__mediaTest.artwork?.();return m?.artwork_data_url;} export async function applicationIcon(m){return m?.favicon_data_url??m?.app_icon_data_url;}`,
    keys:`export async function sendMediaKey(command,count=1){globalThis.__mediaTest.mediaKeys.push({command,count});}`
  };
  const plugin=mockModules({
    "@elgato/streamdeck":mocks.sdk,
    "media-state.js":mocks.state,
    "native-client.js":mocks.native,
    "chrome-server.js":mocks.chrome,
    "icue-runtime.js":mocks.icue,
    "chrome-registration.js":mocks.registration,
    "artwork.js":mocks.art,
    "windows-media.js":mocks.keys
  });
  await load("plugin",[plugin,{name:"image-path",transform(code,id){
    if(/[\\/]control-image\.ts$/.test(id)) return code.replaceAll("import.meta.url",JSON.stringify(new URL("../../app/src/plugin/bin/plugin.js",import.meta.url).href));
  }}]);
  expect(driver.icueStarts, "iCUE bridge starts with the plugin without a key or virtual device").toBe(1);
  driver.icueServer.emit('error',Object.assign(new Error('port in use'),{code:'EADDRINUSE'}));
  expect(driver.icueCloses, "a bridge bind failure closes only the iCUE listener").toBe(1);
  expect(driver.icueConnectionsClosed).toBe(true);
  expect(driver.registrations??0, "startup must not register a Chrome host").toBe(0);
  const nextTurn=()=>new Promise(resolve=>setImmediate(resolve));
  const waitForDisplay=visual=>Promise.all(visual.refreshes.values());
  const setupId='a'.repeat(32);
  const setupUrl={href:`/chrome/setup?extensionId=${setupId}`,path:'/chrome/setup',fragment:'',queryParameters:new URLSearchParams({extensionId:setupId})};
  driver.onDeepLink({url:setupUrl});
  expect(driver.registrations??0, 'deep links must never authorize registration').toBe(0);
  // The Stream Deck socket survives a plugin restart, so an already-open PI
  // continues sending alive/watch rather than the initial options request.
  const recoveringInspector={id:'recovering-inspector',async getSettings(){return {mediaTarget:'A'};}};
  driver.inspectorAction=recoveringInspector;
  for(const request of ['alive','watch']) {
    driver.onSendToPlugin({action:recoveringInspector,payload:{request,settingsRevision:4}});
    await nextTurn();
    expect(driver.inspectorReplies.at(-1).optionsRequired, 'an unregistered inspector must be told to resubscribe').toBe(true);
  }
  driver.onSendToPlugin({action:recoveringInspector,payload:{request:'options',settingsRevision:4}});
  await nextTurn();
  expect(driver.inspectorReplies.at(-1).sessions.length).toBe(2);
  driver.onSendToPlugin({action:recoveringInspector,payload:{request:'alive'}});
  await nextTurn();
  expect(driver.inspectorReplies.at(-1).optionsRequired, 'registered inspectors keep lightweight probes').toBe(undefined);
  expect(driver.inspectorReplies.find(reply=>reply.chromeSetupExtensionId)?.chromeSetupExtensionId).toBe(setupId);
  driver.onDeepLink({url:setupUrl});await nextTurn();
  expect(driver.inspectorReplies.at(-1)).toStrictEqual({response:'chromeSetup',extensionId:setupId});
  expect(driver.registrations??0).toBe(0);
  driver.sessions=[b];driver.onStateChanged();await nextTurn();
  expect(driver.inspectorReplies.at(-1).response).toBe('optionsChanged');
  expect(driver.inspectorReplies.at(-1).sessions.map(item=>item.id)).toStrictEqual(['B']);
  driver.sessions=[a,b];driver.inspectorAction=undefined;driver.onStateChanged();
  driver.inspectorReplies.length=0;
  let releaseSettings;
  const settingsRead=new Promise(resolve=>{releaseSettings=resolve;});
  const inspectorAction={id:"inspector-A",getSettings:()=>settingsRead};
  driver.inspectorAction=inspectorAction;
  driver.onSendToPlugin({action:inspectorAction,payload:{request:"options",settingsRevision:7}});
  driver.inspectorAction={id:"inspector-B"};
  releaseSettings({mediaTarget:"A"});await nextTurn();
  expect(driver.inspectorReplies.length, "an old options request cannot be routed to another inspector").toBe(0);
  const currentInspector={id:"inspector-B",async getSettings(){return {mediaTarget:"B"};}};
  driver.inspectorAction=currentInspector;
  driver.onSendToPlugin({action:currentInspector,payload:{request:"options",settingsRevision:8}});await nextTurn();
  expect(driver.inspectorReplies.at(-1).settingsRevision).toBe(8);
  expect(driver.inspectorReplies.at(-1).settings).toStrictEqual({mediaTarget:"B"});
  expect(driver.inspectorReplies.at(-1).sessions.length).toBe(2);
  expect(driver.inspectorReplies.at(-1).chromeConnection).toStrictEqual({state:'connected',lastSeen:123,sessions:0});
  let closeSettings;
  const closingInspector={id:"inspector-B",getSettings:()=>new Promise(resolve=>{closeSettings=resolve;})};
  driver.onSendToPlugin({action:closingInspector,payload:{request:"options",settingsRevision:9}});
  driver.inspectorAction=undefined;
  closeSettings({mediaTarget:"B"});await nextTurn();
  expect(driver.inspectorReplies.length, "closing the inspector drops its pending options response").toBe(1);
  const requestId="11111111-1111-1111-1111-111111111111";
  driver.inspectorAction=currentInspector;
  driver.onSendToPlugin({action:currentInspector,payload:{request:"setIcueIntegration",requestId,enabled:false}});await nextTurn();
  expect(driver.globalSettings.icueBridgeEnabled).toBe(false);
  expect(driver.inspectorReplies.findLast(reply=>reply.response==='icueIntegration').icueIntegration.state).toBe('disabled');
  driver.onSendToPlugin({action:currentInspector,payload:{request:"setIcueIntegration",requestId,enabled:true}});await nextTurn();
  expect(driver.icueStarts).toBe(2);
  expect(driver.inspectorReplies.findLast(reply=>reply.response==='icueIntegration').icueIntegration.state).toBe('running');
  for(const payload of [{request:"setIcueIntegration",requestId,enabled:'false'},
    {request:"setIcueIntegration",requestId:'bad',enabled:false}]) driver.onSendToPlugin({action:currentInspector,payload});
  driver.onSendToPlugin({action:{id:'inactive'},payload:{request:"setIcueIntegration",requestId,enabled:false}});await nextTurn();
  expect(driver.globalSettings.icueBridgeEnabled, 'malformed and inactive inspector requests cannot change global settings').toBe(true);
  driver.onSendToPlugin({action:currentInspector,payload:{request:"registerChromeHost",requestId,extensionId:setupId}});await nextTurn();
  expect(driver.registrations).toBe(1);
  const registrationReply=driver.inspectorReplies.at(-1);
  expect(registrationReply.response).toBe("chromeHostRegistration");
  expect(registrationReply.requestId).toBe(requestId);
  expect(registrationReply.status).toBe("registered");
  expect(registrationReply.chromeIntegration.extensionId).toBe(setupId);
  expect(driver.globalSettings.chromeExtensionId).toBe(setupId);
  driver.onSendToPlugin({action:currentInspector,payload:{request:"setChromeIntegration",requestId,enabled:false}});await nextTurn();
  expect(driver.globalSettings.chromeBridgeEnabled).toBe(false);
  expect(driver.globalSettings.icueBridgeEnabled).toBe(true);
  expect(driver.chromeCloses).toBe(1);
  expect(driver.inspectorReplies.findLast(reply=>reply.response==='chromeIntegration').chromeIntegration.state).toBe('disabled');
  for(const payload of [{request:"setChromeIntegration",requestId,enabled:'false'}, {request:"setChromeIntegration",requestId:'bad',enabled:true}]) driver.onSendToPlugin({action:currentInspector,payload});
  driver.onSendToPlugin({action:{id:'inactive'},payload:{request:"setChromeIntegration",requestId,enabled:true}});await nextTurn();
  expect(driver.globalSettings.chromeBridgeEnabled).toBe(false);
  let finishRegistration;driver.registration=new Promise(resolve=>{finishRegistration=resolve;});
  driver.onSendToPlugin({action:currentInspector,payload:{request:"registerChromeHost",requestId,extensionId:setupId}});
  driver.inspectorAction={id:"different-inspector"};
  await nextTurn();const replyCount=driver.inspectorReplies.length;finishRegistration({status:"not-found",message:"Missing"});await nextTurn();
  expect(driver.inspectorReplies.length, "registration results must not be sent to a different action").toBe(replyCount);
  driver.onSendToPlugin({action:currentInspector,payload:{request:"registerChromeHost",requestId,extensionId:setupId}});
  expect(driver.registrations, "requests from an inactive inspector cannot register a host").toBe(2);
  driver.inspectorAction=currentInspector;
  driver.onSendToPlugin({action:currentInspector,payload:{request:"registerChromeHost",requestId:"invalid"}});
  expect(driver.registrations).toBe(2);
  const action=driver.instances.find(x=>x.constructor.name==="PlayPause");
  let alerts=0,initialImage;
  const key={id:"key",isKey:()=>true,isDial:()=>false,async setImage(image){initialImage=image;},async setTitle(){},async showAlert(){alerts++;}};
  action.actions.push(key);await action.onWillAppear({action:key,payload:{settings:{}}});
  await waitForDisplay(action);
  expect(initialImage, "PlayPause must display session A before the selection changes").toBeTruthy();
  driver.current=b;
  await action.onKeyDown({action:key,payload:{settings:{}}});
  expect(driver.commands.at(-1)).toMatchObject({session_id:"A"});
  driver.sessions=[b];
  await action.onKeyDown({action:key,payload:{settings:{}}});
  expect(driver.commands.length).toBe(1);expect(alerts).toBe(1);
  // End each appearance so the animation timer cannot redraw an earlier scenario.
  action.onWillDisappear({action:key});
  action.actions.splice(action.actions.indexOf(key),1);
  // Basic transport buttons must operate their displayed target, too.
  const basic=action;
  driver.sessions=[a,b];driver.current=a;
  let basicImage;
  const basicKey={...key,id:"basic",async setImage(image){basicImage=image;}};
  await basic.render(basicKey,{});
  expect(basicImage).toMatch(/^data:image\/png;base64,/);
  const pausedImage=basicImage;
  driver.current={...a,playback_state:'playing'};
  await basic.render(basicKey,{});
  expect(basicImage, 'playback changes must update the operation icon').not.toBe(pausedImage);
  driver.current=a;await basic.render(basicKey,{});
  expect(basicImage).toBe(pausedImage);
  const manifest=JSON.parse(readFileSync(new URL('../../app/src/plugin/manifest.json',import.meta.url)));
  expect(manifest.Actions.some(item=>item.UUID==='dev.n7s.media-controls.now-playing')).toBe(false);
  expect(manifest.Actions.some(item=>item.UUID==='dev.n7s.media-controls.toggle-pip')).toBe(false);
  for(const name of ['play-pause','playback-time','seek-forward','seek-backward']) {
    expect(manifest.Actions.find(item=>item.UUID===`dev.n7s.media-controls.${name}`).Controllers).toStrictEqual(['Keypad']);
  }
  expect(manifest.Actions.find(item=>item.Name==='Now Playing +').Controllers).toStrictEqual(['Encoder']);
  const cover=await sharp({create:{width:144,height:144,channels:4,background:'magenta'}}).png().toBuffer();
  const timed={...a,artist:'Artist',artwork_data_url:`data:image/png;base64,${cover.toString('base64')}`,
    playback_state:'paused',controls:{toggle:true,seek:true},
    timeline:{start_sec:0,end_sec:120,position_sec:30,min_seek_sec:0,max_seek_sec:120}};
  const pixel=async(image,x,y)=>[...await sharp(Buffer.from(image.split(',')[1],'base64'))
    .extract({left:x,top:y,width:1,height:1}).removeAlpha().raw().toBuffer()];
  driver.current=timed;
  await basic.render(basicKey,{});
  expect(await pixel(basicImage,72,8), "Play / Pause shows artwork").toStrictEqual([255,0,255]);
  const playPauseArtwork=basicImage;
  await basic.render(basicKey,{showControlIcon:false,showTarget:false,showTitle:false,showArtist:false,showAppIcon:false});
  expect(await pixel(basicImage,72,124), "hiding all Play / Pause text removes the artwork shade").toStrictEqual([255,0,255]);
  const playbackTime=driver.instances.find(x=>x.constructor.name==='PlaybackTime');
  let timeImage;
  const timeKey={...key,id:'playback-time',async setImage(image){timeImage=image;}};
  await playbackTime.render(timeKey,{});
  expect(await pixel(timeImage,20,132), "Playback Time shows elapsed progress").toStrictEqual([114,217,228]);
  expect(await pixel(timeImage,110,132), "Playback Time shows remaining progress").toStrictEqual([75,82,100]);
  const unknownRateImage=timeImage;
  driver.current={...timed,playback_rate:1.25};
  await playbackTime.render(timeKey,{});
  expect(timeImage, "a speed-only change updates the paused key even without speed control").not.toBe(unknownRateImage);
  expect(await pixel(timeImage,36,12)).toStrictEqual([25,85,96]);
  await playbackTime.render(timeKey,{showPlaybackRate:false});
  expect(await pixel(timeImage,36,12)).toStrictEqual([16,16,24]);
  const hiddenRateImage=timeImage;
  expect(unknownRateImage, "unknown speed leaves the full timeline visible").toBe(hiddenRateImage);
  driver.current={...timed,playback_rate:0.75};
  await playbackTime.render(timeKey,{});
  expect(await pixel(timeImage,36,12)).toStrictEqual([25,85,96]);
  driver.current={...timed,playback_rate:1};
  await playbackTime.render(timeKey,{});
  expect(timeImage, "returning to 1× restores the full timeline").toBe(hiddenRateImage);
  driver.current={...timed,playback_rate:2};
  await playbackTime.render(timeKey,{showPlaybackRate:false});
  expect(timeImage).toBe(hiddenRateImage);
  driver.current={...timed,timeline:{...timed.timeline,position_sec:90}};
  await basic.render(basicKey,{});
  expect(basicImage, "time updates redraw only the dedicated key").toBe(playPauseArtwork);
  await playbackTime.render(timeKey,{});
  expect(await pixel(timeImage,90,132), "the progress bar follows the displayed track").toStrictEqual([114,217,228]);
  await playbackTime.render(timeKey,{showProgress:false});
  expect(await pixel(timeImage,10,132)).toStrictEqual([16,16,24]);
  await basic.render(basicKey,{showArtwork:false});
  expect(await pixel(basicImage,72,8)).toStrictEqual([16,16,24]);
  driver.current=b;
  await basic.onKeyDown({action:basicKey,payload:{settings:{}}});
  expect(driver.commands.at(-1).session_id).toBe("A");
  driver.sessions=[b];
  const beforeBasicRemoval=driver.commands.length;
  await basic.onKeyDown({action:basicKey,payload:{settings:{}}});
  expect(driver.commands.length).toBe(beforeBasicRemoval);
  await basic.render(basicKey,{mediaTarget:"A"});
  expect(basic.displayedSessions.get(basicKey.id)).toBe("unavailable");

  const forward=driver.instances.find(x=>x.constructor.name==='SeekForward');
  const backward=driver.instances.find(x=>x.constructor.name==='SeekBackward');
  const forwardKey={...key,id:'forward'},backwardKey={...key,id:'backward'};
  driver.sessions=[timed,b];driver.current=timed;
  await forward.render(forwardKey,{});
  await backward.render(backwardKey,{seekStep:10});
  driver.current=b;
  const settings={mediaTarget:'B',seekStep:60,globalKeys:true};
  const press=(visual,action)=>visual.onKeyDown({action,payload:{settings}});
  const beforeSeekKeys=driver.commands.length;
  let finishForward;
  driver.command=()=>new Promise(resolve=>{finishForward=resolve;});
  const movingForward=press(forward,forwardKey);
  const movingBackward=press(backward,backwardKey);
  expect(driver.commands.slice(beforeSeekKeys)).toStrictEqual([{command:'seek',session_id:'A',position:35}]);
  delete driver.command;finishForward();
  await Promise.all([movingForward,movingBackward]);
  expect(driver.commands.slice(beforeSeekKeys+1), "opposite keys share accumulated seeks and use the displayed step and session").toStrictEqual([{command:'seek',session_id:'A',position:25}]);
  driver.sessions=[{...timed,timeline:{...timed.timeline,position_sec:2}},b];
  await press(backward,backwardKey);
  expect(driver.commands.at(-1)).toStrictEqual({command:'seek',session_id:'A',position:0});
  driver.sessions=[b];
  const beforeSeekRemoval=driver.commands.length,beforeSeekAlert=alerts;
  await press(forward,forwardKey);
  expect(driver.commands.length).toBe(beforeSeekRemoval);
  expect(alerts).toBe(beforeSeekAlert+1);
  driver.sessions=[{...timed,controls:{rate:true},playback_rate:1.25},b];
  await press(playbackTime,timeKey);
  expect(driver.commands.at(-1)).toStrictEqual({command:'rate-reset',session_id:'A'});
  for(const [visual,action,ticks] of [[forward,forwardKey,1],[backward,backwardKey,-1]]) {
    await visual.render(action,{mediaTarget:'A',speedKey:true,speedStep:0.05});
    await press(visual,action);
    expect(driver.commands.at(-1)).toStrictEqual({command:'rate',session_id:'A',ticks,step_hundredths:5});
  }
  driver.sessions=[b];
  const commandCount=driver.commands.length;
  await press(playbackTime,timeKey);
  expect(driver.commands.length, "a missing displayed session cannot reset another player").toBe(commandCount);
  await press(backward,backwardKey);
  expect(driver.commands.length).toBe(commandCount);
  forward.onWillDisappear({action:forwardKey});backward.onWillDisappear({action:backwardKey});

  const mute=driver.instances.find(x=>x.constructor.name==="Mute");
  const muteKey={...basicKey,id:"mute"};
  await mute.render(muteKey,{audioTarget:"per-app"});
  expect(driver.audioRequests.at(-1)).toBe("per-app");
  await mute.onKeyDown({action:muteKey,payload:{settings:{audioTarget:"per-app"}}});
  expect(driver.commands.at(-1)).toStrictEqual({command:"mute",target:"per-app",delta:0.02});
  const volume=driver.instances.find(x=>x.constructor.name==="VolumeDial");
  const volumeLayouts=[],volumeUpdates=[],volumeText=[];
  let volumeClock=0;
  const volumeFrame=volume.scrolling.frame.bind(volume.scrolling);
  volume.scrolling.frame=(...args)=>{volumeText.push(args[2]);return volumeFrame(...args,volumeClock);};
  const volumeDial={...key,id:"volume-dial",isDial:()=>true,
    async setFeedbackLayout(layout){volumeLayouts.push(layout);},async setFeedback(payload){volumeUpdates.push(payload);}};
  await volume.render(volumeDial,{globalKeys:true,audioTarget:"per-app"});
  expect(driver.audioRequests.at(-1)).toBe("master");
  expect(volumeLayouts, "existing dials must replace the old built-in layout").toStrictEqual(["layouts/volume-dial.json"]);
  expect(volumeText.slice(-3)).toStrictEqual(["システム音量","PC全体","押すとミュート"]);
  expect(volumeUpdates.at(-1).value).toBe("50%");
  driver.audio={name:"Spotify — とても長いアプリケーションの操作対象名",volume:0.65,muted:false};
  await volume.render(volumeDial,{audioTarget:"per-app"});
  expect(volumeText.slice(-3)).toStrictEqual(["アプリ別音量",driver.audio.name,"押すとミュート"]);
  expect(volumeUpdates.at(-1).value).toBe("65%");
  const firstTarget=volumeUpdates.at(-1).targetName;
  expect((await sharp(Buffer.from(firstTarget.split(',')[1],'base64')).metadata()).width).toBe(184);
  expect(volume.scrolling.active).toBe(true);
  volumeClock=2000;await volume.render(volumeDial,{audioTarget:"per-app"});
  expect(volumeUpdates.at(-1).targetName, "long targets must scroll instead of being truncated").not.toBe(firstTarget);
  expect(Object.keys(volumeUpdates.at(-1)), "animation updates only the target text").toStrictEqual(["targetName"]);
  await volume.render(volumeDial,{audioTarget:'per-app',scrollText:false});
  expect(volumeUpdates.at(-1).targetName).toBe(firstTarget);
  expect(volume.scrolling.active).toBe(false);
  const stoppedVolumeUpdates=volumeUpdates.length;
  volumeClock=10000;await volume.render(volumeDial,{audioTarget:'per-app',scrollText:false});
  expect(volumeUpdates.length, 'disabled text must not animate').toBe(stoppedVolumeUpdates);
  await volume.render(volumeDial,{audioTarget:'per-app',scrollText:true});
  expect(volume.scrolling.active).toBe(true);
  volumeClock+=2000;await volume.render(volumeDial,{audioTarget:'per-app',scrollText:true});
  expect(volumeUpdates.at(-1).targetName).not.toBe(firstTarget);
  driver.audio={...driver.audio,volume:0.66,muted:true};
  await volume.render(volumeDial,{audioTarget:"per-app"});
  expect(volumeText.at(-1)).toBe("ミュート中");
  expect(volumeUpdates.at(-1).value).toBe("66%");
  expect(volumeUpdates.at(-1).targetName, "volume changes must not restart or resend the target name").toBe(undefined);
  const hiddenVolume={audioTarget:"per-app",showScope:false,showTarget:false,showVolume:false,showStatus:false,showVolumeBar:false};
  await volume.render(volumeDial,hiddenVolume);
  expect(volumeText.slice(-3)).toStrictEqual(["","",""]);
  for(const field of ['scope','targetName','status']) {
    const pixels=await sharp(Buffer.from(volumeUpdates.at(-1)[field].split(',')[1],'base64')).ensureAlpha().raw().toBuffer();
    expect(pixels.every(value=>value===0), `${field}: hidden text must be transparent`).toBeTruthy();
  }
  expect(volumeUpdates.at(-1).value).toBe("");
  expect(volumeUpdates.at(-1).indicator.enabled).toBe(false);
  expect(volume.scrolling.active, "hidden targets must stop scrolling").toBe(false);
  const beforeHiddenVolume=volumeUpdates.length;
  const savedAudio=driver.audio;
  driver.audio={...savedAudio,volume:0.7,muted:false};
  await volume.render(volumeDial,hiddenVolume);
  expect(volumeUpdates.length, "hidden volume and mute changes must not send feedback").toBe(beforeHiddenVolume);
  driver.audio=savedAudio;
  await volume.onDialRotate({action:volumeDial,payload:{settings:hiddenVolume,ticks:1}});
  expect(driver.commands.at(-1)).toStrictEqual({command:'volume',target:'per-app',delta:0.02});
  await volume.onDialDown({action:volumeDial,payload:{settings:hiddenVolume}});
  expect(driver.commands.at(-1).command).toBe('mute');
  await volume.render(volumeDial,{audioTarget:'per-app'});
  expect(volumeUpdates.at(-1).value).toBe('66%');
  for(const [setting,field] of [['showScope','scope'],['showTarget','targetName'],['showStatus','status'],['showVolume','value'],['showVolumeBar','indicator']]) {
    await volume.render(volumeDial,{audioTarget:'per-app',[setting]:false});
    const update=volumeUpdates.at(-1);
    if(field==='value') expect(update.value).toBe('');
    else if(field==='indicator') expect(update.indicator.enabled).toBe(false);
    else expect((await sharp(Buffer.from(update[field].split(',')[1],'base64')).ensureAlpha().raw().toBuffer()).every(value=>value===0)).toBeTruthy();
    if(field!=='value') expect(update.value, 'hiding another field must not hide the volume').not.toBe('');
    await volume.render(volumeDial,{audioTarget:'per-app'});
  }
  driver.audio=null;await volume.render(volumeDial,{audioTarget:"per-app"});
  expect(volumeText.slice(-3)).toStrictEqual(["アプリ別音量","対象なし","切断済み"]);
  expect(volumeUpdates.at(-1).value).toBe("--%");
  expect(volumeUpdates.at(-1).indicator.enabled).toBe(false);
  const beforeStaleVolume=volumeUpdates.length;
  await volume.render(volumeDial,{audioTarget:"another-app"},()=>false);
  expect(volumeUpdates.length, "outdated renders must not send feedback").toBe(beforeStaleVolume);
  expect(volumeLayouts.length, "ordinary feedback updates must preserve the layout").toBe(1);
  volume.onWillDisappear({action:volumeDial});
  expect(volume.scrolling.active).toBe(false);
  delete driver.audio;
  // Every basic key can hide its elements independently without changing its command target.
  const badge='data:image/png;base64,'+(await sharp({create:{width:28,height:28,channels:4,background:'magenta'}}).png().toBuffer()).toString('base64');
  const controlMedia={...a,app_id:'VeryLongMediaApplicationName.exe',title:'長い曲名を表示する基本操作のテスト',app_icon_data_url:badge,controls:{toggle:true,previous:true,next:true,stop:true}};
  driver.sessions=[controlMedia];driver.current=controlMedia;
  driver.audio={name:'長い音量操作対象アプリケーションの名前',volume:0.66,muted:true};
  const plain=async(image,rect)=>{
    let pixels=sharp(Buffer.from(image.split(',')[1],'base64'));
    if(rect) pixels=pixels.extract(rect);
    return (await pixels.ensureAlpha().raw().toBuffer()).every((value,index)=>value===[16,16,24,255][index%4]);
  };
  for(const name of ['PlayPause','Previous','Next','Stop','Mute','VolumeUp','VolumeDown']) {
    const visual=driver.instances.find(x=>x.constructor.name===name),isAudio=['Mute','VolumeUp','VolumeDown'].includes(name);
    const inputs=new Map(),frame=visual.scrolling.frame.bind(visual.scrolling);
    visual.scrolling.frame=(...args)=>{inputs.set(args[1],args[2]);return frame(...args);};
    let image;
    const instance={...key,id:`visibility-${name}`,async setImage(value){image=value;}};
    const configured={mediaTarget:'A',audioTarget:'per-app'};
    await visual.render(instance,configured);
    expect(!await plain(image)).toBeTruthy();
    await visual.render(instance,{...configured,scrollText:false});
    expect(visual.scrolling.active, `${name}: disabling text scrolling stops animation`).toBe(false);
    await visual.render(instance,configured);
    expect(visual.scrolling.active, `${name}: enabling text scrolling restores animation`).toBe(true);
    await visual.render(instance,{...configured,showControlIcon:false});
    expect(await plain(image,{left:36,top:4,width:72,height:72}), `${name}: operation icon`).toBeTruthy();
    await visual.render(instance,{...configured,showTarget:false});
    expect(inputs.get('target')).toBe('');
    expect(inputs.get('detail')).not.toBe('');
    if(isAudio) {
      await visual.render(instance,{...configured,showVolume:false});
      expect(inputs.get('detail')).toBe('ミュート');
      await visual.render(instance,{...configured,showStatus:false});
      expect(inputs.get('detail')).toBe('66%');
    } else {
      await visual.render(instance,{...configured,showTitle:false});
      expect(inputs.get('detail')).toBe('');
      expect(inputs.get('target')).not.toBe('');
      await visual.render(instance,{...configured,showAppIcon:false});
      expect(await plain(image,{left:108,top:4,width:28,height:28}), `${name}: application badge`).toBeTruthy();
    }
    const hidden={...configured,showControlIcon:false,showTarget:false,showTitle:false,showAppIcon:false,showVolume:false,showStatus:false,
      showPosition:false,showDuration:false,showProgress:false,showArtist:false,showArtwork:false};
    await visual.render(instance,hidden);
    expect(await plain(image), `${name}: hiding every element leaves a plain background`).toBeTruthy();
    expect(visual.scrolling.active, `${name}: hidden lines stop scrolling`).toBe(false);
    await visual.onKeyDown({action:instance,payload:{settings:hidden}});
    if(isAudio) expect(driver.commands.at(-1).target).toBe('per-app');
    else expect(driver.commands.at(-1).session_id).toBe('A');
    await visual.render(instance,configured);
    expect(!await plain(image), `${name}: restored elements must redraw`).toBeTruthy();
    visual.onWillDisappear({action:instance});
    visual.scrolling.frame=frame;
  }
  delete driver.audio;
  // A failed or pending display update must not redirect a press to another session.
  driver.sessions=[a,{...b,title:"New track"}];
  for(const name of ["PlayPause","NowPlayingDial"]) {
    const visual=driver.instances.find(x=>x.constructor.name===name);
    const dial=name==="NowPlayingDial";
    let fail=false, pending=null;
    const instance={id:`retry-${name}`,isKey:()=>!dial,isDial:()=>dial,
      async setImage(){await send();},async setTitle(){await send();},async setFeedback(){await send();},async showAlert(){alerts++;}};
    async function send(){if(fail) throw Error("Display disconnected");if(pending) await pending;}
    const press=()=>visual[dial?"onDialDown":"onKeyDown"]({action:instance,payload:{settings:{}}});
    const settle=()=>waitForDisplay(visual);
    visual.actions.push(instance);
    driver.current=a;
    await visual.onWillAppear({action:instance,payload:{settings:{}}});await settle();
    driver.current=driver.sessions[1];fail=true;
    visual.refresh();await settle();
    await press();expect(driver.commands.at(-1).session_id, `${name}: failed update`).toBe("A");
    fail=false;
    let release;pending=new Promise(resolve=>{release=resolve;});
    visual.refresh();await new Promise(resolve=>setTimeout(resolve,10));
    await press();expect(driver.commands.at(-1).session_id, `${name}: pending update`).toBe("A");
    release();await settle();
    await press();expect(driver.commands.at(-1).session_id, `${name}: successful retry`).toBe("B");
    visual.onWillDisappear({action:instance});
    visual.actions.splice(visual.actions.indexOf(instance),1);
  }
  // Audio targets and routing modes change only after their display succeeds.
  // Otherwise a settings edit could mute another app or send global keys while
  // the screen still identifies the previously selected target.
  const routingMedia={...a,playback_state:"paused",controls:{toggle:true,seek:true},
    timeline:{position_sec:50,start_sec:0,end_sec:100,min_seek_sec:0,max_seek_sec:100}};
  driver.current=routingMedia;driver.sessions=[routingMedia];
  driver.audioById={
    "old-app":{name:"Old app",volume:0.25,muted:false},
    "new-app":{name:"New app",volume:0.75,muted:false},
    master:{name:"System",volume:0.5,muted:false}
  };
  for(const name of ["Mute","VolumeUp","VolumeDown","VolumeDial","NowPlayingDial"]) {
    const visual=driver.instances.find(x=>x.constructor.name===name);
    const dial=name.endsWith("Dial"),nowPlaying=name==="NowPlayingDial";
    const oldSettings={audioTarget:"old-app",globalKeys:false,...(nowPlaying?{dialMode:"volume"}:{})};
    const newSettings={...oldSettings,audioTarget:"new-app"};
    let fail=false,pending,started;
    const instance={id:`routing-${name}`,isKey:()=>!dial,isDial:()=>dial,
      async setImage(){await send();},async setTitle(){await send();},
      async setFeedbackLayout(){await send();},async setFeedback(){await send();},async showAlert(){alerts++;}};
    async function send(){if(fail) throw Error("Display disconnected");if(pending) {started();await pending;}}
    const handlers=dial?(nowPlaying?["onDialRotate"]:["onDialRotate","onDialDown","onTouchTap"]):["onKeyDown"];
    const invoke=async settings=>{
      for(const handler of handlers) await visual[handler]({action:instance,payload:{settings,ticks:1,tapPos:[0,0],hold:false}});
    };
    const settle=()=>waitForDisplay(visual);
    const expectAudio=async(settings,target,stage)=>{
      const commands=driver.commands.length,keys=driver.mediaKeys.length;
      await invoke(settings);
      expect(driver.commands.length, `${name}: ${stage} sends one command per gesture`).toBe(commands+handlers.length);
      expect(driver.commands.slice(commands).every(command=>command.target===target), `${name}: ${stage} retains the displayed audio target`).toBeTruthy();
      expect(driver.mediaKeys.length, `${name}: ${stage} must not send global keys`).toBe(keys);
    };
    const expectUnavailable=async stage=>{
      const commands=driver.commands.length,keys=driver.mediaKeys.length,previousAlerts=alerts;
      await invoke({...newSettings,globalKeys:true});
      expect(driver.commands.length, `${name}: ${stage} has no displayed command target`).toBe(commands);
      expect(driver.mediaKeys.length, `${name}: ${stage} cannot bypass the display with global keys`).toBe(keys);
      expect(alerts, `${name}: ${stage} alerts for each rejected gesture`).toBe(previousAlerts+handlers.length);
    };
    await expectUnavailable("before the first frame");
    visual.actions.push(instance);
    await visual.onWillAppear({action:instance,payload:{settings:oldSettings}});await settle();
    await expectAudio(oldSettings,"old-app","initial display");
    fail=true;
    visual.onDidReceiveSettings({action:instance,payload:{settings:newSettings}});await settle();
    await expectAudio(newSettings,"old-app","failed update");
    fail=false;
    let release;
    const sending=new Promise(resolve=>{started=resolve;});
    pending=new Promise(resolve=>{release=resolve;});
    visual.refresh();await sending;
    await expectAudio(newSettings,"old-app","pending update");
    release();pending=undefined;await settle();
    await expectAudio(newSettings,"new-app","successful update");
    if(nowPlaying) {
      const seekSettings={...newSettings,dialMode:"seek"};
      fail=true;
      visual.onDidReceiveSettings({action:instance,payload:{settings:seekSettings}});await settle();
      await expectAudio(seekSettings,"new-app","failed switch to seeking");
      fail=false;visual.refresh();await settle();
      const beforeSeek=driver.commands.length;
      await invoke(newSettings);
      expect(driver.commands.slice(beforeSeek), "the displayed seek mode takes precedence over stale volume settings").toStrictEqual([{command:"seek",session_id:"A",position:55}]);
      fail=true;
      visual.onDidReceiveSettings({action:instance,payload:{settings:oldSettings}});await settle();
      await invoke(oldSettings);
      expect(driver.commands.at(-1), "a failed switch to volume keeps the displayed seek mode").toStrictEqual({command:"seek",session_id:"A",position:55});
    } else {
      const globalSettings={...newSettings,globalKeys:true};
      fail=true;
      visual.onDidReceiveSettings({action:instance,payload:{settings:globalSettings}});await settle();
      await expectAudio(globalSettings,"new-app","failed switch to global keys");
      fail=false;visual.refresh();await settle();
      const expectGlobal=async(settings,stage)=>{
        const commands=driver.commands.length,keys=driver.mediaKeys.length;
        await invoke(settings);
        expect(driver.commands.length, `${name}: ${stage} must retain global routing`).toBe(commands);
        expect(driver.mediaKeys.length, `${name}: ${stage} sends one global command per gesture`).toBe(keys+handlers.length);
      };
      await expectGlobal(oldSettings,"successful switch to global keys");
      fail=true;
      visual.onDidReceiveSettings({action:instance,payload:{settings:oldSettings}});await settle();
      await expectGlobal(oldSettings,"failed switch from global keys");
    }
    fail=false;visual.refresh();await settle();
    await expectAudio(oldSettings,"old-app","successful switch back");
    visual.onWillDisappear({action:instance});
    visual.actions.splice(visual.actions.indexOf(instance),1);
    await expectUnavailable("after disappearance");
  }
  // A title-clear failure does not undo an image that already reached the key.
  for(const name of ["Mute","PlayPause"]) {
    const visual=driver.instances.find(x=>x.constructor.name===name),isAudio=name==="Mute";
    let failTitle=false,images=0,imagesAtFirstTitleFailure;
    const instance={...key,id:`title-failure-${name}`,async setImage(){images++;},
      async setTitle(){
        if(failTitle) {
          imagesAtFirstTitleFailure??=images;
          throw Error("Title disconnected");
        }
      }};
    const first={audioTarget:"old-app",mediaTarget:"A"},second={audioTarget:"new-app",mediaTarget:"B"};
    const settle=()=>waitForDisplay(visual);
    driver.sessions=[routingMedia,{...b,title:"Replacement track"}];
    visual.actions.push(instance);
    await visual.onWillAppear({action:instance,payload:{settings:first}});await settle();
    const imagesBeforeUpdate=images;
    failTitle=true;
    visual.onDidReceiveSettings({action:instance,payload:{settings:second}});await settle();
    // The animation timer can retry after a title failure. Check the first failure's ordering.
    expect(imagesAtFirstTitleFailure>imagesBeforeUpdate, `${name}: the replacement image reached the key before the title failed`).toBeTruthy();
    const before=driver.commands.length;
    await visual.onKeyDown({action:instance,payload:{settings:second}});
    expect(driver.commands.length).toBe(before+1);
    expect(driver.commands.at(-1)[isAudio?"target":"session_id"], `${name}: commands follow the image despite title-clear failure`).toBe(isAudio?"new-app":"B");
    visual.onWillDisappear({action:instance});
    visual.actions.splice(visual.actions.indexOf(instance),1);
  }
  // Settings can change while a frame is already being sent. A successful send
  // still defines the visible target, unless that action appearance has ended.
  for(const name of ["PlayPause","Mute","VolumeDial","NowPlayingDial"]) {
    const visual=driver.instances.find(x=>x.constructor.name===name),dial=name.endsWith("Dial");
    const first={mediaTarget:"A",audioTarget:"old-app",dialMode:"volume",globalKeys:false};
    const second={...first,mediaTarget:"B",audioTarget:"new-app"};
    const third={...first,mediaTarget:"C",audioTarget:"master",dialMode:"seek",globalKeys:true};
    driver.sessions=[routingMedia,{...routingMedia,session_id:"B",title:"Second track"},{...routingMedia,session_id:"C",title:"Third track"}];
    let fail=false,pending,started,frames=0;
    async function send(){if(fail) throw Error("Display disconnected");if(pending) {started();await pending;}frames++;}
    const instance={id:`sending-settings-${name}`,isKey:()=>!dial,isDial:()=>dial,
      async setImage(){await send();},async setFeedback(){await send();},async setTitle(){},async setFeedbackLayout(){},async showAlert(){alerts++;}};
    const settle=()=>waitForDisplay(visual);
    const block=()=>{
      let release;
      const sending=new Promise(resolve=>{started=resolve;});
      pending=new Promise(resolve=>{release=resolve;});
      return {sending,release(){pending=undefined;release();}};
    };
    const invoke=async()=>{
      for(const handler of dial?["onDialDown","onDialRotate"]:["onKeyDown"])
        await visual[handler]({action:instance,payload:{settings:third,ticks:1}});
    };
    visual.actions.push(instance);
    await visual.onWillAppear({action:instance,payload:{settings:first}});await settle();
    const blocked=block();
    visual.onDidReceiveSettings({action:instance,payload:{settings:second}});await blocked.sending;
    visual.onDidReceiveSettings({action:instance,payload:{settings:third}});
    fail=true;blocked.release();await settle();
    expect(frames, `${name}: the second frame succeeded before the latest settings failed`).toBe(2);
    const commands=driver.commands.length,keys=driver.mediaKeys.length;
    await invoke();
    const targets=driver.commands.slice(commands).map(command=>command.target??command.session_id);
    expect(targets, `${name}: gestures follow the frame sent during a settings change`).toStrictEqual(name==="NowPlayingDial"?["B","new-app"]:name==="VolumeDial"?["new-app","new-app"]:[name==="Mute"?"new-app":"B"]);
    expect(driver.mediaKeys.length, `${name}: unsent settings cannot enable global keys`).toBe(keys);
    visual.onWillDisappear({action:instance});
    for(const reappear of [false,true]) {
      fail=false;
      await visual.onWillAppear({action:instance,payload:{settings:first}});await settle();
      const blocked=block();
      visual.onDidReceiveSettings({action:instance,payload:{settings:second}});await blocked.sending;
      visual.onWillDisappear({action:instance});
      if(reappear) await visual.onWillAppear({action:instance,payload:{settings:third}});
      fail=true;blocked.release();await settle();
      const commands=driver.commands.length,keys=driver.mediaKeys.length,previousAlerts=alerts;
      await invoke();
      expect(driver.commands.length, `${name}: a completed send cannot revive an ended appearance (${reappear})`).toBe(commands);
      expect(driver.mediaKeys.length, `${name}: an ended appearance cannot restore global routing (${reappear})`).toBe(keys);
      expect(alerts, `${name}: gestures without a current displayed frame are rejected (${reappear})`).toBe(previousAlerts+(dial?2:1));
      visual.onWillDisappear({action:instance});
    }
    visual.actions.splice(visual.actions.indexOf(instance),1);
  }
  // The visible seek step and progress hit area stay in sync with the screen.
  {
    const visual=driver.instances.find(x=>x.constructor.name==="NowPlayingDial");
    let fail=false,pending,started;
    const instance={id:"displayed-seek-settings",isKey:()=>false,isDial:()=>true,
      async setFeedback(){if(fail) throw Error("Display disconnected");if(pending) {started();await pending;}},async showAlert(){alerts++;}};
    const initial={seekStep:5,showProgress:true},updated={seekStep:10,showProgress:false};
    const settle=()=>waitForDisplay(visual);
    const expectOperations=async(step,progressVisible,stage)=>{
      const before=driver.commands.length;
      visual.seeking.clear(instance.id);
      await visual.onDialRotate({action:instance,payload:{settings:updated,ticks:1}});
      visual.seeking.clear(instance.id);
      await visual.onTouchTap({action:instance,payload:{settings:updated,tapPos:[100,90],hold:false}});
      expect(driver.commands.slice(before), `NowPlayingDial: ${stage} uses the displayed step and progress hit area`).toStrictEqual([
        {command:"seek",session_id:"A",position:50+step},
        progressVisible?{command:"seek",session_id:"A",position:50}:{command:"play-pause",session_id:"A"}
      ]);
    };
    driver.current=routingMedia;driver.sessions=[routingMedia];
    visual.actions.push(instance);
    await visual.onWillAppear({action:instance,payload:{settings:initial}});await settle();
    fail=true;
    visual.onDidReceiveSettings({action:instance,payload:{settings:updated}});await settle();
    await expectOperations(5,true,"failed update");
    fail=false;
    let release;
    const sending=new Promise(resolve=>{started=resolve;});
    pending=new Promise(resolve=>{release=resolve;});
    visual.refresh();await sending;
    await expectOperations(5,true,"pending update");
    release();pending=undefined;await settle();
    await expectOperations(10,false,"successful update");
    visual.onWillDisappear({action:instance});
    visual.actions.splice(visual.actions.indexOf(instance),1);
  }
  delete driver.audioById;
  const seeking=driver.instances.find(x=>x.constructor.name==="NowPlayingDial");
  // Host settings can lag behind two holds, an inspector edit, or a profile switch.
  {
    const writes=[],initial={seekStep:10},next={...initial,mediaTarget:"B"};
    let gate=Promise.withResolvers();
    const instance={id:"cycling",isKey:()=>false,isDial:()=>true,async setFeedback(){},async showAlert(){alerts++;},
      async setSettings(settings){writes.push(settings);await gate.promise;}};
    const hold=()=>seeking.onTouchTap({action:instance,payload:{settings:initial,tapPos:[100,30],hold:true}});
    const settle=()=>waitForDisplay(seeking);
    driver.current=a;driver.sessions=[a,b];
    seeking.actions.push(instance);
    await seeking.onWillAppear({action:instance,payload:{settings:initial}});await settle();
    const beforeAlerts=alerts,failed=hold(),retry=hold();
    await nextTurn();
    expect(writes, "only one save may be in flight for this dial").toStrictEqual([next]);
    await seeking.onDialDown({action:instance,payload:{settings:next}});
    expect(driver.commands.at(-1).session_id, "playback still follows the visible session during a save").toBe("A");
    gate.reject(Error("save failed"));
    gate=Promise.withResolvers();gate.resolve();
    await Promise.all([failed,retry]);await settle();
    expect(alerts).toBe(beforeAlerts+1);
    expect(writes, "a failed hold cannot skip a session or prevent retry").toStrictEqual([next,next]);
    expect(seeking.displayedSessions.get(instance.id)).toBe("B");

    gate=Promise.withResolvers();
    const pending=hold(),queued=hold();
    await nextTurn();
    seeking.onDidReceiveSettings({action:instance,payload:{settings:{mediaTarget:"A",seekStep:30}}});
    gate.resolve();await Promise.all([pending,queued]);await settle();
    expect(writes.length, "old holds must not overwrite a newer inspector edit").toBe(3);
    expect(seeking.displayedSessions.get(instance.id)).toBe("A");

    gate=Promise.withResolvers();
    const old=hold(),discarded=hold();
    await nextTurn();
    expect(writes.at(-1)).toStrictEqual({mediaTarget:"B",seekStep:30});
    seeking.onWillDisappear({action:instance});
    await seeking.onWillAppear({action:instance,payload:{settings:initial}});
    gate.resolve();await Promise.all([old,discarded]);await settle();
    expect(writes.length, "a queued hold belongs to the original appearance").toBe(4);
    expect(seeking.displayedSessions.get(instance.id)).toBe("A");
    seeking.onWillDisappear({action:instance});
    seeking.actions.splice(seeking.actions.indexOf(instance),1);
  }
  const seekMedia={...a,playback_rate:1,playback_state:"paused",controls:{toggle:true,seek:true,rate:true},timeline:{position_sec:50,start_sec:0,end_sec:100,min_seek_sec:0,max_seek_sec:100}};
  driver.sessions=[seekMedia,b];driver.current=seekMedia;
  const dial={async setFeedbackLayout(){},id:"seek-dial",isKey:()=>false,isDial:()=>true,async setFeedback(){},async showAlert(){alerts++;}};
  await seeking.render(dial,{});
  driver.current=b; // Auto selection changed since the last display.
  const rotate=(ticks,settings={})=>seeking.onDialRotate({action:dial,payload:{ticks,settings}});
  await rotate(1);expect(driver.commands.at(-1)).toStrictEqual({command:"seek",session_id:"A",position:55});
  await rotate(-2);expect(driver.commands.at(-1).position).toBe(45);
  await seeking.render(dial,{mediaTarget:"A",dialMode:"rate"});
  await rotate(-2);
  expect(driver.commands.at(-1)).toStrictEqual({command:"rate",session_id:"A",ticks:-2,step_hundredths:25});
  await seeking.render(dial,{mediaTarget:"A",dialMode:"rate",speedStep:0.5});
  await rotate(3,{speedStep:0.1});
  expect(driver.commands.at(-1)).toStrictEqual({command:"rate",session_id:"A",ticks:3,step_hundredths:50});
  await seeking.render(dial,{mediaTarget:"A",seekStep:10});
  await rotate(2,{seekStep:10});expect(driver.commands.at(-1).position).toBe(65);
  await seeking.render(dial,{mediaTarget:"A"});
  await rotate(100);expect(driver.commands.at(-1).position).toBe(100);
  await rotate(-100);expect(driver.commands.at(-1).position).toBe(0);
  // Taps use the displayed timeline, even if only a narrower interval is seekable.
  const windowedMedia={...seekMedia,timeline:{position_sec:120,start_sec:60,end_sec:180,min_seek_sec:90,max_seek_sec:170}};
  driver.sessions=[windowedMedia];driver.current=windowedMedia;
  await seeking.render(dial,{});
  const tap=async (x,y=90)=>{
    seeking.seeking.clear(dial.id);
    await seeking.onTouchTap({action:dial,payload:{settings:{},tapPos:[x,y],hold:false}});
  };
  await tap(100);expect(driver.commands.at(-1).position, 'the midpoint must match the displayed timeline').toBe(120);
  await tap(6);expect(driver.commands.at(-1).position, 'the start clamps to the seekable window').toBe(90);
  await tap(194);expect(driver.commands.at(-1).position, 'the end clamps to the seekable window').toBe(170);
  await tap(100,65);expect(driver.commands.at(-1).position, 'the top edge of the 35 px timeline area seeks').toBe(120);
  await tap(100,64);expect(driver.commands.at(-1).command, 'the region above the timeline toggles playback').toBe('play-pause');

  const shiftedMedia={...windowedMedia,timeline:{position_sec:155,start_sec:80,end_sec:200,min_seek_sec:100,max_seek_sec:190}};
  driver.sessions=[shiftedMedia];driver.current=shiftedMedia;
  await tap(100);expect(driver.commands.at(-1).position, 'a shifted timeline cannot change tap coordinates before redraw').toBe(120);
  await tap(6);expect(driver.commands.at(-1).position, 'a stale display still clamps to the current seekable window').toBe(100);
  await seeking.render(dial,{});
  await tap(100);expect(driver.commands.at(-1).position, 'the next displayed timeline supplies the new coordinates').toBe(140);

  const replacementMedia={...shiftedMedia,title:'Next track'};
  driver.sessions=[replacementMedia];driver.current=replacementMedia;
  const replacementCommands=driver.commands.length,replacementAlerts=alerts;
  await tap(100);
  expect(driver.commands.length, 'a tap cannot seek a replacement track before it is displayed').toBe(replacementCommands);
  expect(alerts).toBe(replacementAlerts+1);
  await seeking.render(dial,{});
  await tap(100);expect(driver.commands.at(-1).position).toBe(140);

  driver.current={...replacementMedia,timeline:{...replacementMedia.timeline,end_sec:null}};
  await seeking.render(dial,{});
  const unavailableTimelineCommands=driver.commands.length,unavailableTimelineAlerts=alerts;
  await tap(100);
  expect(driver.commands.length, 'an unavailable progress bar has no tap coordinate mapping').toBe(unavailableTimelineCommands);
  expect(alerts).toBe(unavailableTimelineAlerts+1);
  driver.sessions=[seekMedia,b];driver.current=seekMedia;
  await seeking.render(dial,{dialMode:"volume",audioTarget:"per-app"});
  await rotate(1,{dialMode:"volume",audioTarget:"per-app"});
  expect(driver.commands.at(-1)).toStrictEqual({command:"volume",target:"per-app",delta:0.02});
  await seeking.render(dial,{});
  const before=driver.commands.length,previousAlerts=alerts;
  driver.sessions=[b];await rotate(1);
  expect(driver.commands.length).toBe(before);expect(alerts).toBe(previousAlerts+1);
  driver.sessions=[{...seekMedia,controls:{toggle:true}}];await rotate(1);
  expect(driver.commands.length).toBe(before);expect(alerts).toBe(previousAlerts+2);
  driver.sessions=[seekMedia];driver.current=seekMedia;
  seeking.seeking.clear(dial.id);
  const seekStart=driver.commands.length;
  let releaseSeek;
  driver.command=()=>new Promise(resolve=>{releaseSeek=resolve;});
  const pendingRotation=rotate(1);
  const pendingTap=seeking.onTouchTap({action:dial,payload:{settings:{},tapPos:[156.4,90],hold:false}});
  const nextRotation=rotate(-1);
  expect(driver.commands.length, 'touch and rotation must share one in-flight command').toBe(seekStart+1);
  driver.command=undefined;releaseSeek();
  await Promise.all([pendingRotation,pendingTap,nextRotation]);
  expect(driver.commands.slice(seekStart).map(c=>c.position)).toStrictEqual([55,75]);
  // The track must still match when a delayed tap finally reaches the queue head.
  seeking.seeking.clear(dial.id);
  driver.command=()=>new Promise(resolve=>{releaseSeek=resolve;});
  const oldRotation=rotate(1);
  const oldTap=seeking.onTouchTap({action:dial,payload:{settings:{},tapPos:[100,90],hold:false}});
  const changedTrackAlerts=alerts,changedTrackCommands=driver.commands.length;
  driver.sessions=[{...seekMedia,title:'Changed while waiting'}];
  driver.command=undefined;releaseSeek();await Promise.all([oldRotation,oldTap]);
  expect(driver.commands.length, 'a queued tap cannot seek a different track').toBe(changedTrackCommands);
  expect(alerts).toBe(changedTrackAlerts+1);
  // Chrome targets can change within one document without any metadata change.
  const clientId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const chromeMedia={...seekMedia,source:'chrome',session_id:`chrome:${clientId}:1:0:document`,client_id:clientId,tab_id:1,frame_id:0,document_id:'document',
    browser_media:{target_id:'media-1'}};
  driver.sessions=[chromeMedia];driver.current=chromeMedia;driver.chromeCommands=[];
  await seeking.render(dial,{});
  await seeking.onDialDown({action:dial,payload:{settings:{}}});
  expect(driver.chromeCommands.at(-1)).toStrictEqual([1,0,'document','Track','play-pause',undefined,'media-1',clientId]);
  seeking.seeking.clear(dial.id);
  await playbackTime.render(timeKey,{});
  await press(playbackTime,timeKey);
  expect(driver.chromeCommands.at(-1)).toStrictEqual([1,0,'document','Track','rate-reset',undefined,'media-1',clientId]);
  await seeking.render(dial,{dialMode:"rate",speedStep:0.1});
  await rotate(2);
  expect(driver.chromeCommands.at(-1)).toStrictEqual([1,0,'document','Track','rate',{ticks:2,step_hundredths:10},'media-1',clientId]);
  await seeking.render(dial,{});
  let releaseChrome;
  driver.chromeCommand=()=>new Promise(resolve=>{releaseChrome=resolve;});
  const chromeRotation=rotate(1);
  const chromeTap=seeking.onTouchTap({action:dial,payload:{settings:{},tapPos:[100,90],hold:false}});
  const chromeAlerts=alerts,chromeCommands=driver.chromeCommands.length;
  driver.sessions=[{...chromeMedia,browser_media:{target_id:'media-2'}}];driver.current=driver.sessions[0];
  driver.chromeCommand=undefined;releaseChrome();await Promise.all([chromeRotation,chromeTap]);
  expect(driver.chromeCommands.length, 'queued seeks cannot adopt a replacement source target ID').toBe(chromeCommands);
  expect(alerts).toBe(chromeAlerts+1);
  await rotate(1);
  expect(driver.chromeCommands.at(-1)).toStrictEqual([1,0,'document','Track','seek',55,'media-2',clientId]);

  const pipMedia={...chromeMedia,browser_media:{target_id:'media-1',picture_in_picture:true}};
  driver.sessions=[pipMedia];driver.current=pipMedia;
  const pipFeedback={};
  const pipDial={...dial,id:'pip-dial',async setFeedback(value){Object.assign(pipFeedback,value);}};
  const savedSettings={dialPress:'toggle-pip',showStatus:false};
  await seeking.render(pipDial,savedSettings);
  expect(pipFeedback.status).toBe('PiP');
  await seeking.onDialDown({action:pipDial,payload:{settings:savedSettings}});
  expect(driver.chromeCommands.at(-1)).toStrictEqual([1,0,'document','Track','play-pause',undefined,'media-1',clientId]);
  delete driver.chromeCommands;
  const long={...a,title:"春夏秋冬東西南北朝昼夕夜一二三四五六七八九十",artist:"あいうえおかきくけこさしすせそ",playback_state:"playing"};
  driver.current=long;driver.sessions=[long];
  let clock=0;const images=[],titles=[],feedback=[],updates=[];
  const scrollKey={...key,id:"long-key",async setImage(value){images.push(value);},async setTitle(value){titles.push(value);}};
  const scrollDial={...dial,id:"long-dial",async setFeedback(value){updates.push(value);feedback.push({...feedback.at(-1),...value});}};
  for(const visual of [action,seeking]) {
    const frame=visual.scrolling.frame.bind(visual.scrolling);
    visual.scrolling.frame=(...args)=>frame(...args,clock);
  }
  await action.render(scrollKey,{});await seeking.render(scrollDial,{});
  expect(titles.at(-1)).toBe("");
  expect(images.at(-1)).toMatch(/^data:image\/png;base64,/);
  expect(feedback.at(-1).trackTitle).toMatch(/^data:image\/png;base64,/);
  const firstKey=images.at(-1),firstTitle=feedback.at(-1).trackTitle;
  clock=1534;await action.render(scrollKey,{});await seeking.render(scrollDial,{});
  expect(images.at(-1)).not.toBe(firstKey);expect(feedback.at(-1).trackTitle).not.toBe(firstTitle);
  expect(updates.at(-1).artwork, "text animation must not resend the artwork").toBe(undefined);
  await action.render(scrollKey,{scrollText:false});await seeking.render(scrollDial,{scrollText:false});
  expect(images.at(-1)).toBe(firstKey);expect(feedback.at(-1).trackTitle).toBe(firstTitle);
  expect(action.scrolling.active).toBe(false);expect(seeking.scrolling.active).toBe(false);
  const stoppedImages=images.length,stoppedUpdates=updates.length;
  clock=10000;await action.render(scrollKey,{scrollText:false});await seeking.render(scrollDial,{scrollText:false});
  expect(images.length).toBe(stoppedImages);expect(updates.length).toBe(stoppedUpdates);
  await action.render(scrollKey,{scrollText:true});await seeking.render(scrollDial,{scrollText:true});
  expect(action.scrolling.active).toBe(true);expect(seeking.scrolling.active).toBe(true);
  clock+=1534;await action.render(scrollKey,{scrollText:true});await seeking.render(scrollDial,{scrollText:true});
  expect(images.at(-1)).not.toBe(firstKey);expect(feedback.at(-1).trackTitle).not.toBe(firstTitle);
  await action.render(scrollKey,{});await seeking.render(scrollDial,{});
  const movingTitle=feedback.at(-1).trackTitle;
  driver.current={...long,playback_state:"paused"};
  await seeking.render(scrollDial,{});expect(feedback.at(-1).trackTitle).toBe(movingTitle);
  driver.current={...long,session_id:"different-session"};
  await action.render(scrollKey,{});await seeking.render(scrollDial,{});
  expect(images.at(-1)).toBe(firstKey);expect(feedback.at(-1).trackTitle).toBe(firstTitle);
  driver.current={...long,favicon_data_url:'favicon'};
  await seeking.render(scrollDial,{});expect(feedback.at(-1).appIcon).toBe('favicon');
  driver.current={...long,app_icon_data_url:'app'};
  await seeking.render(scrollDial,{});expect(feedback.at(-1).appIcon).toBe('app');
  driver.current=long;
  await seeking.render(scrollDial,{});expect(feedback.at(-1).appIcon).toMatch(/^data:image\/png;base64,/);
  expect(Object.keys(updates.at(-1)), 'clearing the badge must not resend unrelated fields').toStrictEqual(['appIcon']);
  const hiddenSettings=Object.fromEntries(['ControlIcon','Target','Title','Artist','Artwork','AppIcon','Status','Position','Duration','Progress','DialInfo'].map(field=>[`show${field}`,false]));
  driver.current={...long,playback_state:'paused',timeline:{position_sec:30,end_sec:120}};
  driver.sessions=[driver.current];
  const raw=async image=>sharp(Buffer.from(image.split(',')[1],'base64')).ensureAlpha().raw().toBuffer();
  const transparent=async image=>expect((await raw(image)).every(value=>value===0)).toBeTruthy();
  await action.render(scrollKey,hiddenSettings);await seeking.render(scrollDial,hiddenSettings);
  const blankKey=images.at(-1);
  expect((await raw(images.at(-1))).every((value,index)=>value===[16,16,24,255][index%4]), 'hiding every key element leaves only the plain background').toBeTruthy();
  for(const field of ['trackTitle','artist','artwork','appIcon']) await transparent(feedback.at(-1)[field]);
  for(const field of ['status','position','volume']) expect(feedback.at(-1)[field]).toBe('');
  expect(feedback.at(-1).indicator.enabled).toBe(false);
  expect(action.scrolling.active).toBe(false);expect(seeking.scrolling.active).toBe(false);
  const beforeHiddenProgress=updates.length;
  driver.current.timeline.position_sec=30.5;
  await seeking.render(scrollDial,hiddenSettings);
  expect(updates.length, "hidden progress must not send feedback on a new sample").toBe(beforeHiddenProgress);
  await seeking.onTouchTap({action:scrollDial,payload:{settings:hiddenSettings,tapPos:[100,90],hold:false}});
  expect(driver.commands.at(-1).command, 'a hidden progress bar must not keep an invisible seek target').toBe('play-pause');
  await seeking.render(scrollDial,{showPosition:false});
  expect(feedback.at(-1).position).toBe('2:00');
  expect(feedback.at(-1).status).toBe('Paused');
  expect(feedback.at(-1).indicator.enabled).toBe(true);
  expect(feedback.at(-1).indicator.value, "showing progress restores the latest position").toBe(30.5/120*100);
  expect(feedback.at(-1).volume).toBe('±5s');
  await seeking.render(scrollDial,{showDuration:false});expect(feedback.at(-1).position).toBe('0:30');
  await seeking.render(scrollDial,{});expect(feedback.at(-1).position).toBe('0:30 / 2:00');
  const beforeFraction=updates.length;
  driver.current.timeline.position_sec=30.51;
  expect((await seeking.render(scrollDial,{})).sent, "a fraction of a bar pixel needs no feedback").toBe(false);
  expect(updates.length).toBe(beforeFraction);
  driver.current.timeline.position_sec=30;
  expect((await seeking.render(scrollDial,{})).sent).toBe(true);
  expect(updates.at(-1)).toStrictEqual({indicator:{value:25,enabled:true}});
  for(const [setting,field,expected] of [['showStatus','status',''],['showDialInfo','volume',''],['showArtwork','artwork',null],['showAppIcon','appIcon',null]]) {
    await seeking.render(scrollDial,{[setting]:false});
    if(expected===null) await transparent(feedback.at(-1)[field]);else expect(feedback.at(-1)[field]).toBe(expected);
    expect(feedback.at(-1).position, 'unrelated time fields remain visible').toBe('0:30 / 2:00');
  }
  await action.render(scrollKey,{});await seeking.render(scrollDial,{});
  expect(images.at(-1), 'restoring key settings must redraw its text').not.toBe(blankKey);
  expect(action.scrolling.active).toBe(true);expect(seeking.scrolling.active).toBe(true);
  // Image work may finish after a page/profile switch removes an action.
  for(const name of ['PlayPause','NowPlayingDial']) {
    const visual=driver.instances.find(x=>x.constructor.name===name);
    const originalActions=visual.actions;
    const isDial=name==='NowPlayingDial';
    const sent=[];
    const hidden={async setFeedbackLayout(){},id:`hidden-${name}`,isKey:()=>!isDial,isDial:()=>isDial,
      async setImage(value){sent.push(value);},async setTitle(){},async setFeedback(value){sent.push(value);},async showAlert(){alerts++;}};
    visual.actions=[hidden];
    let releaseArtwork,startedArtwork;
    const artworkStarted=new Promise(resolve=>{startedArtwork=resolve;});
    driver.artwork=()=>{driver.artwork=undefined;startedArtwork();return new Promise(resolve=>{releaseArtwork=resolve;});};
    driver.current=long;driver.sessions=[long];
    await visual.onWillAppear({action:hidden,payload:{settings:{}}});
    await artworkStarted;
    visual.onWillDisappear({action:hidden});
    releaseArtwork();
    await waitForDisplay(visual);
    expect(sent.length, `${name}: disappearing actions must not receive late images`).toBe(0);
    expect(visual.displayedSessions.has(hidden.id), `${name}: late renders must not restore a removed target`).toBe(false);
    expect(visual.scrolling.instances.has(hidden.id), `${name}: late renders must not restart hidden text animations`).toBe(false);
    // The SDK action list can briefly still contain a disappearing action.
    visual.refresh();
    await waitForDisplay(visual);
    expect(sent.length, `${name}: refresh must skip a disappearing action`).toBe(0);
    await visual.onWillAppear({action:hidden,payload:{settings:{}}});
    await waitForDisplay(visual);
    expect(sent.length, `${name}: reappearing actions must receive a fresh image`).toBe(1);
    expect(visual.displayedSessions.get(hidden.id)).toBe('A');
    const nextArtworkStarted=new Promise(resolve=>{startedArtwork=resolve;});
    driver.artwork=()=>{driver.artwork=undefined;startedArtwork();return new Promise(resolve=>{releaseArtwork=resolve;});};
    visual.refresh();await nextArtworkStarted;
    visual.onWillDisappear({action:hidden});
    const replacement={...long,session_id:'B',title:'Replacement track'};
    driver.current=replacement;driver.sessions=[long,replacement];
    await visual.onWillAppear({action:hidden,payload:{settings:{mediaTarget:'B'}}});
    releaseArtwork();
    await waitForDisplay(visual);
    expect(sent.length, `${name}: reusing the same action ID must discard its previous render`).toBe(2);
    expect(visual.displayedSessions.get(hidden.id)).toBe('B');
    const settingsArtworkStarted=new Promise(resolve=>{startedArtwork=resolve;});
    driver.artwork=()=>{driver.artwork=undefined;startedArtwork();return new Promise(resolve=>{releaseArtwork=resolve;});};
    visual.refresh();await settingsArtworkStarted;
    visual.onDidReceiveSettings({action:hidden,payload:{settings:{...hiddenSettings,mediaTarget:'B'}}});
    releaseArtwork();
    await waitForDisplay(visual);
    expect(sent.length, `${name}: settings changed during rendering must discard the earlier frame`).toBe(3);
    if(isDial) {
      expect(sent.at(-1).status).toBe('');expect(sent.at(-1).position).toBe('');
      expect(sent.at(-1).indicator.enabled).toBe(false);
    } else expect((await raw(sent.at(-1))).every((value,index)=>value===[16,16,24,255][index%4])).toBeTruthy();
    visual.onWillDisappear({action:hidden});
    visual.actions=originalActions;
  }
  // A Chrome tab can change tracks while a previous cover is being resized.
  for(const name of ['PlayPause','NowPlayingDial']) {
    const visual=driver.instances.find(x=>x.constructor.name===name);
    const isDial=name==='NowPlayingDial',sent=[],started=Promise.withResolvers(),gate=Promise.withResolvers();
    const instance={id:'track-change-'+name,isKey:()=>!isDial,isDial:()=>isDial,
      async setImage(image){sent.push(image);},async setTitle(){},async setFeedback(value){sent.push(value);}};
    const chrome={source:'chrome',session_id:'chrome:1:0:doc',title:'Old',browser_media:{target_id:'first'}};
    driver.current=chrome;
    driver.artwork=()=>{driver.artwork=undefined;started.resolve();return gate.promise;};
    visual.onWillAppear({action:instance,payload:{settings:{}}});
    await started.promise;
    driver.current={...chrome,title:'Latest',browser_media:{target_id:'second'}};
    visual.refresh();
    gate.resolve();
    await waitForDisplay(visual);
    expect(sent.length, `${name}: a superseded cover must not put the old title on screen`).toBe(1);
    expect(visual.displayedSessions.get(instance.id)).toBe(chrome.session_id);
    visual.onWillDisappear({action:instance});
  }
  // Automatic selection can switch players while the key label is being drawn.
  for(const visual of [forward,backward]) {
    const sent=[],instance={...key,id:'switch-'+visual.constructor.name,async setImage(image){sent.push(image);}};
    const previous={...timed,app_id:'Previous.exe'};
    const latest={...timed,session_id:'B',app_id:'Latest.exe'};
    driver.sessions=[previous,latest];driver.current=previous;
    visual.onWillAppear({action:instance,payload:{settings:{}}});
    await Promise.resolve(); // The first render has started and is awaiting its text.
    driver.current=latest;
    visual.refresh();
    await waitForDisplay(visual);
    expect(sent.length, 'a superseded player must never flash on a seek key').toBe(1);
    const beforePress=driver.commands.length;
    await press(visual,instance);
    expect(driver.commands.length).toBe(beforePress+1);
    expect(driver.commands.at(-1).session_id).toBe('B');
    visual.onWillDisappear({action:instance});
  }
  // Burst notifications must coalesce and retain the latest settings. Exercise
  // the real refresh loop without the cost of font/artwork rendering.
  const originalRender=volume.render,originalActions=volume.actions;
  const rendered=[];
  const throttled={...volumeDial,id:'throttled-volume'};
  volume.actions=[throttled];
  volume.render=async (_action,settings)=>{rendered.push({at:performance.now(),settings});};
  await volume.onWillAppear({action:throttled,payload:{settings:{audioTarget:'first'}}});
  await waitForDisplay(volume);
  volume.refresh();
  for(let i=0;i<30;i++) volume.onDidReceiveSettings({action:throttled,payload:{settings:{audioTarget:`latest-${i}`}}});
  await waitForDisplay(volume);
  expect(rendered.length>=2&&rendered.length<=3, 'a burst is collected while rendering and does not produce a frame per notification').toBeTruthy();
  expect(rendered.at(-1).settings.audioTarget).toBe('latest-29');
  for(let i=1;i<rendered.length;i++) expect(rendered[i].at-rendered[i-1].at>=100, 'all render triggers share the 10 Hz limit').toBeTruthy();
  const beforeDisappear=rendered.length;
  volume.refresh();volume.onWillDisappear({action:throttled});
  await waitForDisplay(volume);
  expect(rendered.length, 'a hidden action must not render after waiting').toBe(beforeDisappear);
  volume.render=originalRender;volume.actions=originalActions;

  // Losing a media session clears any scrolling artist animation, empty session IDs
  // become "unavailable", alive includes icueIntegration, and pending options block pushes.
  for(const id of [...basic.scrolling.instances.keys()]) basic.scrolling.clear(id);
  const artistMedia={...a,artist:'Very long scrolling artist name that exceeds button width'};
  driver.sessions=[artistMedia];driver.current=artistMedia;
  const playKey={...key,id:'play-artist-leak'};
  await basic.render(playKey,{showTitle:false});
  expect(basic.scrolling.active).toBe(true);
  driver.sessions=[];driver.current=null;
  await basic.render(playKey,{showTitle:false});
  expect(basic.scrolling.active, 'losing the session stops artist scrolling').toBe(false);
  expect(basic.displayedSessions.get(playKey.id)).toBe('unavailable');
  driver.sessions=[{...a,session_id:''}];driver.current=driver.sessions[0];
  await basic.render(playKey,{showTitle:false});
  expect(basic.displayedSessions.get(playKey.id), 'empty session_id must not be stored as selected').toBe('unavailable');
  basic.onWillDisappear({action:playKey});

  driver.inspectorAction=currentInspector;
  driver.inspectorReplies.length=0;
  driver.onSendToPlugin({action:currentInspector,payload:{request:'options',settingsRevision:9}});await nextTurn();
  driver.onSendToPlugin({action:currentInspector,payload:{request:'alive'}});await nextTurn();
  expect(driver.inspectorReplies.at(-1).icueIntegration.state).toBe('running');
  expect(driver.inspectorReplies.at(-1).optionsRequired, 'the inspector is already subscribed').toBe(undefined);

  let releasePendingOptions,failPendingOptions;
  const pendingInspector={id:currentInspector.id,getSettings:()=>new Promise((resolve,reject)=>{
    releasePendingOptions=resolve;failPendingOptions=reject;
  })};
  driver.inspectorAction=pendingInspector;
  driver.inspectorReplies.length=0;
  driver.onSendToPlugin({action:pendingInspector,payload:{request:'options',settingsRevision:10}});
  driver.sessions=[b];
  driver.onStateChanged();await nextTurn();
  expect(driver.inspectorReplies.length, 'optionsChanged must wait while options getSettings is in flight').toBe(0);
  releasePendingOptions({mediaTarget:'A'});await nextTurn();
  expect(driver.inspectorReplies.length).toBe(1);
  expect(driver.inspectorReplies[0].settingsRevision).toBe(10);
  expect(driver.inspectorReplies[0].sessions.map(item=>item.id)).toStrictEqual(['B']);

  driver.inspectorReplies.length=0;
  driver.onSendToPlugin({action:pendingInspector,payload:{request:'options',settingsRevision:11}});
  driver.sessions=[a,b];
  driver.onStateChanged();await nextTurn();
  expect(driver.inspectorReplies.length).toBe(0);
  failPendingOptions(new Error('settings read failed'));await nextTurn();
  expect(driver.inspectorReplies.length).toBe(1);
  expect(driver.inspectorReplies[0].response).toBe('optionsChanged');
  expect(driver.inspectorReplies[0].sessions.map(item=>item.id)).toStrictEqual(['A','B']);

  delete globalThis.__mediaTest;
});
