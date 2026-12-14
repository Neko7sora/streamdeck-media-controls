import {loadMesh} from "./transport.js";
import {plus, xl} from "./geometry.js";

const $ = id => document.getElementById(id);

export function createDevice(setView) {
  const canvas = $("model"), help = $("help");
  const stage = $("stage");
  const hint = help.textContent;
  const plusImage = $("front").getAttribute("src");
  let geometry = plus;
  let {width, height} = geometry;

  function setModel(large) {
    front();
    lastControl = undefined;
    draw?.dispose();
    draw = undefined;
    geometry = large ? xl : plus;
    ({width, height} = geometry);
    stage.classList.toggle("xl", large);
    $("front").src = large ? "/xl.webp" : plusImage;
    canvas.setAttribute("aria-label", large ? "Stream Deck + XL の3Dモデル" : "Stream Deck + の3Dモデル");
  }

  // Use the same millimetre coordinate system for the flat render and 3D view.
  function place(element, x, y, w, h) {
    Object.assign(element.style, {
      left:50+(x-w/2)*100/width+"%", top:50-(y+h/2)*100/height+"%",
      width:w*100/width+"%", height:h*100/height+"%"
    });
  }

  function positionKey(key, i) {
    const {columns, columnX, keyY, keySize} = geometry;
    place(key, columnX(i%columns), keyY(Math.floor(i/columns)), keySize, keySize);
  }

  function positionDial(screen, row, i) {
    const {stripWidth, dials, stripY, pitch, dialY} = geometry;
    const offset = i-(dials-1)/2, segment = stripWidth/dials;
    place(screen, offset*segment, stripY, segment, segment/2);
    place(row, offset*pitch, dialY, pitch, 15);
  }

  // getBoundingClientRect alone describes the outer box of a tilted screen.
  // Undo the parent plane's rotation and scale about the centre of the tap area.
  function tapPosition(screen, event) {
    const rect = screen.getBoundingClientRect();
    const delta = new DOMPoint(event.clientX - rect.left - rect.width/2, event.clientY - rect.top - rect.height/2, 0, 0);
    const transform = getComputedStyle(screen.parentElement).transform;
    const point = transform === "none" ? delta : new DOMMatrix(transform).inverse().transformPoint(delta);
    const size = getComputedStyle(screen);
    const coordinate = (offset, length, max) => Math.max(0, Math.min(max-1, Math.floor((.5+offset/parseFloat(length))*max)));
    return [coordinate(point.x, size.width, 200), coordinate(point.y, size.height, 100)];
  }

  let draw, pitch, yaw, pointer, redraw, lastControl;
  const planes = Object.keys(plus.depth).map($);

  function render() {
    redraw = undefined;
    if (canvas.hidden) return;
    // Fit the extents of the chassis, dials and the back edge of the stand.
    const rotation = new DOMMatrix().rotate(pitch, yaw, 0);
    const bounds = geometry === xl ?
      [[103,92,0],[103,-92,0],[103,92,-30],[103,-92,-30],[80,-67,14],[80,-50,14],
        [90,-81,-26],[90,16,-139]] :
      [[70,68,0],[70,-68,0],[70,68,-24],[70,-68,-24],[52,-47,13],[52,-31,13],
      [50,20,-104],[30,16,-111]];
    const points = bounds.flatMap(([x,y,z]) => [x,-x].map(x => rotation.transformPoint({x,y,z})));
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const left = Math.min(...xs), right = Math.max(...xs), bottom = Math.min(...ys), top = Math.max(...ys);
    const scale = .97*Math.min(width/(right-left), height/(top-bottom));
    const m = new DOMMatrix().scale(scale).translate(-(left+right)/2, -(top+bottom)/2).multiply(rotation);
    draw(m);
    // Project the LCD through a fixed aperture. The strip has a shallower
    // cover than the keys. These apparent depths are visual approximations.
    const slope = value => Math.max(-1.6, Math.min(1.6, value/Math.max(.2, rotation.m33)));
    const x = slope(rotation.m13), y = slope(-rotation.m23);
    $("keys").style.setProperty("--dx", x*15+"%");
    $("keys").style.setProperty("--dy", y*15+"%");
    for (const plane of planes) {
      const z = geometry.depth[plane.id];
      if (plane === $("strip")) {
        // Move all segments together, keeping the bezel fixed and the same
        // transformed coordinate system for hit testing and drawing.
        const sx = x*1.2, sy = y*1.2;
        const horizontal = (width-geometry.stripWidth)/2;
        const vertical = (height-geometry.stripWidth/geometry.dials/2)/2;
        const clip = [(vertical-geometry.stripY-sy)/height, (horizontal+sx)/width,
          (vertical+geometry.stripY+sy)/height, (horizontal-sx)/width];
        plane.style.clipPath = `inset(${clip.map(v => v*100+"%").join(" ")})`;
        plane.style.translate = `${(m.m11*sx-m.m21*sy)*100/width}% ${(-m.m12*sx+m.m22*sy)*100/height}%`;
      }
      plane.hidden = rotation.m33 < .2;
      const dx = (m.m41 + z*m.m31)*100/width, dy = -(m.m42 + z*m.m32)*100/height;
      plane.style.transform = `translate(${dx}%, ${dy}%) matrix(${m.m11}, ${-m.m12}, ${-m.m21}, ${m.m22}, 0, 0)`;
    }
  }

  function resize() {
    const ratio = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(canvas.clientWidth*ratio);
    canvas.height = Math.round(canvas.clientHeight*ratio);
    render();
  }
  const observer = new ResizeObserver(resize);

  function front(message = hint) {
    pointer = undefined;
    observer.disconnect();
    canvas.hidden = true;
    $("front").hidden = false;
    $("keys").style.removeProperty("--dx");
    $("keys").style.removeProperty("--dy");
    for (const plane of planes) {
      plane.hidden = false;
      plane.style.transform = "";
      plane.style.clipPath = "";
      plane.style.translate = "";
    }

    stage.classList.remove("zoomed");
    stage.removeAttribute("tabindex");
    setView("front");
    help.textContent = message;
  }

  // Centre the control being inspected instead of the gap between two screens.
  stage.addEventListener("focusin", event => {
    if (event.target.matches("button")) lastControl = event.target;
  });
  function zoom() {
    if (stage.classList.contains("zoomed")) return front();
    front("本体をドラッグして移動。Esc で全体を表示します。");
    stage.classList.add("zoomed");
    setView("zoom");
    stage.tabIndex = 0;
    stage.focus({preventScroll:true});
    const area = stage.getBoundingClientRect();
    const initial = geometry === xl ? $("keys").children[24] : $("strip").firstElementChild;
    const target = (lastControl ?? initial).getBoundingClientRect();
    stage.scrollBy(target.left + target.width/2 - area.left - area.width/2,
      target.top + target.height/2 - area.top - area.height/2);
  }

  async function toggleModel() {
    if (!canvas.hidden) return front();
    front();
    setView("loading");
    try {
      if (!draw) {
        const [{renderer}, response] = await Promise.all([import("./model.js"), loadMesh(geometry === xl ? "/xl.mesh" : "/plus.mesh")]);
        if (!response.ok) throw new Error("Could not load model");
        draw = renderer(canvas, await response.arrayBuffer(), geometry === xl);
      }
      pitch = 17;
      yaw = -32;
      canvas.hidden = false;
      $("front").hidden = true;
      setView("model");
      help.textContent = "本体をドラッグ、または矢印キーで回転。Esc で正面に戻ります。";
      resize();
      observer.observe(canvas);
      canvas.focus({preventScroll:true});
    } catch {
      front("3D 表示を開始できません。正面のまま操作できます。");
    }
  }
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    draw = undefined;
    front("3D 表示が中断されました。正面のまま操作できます。");
  });

  function rotate(x, y) {
    yaw = (yaw + x) % 360;
    pitch = Math.max(-90, Math.min(90, pitch + y));
    redraw ??= requestAnimationFrame(render);
  }
  stage.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const control = event.target.closest("button");
    if (control) {
      lastControl = control;
      return;
    }
    if (canvas.hidden && !stage.classList.contains("zoomed")) return;
    stage.setPointerCapture(event.pointerId);
    pointer = event;
  };
  stage.onlostpointercapture = () => { pointer = undefined; };
  stage.onpointermove = event => {
    if (pointer?.pointerId !== event.pointerId) return;
    const dx = event.clientX-pointer.clientX, dy = event.clientY-pointer.clientY;
    if (canvas.hidden) stage.scrollBy(-dx, -dy);
    else rotate(dx*220/canvas.clientWidth, dy*220/canvas.clientWidth);
    pointer = event;
  };
  canvas.onkeydown = event => {
    const delta = {ArrowLeft:[-10,0], ArrowRight:[10,0], ArrowUp:[0,-10], ArrowDown:[0,10]}[event.key];
    if (!delta) return;
    event.preventDefault();
    rotate(...delta);
  };
  document.addEventListener("keydown", event => {
    if (event.defaultPrevented || event.key !== "Escape" || (canvas.hidden && !stage.classList.contains("zoomed"))) return;
    const button = $(canvas.hidden ? "zoom" : "view");
    front();
    button.focus({preventScroll:true});
  });
  return {setModel, positionKey, positionDial, tapPosition, zoom, toggleModel};
}
