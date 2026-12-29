import {chooseCurrent, PLAYBACK_TICK_MS, type MediaItem, type MediaSnapshot, type AudioTarget} from "./media-model.js";
import {validateMedia} from "./media-validation.js";
import {startNative} from "../native/native-client.js";
import {chromeFrameKey} from "../chrome/chrome-identity.js";

let windows:MediaSnapshot={current:null,sessions:[]};
let autoSession:string|undefined;
// Share the merged item (including artwork) across displays for one provider snapshot.
const resolvedMedia=new Map<string,MediaItem>();
const chrome=new Map<string,{item:MediaItem;expiresAt:number;sequence:number}>();
// Refreshes and removals may leave this bound early, but never late.
let nextChromeExpiry=Infinity;
export type MediaUpdate="change"|"tick";
const listeners=new Set<(update:MediaUpdate)=>void>();
const changeListeners=new Set<()=>void>();
let notifyingChanges=false,changesPending=false;
export const CHROME_TTL=15000;
function notify<Args extends unknown[]>(set:Set<(...args:Args)=>void>,...args:Args):void {
  for(const fn of set) {
    try {fn(...args);} catch { /* Isolate subscriber failures from polling and other listeners. */ }
  }
}
export function publish(changed=true):void {
  if(!changed) {notify(listeners,"tick");return;}
  resolvedMedia.clear();
  if(notifyingChanges) {changesPending=true;return;}
  notifyingChanges=true;
  try {
    do {
      changesPending=false;
      notify(listeners,"change");
      notify(changeListeners);
    } while(changesPending);
  } finally {
    notifyingChanges=false;
  }
}
function expireChromeSessions(now:number):boolean {
  if(now<nextChromeExpiry) return false;
  const count=chrome.size;
  nextChromeExpiry=Infinity;
  for(const [id,{expiresAt}] of chrome) {
    if(now>=expiresAt) chrome.delete(id);
    else nextChromeExpiry=Math.min(nextChromeExpiry,expiresAt);
  }
  return chrome.size!==count;
}
export function chromeSessions(now=Date.now()):MediaItem[] {
  if(expireChromeSessions(now)) publish();
  return chromeItems();
}
function chromeItems():MediaItem[] {
  return Array.from(chrome.values(),v=>v.item);
}
export function currentMedia(selected="auto"):MediaItem|null {
  // Even a cached command target must pass expiry checks before the next poll.
  if(expireChromeSessions(Date.now())) publish();
  const cached=resolvedMedia.get(selected);
  if(cached) return cached;
  const media=chooseCurrent(windows,chromeItems(),selected,autoSession);
  if(selected==="auto") autoSession=media?.session_id;
  if(media) resolvedMedia.set(selected,media);
  return media;
}
export function availableSessions():MediaItem[] {return [...windows.sessions,...chromeSessions()];}
export function audioTarget(id="master"):AudioTarget|null {
  return id==="master" ? windows.audio?.master ?? null : windows.audio?.sessions.find(x=>x.id===id) ?? null;
}
export function audioTargets():AudioTarget[] {return [...(windows.audio?.master ? [windows.audio.master] : []),...(windows.audio?.sessions ?? [])];}
export function subscribe(fn:(update:MediaUpdate)=>void):()=>void {listeners.add(fn);return ()=>{listeners.delete(fn);};}
export function subscribeChanges(fn:()=>void):()=>void {changeListeners.add(fn);return ()=>{changeListeners.delete(fn);};}
export function clearChromeSessions():void {if(chrome.size) {chrome.clear();publish();}}
export function ingestChrome(tabId:number,frameId:number,data:unknown,sequence=0,documentId="",clientId=""):boolean {
  if(!Number.isSafeInteger(tabId)||tabId<0||!Number.isSafeInteger(frameId)||frameId<0) return false;
  const id=`chrome:${chromeFrameKey(tabId,frameId,clientId)}`;
  const previous=chrome.get(id);
  if(previous && (sequence<previous.sequence || (sequence===previous.sequence && documentId!==previous.item.document_id))) return true;
  const item=data===null ? null : validateMedia(data,"chrome");
  if(data!==null && !item) return false;
  if(!item || (!item.title?.trim() && !item.browser_media?.element_type && !item.artist)) {
    if(chrome.delete(id)) publish();
    return true;
  }
  if(!previous && chrome.size>=256) chrome.delete(chrome.keys().next().value!);
  item.session_id=documentId?`${id}:${documentId}`:id;item.document_id=documentId;item.tab_id=tabId;item.frame_id=frameId;item.observed_at=Date.now();
  if(clientId) item.client_id=clientId;
  const expiresAt=Date.now()+CHROME_TTL;
  nextChromeExpiry=Math.min(nextChromeExpiry,expiresAt);
  chrome.set(id,{item,expiresAt,sequence});publish();return true;
}
export function startMediaPolling(onError:(s:string)=>void):()=>void {
  const stop=startNative(s=>{windows=s;publish();},onError);
  const interval=setInterval(()=>publish(expireChromeSessions(Date.now())),PLAYBACK_TICK_MS);
  interval.unref?.();
  return ()=>{clearInterval(interval);stop();};
}
