import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {fileURLToPath} from 'node:url';

const noIcue=process.argv.includes('--no-icue');
const directory=noIcue?'../../dist/no-icue/dev.n7s.media-controls.sdPlugin':'../../app/src/plugin';
const settingsPage=new URL(`${directory}/ui/settings.html`,import.meta.url);

// Render the real property inspector with a fake Stream Deck socket. Never
// register a native host or change the user's installed plugin preferences.
const browser=await chromium.launch({headless:true});
try {
  for(const language of ['ja','en']) {
    const page=await browser.newPage({viewport:{width:360,height:900},locale:language});
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.addInitScript(()=>{
      window.sent=[];
      window.WebSocket=class {
        static OPEN=1;readyState=0;
        constructor(){window.mockSocket=this;}
        send(raw){window.sent.push(JSON.parse(raw));}
      };
    });
    await page.goto(settingsPage.href);
    assert.equal(await page.locator('#icue-settings').count(),noIcue?0:1);
    await page.evaluate(({language,noIcue})=>{
      window.connectInspector=name=>{
        window.connectElgatoStreamDeckSocket(1234,'context','registerPropertyInspector',JSON.stringify({application:{language}}),JSON.stringify({action:`dev.n7s.media-controls.${name}`,payload:{settings:{},controller:'Keypad'}}));
        mockSocket.readyState=1;mockSocket.onopen();
      };
      window.connectInspector('playback-time');
      window.receive=payload=>mockSocket.onmessage({data:JSON.stringify({event:'sendToPropertyInspector',payload})});
      receive({protocol:2,chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:'a'.repeat(32)},chromeConnection:{state:'connected',sessions:1},
        ...(noIcue?{}:{icueIntegration:{enabled:false,ready:true,state:'disabled'}})});
    },{language,noIcue});
    await page.locator('#appearance-settings summary').click();
    assert.equal(await page.locator('#show-progress').isVisible(),true);
    assert.equal(await page.locator('#show-dial-info').isVisible(),false);
    assert.equal(await page.locator('#dial-settings').isVisible(),false);
    assert.equal(await page.locator('#show-playback-rate').isChecked(),true);
    await page.locator('#show-playback-rate').uncheck();
    assert.equal(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.showPlaybackRate),false);
    await page.locator('#show-progress').focus();await page.keyboard.press('Space');
    assert.equal(await page.locator('#show-progress').isChecked(),false);
    assert.equal(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.showProgress),false);
    await page.locator('#chrome-setup-link').click();
    await page.locator('#setup-guide').click();
    const help=await page.evaluate(()=>window.sent.at(-1));
    assert.equal(help.event,'openUrl');
    assert.equal(help.payload.url,new URL('https://github.com/Neko7sora/streamdeck-media-controls/blob/main/docs/faq.ja.md#chrome-連携').href);
    assert.equal(await page.locator('#chrome-enabled').isEnabled(),true);
    assert.equal(await page.locator('#chrome-extension-id').inputValue(),'a'.repeat(32));
    await page.locator('#chrome-enabled').focus();await page.keyboard.press('Space');
    const request=await page.evaluate(()=>sent.at(-1).payload);
    assert.equal(request.request,'setChromeIntegration');assert.equal(request.enabled,false);
    assert.equal(await page.locator('#register-chrome').isDisabled(),true);
    await page.evaluate(requestId=>receive({response:'chromeIntegration',requestId,chromeIntegration:{enabled:false,ready:true,state:'disabled',extensionId:'a'.repeat(32)},chromeConnection:{state:'unavailable'}}),request.requestId);
    assert.equal(await page.locator('#chrome-enabled').isChecked(),false);
    assert.equal(await page.locator('#chrome-connection').getAttribute('data-state'),'disabled');
    await page.locator('#chrome-extension-id').fill('b'.repeat(32));
    await page.locator('#chrome-extension-id').press('Enter');
    const register=await page.evaluate(()=>sent.at(-1).payload);
    assert.equal(register.request,'registerChromeHost');assert.equal(register.extensionId,'b'.repeat(32));
    await page.evaluate(requestId=>receive({response:'chromeHostRegistration',requestId,status:'registered',message:'OK',chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:'b'.repeat(32)},chromeConnection:{state:'disconnected'}}),register.requestId);
    assert.equal(await page.locator('#chrome-enabled').isChecked(),true);
    assert.equal(await page.locator('#chrome-enabled').isEnabled(),true);
    for(const width of [280,320,420]) {
      await page.setViewportSize({width,height:900});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,`${language} ${width}: horizontal overflow`);
    }
    if(process.argv.includes('--screenshot')&&language==='ja') {
      await page.setViewportSize({width:360,height:1100});
      await page.locator('#chrome-setup').screenshot({path:fileURLToPath(new URL('../.generated/chrome-settings.png',import.meta.url))});
    }
    await page.evaluate(()=>window.connectInspector('playback-time'));
    assert.match(await page.locator('#target-note').textContent(),/1[倍×]/);
    await page.evaluate(()=>window.connectInspector('seek-forward'));
    assert.equal(await page.locator('#seek-step').inputValue(),'5');
    assert.equal(await page.locator('#dial-mode').isVisible(),false);
    await page.locator('#speed-key').selectOption('adjust');
    assert.equal(await page.locator('#seek-step').isVisible(),false);
    await page.locator('#speed-step').selectOption('0.1');
    assert.equal(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.speedStep),0.1);
    await page.locator('#speed-key').selectOption('seek');
    assert.equal(await page.locator('#speed-step').isVisible(),false);
    await page.locator('#seek-step').selectOption('10');
    assert.equal(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.seekStep),10);
    await page.evaluate(()=>window.connectInspector('now-playing-dial'));
    assert.equal(await page.locator('#dial-press').count(),0);
    await page.locator('#hide-all').click();
    assert.equal(await page.locator('#show-pip').isChecked(),false);
    assert.equal(await page.locator('#show-progress').isChecked(),false);
    await page.locator('#show-all').click();
    assert.equal(await page.locator('#show-pip').isChecked(),true);
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log(`Settings Chromium (${noIcue?'without iCUE':'full plugin'}): Japanese/English, keyboard disconnect, registration, display controls and widths 280/320/420 passed.`);
} finally {await browser.close();}
