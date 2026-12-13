import streamDeck,{SingletonAction,type WillAppearEvent,type WillDisappearEvent,type DidReceiveSettingsEvent} from "@elgato/streamdeck";
import type {Instance,Settings} from "./action-settings.js";
import {ScrollingText} from "../rendering/scrolling-text.js";
import {DISPLAY_UPDATE_INTERVAL_MS} from "../rendering/display-guidelines.js";
import {notifySettingsChanged} from "./property-inspector.js";

type Appearance={settings:Settings;inspectorRevision:number;writes:Promise<void>};

export abstract class ConfiguredAction extends SingletonAction<Settings> {
  // A reused action ID must not accept asynchronous work from its previous appearance.
  private readonly appearances=new Map<string,Appearance>();
  private readonly hashes=new Map<string,Map<string,string>>();
  private readonly renderedAt=new Map<string,number>();
  protected readonly scrolling=new ScrollingText();
  private readonly displayedSessions=new Map<string,string>();
  private readonly displayedRouting=new Map<string,Pick<Settings,"audioTarget"|"globalKeys"|"dialMode"|"seekStep"|"showProgress">>();
  private refreshing=false;
  private dirty=false;
  override async onWillAppear(ev:WillAppearEvent<Settings>):Promise<void> {
    const id=ev.action.id;
    this.appearances.set(id,{settings:ev.payload.settings,inspectorRevision:0,writes:Promise.resolve()});
    this.hashes.delete(id);this.displayedSessions.delete(id);this.displayedRouting.delete(id);this.scrolling.clear(id);
    this.refresh();
  }
  override onWillDisappear(ev:WillDisappearEvent<Settings>):void {
    const id=ev.action.id;
    this.appearances.delete(id);this.hashes.delete(id);this.renderedAt.delete(id);
    this.displayedSessions.delete(id);this.displayedRouting.delete(id);this.scrolling.clear(id);
  }
  override onDidReceiveSettings(ev:DidReceiveSettingsEvent<Settings>):void {
    const appearance=this.appearances.get(ev.action.id);
    if(!appearance) return;
    appearance.inspectorRevision++;
    appearance.settings=ev.payload.settings;
    this.hashes.delete(ev.action.id);
    this.refresh();
  }
  protected async render(_instance:Instance,_settings:Settings,_isCurrent:()=>boolean=()=>true,_isVisible:()=>boolean=_isCurrent):Promise<unknown> {return null;}
  protected displaySession(instance:Instance,session:string|undefined):void {this.displayedSessions.set(instance.id,session||"unavailable");}
  protected displayRouting(instance:Instance,settings:Settings):void {
    const {audioTarget,globalKeys,dialMode,seekStep,showProgress}=settings;
    this.displayedRouting.set(instance.id,{audioTarget,globalKeys,dialMode,seekStep,showProgress});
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
      this.refresh();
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
  animate():void {if(this.scrolling.active&&!this.refreshing) this.refresh();}
  private async refreshInstance(instance:Instance):Promise<void> {
    const appearance=this.appearances.get(instance.id);
    if(!appearance) return;
    // State events and settings changes share the animation budget. Keep the
    // latest settings while waiting, and recheck visibility before rendering.
    const previous=this.renderedAt.get(instance.id);
    if(previous!==undefined) {
      let delay=previous+DISPLAY_UPDATE_INTERVAL_MS-performance.now();
      while(delay>0) {
        await new Promise(resolve=>setTimeout(resolve,Math.ceil(delay)));
        delay=previous+DISPLAY_UPDATE_INTERVAL_MS-performance.now();
      }
    }
    if(this.appearances.get(instance.id)!==appearance) return;
    const settings=appearance.settings;
    // A completed send still determines the visible target if settings changed
    // in flight. Only a different appearance invalidates that successful send.
    const isVisible=()=>this.appearances.get(instance.id)===appearance;
    try {await this.render(instance,settings??{},()=>isVisible()&&appearance.settings===settings,isVisible);}
    catch(e) {this.hashes.delete(instance.id);streamDeck.logger.warn(`Display update: ${String(e)}`);}
    if(this.appearances.get(instance.id)===appearance) this.renderedAt.set(instance.id,performance.now());
  }
  refresh():void {
    this.dirty=true;if(this.refreshing) return;this.refreshing=true;
    void (async()=>{try {while(this.dirty) {
      this.dirty=false;
      await Promise.all([...this.actions].map(instance=>(instance.isKey()||instance.isDial())?this.refreshInstance(instance):undefined));
    }} finally {this.refreshing=false;}})();
  }
}
