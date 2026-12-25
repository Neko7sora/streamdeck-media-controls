import streamDeck,{SingletonAction,type WillAppearEvent,type WillDisappearEvent,type DidReceiveSettingsEvent} from "@elgato/streamdeck";
import type {Instance,Settings} from "./action-settings.js";
import {currentMedia,type MediaUpdate} from "../media/media-state.js";
import {trackIdentity} from "../media/media-seek.js";
import type {MediaItem} from "../media/media-model.js";
import {ScrollingText} from "../rendering/scrolling-text.js";
import {DISPLAY_UPDATE_INTERVAL_MS} from "../rendering/display-guidelines.js";
import {notifySettingsChanged} from "./property-inspector.js";

// Use a provider-clock deadline for a visible second, or the shared tick for progress.
export type DisplayUpdate={sent:boolean;next?:"tick"|number};
export type FrameCheck=(media?:MediaItem|null)=>boolean;

type Appearance={
  instance:Instance;
  settings:Settings;
  inspectorRevision:number;
  writes:Promise<void>;
  dirty:boolean;
  renderedAt?:number;
  needsTick?:boolean;
  playbackTimer?:ReturnType<typeof setTimeout>;
};

export abstract class ConfiguredAction extends SingletonAction<Settings> {
  // A reused action ID must not accept asynchronous work from its previous appearance.
  private readonly appearances=new Map<string,Appearance>();
  private readonly refreshes=new Map<string,Promise<void>>();
  private readonly hashes=new Map<string,Map<string,string>>();
  protected readonly scrolling=new ScrollingText();
  private readonly displayedSessions=new Map<string,string>();
  private readonly displayedRouting=new Map<string,Pick<Settings,"audioTarget"|"globalKeys"|"dialMode"|"speedKey"|"speedStep"|"seekStep"|"showProgress">>();
  override onWillAppear(ev:WillAppearEvent<Settings>):void {
    const instance=ev.action;
    if(!instance.isKey()&&!instance.isDial()) return;
    const {id}=instance;
    const appearance={instance,settings:ev.payload.settings,inspectorRevision:0,writes:Promise.resolve(),dirty:false};
    clearTimeout(this.appearances.get(id)?.playbackTimer);
    this.appearances.set(id,appearance);
    this.hashes.delete(id);this.displayedSessions.delete(id);this.displayedRouting.delete(id);this.scrolling.clear(id);
    this.requestRefresh(appearance);
  }
  override onWillDisappear(ev:WillDisappearEvent<Settings>):void {
    const id=ev.action.id;
    clearTimeout(this.appearances.get(id)?.playbackTimer);
    this.appearances.delete(id);this.hashes.delete(id);
    this.displayedSessions.delete(id);this.displayedRouting.delete(id);this.scrolling.clear(id);
  }
  override onDidReceiveSettings(ev:DidReceiveSettingsEvent<Settings>):void {
    const appearance=this.appearances.get(ev.action.id);
    if(!appearance) return;
    appearance.inspectorRevision++;
    appearance.settings=ev.payload.settings;
    this.hashes.delete(ev.action.id);
    this.requestRefresh(appearance);
  }
  // Only displays with advancing playback time need the next interpolation tick.
  protected abstract render(instance:Instance,settings:Settings,isCurrent:FrameCheck,isVisible:()=>boolean):Promise<void|DisplayUpdate>;
  protected displaySession(instance:Instance,session:string|undefined):void {this.displayedSessions.set(instance.id,session||"unavailable");}
  protected displayRouting(instance:Instance,settings:Settings):void {
    const {audioTarget,globalKeys,dialMode,speedKey,speedStep,seekStep,showProgress}=settings;
    this.displayedRouting.set(instance.id,{audioTarget,globalKeys,dialMode,speedKey,speedStep,seekStep,showProgress});
  }
  protected displayedSettings(instance:Instance,settings:Settings):Settings {
    const routing=this.displayedRouting.get(instance.id);
    if(!routing) throw new Error("Displayed action unavailable");
    // Commit targets and command modes only after their display update succeeds.
    return {...settings,...routing,mediaTarget:this.displayedSessions.get(instance.id)??"unavailable"};
  }
  protected updateSettings(instance:Instance,update:(current:Settings)=>Settings):Promise<void> {
    const appearance=this.appearances.get(instance.id);
    if(!appearance) throw new Error("Displayed action unavailable");
    const revision=appearance.inspectorRevision;
    const isCurrent=()=>this.appearances.get(instance.id)===appearance&&appearance.inspectorRevision===revision;
    // Gestures may arrive with the same host snapshot before the first write or redraw finishes.
    const write=appearance.writes.then(async()=>{
      if(!isCurrent()) return;
      const settings=update(appearance.settings);
      await instance.setSettings(settings);
      if(!isCurrent()) return;
      appearance.settings=settings;
      this.hashes.delete(instance.id);
      this.requestRefresh(appearance);
      await notifySettingsChanged(instance,settings);
    });
    appearance.writes=write.catch(()=>{});
    return write;
  }
  protected changed(instance:Instance,payload:unknown,part="default"):boolean {
    let hashes=this.hashes.get(instance.id);
    if(!hashes) {hashes=new Map();this.hashes.set(instance.id,hashes);}
    const hash=JSON.stringify(payload)??"undefined";if(hashes.get(part)===hash) return false;
    hashes.set(part,hash);return true;
  }
  animate():void {
    if(!this.scrolling.active) return;
    for(const [id,appearance] of this.appearances) {
      if(!this.refreshes.has(id)&&this.scrolling.needsFrame(id)) this.requestRefresh(appearance);
    }
  }
  refresh(update:MediaUpdate="change"):void {
    for(const [id,appearance] of this.appearances) {
      if(update==="change"||(appearance.needsTick&&!this.refreshes.has(id))) this.requestRefresh(appearance);
    }
  }
  private requestRefresh(appearance:Appearance):void {
    const {id}=appearance.instance;
    clearTimeout(appearance.playbackTimer);
    appearance.playbackTimer=undefined;
    appearance.dirty=true;
    // Serialize sends to one context even across reappearance. Other keys and
    // dials never have to wait for its artwork, rate limit or SDK connection.
    if(!this.refreshes.has(id)) this.refreshes.set(id,Promise.resolve().then(()=>this.refreshInstance(id)));
  }
  private async refreshInstance(id:string):Promise<void> {
    try {
      for(;;) {
        const appearance=this.appearances.get(id);
        if(!appearance?.dirty) return;
        if(appearance.renderedAt!==undefined) {
          const delay=appearance.renderedAt+DISPLAY_UPDATE_INTERVAL_MS-performance.now();
          if(delay>0) {
            await new Promise(resolve=>setTimeout(resolve,Math.ceil(delay)));
            continue;
          }
        }
        // This frame covers every update received while waiting. Only changes
        // during the actual render need a subsequent frame.
        appearance.dirty=false;
        const {instance,settings}=appearance;
        const isVisible=()=>this.appearances.get(id)===appearance;
        const isCurrent:FrameCheck=media=>{
          if(!isVisible()||appearance.settings!==settings) return false;
          if(!appearance.dirty||media===undefined) return true;
          // A new sample during image work may supersede the entire track.
          // Routine clock and buffer samples must not starve a slow display.
          const latest=currentMedia(settings?.mediaTarget);
          if(latest===media || (media&&latest&&trackIdentity(media)===trackIdentity(latest)
            &&media.playback_state===latest.playback_state&&(media.title||media.page_title===latest.page_title))) return true;
          this.hashes.delete(id); // changed() may already have staged an unsent image.
          return false;
        };
        try {
          const result=await this.render(instance,settings??{},isCurrent,isVisible);
          // A sample that changed no pixels must not delay the next visible update.
          if(result?.sent!==false) appearance.renderedAt=performance.now();
          appearance.needsTick=result?.next==="tick";
          if(typeof result?.next==="number"&&!appearance.dirty&&isCurrent()) {
            appearance.playbackTimer=setTimeout(()=>this.requestRefresh(appearance),Math.max(0,result.next-Date.now()));
            appearance.playbackTimer.unref?.();
          }
        } catch(e) {
          if(isVisible()) this.hashes.delete(id);
          appearance.renderedAt=performance.now();
          appearance.needsTick=true; // Retry even a static display on the next poll.
          streamDeck.logger.warn(`Display update: ${String(e)}`);
        }
      }
    } finally {this.refreshes.delete(id);}
  }
}
