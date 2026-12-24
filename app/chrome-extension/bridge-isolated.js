(() => {
  // Match the MAIN-world guard: opaque sandboxed frames cannot use this bridge.
  const origin=window.origin;
  if(!origin || origin==="null" || origin!==location.origin) return;
  const tag="__streamdeck_media_metadata_v1__",pending=new Map();
  let lastSent=-Infinity,lastMedia,latestMedia,updateTimer,scheduledAt=Infinity;
  const buffering=player=>Number.isInteger(player?.ready_state)&&player.ready_state<3;
  function playbackChanged(a,b) {
    const x=a?.browser_media,y=b?.browser_media;
    return a?.title!==b?.title || a?.artist!==b?.artist || a?.album!==b?.album ||
      a?.controls?.next!==b?.controls?.next || a?.controls?.previous!==b?.controls?.previous ||
      x?.target_id!==y?.target_id || a?.playback_state!==b?.playback_state || a?.playback_rate!==b?.playback_rate ||
      x?.seeking!==y?.seeking || x?.ended!==y?.ended || buffering(x)!==buffering(y) ||
      Number.isFinite(a?.timeline?.position_sec)!==Number.isFinite(b?.timeline?.position_sec);
  }
  async function sendLatest() {
    updateTimer=undefined;
    scheduledAt=Infinity;
    lastSent=Date.now();
    const media=latestMedia;
    lastMedia=media;latestMedia=undefined;
    // Reloading/disabling the extension can invalidate scripts in existing tabs.
    // sendMessage may throw synchronously, before it returns a Promise.
    try {
      const response=await chrome.runtime.sendMessage({type:"MEDIA_UPDATE",media});
      window.postMessage?.({kind:tag+"_transport",protocol:response?.protocol===2?2:1},origin);
    } catch {}
  }
  window.addEventListener("message",async event=>{
    if(event.source!==window||event.origin!==origin) return;
    if(event.data?.kind===tag+"_result") {
      const done=pending.get(event.data.id);if(done) {pending.delete(event.data.id);done(event.data);}
    }
    if(event.data?.kind!==tag) return;
    // A page may forge MAIN-world messages. Treat every field as untrusted.
    try {if(JSON.stringify(event.data.media).length>64000) return;} catch {return;}
    latestMedia=event.data.media;
    // Forward track changes, action availability and playback transitions at the display cadence.
    // Buffering/range updates keep the slower rate. A later sample replaces
    // the pending payload, but cannot postpone an already scheduled update.
    const due=Math.min(scheduledAt,lastSent+(playbackChanged(lastMedia,latestMedia)?100:250));
    const now=Date.now();
    if(now>=due || now<lastSent) {
      if(updateTimer!==undefined) clearTimeout(updateTimer);
      await sendLatest();
    } else if(due<scheduledAt) {
      if(updateTimer!==undefined) clearTimeout(updateTimer);
      scheduledAt=due;
      updateTimer=setTimeout(sendLatest,due-now);
    }
  });
  chrome.runtime.onMessage.addListener((message,_sender,reply)=>{
    if(message?.type!=="MEDIA_COMMAND") return;
    const c=message.command;
    if(!c||typeof c.id!=="string") return;
    const timer=setTimeout(()=>{pending.delete(c.id);reply({ok:false});},2000);
    pending.set(c.id,result=>{
      clearTimeout(timer);
      reply({ok:result.ok===true});
    });
    window.postMessage({kind:tag+"_command",command:c},origin);
    return true;
  });
})();
