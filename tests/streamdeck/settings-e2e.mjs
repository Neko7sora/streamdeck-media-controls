import {expect} from 'vitest';
import {chromium} from 'playwright';
import {withChromium} from '../support/chromium.mjs';
import {fileURLToPath} from 'node:url';

const noIcue=import.meta.main && process.argv.includes('--no-icue');
const directory=noIcue?'../../dist/no-icue/dev.n7s.media-controls.sdPlugin':'../../app/src/plugin';
const settingsPage=new URL(`${directory}/ui/settings.html`,import.meta.url);

// Render the real property inspector with a fake Stream Deck socket. Never
// register a native host or change the user's installed plugin preferences.
const languages=['ja','en'];
async function checkSettings(language, {browser}) {
  await using page=await browser.newPage({viewport:{width:360,height:900},locale:language});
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
  expect(await page.locator('#icue-settings').count()).toBe(noIcue?0:1);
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
  expect(await page.locator('#show-progress').isVisible()).toBe(true);
  expect(await page.locator('#show-dial-info').isVisible()).toBe(false);
  expect(await page.locator('#dial-settings').isVisible()).toBe(false);
  expect(await page.locator('#show-playback-rate').isChecked()).toBe(true);
  await page.locator('#show-playback-rate').uncheck();
  expect(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.showPlaybackRate)).toBe(false);
  await page.locator('#show-progress').focus();await page.keyboard.press('Space');
  expect(await page.locator('#show-progress').isChecked()).toBe(false);
  expect(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.showProgress)).toBe(false);
  await page.locator('#chrome-setup-link').click();
  await page.locator('#setup-guide').click();
  const help=await page.evaluate(()=>window.sent.at(-1));
  expect(help.event).toBe('openUrl');
  expect(help.payload.url).toBe(new URL('https://github.com/Neko7sora/streamdeck-media-controls/blob/main/docs/faq.ja.md#chrome-連携').href);
  expect(await page.locator('#chrome-enabled').isEnabled()).toBe(true);
  expect(await page.locator('#chrome-extension-id').inputValue()).toBe('a'.repeat(32));
  await page.locator('#chrome-enabled').focus();await page.keyboard.press('Space');
  const request=await page.evaluate(()=>sent.at(-1).payload);
  expect(request.request).toBe('setChromeIntegration');expect(request.enabled).toBe(false);
  expect(await page.locator('#register-chrome').isDisabled()).toBe(true);
  await page.evaluate(requestId=>receive({response:'chromeIntegration',requestId,chromeIntegration:{enabled:false,ready:true,state:'disabled',extensionId:'a'.repeat(32)},chromeConnection:{state:'unavailable'}}),request.requestId);
  expect(await page.locator('#chrome-enabled').isChecked()).toBe(false);
  expect(await page.locator('#chrome-connection').getAttribute('data-state')).toBe('disabled');
  await page.locator('#chrome-extension-id').fill('b'.repeat(32));
  await page.locator('#chrome-extension-id').press('Enter');
  const register=await page.evaluate(()=>sent.at(-1).payload);
  expect(register.request).toBe('registerChromeHost');expect(register.extensionId).toBe('b'.repeat(32));
  await page.evaluate(requestId=>receive({response:'chromeHostRegistration',requestId,status:'registered',message:'OK',chromeIntegration:{enabled:true,ready:true,state:'running',extensionId:'b'.repeat(32)},chromeConnection:{state:'disconnected'}}),register.requestId);
  expect(await page.locator('#chrome-enabled').isChecked()).toBe(true);
  expect(await page.locator('#chrome-enabled').isEnabled()).toBe(true);
  for(const width of [280,320,420]) {
    await page.setViewportSize({width,height:900});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), `${language} ${width}: horizontal overflow`).toBe(true);
  }
  if(import.meta.main && process.argv.includes('--screenshot')&&language==='ja') {
    await page.setViewportSize({width:360,height:1100});
    await page.locator('#chrome-setup').screenshot({path:fileURLToPath(new URL('../.generated/chrome-settings.png',import.meta.url))});
  }
  await page.evaluate(()=>window.connectInspector('playback-time'));
  expect(await page.locator('#target-note').textContent()).toMatch(/1[倍×]/);
  await page.evaluate(()=>window.connectInspector('seek-forward'));
  expect(await page.locator('#seek-step').inputValue()).toBe('5');
  expect(await page.locator('#dial-mode').isVisible()).toBe(false);
  await page.locator('#speed-key').selectOption('adjust');
  expect(await page.locator('#seek-step').isVisible()).toBe(false);
  await page.locator('#speed-step').selectOption('0.1');
  expect(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.speedStep)).toBe(0.1);
  await page.locator('#speed-key').selectOption('seek');
  expect(await page.locator('#speed-step').isVisible()).toBe(false);
  await page.locator('#seek-step').selectOption('10');
  expect(await page.evaluate(()=>sent.findLast(message=>message.event==='setSettings').payload.seekStep)).toBe(10);
  await page.evaluate(()=>window.connectInspector('now-playing-dial'));
  expect(await page.locator('#dial-press').count()).toBe(0);
  await page.locator('#hide-all').click();
  expect(await page.locator('#show-pip').isChecked()).toBe(false);
  expect(await page.locator('#show-progress').isChecked()).toBe(false);
  await page.locator('#show-all').click();
  expect(await page.locator('#show-pip').isChecked()).toBe(true);
  expect(errors).toStrictEqual([]);
}

if (import.meta.main) {
  await using browser=await chromium.launch();
  for (const language of languages) await checkSettings(language, {browser});
  console.log(`Settings Chromium (${noIcue?'without iCUE':'full plugin'}): Japanese/English, keyboard disconnect, registration, display controls and widths 280/320/420 passed.`);
} else {
  const test = withChromium();
  test.for(languages)('property inspector in %s: keyboard, registration, display controls and narrow layouts', checkSettings);
}
