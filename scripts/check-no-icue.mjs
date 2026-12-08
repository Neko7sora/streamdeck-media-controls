import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';

export function checkNoIcue(directory) {
  for (const file of readdirSync(directory, {recursive: true})) {
    if (/icue/i.test(file)) throw new Error(`iCUE asset remains in ${file}`);
  }
  for (const file of ['bin/plugin.js', 'ui/settings.html', 'ui/settings.js', 'ui/settings.css', 'ui/localization.js', 'manifest.json']) {
    if (/icue/i.test(readFileSync(join(directory, file), 'utf8'))) {
      throw new Error(`iCUE content remains in ${file}`);
    }
  }
}
