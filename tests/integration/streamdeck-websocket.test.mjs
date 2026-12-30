import {test as base} from "vitest";
import {once} from "node:events";
import {mkdir, mkdtempDisposable} from "node:fs/promises";
import {join} from "node:path";
import WebSocket from "ws";
import {buildSimulatorBundle, startSimulator} from "../../scripts/streamdeck-simulator/server.mjs";
import {openPanel, runDemo} from "../../scripts/streamdeck-simulator/demo.mjs";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};

const test = base
  // oxlint-disable-next-line no-empty-pattern -- Vitest requires destructuring even with no fixture dependencies.
  .extend("bundle", {scope:"file"}, async ({}, {onCleanup}) => {
    const parent=join(import.meta.dirname, "../.generated");
    await mkdir(parent, {recursive:true});
    const bundle=await mkdtempDisposable(join(parent, "simulator-bundle-"));
    onCleanup(() => bundle.remove());
    await buildSimulatorBundle(bundle.path);
    return bundle.path;
  })
  .extend("deck", async ({bundle}, {onCleanup}) => {
    const simulator = await startSimulator({bundle});
    onCleanup(simulator.close);
    return openPanel(simulator.url);
  });

test.concurrent("the real SDK registers, gets global settings, and renders all manifest actions on the full XL layout", async ({expect, deck}) => {
  const {frames, wait, send, context} = deck;
  const {uuid} = await wait("registerPlugin");
  expect(frames[0].message.event).toBe("registerPlugin");
  expect(uuid).not.toBe(manifest.UUID);
  const request = await wait("getGlobalSettings");
  expect(request.context).toBe(uuid);
  expect(request.id).toBeTruthy();
  const settings = await wait("didReceiveGlobalSettings", null, m => m.id === request.id);
  expect(settings.payload.settings).toStrictEqual({chromeBridgeEnabled:false, icueBridgeEnabled:false});
  const device = await wait("deviceDidConnect");
  expect(device.deviceInfo.type).toBe(13);
  expect(device.deviceInfo.size).toStrictEqual({columns:9, rows:4});

  for (const action of manifest.Actions) {
    const name = action.UUID.split(".").at(-1);
    const appeared = await wait("willAppear", name);
    expect(appeared.action).toBe(action.UUID);
    expect(appeared.device).toBe(device.device);
    expect(appeared.payload.controller).toBe(action.Controllers[0]);
    expect(appeared.payload.isInMultiAction).toBe(false);
    expect(appeared.payload.resources).toStrictEqual({});
    const rendered = await wait(action.Encoder ? "setFeedback" : "setImage", name);
    expect(rendered.context).toBe(appeared.context);
    if (!action.Encoder) {
      expect(rendered.payload.image).toMatch(/^data:image\/png;base64,iVBOR/);
      const bytes = Buffer.from(rendered.payload.image.split(",")[1], "base64");
      expect(bytes.readUInt32BE(16)).toBe(144);
      expect(bytes.readUInt32BE(20)).toBe(144);
    }
  }
  expect((await wait("setTitle", "play-pause")).payload.title).toBe("");
  expect((await wait("setFeedbackLayout", "volume-dial")).payload.layout).toBe("layouts/volume-dial.json");
  const initialKeys = frames.filter(f => f.message.event === "willAppear" && f.message.payload.controller === "Keypad");
  expect(initialKeys.length).toBe(36);
  expect(new Set(initialKeys.map(f => JSON.stringify(f.message.payload.coordinates))).size).toBe(36);
  expect(initialKeys.filter(f => f.message.payload.settings.speedKey).length).toBe(4);
  expect(new Set(initialKeys.map(f => f.target)).size).toBe(36);
  await Promise.all(initialKeys.map(f => wait("setImage", f.target)));
  expect(new Set(frames.filter(f => f.message.event === "willAppear").map(f => f.message.action))).toStrictEqual(new Set(manifest.Actions.map(a => a.UUID)));
  const start = send("keyDown", {context:context("volume-up")});
  send("keyUp", {context:context("volume-up")});
  await wait("setFeedback", "volume-dial", m => m.payload.value === "44%", start);
  send("disconnect");
  await wait("deviceDidDisconnect");
  expect(frames.filter(f => f.message.event === "willDisappear").length).toBe(42);
  const oldKey = context("play-pause");
  const reconnect = send("connect");
  await wait("setImage", "play-pause", () => true, reconnect);
  expect(context("play-pause")).not.toBe(oldKey);
  const stale = send("keyDown", {context:oldKey});
  send("keyDown", {context:context("play-pause")});
  await wait("keyDown", "play-pause", () => true, stale);
  expect(!frames.slice(stale).some(f => f.message.context === oldKey)).toBeTruthy();
  expect(frames.filter(f => f.message.event === "registerPlugin").length).toBe(1);
});

test.concurrent("key, dial and touch gestures reach the plugin and cause targeted feedback", async ({expect, deck}) => {
  const {frames, wait, send, context} = deck;
  const play = "play-pause", now = "now-playing-dial", volume = "volume-dial";
  const initial = await wait("setImage", play);
  await wait("setFeedback", now);
  await wait("setFeedback", volume);
  const start = send("keyDown", {context:context(play), payload:{settings:{globalKeys:true}}});
  send("keyUp", {context:context(play)});
  const pressed = await wait("keyDown", play);
  expect(pressed.payload).toStrictEqual({controller:"Keypad", coordinates:{column:4,row:3},
    resources:{}, settings:{mediaTarget:"demo-0"}, isInMultiAction:false});
  await wait("keyUp", play);
  await wait("setFeedback", now, m => m.payload.status === "Playing", start);
  expect((await wait("setImage", play, () => true, start)).payload.image).not.toBe(initial.payload.image);
  const pause = send("dialDown", {context:context(now)});
  send("dialUp", {context:context(now)});
  await wait("dialUp", now);
  await wait("setFeedback", now, m => m.payload.status === "Paused", pause);

  send("touchTap", {context:context(now), tapPos:[100,90], hold:false});
  await wait("setFeedback", now, m => m.payload.position === "2:00 / 4:00");
  send("dialRotate", {context:context(now), ticks:-2, pressed:false});
  await wait("setFeedback", now, m => m.payload.position === "1:50 / 4:00");
  const invalid = send("dialRotate", {context:context(play), ticks:3, pressed:true});
  send("touchTap", {context:context(now), tapPos:[200,90], hold:false});
  send("dialRotate", {context:context(volume), ticks:3, pressed:true});
  await wait("setFeedback", volume, m => m.payload.value === "48%");
  expect(frames.slice(invalid).filter(f => f.direction === "toPlugin" && f.message.context)
    .map(f => f.message.event)).toStrictEqual(["dialRotate"]);
  const dial = await wait("dialRotate", volume);
  expect(dial.payload).toStrictEqual({controller:"Encoder", coordinates:{column:4,row:0},
    resources:{}, settings:{}, pressed:true, ticks:3});
  send("dialDown", {context:context(volume)});
  send("dialUp", {context:context(volume)});
  await wait("setFeedback", volume, m => m.payload.indicator?.bar_fill_c === "#ffc46b");
  expect(!frames.some(f => f.message.event === "showAlert")).toBeTruthy();
});

test.concurrent("playback time and the active dial keep advancing between provider samples", async ({expect, deck}) => {
  const {frames, wait, send, context} = deck;
  const dial = "now-playing-dial", radio = "volume-dial XL #1", time = "playback-time";
  const initial = await wait("setFeedback", dial);
  const initialTime = await wait("setImage", time);
  await wait("setFeedback", radio);
  const start = send("dialDown", {context:context(dial)});
  send("dialUp", {context:context(dial)});
  await wait("setFeedback", dial, m => m.payload.status === "Playing", start);
  // The simulator sends no further snapshots while playing. Several timer
  // ticks can leave the same whole second and rounded progress on the key.
  await wait("setFeedback", dial, m => m.payload.position && m.payload.position !== initial.payload.position, start);
  await wait("setImage", time, m => m.payload.image !== initialTime.payload.image, start);
  expect(!frames.slice(start).some(f => f.target === radio && f.message.event === "setFeedback")).toBeTruthy();
});

test.concurrent("alternating the dial and seek keys moves one step from the last paused position", async ({expect, deck}) => {
  const {wait, send, context} = deck;
  const dial = "now-playing-dial";
  async function position(after) {
    const update = await wait("setFeedback", dial, m => !!m.payload.position, after);
    return update.payload.position;
  }
  expect(await position(0)).toBe("1:12 / 4:00");
  await wait("setImage", "seek-backward");
  const turn = () => send("dialRotate", {context:context(dial), ticks:1, pressed:false});
  expect(await position(turn())).toBe("1:17 / 4:00");
  const back = send("keyDown", {context:context("seek-backward")});
  send("keyUp", {context:context("seek-backward")});
  expect(await position(back)).toBe("1:12 / 4:00");
  expect(await position(turn())).toBe("1:17 / 4:00");
});

test.concurrent("consecutive holds advance the selection even before the dial redraws", async ({expect, deck}) => {
  const {wait, send, context, inspect} = deck;
  const dial = "now-playing-dial";
  await wait("setFeedback", dial);
  const {post} = await inspect(dial);
  post("setSettings", {seekStep:10});
  await wait("setFeedback", dial, m => m.payload.volume === "±10s");
  const hold = () => send("touchTap", {context:context(dial), tapPos:[70,30], hold:true});
  const start = hold();
  hold();
  const first = await wait("setSettings", dial, () => true, start);
  const second = await wait("setSettings", dial, m => m !== first, start);
  expect(first.payload).toStrictEqual({seekStep:10, mediaTarget:"demo-1"});
  expect(second.payload).toStrictEqual({seekStep:10, mediaTarget:"demo-0"});
  await wait("setFeedback", dial, m => m.payload.position === "1:12 / 4:00", start);
});

test.concurrent("four encoders keep distinct contexts, feedback and saved settings for repeated actions", async ({expect, deck}) => {
  const {frames, wait, send, context, inspect} = deck;
  await wait("setFeedback", "volume-dial XL #1");
  const switched = send("switchDevice", {mode:"plus"});
  const names = ["now-playing-dial", "volume-dial", "now-playing-dial #3", "volume-dial #4"];
  const [now, system, radio, app] = names;
  const slots = await Promise.all(names.map(name => wait("willAppear", name, () => true, switched)));
  expect(new Set(slots.map(slot => slot.context)).size).toBe(4);
  for (const [column, slot] of slots.entries()) {
    expect(slot.payload.controller).toBe("Encoder");
    expect(slot.payload.coordinates).toStrictEqual({column, row:0});
    expect(slot.action).toBe(slots[column % 2].action);
    expect((await wait("setFeedback", names[column], () => true, switched)).context).toBe(slot.context);
  }
  const start = send("touchTap", {context:context(radio), tapPos:[100,90], hold:false});
  await wait("setFeedback", radio, m => m.payload.position === "2:00 / 4:00", start);
  send("dialRotate", {context:context(app), ticks:2, pressed:false});
  await wait("setFeedback", app, m => m.payload.value === "84%", start);
  expect(!frames.slice(start).some(f => [now, system].includes(f.target) && f.message.event === "setFeedback")).toBeTruthy();

  const {post, actionInfo} = await inspect(radio);
  expect(actionInfo.context).toBe(context(radio));
  post("setSettings", {mediaTarget:"demo-1", seekStep:10});
  await wait("setFeedback", radio, m => m.payload.volume === "±10s");
  const reconnect = send("disconnect");
  send("connect");
  const restored = await wait("willAppear", radio, () => true, reconnect);
  expect(restored.context).not.toBe(slots[2].context);
  expect(restored.payload.settings).toStrictEqual({mediaTarget:"demo-1", seekStep:10});
  expect((await wait("willAppear", now, () => true, reconnect)).payload.settings).toStrictEqual({});
  await wait("setFeedback", radio, m => m.payload.volume === "±10s", reconnect);
  await wait("setFeedback", now, m => m.payload.volume === "±5s", reconnect);
  await wait("setFeedback", system, m => m.payload.value === "42%", reconnect);
  await wait("setFeedback", app, m => m.payload.value === "84%", reconnect);
});

test.concurrent("a separate inspector socket exchanges settings, targets, and correlated reads with the SDK", async ({expect, deck}) => {
  const {frames, wait, send, context, inspect} = deck;
  const name = "now-playing-dial";
  await wait("setFeedback", name);
  const {post, info, actionInfo, options} = await inspect(name);
  expect(info.plugin.uuid).toBe(manifest.UUID);
  expect(info.application.language).toBe("ja");
  expect(actionInfo.context).toBe(context(name));
  expect(options.event).toBe("sendToPropertyInspector");
  expect(options.context).toBe(actionInfo.context);
  expect(options.payload.protocol).toBe(2);
  expect(options.payload.sessions.length).toBe(2);
  expect(options.payload.chromeIntegration.enabled).toBe(false);
  expect(options.payload.icueIntegration.enabled).toBe(false);
  const start = frames.length;
  // A plugin-only command from the inspector is traceable but cannot drive the display.
  post("setFeedbackLayout");
  post("sendToPlugin", {request:"setChromeIntegration", enabled:true});
  post("setSettings", {seekStep:10, showArtwork:false});
  const update = await wait("didReceiveSettings", name);
  expect(update.id).toBe(undefined);
  expect(update.payload.settings.seekStep).toBe(10);
  const unsupported = frames.slice(start).find(f => f.message?.event === "setFeedbackLayout" && f.direction === "fromInspector");
  expect(unsupported).toBeTruthy();
  expect(unsupported.items).toBe(undefined);
  expect(!frames.slice(start).some(f => f.direction === "toPlugin" && f.message.payload?.request === "setChromeIntegration")).toBeTruthy();
  await wait("setFeedbackLayout", name, m => m.payload?.layout === "bin/layouts/now-playing-0.json", start);
  await wait("setFeedback", name, m => m.payload.volume === "±10s");
  send("touchTap", {context:context(name), tapPos:[70,30], hold:true});
  const saved = await wait("setSettings", name, m => !!m.payload.mediaTarget);
  expect(saved.payload.mediaTarget).toBe(options.payload.sessions[1].id);
  await wait("didReceiveSettings", name, m => m.payload.settings.mediaTarget === saved.payload.mediaTarget);
  post("sendToPlugin", {request:"options", settingsRevision:2});
  const read = await wait("getSettings", name);
  expect(read.id).toBeTruthy();
  const reply = await wait("didReceiveSettings", name, m => m.id === read.id);
  expect(reply.payload.settings).toStrictEqual(saved.payload);
  post("setSettings", {mediaTarget:"missing"});
  await wait("setFeedback", name, m => m.payload.position === "--:-- / --:--");
  send("dialDown", {context:context(name)});
  await wait("showAlert", name);
  send("closeInspector");
  await wait("propertyInspectorDidDisappear", name);
  const reconnect = send("disconnect");
  send("connect");
  const restored = await wait("willAppear", name, () => true, reconnect);
  expect(restored.payload.settings).toStrictEqual({mediaTarget:"missing"});
});

test.concurrent("the simulator rejects unregistered peers, unrelated origins, and unauthenticated panels", async ({expect, deck}) => {
  const {endpoint, origin} = deck;
  await expect(once(new WebSocket(endpoint, {origin:"https://example.invalid"}), "open")).rejects.toThrow(/403/);
  await expect(once(new WebSocket(endpoint + "/panel", "bad-token", {origin}), "open")).rejects.toThrow(/403/);
  for (const options of [{}, {origin}]) {
    const socket = new WebSocket(endpoint, options);
    await once(socket, "open");
    socket.send(JSON.stringify({event:"registerPlugin", uuid:manifest.UUID}));
    expect((await once(socket, "close"))[0]).toBe(1008);
  }
  for (const [value, code] of [["not JSON", 1008], [" ".repeat(65537), 1009]]) {
    const socket = new WebSocket(endpoint, {origin});
    await once(socket, "open");
    socket.send(value);
    expect((await once(socket, "close"))[0]).toBe(code);
  }
  for (const path of ["/manifest.json", "/build-model.mjs", "/stream-deck-stp-1.stp", "/plus.mesh.gz"]) {
    expect((await fetch(origin + path)).status).toBe(404);
  }
});

test.concurrent("the simulator serves the CAD front and packed body, key and dial without a STEP reader", async ({expect, deck}) => {
  const {origin} = deck;
  const image = await fetch(origin + "/plus.webp");
  expect(image.headers.get("content-type")).toBe("image/webp");
  expect(Buffer.from(await image.arrayBuffer()).toString("ascii", 8, 12)).toBe("WEBP");
  const mesh = await fetch(origin + "/plus.mesh");
  expect(mesh.headers.get("content-encoding")).toBe("gzip");
  expect(mesh.headers.get("cross-origin-resource-policy")).toBe("same-origin");
  const data = Buffer.from(await mesh.arrayBuffer());
  const body = data.readUInt32LE(0), key = data.readUInt32LE(4);
  const count = (data.length-8)/10;
  for (const n of [body, key, count-body-key]) {
    expect(n > 0 && n % 3 === 0, "each CAD part contains whole triangles").toBeTruthy();
  }
  expect(data[8 + (body+key)*10 + 9], "last part is the instanced metal knob").toBe(4);
});

test.concurrent("the simulator passes a canonical regional language to the inspector", async ({expect, bundle}) => {
  await using simulator = await startSimulator({bundle, language:"en-gb"});
  const {wait, inspect} = await openPanel(simulator.url);
  await wait("setFeedback", "now-playing-dial");
  const {info} = await inspect("now-playing-dial");
  expect(info.application.language).toBe("en-GB");
});

test("the simulator rejects malformed language tags before creating a session", async ({expect}) => {
  await expect(startSimulator({language:"en-!"})).rejects.toThrow(RangeError);
});

test.concurrent("headless demo emits a complete trace and shuts down without a browser", async ({expect, bundle, onTestFinished}) => {
  const trace = [];
  const simulator = await startSimulator({bundle, onFrame:frame => trace.push(frame)});
  onTestFinished(simulator.close);
  await runDemo(simulator.url);
  await simulator.close();
  expect(await simulator.done).toBe(undefined);
  expect(trace[0].message.event).toBe("registerPlugin");
  expect(trace.some(f => f.target === "now-playing-dial" && f.message.payload?.position === "2:10 / 4:00")).toBe(true);
  expect(trace.filter(f => f.message.event === "deviceDidDisconnect").length).toBe(1);
  expect(trace.filter(f => f.message.event === "willDisappear").length).toBe(42);
  expect(!trace.some(f => f.message.event === "showAlert")).toBeTruthy();
});

test.concurrent("simulated speed keys and dial update the paused timeline and playback-time resets it", async ({expect, deck}) => {
  const {frames, wait, context, send, inspect} = deck;
  const dial = "now-playing-dial", time = "playback-time", key = "rate-up";
  const press = name => {
    const start = send("keyDown", {context:context(name)});
    send("keyUp", {context:context(name)});
    return start;
  };
  const original = await wait("setImage", time);
  await wait("setImage", key);
  await wait("setFeedback", dial);
  (await inspect(dial)).post("setSettings", {dialMode:"rate", speedStep:0.1});
  const mode = await wait("setFeedback", dial, m => m.payload.volume !== "±5s");
  expect(mode.payload.volume).toBe("1×");
  const turn = send("dialRotate", {context:context(dial), ticks:2, pressed:false});
  await wait("setFeedback", dial, m => m.payload.volume === "1.2×", turn);
  await wait("setImage", time, m => m.payload.image !== original.payload.image, turn);
  await wait("setFeedback", dial, m => m.payload.volume === "0.95×", press("rate-down"));
  await wait("setFeedback", dial, m => m.payload.volume === "1.2×", press(key));
  const start = frames.length;
  (await inspect(key)).post("setSettings", {speedKey:true, speedStep:0.05});
  await wait("didReceiveSettings", key, m => m.payload.settings.speedStep === 0.05, start);
  send("disconnect");
  const speed = send("connect");
  expect((await wait("willAppear", key, () => true, speed)).payload.settings.speedStep).toBe(0.05);
  await wait("setImage", key, () => true, speed);
  await wait("setImage", time, () => true, speed);
  await wait("setFeedback", dial, m => m.payload.volume === "1.2×", speed);
  await wait("setFeedback", dial, m => m.payload.volume === "1.25×", press(key));
  const reset = press(time);
  await wait("setFeedback", dial, m => m.payload.volume === "1×", reset);
  await wait("setImage", time, m => m.payload.image === original.payload.image, reset);
  expect(!frames.some(f => f.message?.event === "showAlert")).toBeTruthy();
});
