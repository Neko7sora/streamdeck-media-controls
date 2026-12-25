(() => {
  // Sandboxed frames can have an HTTPS URL but an opaque ("null") origin.
  // Skip them before wrapping APIs or starting timers; exact-origin messaging
  // cannot address them, and catching postMessage does not hide browser errors.
  const origin=window.origin;
  if(!origin || origin==="null" || origin!==location.origin) return;
  // Read only page-provided media metadata and HTML media element state.
  // We do not inspect page text, cookies, credentials, audio/video bytes or DRM streams.
  const TAG = "__streamdeck_media_metadata_v1__";
  let resyncInterval=1000;
  const clean = (x,max=500) => typeof x === "string" ? x.slice(0,max) : "";
  // MediaSession has no public getter for the last setPositionState argument.
  // Capture future calls opportunistically; never break playback if wrapping fails.
  let lastPositionState;
  let positionMetadata;
  let currentTarget,targetSequence=0;
  function targetId(player,meta) {
    if(!player) {currentTarget=undefined;return undefined;}
    const identity={player,src:player.currentSrc||player.src||"",srcObject:player.srcObject,
      title:meta?.title,artist:meta?.artist,album:meta?.album};
    if(!currentTarget || Object.keys(identity).some(key=>currentTarget[key]!==identity[key])) {
      // The ID is scoped to this document. Media URLs and objects stay in the page.
      currentTarget={...identity,id:`media-${++targetSequence}`};
    }
    return currentTarget.id;
  }
  // Players can replace metadata and clear/re-register actions together.
  // Publish the final state instead of briefly disabling track controls.
  const enqueue=queueMicrotask;
  let sessionUpdatePending=false;
  function scheduleSessionUpdate() {
    if(sessionUpdatePending) return;
    sessionUpdatePending=true;
    enqueue(()=>{sessionUpdatePending=false;send();});
  }
  try {
    const session=navigator.mediaSession;
    if(session && !Object.hasOwn(session,"metadata")) {
      const descriptor=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(session),"metadata");
      if(descriptor?.get && descriptor.set && descriptor.configurable) {
        Object.defineProperty(session,"metadata",{
          ...descriptor,
          set(value) {
            Reflect.apply(descriptor.set,this,[value]);
            if(this===session) scheduleSessionUpdate();
          }
        });
      }
    }
  } catch { /* Managed APIs still use the regular discovery check. */ }
  try {
    const session = navigator.mediaSession;
    if(session && typeof session.setPositionState === "function") {
      const original = session.setPositionState.bind(session);
      session.setPositionState = function(state) {
        const result = original(...arguments);
        lastPositionState = undefined;
        positionMetadata = JSON.stringify([session.metadata?.title,session.metadata?.artist,session.metadata?.album]);
        if(state && typeof state === "object" && "duration" in state) {
          lastPositionState = {
            position: Number.isFinite(state.position) ? state.position : 0,
            duration: Number.isFinite(state.duration) ? state.duration : undefined,
            playbackRate: Number.isFinite(state.playbackRate) ? state.playbackRate : 1,
            updatedAt: Date.now(),
            playing: session.playbackState === "playing"
          };
        }
        send();
        return result;
      };
    }
  } catch { /* managed browser API; leave it intact */ }
  // Media Session has no handler getter. Keep callbacks in this document only.
  const trackHandlers=new Map();
  try {
    const session=navigator.mediaSession;
    // Wrap the method where it is defined so prototype calls also reach us.
    const owner=session && (Object.hasOwn(session,"setActionHandler") ? session : Object.getPrototypeOf(session));
    const register=owner && Object.getOwnPropertyDescriptor(owner,"setActionHandler")?.value;
    if(typeof register==="function") {
      owner.setActionHandler=function setActionHandler(action,handler) {
        const result=Reflect.apply(register,this,arguments);
        if(this===session && (action==="nexttrack" || action==="previoustrack")) {
          if(typeof handler==="function") trackHandlers.set(action,handler);
          else trackHandlers.delete(action);
          scheduleSessionUpdate();
        }
        return result;
      };
    }
  } catch { /* Read-only API: keep track controls unavailable. */ }
  const ranges = (r) => {
    const a=[];
    if(!r) return a;
    for(let i=0;i<Math.min(r.length,32);i++) {
      try {a.push([r.start(i),r.end(i)]);}catch {break;}
    }
    return a;
  };
  function selectedPlayer() {
    const players=Array.from(document.querySelectorAll("audio,video"))
      .filter(player=>player.currentSrc||player.src||player.readyState>0);
    const active=players.filter(player=>!player.paused&&!player.ended);
    // Several active elements cannot be matched to a Media Session safely.
    return active.length===1?active[0]:players.length===1?players[0]:undefined;
  }
  function openGraphArtwork(player,meta) {
    if(!player || !meta?.title) return [];
    try {
      const tags=Array.from(document.head?.querySelectorAll('meta[property^="og:"]')??[]).slice(0,128)
        .map(tag=>({property:tag.getAttribute("property"),content:tag.getAttribute("content")??""}));
      const value=property=>tags.find(tag=>tag.property===property)?.content;
      // OGP can lag behind SPA navigation. Require both page identity and the
      // observed media title; page metadata never supplies a missing track title.
      if(value("og:title")!==meta.title) return [];
      const pageUrl=value("og:url");
      if(!pageUrl || pageUrl.length>2048) return [];
      const address=new URL(location.href),canonical=new URL(pageUrl,document.baseURI);
      address.hash="";canonical.hash="";
      if(canonical.href!==address.href) {
        // Canonical OGP URLs can omit playback/navigation parameters. Preserve
        // every canonical identity parameter (including duplicate values).
        if(canonical.origin!==address.origin || canonical.pathname!==address.pathname ||
          canonical.username!==address.username || canonical.password!==address.password || !canonical.search) return [];
        for(const key of canonical.searchParams.keys()) {
          if(JSON.stringify(canonical.searchParams.getAll(key))!==JSON.stringify(address.searchParams.getAll(key))) return [];
        }
      }
      const images=[];
      let image;
      for(const tag of tags) {
        if(tag.property==="og:image" || tag.property==="og:image:url") {
          if(images.length>=16) break;
          image={src:tag.content};images.push(image);
        } else if(tag.property.startsWith("og:image:") && image) {
          const field=tag.property.slice(9);
          if(["secure_url","width","height","type"].includes(field) && image[field]===undefined) image[field]=tag.content;
        } else if(!tag.property.slice(3).includes(":")) image=undefined;
      }
      const imageUrl=value=>{
        if(!value || value.length>2048) return "";
        try {
          const url=new URL(value,document.baseURI);
          return url.protocol==="https:" && !url.username && !url.password && url.href.length<=2048 ? url.href : "";
        } catch {return "";}
      };
      const dimension=value=>/^\d{1,5}$/.test(value??"") && Number(value)>0 && Number(value)<=16384 ? Number(value) : undefined;
      return images.flatMap(image=>{
        const src=imageUrl(image.secure_url)||imageUrl(image.src);
        if(!src) return [];
        const width=dimension(image.width),height=dimension(image.height);
        return [{src,sizes:width&&height?`${width}x${height}`:"",type:clean(image.type,50)}];
      });
    } catch {return []; /* OGP unavailable: keep Media Session artwork. */}
  }
  function snapshot() {
    const observed = Date.now();
    const session = navigator.mediaSession;
    const meta = session?.metadata;
    if(positionMetadata!==JSON.stringify([meta?.title,meta?.artist,meta?.album])) lastPositionState=undefined;
    if(lastPositionState) {
      // Keep a clock for the observed Media Session sample across pause/resume.
      if(lastPositionState.playing) lastPositionState.position += Math.max(0,observed-lastPositionState.updatedAt)/1000*lastPositionState.playbackRate;
      lastPositionState.position = Math.max(0,lastPositionState.position);
      if(lastPositionState.duration!==undefined) lastPositionState.position=Math.min(lastPositionState.duration,lastPositionState.position);
      lastPositionState.updatedAt=observed;
      lastPositionState.playing=session?.playbackState==="playing";
    }
    const playing = selectedPlayer();
    const target=targetId(playing,meta);
    if(!meta?.title && !playing) return {title:""};
    const mediaArtwork = (meta?.artwork ?? []).slice(0,16).map(a=>({
      src:clean(a.src,2048), sizes:clean(a.sizes,50), type:clean(a.type,50)
    }));
    // Keep the sources distinct: only the worker can compare decoded images.
    const artwork=[...mediaArtwork,...openGraphArtwork(playing,meta).map(image=>({...image,source:"opengraph"}))].slice(0,16);
    const duration = playing && Number.isFinite(playing.duration) && playing.duration>=0 ? playing.duration : lastPositionState?.duration;
    const position = playing && Number.isFinite(playing.currentTime) ? playing.currentTime : lastPositionState?.position;
    return {
      title:clean(meta?.title),
      artist:clean(meta?.artist), album:clean(meta?.album),
      artwork_candidates:artwork,
      favicon_candidates:Array.from(document.querySelectorAll('link[rel~="icon"],link[rel~="apple-touch-icon"],link[rel~="apple-touch-icon-precomposed"]')).slice(0,16).map(a=>({src:clean(a.href,2048),sizes:clean(a.sizes?.value,50),type:clean(a.type,50)})),
      playback_state:playing ? (playing.paused || playing.ended ? "paused" : "playing") : session?.playbackState,
      playback_rate:playing?.playbackRate ?? lastPositionState?.playbackRate,
      timeline:{updated_at:observed,start_sec:0,position_sec:position,end_sec:duration,min_seek_sec:playing?.seekable.length?playing.seekable.start(0):undefined,max_seek_sec:playing?.seekable.length?playing.seekable.end(playing.seekable.length-1):undefined},
      controls:{rate:Number.isFinite(playing?.playbackRate)&&playing.playbackRate>0,toggle:!!playing,play:!!playing,pause:!!playing,stop:!!playing,seek:!!playing && playing.seekable.length>0,
        next:!!playing && trackHandlers.has("nexttrack"),previous:!!playing && trackHandlers.has("previoustrack")},
      browser_media:playing ? {
        target_id:target,
        element_type:playing.tagName.toLowerCase(), muted:playing.muted,
        volume:playing.volume,loop:playing.loop,ended:playing.ended,seeking:playing.seeking,
        ready_state:playing.readyState,
        picture_in_picture:document.pictureInPictureElement===playing,
        buffered_ranges:ranges(playing.buffered),seekable_ranges:ranges(playing.seekable)
      } : undefined
    };
  }
  window.addEventListener("message",async event=>{
    if(event.source===window&&event.origin===origin&&event.data?.kind===TAG+"_transport") {resyncInterval=event.data.protocol===2?5000:1000;return;}
    if(event.source!==window || event.origin!==origin || event.data?.kind!==TAG+"_command") return;
    const c=event.data.command;
    if(!c || typeof c.id!=="string") return;
    let ok=false;
    try {
      const media=snapshot();
      if(c.title!==media.title || !media.browser_media?.target_id || c.target_id!==media.browser_media.target_id) {
        // Publish a changed target promptly, but never replay the rejected command.
        send();
        throw new Error("Media changed");
      }
      const player=currentTarget?.player;
      if(!player) throw new Error("No accessible player");
      if(c.command==="play-pause") {if(player.paused) await player.play();else player.pause();}
      else if(c.command==="next" || c.command==="previous") {
        const action=c.command+"track";
        const handler=trackHandlers.get(action);
        if(!handler) throw new Error("Unavailable track action");
        await handler({action});
      }
      else if(c.command==="stop") {player.pause();if(player.seekable.length) player.currentTime=player.seekable.start(0);}
      else if(c.command==="rate-reset" && media.controls.rate) {
        player.playbackRate=1;
        if(player.playbackRate!==1) throw new Error("Playback speed reset rejected");
      }
      else if(c.command==="rate" && media.controls.rate && Number.isInteger(c.ticks) && c.ticks!==0 && Math.abs(c.ticks)<=40) {
        const step=c.step_hundredths===undefined?25:c.step_hundredths;
        if(![5,10,20,25,50,100].includes(step)) throw new Error("Invalid speed step");
        // For coarse steps, return from the lower limit to the first multiple.
        const current=Math.round(player.playbackRate*100);
        const base=current<=10 && step>10?0:current;
        const rate=Math.max(10,Math.min(1000,base+c.ticks*step))/100;
        player.playbackRate=rate;
        if(player.playbackRate!==rate) throw new Error("Playback speed rejected");
      }
      else if(c.command==="seek" && Number.isFinite(c.position) && ranges(player.seekable).some(([a,b])=>c.position>=a&&c.position<=b)) player.currentTime=c.position;
      else throw new Error("Unavailable operation");
      ok=true;send();
    } catch { /* Result is returned to the plugin, without a global-key fallback. */ }
    window.postMessage({kind:TAG+"_result",id:c.id,ok},origin);
  });
  let lastMedia,lastSignature,lastSent=0;
  function send(event) {
    // A synchronous position update can land between clearing and restoring a handler.
    if(sessionUpdatePending) return;
    try {
      const media=snapshot(),now=Date.now(),active=!!media.title||!!media.browser_media;
      const stable={...media,timeline:media.timeline?{...media.timeline,updated_at:undefined,position_sec:undefined}:undefined};
      const signature=JSON.stringify(stable);
      const previous=lastMedia?.timeline,position=media.timeline?.position_sec;
      const advancing=lastMedia?.playback_state==='playing'&&!lastMedia?.browser_media?.seeking&&!lastMedia?.browser_media?.ended&&(lastMedia?.browser_media?.ready_state??4)>=3;
      const predicted=typeof previous?.position_sec==='number'?previous.position_sec+(advancing?Math.max(0,now-previous.updated_at)/1000*(lastMedia.playback_rate??1):0):undefined;
      const drift=typeof position==='number'&&typeof predicted==='number'?Math.abs(position-predicted)>0.25:position!==predicted;
      // Keep the one-second local discovery check for APIs without change events.
      // Only a compact five-second resync crosses the extension boundary.
      const important=event&&event.type!=='timeupdate';
      if(signature===lastSignature&&!drift&&!important&&(!active||now-lastSent<resyncInterval)) return;
      lastMedia=media;lastSignature=signature;lastSent=now;
      window.postMessage({kind:TAG,media}, origin);
    }
    catch { /* inaccessible site; ignore */ }
  }
  setInterval(send,1000);
  document.addEventListener("visibilitychange",send);
  document.addEventListener("play",send,true);
  document.addEventListener("pause",send,true);
  document.addEventListener("loadedmetadata",send,true);
  for(const event of ["emptied","ended","seeking","seeked","waiting","playing","timeupdate","ratechange","volumechange","durationchange","enterpictureinpicture","leavepictureinpicture"]) document.addEventListener(event,send,true);
  send();
})();
