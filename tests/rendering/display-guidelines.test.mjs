import {expect, test} from 'vitest';
import {load} from '../support/load.mjs';
const {isSeekTouch}=await load('rendering/display-guidelines');

test('the entire bottom 35 px timeline is touchable, with a separate playback area',()=>{
  for(const x of [0,6,100,194,199]) {
    for(const y of [65,68,85,88,99]) expect(isSeekTouch(x,y), `${x},${y}`).toBe(true);
    for(const y of [0,64,100]) expect(isSeekTouch(x,y), `${x},${y}`).toBe(false);
  }
  expect(isSeekTouch(-1,90)).toBe(false);expect(isSeekTouch(200,90)).toBe(false);
});
