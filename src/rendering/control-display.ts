import {t} from "../localization.js";
import {playbackClock,progress,type AudioTarget,type MediaItem} from "../media/media-model.js";

export function playbackDisplay(media:MediaItem|null,settings:{showPosition?:boolean;showProgress?:boolean},now=Date.now()) {
  const p=progress(media,now);
  const percent=settings.showProgress===false?null:p.percent;
  const visible=settings.showPosition!==false||percent!==null;
  const clock=playbackClock(media);
  const moving=clock&&p.position!==null&&(clock.rate<0?p.position>0:p.duration===null||p.position<p.duration);
  return {...p,percent,next:visible&&moving?"tick" as const:undefined};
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
