import sharp from "sharp";
import {displayFont} from "./display-font.js";
import {scrollOffsetAt} from "./display-guidelines.js";

export type TextStyle = {width:number; height:number; fontSize:number; bold?:boolean; scale?:number; scroll?:boolean; align?:"left"|"center"};
export type TextFrame = {image:string; offset:number; distance:number};
type Strip = {data:Buffer; width:number; height:number};
type Line = {key:string; strip:Promise<Strip>; offsetAt?:(now:number)=>number; offset?:number; image?:string};
const escape = (s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");

/** Shape the entire line once, then move a pixel viewport over those same glyphs. */
export class ScrollingText {
  private readonly instances = new Map<string,Map<string,Line>>();
  private readonly moving = new Set<Line>();
  get active():boolean {return this.moving.size>0;}

  needsFrame(id:string,now=performance.now()):boolean {
    for(const line of this.instances.get(id)?.values()??[]) {
      if(line.offsetAt&&line.offsetAt(now)!==line.offset) return true;
    }
    return false;
  }

  clear(id:string):void {
    for(const line of this.instances.get(id)?.values()??[]) this.moving.delete(line);
    this.instances.delete(id);
  }

  clearField(id:string,field:string):void {
    const lines=this.instances.get(id);
    const line=lines?.get(field);
    if(!line) return;
    this.moving.delete(line);
    lines!.delete(field);
    if(!lines!.size) this.instances.delete(id);
  }

  async frame(id:string,field:string,value:string,style:TextStyle,identity="",now?:number):Promise<TextFrame> {
    const text=value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/gu,"").replace(/\s+/gu," ").trim();
    const key=JSON.stringify([text,{...style,scroll:style.scroll!==false},identity]);
    let lines=this.instances.get(id);
    if(!lines) {lines=new Map();this.instances.set(id,lines);}
    let line=lines.get(field);
    if(!line||line.key!==key) {
      if(line) this.moving.delete(line);
      const strip=(async():Promise<Strip>=>{
        if(!text) return {data:Buffer.alloc(4),width:1,height:1};
        const font=displayFont(style.bold);
        const {data,info}=await sharp({text:{text:'<span foreground="#ffffff">'+escape(text)+'</span>',
          font:`${font.family} ${style.bold?"Bold ":""}${style.fontSize}`,fontfile:font.fontfile,dpi:72,rgba:true}})
          .ensureAlpha().raw().toBuffer({resolveWithObject:true});
        return {data,width:info.width,height:info.height};
      })();
      line={key,strip};lines.set(field,line);
    }
    let strip:Strip;
    try {
      strip=await line.strip;
    } catch(error) {
      if(this.instances.get(id)===lines&&lines.get(field)===line) {
        this.moving.delete(line);
        lines.delete(field);
        if(!lines.size) this.instances.delete(id);
      }
      throw error;
    }
    const tick=now??performance.now();
    const distance=Math.max(0,strip.width-style.width);
    if(!line.offsetAt&&distance>0&&style.scroll!==false) {
      line.offsetAt=scrollOffsetAt(tick,distance,style.scale);
      // Ignore a raster that finished after its action disappeared or changed tracks.
      if(lines.get(field)===line&&this.instances.get(id)===lines) this.moving.add(line);
    }
    const offset=line.offsetAt?.(tick)??0;
    if(line.offset!==offset||line.image===undefined) {
      const width=Math.min(strip.width,style.width),height=Math.min(strip.height,style.height);
      const left=style.align==="center"?Math.floor((style.width-width)/2):0;
      const top=Math.floor((style.height-height)/2);
      // Crop and pad the raw strip in one pipeline, encoding only the final viewport.
      const bytes=await sharp(strip.data,{raw:{width:strip.width,height:strip.height,channels:4}})
        .extract({left:offset,top:Math.floor((strip.height-height)/2),width,height})
        .extend({left,top,right:style.width-width-left,bottom:style.height-height-top,background:"#00000000"})
        .png({compressionLevel:1}).toBuffer();
      line.offset=offset;line.image=`data:image/png;base64,${bytes.toString("base64")}`;
    }
    return {image:line.image,offset,distance};
  }
}

