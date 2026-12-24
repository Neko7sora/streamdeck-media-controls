import {Deck} from "../streamdeck-simulator/deck.mjs";
import {DISPLAY_UPDATE_INTERVAL_MS} from "../../app/src/rendering/display-guidelines.js";
import {setLanguage} from "../../app/src/localization.js";
import {startMediaPolling, subscribe} from "../../app/src/media/media-state.js";
import {MediaSeeking} from "../../app/src/media/media-seek.js";
import {PlayPause, Previous, Next, Stop, Mute, VolumeUp, VolumeDown, VolumeDial} from "../../app/src/streamdeck/control-actions.js";
import {NowPlayingDial} from "../../app/src/streamdeck/now-playing-actions.js";
import {PlaybackTime, SeekBackward, SeekForward} from "../../app/src/streamdeck/seek-actions.js";
import {startPropertyInspector} from "../../app/src/streamdeck/property-inspector.js";
import {registerActions} from "./sdk.js";
import {inspectorHtml} from "site-assets";

const deck = new Deck();

export function openPanel() {
  setLanguage("ja");
  const seeking = new MediaSeeking();
  const actions = [
    new PlayPause(), new Previous(), new Next(), new Stop(), new Mute(),
    new VolumeUp(), new VolumeDown(), new VolumeDial(), new NowPlayingDial(seeking),
    new PlaybackTime(), new SeekBackward(seeking), new SeekForward(seeking)
  ];
  registerActions(deck, actions);
  startPropertyInspector();
  subscribe(update => actions.forEach(action => action.refresh(update)));
  startMediaPolling(console.warn);
  setInterval(() => actions.forEach(action => action.animate()), DISPLAY_UPDATE_INTERVAL_MS);

  const panel = {readyState:1, send:data => deck.input(JSON.parse(data))};
  // Defer the first frame until panel.js has attached its listeners.
  queueMicrotask(() => deck.attachPanel({
    readyState:1, once() {},
    send:data => panel.onmessage({data})
  }));
  return panel;
}

// The existing settings page uses a message channel with WebSocket semantics.
// Only the generated inspector calls this in-memory adapter.
class InspectorChannel {
  static OPEN = 1;
  readyState = 1;
  host = {
    readyState:1,
    send:data => this.onmessage?.({data}),
    once:(_, callback) => { this.closed = callback; },
    close:() => this.close()
  };
  constructor() { queueMicrotask(() => this.onopen?.()); }
  send(data) {
    const message = JSON.parse(data);
    if (message.event === "registerPropertyInspector") deck.registerInspector(this.host, message);
    else deck.fromInspector(this.host, message);
  }
  close() {
    if (this.readyState !== 1) return;
    this.readyState = this.host.readyState = 3;
    this.closed?.();
    this.onclose?.();
  }
}

export function loadInspector(frame) {
  frame.srcdoc = inspectorHtml;
  const connect = frame.onload;
  frame.onload = () => {
    frame.contentWindow.DemoChannel = InspectorChannel;
    connect();
  };
}

// Loading as a classic script also works for file:// without a fetch or CORS.
export async function loadMesh() {
  if (!window.deckMesh) {
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "static/mesh.js";
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  }
  const bytes = Uint8Array.from(atob(window.deckMesh), ch => ch.charCodeAt(0));
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")));
}
