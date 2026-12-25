import {speedIcon} from "./speed-icon.js";
import {pipBadge} from "./pip-badge.js";
import sharp from "sharp";
import {fileURLToPath} from "node:url";
import type {MediaCommand} from "../native/windows-media.js";

const icons=new Map<string,Promise<Buffer>>();
const bytes=(image:string)=>Buffer.from(image.slice(image.indexOf(",")+1),"base64");
type PlaybackDetails={artwork?:string;artist?:string};
const artworkShade=Buffer.from('<svg width="144" height="144"><rect y="50" width="144" height="94" fill="#101018" fill-opacity="0.84"/></svg>');

/** Keep the operation prominent, with two dedicated lines for its target. */
export async function controlImage(command:MediaCommand|"rate-up"|"rate-down"|"seek-forward"|"seek-backward",target:string|undefined,detail:string|undefined,appIcon?:string,showControlIcon=true,playing=false,pip=false,playback?:PlaybackDetails):Promise<string> {
  const iconKey=command==="play-pause"&&playing?"pause":command;
  const iconSize=playback?30:72;
  const cacheKey=`${iconKey}:${iconSize}`;
  let icon=icons.get(cacheKey);
  if(showControlIcon&&!icon) {
    // The bundled entry point lives in sdPlugin/bin; assets remain in sdPlugin/imgs.
    icon=(iconKey==="rate-up"||iconKey==="rate-down"
      ?sharp(Buffer.from(speedIcon(iconKey)))
      :iconKey==="pause"
      ?sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" rx="12" fill="#131c2d"/><path d="M27 20v32m18-32v32" stroke="#59dcf5" stroke-width="9"/></svg>'))
      :sharp(fileURLToPath(new URL(`../imgs/actions/${command}@2x.png`,import.meta.url)))).resize(iconSize,iconSize).png().toBuffer();
    icons.set(cacheKey,icon);
    void icon.catch(()=>{if(icons.get(cacheKey)===icon) icons.delete(cacheKey);});
  }
  const base=sharp({create:{width:144,height:144,channels:4,background:"#101018"}});
  const png=await base.composite([
    ...(playback?.artwork?[{input:bytes(playback.artwork),gravity:"center" as const}]:[]),
    ...(playback?.artwork&&(target||detail||playback.artist)?[{input:artworkShade}]:[]),
    ...(showControlIcon&&icon?[{input:await icon,left:playback?8:36,top:4}]:[]),
    ...(appIcon?[{input:bytes(appIcon),left:108,top:4}]:[]),
    ...(pip?[{input:pipBadge,left:playback?43:4,top:playback?6:52}]:[]),
    ...(target?[{input:bytes(target),left:8,top:playback?56:80}]:[]),
    ...(detail?[{input:bytes(detail),left:8,top:playback?79:114}]:[]),
    ...(playback?.artist?[{input:bytes(playback.artist),left:8,top:108}]:[])
  ]).png({compressionLevel:1}).toBuffer();
  return `data:image/png;base64,${png.toString("base64")}`;
}
