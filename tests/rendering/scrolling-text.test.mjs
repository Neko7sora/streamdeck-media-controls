import {expect, test, vi} from 'vitest';
import sharp from 'sharp';
import {ScrollingText} from '../../app/src/rendering/scrolling-text.ts';
import {SCROLL_HOLD_MS as HOLD,SCROLL_PIXELS_PER_SECOND as SPEED,DISPLAY_UPDATE_INTERVAL_MS as INTERVAL} from '../../app/src/rendering/display-guidelines.ts';
import {controlImage} from '../../app/src/rendering/control-image.ts';
const style={width:60,height:22,fontSize:14};
const text='春夏秋冬東西南北朝昼夕夜';
const pixels=image=>sharp(Buffer.from(image.split(',')[1],'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});

test('short and empty text stay still without enabling the animation clock',async()=>{
 const scrolling=new ScrollingText(),wide={...style,width:188};
 const a=await scrolling.frame('key','title',' Hello\nworld ',wide,'A',0);
 const b=await scrolling.frame('key','title',' Hello\nworld ',wide,'A',50000);
 expect(a.distance).toBe(0);expect(a.image).toBe(b.image);expect(scrolling.active).toBe(false);
 const empty=await pixels((await scrolling.frame('key','artist','',style,'A',0)).image);
 expect(empty.info.width).toBe(style.width);expect(empty.info.height).toBe(style.height);
 expect(empty.data.every(value=>value===0)).toBeTruthy();
});

test('long text holds both ends and reaches the entire suffix before looping',async()=>{
 const scrolling=new ScrollingText();
 const frame=now=>scrolling.frame('dial','title',text,style,'A',now);
 const first=await frame(0);
 expect(first.distance>30).toBeTruthy();expect(first.offset).toBe(0);expect(scrolling.active).toBe(true);
 expect((await frame(HOLD-1)).image).toBe(first.image);
 const end=HOLD+first.distance/SPEED*1000;
 const last=await frame(end+1);
 expect(last.offset).toBe(first.distance);
 expect((await frame(end+HOLD-1)).image).toBe(last.image);
 expect((await frame(end+HOLD+1)).image).toBe(first.image);
});

test('animation wakes only the display whose next pixel offset changed, including after a hold',async()=>{
 const scrolling=new ScrollingText();
 const frame=now=>scrolling.frame('dial','title',text,style,'A',now);
 const first=await frame(0);
 await scrolling.frame('static','title',text,{...style,scroll:false},'A',0);
 const end=HOLD+first.distance/SPEED*1000;
 for(let now=0;now<=HOLD;now+=INTERVAL) expect(scrolling.needsFrame('dial',now)).toBe(false);
 expect(scrolling.needsFrame('static',HOLD+INTERVAL)).toBe(false);
 expect(scrolling.needsFrame('dial',HOLD+INTERVAL)).toBe(true);
 await frame(HOLD+INTERVAL);
 expect(scrolling.needsFrame('dial',HOLD+INTERVAL+1)).toBe(false);
 expect(scrolling.needsFrame('dial',end)).toBe(true);
 await frame(end);
 expect(scrolling.needsFrame('dial',end+HOLD-1)).toBe(false);
 expect(scrolling.needsFrame('dial',end+HOLD+1)).toBe(true);
 await frame(end+HOLD+1);
 expect(scrolling.needsFrame('dial',end+HOLD+INTERVAL)).toBe(false);
 scrolling.clear('dial');
 expect(scrolling.needsFrame('dial',end+HOLD*2+INTERVAL)).toBe(false);
});

test('turning scrolling off fixes long text at the start and on restarts its hold independently per action',async()=>{
 const scrolling=new ScrollingText();
 const frame=(id,scroll,now)=>scrolling.frame(id,'title',text,{...style,scroll},'A',now);
 const first=await frame('one',undefined,0);
 await frame('two',true,0);
 expect((await frame('one',undefined,HOLD+500)).offset>0).toBeTruthy();
 const moving=await frame('two',true,HOLD+500);
 expect(moving.offset>0).toBeTruthy();
 const stopped=await frame('two',false,HOLD+500);
 expect(stopped.image).toBe(first.image);expect(stopped.offset).toBe(0);expect(stopped.distance>0).toBeTruthy();
 expect(scrolling.active, 'other actions keep animating').toBe(true);
 scrolling.clear('one');expect(scrolling.active).toBe(false);
 expect((await frame('two',false,50000)).image).toBe(stopped.image);
 expect(scrolling.active).toBe(false);
 expect((await frame('two',true,50000)).offset).toBe(0);
 expect(scrolling.active).toBe(true);
 expect((await frame('two',true,50000+HOLD-1)).offset).toBe(0);
 expect((await frame('two',true,50000+HOLD+500)).offset>0).toBeTruthy();
});

test('successive 10fps frames preserve scroll speed and the same shaped glyphs',async()=>{
 const scrolling=new ScrollingText();
 const frame=now=>scrolling.frame('dial','title',text,style,'A',now);
 const first=await frame(0),next=await frame(HOLD+INTERVAL);
 const step=SPEED*INTERVAL/1000;
 expect(INTERVAL).toBe(100);expect(next.offset).toBe(step);expect(first.image).not.toBe(next.image);
 const a=await pixels(first.image),b=await pixels(next.image);
 for(let y=0;y<style.height;y++) {
  const row=y*style.width*4;
  expect(b.data.subarray(row,row+(style.width-step)*4)).toStrictEqual(a.data.subarray(row+step*4,row+style.width*4));
 }
 for(let i=2;i<=20;i++) expect((await frame(HOLD+i*INTERVAL)).offset).toBe(i*step);
});

test('fields and actions have independent clocks; changes and disappearance reset and release animation',async()=>{
 const scrolling=new ScrollingText();
 const frame=(id,field,identity,now)=>scrolling.frame(id,field,text,style,identity,now);
 await frame('one','title','A',0);await frame('one','artist','A',500);await frame('two','title','A',1000);
 expect((await frame('one','title','A',HOLD+500)).offset).toBe(15);
 expect((await frame('one','artist','A',HOLD+500)).offset).toBe(0);
 expect((await frame('two','title','A',HOLD+500)).offset).toBe(0);
 expect((await frame('one','title','B',HOLD+1000)).offset).toBe(0);
 scrolling.clear('one');scrolling.clear('two');expect(scrolling.active).toBe(false);
 const pending=frame('gone','title','A',0);scrolling.clear('gone');await pending;
 expect(scrolling.active).toBe(false);
});

test('markup, Japanese, combining characters and emoji render as a bounded PNG',async()=>{
 const scrolling=new ScrollingText();
 const frame=await scrolling.frame('dial','title','<b>A&B</b> か\u3099 👨‍👩‍👧‍👦 🇯🇵 🎵 終点',style,'A',0);
 const image=await pixels(frame.image);
 expect(image.info.width).toBe(style.width);expect(image.info.height).toBe(style.height);
 expect(image.data.some(value=>value>0)).toBeTruthy();
 scrolling.clear('dial');expect(scrolling.active).toBe(false);
});

test('Play / Pause text scrolls over stable album artwork and remains inside its image',async()=>{
 const scrolling=new ScrollingText(),keyStyle={width:128,height:24,fontSize:22,scale:2};
 const title=await scrolling.frame('key','title',text,keyStyle,'A',0);
 const artist=await scrolling.frame('key','artist','Artist',{width:128,height:22,fontSize:18},'A',0);
 const target=await scrolling.frame('key','target','Music',{width:128,height:18,fontSize:16},'A',0);
 const artwork='data:image/png;base64,'+(await sharp({create:{width:144,height:144,channels:4,background:'#7f40b0'}}).png().toBuffer()).toString('base64');
 const render=async title=>pixels(await controlImage('play-pause',target.image,title,undefined,false,false,false,{artwork,artist:artist.image}));
 const first=await render(title.image);
 const nextTitle=await scrolling.frame('key','title',text,keyStyle,'A',HOLD+INTERVAL);
 const next=await render(nextTitle.image);
 expect(first.info.width).toBe(144);expect(first.info.height).toBe(144);
 expect(first.data.subarray(0,144*72*4)).toStrictEqual(next.data.subarray(0,144*72*4));
 expect(first.data).not.toStrictEqual(next.data);
});

test('adding emoji does not resize the surrounding text',async()=>{
 const scrolling=new ScrollingText(),fontStyle={width:200,height:22,fontSize:14};
 const plain=await scrolling.frame('font','plain','ABCD',fontStyle,'A',0);
 const mixed=await scrolling.frame('font','mixed','ABCD 🧑‍🎤',fontStyle,'A',0);
 const prefix=async image=>{
  const cropped=await sharp(Buffer.from(image.split(',')[1],'base64')).extract({left:0,top:0,width:28,height:22}).png().toBuffer();
  return sharp(cropped).trim().ensureAlpha().raw().toBuffer({resolveWithObject:true});
 };
 const a=await prefix(plain.image),b=await prefix(mixed.image);
 expect(a.info.width).toBe(b.info.width);expect(a.info.height).toBe(b.info.height);
 expect(a.data).toStrictEqual(b.data);
});

test('application badge changes and clears without changing album pixels elsewhere',async()=>{
 const image=async (width,height,color)=>'data:image/png;base64,'+(await sharp({create:{width,height,channels:4,background:color}}).png().toBuffer()).toString('base64');
 const art=await image(144,144,'green');
 const render=async icon=>pixels(await controlImage('play-pause',undefined,undefined,icon,false,false,false,{artwork:art}));
 const first=await render(await image(28,28,'red')),next=await render(await image(28,28,'blue')),cleared=await render(undefined);
 const at=(frame,x,y)=>[...frame.data.subarray((y*144+x)*4,(y*144+x)*4+4)];
 expect(at(first,120,16)).toStrictEqual([255,0,0,255]);expect(at(next,120,16)).toStrictEqual([0,0,255,255]);
 expect(at(cleared,120,16)).toStrictEqual([0,128,0,255]);
 expect(at(first,72,40)).toStrictEqual(at(next,72,40));
});

test('Play / Pause can hide title, artist and application icon independently',async()=>{
 const image=async (width,height,color)=>'data:image/png;base64,'+(await sharp({create:{width,height,channels:4,background:color}}).png().toBuffer()).toString('base64');
 const art=await image(144,144,'#7f40b0'),text=await image(1,1,'white'),icon=await image(28,28,'red');
 const render=async (title,artist,appIcon)=>pixels(await controlImage('play-pause',undefined,title,appIcon,false,false,false,{artwork:art,artist}));
 const at=(frame,x,y)=>[...frame.data.subarray((y*144+x)*4,(y*144+x)*4+4)];
 const all=await render(text,text,icon);
 const none=await render();
 expect(none.data, 'artwork-only keys preserve the original pixels').toStrictEqual((await pixels(art)).data);
 const noTitle=await render(undefined,text,icon);
 expect(at(noTitle,8,79)).toStrictEqual(at(all,9,79));
 expect(at(noTitle,8,108)).toStrictEqual(at(all,8,108));
 const noArtist=await render(text,undefined,icon);
 expect(at(noArtist,8,108)).toStrictEqual(at(all,9,108));
 expect(at(noArtist,8,79)).toStrictEqual(at(all,8,79));
 const noIcon=await render(text,text);
 expect(at(noIcon,120,16)).toStrictEqual(at(none,120,16));
 const blank=await pixels(await controlImage('play-pause',undefined,undefined,undefined,false));
 expect(blank.data.every((value,index)=>value===[16,16,24,255][index%4])).toBeTruthy();
});

test('clearField stops only the cleared field animation and preserves other active fields',async()=>{
 const scrolling=new ScrollingText();
 await scrolling.frame('key','title',text,style,'A',0);
 await scrolling.frame('key','artist',text,style,'A',0);
 expect(scrolling.active).toBe(true);
 scrolling.clearField('key','artist');
 expect(scrolling.active, 'other scrolling fields continue animating').toBe(true);
 scrolling.clearField('key','title');
 expect(scrolling.active, 'clearing the last field stops animation').toBe(false);
 scrolling.clearField('missing','artist');
});

test('a failed strip from a prior appearance leaves current scrolling intact',async()=>{
 const originalToBuffer=sharp.prototype.toBuffer;
 let failOldStrip;
 vi.spyOn(sharp.prototype,'toBuffer').mockImplementation(function(options){
  if(options?.resolveWithObject&&!failOldStrip) {
   return new Promise((_,reject)=>{failOldStrip=reject;});
  }
  return originalToBuffer.call(this,options);
 });
 const scrolling=new ScrollingText();
 const oldFrame=scrolling.frame('key','artist',text,style,'old',0);
 const rejected=expect(oldFrame).rejects.toThrow(/strip failed/);
 scrolling.clear('key');
 await scrolling.frame('key','artist',text,style,'new',0);
 expect(scrolling.active).toBe(true);
 failOldStrip(new Error('strip failed'));
 await rejected;
 scrolling.clear('key');
 expect(scrolling.active, 'the new appearance can still clear its own animation').toBe(false);
});

