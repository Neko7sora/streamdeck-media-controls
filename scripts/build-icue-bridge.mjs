import {build} from 'rolldown';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, resolve} from 'node:path';

const mac = process.platform === 'darwin';
export const bridgeOutput = fileURLToPath(new URL(mac ? '../tests/.generated/icue-bridge-macos/' : '../tests/.generated/icue-bridge/', import.meta.url));
export async function buildIcueBridge() {
  if (!(mac && ['arm64','x64'].includes(process.arch)) && !(process.platform === 'win32' && process.arch === 'x64')) throw new Error('Windows x64 or macOS arm64/x64 is required');
  if (!mac) execFileSync('cargo', ['build', '--locked', '--release', '--manifest-path', resolve('app/native/media-info/Cargo.toml')],
    {stdio:'inherit', windowsHide:true});
  mkdirSync(join(bridgeOutput, 'bin'), {recursive:true});
  mkdirSync(join(bridgeOutput, 'native'), {recursive:true});
  await build({input:'app/src/icue-bridge.ts', platform:'node', transform:{target:'node24'},
    output:{format:'esm', file:join(bridgeOutput, 'bin/icue-bridge.mjs'), codeSplitting:false}});
  if (mac) {
    for (const file of ['media.js', 'media-info.mjs']) copyFileSync(join('app/native/macos', file), join(bridgeOutput, 'native', file));
  } else copyFileSync('app/native/media-info/target/release/media-info.exe', join(bridgeOutput, 'native/media-info.exe'));
  for (const file of [mac ? 'register-chrome-native-host-macos.mjs' : 'register-chrome-native-host.ps1', 'chrome-native-host.mjs']) copyFileSync(join('scripts', file), join(bridgeOutput, file));
  for (const file of ['LICENSE-MIT', 'LICENSE-APACHE']) copyFileSync(file, join(bridgeOutput, file));
  copyFileSync('app/icue-widget/README.md', join(bridgeOutput, 'README.md'));
  if (!mac) writeFileSync(join(bridgeOutput, 'run-bridge.cmd'), '@echo off\r\nnode "%~dp0bin\\icue-bridge.mjs" %*\r\npause\r\n');
  console.log(`iCUE bridge built: ${bridgeOutput}`);
  return bridgeOutput;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildIcueBridge();
