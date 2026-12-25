import streamDeck from "@elgato/streamdeck";
import {speedStepHundredths,type Instance,type Settings} from "./action-settings.js";
import {currentMedia} from "../media/media-state.js";
import {nativeCommand} from "../native/native-client.js";
import {chromeCommand} from "../chrome/chrome-server.js";
import {seekPosition,trackIdentity} from "../media/media-seek.js";

export async function guarded(instance:Instance,fn:()=>Promise<void>):Promise<void> {
  try {await fn();} catch(e) {streamDeck.logger.warn(String(e));await instance.showAlert();}
}
export async function volume(settings:Settings,ticks:number,mute=false):Promise<void> {
  await nativeCommand({command:mute?"mute":"volume",target:settings.audioTarget??"master",delta:Math.max(-32,Math.min(32,ticks))*0.02});
}
export async function transport(settings:Settings,command:string,value?:number):Promise<void> {
  const media=currentMedia(settings.mediaTarget);
  if(!media) throw new Error("Selected media session unavailable");
  const supported=command==="play-pause" ? media.controls?.toggle||media.controls?.[media.playback_state==="playing"?"pause":"play"] : media.controls?.[command==="rate-reset"?"rate":command];
  if(!supported) throw new Error("Operation unavailable for the selected session");
  if(command==="rate" && value===undefined) throw new Error("Missing speed adjustment");
  const adjustment=command==="rate" && value!==undefined
    ? {ticks:value,step_hundredths:speedStepHundredths(settings)} : undefined;
  if((media.source==="windows"||media.source==="macos")&&media.session_id) await nativeCommand({command,session_id:media.session_id,...(adjustment??(value!==undefined?{position:value}:{}))});
  else if(media.source==="chrome"&&media.tab_id!==undefined&&media.frame_id!==undefined&&media.document_id) await chromeCommand(media.tab_id,media.frame_id,media.document_id,media.title??"",command,adjustment??value,media.browser_media?.target_id,media.client_id);
  else throw new Error("Session cannot be targeted");
}

export async function seek(settings:Settings,track:string,position:number):Promise<void> {
  const media=currentMedia(settings.mediaTarget);
  if(!media||trackIdentity(media)!==track) throw new Error("Media changed while seeking");
  await transport(settings,"seek",seekPosition(media,position));
}
