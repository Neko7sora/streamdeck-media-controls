import {expect, test} from 'vitest';
import {load} from '../support/load.mjs';
const {receiveChromeDeepLink,takeChromeDeepLink}=await load('chrome/chrome-deep-link');
const id='a'.repeat(32);
function link(href) {
  const url=new URL(href,'https://local.invalid');
  return {href,path:url.pathname,fragment:url.hash.slice(1),queryParameters:url.searchParams};
}
test('setup links stage an ID once without registering a native host',()=>{
  expect(receiveChromeDeepLink(link(`/chrome/setup?extensionId=${id}`))).toBe(true);
  expect(takeChromeDeepLink()).toBe(id);
  expect(takeChromeDeepLink()).toBe(undefined);
});
test('rejects unknown routes, duplicate IDs, arbitrary parameters and oversized links',()=>{
  for(const href of [`/other?extensionId=${id}`, '/chrome/setup', '/chrome/setup?extensionId=invalid',`/chrome/setup?extensionId=${id}&extensionId=${id}`,`/chrome/setup?extensionId=${id}&callback=https://evil.test`,`/chrome/setup?extensionId=${id}#fragment`,`/chrome/setup?extensionId=${'a'.repeat(2000)}`]) {
    expect(receiveChromeDeepLink(link(href)), href).toBe(false);
    expect(takeChromeDeepLink()).toBe(undefined);
  }
});
