function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export const mediaCore = {
  // Playback class takes precedence over tab activity, retention and OS preference.
  rank(ended: boolean, playing: boolean, muted: boolean, volume: number, ready: number,
    rate: number, active: boolean, retained: boolean, current: boolean): number {
    const impaired = muted || volume === 0 || ready < 3 || rate === 0;
    const level = ended ? 0 : !playing ? 1 : impaired ? 2 : 3;
    return (level << 3) | (Number(active) << 2) | (Number(retained) << 1) | Number(current);
  },

  project(position: number, now: number, updated: number, rate: number, start: number, end: number): number {
    if (rate) position += Math.max(0, now - updated) / 1000 * rate;
    return clamp(position, start, end > start ? end : Infinity);
  },

  // NaN denotes no matching range yet. Keep the first boundary on equal distances.
  nearest(best: number, position: number, min: number, max: number, start: number, end: number): number {
    const lo = Math.max(start, min);
    const hi = Math.min(end, max);
    if (!(lo <= hi)) return best;
    const candidate = clamp(position, lo, hi);
    return Number.isNaN(best) || Math.abs(position - candidate) < Math.abs(position - best) ? candidate : best;
  },

  clamp
};
