import template from "../dev.n7s.media-controls.sdPlugin/layouts/now-playing.json" with {type:"json"};

// Share the exact same immutable rectangles between the package and simulated touch strip.
export function nowPlayingLayout(width) {
  const layout = structuredClone(template);
  if (width === 40) return layout;
  layout.id = `now-playing-${width}`;
  const shift = width ? width - 40 : -46;
  for (const item of layout.items) {
    if (item.key === "artwork") {
      item.rect[2] = Math.max(1, width);
      item.enabled = width > 0;
      item.zOrder = 1;
    } else if (["artist", "appIcon", "status"].includes(item.key)) {
      item.rect[0] += shift;
      if (item.key !== "appIcon") item.rect[2] -= shift;
    }
  }
  return layout;
}
