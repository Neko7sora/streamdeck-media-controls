import {execFile} from 'node:child_process';
import {join} from 'node:path';
import {beforeEach, expect, test, vi} from 'vitest';
import {nativeCommand} from '../../app/src/native/native-client.ts';
import {sendMediaKey} from '../../app/src/native/windows-media.ts';
import {stubProcess} from '../support/process.mjs';

vi.mock(import('node:child_process'), () => ({execFile: vi.fn()}));
vi.mock(import('../../app/src/native/native-client.ts'), () => ({nativeCommand: vi.fn().mockResolvedValue()}));

beforeEach(() => {
  vi.clearAllMocks();
  stubProcess({platform: 'win32'});
});

test('Windows passes a bounded repeat count to the bundled helper without a shell', async () => {
  execFile.mockImplementation((_file, _args, _options, done) => done(null, '', ''));
  await sendMediaKey('play-pause');
  await sendMediaKey('volume-down', 32);
  const helper = expect.stringContaining(join('native', 'media-keys.exe'));
  const options = {windowsHide: true, timeout: 5000, maxBuffer: 4096};
  expect(execFile).toHaveBeenNthCalledWith(1, helper, ['play-pause', '1'], options, expect.any(Function));
  expect(execFile).toHaveBeenNthCalledWith(2, helper, ['volume-down', '32'], options, expect.any(Function));
  expect(nativeCommand).not.toHaveBeenCalled();
});

test('Windows reports trimmed helper diagnostics or the launch error', async () => {
  execFile.mockImplementationOnce((_file, _args, _options, done) => done(Error('exit 1'), '', ' denied\n'));
  await expect(sendMediaKey('stop')).rejects.toThrow('Media-key helper failed: denied');
  execFile.mockImplementationOnce((_file, _args, _options, done) => done(Error('ENOENT'), '', ''));
  await expect(sendMediaKey('next')).rejects.toThrow('Media-key helper failed: ENOENT');
});

test.each(['win32', 'darwin'])('%s rejects invalid repeat counts before dispatch', async platform => {
  stubProcess({platform});
  for (const count of [0, -1, 1.5, 33, NaN, Infinity]) {
    await expect(sendMediaKey('volume-up', count)).rejects.toBeInstanceOf(RangeError);
  }
  expect(execFile).not.toHaveBeenCalled();
  expect(nativeCommand).not.toHaveBeenCalled();
});

test.each([
  ['next', {command: 'next', target: 'global'}],
  ['previous', {command: 'previous', target: 'global'}],
  ['mute', {command: 'mute', target: 'master'}],
  ['volume-up', {command: 'volume', target: 'master', delta: 0.06}],
  ['volume-down', {command: 'volume', target: 'master', delta: -0.06}],
])('macOS routes %s to the correct native target', async (key, command) => {
  stubProcess({platform: 'darwin'});
  await sendMediaKey(key, 3);
  expect(nativeCommand).toHaveBeenCalledExactlyOnceWith(command);
  expect(execFile).not.toHaveBeenCalled();
});

test('unsupported global keys and platforms never fall back to another target', async () => {
  stubProcess({platform: 'darwin'});
  for (const key of ['play-pause', 'stop']) {
    await expect(sendMediaKey(key)).rejects.toThrow(/unavailable on macOS/);
  }
  stubProcess({platform: 'linux'});
  await expect(sendMediaKey('next')).rejects.toThrow(/Unsupported platform/);
  expect(nativeCommand).not.toHaveBeenCalled();
  expect(execFile).not.toHaveBeenCalled();
});
