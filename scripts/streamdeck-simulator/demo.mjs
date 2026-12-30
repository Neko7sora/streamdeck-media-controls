import {once} from "node:events";
import WebSocket from "ws";

// Short-lived client for the command-line demo and integration tests. It only uses
// the panel's public wire protocol, so input takes the same path as browser gestures.
export async function openPanel(url) {
  const {host, hash, origin} = new URL(url);
  const endpoint = "ws://" + host;
  const panel = new WebSocket(endpoint + "/panel", hash.slice(1), {origin});
  const frames = [];
  panel.on("message", data => frames.push(JSON.parse(data)));
  await once(panel, "open");

  // The SDK renders actions concurrently. Keep replies received while waiting for another action.
  async function wait(event, target, condition = () => true, after = 0) {
    // A cold XL render queues 36 keys and six dials alongside other CI tests.
    // Keep the shorter deadline for replies to gestures and reconnects.
    const initialRender = after === 0 && (event === "setImage" || event === "setFeedback");
    const signal = AbortSignal.timeout(initialRender ? 30_000 : 10_000);
    for (;;) {
      const frame = frames.slice(after).find(f => f.message?.event === event &&
        (!target || f.target === target) && condition(f.message));
      if (frame) return frame.message;
      if (panel.readyState !== WebSocket.OPEN) throw new Error("Simulator panel disconnected");
      try { await once(panel, "message", {signal}); }
      catch (error) {
        const replies = frames.slice(after).filter(f => f.direction === "fromPlugin");
        const last = frames.slice(-10).map(f => [f.message?.event, f.target].filter(Boolean).join(" ")).join(", ");
        throw new Error(`Missing ${event} for ${target}. Plugin replies: ${replies.length}. Last frames: ${last}`, {cause:error});
      }
    }
  }
  function send(event, options = {}) {
    panel.send(JSON.stringify({event, ...options}));
    return frames.length;
  }
  function context(target) {
    return frames.findLast(f => f.target === target && f.message?.event === "willAppear").message.context;
  }
  async function inspect(target) {
    const start = send("inspect", {context:context(target)});
    const signal = AbortSignal.timeout(5000);
    while (!frames.slice(start).some(f => f.inspect)) await once(panel, "message", {signal});
    const {uuid, info, actionInfo} = frames.findLast(f => f.inspect).inspect;
    const pi = new WebSocket(endpoint, {origin});
    await once(pi, "open", {signal});
    const post = (event, payload) => pi.send(JSON.stringify({event, context:uuid, action:actionInfo.action, payload}));
    pi.send(JSON.stringify({event:"registerPropertyInspector", uuid}));
    const response = once(pi, "message", {signal});
    post("sendToPlugin", {request:"options", settingsRevision:0});
    const options = JSON.parse((await response)[0]);
    return {post, info, actionInfo, options};
  }
  return {frames, wait, send, context, inspect, endpoint, origin, panel};
}

export async function runDemo(url) {
  const {wait, send, context, inspect, panel, frames} = await openPanel(url);
  try {
    const play = "play-pause", now = "now-playing-dial", volume = "volume-dial";
    await wait("setImage", play);
    // The displayed status and seek label follow the selected Stream Deck language.
    const {payload:initial} = await wait("setFeedback", now, m => m.payload.status && m.payload.volume);
    await wait("setFeedback", volume);
    const start = send("keyDown", {context:context(play)});
    send("keyUp", {context:context(play)});
    await wait("setImage", play, () => true, start);
    await wait("setFeedback", now, m => m.payload.status && m.payload.status !== initial.status, start);
    const pause = send("dialDown", {context:context(now)});
    send("dialUp", {context:context(now)});
    await wait("setFeedback", now, m => m.payload.status === initial.status, pause);
    send("dialRotate", {context:context(volume), ticks:1, pressed:false});
    await wait("setFeedback", volume, m => m.payload.value === "44%");
    send("touchTap", {context:context(now), tapPos:[100,90], hold:false});
    await wait("setFeedback", now, m => m.payload.position === "2:00 / 4:00");
    const radio = "volume-dial XL #1", app = "volume-dial XL #2";
    await wait("setFeedback", radio);
    await wait("setFeedback", app);
    send("dialRotate", {context:context(radio), ticks:-1, pressed:false});
    await wait("setFeedback", radio, m => m.payload.value === "98%");
    send("dialRotate", {context:context(app), ticks:-1, pressed:false});
    await wait("setFeedback", app, m => m.payload.value === "78%");
    const {post} = await inspect(now);
    const settings = frames.length;
    post("setSettings", {seekStep:10});
    await wait("setFeedback", now, m => m.payload.volume && m.payload.volume !== initial.volume, settings);
    const seek = send("dialRotate", {context:context(now), ticks:1, pressed:false});
    await wait("setFeedback", now, m => m.payload.position === "2:10 / 4:00", seek);
    send("closeInspector");
    await wait("propertyInspectorDidDisappear", now);
    await wait("setImage", "volume-up");
    await wait("setImage", "volume-down");
    send("disconnect");
    await wait("deviceDidDisconnect");
  } finally {
    panel.close();
  }
}
