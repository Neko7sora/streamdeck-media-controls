// Browser rasterizer for the simulator's synthetic metadata. Match the 144px
// key geometry in control-image.ts and playback-time-image.ts.
import {icons} from "site-assets";
import {speedIcon} from "../../app/src/rendering/speed-icon.js";

for (const key of ["rate-up", "rate-down"]) {
  icons[key] = "data:image/svg+xml;base64," + btoa(speedIcon(key));
}
import {playbackTimeLayout, scrollOffsetAt} from "../../app/src/rendering/display-guidelines.js";

function surface(width, height, background) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  return ctx;
}

export class ScrollingText {
  lines = new Map();
  clear(id) { this.lines.delete(id); }
  clearField(id, field) { this.lines.get(id)?.delete(field); }
  get active() {
    for (const lines of this.lines.values()) {
      for (const line of lines.values()) if (line.offsetAt) return true;
    }
    return false;
  }
  needsFrame(id, now = performance.now()) {
    for (const line of this.lines.get(id)?.values() ?? []) {
      if (line.offsetAt && line.offsetAt(now) !== line.offset) return true;
    }
    return false;
  }
  frame(id, field, text, style, identity) {
    if (!this.lines.has(id)) this.lines.set(id, new Map());
    const lines = this.lines.get(id);
    const {width, height, fontSize, bold, align, scroll, scale = 1} = style;
    const key = JSON.stringify([text, style, identity]);
    let line = lines.get(field);
    const now = performance.now();
    if (line?.key !== key) {
      const ctx = surface(width, height);
      ctx.font = (bold ? "bold " : "") + fontSize + "px Arial, sans-serif";
      ctx.fillStyle = "white";
      ctx.textBaseline = "middle";
      const overflow = Math.ceil(ctx.measureText(text).width) - width;
      const distance = scroll === false ? 0 : Math.max(0, overflow);
      line = {key, ctx, distance, offsetAt:distance ? scrollOffsetAt(now, distance, scale) : undefined,
        left:align === "center" ? Math.max(0, Math.floor(-overflow / 2)) : 0};
      lines.set(field, line);
    }
    const offset = line.offsetAt?.(now) ?? 0;
    if (line.offset !== offset) {
      line.ctx.clearRect(0, 0, width, height);
      line.ctx.fillText(text, line.left - offset, height / 2 + 1);
      line.offset = offset;
      line.image = line.ctx.canvas.toDataURL();
    }
    return {image:line.image, offset, distance:line.distance};
  }
}

const images = new Map();
async function draw(ctx, url, x, y, size) {
  if (!url) return;
  if (!images.has(url)) {
    if (images.size >= 96) images.delete(images.keys().next().value);
    const image = new Image();
    image.src = url;
    images.set(url, image.decode().then(() => image));
  }
  const image = await images.get(url);
  if (size) ctx.drawImage(image, x, y, size, size);
  else ctx.drawImage(image, x, y);
}

export async function controlImage(command, target, detail, app, show = true, playing, pip, playback) {
  const ctx = surface(144, 144, "#101018");
  if (show) await draw(ctx, icons[playing ? "pause" : command], playback ? 8 : 36, 4, playback ? 30 : 72);
  await draw(ctx, target, 8, playback ? 56 : 80);
  await draw(ctx, detail, 8, playback ? 79 : 114);
  await draw(ctx, playback?.artist, 8, 108);
  return ctx.canvas.toDataURL();
}

export async function playbackTimeImage(rows, percent, rate) {
  const {rateTop, firstTop, spacing} = playbackTimeLayout(rows.length, !!rate);
  const ctx = surface(144, 144, "#101018");
  for (const [index, {label, value}] of rows.entries()) {
    const top = firstTop + index * spacing;
    await draw(ctx, label, 8, top);
    await draw(ctx, value, 8, top + (label ? 16 : 8));
  }
  if (rate) {
    ctx.fillStyle = "#195560";
    ctx.beginPath();
    ctx.roundRect(24, rateTop, 96, 26, 9);
    ctx.fill();
    await draw(ctx, rate, 8, rateTop);
  }
  if (percent !== undefined) {
    ctx.fillStyle = "#4b5264";
    ctx.fillRect(8, 128, 128, 8);
    ctx.fillStyle = "#72d9e4";
    ctx.fillRect(8, 128, Math.round(128 * percent / 100), 8);
  }
  return ctx.canvas.toDataURL();
}

export function applicationIcon() {}

// Square covers for the simulator's three tracks, cached across playback updates.
function landscape(top, horizon, light, x, y) {
  const ctx = surface(120, 120);
  const sky = ctx.createLinearGradient(0, 0, 0, 90);
  sky.addColorStop(0, top);
  sky.addColorStop(1, horizon);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 120, 120);
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.arc(x, y, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = top;
  ctx.globalAlpha = 0.65;
  ctx.fill(new Path2D("M0 80 L32 49 L68 83 L104 62 L120 78 V120 H0Z"));
  ctx.globalAlpha = 1;
  ctx.fill(new Path2D("M0 68 L51 94 L99 72 L120 84 V120 H0Z"));
  ctx.fillStyle = light;
  ctx.fill(new Path2D("M51 94 Q95 99 66 108 L47 120 H17 Q98 99 51 94"));
  return ctx.canvas.toDataURL("image/jpeg", 0.95);
}

const covers = new Map([
  ["Night Drive", landscape("#160e42", "#ed38ad", "#70faff", 78, 43)],
  ["Afterglow", landscape("#47134d", "#ff673b", "#ffea84", 60, 53)],
  ["Blue Hour", landscape("#052452", "#1acede", "#e4fcff", 34, 35)]
]);

export function sessionArtwork(media) {
  return covers.get(media?.title);
}
