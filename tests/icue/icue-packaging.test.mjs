import {expect, test} from 'vitest';
import {copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {isAbsolute, join, relative, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {cliValidationManifest} from '../../scripts/check-icue.mjs';
import {buildIcueHtml} from '../../scripts/icue-widget-html.mjs';
import {checkIcuePresentation} from '../../scripts/check-icue-presentation.mjs';
import sharp from 'sharp';

test('iCUE presentation rejects oversized previews, missing English labels and invalid property references', async () => {
  const generated = fileURLToPath(new URL('../.generated/', import.meta.url));
  await mkdir(generated, {recursive:true});
  const directory = await mkdtemp(join(generated, 'icue-presentation-test-'));
  try {
    await mkdir(join(directory, 'resources'));
    for (const file of ['index.html', 'translation.json', 'resources/preview.png']) {
      await copyFile(new URL(`../../app/icue-widget/${file}`, import.meta.url), join(directory, file));
    }
    const html = await readFile(join(directory, 'index.html'), 'utf8');
    const translation = await readFile(join(directory, 'translation.json'), 'utf8');
    await checkIcuePresentation(directory);
    await sharp({create:{width:840,height:344,channels:3,background:'#000000'}}).png().toFile(join(directory, 'resources/preview.png'));
    await expect(checkIcuePresentation(directory)).rejects.toThrow(/128 × 56.*840 × 344/);
    await copyFile(new URL('../../app/icue-widget/resources/preview.png', import.meta.url), join(directory, 'resources/preview.png'));
    await writeFile(join(directory, 'index.html'), html.replace('content="resources/preview.png"', 'content="../preview.png"'));
    await expect(checkIcuePresentation(directory)).rejects.toThrow(/must stay inside/);
    await writeFile(join(directory, 'index.html'), html.replace('content="bridgeToken"', 'content="useBridge"'));
    await expect(checkIcuePresentation(directory)).rejects.toThrow(/Duplicate iCUE property ID/);
    const groupJson = /id="x-icue-groups">([\s\S]*?)<\/script>/.exec(html)[1];
    const invalidGroups = JSON.parse(groupJson);
    invalidGroups[0].properties.push('missingProperty');
    await writeFile(join(directory, 'index.html'), html.replace(groupJson, JSON.stringify(invalidGroups)));
    await expect(checkIcuePresentation(directory)).rejects.toThrow(/Undeclared iCUE property/);
    await writeFile(join(directory, 'index.html'), html);
    const translations = JSON.parse(translation);
    delete translations.en.translation['Bridge Token'];
    await writeFile(join(directory, 'translation.json'), JSON.stringify(translations));
    await expect(checkIcuePresentation(directory)).rejects.toThrow(/Missing iCUE English translation: Bridge Token/);
    // A partial Japanese catalog is supported: missing keys use English.
    translations.en.translation['Bridge Token'] = 'Bridge Token';
    translations.ja.translation = {};
    await writeFile(join(directory, 'translation.json'), JSON.stringify(translations));
    await checkIcuePresentation(directory);
    delete translations.en;
    await writeFile(join(directory, 'translation.json'), JSON.stringify(translations));
    await expect(checkIcuePresentation(directory)).rejects.toThrow(/English fallback/);
  } finally {
    const inside = relative(resolve(generated), resolve(directory));
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error('Unsafe presentation test cleanup path');
    await rm(directory, {recursive:true, force:true, maxRetries:5, retryDelay:100});
  }
});

test('iCUE package evaluates runtime scripts in the host property scope without the demo', async () => {
  const source = fileURLToPath(new URL('../../app/icue-widget/',import.meta.url));
  const html = await buildIcueHtml(source);
  expect(/<script\s+src=/.test(html)).toBe(false);
  expect(html.includes('demo-provider.js')).toBe(false);
  for (const name of ['bridge','widget']) expect(html.includes(await readFile(join(source,`scripts/${name}.js`),'utf8'))).toBeTruthy();
  const head = html.split('</head>')[0];
  expect(/<script(?! type="application\/json")/.test(head), 'runtime code must stay in the body').toBe(false);
});

test('iCUE certificate compatibility preserves the permission scope and rejects the import-breaking spelling', () => {
  const runtime = {permissions:[{type:'url',domain:'127.0.0.1',port:39762},
    {type:'self-signed-certificate',domain:'127.0.0.1'}]};
  const before = structuredClone(runtime);
  expect(cliValidationManifest(runtime)).toStrictEqual({permissions:[{type:'url',domain:'127.0.0.1',port:39762},
    {type:'self_signed_certificate',host:'127.0.0.1'}]});
  expect(runtime, 'validation must never change the runtime manifest').toStrictEqual(before);
  expect(() => cliValidationManifest({permissions:[{type:'self_signed_certificate',host:'127.0.0.1'}]})).toThrow(/fails import/);
  expect(() => cliValidationManifest({permissions:[{type:'self-signed-certificate',host:'127.0.0.1'}]})).toThrow(/must use domain/);
});

test('iCUE compatibility still runs the official host, schema and permission-usage checks', async () => {
  const generated = fileURLToPath(new URL('../.generated/',import.meta.url));
  await mkdir(generated,{recursive:true});
  const directory = await mkdtemp(join(generated,'icue-compat-test-'));
  try {
    await cp(new URL('../../app/icue-widget/',import.meta.url),directory,{recursive:true});
    const path = join(directory,'manifest.json');
    const original = await readFile(path,'utf8');
    const check = () => spawnSync(process.execPath,['scripts/check-icue.mjs',directory],{encoding:'utf8',windowsHide:true});
    expect(check().status).toBe(0);
    expect(await readFile(path,'utf8')).toBe(original);
    const invalidHost = JSON.parse(original);
    invalidHost.permissions.find(p=>p.type==='self-signed-certificate').domain = 'https://127.0.0.1:39762';
    await writeFile(path,JSON.stringify(invalidHost));
    const hostResult = check();
    expect(hostResult.status).not.toBe(0); expect(hostResult.stdout+hostResult.stderr).toMatch(/bare hostname/);
    const unknown = JSON.parse(original); unknown.permissions.push({type:'invented_permission'});
    await writeFile(path,JSON.stringify(unknown));
    expect(check().status).not.toBe(0);
    await writeFile(path,original);
    await writeFile(join(directory,'scripts/bridge.js'), 'fetch("https://undeclared.example/state");');
    const network = check();
    expect(network.status).not.toBe(0); expect(network.stdout+network.stderr).toMatch(/undeclared\.example/);
  } finally {
    const inside = relative(resolve(generated),resolve(directory));
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error('Unsafe compatibility test cleanup path');
    await rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});
  }
});
