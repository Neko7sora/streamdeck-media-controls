import {sharpPrebuilt} from '../../scripts/sharp-prebuilt.mjs';
import {expect, test} from 'vitest';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {assembleUniversal,bundleTargets,checkUniversalBundle} from '../../scripts/assemble-universal.mjs';
import sourceManifest from '../../app/src/plugin/manifest.json' with {type:'json'};

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'sdmc-universal-'));
  t.onTestFinished(()=>rmSync(root,{recursive:true,force:true}));
  const input=join(root,'input'),output=join(root,'output','dev.n7s.media-controls.sdPlugin');
  const lock={packages:{}};
  function write(path,text) {mkdirSync(dirname(path),{recursive:true});writeFileSync(path,text);}
  for(const target of bundleTargets) {
    const directory=join(input,target,'dev.n7s.media-controls.sdPlugin');
    write(join(directory,'bin/plugin.js'),'shared runtime');
    write(join(directory,'manifest.json'),'shared manifest');
    for(const file of target==='win32-x64'?['media-info.exe','media-keys.exe']:['media-info.mjs','media.js']) write(join(directory,'native',file),file);
    const packages=[`@img/sharp-${target}`,...(target.startsWith('darwin-')?[`@img/sharp-libvips-${target}`]:[])];
    for(const name of packages) {
      const pkg={name,version:'1.2.3'};
      lock.packages[`node_modules/${name}`]=pkg;
      write(join(directory,'node_modules',name,'package.json'),JSON.stringify(pkg));
      write(join(directory,'node_modules',name,name.includes('libvips')?'lib/example.dylib':'lib/example.node'),'native binary');
    }
    write(join(directory,target==='win32-x64'?'THIRD_PARTY_NOTICES.txt':'THIRD_PARTY_NOTICES.macos.txt'),packages.map(name=>`npm: ${name}@1.2.3\nLicense text\n`).join('\n'));
    // Tracked notices for the other OS must not overwrite freshly generated ones.
    write(join(directory,target==='win32-x64'?'THIRD_PARTY_NOTICES.macos.txt':'THIRD_PARTY_NOTICES.txt'),'stale tracked notice');
  }
  return {input,output,lock,write};
}

test('universal packaging preserves all three native runtimes, helpers and license inventories',t=>{
  const {input,output,lock}=fixture(t);
  assembleUniversal(input,output,lock);
  checkUniversalBundle(output,lock);
  expect(readFileSync(join(output,'bin/plugin.js'),'utf8')).toBe('shared runtime');
  expect(existsSync(join(output,'THIRD_PARTY_NOTICES.macos.txt'))).toBe(false);
  expect(readFileSync(join(output,'THIRD_PARTY_NOTICES.macos-x64.txt'),'utf8')).toMatch(/sharp-darwin-x64/);
  expect(()=>assembleUniversal(input,output,lock)).toThrow(/Output already exists/);
  expect(readFileSync(join(output,'bin/plugin.js'),'utf8')).toBe('shared runtime');
});

test('Windows Git checkout settings preserve identical shared bundle files',t=>{
  const {input,output,lock,write}=fixture(t);
  const repository=join(dirname(input),'repository');
  const contents=new Map(['LICENSE','LICENSE-MIT','LICENSE-APACHE']
    .map(file=>[file,readFileSync(new URL(`../../${file}`,import.meta.url))]));
  contents.set('bin/plugin.js',Buffer.from('export const shared = true;\n'));
  contents.set('manifest.json',Buffer.from('{"shared":true}\n'));
  // A binary containing CRLF must remain byte-identical, too.
  contents.set('imgs/example.png',Buffer.from([0,137,80,78,71,13,10,26,10]));
  write(join(repository,'.gitattributes'),readFileSync(new URL('../../.gitattributes',import.meta.url)));
  for(const [file,content] of contents) write(join(repository,file),content);
  const git=(...args)=>execFileSync('git',['-C',repository,...args],{windowsHide:true,stdio:'pipe'});
  git('init','--template=');
  git('-c','core.autocrlf=false','add','.');
  for(const target of bundleTargets) {
    const directory=join(input,target,'dev.n7s.media-controls.sdPlugin');
    const windows=target==='win32-x64';
    git('-c',`core.autocrlf=${windows}`,'-c',`core.eol=${windows?'crlf':'lf'}`,
      'checkout-index','--all','--force',`--prefix=${directory.replaceAll('\\','/')}/`);
    for(const [file,content] of contents) expect(readFileSync(join(directory,file)), `${target}: ${file}`).toStrictEqual(content);
  }
  assembleUniversal(input,output,lock);
  for(const [file,content] of contents) expect(readFileSync(join(output,file)), file).toStrictEqual(content);
});

test('Sharp uses the same prebuilt loader for Windows and macOS module paths',()=>{
  const path='node_modules/sharp/dist/sharp.cjs';
  const source=readFileSync(path,'utf8');
  const mac=sharpPrebuilt.transform(source,'/project/'+path);
  const win=sharpPrebuilt.transform(source,'C:\\project\\'+path.replaceAll('/','\\'));
  expect(win).toBe(mac);
  expect(mac).not.toContain('../src/build/Release/');
  for(const target of bundleTargets) expect(mac).toContain(`@img/sharp-${target}/sharp.node`);
  expect(sharpPrebuilt.transform(source,'/project/other/dist/sharp.cjs')).toBeUndefined();
});

for(const file of ['bin/plugin.js','LICENSE','node_modules/sharp/index.cjs']) {
  test('conflicting shared code or license text fails packaging and removes incomplete output'+": "+file,t=>{
    const {input,output,lock,write}=fixture(t);
    write(join(input,'win32-x64/dev.n7s.media-controls.sdPlugin',file),'original content\n');
    write(join(input,'darwin-x64/dev.n7s.media-controls.sdPlugin',file),'different content\n');
    expect(()=>assembleUniversal(input,output,lock)).toThrow(/Conflicting bundle file/);
    expect(existsSync(output)).toBe(false);
  });
}

for(const missing of ['node_modules/@img/sharp-darwin-x64','node_modules/@img/sharp-libvips-darwin-x64/lib/example.dylib','native/media-info.exe','THIRD_PARTY_NOTICES.macos.txt']) {
  test('missing architectures, native binaries or licenses cannot produce a universal package'+": "+missing,t=>{
    const {input,output,lock}=fixture(t);
    const target=missing.endsWith('.exe')?'win32-x64':'darwin-x64';
    rmSync(join(input,target,'dev.n7s.media-controls.sdPlugin',missing),{recursive:true});
    expect(()=>assembleUniversal(input,output,lock)).toThrow();
    expect(existsSync(output)).toBe(false);
  });
}

test('runtime versions and their license inventories must match the locked dependencies',t=>{
  const {input,output,lock,write}=fixture(t);
  lock.packages['node_modules/@img/sharp-darwin-x64'].version='9.9.9';
  expect(()=>assembleUniversal(input,output,lock)).toThrow(/Unexpected image runtime/);
  lock.packages['node_modules/@img/sharp-darwin-x64'].version='1.2.3';
  write(join(input,'darwin-x64/dev.n7s.media-controls.sdPlugin/THIRD_PARTY_NOTICES.macos.txt'),'incomplete licenses');
  expect(()=>assembleUniversal(input,output,lock)).toThrow(/Missing license inventory/);
});

test('the release package check rejects old manifests and iCUE files or code',t=>{
  const {output,write}=fixture(t);
  const manifest=join(output,'manifest.json');
  const check=()=>execFileSync(process.execPath,[
    'scripts/check-package.mjs','--universal','--no-icue','--plugin',output
  ],{windowsHide:true,stdio:'pipe'});
  const expectRejection=message=>expect(check).toThrow(expect.toSatisfy(error=>error.status===1&&message.test(error.stderr.toString())));

  write(manifest,JSON.stringify({...sourceManifest,Version:'0.0.0.0'}));
  expectRejection(/Package manifest must match the current release manifest/);
  write(manifest,JSON.stringify(sourceManifest));
  const widget=join(output,'native','icue-bridge.mjs');
  write(widget,'bridge module');
  expectRejection(/iCUE asset remains in/);
  rmSync(widget);
  write(join(output,'bin/plugin.js'),'startIcueIntegration()');
  expectRejection(/iCUE content remains in bin\/plugin\.js/);
});
