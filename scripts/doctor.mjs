import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import manifest from '../dev.n7s.media-controls.sdPlugin/manifest.json' with { type: 'json' };
import packageJson from '../package.json' with { type: 'json' };

let failures = 0;
function report(ok, label, advice) {
  console.log(`${ok ? 'OK' : 'MISSING'} ${label}${ok ? '' : ` — ${advice}`}`);
  if (!ok) failures++;
}
const nodeMajor = Number(manifest.Nodejs.Version);
report(Number(process.versions.node.split('.')[0]) >= nodeMajor, `Node ${process.versions.node}`, `Install Node.js ${nodeMajor} or later.`);
const dependencies = { ...packageJson.dependencies, ...packageJson.devDependencies };
for (const name of Object.keys(dependencies).sort()) {
  report(existsSync(new URL(`../node_modules/${name}/package.json`, import.meta.url)), name, 'Run npm ci from the repository root.');
}
const git = spawnSync('git', ['--version'], { encoding: 'utf8', windowsHide: true });
report(git.status === 0, 'Git', 'Install Git and add it to PATH.');
const cargo = spawnSync('cargo', ['--version'], { encoding: 'utf8', windowsHide: true });
console.log(`INFO Native build: platform=${process.platform}, arch=${process.arch}, cargo=${cargo.status === 0 ? 'available' : 'missing'}. Windows helpers require Windows x64 and Visual Studio C++ build tools; macOS uses system osascript (no Rust build).`);
console.log('INFO Browser E2E requires npm run test:chrome:install. Hardware acceptance requires Stream Deck.');
console.log('INFO This checks prerequisites only; run node scripts/check-fast.mjs to verify source.');
process.exitCode = failures ? 1 : 0;
