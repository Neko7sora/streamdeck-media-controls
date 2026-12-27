import {mediaCore} from "./media-core.js";
import {playbackPosition, type MediaItem} from "./media-model.js";

export function trackIdentity(media: MediaItem): string {
  return JSON.stringify([media.session_id, media.title, media.artist, media.album, media.track_number,
    media.source === "chrome" ? media.browser_media?.target_id : undefined]);
}

function resolveSeek(media: MediaItem | null, position: number) {
  const t = media?.timeline;
  if (!media?.controls?.seek || !Number.isFinite(position) || t?.min_seek_sec == null ||
      t.max_seek_sec == null || !Number.isFinite(t.min_seek_sec) || !Number.isFinite(t.max_seek_sec) ||
      t.max_seek_sec <= t.min_seek_sec) throw new Error("Seek unavailable");
  const ranges = media.source === "chrome" && media.browser_media?.seekable_ranges?.length
    ? media.browser_media.seekable_ranges : [[t.min_seek_sec, t.max_seek_sec]];
  let nearest = NaN;
  let first = Infinity;
  let last = -Infinity;
  for (const [start, end] of ranges) {
    if (!(start <= end && end >= t.min_seek_sec && start <= t.max_seek_sec)) continue;
    first = Math.min(first, start);
    last = Math.max(last, end);
    nearest = mediaCore.nearest(nearest, position, t.min_seek_sec, t.max_seek_sec, start, end);
  }
  if (!Number.isFinite(nearest)) throw new Error("Seek unavailable");
  // Accumulate small steps through inner gaps, but discard overshoot at either outer edge.
  const target = mediaCore.clamp(position, Math.max(first, t.min_seek_sec), Math.min(last, t.max_seek_sec));
  return {destination: nearest, target};
}

/** Clamp to the provider's actual seekable ranges, including gaps in browser media. */
export function seekPosition(media: MediaItem | null, position: number): number {
  return resolveSeek(media, position).destination;
}

type PendingSeek = {
  control: string; track: string; sample: string; target: number; destination: number; touched: number; sent?: number; running?: Promise<void>;
};

/** Keys, dials and taps on the same session share one accumulated destination. */
export class MediaSeeking {
  private readonly pending = new Map<string, PendingSeek>();
  private readonly running = new Map<string, Promise<void>>();

  clear(control: string): void {
    // Only the control that supplied the latest destination can cancel it.
    for (const [session, state] of this.pending) {
      if (state.control === control) this.pending.delete(session);
    }
  }

  seekBy(control: string, media: MediaItem | null, delta: number,
    send: (position: number) => Promise<void>, now = Date.now()): Promise<void> {
    return this.move(control, media, delta, true, send, now);
  }

  seekTo(control: string, media: MediaItem | null, position: number,
    send: (position: number) => Promise<void>, now = Date.now()): Promise<void> {
    return this.move(control, media, position, false, send, now);
  }

  private async move(control: string, media: MediaItem | null, value: number, relative: boolean,
    send: (position: number) => Promise<void>, now: number): Promise<void> {
    if (!media?.session_id || !Number.isFinite(value)) throw new Error("Seek unavailable");
    const session = media.session_id;
    let state = this.pending.get(session);
    // A control moving to a different session must abandon any queued move on its old one.
    if (state?.control !== control) this.clear(control);
    const position = relative ? playbackPosition(media, now) : value;
    if (position === null) throw new Error("Playback position unavailable");
    const track = trackIdentity(media);
    // observed_at changes on every poll, even when GSMTC's actual sample is unchanged.
    // Chrome and macOS timestamp identical paused positions on every poll.
    const timeline = (media.source === "chrome" || media.source === "macos") && media.playback_state === "paused" && media.timeline
      ? {...media.timeline, updated_at: undefined} : media.timeline;
    const sample = JSON.stringify([timeline, media.playback_state, media.playback_rate, media.browser_media?.seekable_ranges]);
    // A tap replaces waiting ticks, but still waits for the in-flight command.
    if (!relative || !state || state.track !== track || (!state.running && (state.sample !== sample || now - state.touched > 2000))) {
      state = {control, track, sample, target: position, destination: position, touched: now};
    }
    const requested = relative ? state.target + value : value;
    const {destination, target} = resolveSeek(media, requested);
    state.control = control;
    this.pending.set(session, state);
    // A sample already seen during this gesture must not reset the accumulated
    // target after the in-flight command completes.
    state.sample = sample;
    state.destination = destination;
    // A tap starts a new gesture at the reachable position, even if it landed in a gap.
    state.target = relative ? target : destination;
    state.touched = now;
    if (state.running) return state.running;
    if (state.sent === destination) return;
    const current = state;
    const previous = this.running.get(session);
    const operation = (async () => {
      // A replaced or cleared target can still have an in-flight command.
      // Wait for it without carrying its failure into the new target.
      if (previous) {try {await previous;} catch {}}
      try {
        let sent: number;
        do {
          if (this.pending.get(session) !== current) return;
          sent = current.destination;
          await send(sent);
          current.sent = sent;
        } while (current.destination !== sent);
      } catch (error) {
        if (this.pending.get(session) === current) this.pending.delete(session);
        throw error;
      } finally {
        // Stop accepting ticks as soon as the loop exits, before its caller resumes.
        current.running = undefined;
      }
    })();
    current.running = operation;
    this.running.set(session, operation);
    try {await operation;}
    finally {
      if (this.running.get(session) === operation) this.running.delete(session);
    }
  }
}
