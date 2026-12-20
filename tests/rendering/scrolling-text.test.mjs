import {test} from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {load} from '../support/load.mjs';
const {ScrollingText}=await load('rendering/scrolling-text');
const {SCROLL_HOLD_MS:HOLD,SCROLL_PIXELS_PER_SECOND:SPEED,DISPLAY_UPDATE_INTERVAL_MS:INTERVAL}=await load('rendering/display-guidelines');
const {controlImage}=await load('rendering/control-image');
const style={width:60,height:22,fontSize:14};
const text='春夏秋冬東西南北朝昼夕夜';
const pixels=image=>sharp(Buffer.from(image.split(',')[1],'base64')).ensureAlpha().raw().toBuffer({resolveWithObject:true});

test('short and empty text stay still without enabling the animation clock',async()=>{
 const scrolling=new ScrollingText(),wide={...style,width:188};
 const a=await scrolling.frame('key','title',' Hello\nworld ',wide,'A',0);
 const b=await scrolling.frame('key','title',' Hello\nworld ',wide,'A',50000);
 assert.equal(a.distance,0);assert.equal(a.image,b.image);assert.equal(scrolling.active,false);
 const empty=await pixels((await scrolling.frame('key','artist','',style,'A',0)).image);
 assert.equal(empty.info.width,style.width);assert.equal(empty.info.height,style.height);
 assert.ok(empty.data.every(value=>value===0));
});

test('long text holds both ends and reaches the entire suffix before looping',async()=>{
 const scrolling=new ScrollingText();
 const frame=now=>scrolling.frame('dial','title',text,style,'A',now);
 const first=await frame(0);
 assert.ok(first.distance>30);assert.equal(first.offset,0);assert.equal(scrolling.active,true);
 assert.equal((await frame(HOLD-1)).image,first.image);
 const end=HOLD+first.distance/SPEED*1000;
 const last=await frame(end+1);
 assert.equal(last.offset,first.distance);
 assert.equal((await frame(end+HOLD-1)).image,last.image);
 assert.equal((await frame(end+HOLD+1)).image,first.image);
});

test('animation wakes only the display whose next pixel offset changed, including after a hold',async()=>{
 const scrolling=new ScrollingText();
 const frame=now=>scrolling.frame('dial','title',text,style,'A',now);
 const first=await frame(0);
 await scrolling.frame('static','title',text,{...style,scroll:false},'A',0);
 const end=HOLD+first.distance/SPEED*1000;
 for(let now=0;now<=HOLD;now+=INTERVAL) assert.equal(scrolling.needsFrame('dial',now),false);
 assert.equal(scrolling.needsFrame('static',HOLD+INTERVAL),false);
 assert.equal(scrolling.needsFrame('dial',HOLD+INTERVAL),true);
 await frame(HOLD+INTERVAL);
 assert.equal(scrolling.needsFrame('dial',HOLD+INTERVAL+1),false);
 assert.equal(scrolling.needsFrame('dial',end),true);
 await frame(end);
 assert.equal(scrolling.needsFrame('dial',end+HOLD-1),false);
 assert.equal(scrolling.needsFrame('dial',end+HOLD+1),true);
 await frame(end+HOLD+1);
 assert.equal(scrolling.needsFrame('dial',end+HOLD+INTERVAL),false);
 scrolling.clear('dial');
 assert.equal(scrolling.needsFrame('dial',end+HOLD*2+INTERVAL),false);
});

test('turning scrolling off fixes long text at the start and on restarts its hold independently per action',async()=>{
 const scrolling=new ScrollingText();
 const frame=(id,scroll,now)=>scrolling.frame(id,'title',text,{...style,scroll},'A',now);
 const first=await frame('one',undefined,0);
 await frame('two',true,0);
 assert.ok((await frame('one',undefined,HOLD+500)).offset>0);
 const moving=await frame('two',true,HOLD+500);
 assert.ok(moving.offset>0);
 const stopped=await frame('two',false,HOLD+500);
 assert.equal(stopped.image,first.image);assert.equal(stopped.offset,0);assert.ok(stopped.distance>0);
 assert.equal(scrolling.active,true,'other actions keep animating');
 scrolling.clear('one');assert.equal(scrolling.active,false);
 assert.equal((await frame('two',false,50000)).image,stopped.image);
 assert.equal(scrolling.active,false);
 assert.equal((await frame('two',true,50000)).offset,0);
 assert.equal(scrolling.active,true);
 assert.equal((await frame('two',true,50000+HOLD-1)).offset,0);
 assert.ok((await frame('two',true,50000+HOLD+500)).offset>0);
});

test('successive 10fps frames preserve scroll speed and the same shaped glyphs',async()=>{
 const scrolling=new ScrollingText();
 const frame=now=>scrolling.frame('dial','title',text,style,'A',now);
 const first=await frame(0),next=await frame(HOLD+INTERVAL);
 const step=SPEED*INTERVAL/1000;
 assert.equal(INTERVAL,100);assert.equal(next.offset,step);assert.notEqual(first.image,next.image);
 const a=await pixels(first.image),b=await pixels(next.image);
 for(let y=0;y<style.height;y++) {
  const row=y*style.width*4;
  assert.deepEqual(b.data.subarray(row,row+(style.width-step)*4),a.data.subarray(row+step*4,row+style.width*4));
 }
 for(let i=2;i<=20;i++) assert.equal((await frame(HOLD+i*INTERVAL)).offset,i*step);
});

test('fields and actions have independent clocks; changes and disappearance reset and release animation',async()=>{
 const scrolling=new ScrollingText();
 const frame=(id,field,identity,now)=>scrolling.frame(id,field,text,style,identity,now);
 await frame('one','title','A',0);await frame('one','artist','A',500);await frame('two','title','A',1000);
 assert.equal((await frame('one','title','A',HOLD+500)).offset,15);
 assert.equal((await frame('one','artist','A',HOLD+500)).offset,0);
 assert.equal((await frame('two','title','A',HOLD+500)).offset,0);
 assert.equal((await frame('one','title','B',HOLD+1000)).offset,0);
 scrolling.clear('one');scrolling.clear('two');assert.equal(scrolling.active,false);
 const pending=frame('gone','title','A',0);scrolling.clear('gone');await pending;
 assert.equal(scrolling.active,false);
});

test('markup, Japanese, combining characters and emoji render as a bounded PNG',async()=>{
 const scrolling=new ScrollingText();
 const frame=await scrolling.frame('dial','title','<b>A&B</b> か\u3099 👨‍👩‍👧‍👦 🇯🇵 🎵 終点',style,'A',0);
 const image=await pixels(frame.image);
 assert.equal(image.info.width,style.width);assert.equal(image.info.height,style.height);
 assert.ok(image.data.some(value=>value>0));
 scrolling.clear('dial');assert.equal(scrolling.active,false);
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
 assert.equal(first.info.width,144);assert.equal(first.info.height,144);
 assert.deepEqual(first.data.subarray(0,144*72*4),next.data.subarray(0,144*72*4));
 assert.notDeepEqual(first.data,next.data);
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
 assert.equal(a.info.width,b.info.width);assert.equal(a.info.height,b.info.height);
 assert.deepEqual(a.data,b.data);
});

test('application badge changes and clears without changing album pixels elsewhere',async()=>{
 const image=async (width,height,color)=>'data:image/png;base64,'+(await sharp({create:{width,height,channels:4,background:color}}).png().toBuffer()).toString('base64');
 const art=await image(144,144,'green');
 const render=async icon=>pixels(await controlImage('play-pause',undefined,undefined,icon,false,false,false,{artwork:art}));
 const first=await render(await image(28,28,'red')),next=await render(await image(28,28,'blue')),cleared=await render(undefined);
 const at=(frame,x,y)=>[...frame.data.subarray((y*144+x)*4,(y*144+x)*4+4)];
 assert.deepEqual(at(first,120,16),[255,0,0,255]);assert.deepEqual(at(next,120,16),[0,0,255,255]);
 assert.deepEqual(at(cleared,120,16),[0,128,0,255]);
 assert.deepEqual(at(first,72,40),at(next,72,40));
});

test('Play / Pause can hide title, artist and application icon independently',async()=>{
 const image=async (width,height,color)=>'data:image/png;base64,'+(await sharp({create:{width,height,channels:4,background:color}}).png().toBuffer()).toString('base64');
 const art=await image(144,144,'#7f40b0'),text=await image(1,1,'white'),icon=await image(28,28,'red');
 const render=async (title,artist,appIcon)=>pixels(await controlImage('play-pause',undefined,title,appIcon,false,false,false,{artwork:art,artist}));
 const at=(frame,x,y)=>[...frame.data.subarray((y*144+x)*4,(y*144+x)*4+4)];
 const all=await render(text,text,icon);
 const none=await render();
 assert.deepEqual(none.data,(await pixels(art)).data,'artwork-only keys preserve the original pixels');
 const noTitle=await render(undefined,text,icon);
 assert.deepEqual(at(noTitle,8,79),at(all,9,79));
 assert.deepEqual(at(noTitle,8,108),at(all,8,108));
 const noArtist=await render(text,undefined,icon);
 assert.deepEqual(at(noArtist,8,108),at(all,9,108));
 assert.deepEqual(at(noArtist,8,79),at(all,8,79));
 const noIcon=await render(text,text);
 assert.deepEqual(at(noIcon,120,16),at(none,120,16));
 const blank=await pixels(await controlImage('play-pause',undefined,undefined,undefined,false));
 assert.ok(blank.data.every((value,index)=>value===[16,16,24,255][index%4]));
});

test('clearField stops only the cleared field animation and preserves other active fields',async()=>{
 const scrolling=new ScrollingText();
 await scrolling.frame('key','title',text,style,'A',0);
 await scrolling.frame('key','artist',text,style,'A',0);
 assert.equal(scrolling.active,true);
 scrolling.clearField('key','artist');
 assert.equal(scrolling.active,true,'other scrolling fields continue animating');
 scrolling.clearField('key','title');
 assert.equal(scrolling.active,false,'clearing the last field stops animation');
 scrolling.clearField('missing','artist');
});

test('a failed strip from a prior appearance leaves current scrolling intact',async t=>{
 const originalToBuffer=sharp.prototype.toBuffer;
 let failOldStrip;
 t.mock.method(sharp.prototype,'toBuffer',function(options){
  if(options?.resolveWithObject&&!failOldStrip) {
   return new Promise((_,reject)=>{failOldStrip=reject;});
  }
  return originalToBuffer.call(this,options);
 });
 const scrolling=new ScrollingText();
 const oldFrame=scrolling.frame('key','artist',text,style,'old',0);
 const rejected=assert.rejects(oldFrame,/strip failed/);
 scrolling.clear('key');
 await scrolling.frame('key','artist',text,style,'new',0);
 assert.equal(scrolling.active,true);
 failOldStrip(new Error('strip failed'));
 await rejected;
 scrolling.clear('key');
 assert.equal(scrolling.active,false,'the new appearance can still clear its own animation');
});

