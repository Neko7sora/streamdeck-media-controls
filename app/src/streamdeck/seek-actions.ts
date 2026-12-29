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
import {guarded,seek,transport} from "./media-commands.js";

@action({UUID:`${UUID}.playback-time`})
export class PlaybackTime extends ConfiguredAction {
  protected override async render(a:Instance,s:Settings,isCurrent:FrameCheck=()=>true,isVisible:()=>boolean=isCurrent):Promise<void|DisplayUpdate> {
    if(!a.isKey()||!isCurrent()) return;
    const media=currentMedia(s.mediaTarget);
    const p=playbackDisplay(media,s);
    const values=[
      ...(s.showPosition===false?[]:[{field:"elapsed",label:t("time.elapsed"),value:formatPlaybackTime(p.position)}]),
      ...(s.showDuration===false?[]:[{field:"duration",label:t("duration"),value:formatPlaybackTime(p.duration)}])
    ];
    const speedValue=media?.playback_rate;
    const roundedRate=speedValue==null?undefined:Number(speedValue.toFixed(2));
    const rate=s.showPlaybackRate!==false&&roundedRate!==undefined&&roundedRate!==1
      ? `${roundedRate}×` : undefined;
    const compact=rate!==undefined&&values.length===2;
    const percent=p.percent!==null?Math.round(p.percent):undefined;
    if(!this.changed(a,{session:media?.session_id,values,percent,rate,showTimeLabels:s.showTimeLabels!==false},"image")) return {sent:false,next:p.next};
    const rows=await Promise.all(values.map(async ({field,label,value})=>{
      const [caption,time]=await Promise.all([
        s.showTimeLabels===false?undefined:this.scrolling.frame(a.id,`${field}-label`,label,{width:128,height:16,fontSize:14,scroll:false,align:"center"}),
        this.scrolling.frame(a.id,field,value,{width:128,height:compact?30:40,fontSize:compact?26:32,scroll:false,align:"center",bold:true})
      ]);
      return {label:caption?.image,value:time.image};
    }));
    const speed=rate===undefined?undefined:await this.scrolling.frame(a.id,"speed",rate,
      {width:128,height:26,fontSize:22,scroll:false,align:"center",bold:true});
    const image=await playbackTimeImage(rows,percent,speed?.image);
    if(!isCurrent(media)) return {sent:false};
    await a.setImage(image);
    if(isVisible()) {
      this.displaySession(a,media?.session_id);
      this.displayRouting(a,s);
    }
    return {sent:true,next:p.next};
  }

  override async onKeyDown(ev:KeyDownEvent<Settings>):Promise<void> {
    await guarded(ev.action,()=>transport(this.displayedSettings(ev.action,ev.payload.settings),"rate-reset"));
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

  protected override async render(a:Instance,s:Settings,isCurrent:FrameCheck=()=>true,isVisible:()=>boolean=isCurrent):Promise<void|DisplayUpdate> {
    if(!a.isKey()) return;
    const media=currentMedia(s.mediaTarget);
    const forward=this.command==="seek-forward";
    const speed=s.speedKey===true;
    const icon=speed?(forward?"rate-up":"rate-down"):this.command;
    const detail=speed
      ? (media?.controls?.rate && media.playback_rate!=null?`${Number(media.playback_rate.toFixed(2))}×`:"--×")
      : (forward?"+":"−")+t("time.seconds",{seconds:seekStep(s)});
    const [target,amount]=await Promise.all([
      this.scrolling.frame(a.id,"target",s.showTarget===false?"":mediaTargetName(media),{width:128,height:28,fontSize:20,scale:2,scroll:s.scrollText,align:"center"},media?.session_id),
      s.showSeekAmount===false?undefined:this.scrolling.frame(a.id,"step",detail,{width:128,height:24,fontSize:22,scroll:false,align:"center",bold:true})
    ]);
    if(!isCurrent(media)) return {sent:false};
    const showIcon=s.showControlIcon!==false;
    const sent=this.changed(a,{icon,target:target.image,amount:amount?.image,showIcon},"image");
    if(sent) {
      const image=await controlImage(icon,target.image,amount?.image,undefined,showIcon);
      if(!isCurrent(media)) return {sent:false};
      await a.setImage(image);
    }
    if(!isVisible()) return;
    this.displaySession(a,media?.session_id);
    this.displayRouting(a,s);
    return {sent};
  }

  override async onKeyDown(ev:KeyDownEvent<Settings>):Promise<void> {
    await guarded(ev.action,async()=>{
      const settings=this.displayedSettings(ev.action,ev.payload.settings);
      if(settings.speedKey===true) {
        await transport(settings,"rate",this.command==="seek-forward"?1:-1);
        return;
      }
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
