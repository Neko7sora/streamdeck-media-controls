import {afterEach, expect, test, vi} from 'vitest';
import {settingsSdk} from '../support/streamdeck-settings.mjs';

afterEach(()=>vi.useRealTimers());

async function setup() {
  const driver={
    logs:[], saved:{other:'keep'},
    read:vi.fn(async()=>structuredClone(driver.saved)),
    write:vi.fn(async value=>{driver.saved=value;}),
  };
  vi.resetModules();
  vi.doMock(import('@elgato/streamdeck'),()=>({default:settingsSdk(driver)}));
  const {updatePluginSettings}=await import('../../app/src/streamdeck/plugin-settings.ts');
  return {driver,updatePluginSettings};
}

test('concurrent Chrome and iCUE saves merge into the latest global settings, and failures do not block later writes',async()=>{
  const {driver,updatePluginSettings}=await setup();
  await Promise.all([updatePluginSettings({chromeBridgeEnabled:false}),updatePluginSettings({icueBridgeEnabled:false}),updatePluginSettings({chromeExtensionId:'a'.repeat(32)})]);
  expect(driver.saved).toStrictEqual({other:'keep',chromeBridgeEnabled:false,icueBridgeEnabled:false,chromeExtensionId:'a'.repeat(32)});
  driver.write.mockRejectedValueOnce(Error('save failed'));
  await expect(updatePluginSettings({chromeBridgeEnabled:true})).rejects.toThrow(/save failed/);
  await updatePluginSettings({icueBridgeEnabled:true});
  expect(driver.saved.chromeBridgeEnabled).toBe(false);expect(driver.saved.icueBridgeEnabled).toBe(true);
});

test('a missing SDK response releases queued writes and a late read cannot revert them',async()=>{
  const {driver,updatePluginSettings}=await setup();
  vi.useFakeTimers({toFake:['setTimeout','clearTimeout']});
  const stale=Promise.withResolvers();
  driver.read.mockReturnValueOnce(stale.promise);
  const timeout=expect(updatePluginSettings({chromeBridgeEnabled:false})).rejects.toThrow('Global settings timed out');
  const next=updatePluginSettings({icueBridgeEnabled:true});
  await vi.advanceTimersByTimeAsync(4999);
  expect(driver.read).toHaveBeenCalledOnce();
  expect(driver.write).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  await Promise.all([timeout,next]);
  stale.resolve({other:'obsolete'});
  await vi.advanceTimersByTimeAsync(0);
  expect(driver.write).toHaveBeenCalledExactlyOnceWith({other:'keep',icueBridgeEnabled:true});
  expect(vi.getTimerCount()).toBe(0);
});

test('stopping the plugin while reading settings cancels the pending write',async()=>{
  const {driver,updatePluginSettings}=await setup();
  let active=true;
  driver.read.mockImplementationOnce(async()=>{active=false;return {};});
  await expect(updatePluginSettings({chromeBridgeEnabled:true},()=>active)).rejects.toThrow('Plugin stopped');
  expect(driver.write).not.toHaveBeenCalled();
});
