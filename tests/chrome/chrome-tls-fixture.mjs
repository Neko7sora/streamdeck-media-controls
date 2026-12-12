import {join} from 'node:path';
import {mkdir, writeFile} from 'node:fs/promises';
import {load} from '../support/load.mjs';
import {httpsFetch} from '../support/tls-fixture.mjs';

const {createBridgeIdentity} = await load('native/bridge-identity');
const {chromeTlsPolicy} = await load('chrome/chrome-credentials');
export const tls = createBridgeIdentity('Trusted Chrome bridge test');
export const untrustedTls = createBridgeIdentity('Untrusted Chrome bridge test');
export {chromeTlsPolicy};
export const fetch = (url, options) => httpsFetch(url, {ca: tls.cert, ...options});
export const pinPath = directory => join(directory, 'chrome-pqc', 'certificate.pem');

export async function installPin(directory, cert = tls.cert) {
  await mkdir(join(directory, 'chrome-pqc'), {recursive: true});
  await writeFile(pinPath(directory), cert);
}
