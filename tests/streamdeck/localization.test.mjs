import {expect, test} from 'vitest';
import {load} from '../support/load.mjs';
import {inspector} from './settings-harness.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {validateCatalogs,buildLocales} from '../../scripts/build-locales.mjs';

test('adding a catalog enables regional fallback and interpolation in Node and browser runtimes',async()=>{
  const node=await load('localization'),browser={};
  vm.runInNewContext(readFileSync(new URL('../../app/chrome-extension/localization.js',import.meta.url),'utf8'),browser);
  const catalogs={en:{greeting:'Hello {name}',fallback:'English'},fr:{greeting:'Bonjour {name}'},'fr-CA':{local:'Québec'}};
  for(const runtime of [node,browser.MediaI18n]) {
    const translator=runtime.createTranslator(catalogs,'FR_ca');
    expect(translator.t('local')).toBe('Québec');
    expect(translator.t('greeting',{name:'<b>Music</b>'})).toBe('Bonjour <b>Music</b>');
    expect(translator.t('fallback')).toBe('English');
    expect(translator.t('unknown')).toBe('unknown');
    const element={dataset:{i18n:'greeting'},textContent:''},document={documentElement:{},querySelectorAll:()=>[element]};
    translator.localizePage(document);
    expect(document.documentElement.lang).toBe('fr-CA');
    expect(element.textContent).toBe('Bonjour {name}');
    translator.setLanguage('ja');translator.localizePage(document);
    expect(document.documentElement.lang).toBe('en');
    expect(element.textContent).toBe('Hello {name}');
  }
});

test('catalog validation rejects typos and mismatched variables but permits partial translations',()=>{
  const en={message:'Received {count} sessions'};
  expect(()=>validateCatalogs({en,fr:{}})).not.toThrow();
  expect(()=>validateCatalogs({en,fr:{message:'Reçu {total}'}})).toThrow(/Placeholder mismatch/);
  expect(()=>validateCatalogs({en,fr:{typo:'Texte'}})).toThrow(/Unknown translation key/);
  expect(()=>validateCatalogs({en,fr:{message:''}})).toThrow(/Invalid translation/);
  expect(()=>validateCatalogs({en,'fr-ca':{}})).toThrow(/canonical language tag/);
});

test('display updates reuse resolved translations and language changes rebuild them',async()=>{
  const {createTranslator}=await load('localization');
  let reads=0;
  const catalogs={en:{get label(){reads++;return 'Default';},value:'{count} / {count} {unit}'},fr:{get label(){reads++;return 'Français';}}};
  const translator=createTranslator(catalogs,'fr-CA');
  const initialReads=reads;
  for(let index=0;index<100;index++) {
    expect(translator.t('label')).toBe('Français');
    expect(translator.t('value',{count:0})).toBe('0 / 0 {unit}');
    expect(translator.t('value',{count:'$&',unit:'{count}'})).toBe('$& / $& {count}');
    translator.setLanguage('FR_fr');
  }
  expect(reads, 'updates and equivalent locales must not reread the catalogs').toBe(initialReads);
  expect(translator.t('toString'), 'unknown keys must not resolve inherited properties').toBe('toString');
  translator.setLanguage('en');
  expect(translator.t('label')).toBe('Default');
  expect(reads>initialReads).toBeTruthy();
  translator.setLanguage('fr');
  expect(translator.t('label')).toBe('Français');
});

test('checked-in localization bundles match their source catalogs',async()=>{await buildLocales({check:true});});

test('display language supports Japanese variants and falls back to English',async()=>{
  const {setLanguage,t}=await load('localization');
  for(const language of ['ja','ja-JP','JA-jp']) {setLanguage(language);expect(t('no.target')).toBe('対象なし');}
  for(const language of ['en','en-US','de','']) {setLanguage(language);expect(t('no.target')).toBe('No target');}
});

test('inspector uses Stream Deck language for dynamic states and controls',()=>{
  for(const language of ['en','en-GB','fr']) {
    const pi=inspector({},{language});
    expect(pi.elements.get('media').children[0].textContent).toBe('Automatic (prefer playing)');
    expect(pi.elements.get('seek-step').children[1].textContent).toBe('5 s');
    pi.receive('sendToPropertyInspector',{chromeConnection:{state:'connected',sessions:2}});
    expect(pi.elements.get('chrome-connection-detail').textContent).toBe('Receiving media (2 sessions)');
    pi.close();expect(pi.elements.get('status').textContent).toBe('Disconnected from the plugin');
  }
});
