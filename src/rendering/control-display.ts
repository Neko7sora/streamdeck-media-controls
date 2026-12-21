import {t} from "../localization.js";
import {PLAYBACK_TICK_MS,playbackClock,progress,type AudioTarget,type MediaItem} from "../media/media-model.js";
import {DISPLAY_UPDATE_INTERVAL_MS} from "./display-guidelines.js";

export function playbackDisplay(media:MediaItem|null,settings:{showPosition?:boolean;showProgress?:boolean},now=Date.now()) {
  const p=progress(media,now);
  const percent=settings.showProgress===false?null:p.percent;
  const visible=settings.showPosition!==false||percent!==null;
  const clock=playbackClock(media);
  const {position,duration}=p;
  let next:"tick"|number|undefined;
  if(visible&&clock&&position!==null&&(clock.rate<0?position>0:duration===null||position<duration)) {
    next="tick";
    if(settings.showPosition!==false) {
      // The shared poll is independent of the track clock. Reserve the next
      // frame for a whole second if another poll could push it past that point.
      const fraction=position-Math.floor(position);
      const delay=clock.rate>0 ? Math.ceil((1-fraction)*1000/clock.rate) : Math.floor(fraction*1000/-clock.rate)+1;
      const until=Math.max(0,clock.updated-now)+delay;
      if(until<=PLAYBACK_TICK_MS+DISPLAY_UPDATE_INTERVAL_MS) next=now+until;
    }
  }
  return {...p,percent,next};
}

export function mediaTargetName(media:MediaItem|null):string {
  if(!media) return t("no.target");
  let site="";
  try {site=new URL(media.page_url??"").hostname.replace(/^www\./,"");} catch {}
  if(media.source==="chrome") return site?`${site} · Chrome`:"Chrome";
  const id=media.app_id?.trim();
  const app=id?.includes("\\")||id?.includes("/")?id.split(/[\\/]/).pop()!:id;
  const name=app?.replace(/\.exe$/i,"").split("_")[0]?.split("!")[0]||t("windows.media");
  return site&&/chrome/i.test(name)?`${site} · ${name}`:name;
}

export function audioTargetName(target:AudioTarget|null,selected="master"):string {
  return selected==="master"?t("system"):target?.name?.trim()||t("no.target");
}
