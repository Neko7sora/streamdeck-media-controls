// JavaScript for Automation, executed by /usr/bin/osascript. No shell commands.
function run(argv) {
  ObjC.import("AppKit");
  var request = JSON.parse(argv[0]);
  var apps = ['com.apple.Music', 'com.spotify.client'];
  function read(fn) { try { return fn(); } catch (_) { return null; } }
  function outputVolume(settings) {
    var value = settings.outputVolume;
    return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
  }
  function outputMuted(settings) {
    return typeof settings.outputMuted === 'boolean' ? settings.outputMuted : null;
  }
  function session(id) {
    var running = $.NSRunningApplication.runningApplicationsWithBundleIdentifier(id);
    if (Number(running.count) === 0) return null;
    var processId = running.objectAtIndex(0).processIdentifier;
    var app = Application(id);
    if (!app.running()) return null;
    var state = app.playerState();
    if (state !== 'playing' && state !== 'paused') return null;
    var track = app.currentTrack();
    var identity = track.id();
    // Music uses numeric IDs and Spotify uses strings. Never turn a missing
    // ID into a shared command target for unrelated tracks.
    if (typeof identity === 'string' ? !identity.trim() : !Number.isSafeInteger(identity)) return null;
    var duration = read(function () { return track.duration(); });
    if (!Number.isFinite(duration) || duration < 0) duration = null;
    if (id === 'com.spotify.client' && duration !== null) duration /= 1000;
    var position = read(function () { return app.playerPosition(); });
    if (!Number.isFinite(position)) position = null;
    return {source:'macos', session_id:'macos:' + id + ':' + processId + ':' + identity, app_id:id,
      title:read(function () { return track.name(); }), artist:read(function () { return track.artist(); }),
      album:read(function () { return track.album(); }), playback_state:state,
      controls:{toggle:true,play:true,pause:true,next:true,previous:true,stop:id==='com.apple.Music',seek:position!==null && duration>0},
      timeline:{updated_at:Date.now(),start_sec:0,end_sec:duration,position_sec:position,min_seek_sec:0,max_seek_sec:duration}};
  }
  var system = Application.currentApplication(); system.includeStandardAdditions = true;
  if (request.command === 'snapshot') {
    var errors = [], sessions = [];
    apps.forEach(function (id) { try { var value = session(id); if(value) sessions.push(value); } catch (e) { errors.push(id + ': ' + e.message); } });
    var audio = null;
    try {
      var v = system.getVolumeSettings();
      var level = outputVolume(v);
      audio = {master:{id:'master',name:'System',volume:level === null ? null : level/100,muted:outputMuted(v)},sessions:[],observed_at:Date.now()};
    } catch (e) { errors.push(e.message); }
    return JSON.stringify({current:sessions.filter(function(s){return s.playback_state==='playing';})[0] || sessions[0] || null,sessions:sessions,audio:audio,errors:errors});
  }
  if (Date.now() >= request.expires_at) throw Error('Expired command');
  if (request.command === 'volume' || request.command === 'mute') {
    if(request.target !== 'master') throw Error('Only system volume is supported on macOS');
    if(request.command === 'mute') {
      var muted = outputMuted(system.getVolumeSettings());
      if (muted === null) throw Error('System mute state unavailable');
      if (Date.now() >= request.expires_at) throw Error('Expired command');
      system.setVolume(null,{outputMuted:!muted});
      return 'ok';
    }
    var percent;
    if(request.value !== undefined) {
      if(request.delta !== undefined || !Number.isFinite(request.value) || request.value < 0 || request.value > 1) throw Error('Invalid absolute volume');
      percent = request.value * 100;
    } else {
      if(!Number.isFinite(request.delta) || Math.abs(request.delta) > 0.64) throw Error('Invalid volume delta');
      var currentVolume = outputVolume(system.getVolumeSettings());
      if (currentVolume === null) throw Error('System volume unavailable');
      percent = Math.max(0,Math.min(100,currentVolume + request.delta * 100));
    }
    if (Date.now() >= request.expires_at) throw Error('Expired command');
    system.setVolume(null,{outputVolume:Math.round(percent)});
    return 'ok';
  }
  if (request.target === 'global' && request.session_id === undefined &&
      (request.command === 'previous' || request.command === 'next')) {
    ObjC.import('CoreGraphics');
    ObjC.bindFunction('CGPreflightPostEventAccess', ['bool', []]);
    if (!$.CGPreflightPostEventAccess()) {
      ObjC.bindFunction('CGRequestPostEventAccess', ['bool', []]);
      $.CGRequestPostEventAccess();
      throw Error('Allow Accessibility access for macOS media keys and retry');
    }
    // Apple keyboard transport keys use NX_KEYTYPE_FAST / NX_KEYTYPE_REWIND.
    var key = request.command === 'next' ? 19 : 20;
    // JXA exposes event.CGEvent as an opaque Ref. Keep the returned CGEvent as an object.
    ObjC.bindFunction('objc_msgSend', ['id', ['id', 'SEL']]);
    var events = [0xA00, 0xB00].map(function (flags) {
      // NSSystemDefined, NX_SUBTYPE_AUX_CONTROL_BUTTONS, key down then up.
      var event = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(
        14, $.NSMakePoint(0, 0), flags, 0, 0, null, 8, (key << 16) | flags, -1);
      var cgEvent = $.objc_msgSend(event, 'CGEvent');
      if ($.CGEventGetType(cgEvent) !== 14) throw Error('Invalid media key event');
      return cgEvent;
    });
    if (Date.now() >= request.expires_at) throw Error('Expired command');
    $.CGEventPost(0, events[0]);
    $.CGEventPost(0, events[1]);
    return 'ok';
  }
  var id = apps.filter(function(id){return request.session_id.indexOf('macos:'+id+':')===0;})[0];
  if(!id) throw Error('Unknown media target');
  var current = session(id);
  if(!current || current.session_id !== request.session_id || Date.now() >= request.expires_at) throw Error('Stale media target');
  var app = Application(id);
  switch(request.command) {
    case 'play-pause': app.playpause(); break;
    case 'play': app.play(); break;
    case 'pause': app.pause(); break;
    case 'next': app.nextTrack(); break;
    case 'previous': app.previousTrack(); break;
    case 'stop': if(id!=='com.apple.Music') throw Error('Stop unsupported'); app.stop(); break;
    case 'seek':
      if(!current.controls.seek || !Number.isFinite(request.position) || request.position<0 || request.position>current.timeline.end_sec) throw Error('Invalid seek');
      app.playerPosition = request.position; break;
    default: throw Error('Unsupported command');
  }
  return 'ok';
}
