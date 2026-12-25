const {t,setLanguage,localizePage}=MediaI18n;
setLanguage(globalThis.navigator?.language??"en");
localizePage(document);
let socket,context,action,settings={},sessions=[],audioTargets=[],settingsRevision=0;
let mediaOptionsLoaded=false,audioOptionsLoaded=false;
const media=document.getElementById("media"),audio=document.getElementById("audio"),global=document.getElementById("global"),details=document.getElementById("details");
const speedSteps=[0.05,0.1,0.2,0.25,0.5,1];
const speedStep=document.getElementById("speed-step");
const speedKey=document.getElementById("speed-key");
const dialMode=document.getElementById("dial-mode"),seekStep=document.getElementById("seek-step"),scrollText=document.getElementById("scroll-text");
const displaySettings=[
  ["show-title","showTitle"],["show-artist","showArtist"],["show-artwork","showArtwork"],
  ["show-app-icon","showAppIcon"],["show-status","showStatus"],["show-position","showPosition"],
  ["show-duration","showDuration"],["show-progress","showProgress"],["show-dial-info","showDialInfo"],
  ["show-control-icon","showControlIcon"],["show-target","showTarget"],["show-scope","showScope"],
  ["show-volume","showVolume"],["show-volume-bar","showVolumeBar"],
  ["show-pip","showPiP"],["show-seek-amount","showSeekAmount"],["show-time-labels","showTimeLabels"],["show-playback-rate","showPlaybackRate"]
].map(([id,key])=>[document.getElementById(id),key]);
const displayRows={showTitle:"title-setting",showArtist:"artist-setting",showArtwork:"artwork-setting",showAppIcon:"app-icon-setting",showStatus:"status-setting",showControlIcon:"control-icon-setting",showTarget:"target-setting",showScope:"scope-setting",showVolume:"volume-setting",showVolumeBar:"volume-bar-setting",showPosition:"dial-display-settings",showDuration:"dial-display-settings",showProgress:"dial-display-settings",showDialInfo:"dial-info-setting",showPiP:"pip-setting",showSeekAmount:"seek-amount-setting",showTimeLabels:"time-labels-setting",showPlaybackRate:"playback-rate-setting"};
const showAll=document.getElementById("show-all"),hideAll=document.getElementById("hide-all");
function applicableDisplaySettings(){return displaySettings.filter(([,key])=>!document.getElementById(displayRows[key]).hidden);}
function updateDisplaySummary(){
  if(!action) return;
  const applicable=applicableDisplaySettings(),visible=applicable.filter(([,key])=>settings[key]!==false).length;
  document.getElementById("display-summary").textContent=t("settings.display.count",{visible,total:applicable.length});
  showAll.disabled=socket?.readyState!==WebSocket.OPEN||visible===applicable.length;
  hideAll.disabled=socket?.readyState!==WebSocket.OPEN||visible===0;
}
const actionLabels={"play-pause":"settings.action.playPause","playback-time":"settings.action.playbackTime","seek-forward":"settings.action.seekForward","seek-backward":"settings.action.seekBackward",previous:"settings.action.previous",next:"settings.action.next",stop:"settings.action.stop",mute:"settings.action.mute","volume-up":"settings.action.volumeUp","volume-down":"settings.action.volumeDown","volume-dial":"settings.action.volumeDial","now-playing-dial":"settings.action.nowPlayingDial"};
const registerChrome=document.getElementById("register-chrome"),chromeStatus=document.getElementById("chrome-registration-status");
const registrationForm=document.getElementById("chrome-registration-form"),extensionIdInput=document.getElementById("chrome-extension-id");
const bridgeControls=typeof __INCLUDE_ICUE__==="undefined"||__INCLUDE_ICUE__?setupIcueControls():undefined;
function setupIcueControls(){
  const checkbox=document.getElementById("icue-enabled"),status=document.getElementById("icue-status");
  let integration=null,requestId=null,timeout,feedback="";
  function update(){
    checkbox.checked=integration?.enabled===true;
    checkbox.disabled=socket?.readyState!==WebSocket.OPEN||!integration?.ready||requestId!==null||!lastOptionsAt||Date.now()-lastOptionsAt>6000;
    const keys={loading:"settings.icue.loading",disabled:"settings.icue.disabled",starting:"settings.icue.starting",running:"settings.icue.running",error:"settings.icue.error"};
    const message=requestId!==null?t("settings.icue.saving"):feedback||t(keys[integration?.state]??"settings.icue.loading");
    if(status.textContent!==message) status.textContent=message;
  }
  function receive(value,message=""){
    if(value&&typeof value.enabled==="boolean"&&typeof value.ready==="boolean"&&["loading","disabled","starting","running","error"].includes(value.state)) {integration=value;feedback=message;}
    update();
  }
  checkbox.addEventListener("change",()=>{
    if(checkbox.disabled) {update();return;}
    const enabled=checkbox.checked;
    requestId=crypto.randomUUID();feedback="";update();
    send("sendToPlugin",{request:"setIcueIntegration",requestId,enabled});
    timeout=setTimeout(()=>{
      requestId=null;feedback=t("settings.icue.unconfirmed");integration=null;
      update();requestOptions();
    },12000);
  });
  return {update,
    handle(payload){
      if(payload.response==="icueIntegration") {
        if(requestId!==null&&payload.requestId===requestId) {
          requestId=null;clearTimeout(timeout);
          receive(payload.icueIntegration,payload.failed?t("settings.icue.saveFailed"):"");
        }
        return true;
      }
      return false;
    },
    receiveOptions(payload){if(payload.icueIntegration!==undefined) receive(payload.icueIntegration);},
    reset(){clearTimeout(timeout);requestId=null;integration=null;feedback="";}
  };
}
let registrationRequestId=null,registrationTimeout;
const chromeEnabled=document.getElementById("chrome-enabled"),chromeIntegrationStatus=document.getElementById("chrome-integration-status");
let chromeIntegration=null,chromeRequestId=null,chromeTimeout,chromeFeedback="",extensionIdEdited=false;
let chromeConnection={state:"checking"};
let lastOptionsAt=0,pushOptions=false,lastProbeAt=0;
function updateRegistrationControls(){
  const busy=registrationRequestId!==null||chromeRequestId!==null;
  registerChrome.disabled=socket?.readyState!==WebSocket.OPEN||busy;
  extensionIdInput.readOnly=busy;
  chromeEnabled.checked=chromeIntegration?.enabled===true;
  chromeEnabled.disabled=socket?.readyState!==WebSocket.OPEN||!chromeIntegration?.ready||busy||!lastOptionsAt||Date.now()-lastOptionsAt>6000;
  const keys={loading:"settings.chrome.loading",disabled:"settings.chrome.disabled",starting:"settings.chrome.starting",running:"settings.chrome.running",error:"settings.chrome.error"};
  const message=chromeRequestId!==null?t("settings.chrome.saving"):chromeFeedback||t(keys[chromeIntegration?.state]??"settings.chrome.loading");
  if(chromeIntegrationStatus.textContent!==message) chromeIntegrationStatus.textContent=message;
}
function receiveChromeIntegration(value,feedback=""){
  if(value&&typeof value.enabled==="boolean"&&typeof value.ready==="boolean"&&["loading","disabled","starting","running","error"].includes(value.state)) {
    chromeIntegration=value;chromeFeedback=feedback;
    // A push refresh must never replace an ID being typed or supplied by a deep link.
    if(!extensionIdEdited&&!extensionIdInput.value&&typeof value.extensionId==="string"&&/^[a-p]{32}$/.test(value.extensionId)) extensionIdInput.value=value.extensionId;
  }
  updateRegistrationControls();showChromeConnection(chromeConnection);
}
function showChromeConnection(connection){
  chromeConnection=connection;
  const state=chromeIntegration?.ready&&chromeIntegration.enabled===false?"disabled":connection?.state??"checking";
  const connected=state==="connected";
  const title=state==="disabled"?t("chrome.disabled"):connected?t("chrome.connected"):state==="unavailable"?t("chrome.connection.unavailable"):state==="disconnected"?t("chrome.disconnected"):t("chrome.checking.connection");
  const detail=state==="disabled"?t("settings.chrome.disabled"):connected?(connection.sessions>0?t("receiving.media.sessions",{count:connection.sessions}) :t("chrome.connection.idle"))
    :state==="unavailable"?t("chrome.connection.unavailableHelp")
    :state==="disconnected"?t("chrome.connection.disconnectedHelp")
    :t("waiting.for.the.plugin.to.respond");
  document.getElementById("chrome-connection").dataset.state=state;
  document.getElementById("chrome-setup-link").hidden=false;
  // Do not repeatedly announce an unchanged status during polling.
  for(const [id,value] of [["chrome-connection-title",title],["chrome-connection-detail",detail]]) {
    const element=document.getElementById(id);if(element.textContent!==value) element.textContent=value;
  }
}
function setSettingsDisabled(disabled){
  for(const element of [media,audio,global,dialMode,speedKey,speedStep,seekStep,scrollText,...displaySettings.map(([element])=>element)]) element.disabled=disabled;
  updateDisplaySummary();
  bridgeControls?.update();
}
setSettingsDisabled(true);
function send(event,payload){if(socket?.readyState===WebSocket.OPEN) socket.send(JSON.stringify({event,context,action,payload}));}
function requestOptions(){send("sendToPlugin",{request:"options",settingsRevision});}
function populate(select,items,current,defaultValue,defaultLabel){
  const options=[{id:defaultValue,label:defaultLabel},...items.filter(item=>item.id!==defaultValue)];
  if(current!==defaultValue&&!items.some(x=>x.id===current)) options.push({id:current,label:t("disconnected.please.reselect.the.target")});
  populateOptions(select,options,current);
}
function populateOptions(select,options,current){
  // Preserve the open selection and keyboard navigation during the one-second refresh.
  const unchanged=select.children.length===options.length&&options.every((item,index)=>{
    const option=select.children[index];return option.value===item.id&&option.textContent===item.label;
  });
  if(!unchanged){
    select.replaceChildren();
    for(const item of options){const option=document.createElement("option");option.value=item.id;option.textContent=item.label;select.append(option);}
  }
  if(select.value!==current) select.value=current;
}
function show(){
  const name=action?.split(".").at(-1);
  document.getElementById("action-heading").textContent=t(actionLabels[name]??"settings.subtitle");
  populate(media,sessions,settings.mediaTarget??"auto","auto",t("settings.target.automatic"));
  populate(audio,audioTargets,settings.audioTarget??"master","master",t("settings.target.system"));
  global.checked=settings.globalKeys===true;
  scrollText.checked=settings.scrollText!==false;
  dialMode.value=["volume","rate"].includes(settings.dialMode)?settings.dialMode:"seek";
  const step=typeof settings.seekStep==="number"&&Number.isFinite(settings.seekStep)&&settings.seekStep>=1&&settings.seekStep<=60?settings.seekStep:5;
  const steps=[1,5,10,30,60];
  if(!steps.includes(step)) steps.push(step);
  populateOptions(seekStep,steps.sort((a,b)=>a-b).map(value=>({id:String(value),label:t("time.seconds",{seconds:value})})),String(step));
  const isDial=name==="now-playing-dial";
  const isTimeline=name==="playback-time";
  const isSeek=name==="seek-forward"||name==="seek-backward";
  const isSpeedKey=isSeek&&settings.speedKey===true;
  if(isSeek) populateOptions(speedKey,[
    {id:"seek",label:t(actionLabels[name])},
    {id:"adjust",label:t(name==="seek-forward"?"settings.speedUp":"settings.speedDown")}
  ],isSpeedKey?"adjust":"seek");
  const increment=speedSteps.includes(settings.speedStep)?settings.speedStep:0.25;
  document.getElementById("speed-settings").hidden=!(isSpeedKey||(isDial&&dialMode.value==="rate"));
  document.getElementById("speed-step-label").textContent=t(isSeek?"settings.speedStep.key":"settings.speedStep.dial");
  populateOptions(speedStep,speedSteps.map(value=>({id:String(value),label:value+"×"})),String(increment));
  document.getElementById("speed-key-setting").hidden=!isSeek;
  document.getElementById("seek-amount-label").textContent=t(isSpeedKey?"playback.speed":"settings.display.seekAmount");
  const isVolume=["mute","volume-up","volume-down","volume-dial"].includes(name);
  const isVolumeDial=name==="volume-dial";
  const hasGlobalKeys=!isDial&&!isTimeline&&!isSeek;
  const globalMode=hasGlobalKeys&&settings.globalKeys===true;
  const showPlaybackDetails=name==="play-pause"&&!globalMode;
  document.getElementById("dial-settings").hidden=!isDial&&!isSeek;
  document.getElementById("dial-mode-settings").hidden=!isDial;
  document.getElementById("dial-heading").textContent=t(isSeek?"settings.seek":"settings.dial");
  document.getElementById("seek-step-label").textContent=t(isSeek?"seconds.per.key.press":"seconds.per.dial.tick");
  document.getElementById("media-settings").hidden=globalMode||isVolume;
  document.getElementById("audio-settings").hidden=globalMode||(!isVolume&&!isDial);
  document.getElementById("media-label").textContent=t(isTimeline?"settings.timeline.target":"display.and.playback.target");
  document.getElementById("target-note").textContent=globalMode?
    isVolume?t("target.globalVolume.help"):t("target.globalPlayback.help"):
    isVolume?t("target.volume.help"):
    isDial?t("target.independent.help"):
    isTimeline?t("settings.timeline.targetHelp"):
    isSpeedKey?t("settings.speedKeyHelp",{step:increment}):isSeek?t("settings.seek.targetHelp"):t("target.playback.help");
  const mediaMissing=mediaOptionsLoaded&&media.value!=="auto"&&!sessions.some(item=>item.id===media.value);
  const audioMissing=audioOptionsLoaded&&audio.value!=="master"&&!audioTargets.some(item=>item.id===audio.value);
  media.dataset.state=mediaMissing?"missing":"available";
  audio.dataset.state=audioMissing?"missing":"available";
  const targetMissing=(!document.getElementById("media-settings").hidden&&mediaMissing)||(!document.getElementById("audio-settings").hidden&&audioMissing);
  const targetWarning=document.getElementById("target-warning");
  targetWarning.hidden=!targetMissing;
  const warning=targetMissing?t("settings.target.missing"):"";
  if(targetWarning.textContent!==warning) targetWarning.textContent=warning;
  document.getElementById("now-playing-help").hidden=!isDial;
  document.getElementById("now-playing-help").textContent=isDial?
    (dialMode.value==="rate"?t("settings.dial.rateHelp",{step:increment}):dialMode.value==="volume"?t("settings.dial.volumeHelp"):t("settings.dial.seekHelp",{seconds:step}))
    +" "+t("settings.dial.playbackHelp")
    +(settings.showProgress!==false?" "+t("settings.dial.tapHelp"):""):"";
  document.getElementById("global-settings").hidden=!hasGlobalKeys;
  document.getElementById("display-settings").hidden=false;
  for(const [id,visible] of [
    ["control-icon-setting",!isDial&&!isVolumeDial&&!isTimeline],["scope-setting",isVolumeDial],
    ["target-setting",!isDial&&!isTimeline],["title-setting",!isSeek&&!isTimeline&&!isVolume],
    ["artist-setting",isDial||showPlaybackDetails],["artwork-setting",isDial||showPlaybackDetails],
    ["app-icon-setting",!isSeek&&!isTimeline&&!isVolume&&!globalMode],
    ["volume-setting",isVolume],["status-setting",isDial||isVolume],
    ["pip-setting",!isVolume&&!isTimeline&&!isSeek&&!globalMode],
    ["seek-amount-setting",isSeek],["time-labels-setting",isTimeline],["playback-rate-setting",isTimeline],
    ["volume-bar-setting",isVolumeDial],["control-display-note",!isDial&&!isTimeline]
  ]) document.getElementById(id).hidden=!visible;
  document.getElementById("title-label").textContent=globalMode?t("target.description"):t("track.title");
  document.getElementById("status-label").textContent=isDial?t("playback.status"):isVolumeDial?t("mute.status.control.hint"):t("mute.status");
  document.getElementById("dial-display-settings").hidden=!isDial&&!isTimeline;
  document.getElementById("dial-info-setting").hidden=!isDial;
  document.getElementById("scrolling-settings").hidden=isTimeline;
  for(const [element,key] of displaySettings) element.checked=settings[key]!==false;
  document.getElementById("progress-display-note").hidden=!isDial||settings.showProgress!==false;
  document.getElementById("seek-settings").hidden=isSeek?isSpeedKey:dialMode.value!=="seek";
  details.textContent=sessions.find(s=>s.id===media.value)?.details??t("metadata.selection.help");
  updateDisplaySummary();
  document.getElementById("action-settings").hidden=false;
}
window.connectElgatoStreamDeckSocket=(port,uuid,registerEvent,_info,actionInfo)=>{
  setLanguage(JSON.parse(_info).application?.language??globalThis.navigator?.language??"en");localizePage(document);
  const info=JSON.parse(actionInfo);context=uuid;action=info.action;settings=info.payload.settings??{};
  document.getElementById("global-settings").open=settings.globalKeys===true;
  show();
  socket=new WebSocket(`ws://127.0.0.1:${port}`);
  socket.onopen=()=>{pushOptions=false;lastProbeAt=0;socket.send(JSON.stringify({event:registerEvent,uuid}));setSettingsDisabled(false);updateRegistrationControls();lastOptionsAt=Date.now();document.getElementById("status").textContent="";requestOptions();};
  socket.onmessage=event=>{
    let msg;
    try {msg=JSON.parse(event.data);} catch {return;}
    if(!msg||typeof msg!=="object") return;
    if(msg.event==="didReceiveSettings"){settingsRevision++;settings=msg.payload.settings??{};show();if(pushOptions) send("sendToPlugin",{request:"watch",settingsRevision});}
    if(msg.event==="sendToPropertyInspector"){
      const isLiveSetup=msg.payload.response==="chromeSetup";
      const setupId=isLiveSetup?msg.payload.extensionId:!msg.payload.response?msg.payload.chromeSetupExtensionId:undefined;
      if(typeof setupId==="string"&&/^[a-p]{32}$/.test(setupId)&&registrationRequestId===null&&(isLiveSetup||!extensionIdEdited)) {
        extensionIdInput.value=setupId;extensionIdEdited=true;clearRegistrationValidation();
        document.getElementById("chrome-setup").open=true;extensionIdInput.focus();
      }
      if(msg.payload.response==="chromeSetup") return;
      if(msg.payload.response==="chromeIntegration") {
        if(chromeRequestId===null||msg.payload.requestId!==chromeRequestId) return;
        chromeRequestId=null;clearTimeout(chromeTimeout);
        lastOptionsAt=Date.now();
        if(msg.payload.chromeConnection) chromeConnection=msg.payload.chromeConnection;
        receiveChromeIntegration(msg.payload.chromeIntegration,msg.payload.failed?t("settings.chrome.saveFailed"):"");
        return;
      }
      if(bridgeControls?.handle(msg.payload)) return;
      if(msg.payload.response==="chromeHostRegistration") {
        if(registrationRequestId===null||msg.payload.requestId!==registrationRequestId) return;
        registrationRequestId=null;clearTimeout(registrationTimeout);updateRegistrationControls();
        chromeStatus.textContent=msg.payload.message;
        lastOptionsAt=Date.now();
        if(msg.payload.chromeConnection) chromeConnection=msg.payload.chromeConnection;
        receiveChromeIntegration(msg.payload.chromeIntegration);
        return;
      }
      if(msg.payload.protocol===2) pushOptions=true;
      if(msg.payload.settings!=null){
        if(msg.payload.settingsRevision===settingsRevision){settings=msg.payload.settings;settingsRevision++;}
        // A recovery response may predate local edits made before push resumed.
        // Keep the plugin's revision current even when those settings are stale.
        if(pushOptions) send("sendToPlugin",{request:"watch",settingsRevision});
      }
      if(msg.payload.sessions!==undefined) {sessions=msg.payload.sessions;mediaOptionsLoaded=true;}
      if(msg.payload.audio!==undefined) {audioTargets=msg.payload.audio;audioOptionsLoaded=true;}
      lastOptionsAt=Date.now();if(msg.payload.chromeConnection!==undefined) showChromeConnection(msg.payload.chromeConnection);
      if(msg.payload.chromeIntegration!==undefined) receiveChromeIntegration(msg.payload.chromeIntegration);
      bridgeControls?.receiveOptions(msg.payload);
      show();
      if(msg.payload.optionsRequired===true){pushOptions=false;requestOptions();}
    }
  };
  socket.onclose=()=>{
    clearTimeout(chromeTimeout);chromeRequestId=null;chromeIntegration=null;chromeFeedback="";
    bridgeControls?.reset();
    setSettingsDisabled(true);
    clearTimeout(registrationTimeout);
    if(registrationRequestId!==null) chromeStatus.textContent=t("chrome.registration.unconfirmed");
    registrationRequestId=null;
    updateRegistrationControls();
    lastOptionsAt=0;showChromeConnection({state:"unavailable"});
    document.getElementById("status").textContent=t("disconnected.from.the.plugin");
  };
};
chromeEnabled.addEventListener("change",()=>{
  const enabled=chromeEnabled.checked;
  if(chromeEnabled.disabled) {updateRegistrationControls();return;}
  chromeRequestId=crypto.randomUUID();chromeFeedback="";updateRegistrationControls();
  send("sendToPlugin",{request:"setChromeIntegration",requestId:chromeRequestId,enabled});
  chromeTimeout=setTimeout(()=>{
    chromeRequestId=null;chromeFeedback=t("settings.chrome.unconfirmed");chromeIntegration=null;
    updateRegistrationControls();requestOptions();
  },12000);
});
function clearRegistrationValidation(){
  extensionIdInput.setCustomValidity("");
  extensionIdInput.setAttribute("aria-invalid","false");
  if(chromeStatus.dataset.state==="invalid") {chromeStatus.textContent="";delete chromeStatus.dataset.state;}
}
extensionIdInput.addEventListener("input",()=>{extensionIdEdited=true;clearRegistrationValidation();});
registrationForm.addEventListener("submit",event=>{
  event.preventDefault();
  if(socket?.readyState!==WebSocket.OPEN||registrationRequestId!==null||chromeRequestId!==null) return;
  // Normalize pasted whitespace before checking the native required/pattern constraints.
  extensionIdInput.value=extensionIdInput.value.trim();
  extensionIdInput.setCustomValidity("");
  if(!extensionIdInput.checkValidity()) {
    const message=t("chrome.registration.invalidId");
    extensionIdInput.setCustomValidity(message);extensionIdInput.setAttribute("aria-invalid","true");
    chromeStatus.dataset.state="invalid";chromeStatus.textContent=message;
    extensionIdInput.focus();extensionIdInput.reportValidity();return;
  }
  clearRegistrationValidation();
  const extensionId=extensionIdInput.value;
  registrationRequestId=crypto.randomUUID();updateRegistrationControls();
  chromeStatus.textContent=t("registering.chrome.integration");
  send("sendToPlugin",{request:"registerChromeHost",requestId:registrationRequestId,extensionId});
  registrationTimeout=setTimeout(()=>{
    registrationRequestId=null;updateRegistrationControls();
    chromeStatus.textContent=t("chrome.registration.timeout");
  },25000);
});
document.getElementById("chrome-setup-link").addEventListener("click",()=>{
  document.getElementById("chrome-setup").open=true;
  document.getElementById("chrome-setup-summary").focus();
});
document.getElementById("setup-guide").addEventListener("click",event=>{
  event.preventDefault();
  send("openUrl",{url:document.getElementById("setup-guide").href});
});
function applySettings(changes){
  if(socket?.readyState!==WebSocket.OPEN){show();return;}
  settingsRevision++;settings={...settings,...changes};send("setSettings",settings);show();
  if(pushOptions) send("sendToPlugin",{request:"watch",settingsRevision});
}
for(const [button,visible] of [[showAll,true],[hideAll,false]]) button.addEventListener("click",()=>{
  if(button.disabled) return;
  applySettings(Object.fromEntries(applicableDisplaySettings().map(([,key])=>[key,visible])));
});
for(const [element,key,value] of [
  [media,"mediaTarget",()=>media.value],
  [audio,"audioTarget",()=>audio.value],
  [global,"globalKeys",()=>global.checked],
  [speedStep,"speedStep",()=>Number(speedStep.value)],
  [speedKey,"speedKey",()=>speedKey.value==="adjust"],
  [dialMode,"dialMode",()=>dialMode.value],
  [seekStep,"seekStep",()=>Number(seekStep.value)],
  [scrollText,"scrollText",()=>scrollText.checked],
  ...displaySettings.map(([element,key])=>[element,key,()=>element.checked])
]) element.addEventListener("change",()=>{
  applySettings({[key]:value()});
});
setInterval(()=>{
  if(!pushOptions) requestOptions();
  else if(Date.now()-Math.max(lastProbeAt,lastOptionsAt)>=3000) {lastProbeAt=Date.now();send("sendToPlugin",{request:"alive"});}
  if(lastOptionsAt&&Date.now()-lastOptionsAt>6000) showChromeConnection({state:"unavailable"});
  bridgeControls?.update();updateRegistrationControls();
},1000);
