import {expect, test} from 'vitest';
import {reviewRequirements,releaseProblems,releaseFailureMessage} from '../../scripts/check-release.mjs';
import {noticeFiles} from '../../scripts/build-notices.mjs';

const complete=()=>({version:'0.4.7',checks:Object.fromEntries(
  Object.keys(reviewRequirements).map(key=>[key,{reviewedOn:'2026-10-26',reviewer:'Publisher',evidence:'Acceptance report with environment and results'}]))});

test('release review rejects missing evidence and stale versions',()=>{
  expect(releaseProblems(complete(),'0.4.7')).toStrictEqual([]);
  expect(releaseProblems(complete(),'0.4.8').some(message=>message.includes('version'))).toBeTruthy();
  for(const key of Object.keys(reviewRequirements)) {
    for(const value of [null,{reviewedOn:'2026-10-26',reviewer:'Publisher',evidence:' '},
      {reviewedOn:'2026-02-31',reviewer:'Publisher',evidence:'Report'},
      {reviewedOn:'not a date',reviewer:'Publisher',evidence:'Report'}]) {
      const review=complete();review.checks[key]=value;
      expect(releaseProblems(review,'0.4.7').includes(`Review evidence required: ${key}`)).toBeTruthy();
    }
  }
});

test('each store requires its own applicable reviews',()=>{
  const review=complete();review.checks.chromeAcceptance=null;
  expect(releaseProblems(review,'0.4.7','marketplace')).toStrictEqual([]);
  expect(releaseProblems(review,'0.4.7','chrome').some(message=>message.includes('chromeAcceptance'))).toBeTruthy();
  expect(()=>releaseProblems(review,'0.4.7','typo')).toThrow(/Unknown release target/);
});

test('release failures explain local packaging and how to complete the release review',()=>{
  for(const [target,commands] of [
    ['marketplace',['npm run pack:review']],
    ['chrome',['npm run chrome:pack']],
    ['all',['npm run pack:review','npm run chrome:pack']]
  ]) {
    const message=releaseFailureMessage(['Review evidence required: deviceAcceptance'],target);
    expect(message).toMatch(/Review evidence required: deviceAcceptance/);
    for(const command of ['npm run pack:review','npm run chrome:pack']) expect(message.includes(command)).toBe(commands.includes(command));
    expect(message).toMatch(/docs\/release-review\.json/);
    expect(message).toMatch(/reviewer, review date and evidence/);
  }
});

test('license collection preserves bundled SDK and native image runtime notices',()=>{
  expect(noticeFiles('node_modules/@elgato/streamdeck').includes('LICENSE')).toBeTruthy();
  expect(noticeFiles(`node_modules/@img/sharp-${process.platform}-${process.arch}`).includes('LICENSE')).toBeTruthy();
});
