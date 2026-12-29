import {expect, test} from 'vitest';
import {load,mockModules} from '../support/load.mjs';

test('concurrent Chrome and iCUE saves merge into the latest global settings, and failures do not block later writes',async()=>{
  const driver={saved:{other:'keep'},reads:0,async read(){this.reads++;await new Promise(r=>setImmediate(r));return structuredClone(this.saved);},async write(value){if(this.fail) throw Error('save failed');this.saved=value;}};
  globalThis.__settingsTest=driver;
  const ports=mockModules({
    "@elgato/streamdeck":`const d=globalThis.__settingsTest;export default {settings:{getGlobalSettings:()=>d.read(),setGlobalSettings:v=>d.write(v)}};`
  });
  try {
    const {updatePluginSettings}=await load('streamdeck/plugin-settings',[ports]);
    await Promise.all([updatePluginSettings({chromeBridgeEnabled:false}),updatePluginSettings({icueBridgeEnabled:false}),updatePluginSettings({chromeExtensionId:'a'.repeat(32)})]);
    expect(driver.saved).toStrictEqual({other:'keep',chromeBridgeEnabled:false,icueBridgeEnabled:false,chromeExtensionId:'a'.repeat(32)});
    driver.fail=true;await expect(updatePluginSettings({chromeBridgeEnabled:true})).rejects.toThrow(/save failed/);
    driver.fail=false;await updatePluginSettings({icueBridgeEnabled:true});
    expect(driver.saved.chromeBridgeEnabled).toBe(false);expect(driver.saved.icueBridgeEnabled).toBe(true);
  } finally {delete globalThis.__settingsTest;}
});
