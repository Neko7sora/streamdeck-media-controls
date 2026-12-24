import {action,type KeyDownEvent,type DidReceiveSettingsEvent,type WillDisappearEvent} from "@elgato/streamdeck";
import {t} from "../localization.js";
import {formatPlaybackTime} from "../media/media-model.js";
import {type MediaSeeking,trackIdentity} from "../media/media-seek.js";
import {currentMedia} from "../media/media-state.js";
import {controlImage} from "../rendering/control-image.js";
import {mediaTargetName,playbackDisplay} from "../rendering/control-display.js";
import {playbackTimeImage} from "../rendering/playback-time-image.js";
import {UUID,seekStep,type Instance,type Settings} from "./action-settings.js";
import {ConfiguredAction,type DisplayUpdate,type FrameCheck} from "./configured-action.js";
import {guarded,seek} from "./media-commands.js";

@action({UUID:`${UUID}.playback-time`})
export class PlaybackTime extends ConfiguredAction {
  protected override async render(a:Instance,s:Settings,isCurrent:FrameCheck=()=>true):Promise<void|DisplayUpdate> {
    if(!a.isKey()||!isCurrent()) return;
    const media=currentMedia(s.mediaTarget);
    const p=playbackDisplay(media,s);
    const values=[
      ...(s.showPosition===false?[]:[{field:"elapsed",label:t("time.elapsed"),value:formatPlaybackTime(p.position)}]),
      ...(s.showDuration===false?[]:[{field:"duration",label:t("duration"),value:formatPlaybackTime(p.duration)}])
    ];
    const percent=p.percent!==null?Math.round(p.percent):undefined;
    if(!this.changed(a,{values,percent,showTimeLabels:s.showTimeLabels!==false},"image")) return {sent:false,next:p.next};
    const rows=await Promise.all(values.map(async ({field,label,value})=>{
      const [caption,time]=await Promise.all([
        s.showTimeLabels===false?undefined:this.scrolling.frame(a.id,`${field}-label`,label,{width:128,height:16,fontSize:14,scroll:false,align:"center"}),
        this.scrolling.frame(a.id,field,value,{width:128,height:40,fontSize:32,scroll:false,align:"center",bold:true})
      ]);
      return {label:caption?.image,value:time.image};
    }));
    const image=await playbackTimeImage(rows,percent);
    if(!isCurrent(media)) return {sent:false};
    await a.setImage(image);
    return {sent:true,next:p.next};
  }
}

abstract class SeekKey extends ConfiguredAction {
  protected abstract readonly command:"seek-forward"|"seek-backward";

  constructor(private readonly seeking:MediaSeeking) {super();}

  override onWillDisappear(ev:WillDisappearEvent<Settings>):void {
    this.seeking.clear(ev.action.id);
    super.onWillDisappear(ev);
  }

  override onDidReceiveSettings(ev:DidReceiveSettingsEvent<Settings>):void {
    this.seeking.clear(ev.action.id);
    super.onDidReceiveSettings(ev);
  }

  protected override async render(a:Instance,s:Settings,isCurrent:()=>boolean=()=>true,isVisible:()=>boolean=isCurrent):Promise<void> {
    if(!a.isKey()) return;
    const media=currentMedia(s.mediaTarget);
    const sign=this.command==="seek-forward"?"+":"−";
    const [target,amount]=await Promise.all([
      this.scrolling.frame(a.id,"target",s.showTarget===false?"":mediaTargetName(media),{width:128,height:28,fontSize:20,scale:2,scroll:s.scrollText,align:"center"},media?.session_id),
      s.showSeekAmount===false?undefined:this.scrolling.frame(a.id,"step",sign+t("time.seconds",{seconds:seekStep(s)}),{width:128,height:24,fontSize:22,scroll:false,align:"center",bold:true})
    ]);
    if(!isCurrent()) return;
    const showIcon=s.showControlIcon!==false;
    if(this.changed(a,{target:target.image,amount:amount?.image,showIcon},"image")) {
      const image=await controlImage(this.command,target.image,amount?.image,undefined,showIcon);
      if(!isCurrent()) return;
      await a.setImage(image);
    }
    if(!isVisible()) return;
    this.displaySession(a,media?.session_id);
    this.displayRouting(a,s);
  }

  override async onKeyDown(ev:KeyDownEvent<Settings>):Promise<void> {
    await guarded(ev.action,async()=>{
      const settings=this.displayedSettings(ev.action,ev.payload.settings);
      const media=currentMedia(settings.mediaTarget);
      if(!media?.session_id) throw new Error("Selected media session unavailable");
      const track=trackIdentity(media);
      const delta=(this.command==="seek-forward"?1:-1)*seekStep(settings);
      await this.seeking.seekBy(ev.action.id,media,delta,position=>seek(settings,track,position));
    });
  }
}

@action({UUID:`${UUID}.seek-forward`})
export class SeekForward extends SeekKey {protected readonly command="seek-forward";}

@action({UUID:`${UUID}.seek-backward`})
export class SeekBackward extends SeekKey {protected readonly command="seek-backward";}
