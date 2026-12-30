import {expect, test} from 'vitest';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,dirname,basename} from 'node:path';
import {chromium} from 'playwright';

// Uses a disposable profile. It never registers a native host or operates Stream
// Deck. Native messaging and physical device behavior have separate manual checks.
const extension=resolve('app/chrome-extension'),output=resolve('assets/chrome-web-store');
const capture=import.meta.main && process.argv.includes('--screenshots');
if(capture) await mkdir(output,{recursive:true});
const images=[];
const languages=['en','ja'];
async function checkExtension(language) {
  const profile=await mkdtemp(join(tmpdir(),'media-bridge-e2e-'));
  let context;
  try {
    context=await chromium.launchPersistentContext(profile,{
      channel:'chromium',headless:true,locale:language,viewport:{width:1280,height:800},timeout:30000,
      args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`,`--lang=${language}`]
    });
    const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker',{timeout:15000});
    // Host registrations are per Windows user, not per browser profile. Block
    // native calls so this test cannot reach a host registered by the user.
    await worker.evaluate(()=>{
      globalThis.__nativeAttempts=0;
      chrome.runtime.connectNative=()=>{globalThis.__nativeAttempts++;throw new Error('E2E: native host unavailable');};
    });
    const id=new URL(worker.url()).host,base=`chrome-extension://${id}/`;
    const page=await context.newPage(),errors=[],violations=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
    page.setDefaultTimeout(10000);
    await page.addInitScript(()=>document.addEventListener('securitypolicyviolation',event=>{
      console.error(`CSP violation: ${event.effectiveDirective}`);
    }));
    context.on('request',request=>{if(/^https?:/.test(request.url())) violations.push(request.url());});
    await page.goto(base+'options.html');
    await page.waitForFunction(()=>!document.getElementById('enabled').disabled).catch(async error=>{throw new Error(`${error.message}\n${errors.join('\n')}\n${await page.locator('body').innerText()}`);});
    await page.waitForFunction(()=>document.getElementById('connection').dataset.state==='disabled');
    expect(await page.locator('#enabled').isChecked()).toBe(false);
    expect(await page.locator('#save').isDisabled()).toBe(true);
    expect(await page.locator('html').getAttribute('lang')).toBe(language);
    expect(await page.evaluate(()=>chrome.runtime.getManifest().name)).toBe('Stream Deck Media Metadata Bridge (Local)');
    expect(await page.locator('#extension-id').inputValue()).toBe(id);
    expect(await page.locator('#extension-id').getAttribute('readonly')).toBe('');
    const manifest=await page.evaluate(()=>chrome.runtime.getManifest());
    expect(await page.locator('#extension-name').innerText()).toBe(manifest.name);
    expect(await page.locator('#extension-version').innerText()).toBe(manifest.version);
    expect(await page.locator('#copy-extension-id').isDisabled()).toBe(false);
    expect(await page.locator('#sharing-data').isVisible()).toBe(true);
    expect(await page.evaluate(()=>document.querySelector('#enabled').getAttribute('aria-describedby').split(' ').every(id=>!!document.getElementById(id)))).toBe(true);
    // These are real browser screenshots of the disabled first-run state.
    if(capture) {
      const name=`setup-${language}.png`;
      await page.screenshot({path:join(output,name)});
      images.push(name);
    }
    // Verify the click wiring without modifying the user's system clipboard.
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async value=>{globalThis.__copiedId=value;}}}));
    await page.locator('#copy-extension-id').click();
    await page.waitForFunction(()=>!!document.getElementById('copy-id-status').textContent);
    expect(await page.evaluate(()=>globalThis.__copiedId)).toBe(id);
    expect(await page.locator('#copy-extension-id').isDisabled()).toBe(false);
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{throw Error('E2E: clipboard denied');}}}));
    await page.locator('#copy-extension-id').click();
    await page.waitForFunction(()=>document.activeElement===document.getElementById('extension-id'));
    expect(await page.locator('#extension-id').evaluate(input=>input.value.slice(input.selectionStart,input.selectionEnd))).toBe(id);
    await page.evaluate(()=>delete navigator.clipboard);
    // Native checkbox semantics expose switch state without a second ARIA state
    // that can drift from checked. Exercise the keyboard in the real browser.
    await page.locator('#enabled').focus();await page.keyboard.press('Space');
    expect(await page.locator('#enabled').isChecked()).toBe(true);
    expect(await page.locator('#enabled').ariaSnapshot()).toMatch(/switch .*\[checked\]/);
    await page.keyboard.press('Space');
    expect(await page.locator('#enabled').isChecked()).toBe(false);
    const setupOpen=await page.locator('#setup').evaluate(element=>element.open);
    await page.locator('#setup-summary').press('Enter');
    expect(await page.locator('#setup').evaluate(element=>element.open)).toBe(!setupOpen);
    await page.locator('#setup-summary').press('Enter');
    expect(await page.locator('#setup').evaluate(element=>element.open)).toBe(setupOpen);
    for(const colorScheme of ['light','dark']) {
      await page.emulateMedia({colorScheme});
      for(const width of [320,420,1280]) {
        await page.setViewportSize({width,height:800});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), `${language} ${width} ${colorScheme}: horizontal overflow`).toBe(true);
      }
    }
    await page.emulateMedia({colorScheme:'light'});
    await page.setViewportSize({width:1280,height:800});
    const [privacy]=await Promise.all([context.waitForEvent('page'),page.locator('a[href="privacy.html"]').click()]);
    privacy.on('pageerror',error=>errors.push(error.message));
    privacy.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
    await privacy.waitForLoadState();
    expect(await privacy.locator('html').getAttribute('lang')).toBe(language);
    const article=privacy.getByRole('article');
    expect(await article.getByRole('heading',{level:1}).innerText()).toBe(await privacy.title());
    expect(await article.getByRole('heading',{level:2}).evaluateAll(headings=>headings.map(heading=>heading.id))).toStrictEqual([
      'policy-data','policy-network','policy-storage','policy-control','policy-permissions','policy-support','policy-limited-use'
    ]);
    expect(await privacy.locator('#policy-network').isVisible()).toBe(true);
    expect(await privacy.locator('#policy-limited-use').isVisible()).toBe(true);
    expect(await privacy.locator('#policy-support + p').isVisible()).toBe(true);
    expect(await privacy.locator('[data-i18n="extension.policy.support"]').innerText()).toMatch(/GitHub/);
    expect(await privacy.locator('[data-i18n="extension.policy.limitedUse"]').innerText()).toMatch(/Chrome Web Store User Data Policy/);
    expect(await privacy.locator('script[src^="http"]').count()).toBe(0);
    await privacy.setViewportSize({width:320,height:800});
    expect(await privacy.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await privacy.close();
    // Exercise saving without a registered host: the error is presented as a
    // disconnected state and disabling remains available.
    await page.locator('#enabled').check();
    await page.locator('#save').click();
    await page.waitForFunction(()=>document.getElementById('connection').dataset.state==='disconnected');
    expect(await worker.evaluate(()=>globalThis.__nativeAttempts>0)).toBeTruthy();
    expect(await page.evaluate(async()=>(await chrome.storage.local.get('enabled')).enabled)).toBe(true);
    await page.locator('#enabled').uncheck();await page.locator('#save').click();
    await page.waitForFunction(()=>document.getElementById('connection').dataset.state==='disabled');
    await page.reload();await page.waitForFunction(()=>!document.getElementById('enabled').disabled);
    expect(await page.locator('#enabled').isChecked()).toBe(false);
    expect(errors, `${language}: script or CSP errors`).toStrictEqual([]);
    expect(violations, `${language}: no network requests expected`).toStrictEqual([]);
    console.log(`${language}: extension load, default-off, privacy/contact, keyboard and accessible switch state, save/reload, host-unavailable, narrow layout and color schemes OK`);
  } finally {
    await context?.close();
    // mkdtemp returned this exact disposable directory; no user profile is used.
    expect(dirname(profile)).toBe(resolve(tmpdir()));
    expect(basename(profile).startsWith('media-bridge-e2e-')).toBeTruthy();
    await rm(profile,{recursive:true,force:true});
  }
}
if (import.meta.main) {
  for (const language of languages) await checkExtension(language);
} else {
  test.each(languages)('Chrome extension in %s: first run, privacy, keyboard, saving and reconnecting', checkExtension);
}
if(capture) {
  const sources=['app/chrome-extension/manifest.json','app/chrome-extension/options.html','app/chrome-extension/options.css','app/chrome-extension/options.js','app/chrome-extension/localization.js','tests/chrome/chrome-e2e.mjs'];
  await writeFile(join(output,'screenshots.json'),JSON.stringify({
    method:'Playwright Chromium; real extension first-run options page; sending disabled; native host calls stubbed to fail so no user host is contacted',
    sources,images
  },null,2)+'\n');
}
