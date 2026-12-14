// Browser rasterizer for the simulator's synthetic metadata. Match the 144px
// key geometry in control-image.ts and playback-time-image.ts.
import {icons} from "site-assets";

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
      for (const line of lines.values()) if (line.distance) return true;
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
      line = {key, ctx, start:now, distance:scroll === false ? 0 : Math.max(0, overflow),
        left:align === "center" ? Math.max(0, Math.floor(-overflow / 2)) : 0};
      lines.set(field, line);
    }
    const speed = .03 * scale;
    const phase = (now - line.start) % (3000 + line.distance / speed);
    const offset = Math.min(line.distance, Math.max(0, Math.round((phase - 1500) * speed)));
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

export async function playbackTimeImage(rows, percent) {
  const ctx = surface(144, 144, "#101018");
  for (const [index, {label, value}] of rows.entries()) {
    const top = rows.length === 2 ? 8 + index * 58 : 35;
    await draw(ctx, label, 8, top);
    await draw(ctx, value, 8, top + (label ? 16 : 8));
  }
  if (percent !== undefined) {
    ctx.fillStyle = "#4b5264";
    ctx.fillRect(8, 128, 128, 8);
    ctx.fillStyle = "#72d9e4";
    ctx.fillRect(8, 128, Math.round(128 * percent / 100), 8);
  }
  return ctx.canvas.toDataURL();
}

// As in the local simulator, neither test session has artwork or an app icon.
export function applicationIcon() {}
export function sessionArtwork() {}
