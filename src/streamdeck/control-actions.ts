import {t} from "../localization.js";
import {action,type KeyDownEvent,type DialDownEvent,type DialRotateEvent,type TouchTapEvent} from "@elgato/streamdeck";
import {UUID,type Settings,type Instance} from "./action-settings.js";
import {ConfiguredAction,type DisplayUpdate,type FrameCheck} from "./configured-action.js";
import {guarded,volume,transport} from "./media-commands.js";
import {currentMedia,audioTarget} from "../media/media-state.js";
import {displayTitle} from "../media/media-model.js";
import {sendMediaKey,type MediaCommand} from "../native/windows-media.js";
import {applicationIcon,sessionArtwork} from "../rendering/artwork.js";
import {trackIdentity} from "../media/media-seek.js";
import {controlImage} from "../rendering/control-image.js";
import {mediaTargetName,audioTargetName} from "../rendering/control-display.js";

abstract class MediaButton extends ConfiguredAction {
  protected abstract readonly command:MediaCommand;
  protected override async render(a:Instance,s:Settings,isCurrent:FrameCheck=()=>true,isVisible:()=>boolean=isCurrent):Promise<void|DisplayUpdate> {
    if(!a.isKey()) return;
    const isVolume=this.command==="mute"||this.command.startsWith("volume-");
    const m=isVolume||s.globalKeys?null:currentMedia(s.mediaTarget);
    const selected=s.globalKeys?"master":s.audioTarget??"master";
    const v=isVolume?audioTarget(selected):null;
    const target=s.showTarget===false?"":isVolume?audioTargetName(v,selected):s.globalKeys?t("os.auto"):mediaTargetName(m);
    const detail=isVolume?[
      s.showVolume===false?"":v?.volume==null?"--%":`${Math.round(v.volume*100)}%`,
      s.showStatus===false?"":v?.volume==null?t("no.target"):v.muted?t("muted"):""
    ].filter(Boolean).join(" · "):s.showTitle===false?"":s.globalKeys?t("target.selected.by.os"):
      m?displayTitle(m):s.mediaTarget&&s.mediaTarget!=="auto"?t("disconnected"):t("no.media");
    const playback=this.command==="play-pause"?m:null;
    const artistName=s.showArtist===false?"":playback?.artist?.trim()??"";
    const [artwork,appIcon]=await Promise.all([
      !playback||s.showArtwork===false?undefined:sessionArtwork(playback),
      s.showAppIcon===false?undefined:applicationIcon(m,28)
    ]);
    const renderedMedia=isVolume||s.globalKeys?undefined:m;
    if(!isCurrent(renderedMedia)) return {sent:false};
    const compact=Boolean(artistName||artwork);
    const identity=isVolume?selected:s.globalKeys?"global":m?.session_id??"unavailable";
    const track=playback?trackIdentity(playback):identity;
    const [name,line,artist]=await Promise.all([
      this.scrolling.frame(a.id,"target",target,{width:128,height:compact?18:28,fontSize:compact?16:22,scale:2,scroll:s.scrollText},identity),
      this.scrolling.frame(a.id,"detail",detail,{width:128,height:compact?24:22,fontSize:compact?22:18,scale:2,scroll:s.scrollText},track),
      playback?this.scrolling.frame(a.id,"artist",artistName,{width:128,height:22,fontSize:18,scale:2,scroll:s.scrollText},track):(this.scrolling.clearField(a.id,"artist"),undefined)
    ]);
    if(!isCurrent(renderedMedia)) return {sent:false};
    const playing=this.command==="play-pause"&&m?.playback_state==="playing";
    const pip=s.showPiP!==false&&m?.browser_media?.picture_in_picture===true;
    const targetImage=target?name.image:undefined,detailImage=detail?line.image:undefined;
    const details=compact?{artwork,artist:artistName?artist?.image:undefined}:undefined;
    const imageChanged=this.changed(a,{pip,target:targetImage,detail:detailImage,appIcon,showControlIcon:s.showControlIcon!==false,playing,details},"image");
    if(imageChanged) {
      const image=await controlImage(this.command,targetImage,detailImage,appIcon,s.showControlIcon!==false,playing,pip,details);
      if(!isCurrent(renderedMedia)) return {sent:false};
      await a.setImage(image);
    }
    if(!isVisible()) return;
    if(!isVolume&&!s.globalKeys) this.displaySession(a,m?.session_id);
    this.displayRouting(a,s);
    if(!isCurrent()) return;
    const titleChanged=this.changed(a,"","title");
    if(titleChanged) await a.setTitle("");
    return {sent:imageChanged||titleChanged};
  }
  override async onKeyDown(ev:KeyDownEvent<Settings>):Promise<void> {
    await guarded(ev.action,async()=>{
      const settings=this.displayedSettings(ev.action,ev.payload.settings);
      if(settings.globalKeys) {await sendMediaKey(this.command);return;}
      if(this.command==="mute"||this.command.startsWith("volume-")) await volume(settings,this.command==="volume-down"?-1:1,this.command==="mute");
      else await transport(settings,this.command);
    });
  }
}
@action({UUID:`${UUID}.play-pause`}) export class PlayPause extends MediaButton {protected readonly command="play-pause";}
@action({UUID:`${UUID}.previous`}) export class Previous extends MediaButton {protected readonly command="previous";}
@action({UUID:`${UUID}.next`}) export class Next extends MediaButton {protected readonly command="next";}
@action({UUID:`${UUID}.stop`}) export class Stop extends MediaButton {protected readonly command="stop";}
@action({UUID:`${UUID}.mute`}) export class Mute extends MediaButton {protected readonly command="mute";}
@action({UUID:`${UUID}.volume-up`}) export class VolumeUp extends MediaButton {protected readonly command="volume-up";}
@action({UUID:`${UUID}.volume-down`}) export class VolumeDown extends MediaButton {protected readonly command="volume-down";}

@action({UUID:`${UUID}.volume-dial`})
export class VolumeDial extends ConfiguredAction {
  override async onDialRotate(ev:DialRotateEvent<Settings>):Promise<void> {if(ev.payload.ticks) await guarded(ev.action,()=>{
    const settings=this.displayedSettings(ev.action,ev.payload.settings);
    return settings.globalKeys?sendMediaKey(ev.payload.ticks>0?"volume-up":"volume-down",Math.min(32,Math.abs(ev.payload.ticks))):volume(settings,ev.payload.ticks);
  });}
  override async onDialDown(ev:DialDownEvent<Settings>):Promise<void> {await guarded(ev.action,()=>this.mute(ev.action,ev.payload.settings));}
  override async onTouchTap(ev:TouchTapEvent<Settings>):Promise<void> {await guarded(ev.action,()=>this.mute(ev.action,ev.payload.settings));}
  private mute(instance:Instance,current:Settings):Promise<void> {
    const settings=this.displayedSettings(instance,current);
    return settings.globalKeys?sendMediaKey("mute"):volume(settings,0,true);
  }
  protected override async render(a:Instance,s:Settings,isCurrent:()=>boolean=()=>true,isVisible:()=>boolean=isCurrent):Promise<void> {
    if(!a.isDial()) return;
    const selected=s.globalKeys?"master":s.audioTarget??"master",v=audioTarget(selected);
    const [scope,targetName,status]=await Promise.all([
      this.scrolling.frame(a.id,"scope",s.showScope===false?"":selected==="master"?t("system.volume"):t("app.volume"),{width:184,height:16,fontSize:11,scroll:s.scrollText}),
      this.scrolling.frame(a.id,"target",s.showTarget===false?"":audioTargetName(v,selected),{width:184,height:28,fontSize:20,bold:true,scroll:s.scrollText},selected),
      this.scrolling.frame(a.id,"status",s.showStatus===false?"":v?.volume==null?(selected==="master"?t("unavailable"):t("disconnected")):v.muted?t("volume.muted"):t("press.to.mute"),{width:110,height:20,fontSize:12,scroll:s.scrollText},selected)
    ]);
    if(!isCurrent()) return;
    // Replace the old built-in layout for already-configured dial instances, too.
    if(this.changed(a,"layouts/volume-dial.json","layout")) await a.setFeedbackLayout("layouts/volume-dial.json");
    if(!isCurrent()) return;
    const payload={scope:scope.image,targetName:targetName.image,status:status.image,
      value:s.showVolume===false?"":v?.volume==null?"--%":`${Math.round(v.volume*100)}%`,
      indicator:s.showVolumeBar===false||v?.volume==null?{value:0,enabled:false}:
        {value:v.volume*100,enabled:true,bar_fill_c:v.muted?"#ffc46b":"#55ce91"}};
    const changes=Object.fromEntries(Object.entries(payload).filter(([key,value])=>this.changed(a,value,`feedback:${key}`)));
    if(Object.keys(changes).length) await a.setFeedback(changes);
    if(isVisible()) this.displayRouting(a,s);
  }
}
