import {setModel, positionKey, positionDial, tapPosition} from "./device.js";

const $ = id => document.getElementById(id);
const send = (event, options = {}) => {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({event, ...options}));
};

const token = location.hash.slice(1);
const socket = new WebSocket("ws://" + location.host + "/panel", token || "no-token");
const visible = new Map();
const keys = [], dials = [];
let selected, paused = false;
let inspecting = false;
let connected = false;

function button(parent, className, text = "") {
  const element = document.createElement("button");
  element.className = className;
  element.textContent = text;
  element.disabled = true;
  parent.append(element);
  return element;
}

function pressable(control, type) {
  let held;
  control.onpointerdown = event => {
    if (control.disabled || event.button !== 0 || !event.isPrimary || held) return;
    control.setPointerCapture(event.pointerId);
    held = control.dataset.context;
    send(type + "Down", {context:held});
  };
  control.onlostpointercapture = () => {
    if (held) send(type + "Up", {context:held});
    held = undefined;
  };
  control.onclick = event => {
    if (event.detail !== 0) return;
    const {context} = control.dataset;
    send(type + "Down", {context});
    send(type + "Up", {context});
  };
  // WheelEvent.buttons can be zero during a captured pointer press.
  return () => held !== undefined && held === control.dataset.context;
}

let columns;
$("name").onchange = () => send("switchDevice", {mode:$("name").value});

function configure({size}) {
  const xl = size.columns === 9;
  $("name").value = xl ? "xl" : "plus";
  if (columns === size.columns) return;
  columns = size.columns;
  setModel(xl);
  for (const id of ["keys", "strip", "dials"]) $(id).replaceChildren();
  keys.length = dials.length = 0;
  for (let i = 0; i < columns * size.rows; i++) {
    const key = button($("keys"), "key");
    positionKey(key, i);
    pressable(key, "key");
    keys.push(key);
  }
  for (let i = 0; i < (xl ? 6 : 4); i++) addDial(i);
}

function addDial(i) {
  const screen = button($("strip"), "screen");
  const row = document.createElement("div");
  $("dials").append(row);
  positionDial(screen, row, i);
  const minus = button(row, "step", "−"), knob = button(row, "knob"), plus = button(row, "step", "+");
  const pressed = pressable(knob, "dial");
  let angle = 0, started, release, timer;
  const rotate = ticks => {
    send("dialRotate", {context:knob.dataset.context, ticks, pressed:pressed()});
    knob.style.setProperty("--angle", `${angle += ticks * 15}deg`);
    knob.classList.add("turning");
    clearTimeout(timer);
    timer = setTimeout(() => knob.classList.remove("turning"), 750);
  };
  minus.onclick = () => rotate(-1);
  plus.onclick = () => rotate(1);
  knob.onkeydown = event => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    rotate(event.key === "ArrowLeft" ? -1 : 1);
  };
  knob.addEventListener("wheel", event => {
    if (knob.disabled || !event.deltaY) return;
    event.preventDefault();
    rotate(-Math.sign(event.deltaY));
  }, {passive:false});
  screen.onpointerdown = () => {
    started = performance.now();
    release = undefined;
  };
  // Pointer coordinates retain subpixel precision. Click coordinates can be
  // rounded down by a whole CSS pixel, several display pixels in a tilted view.
  screen.onpointerup = event => { release = event; };
  screen.onclick = event => {
    const tapPos = event.detail === 0 ? [100, 50] : tapPosition(screen, release ?? event);
    const hold = event.shiftKey || (event.detail !== 0 && performance.now() - started >= 500);
    send("touchTap", {context:screen.dataset.context, tapPos, hold});
  };
  dials.push({screen, controls:[screen, minus, knob, plus]});
}

function setLayout(slot, items) {
  slot.screen.replaceChildren();
  slot.fields = new Map();
  for (const {key, type, rect:[x,y,w,h], font, alignment, enabled} of items) {
    const element = document.createElement(type === "pixmap" ? "img" : "span");
    if (type === "pixmap") element.alt = "";
    element.className = type;
    element.dataset.field = key;
    element.hidden = enabled === false;
    Object.assign(element.style, {left:x / 2 + "%", top:y + "%", width:w / 2 + "%", height:h + "%",
      fontSize:(font?.size ?? 12) / 2 + "cqw", textAlign:alignment ?? "left"});
    slot.fields.set(key, element);
    slot.screen.append(element);
  }
}

function feedback(slot, changes) {
  for (const [key, value] of Object.entries(changes)) {
    const element = slot.fields.get(key);
    if (!element) continue;
    if (element.className === "pixmap") element.src = value;
    else if (element.className === "bar") {
      element.hidden = !value.enabled;
      element.style.setProperty("--progress", value.value + "%");
      element.style.setProperty("--fill", value.bar_fill_c ?? "#75efc6");
    } else element.textContent = value;
  }
}

function appear({context, payload:{controller, coordinates:{column, row}}}, name, items) {
  const key = controller === "Keypad" && keys[row * columns + column];
  const slot = key ? {screen:key, controls:[key]} : dials[column];
  const labels = key ? [name] : ["タッチ", "左に回す", "押す", "右に回す"].map(op => name + " " + op);
  slot.controls.forEach((control, i) => {
    control.dataset.context = context;
    control.setAttribute("aria-label", labels[i]);
    control.title = labels[i] + "（右クリックで設定）";
  });
  if (items) setLayout(slot, items);
  visible.set(context, slot);
  $("action").add(new Option(name, context, false, name === "play-pause"));
}

function disappear(context) {
  const slot = visible.get(context);
  if (!slot) return;
  clearTimeout(slot.timer);
  for (const control of slot.controls) {
    control.disabled = true;
    delete control.dataset.context;
  }
  slot.screen.replaceChildren();
  slot.screen.classList.remove("alert");
  visible.delete(context);
  const active = $("action").value === context;
  Array.from($("action").options).find(option => option.value === context)?.remove();
  if (active && inspecting) openInspector();
}

function connection(active, text) {
  connected = active;
  $("name").disabled = !active;
  $("connection").textContent = text;
  $("connection").classList.toggle("online", active);
  $("toggle").querySelector("span").textContent = active ? "切断" : "再接続";
  $("toggle").disabled = socket.readyState !== WebSocket.OPEN;
  $("pi-tab").disabled = !active;
  for (const option of document.querySelectorAll("[data-mode]")) option.disabled = !active;
  if (!active) {
    showSettings(false);
    for (const context of visible.keys()) disappear(context);
    selectMode("seek");
  }
}

function display({direction, message, target, items}) {
  const {event, context, payload} = message;
  if (direction === "toPlugin") {
    if (event === "deviceDidConnect") {
      configure(message.deviceInfo);
      connection(true, "接続中");
    }
    if (event === "deviceDidDisconnect") connection(false, "未接続");
    if (event === "willAppear") appear(message, target, items);
    if (event === "willDisappear") disappear(context);
    return;
  }
  const slot = visible.get(context);
  if (!slot || direction !== "fromPlugin") return;
  if (event === "setImage") {
    const image = new Image();
    image.alt = "";
    image.src = payload.image;
    slot.screen.replaceChildren(image);
  } else if (event === "setFeedbackLayout" && items) setLayout(slot, items);
  else if (event === "setFeedback") feedback(slot, payload);
  else if (event === "showAlert") {
    slot.screen.classList.add("alert");
    clearTimeout(slot.timer);
    slot.timer = setTimeout(() => slot.screen.classList.remove("alert"), 1400);
  }
  if (event === "setImage" || event === "setFeedback") {
    for (const control of slot.controls) control.disabled = false;
  }
}

$("stage").oncontextmenu = event => {
  const control = event.target.closest("button[data-context]");
  if (!control || control.disabled) return;
  event.preventDefault();
  // Touch long presses belong to the simulated device.
  if (event.pointerType === "touch" || event.sourceCapabilities?.firesTouchEvents) return;
  const context = control.dataset.context;
  const changed = $("action").value !== context;
  $("action").value = context;
  if (!inspecting) showSettings(true);
  else if (changed) openInspector();
  $("action").focus();
};

function openInspector() {
  $("inspector").replaceChildren();
  if (connected && $("action").value) send("inspect", {context:$("action").value});
}

function showSettings(show) {
  if (inspecting === show) return;
  inspecting = show;
  $("settings").hidden = !show;
  $("log").hidden = $("tools").hidden = show;
  $("pi-tab").setAttribute("aria-pressed", String(show));
  $("log-tab").setAttribute("aria-pressed", String(!show));
  if (show) openInspector();
  else {
    send("closeInspector");
    $("inspector").replaceChildren();
    $("frames").scrollTop = $("frames").scrollHeight;
  }
}

function mountInspector({uuid, info, actionInfo}) {
  if (!inspecting || $("action").value !== actionInfo.context) return;
  const frame = document.createElement("iframe");
  frame.title = "Media Controls 設定";
  frame.onload = () => {
    if (!frame.isConnected) return;
    for (const id of ["chrome-connection", "icue-settings", "chrome-setup"]) {
      frame.contentDocument.getElementById(id).hidden = true;
    }
    frame.contentWindow.connectElgatoStreamDeckSocket(location.port, uuid, "registerPropertyInspector",
      JSON.stringify(info), JSON.stringify(actionInfo));
  };
  frame.src = "/ui/settings.html";
  $("inspector").replaceChildren(frame);
}

const directions = {
  toPlugin:["→", "ホスト → プラグイン"], fromPlugin:["←", "プラグイン → ホスト"],
  toInspector:["→ UI", "ホスト → 設定画面"], fromInspector:["← UI", "設定画面 → ホスト"]
};

// At narrow widths the target moves to a second line, changing the scroll offset.
new ResizeObserver(() => {
  if (!paused && selected?.message.event !== "deviceDidConnect") $("frames").scrollTop = $("frames").scrollHeight;
}).observe($("frames"));

function selectFrame(row, message) {
  selected?.row.classList.remove("selected");
  selected?.row.removeAttribute("aria-current");
  selected = {row, message};
  row.classList.add("selected");
  row.setAttribute("aria-current", "true");
  $("copy").disabled = false;
  const json = $("json");
  json.replaceChildren();
  const preview = JSON.stringify(message, (_, value) => typeof value === "string" && value.length > 300
    ? value.slice(0, 72) + `… (${value.length} 文字)` : value, 2);
  for (const part of preview.split(/("(?:\\.|[^"\\])*":?)/g)) {
    const node = document.createElement("span");
    if (part.startsWith('"')) node.className = part.endsWith(":") ? "property" : "string";
    node.textContent = part;
    json.append(node);
  }
  json.scrollTop = 0;
}

const frames = new Map();
const inputs = new Set(["keyDown", "keyUp", "dialDown", "dialUp", "dialRotate", "touchTap"]);
const list = $("frames");

function matches({message, target, direction}) {
  const kind = $("kind").value;
  const query = $("search").value.trim().toLowerCase();
  if (query && !(message.event + " " + (target ?? "")).toLowerCase().includes(query)) return false;
  if (kind === "input") return inputs.has(message.event);
  if (kind === "ui") return direction.endsWith("Inspector");
  return kind === "all" || kind === direction;
}

function updateResults() {
  const rows = list.querySelectorAll("button:not([hidden])");
  $("count").textContent = rows.length + " / " + frames.size;
  $("empty").hidden = rows.length > 0;
  $("empty").textContent = frames.size ? "条件に一致する通信はありません" : paused ? "一時停止中" : "通信を待っています";
  if (selected && frames.has(selected.row) && !selected.row.hidden) return;
  if (rows.length) {
    const row = rows[rows.length - 1];
    selectFrame(row, frames.get(row).message);
  } else {
    selected?.row.classList.remove("selected");
    selected?.row.removeAttribute("aria-current");
    selected = undefined;
    $("json").replaceChildren();
    $("copy").disabled = true;
  }
}

function filterFrames() {
  for (const [row, frame] of frames) row.hidden = !matches(frame);
  updateResults();
  if (selected) list.scrollTop = selected.row.offsetTop - list.offsetTop - list.clientHeight / 2;
}

$("kind").onchange = $("search").oninput = filterFrames;
$("search").onkeydown = event => {
  if (event.key === "Escape" && event.target.value) event.stopPropagation();
};

function record(frame) {
  const {time, direction, target, message} = frame;
  const gesture = ["keyDown", "dialDown", "dialRotate", "touchTap"].includes(message.event);
  const following = list.scrollHeight - list.scrollTop - list.clientHeight < 8;
  const row = button(list, "columns " + direction);
  row.disabled = false;
  const [arrow, label] = directions[direction];
  row.title = label;
  const date = new Date(time);
  const stamp = date.toTimeString().slice(0, 8) + "." + String(date.getMilliseconds()).padStart(3, "0");
  for (const value of [stamp, arrow, message.event, target ?? "—"]) {
    const cell = document.createElement("span");
    cell.textContent = value;
    row.append(cell);
  }
  row.onclick = () => selectFrame(row, message);
  frames.set(row, frame);
  row.hidden = !matches(frame);
  if (frames.size > 200) {
    const oldest = frames.keys().next().value;
    frames.delete(oldest);
    oldest.remove();
  }
  const connect = message.event === "deviceDidConnect";
  if (!row.hidden && (gesture || connect)) selectFrame(row, message);
  updateResults();
  // Keep the device description in view during the initial burst of artwork.
  if (!row.hidden && (gesture || connect || (following && selected.message.event !== "deviceDidConnect"))) {
    list.scrollTop = list.scrollHeight;
  }
}

function selectMode(mode) {
  for (const option of document.querySelectorAll("[data-mode]")) {
    option.setAttribute("aria-pressed", String(option.dataset.mode === mode));
  }
}

for (const option of document.querySelectorAll("[data-mode]")) {
  option.onclick = () => {
    selectMode(option.dataset.mode);
    send("switchKeys", {mode:option.dataset.mode});
  };
}
$("toggle").onclick = () => send(connected ? "disconnect" : "connect");
$("action").onchange = openInspector;
$("pi-tab").onclick = () => showSettings(true);
$("log-tab").onclick = () => showSettings(false);
$("pause").onclick = () => {
  paused = !paused;
  updateResults();
  $("pause").querySelector("span").textContent = paused ? "再開" : "一時停止";
  $("pause").querySelector("path").setAttribute("d", paused ? "M6 4v16l13-8Z" : "M8 5v14m8-14v14");
  $("pause").setAttribute("aria-pressed", String(paused));
};
$("clear").onclick = () => {
  for (const row of frames.keys()) row.remove();
  frames.clear();
  updateResults();
};
$("copy").title = "省略前の JSON をコピー";
$("copy").onclick = async () => {
  const label = $("copy").querySelector("span");
  try {
    await navigator.clipboard.writeText(JSON.stringify(selected.message, null, 2));
    label.textContent = "コピー済み";
  } catch { label.textContent = "コピー失敗"; }
  setTimeout(() => { label.textContent = "コピー"; }, 1500);
};
socket.onmessage = ({data}) => {
  const frame = JSON.parse(data);
  if (frame.inspect) return mountInspector(frame.inspect);
  display(frame);
  if (!paused) record(frame);
};
socket.onclose = event => connection(false, event.code === 1008 ? "別のタブで使用中" : "ホストに接続できません");
