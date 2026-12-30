import {randomUUID} from "node:crypto";
import manifest from "../../app/src/plugin/manifest.json" with {type:"json"};
import volumeLayout from "../../app/src/plugin/layouts/volume-dial.json" with {type:"json"};
import {nowPlayingLayout} from "../now-playing-layout.mjs";

const deviceInfo = {name:"Stream Deck +", type:7, size:{columns:4, rows:2}};
const xlInfo = {name:"Stream Deck + XL", type:13, size:{columns:9, rows:4}};
// Each repeated action needs its own inspector target and saved settings.
function playbackKeys(mediaTarget, suffix = "") {
  const key = (name, label = name, settings = {}) => ({
    name, target:label + suffix, settings:{mediaTarget, ...settings}
  });
  return {
    speed:[key("seek-backward", "rate-down", {speedKey:true}), key("playback-time"),
      key("seek-forward", "rate-up", {speedKey:true})],
    seek:[key("seek-backward"), key("stop"), key("seek-forward")],
    transport:[key("previous"), key("play-pause"), key("next")]
  };
}
function volumeKeys(audioTarget, suffix = "") {
  return ["volume-down", "mute", "volume-up"].map(name => ({name, target:name + suffix, settings:{audioTarget}}));
}
const radio = playbackKeys("demo-1", " Radio");
const player = playbackKeys("demo-0");
const xlKeys = [
  ...radio.speed, ...player.speed,
  {name:"seek-backward", target:"seek-backward 30s", settings:{seekStep:30}},
  {name:"playback-time", target:"playback-time Auto"},
  {name:"seek-forward", target:"seek-forward 30s", settings:{seekStep:30}},
  ...radio.seek, ...player.seek, ...volumeKeys("demo-chat", " Chat"),
  ...volumeKeys("demo-radio", " Radio"), ...volumeKeys("demo-audio", " Player"), ...volumeKeys("demo-phone", " Phone"),
  ...radio.transport, ...player.transport, ...volumeKeys("master")
];
const plusKeys = ["previous", "play-pause", "next", "stop", "seek-backward", "playback-time", "seek-forward", "mute"]
  .map(name => ({name}));

const disabled = {chromeBridgeEnabled:false, icueBridgeEnabled:false};
const registrationEvents = new Set(["registerPlugin", "getGlobalSettings", "didReceiveGlobalSettings"]);
// The two pairs share action UUIDs, but each placement has its own target in
// the trace, initial settings and persistent settings across device reconnects.
const dials = [
  {name:"now-playing-dial"},
  {name:"volume-dial"},
  {name:"now-playing-dial", target:"now-playing-dial #3", settings:{mediaTarget:"demo-1"}},
  {name:"volume-dial", target:"volume-dial #4", settings:{audioTarget:"demo-audio"}}
];
const xlDials = [
  ...["demo-radio", "demo-audio", "demo-chat"].map((audioTarget, i) => ({
    name:"volume-dial", target:"volume-dial XL #" + (i+1), settings:{audioTarget}
  })),
  {name:"now-playing-dial", target:"speed-dial", settings:{mediaTarget:"demo-0", dialMode:"rate"}},
  dials[1], dials[0]
];
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function layoutItems(path) {
  if (path === "layouts/volume-dial.json") return volumeLayout.items;
  if (path === "layouts/now-playing.json") return nowPlayingLayout(40).items;
  const match = /^bin\/layouts\/now-playing-(\d{1,2})\.json$/.exec(path);
  if (match && Number(match[1]) <= 72) return nowPlayingLayout(Number(match[1])).items;
}

function send(socket, message) {
  if (socket?.readyState !== 1) return;
  if (socket.bufferedAmount > 4 * 1024 * 1024) return socket.terminate();
  socket.send(JSON.stringify(message));
}

// The host owns context IDs, settings and coordinates. The browser supplies gestures only.
export class Deck {
  pluginUUID = randomUUID();
  device = randomUUID();
  #plus = randomUUID();
  #xl = this.device;
  #model = xlInfo;
  info = {
    application:{font:"Arial", language:"ja", version:manifest.Software.MinimumVersion + ".0",
      platform:process.platform === "darwin" ? "mac" : "windows", platformVersion:process.platform === "darwin" ? "13" : "11"},
    colors:{buttonMouseOverBackgroundColor:"#383838", buttonPressedBackgroundColor:"#222222",
      buttonPressedBorderColor:"#777777", buttonPressedTextColor:"#ffffff", highlightColor:"#77eec6"},
    devicePixelRatio:1, devices:[{id:this.device, ...xlInfo}],
    plugin:{uuid:manifest.UUID, version:manifest.Version}
  };
  #actions = new Map();
  #settings;
  #global = disabled;
  #startup = [];
  #inspector;
  #plugin;
  #panel;

  constructor(onFrame, settings = new Map()) {
    this.onFrame = onFrame;
    this.#settings = settings;
  }

  #record(direction, message, slot = this.#actions.get(message.context)) {
    const target = slot?.target ?? (message.device === this.device ? this.#model.name : undefined);
    const frame = {time:Date.now(), direction, target, message};
    this.onFrame?.(frame);
    // Keep the registration exchange for a browser that opens after the child has started.
    if (!this.#panel && registrationEvents.has(message.event) && this.#startup.length < 32) this.#startup.push(frame);
    const layout = direction === "toPlugin" && message.event === "willAppear" ? slot?.layout :
      direction === "fromPlugin" && message.event === "setFeedbackLayout" ? message.payload?.layout : undefined;
    send(this.#panel, {...frame, items:typeof layout === "string" ? layoutItems(layout) : undefined});
  }

  #emit(message) {
    send(this.#plugin, message);
    this.#record("toPlugin", message);
  }

  #reply(message) {
    if (!this.#inspector?.socket) return;
    send(this.#inspector.socket, message);
    this.#record("toInspector", message, this.#inspector.slot);
  }

  registerPlugin(socket, message) {
    if (this.#plugin || message.event !== "registerPlugin" || message.uuid !== this.pluginUUID) return false;
    this.#plugin = socket;
    this.#record("fromPlugin", message);
    return true;
  }

  attachPanel(socket) {
    if (!this.#plugin || this.#panel) return false;
    this.#panel = socket;
    this.#select(xlInfo);
    for (const frame of this.#startup) send(socket, frame);
    this.#connect();
    socket.once("close", () => {
      this.#disconnect();
      this.#panel = undefined;
    });
    return true;
  }

  reloadPanel() {
    this.#panel?.close(1012, "ui-rebuilt");
  }

  reloadStylesheet(target) {
    send(this.#panel, {stylesheet:target});
  }

  reloadInspector() {
    const context = this.#inspector?.slot.address.context;
    if (context) this.input({event:"inspect", context});
  }

  #select(model) {
    this.#model = model;
    this.device = model === xlInfo ? this.#xl : this.#plus;
    this.info.devices = [{id:this.device, ...model}];
  }

  #connect() {
    if (this.#actions.size) return;
    this.#emit({event:"deviceDidConnect", device:this.device, deviceInfo:this.#model});
    const xl = this.#model === xlInfo;
    (xl ? xlKeys : plusKeys).forEach((key, i) => this.#appear(key, i));
    (xl ? xlDials : dials).forEach((dial, i) => this.#appear(dial, i));
  }

  #disconnect() {
    if (!this.#actions.size) return;
    for (const slot of this.#actions.values()) this.#disappear(slot);
    this.#emit({event:"deviceDidDisconnect", device:this.device});
  }

  #appear({name, target = name, settings = {}}, index) {
    const action = manifest.Actions.find(a => a.UUID === manifest.UUID + "." + name);
    const context = randomUUID();
    const {columns} = this.#model.size;
    const slot = {
      target, layout:action.Encoder?.layout, address:{action:action.UUID, context, device:this.device},
      payload:{controller:action.Controllers[0], coordinates:{column:index % columns, row:Math.floor(index / columns)},
        resources:{}, settings:this.#settings.get(target) ?? settings}
    };
    this.#actions.set(context, slot);
    this.#emit(this.#snapshot("willAppear", slot));
  }

  #disappear(slot) {
    if (this.#inspector?.slot === slot) this.#closeInspector();
    this.#emit(this.#snapshot("willDisappear", slot));
    this.#actions.delete(slot.address.context);
  }

  #snapshot(event, slot, id) {
    return {event, ...slot.address, payload:{...slot.payload, isInMultiAction:false}, ...(id !== undefined && {id})};
  }

  #saveSettings(slot, settings) {
    this.#settings.set(slot.target, settings);
    slot.payload.settings = settings;
  }

  input({event, context, ticks, pressed, tapPos, hold, mode}) {
    if (event === "switchDevice" && this.#actions.size && (mode === "plus" || mode === "xl")) {
      this.#disconnect();
      this.#select(mode === "xl" ? xlInfo : deviceInfo);
      return this.#connect();
    }
    if (event === "connect") return this.#connect();
    if (event === "disconnect") return this.#disconnect();
    if (event === "closeInspector") return this.#closeInspector();
    const slot = this.#actions.get(context);
    if (!slot) return;
    if (event === "inspect") {
      this.#closeInspector();
      const uuid = randomUUID();
      this.#inspector = {uuid, slot};
      send(this.#panel, {inspect:{uuid, info:this.info, actionInfo:this.#snapshot("willAppear", slot)}});
      return;
    }
    if (slot.payload.controller === "Keypad") {
      if (event === "keyDown" || event === "keyUp") this.#emit(this.#snapshot(event, slot));
      return;
    }
    const payload = {...slot.payload};
    if (event === "dialRotate") {
      if (!Number.isSafeInteger(ticks) || !ticks || Math.abs(ticks) > 32 || typeof pressed !== "boolean") return;
      Object.assign(payload, {ticks, pressed});
    } else if (event === "touchTap") {
      if (typeof hold !== "boolean" || !Array.isArray(tapPos) || tapPos.length !== 2 ||
          !tapPos.every((n, i) => Number.isInteger(n) && n >= 0 && n < [200, 100][i])) return;
      Object.assign(payload, {tapPos, hold});
    } else if (event !== "dialDown" && event !== "dialUp") return;
    this.#emit({event, ...slot.address, payload});
  }

  registerInspector(socket, message) {
    const pi = this.#inspector;
    if (!pi || pi.socket || message.event !== "registerPropertyInspector" || message.uuid !== pi.uuid) return false;
    pi.socket = socket;
    this.#record("fromInspector", message, pi.slot);
    this.#emit({event:"propertyInspectorDidAppear", ...pi.slot.address});
    socket.once("close", () => { if (this.#inspector === pi) this.#closeInspector(); });
    return true;
  }

  #closeInspector() {
    const pi = this.#inspector;
    this.#inspector = undefined;
    if (!pi?.socket) return;
    this.#emit({event:"propertyInspectorDidDisappear", ...pi.slot.address});
    pi.socket.close();
  }

  fromInspector(socket, message) {
    const pi = this.#inspector;
    if (pi?.socket !== socket) return;
    const {slot} = pi;
    const {event, action, context, payload} = message;
    if (context !== pi.uuid || action !== slot.address.action) return;
    this.#record("fromInspector", message, slot);
    if (event === "setSettings" && isObject(payload)) {
      this.#saveSettings(slot, payload);
      this.#emit(this.#snapshot("didReceiveSettings", slot));
    } else if (event === "getSettings") {
      this.#reply(this.#snapshot("didReceiveSettings", slot, message.id));
    } else if (event === "sendToPlugin" && ["options", "watch", "alive"].includes(payload?.request)) {
      // Integration registration and bridge toggles must never reach the real OS.
      this.#emit({event, action, context:slot.address.context, payload});
    }
  }

  fromPlugin(message) {
    const {event, context, payload, id} = message;
    this.#record("fromPlugin", message);
    if (context === this.pluginUUID) {
      if (event === "getGlobalSettings") this.#emit({event:"didReceiveGlobalSettings", id, payload:{settings:this.#global}});
      if (event === "setGlobalSettings" && isObject(payload)) {
        this.#global = {...payload, ...disabled};
        this.#reply({event:"didReceiveGlobalSettings", payload:{settings:this.#global}});
      }
      return;
    }
    const slot = this.#actions.get(context);
    if (!slot) return;
    if (event === "getSettings") this.#emit(this.#snapshot("didReceiveSettings", slot, id));
    if (event === "setSettings" && isObject(payload)) {
      this.#saveSettings(slot, payload);
      if (this.#inspector?.slot === slot) this.#reply(this.#snapshot("didReceiveSettings", slot));
    }
    if (event === "sendToPropertyInspector" && this.#inspector?.slot === slot) {
      this.#reply({event, action:slot.address.action, context, payload});
    }
  }
}
