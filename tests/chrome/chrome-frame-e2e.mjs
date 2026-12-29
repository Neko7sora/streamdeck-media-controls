import {expect} from 'vitest';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {chromium} from 'playwright';

// A disposable browser with routed fixtures; no real sites or native hosts.
const profile=await mkdtemp(join(tmpdir(),'media-bridge-frames-'));
let context;
try {
  const extension=resolve('app/chrome-extension');
  context=await chromium.launchPersistentContext(profile,{
    channel:'chromium',headless:true,
    args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]
  });
  const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker');
  await worker.evaluate(()=>{
    chrome.runtime.connectNative=()=>{throw new Error('E2E: native host unavailable');};
  });
  const comparisons=await worker.evaluate(async()=>{
    async function sample(width,height,color,pattern=false,mirror=false,type='image/png') {
      const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d');
      if(mirror) {ctx.translate(width,0);ctx.scale(-1,1);}
      ctx.fillStyle=color;ctx.fillRect(0,0,width,height);
      if(pattern) {
        ctx.fillStyle='#cc3311';ctx.fillRect(width*0.1,height*0.2,width*0.25,height*0.3);
        ctx.fillStyle='#228822';ctx.fillRect(width*0.6,height*0.1,width*0.2,height*0.7);
      }
      return artworkSample(await canvas.convertToBlob({type,quality:0.5}));
    }
    const media=await sample(160,90,'#246688'),pattern=await sample(160,90,'#246688',true);
    return {
      matchingLarger:artworkUpgrade(media,await sample(320,180,'#246688')),
      differentLarger:artworkUpgrade(media,await sample(320,180,'#bb4422')),
      matchingEqual:artworkUpgrade(media,await sample(160,90,'#246688')),
      matchingSmaller:artworkUpgrade(media,await sample(80,45,'#246688')),
      matchingPattern:artworkUpgrade(pattern,await sample(320,180,'#246688',true)),
      matchingCompressed:artworkUpgrade(pattern,await sample(320,180,'#246688',true,false,'image/jpeg')),
      mirroredPattern:artworkUpgrade(pattern,await sample(320,180,'#246688',true,true))
    };
  });
  expect(comparisons).toStrictEqual({matchingLarger:true,differentLarger:false,matchingEqual:false,matchingSmaller:false,
    matchingPattern:true,matchingCompressed:true,mirroredPattern:false});
  await context.route('https://media.test/**',route=>route.fulfill({
    contentType:'text/html',body:`<!doctype html><head><title>Frame fixture</title>
      <meta property="og:title" content="Fixture track">
      <meta property="og:url" content="${route.request().url()}">
      <meta property="og:image" content="/cover.jpg">
      <meta property="og:image:width" content="1280">
      <meta property="og:image:height" content="720">
      </head><body><video src="data:video/mp4;base64,"></video>
      <script>
        window.bridgeMessages=[];window.bridgeTransports=[];
        window.addEventListener('message',event=>{
          if(event.source===window&&event.data?.kind==='__streamdeck_media_metadata_v1__')
            bridgeMessages.push({origin:event.origin,media:event.data.media});
          if(event.source===window&&event.data?.kind==='__streamdeck_media_metadata_v1___transport')
            bridgeTransports.push(event.origin);
        });
        navigator.mediaSession.metadata=new MediaMetadata({title:'Fixture track'});
        document.dispatchEvent(new Event('play'));
      </script>
      ${new URL(route.request().url()).pathname==='/'?`
        <iframe src="/regular"></iframe>
        <iframe sandbox="allow-scripts" src="/sandbox"></iframe>`:''}`
  }));
  const page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
  await page.goto('https://media.test/');
  for(const path of ['/','/regular','/sandbox']) {
    const frame=page.frames().find(frame=>frame.url()===`https://media.test${path}`);
    expect(frame, `${path}: fixture loaded`).toBeTruthy();
    if(path==='/sandbox') {
      expect(await frame.evaluate(()=>({
        origin:window.origin,urlOrigin:location.origin,
        wrapped:Object.hasOwn(navigator.mediaSession,'setPositionState'),
        messages:bridgeMessages.length,transports:bridgeTransports.length
      }))).toStrictEqual({origin:'null',urlOrigin:'https://media.test',wrapped:false,messages:0,transports:0});
    } else {
      await frame.waitForFunction(()=>bridgeMessages.some(message=>message.media.title==='Fixture track'));
      await frame.waitForFunction(()=>bridgeTransports.length>0);
      expect(await frame.evaluate(()=>Object.hasOwn(navigator.mediaSession,'setPositionState'))).toBe(true);
      expect(await frame.evaluate(()=>bridgeMessages.every(message=>message.origin===location.origin))).toBe(true);
      expect(await frame.evaluate(()=>bridgeTransports.every(origin=>origin===location.origin))).toBe(true);
      await frame.evaluate(()=>{
        window.trackCalls=[];
        navigator.mediaSession.setActionHandler('nexttrack',()=>trackCalls.push('old'));
      });
      await frame.waitForFunction(()=>bridgeMessages.at(-1).media.controls?.next);
      const beforeReplacement=await frame.evaluate(()=>{
        const start=bridgeMessages.length;
        const session=navigator.mediaSession;
        session.setActionHandler('nexttrack',null);
        session.setPositionState({duration:60,position:3});
        MediaSession.prototype.setActionHandler.call(session,'nexttrack',details=>trackCalls.push(details.action));
        session.setActionHandler('previoustrack',details=>trackCalls.push(details.action));
        return start;
      });
      await frame.waitForFunction(()=>bridgeMessages.at(-1).media.controls?.previous);
      expect(await frame.evaluate(start=>bridgeMessages.slice(start).every(m=>m.media.controls?.next),beforeReplacement)).toBe(true);
      await frame.evaluate(()=>{
        const {title,browser_media}=bridgeMessages.at(-1).media;
        for(const command of ['next','previous'])
          window.postMessage({kind:'__streamdeck_media_metadata_v1___command',
            command:{id:command,title,target_id:browser_media.target_id,command}},location.origin);
      });
      await frame.waitForFunction(()=>trackCalls.length===2);
      expect(await frame.evaluate(()=>trackCalls)).toStrictEqual(['nexttrack','previoustrack']);
      await frame.evaluate(()=>MediaSession.prototype.setActionHandler.call(navigator.mediaSession,'nexttrack',null));
      await frame.waitForFunction(()=>bridgeMessages.at(-1).media.controls?.next===false);
      const artwork=await frame.evaluate(()=>bridgeMessages.at(-1).media.artwork_candidates);
      expect(artwork).toStrictEqual([{src:'https://media.test/cover.jpg',sizes:'1280x720',type:'',source:'opengraph'}]);
      await frame.evaluate(()=>{
        history.replaceState(null,'',location.pathname+'?track=next');
        document.dispatchEvent(new Event('play'));
      });
      await frame.waitForFunction(()=>bridgeMessages.at(-1).media.artwork_candidates.length===0);
      await frame.evaluate(()=>{
        document.querySelector('meta[property="og:url"]').content=location.href;
        document.querySelector('meta[property="og:image"]').content='/next-cover.jpg';
        document.dispatchEvent(new Event('play'));
      });
      await frame.waitForFunction(()=>bridgeMessages.at(-1).media.artwork_candidates[0]?.src==='https://media.test/next-cover.jpg');
      // The posted snapshot must precede the next message from this page,
      // even without a playback event or a discovery interval.
      const title=await frame.evaluate(async()=>{
        navigator.mediaSession.metadata=new MediaMetadata({title:'Changed while paused'});
        await Promise.resolve();
        return new Promise(resolve=>{
          function receive(event) {
            if(event.source!==window || event.data!=='metadata-check') return;
            window.removeEventListener('message',receive);
            resolve(bridgeMessages.at(-1).media.title);
          }
          window.addEventListener('message',receive);
          window.postMessage('metadata-check',location.origin);
        });
      });
      expect(title).toBe('Changed while paused');
    }
  }
  // Cover the old one-second timer as well as the initial send.
  await page.waitForTimeout(1200);
  expect(errors, 'no postMessage origin mismatch or other script errors').toStrictEqual([]);
  console.log('Frame origins and OGP: regular page/iframe metadata and SPA artwork updates work; opaque HTTPS sandbox stays untouched without console errors.');
} finally {
  await context?.close();
  expect(dirname(profile)).toBe(resolve(tmpdir()));
  expect(basename(profile).startsWith('media-bridge-frames-')).toBeTruthy();
  await rm(profile,{recursive:true,force:true});
}
