import {EventEmitter} from 'node:events';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';
import {startChromeServer} from '../../app/src/chrome/chrome-server.ts';
import {startIcueBridge} from '../../app/src/icue/icue-runtime.ts';
import {startMediaPolling} from '../../app/src/media/media-state.ts';
import {stubProcess} from '../support/process.mjs';

vi.mock(import('../../app/src/chrome/chrome-server.ts'), () => ({startChromeServer: vi.fn()}));
vi.mock(import('../../app/src/icue/icue-runtime.ts'), () => ({startIcueBridge: vi.fn()}));
vi.mock(import('../../app/src/media/media-state.ts'), () => ({startMediaPolling: vi.fn()}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.useFakeTimers({toFake: ['setTimeout', 'clearTimeout']});
});
afterEach(() => vi.useRealTimers());

function harness(platform, arch, ...flags) {
  const signals = new EventEmitter();
  const {exit} = stubProcess({platform, arch, argv: ['node', 'icue-bridge', ...flags],
    on: signals.on.bind(signals), exit: vi.fn()});
  const server = Object.assign(new EventEmitter(), {close: vi.fn(), closeAllConnections: vi.fn()});
  const chrome = {close: vi.fn(), closeAllConnections: vi.fn()};
  const stop = vi.fn();
  startIcueBridge.mockReturnValue({server, tokenFile: 'test-token-path'});
  startMediaPolling.mockReturnValue(stop);
  startChromeServer.mockReturnValue(chrome);
  return {server, signals, exit, chrome, stop};
}

test.each([['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64']])(
  'standalone bridge on %s %s waits for listening and shuts down exactly once', async (platform, arch) => {
    const {server, signals, exit, chrome, stop} = harness(platform, arch);
    await import('../../app/src/icue-bridge.ts');
    expect(startIcueBridge).toHaveBeenCalledOnce();
    expect(startMediaPolling).not.toHaveBeenCalled();
    expect(startChromeServer).not.toHaveBeenCalled();
    server.emit('listening');
    expect(startMediaPolling).toHaveBeenCalledOnce();
    expect(startChromeServer).toHaveBeenCalledOnce();
    signals.emit('SIGINT');
    signals.emit('SIGTERM');
    for (const close of [stop, server.close, server.closeAllConnections, chrome.close, chrome.closeAllConnections]) {
      expect(close).toHaveBeenCalledOnce();
    }
    expect(exit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  },
);

test('--no-chrome keeps polling active without starting the Chrome server', async () => {
  const {server, signals, stop} = harness('darwin', 'arm64', '--no-chrome');
  await import('../../app/src/icue-bridge.ts');
  server.emit('listening');
  expect(startMediaPolling).toHaveBeenCalledOnce();
  expect(startChromeServer).not.toHaveBeenCalled();
  signals.emit('SIGTERM');
  expect(stop).toHaveBeenCalledOnce();
  expect(server.close).toHaveBeenCalledOnce();
});

test('a listen error closes the bridge before exiting with a failure', async () => {
  const {server, signals, exit} = harness('win32', 'x64');
  await import('../../app/src/icue-bridge.ts');
  server.emit('error', Error('port in use'));
  signals.emit('SIGINT');
  expect(console.error).toHaveBeenCalledWith('iCUE bridge: port in use');
  expect(server.close).toHaveBeenCalledOnce();
  expect(server.closeAllConnections).toHaveBeenCalledOnce();
  expect(startMediaPolling).not.toHaveBeenCalled();
  expect(startChromeServer).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(exit).toHaveBeenCalledExactlyOnceWith(1);
});

test.each([['win32', 'arm64'], ['darwin', 'ia32'], ['linux', 'x64']])(
  'unsupported %s %s is rejected before opening the bridge', async (platform, arch) => {
    harness(platform, arch);
    await expect(import('../../app/src/icue-bridge.ts')).rejects.toThrow(/Windows x64 or macOS/);
    expect(startIcueBridge).not.toHaveBeenCalled();
  },
);
