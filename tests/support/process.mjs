import {vi} from 'vitest';

// Shadow read-only fields and streams while retaining Node's non-enumerable APIs.
export function stubProcess(overrides) {
  const stub = Object.create(process, Object.getOwnPropertyDescriptors(overrides));
  vi.stubGlobal('process', stub);
  return stub;
}
