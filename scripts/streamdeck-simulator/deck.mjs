import {randomUUID} from "node:crypto";
import manifest from "../../dev.n7s.media-controls.sdPlugin/manifest.json" with {type:"json"};
import volumeLayout from "../../dev.n7s.media-controls.sdPlugin/layouts/volume-dial.json" with {type:"json"};
import {nowPlayingLayout} from "../now-playing-layout.mjs";

const deviceInfo = {name:"Stream Deck +", type:7, size:{columns:4, rows:2}};
const xlInfo = {name:"Stream Deck + XL", type:13, size:{columns:9, rows:4}};
// Row-major slots for the same eight media actions on the larger panel.
const xlKeys = [32,33,34,24,14,15,16,25];
const disabled = {chromeBridgeEnabled:false, icueBridgeEnabled:false};
const registrationEvents = new Set(["registerPlugin", "getGlobalSettings", "didReceiveGlobalSettings"]);
const keys = ["previous", "play-pause", "next", "stop", "seek-backward", "playback-time", "seek-forward", "mute"];
// The two pairs share action UUIDs, but each placement has its own target in
// the trace, initial settings and persistent settings across device reconnects.
const dials = [
  {name:"now-playing-dial"},
  {name:"volume-dial"},
  {name:"now-playing-dial", target:"now-playing-dial #3", settings:{mediaTarget:"demo-1"}},
  {name:"volume-dial", target:"volume-dial #4", settings:{audioTarget:"demo-audio"}}
];
const xlDials = [
  ...["demo-radio", "demo-audio", "demo-chat", "demo-phone"].map((audioTarget, i) => ({
    name:"volume-dial", target:"volume-dial XL #" + (i+1), settings:{audioTarget}
  })),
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
  #plus = this.device;
  #xl = randomUUID();
  #model = deviceInfo;
  info = {
    application:{font:"Arial", language:"ja", version:manifest.Software.MinimumVersion + ".0",
      platform:process.platform === "darwin" ? "mac" : "windows", platformVersion:process.platform === "darwin" ? "13" : "11"},
    colors:{buttonMouseOverBackgroundColor:"#383838", buttonPressedBackgroundColor:"#222222",
      buttonPressedBorderColor:"#777777", buttonPressedTextColor:"#ffffff", highlightColor:"#77eec6"},
    devicePixelRatio:1, devices:[{id:this.device, ...deviceInfo}],
    plugin:{uuid:manifest.UUID, version:manifest.Version}
  };
  #actions = new Map();
  #settings = new Map();
  #global = disabled;
  #startup = [];
  #inspector;
  #plugin;
  #panel;

  constructor(onFrame) {
    this.onFrame = onFrame;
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
    this.#select(deviceInfo);
    for (const frame of this.#startup) send(socket, frame);
    this.#connect();
    socket.once("close", () => {
      this.#disconnect();
      this.#panel = undefined;
    });
    return true;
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
    keys.forEach((name, i) => this.#appear({name}, xl ? xlKeys[i] : i));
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
    if (event === "switchKeys" && (mode === "seek" || mode === "volume")) {
      const replacements = mode === "seek" ? ["seek-backward", "seek-forward"] : ["volume-down", "volume-up"];
      for (const slot of [...this.#actions.values()]) {
        const {row, column} = slot.payload.coordinates;
        if (slot.payload.controller !== "Keypad") continue;
        const index = row * this.#model.size.columns + column;
        const side = (this.#model === xlInfo ? [xlKeys[4], xlKeys[6]] : [4,6]).indexOf(index);
        if (side < 0 || slot.target === replacements[side]) continue;
        this.#disappear(slot);
        this.#appear({name:replacements[side]}, index);
      }
      return;
    }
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
