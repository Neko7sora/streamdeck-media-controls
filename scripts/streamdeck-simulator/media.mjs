// Only resolved by the simulator build. No media or volume commands reach the OS.
import sharp from "sharp";
import {playbackPosition} from "../../app/src/media/media-model.ts";
import {validateSnapshot} from "../../app/src/media/media-validation.ts";

// Render each demo cover once and send it through the normal media pipeline.
async function track(title, sky, horizon, sun, x) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">
    <linearGradient id="sky" x2="0" y2="1">
      <stop stop-color="${sky}"/><stop offset="1" stop-color="${horizon}"/>
    </linearGradient>
    <rect width="144" height="144" fill="url(#sky)"/>
    <circle cx="${x}" cy="31" r="21" fill="${sun}"/>
    <path fill="#32285a" d="M0 47L24 36L66 56L117 33L144 46V144H0Z"/>
    <path fill="#14142e" d="M0 36L75 67L144 42V144H0Z"/>
    <path fill="${horizon}" d="M72 65L48 144H13Z M72 65L96 144H131Z"/>
  </svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return {title, artwork_data_url:"data:image/png;base64," + png.toString("base64")};
}
const tracks = await Promise.all([
  track("Night Drive", "#5825aa", "#ff5388", "#ffcb72", 109),
  track("Afterglow", "#db4152", "#ffbc57", "#fff2ba", 72),
  track("Blue Hour", "#09438e", "#22efcc", "#c9ffff", 104)
]);
const sessions = ["Player", "Radio"].map((app_id, index) => ({
  session_id: "demo-" + index, app_id, ...tracks[index], artist: index ? "Beacon" : "Orbit",
  playback_state: "paused", playback_rate:1, controls: {toggle:true, next:true, previous:true, stop:true, seek:true, rate:true},
  timeline: {start_sec:0, position_sec:index ? 36 : 72, end_sec:240, min_seek_sec:0, max_seek_sec:240, updated_at:Date.now()}
}));
const audio = {
  master: {id:"master", name:"System", volume:0.42, muted:false},
  sessions: [
    {id:"demo-audio", name:"Player", volume:0.8, muted:false},
    {id:"demo-radio", name:"Radio", volume:1, muted:false},
    {id:"demo-chat", name:"Chat", volume:0.73, muted:false},
    {id:"demo-phone", name:"Phone", volume:0.87, muted:false}
  ]
};
const source = process.platform === "darwin" ? "macos" : "windows";
let publish;
const timers = new Map();

export function startNative(onSnapshot) {
  publish = () => onSnapshot(validateSnapshot({current:sessions[0], sessions, audio}, source));
  publish();
  return () => { for (const timer of timers.values()) clearTimeout(timer); };
}

export async function nativeCommand({command, target, delta, session_id, position, ticks, step_hundredths:step = 25}) {
  if (command === "volume" || command === "mute") {
    const output = target === "master" ? audio.master : audio.sessions.find(item => item.id === target);
    if (!output) throw new Error("Unknown simulated audio target");
    if (command === "mute") output.muted = !output.muted;
    else output.volume = Math.min(100, Math.max(0, Math.round((output.volume + delta) * 100))) / 100;
  } else {
    const media = sessions.find(item => item.session_id === session_id);
    if (!media) throw new Error("Unknown simulated media target");
    const timeline = media.timeline;
    const now = Date.now();
    let next = playbackPosition({...media, source}, now);
    switch (command) {
      case "play-pause":
        media.playback_state = media.playback_state === "playing" ? "paused" : "playing";
        if (next >= timeline.end_sec) next = 0;
        break;
      case "stop":
        media.playback_state = "stopped";
        next = 0;
        break;
      case "rate": {
        if (!Number.isInteger(ticks) || !ticks || Math.abs(ticks) > 40 || ![5,10,20,25,50,100].includes(step)) {
          throw new Error("Invalid simulated speed adjustment");
        }
        const current = Math.round(media.playback_rate * 100);
        const base = current <= 10 && step > 10 ? 0 : current;
        media.playback_rate = Math.max(10, Math.min(1000, base + ticks * step)) / 100;
        break;
      }
      case "rate-reset":
        media.playback_rate = 1;
        break;
      case "seek":
        if (!Number.isFinite(position)) throw new Error("Invalid simulated position");
        next = position;
        break;
      case "next":
      case "previous":
        const index = tracks.findIndex(item => item.title === media.title);
        const offset = command === "next" ? 1 : -1;
        Object.assign(media, tracks[(index + offset + tracks.length) % tracks.length]);
        next = 0;
        break;
      default: throw new Error("Unknown simulated command");
    }
    timeline.position_sec = next;
    timeline.updated_at = now;
    clearTimeout(timers.get(media));
    if (media.playback_state === "playing") {
      const timer = setTimeout(() => {
        media.playback_state = "stopped";
        timeline.position_sec = timeline.end_sec;
        publish();
      }, (timeline.end_sec - next) * 1000 / media.playback_rate);
      timer.unref?.();
      timers.set(media, timer);
    }
  }
  publish();
}

export function sendMediaKey(command, count = 1) {
  if (command === "mute" || command.startsWith("volume-")) {
    return nativeCommand({command:command === "mute" ? "mute" : "volume", target:"master",
      delta:(command === "volume-up" ? 1 : -1) * count * 0.02});
  }
  return nativeCommand({command, session_id:sessions[0].session_id});
}
