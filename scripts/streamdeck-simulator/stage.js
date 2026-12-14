import {createDevice} from "./device.js";

const $ = id => document.getElementById(id);

// Keep pointer capture, subpixel coordinates and SDK feedback on the actual
// device elements. The React panel owns the surrounding controls.
export function createStage(send, setView) {
  const {setModel, positionKey, positionDial, tapPosition, zoom, toggleModel} = createDevice(setView);
  const visible = new Map();
  const keys = [], dials = [];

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

  function configure({size}) {
    const xl = size.columns === 9;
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
  }

  function display({direction, message, target, items}) {
    const {event, context, payload} = message;
    if (direction === "toPlugin") {
      if (event === "deviceDidConnect") configure(message.deviceInfo);
      if (event === "deviceDidDisconnect") clear();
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

  function clear() {
    for (const context of visible.keys()) disappear(context);
  }

  return {display, clear, zoom, toggleModel};
}
