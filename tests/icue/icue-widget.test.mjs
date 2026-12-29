import {expect, test} from 'vitest';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {widget, mediaProvider, keys} from './icue-harness.mjs';

test('iCUE compacts spacing only when every text size is reduced and restores it on updates', () => {
  const w = widget(mediaProvider());
  expect(w.document.documentElement.dataset.smallText).toBe('false');
  w.run('let titleSize=75, artistSize=75, albumSize=75, labelSize=75; window.icueEvents.onDataUpdated()');
  expect(w.document.documentElement.dataset.smallText).toBe('true');
  expect(w.document.documentElement.dataset.largeText).toBe('false');
  w.run('titleSize=150; window.icueEvents.onDataUpdated()');
  expect(w.document.documentElement.dataset.smallText).toBe('false');
  expect(w.document.documentElement.dataset.largeText).toBe('true');
  w.run('titleSize=75; labelSize=NaN; window.icueEvents.onDataUpdated()');
  expect(w.document.documentElement.dataset.smallText).toBe('false');
});

test('iCUE display preferences read late lexical properties and keep updating hidden metadata', () => {
  const p = mediaProvider(), w = widget(p);
  expect(w.elements.get('artist').dataset.displayHidden).toBe('false');
  expect(w.styles.get('--title-scale')).toBe('1');
  w.run('let showTitle = false, showArtist = false, showPlayPause = false, showSeekBar = false; let titleSize = 150, artistSize = 75; window.icueEvents.onDataUpdated()');
  for (const id of ['songName','artist','playPauseButton','seekLabel','seekRange']) {
    expect(w.elements.get(id).dataset.displayHidden, id).toBe('true');
  }
  expect(w.styles.get('--title-scale')).toBe('1.5');
  expect(w.styles.get('--artist-scale')).toBe('0.75');
  p.data.songName = 'New track'; p.data.artist = 'New artist'; p.emit();
  w.run('showTitle = true; showArtist = true; showPlayPause = true; window.icueEvents.onDataUpdated()');
  expect(w.elements.get('artist').textContent).toBe('New artist');
  expect(w.elements.get('songName').textContent).toBe('New track');
  expect(w.elements.get('playPauseButton').dataset.displayHidden).toBe('false');
  w.click('playPauseButton');
  expect(p.calls).toStrictEqual(['triggerPlayPause']);
  w.run('titleSize = Infinity; artistSize = -40; let albumSize = 999, labelSize = "150"; window.icueEvents.onDataUpdated()');
  expect(w.styles.get('--title-scale')).toBe('1');
  expect(w.styles.get('--artist-scale')).toBe('0.75');
  expect(w.styles.get('--album-scale')).toBe('1.5');
  expect(w.styles.get('--label-scale')).toBe('1');
});

test('iCUE uses proportional host styling on late initialization for preview and device', () => {
  const w = widget();
  expect(w.document.documentElement.dataset.icueSurface).toBe(undefined);
  w.run('let iCUE = {isPreview:true}; window.icueEvents.onICUEInitialized()');
  expect(w.document.documentElement.dataset.icueSurface).toBe('preview');
  w.run('iCUE.isPreview = false; window.icueEvents.onDataUpdated()');
  expect(w.document.documentElement.dataset.icueSurface).toBe('device');
});

test('iCUE distinguishes explicit title scrolling from the default OS motion preference', () => {
  const w = widget(mediaProvider()), song = w.elements.get('songName');
  expect(song.dataset.scroll).toBe('true');
  expect(song.dataset.scrollExplicit).toBe('false');
  w.run('let scrollTitle = true; window.icueEvents.onDataUpdated()');
  expect(song.dataset.scroll).toBe('true');
  expect(song.dataset.scrollExplicit).toBe('true');
  w.run('scrollTitle = false; window.icueEvents.onDataUpdated()');
  expect(song.dataset.scroll).toBe('false');
  expect(song.dataset.scrollExplicit).toBe('false');
});

test('iCUE waits without a provider, initializes late once, and checks each command method', async () => {
  const w = widget();
  expect(w.elements.get('statusText').textContent).toBe('iCUEメディアを待機中');
  w.click('playPauseButton');
  const p = mediaProvider();
  delete p.media.triggerNextTrack;
  w.window.plugins.Mediadataprovider = p.media;
  w.window.pluginMediadataproviderEvents.onInitialized();
  w.window.pluginMediadataproviderEvents.onInitialized();
  await w.flush();
  expect(w.elements.get('songName').textContent).toBe('Track A');
  expect(w.elements.get('statusText').textContent).toBe('再生中');
  expect(w.elements.get('nextButton').disabled).toBe(true);
  expect(p.media.songNameChanged.size).toBe(1);
  expect(w.intervals.size).toBe(1);
  w.click('previousButton'); w.click('playPauseButton'); w.click('nextButton');
  expect(p.calls).toStrictEqual(['triggerPreviousTrack', 'triggerPlayPause']);
});

test('iCUE does not invent metadata or treat malformed playback state as paused', async () => {
  const p = mediaProvider({isPlaying:'true', artist:null, album:{}}), w = widget(p);
  await w.flush();
  expect(w.elements.get('statusText').textContent).toBe('再生状態不明');
  expect(w.elements.get('playPauseButton').getAttribute('aria-label')).toBe('再生／一時停止');
  expect(w.elements.get('artist').textContent).toBe('アーティスト不明');
  expect(w.elements.get('album').textContent).toBe('');
  p.data.songName = undefined; p.emit();
  expect(w.elements.get('playPauseButton').disabled).toBe(true);
  expect(w.elements.get('songName').textContent).toBe('再生中のメディアはありません');
  w.click('playPauseButton'); expect(p.calls.length).toBe(0);
});

test('iCUE ignores out-of-order async snapshots and cancels their request timers', async () => {
  const p = mediaProvider({}, {asyncOnly:true, autoRespond:false}), w = widget(p);
  await w.flush();
  const old = [...p.requests];
  p.data.songName = 'Track B'; p.emit();
  await w.flush();
  const current = p.requests.slice(old.length);
  for (const r of current.toReversed()) p.media.asyncResponse.emit(r.id, r.value);
  await Promise.resolve(); await Promise.resolve();
  expect(w.elements.get('songName').textContent).toBe('Track B');
  for (const r of old) p.media.asyncResponse.emit(r.id, r.value);
  await Promise.resolve();
  expect(w.elements.get('songName').textContent).toBe('Track B');
  expect(w.timers.size).toBe(0);
});

test('iCUE timeouts clear old async-only metadata and preserve fresh property fallback', async () => {
  const p = mediaProvider({}, {asyncOnly:true}), w = widget(p);
  await w.flush();
  for (const method of ['getSongName','getArtist','getAlbum','getThumbnail','getIsPlaying']) p.media[method] = () => {};
  w.visibility('visible'); await w.flush(); await w.flush(3500);
  expect(w.elements.get('songName').textContent).toBe('メディア情報を取得できません');
  expect(w.elements.get('playPauseButton').disabled).toBe(true);
  const p2 = mediaProvider({}, {autoRespond:false}), w2 = widget(p2);
  await w2.flush(); await w2.flush(3500);
  expect(w2.elements.get('songName').textContent).toBe('Track A');
});

test('iCUE rejects commands after an unannounced track or provider change', () => {
  const p = mediaProvider(), w = widget(p);
  p.data.songName = 'Track B';
  w.click('playPauseButton');
  expect(p.calls.length).toBe(0);
  expect(w.elements.get('songName').textContent).toBe('Track B');
  w.click('playPauseButton'); expect(p.calls.length).toBe(1);
  const p2 = mediaProvider({songName:'Track C'});
  w.window.plugins.Mediadataprovider = p2.media;
  w.click('playPauseButton'); expect(p2.calls.length).toBe(0);
  expect(p.media.songNameChanged.size).toBe(0);
  w.click('playPauseButton'); expect(p2.calls.length).toBe(1);
});

test('iCUE suspends pending work on pagehide and reconnects on pageshow', async () => {
  const p = mediaProvider({}, {autoRespond:false}), w = widget(p);
  await w.flush();
  const old = [...p.requests];
  w.event('pagehide');
  expect(w.timers.size).toBe(0); expect(w.intervals.size).toBe(0);
  expect(p.media.asyncResponse.size).toBe(0);
  for (const key of keys) expect(p.media[key + 'Changed'].size).toBe(0);
  w.click('playPauseButton'); expect(p.calls.length).toBe(0);
  w.event('pageshow'); await w.flush();
  expect(w.intervals.size).toBe(1);
  expect(p.media.songNameChanged.size).toBe(1);
  expect(p.requests.slice(old.length).every(r => r.id > old.at(-1).id)).toBeTruthy();
  p.data.songName = 'After resume'; p.emit();
  expect(w.elements.get('songName').textContent).toBe('After resume');
});

test('iCUE handles literal text, unsafe artwork, decode failure, and lexical color settings', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  const p = mediaProvider({songName:'<img src=x onerror=alert(1)>', thumbnail:'https://example.com/art.png'}), w = widget(p);
  expect(w.elements.get('songName').textContent).toBe(p.data.songName);
  expect(w.elements.get('albumArt').getAttribute('src')).toBe(null);
  p.data.thumbnail = png; p.emit();
  w.elements.get('albumArt').fire('error');
  p.emit('isPlaying');
  expect(w.elements.get('albumArt').hidden).toBe(true);
  expect(w.elements.get('coverPlaceholder').hidden).toBe(false);
  w.run('let accentColor = "#abcdef"; let backgroundColor = "#012345"; window.icueEvents.onDataUpdated()');
  expect(w.styles.get('--accent')).toBe('#abcdef');
  w.run('accentColor = "url(https://example.com)"; window.icueEvents.onDataUpdated()');
  expect(w.styles.get('--accent')).toBe('#abcdef');
});

test('iCUE command exceptions show a recoverable error without optimistic playback changes', async () => {
  const p = mediaProvider(), w = widget(p);
  p.media.triggerPlayPause = () => { throw new Error('Host unavailable'); };
  w.click('playPauseButton');
  expect(w.elements.get('statusText').textContent).toBe('操作に失敗しました');
  await w.flush();
  expect(w.elements.get('statusText').textContent).toBe('操作に失敗しました');
  await w.flush(2500);
  expect(w.elements.get('statusText').textContent).toBe('再生中');
});

test('iCUE browser demo cannot replace a real injected media provider', () => {
  const provider = {};
  const window = {plugins:{Mediadataprovider:provider}, __EDGE_DEMO_OVERRIDE__:true};
  vm.runInNewContext(readFileSync(new URL('../../app/icue-widget/scripts/demo-provider.js', import.meta.url), 'utf8'), {window});
  expect(window.plugins.Mediadataprovider).toBe(provider);
});

test('iCUE periodically discovers, replaces and loses providers without host events', async () => {
  const w = widget(), p = mediaProvider();
  w.window.plugins.Mediadataprovider = p.media;
  for (const tick of [...w.intervals.values()]) tick();
  await w.flush();
  expect(w.elements.get('songName').textContent).toBe('Track A');
  const replacement = mediaProvider({songName:'Replacement'});
  w.window.plugins.Mediadataprovider = replacement.media;
  for (const tick of [...w.intervals.values()]) tick();
  expect(w.elements.get('songName').textContent).toBe('Replacement');
  expect(p.media.songNameChanged.size).toBe(0);
  expect(replacement.media.songNameChanged.size).toBe(1);
  delete w.window.plugins.Mediadataprovider;
  for (const tick of [...w.intervals.values()]) tick();
  expect(w.elements.get('statusText').textContent).toBe('iCUEメディアを待機中');
  expect(w.elements.get('playPauseButton').disabled).toBe(true);
  expect(replacement.media.songNameChanged.size).toBe(0);
  expect(w.intervals.size).toBe(1);
});

test('iCUE hides cancel requests and subscriptions, then visible resumes only once', async () => {
  const p = mediaProvider({}, {autoRespond:false}), w = widget(p);
  await w.flush();
  const old = [...p.requests];
  w.visibility('hidden');
  expect(w.timers.size).toBe(0);
  expect(w.intervals.size).toBe(0);
  expect(p.media.asyncResponse.size).toBe(0);
  for (const r of old) p.media.asyncResponse.emit(r.id, r.value);
  expect(w.elements.get('playPauseButton').disabled).toBe(true);
  p.data.songName = 'Resumed';
  w.visibility('visible'); w.event('pageshow');
  expect(w.elements.get('songName').textContent).toBe('Resumed');
  expect(w.intervals.size).toBe(1);
  expect(p.media.songNameChanged.size).toBe(1);
});

test('iCUE shows loading and unavailable states for async-only timeouts, then recovers', async () => {
  const p = mediaProvider({}, {asyncOnly:true, autoRespond:false}), w = widget(p);
  expect(w.elements.get('deck').dataset.status).toBe('loading');
  await w.flush(); await w.flush(3500);
  expect(w.elements.get('deck').dataset.status).toBe('error');
  expect(w.elements.get('playPauseButton').disabled).toBe(true);
  for (const tick of [...w.intervals.values()]) tick();
  for (const r of p.requests.slice(-5)) p.media.asyncResponse.emit(r.id, r.value);
  await w.flush();
  expect(w.elements.get('statusText').textContent).toBe('再生中');
  expect(w.elements.get('playPauseButton').disabled).toBe(false);
});

test('iCUE timeout fallback reads current properties and rejects stale successful snapshots', async () => {
  const p = mediaProvider({}, {autoRespond:false}), w = widget(p);
  await w.flush();
  p.data.songName = 'New while waiting';
  p.data.artist = 'New artist';
  await w.flush(3500);
  expect(w.elements.get('songName').textContent).toBe('New while waiting');
  expect(w.elements.get('artist').textContent).toBe('New artist');
  for (const tick of [...w.intervals.values()]) tick();
  const stale = p.requests.slice(-5);
  p.data.songName = 'Unannounced change';
  for (const r of stale) p.media.asyncResponse.emit(r.id, r.value);
  await w.flush();
  expect(w.elements.get('songName').textContent).toBe('Unannounced change');
  w.click('playPauseButton');
  expect(p.calls.length).toBe(1);
});

test('iCUE a destroyed provider cannot throw from rendering or enable commands', async () => {
  let destroyed = false;
  const p = mediaProvider();
  const media = new Proxy(p.media, {get(target, key) {
    if (destroyed) throw new Error('Qt object deleted');
    return Reflect.get(target, key);
  }});
  const w = widget({media});
  await w.flush();
  destroyed = true;
  for (const tick of [...w.intervals.values()]) tick();
  await w.flush();
  expect(w.elements.get('deck').dataset.status).toBe('error');
  expect(w.elements.get('playPauseButton').disabled).toBe(true);
  w.window.plugins.Mediadataprovider = p.media;
  for (const tick of [...w.intervals.values()]) tick();
  expect(w.elements.get('songName').textContent).toBe('Track A');
});

test('iCUE personalization keeps old IDs and accepts only bounded typed values', () => {
  const w = widget(mediaProvider());
  w.run('let textColor = "#fedcba"; let transparency = 75; let showArtwork = false; let showAlbum = false; let accentColor = "#000000"; window.icueEvents.onDataUpdated()');
  expect(w.styles.get('--ink')).toBe('#fedcba');
  expect(w.styles.get('--background-opacity')).toBe('0.25');
  expect(w.styles.get('--art-display')).toBe('none');
  expect(w.styles.get('--album-display')).toBe('none');
  expect(w.styles.get('--accent-ink')).toBe('#ffffff');
  w.run('transparency = 150; textColor = "red; background:url(https://example.com)"; window.icueEvents.onDataUpdated()');
  expect(w.styles.get('--background-opacity')).toBe('0');
  expect(w.styles.get('--ink')).toBe('#fedcba');
  w.run('transparency = NaN; showArtwork = true; showAlbum = true; accentColor = "#ffffff"; window.icueEvents.onDataUpdated()');
  expect(w.styles.get('--background-opacity')).toBe('0');
  expect(w.styles.get('--accent-ink')).toBe('#000000');
  expect(w.elements.get('album').textContent).toBe('Album');
});
