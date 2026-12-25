import {test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import WebSocket from "ws";
import {startSimulator} from "../../scripts/streamdeck-simulator/server.mjs";
import {openPanel, runDemo} from "../../scripts/streamdeck-simulator/demo.mjs";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};

async function openDeck(t) {
  const simulator = await startSimulator();
  t.after(simulator.close);
  return openPanel(simulator.url);
}

test("the real SDK registers, gets global settings, and renders all manifest actions on the full XL layout", async t => {
  const {frames, wait, send, context} = await openDeck(t);
  const {uuid} = await wait("registerPlugin");
  assert.equal(frames[0].message.event, "registerPlugin");
  assert.notEqual(uuid, manifest.UUID);
  const request = await wait("getGlobalSettings");
  assert.equal(request.context, uuid);
  assert.ok(request.id);
  const settings = await wait("didReceiveGlobalSettings", null, m => m.id === request.id);
  assert.deepEqual(settings.payload.settings, {chromeBridgeEnabled:false, icueBridgeEnabled:false});
  const device = await wait("deviceDidConnect");
  assert.equal(device.deviceInfo.type, 13);
  assert.deepEqual(device.deviceInfo.size, {columns:9, rows:4});

  for (const action of manifest.Actions) {
    const name = action.UUID.split(".").at(-1);
    const appeared = await wait("willAppear", name);
    assert.equal(appeared.action, action.UUID);
    assert.equal(appeared.device, device.device);
    assert.equal(appeared.payload.controller, action.Controllers[0]);
    assert.equal(appeared.payload.isInMultiAction, false);
    assert.deepEqual(appeared.payload.resources, {});
    const rendered = await wait(action.Encoder ? "setFeedback" : "setImage", name);
    assert.equal(rendered.context, appeared.context);
    if (!action.Encoder) {
      assert.match(rendered.payload.image, /^data:image\/png;base64,iVBOR/);
      const bytes = Buffer.from(rendered.payload.image.split(",")[1], "base64");
      assert.equal(bytes.readUInt32BE(16), 144);
      assert.equal(bytes.readUInt32BE(20), 144);
    }
  }
  assert.equal((await wait("setTitle", "play-pause")).payload.title, "");
  assert.equal((await wait("setFeedbackLayout", "volume-dial")).payload.layout, "layouts/volume-dial.json");
  const initialKeys = frames.filter(f => f.message.event === "willAppear" && f.message.payload.controller === "Keypad");
  assert.equal(initialKeys.length, 36);
  assert.equal(new Set(initialKeys.map(f => JSON.stringify(f.message.payload.coordinates))).size, 36);
  assert.equal(initialKeys.filter(f => f.message.payload.settings.speedKey).length, 4);
  assert.equal(new Set(initialKeys.map(f => f.target)).size, 36);
  await Promise.all(initialKeys.map(f => wait("setImage", f.target)));
  assert.deepEqual(new Set(frames.filter(f => f.message.event === "willAppear").map(f => f.message.action)),
    new Set(manifest.Actions.map(a => a.UUID)));
  const start = send("keyDown", {context:context("volume-up")});
  send("keyUp", {context:context("volume-up")});
  await wait("setFeedback", "volume-dial", m => m.payload.value === "44%", start);
  send("disconnect");
  await wait("deviceDidDisconnect");
  assert.equal(frames.filter(f => f.message.event === "willDisappear").length, 42);
  const oldKey = context("play-pause");
  const reconnect = send("connect");
  await wait("setImage", "play-pause", () => true, reconnect);
  assert.notEqual(context("play-pause"), oldKey);
  const stale = send("keyDown", {context:oldKey});
  send("keyDown", {context:context("play-pause")});
  await wait("keyDown", "play-pause", () => true, stale);
  assert.ok(!frames.slice(stale).some(f => f.message.context === oldKey));
  assert.equal(frames.filter(f => f.message.event === "registerPlugin").length, 1);
});

test("key, dial and touch gestures reach the plugin and cause targeted feedback", async t => {
  const {frames, wait, send, context} = await openDeck(t);
  const play = "play-pause", now = "now-playing-dial", volume = "volume-dial";
  const initial = await wait("setImage", play);
  await wait("setFeedback", now);
  await wait("setFeedback", volume);
  const start = send("keyDown", {context:context(play), payload:{settings:{globalKeys:true}}});
  send("keyUp", {context:context(play)});
  const pressed = await wait("keyDown", play);
  assert.deepEqual(pressed.payload, {controller:"Keypad", coordinates:{column:4,row:3},
    resources:{}, settings:{mediaTarget:"demo-0"}, isInMultiAction:false});
  await wait("keyUp", play);
  await wait("setFeedback", now, m => m.payload.status === "Playing", start);
  assert.notEqual((await wait("setImage", play, () => true, start)).payload.image, initial.payload.image);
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
  assert.deepEqual(frames.slice(invalid).filter(f => f.direction === "toPlugin" && f.message.context)
    .map(f => f.message.event), ["dialRotate"]);
  const dial = await wait("dialRotate", volume);
  assert.deepEqual(dial.payload, {controller:"Encoder", coordinates:{column:4,row:0},
    resources:{}, settings:{}, pressed:true, ticks:3});
  send("dialDown", {context:context(volume)});
  send("dialUp", {context:context(volume)});
  await wait("setFeedback", volume, m => m.payload.indicator?.bar_fill_c === "#ffc46b");
  assert.ok(!frames.some(f => f.message.event === "showAlert"));
});

test("playback time and the active dial keep advancing between provider samples", async t => {
  const {frames, wait, send, context} = await openDeck(t);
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
  assert.ok(!frames.slice(start).some(f => f.target === radio && f.message.event === "setFeedback"));
});

test("alternating the dial and seek keys moves one step from the last paused position", async t => {
  const {wait, send, context} = await openDeck(t);
  const dial = "now-playing-dial";
  async function position(after) {
    const update = await wait("setFeedback", dial, m => !!m.payload.position, after);
    return update.payload.position;
  }
  assert.equal(await position(0), "1:12 / 4:00");
  await wait("setImage", "seek-backward");
  const turn = () => send("dialRotate", {context:context(dial), ticks:1, pressed:false});
  assert.equal(await position(turn()), "1:17 / 4:00");
  const back = send("keyDown", {context:context("seek-backward")});
  send("keyUp", {context:context("seek-backward")});
  assert.equal(await position(back), "1:12 / 4:00");
  assert.equal(await position(turn()), "1:17 / 4:00");
});

test("consecutive holds advance the selection even before the dial redraws", async t => {
  const {wait, send, context, inspect} = await openDeck(t);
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
  assert.deepEqual(first.payload, {seekStep:10, mediaTarget:"demo-1"});
  assert.deepEqual(second.payload, {seekStep:10, mediaTarget:"demo-0"});
  await wait("setFeedback", dial, m => m.payload.position === "1:12 / 4:00", start);
});

test("four encoders keep distinct contexts, feedback and saved settings for repeated actions", async t => {
  const {frames, wait, send, context, inspect} = await openDeck(t);
  await wait("setFeedback", "volume-dial XL #1");
  const switched = send("switchDevice", {mode:"plus"});
  const names = ["now-playing-dial", "volume-dial", "now-playing-dial #3", "volume-dial #4"];
  const [now, system, radio, app] = names;
  const slots = await Promise.all(names.map(name => wait("willAppear", name, () => true, switched)));
  assert.equal(new Set(slots.map(slot => slot.context)).size, 4);
  for (const [column, slot] of slots.entries()) {
    assert.equal(slot.payload.controller, "Encoder");
    assert.deepEqual(slot.payload.coordinates, {column, row:0});
    assert.equal(slot.action, slots[column % 2].action);
    assert.equal((await wait("setFeedback", names[column], () => true, switched)).context, slot.context);
  }
  const start = send("touchTap", {context:context(radio), tapPos:[100,90], hold:false});
  await wait("setFeedback", radio, m => m.payload.position === "2:00 / 4:00", start);
  send("dialRotate", {context:context(app), ticks:2, pressed:false});
  await wait("setFeedback", app, m => m.payload.value === "84%", start);
  assert.ok(!frames.slice(start).some(f => [now, system].includes(f.target) && f.message.event === "setFeedback"));

  const {post, actionInfo} = await inspect(radio);
  assert.equal(actionInfo.context, context(radio));
  post("setSettings", {mediaTarget:"demo-1", seekStep:10});
  await wait("setFeedback", radio, m => m.payload.volume === "±10s");
  const reconnect = send("disconnect");
  send("connect");
  const restored = await wait("willAppear", radio, () => true, reconnect);
  assert.notEqual(restored.context, slots[2].context);
  assert.deepEqual(restored.payload.settings, {mediaTarget:"demo-1", seekStep:10});
  assert.deepEqual((await wait("willAppear", now, () => true, reconnect)).payload.settings, {});
  await wait("setFeedback", radio, m => m.payload.volume === "±10s", reconnect);
  await wait("setFeedback", now, m => m.payload.volume === "±5s", reconnect);
  await wait("setFeedback", system, m => m.payload.value === "42%", reconnect);
  await wait("setFeedback", app, m => m.payload.value === "84%", reconnect);
});

test("a separate inspector socket exchanges settings, targets, and correlated reads with the SDK", async t => {
  const {frames, wait, send, context, inspect} = await openDeck(t);
  const name = "now-playing-dial";
  await wait("setFeedback", name);
  const {post, info, actionInfo, options} = await inspect(name);
  assert.equal(info.plugin.uuid, manifest.UUID);
  assert.equal(actionInfo.context, context(name));
  assert.equal(options.event, "sendToPropertyInspector");
  assert.equal(options.context, actionInfo.context);
  assert.equal(options.payload.protocol, 2);
  assert.equal(options.payload.sessions.length, 2);
  assert.equal(options.payload.chromeIntegration.enabled, false);
  assert.equal(options.payload.icueIntegration.enabled, false);
  const start = frames.length;
  // A plugin-only command from the inspector is traceable but cannot drive the display.
  post("setFeedbackLayout");
  post("sendToPlugin", {request:"setChromeIntegration", enabled:true});
  post("setSettings", {seekStep:10, showArtwork:false});
  const update = await wait("didReceiveSettings", name);
  assert.equal(update.id, undefined);
  assert.equal(update.payload.settings.seekStep, 10);
  const unsupported = frames.slice(start).find(f => f.message?.event === "setFeedbackLayout" && f.direction === "fromInspector");
  assert.ok(unsupported);
  assert.equal(unsupported.items, undefined);
  assert.ok(!frames.slice(start).some(f => f.direction === "toPlugin" && f.message.payload?.request === "setChromeIntegration"));
  await wait("setFeedbackLayout", name, m => m.payload?.layout === "bin/layouts/now-playing-0.json", start);
  await wait("setFeedback", name, m => m.payload.volume === "±10s");
  send("touchTap", {context:context(name), tapPos:[70,30], hold:true});
  const saved = await wait("setSettings", name, m => !!m.payload.mediaTarget);
  assert.equal(saved.payload.mediaTarget, options.payload.sessions[1].id);
  await wait("didReceiveSettings", name, m => m.payload.settings.mediaTarget === saved.payload.mediaTarget);
  post("sendToPlugin", {request:"options", settingsRevision:2});
  const read = await wait("getSettings", name);
  assert.ok(read.id);
  const reply = await wait("didReceiveSettings", name, m => m.id === read.id);
  assert.deepEqual(reply.payload.settings, saved.payload);
  post("setSettings", {mediaTarget:"missing"});
  await wait("setFeedback", name, m => m.payload.position === "--:-- / --:--");
  send("dialDown", {context:context(name)});
  await wait("showAlert", name);
  send("closeInspector");
  await wait("propertyInspectorDidDisappear", name);
  const reconnect = send("disconnect");
  send("connect");
  const restored = await wait("willAppear", name, () => true, reconnect);
  assert.deepEqual(restored.payload.settings, {mediaTarget:"missing"});
});

test("the simulator rejects unregistered peers, unrelated origins, and unauthenticated panels", async t => {
  const {endpoint, origin} = await openDeck(t);
  await assert.rejects(once(new WebSocket(endpoint, {origin:"https://example.invalid"}), "open"), /403/);
  await assert.rejects(once(new WebSocket(endpoint + "/panel", "bad-token", {origin}), "open"), /403/);
  for (const options of [{}, {origin}]) {
    const socket = new WebSocket(endpoint, options);
    await once(socket, "open");
    socket.send(JSON.stringify({event:"registerPlugin", uuid:manifest.UUID}));
    assert.equal((await once(socket, "close"))[0], 1008);
  }
  for (const [value, code] of [["not JSON", 1008], [" ".repeat(65537), 1009]]) {
    const socket = new WebSocket(endpoint, {origin});
    await once(socket, "open");
    socket.send(value);
    assert.equal((await once(socket, "close"))[0], code);
  }
  for (const path of ["/manifest.json", "/build-model.mjs", "/stream-deck-stp-1.stp", "/plus.mesh.gz"]) {
    assert.equal((await fetch(origin + path)).status, 404);
  }
});

test("the simulator serves the CAD front and packed body, key and dial without a STEP reader", async t => {
  const {origin} = await openDeck(t);
  const image = await fetch(origin + "/plus.webp");
  assert.equal(image.headers.get("content-type"), "image/webp");
  assert.equal(Buffer.from(await image.arrayBuffer()).toString("ascii", 8, 12), "WEBP");
  const mesh = await fetch(origin + "/plus.mesh");
  assert.equal(mesh.headers.get("content-encoding"), "gzip");
  assert.equal(mesh.headers.get("cross-origin-resource-policy"), "same-origin");
  const data = Buffer.from(await mesh.arrayBuffer());
  const body = data.readUInt32LE(0), key = data.readUInt32LE(4);
  const count = (data.length-8)/10;
  for (const n of [body, key, count-body-key]) {
    assert.ok(n > 0 && n % 3 === 0, "each CAD part contains whole triangles");
  }
  assert.equal(data[8 + (body+key)*10 + 9], 4, "last part is the instanced metal knob");
});

test("headless demo emits a complete trace and shuts down without a browser", async t => {
  const trace = [];
  const simulator = await startSimulator({onFrame:frame => trace.push(frame)});
  t.after(simulator.close);
  await runDemo(simulator.url);
  await simulator.close();
  assert.equal(await simulator.done, undefined);
  assert.equal(trace[0].message.event, "registerPlugin");
  assert.equal(trace.filter(f => f.message.event === "deviceDidDisconnect").length, 1);
  assert.equal(trace.filter(f => f.message.event === "willDisappear").length, 42);
  assert.ok(!trace.some(f => f.message.event === "showAlert"));
});

test("simulated speed keys and dial update the paused timeline and playback-time resets it", async t => {
  const {frames, wait, context, send, inspect} = await openDeck(t);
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
  assert.equal(mode.payload.volume, "1×");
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
  assert.equal((await wait("willAppear", key, () => true, speed)).payload.settings.speedStep, 0.05);
  await wait("setImage", key, () => true, speed);
  await wait("setImage", time, () => true, speed);
  await wait("setFeedback", dial, m => m.payload.volume === "1.2×", speed);
  await wait("setFeedback", dial, m => m.payload.volume === "1.25×", press(key));
  const reset = press(time);
  await wait("setFeedback", dial, m => m.payload.volume === "1×", reset);
  await wait("setImage", time, m => m.payload.image === original.payload.image, reset);
  assert.ok(!frames.some(f => f.message?.event === "showAlert"));
});
