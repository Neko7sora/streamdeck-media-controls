import {expect, test, vi} from 'vitest';
import {mkdtemp,readFile,stat,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {register} from '../../scripts/register-chrome-native-host-macos.mjs';

test('macOS registration rejects Node.js 24 before creating the host or manifest',async t=>{
  const home=await mkdtemp(join(tmpdir(),'sdmc-old-node-'));
  t.onTestFinished(()=>rm(home,{recursive:true,force:true}));
  vi.stubGlobal('process', {...process,versions:{...process.versions,node:'24.0.0'}});
  t.onTestFinished(()=>vi.unstubAllGlobals());
  expect(()=>register('a'.repeat(32),process.execPath,home)).toThrow(/Node\.js 26 or newer is required/);
  await expect(stat(join(home,'Library'))).rejects.toMatchObject({code:'ENOENT'});
});

test('macOS registration scopes origins and quotes executable paths',async t=>{
  const home=await mkdtemp(join(tmpdir(),"sdmc-'mac-"));t.onTestFinished(()=>rm(home,{recursive:true,force:true}));
  expect(()=>register('../bad',process.execPath,home)).toThrow();
  const first='a'.repeat(32),second='b'.repeat(32);
  register(first,"/Applications/Node's runtime/node",home);
  const path=join(home,'Library/Application Support/Google/Chrome/NativeMessagingHosts/dev.n7s.media_controls.json');
  const manifest=JSON.parse(await readFile(path,'utf8'));
  expect(manifest.allowed_origins).toStrictEqual([`chrome-extension://${first}/`]);
  expect(await readFile(manifest.path,'utf8')).toMatch(/Node'\\''s runtime/);
  // Windows chmod does not implement POSIX owner/group/other permissions.
  if(process.platform!=='win32') expect((await stat(manifest.path)).mode&0o777).toBe(0o700);
  register(second,process.execPath,home);
  expect(JSON.parse(await readFile(path,'utf8')).allowed_origins).toStrictEqual([`chrome-extension://${second}/`]);
});

test('macOS migrates Chrome separately from the existing iCUE identity and preserves the token', {skip:process.platform!=='darwin'}, async t=>{
  const {load}=await import('../support/load.mjs');
  const {createSecureContext}=await import('node:tls');
  const {X509Certificate}=await import('node:crypto');
  const root=await mkdtemp(join(tmpdir(),'sdmc-mac-tls-'));
  const previous=process.env.LOCALAPPDATA;process.env.LOCALAPPDATA=root;
  t.onTestFinished(async()=>{if(previous===undefined) delete process.env.LOCALAPPDATA;else process.env.LOCALAPPDATA=previous;await rm(root,{recursive:true,force:true});});
  const {loadIcueTls}=await load('icue/icue-credentials');
  const {loadChromeCredentials,chromeTlsPolicy}=await load('chrome/chrome-credentials');
  const directory=join(root,'StreamDeckMediaControls');
  const icue=loadIcueTls(), legacyCertificate=await readFile(join(directory,'chrome-server.pem'));
  createSecureContext(icue);
  const token='a'.repeat(64);
  await writeFile(join(directory,'chrome-token.txt'),token+'\n');
  const first=loadChromeCredentials();
  expect(first.token).toBe(token);
  expect(new X509Certificate(first.tls.cert).publicKey.asymmetricKeyType).toBe('ml-dsa-65');
  createSecureContext({...first.tls,...chromeTlsPolicy});
  expect(loadChromeCredentials()).toStrictEqual(first);
  expect(new X509Certificate(icue.cert).fingerprint256).not.toBe(new X509Certificate(first.tls.cert).fingerprint256);
  expect(loadIcueTls()).toStrictEqual(icue);
  expect(await readFile(join(directory,'chrome-server.pem'))).toStrictEqual(legacyCertificate);
  expect((await stat(join(directory,'chrome-pqc'))).mode&0o777).toBe(0o700);
  for(const file of ['chrome-token.txt','chrome-pqc/certificate.pem','chrome-pqc/private-key.pem',
    'icue-pqc/certificate.pem','icue-pqc/private-key.pem','chrome-server.pem','chrome-server.pfx']) {
    expect((await stat(join(directory,file))).mode&0o777).toBe(0o600);
  }
  await rm(join(directory,'chrome-pqc/certificate.pem'));
  expect(loadChromeCredentials).toThrow(expect.objectContaining({code:'ENOENT'}));
});
