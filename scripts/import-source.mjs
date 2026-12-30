import {resolve} from 'node:path';
import {runnerImport} from 'vite';

// Standalone Node scripts share Vitest's TypeScript resolution and ?raw imports.
// runnerImport creates and closes a separate module graph for each measurement.
export async function importSource(file, plugins = []) {
  const {module} = await runnerImport(resolve(import.meta.dirname, '..', file), {plugins});
  return module;
}
