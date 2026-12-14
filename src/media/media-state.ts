import {chooseCurrent, type MediaItem, type MediaSnapshot, type AudioTarget} from "./media-model.js";
import {validateMedia} from "./media-validation.js";
import {startNative} from "../native/native-client.js";
import {chromeFrameKey} from "../chrome/chrome-identity.js";

let windows:MediaSnapshot={current:null,sessions:[]};
let autoSession:string|undefined;
const chrome=new Map<string,{item:MediaItem;lastSeen:number;sequence:number}>();
const listeners=new Set<()=>void>();
const changeListeners=new Set<()=>void>();
let notifyingChanges=false,changesPending=false;
export const CHROME_TTL=15000;
function notify(set:Set<()=>void>):void {
  for(const fn of set) {
    try {fn();} catch { /* Isolate subscriber failures from polling and other listeners. */ }
  }
}
function notifyChanges():void {
  if(notifyingChanges) {changesPending=true;return;}
  notifyingChanges=true;
  try {
    do {
      changesPending=false;
      notify(changeListeners);
    } while(changesPending);
  } finally {
    notifyingChanges=false;
  }
}
export function chromeSessions(now=Date.now()):MediaItem[] {
  const count=chrome.size;
  for(const [id,v] of chrome) if(now-v.lastSeen>=CHROME_TTL) chrome.delete(id);
  if(chrome.size!==count) notifyChanges();
  return [...chrome.values()].map(v=>v.item);
}
export function currentMedia(selected="auto"):MediaItem|null {
  const media=chooseCurrent(windows,chromeSessions(),selected,autoSession);
  if(selected==="auto") autoSession=media?.session_id;
  return media;
}
export function availableSessions():MediaItem[] {return [...windows.sessions,...chromeSessions()];}
export function audioTarget(id="master"):AudioTarget|null {
  return id==="master" ? windows.audio?.master ?? null : windows.audio?.sessions.find(x=>x.id===id) ?? null;
}
export function audioTargets():AudioTarget[] {return [...(windows.audio?.master ? [windows.audio.master] : []),...(windows.audio?.sessions ?? [])];}
export function subscribe(fn:()=>void):()=>void {listeners.add(fn);return ()=>{listeners.delete(fn);};}
export function subscribeChanges(fn:()=>void):()=>void {changeListeners.add(fn);return ()=>{changeListeners.delete(fn);};}
export function publish(changed=true):void {notify(listeners);if(changed) notifyChanges();}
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
  chrome.set(id,{item,lastSeen:Date.now(),sequence});publish();return true;
}
export function startMediaPolling(onError:(s:string)=>void):()=>void {
  const stop=startNative(s=>{windows=s;publish();},onError);
  const interval=setInterval(()=>{chromeSessions();publish(false);},250);
  interval.unref?.();
  return ()=>{clearInterval(interval);stop();};
}
