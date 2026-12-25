import {t} from "../localization.js";
import {action,type DialDownEvent,type DialRotateEvent,type TouchTapEvent} from "@elgato/streamdeck";
import {UUID,seekStep,type Settings,type Instance} from "./action-settings.js";
import {ConfiguredAction,type DisplayUpdate,type FrameCheck} from "./configured-action.js";
import {guarded,seek,volume,transport} from "./media-commands.js";
import {currentMedia,audioTarget} from "../media/media-state.js";
import {displayTitle,formatPlaybackTime} from "../media/media-model.js";
import {playbackDisplay} from "../rendering/control-display.js";
import type {WillDisappearEvent,DidReceiveSettingsEvent} from "@elgato/streamdeck";
import {availableSessions} from "../media/media-state.js";
import {sessionArtwork,applicationIcon} from "../rendering/artwork.js";
import {type MediaSeeking,trackIdentity} from "../media/media-seek.js";
import {isSeekTouch} from "../rendering/display-guidelines.js";

const EMPTY_ICON="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
const playbackLabel=(state?:string)=>({playing:t("playback.playing"),paused:t("playback.paused"),stopped:t("playback.stopped"),opened:t("playback.opened"),changing:t("playback.loading"),closed:t("playback.closed")}[state??""]??t("playback.unavailable"));
@action({UUID:`${UUID}.now-playing-dial`})
export class NowPlayingDial extends ConfiguredAction {
  private readonly layoutWidths = new Map<string,number>();
  private readonly displayedTimelines=new Map<string,{track:string;start:number;duration:number}>();
  constructor(private readonly seeking:MediaSeeking) {super();}
  override onWillDisappear(ev:WillDisappearEvent<Settings>):void {
    this.seeking.clear(ev.action.id);
    this.layoutWidths.delete(ev.action.id);
    this.displayedTimelines.delete(ev.action.id);
    super.onWillDisappear(ev);
  }
  override onDidReceiveSettings(ev:DidReceiveSettingsEvent<Settings>):void {this.seeking.clear(ev.action.id);super.onDidReceiveSettings(ev);}
  protected override async render(a:Instance,s:Settings,isCurrent:FrameCheck=()=>true,isVisible:()=>boolean=isCurrent):Promise<void|DisplayUpdate> {
    if(!a.isDial()) return;
    const m=currentMedia(s.mediaTarget), v=audioTarget(s.audioTarget);
    const identity=m?trackIdentity(m):"unavailable";
    const artwork = s.showArtwork===false ? EMPTY_ICON : (await sessionArtwork(m,72,40)) ?? "imgs/actions/play-pause.png";
    if (!isCurrent(m)) return {sent:false};
    // The renderer emits PNGs. Read only the IHDR dimensions to choose the feedback layout.
    const header = s.showArtwork!==false && artwork.startsWith("data:image/png;base64,") ? Buffer.from(artwork.slice(22,54),"base64") : undefined;
    const width = s.showArtwork===false ? 0 : header && header.length>=24 ? Math.min(72,header.readUInt32BE(16)) : 40;
    const artistWidth = width ? 182-width : 188;
    const [title,artist,appIcon]=await Promise.all([
      this.scrolling.frame(a.id,"title",s.showTitle===false?"":displayTitle(m),{width:188,height:22,fontSize:14,scroll:s.scrollText},identity),
      this.scrolling.frame(a.id,"artist",s.showArtist===false?"":m?.artist??"",{width:artistWidth,height:18,fontSize:12,scroll:s.scrollText},identity),
      s.showAppIcon===false?undefined:applicationIcon(m,18)
    ]);
    const p=playbackDisplay(m,s);
    const payload={
      trackTitle:title.image,artist:artist.image,
      status:[s.showPiP!==false&&m?.browser_media?.picture_in_picture?"PiP":"",s.showStatus===false?"":playbackLabel(m?.playback_state)].filter(Boolean).join(" · "),
      appIcon:appIcon??EMPTY_ICON,
      position:[s.showPosition===false?"":formatPlaybackTime(p.position),s.showDuration===false?"":formatPlaybackTime(p.duration)].filter(Boolean).join(" / "),
      indicator:{value:p.percent??0,enabled:p.percent!==null},
      volume:s.showDialInfo===false?"":s.dialMode==="rate"?
        (m?.controls?.rate && m.playback_rate!=null?`${Number(m.playback_rate.toFixed(2))}×`:"--×"):
        s.dialMode!=="volume"?t("dial.seekStep",{seconds:seekStep(s)}):v?.volume==null?t("dial.volumeUnavailable"):t(v.muted?"dial.muted":"dial.volume",{volume:Math.round(v.volume*100)}),
      artwork
    };
    if(!isCurrent(m)) return {sent:false};
    const layoutChanged = width !== (this.layoutWidths.get(a.id) ?? 40);
    if (layoutChanged) {
      await a.setFeedbackLayout(width===40 ? "layouts/now-playing.json" : `bin/layouts/now-playing-${width}.json`);
      if (!isVisible()) return;
      this.layoutWidths.set(a.id,width);
      if (!isCurrent(m)) return;
    }
    // Ignore subpixel progress while retaining the exact value in SDK feedback.
    const filled=p.percent===null?null:Math.round(188*p.percent/100);
    const changes=Object.fromEntries(Object.entries(payload).filter(([key,value])=>this.changed(a,key==="indicator"?filled:value,`feedback:${key}`) || layoutChanged));
    const sent=Object.keys(changes).length>0;
    if(sent) await a.setFeedback(changes);
    if(!isVisible()) return;
    this.displaySession(a,m?.session_id);
    this.displayRouting(a,s);
    if(payload.indicator.enabled&&p.duration!==null) {
      this.displayedTimelines.set(a.id,{track:identity,start:m?.timeline?.start_sec??0,duration:p.duration});
    } else this.displayedTimelines.delete(a.id);
    return {sent,next:p.next};
  }
  override async onDialRotate(ev:DialRotateEvent<Settings>):Promise<void> {
    if(!ev.payload.ticks) return;
    await guarded(ev.action,async()=>{
      const settings=this.displayedSettings(ev.action,ev.payload.settings);
      if(settings.dialMode==="volume") {await volume(settings,ev.payload.ticks);return;}
      if(settings.dialMode==="rate") {
        if(!Number.isSafeInteger(ev.payload.ticks)) throw new Error("Invalid dial input");
        await transport(settings,"rate",Math.max(-40,Math.min(40,ev.payload.ticks)));
        return;
      }
      const media=currentMedia(settings.mediaTarget);
      if(!media) throw new Error("Selected media session unavailable");
      const track=trackIdentity(media);
      await this.seeking.seekBy(ev.action.id,media,ev.payload.ticks*seekStep(settings),position=>seek(settings,track,position));
    });
  }
  override async onDialDown(ev:DialDownEvent<Settings>):Promise<void> {await guarded(ev.action,()=>transport(this.displayedSettings(ev.action,ev.payload.settings),"play-pause"));}
  override async onTouchTap(ev:TouchTapEvent<Settings>):Promise<void> {
    await guarded(ev.action,async()=>{
      const settings=this.displayedSettings(ev.action,ev.payload.settings);
      if(ev.payload.hold) {
        this.seeking.clear(ev.action.id);
        await this.updateSettings(ev.action,current=>{
          const sessions=availableSessions().filter(s=>s.session_id);
          if(!sessions.length) throw new Error("No sessions");
          // Start automatic selection at the displayed session, then follow each saved selection.
          const selected=current.mediaTarget&&current.mediaTarget!=="auto"?current.mediaTarget:settings.mediaTarget;
          const index=sessions.findIndex(s=>s.session_id===selected);
          return {...current,mediaTarget:sessions[(index+1)%sessions.length]!.session_id};
        });
        return;
      }
      const m=currentMedia(settings.mediaTarget), [x,y]=ev.payload.tapPos;
      if(isSeekTouch(x,y)&&settings.showProgress!==false) {
        const timeline=this.displayedTimelines.get(ev.action.id);
        if(!m?.controls?.seek||!timeline) throw new Error("Seek unavailable");
        if(trackIdentity(m)!==timeline.track) throw new Error("Media changed while seeking");
        // Map the tap using the displayed timeline, then clamp to the provider's current ranges.
        const position=timeline.start+Math.max(0,Math.min(1,(x-6)/188))*timeline.duration;
        await this.seeking.seekTo(ev.action.id,m,position,value=>seek(settings,timeline.track,value));
      } else await transport(settings,"play-pause");
    });
  }
}
