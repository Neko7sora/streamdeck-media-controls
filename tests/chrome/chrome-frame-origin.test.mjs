import {expect, test} from 'vitest';
import page from '../../app/chrome-extension/page-main.js?raw';
import bridge from '../../app/chrome-extension/bridge-isolated.js?raw';
import vm from 'node:vm';

for(const [script,source] of [['page-main.js',page],['bridge-isolated.js',bridge]]) {
  test(`${script} leaves opaque and mismatched frames untouched`,()=>{
    for(const [origin,urlOrigin] of [
      ['null','https://cdn.platform.openai.com'],
      ['null','null'],
      ['https://other.test','https://media.test'],
      [undefined,'https://media.test']
    ]) {
      // Any API wrapping, timer, listener or message would access missing APIs
      // and fail. Even with no media, the old MAIN script attempted a send.
      expect(()=>vm.runInNewContext(source,{
        window:{origin},location:{origin:urlOrigin}
      })).not.toThrow(`${origin} / ${urlOrigin}`);
    }
  });
}
