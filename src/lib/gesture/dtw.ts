import type { GestureSample } from "./types";

/** Captures with this label act as negative templates: a nearest-idle match is rejected. */
export const IDLE_LABEL = "idle";

export const TEMPLATE_LENGTH = 32;
const BAND = Math.ceil(TEMPLATE_LENGTH * 0.2);
/** Physical floors keep near-still sensor blocks from amplifying noise. */
const GYRO_RMS_FLOOR_DPS = 10;
const ACCEL_RMS_FLOOR_G = 0.05;

/** Fixed-length, normalized representation of a segment: frames × 6 channels. */
export type Series = Float64Array[];

export interface TemplateEntry {
  label: string;
  series: Series;
}

export interface TemplateMatch {
  label: string;
  distance: number;
}

function at<T>(arr: T[], i: number): T {
  const v = arr[i];
  if (v === undefined) throw new Error(`index ${i} out of range`);
  return v;
}

/** In-bounds Float64Array read; indices here are always loop-bounded. */
function get(a: Float64Array, i: number): number {
  return a[i] ?? 0;
}

/**
 * Resample a segment to TEMPLATE_LENGTH frames and normalize it: per-channel
 * mean removal, then the gyro and accel blocks are each scaled by their pooled
 * RMS. Matching is therefore invariant to speed (via DTW), amplitude, and the
 * different physical scales of the two sensors.
 */
export function toTemplateSeries(samples: GestureSample[]): Series {
  if (samples.length < 2) {
    throw new Error(`gesture segment too short: ${samples.length} samples`);
  }
  const vecs = samples.map((s) =>
    Float64Array.of(s.gx, s.gy, s.gz, s.ax, s.ay, s.az),
  );

  const frames: Series = [];
  for (let i = 0; i < TEMPLATE_LENGTH; i++) {
    const pos = (i * (vecs.length - 1)) / (TEMPLATE_LENGTH - 1);
    const lo = Math.floor(pos);
    const w = pos - lo;
    const a = at(vecs, lo);
    const b = at(vecs, Math.min(lo + 1, vecs.length - 1));
    const frame = new Float64Array(6);
    for (let ch = 0; ch < 6; ch++) {
      const av = get(a, ch);
      frame[ch] = av + (get(b, ch) - av) * w;
    }
    frames.push(frame);
  }

  const mean = new Float64Array(6);
  for (const f of frames) {
    for (let ch = 0; ch < 6; ch++) mean[ch] = get(mean, ch) + get(f, ch);
  }
  for (let ch = 0; ch < 6; ch++) mean[ch] = get(mean, ch) / frames.length;

  let gyroPower = 0;
  let accelPower = 0;
  for (const f of frames) {
    for (let ch = 0; ch < 6; ch++) {
      const v = get(f, ch) - get(mean, ch);
      f[ch] = v;
      if (ch < 3) gyroPower += v * v;
      else accelPower += v * v;
    }
  }
  const n3 = frames.length * 3;
  const gyroScale = Math.max(Math.sqrt(gyroPower / n3), GYRO_RMS_FLOOR_DPS);
  const accelScale = Math.max(Math.sqrt(accelPower / n3), ACCEL_RMS_FLOOR_G);
  for (const f of frames) {
    for (let ch = 0; ch < 6; ch++) {
      f[ch] = get(f, ch) / (ch < 3 ? gyroScale : accelScale);
    }
  }
  return frames;
}

/** Banded (Sakoe-Chiba) DTW; returns a path-length-normalized distance. */
export function dtwDistance(a: Series, b: Series): number {
  const n = a.length;
  const m = b.length;
  let prev = new Float64Array(m + 1).fill(Infinity);
  let cur = new Float64Array(m + 1);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    cur.fill(Infinity);
    const ai = at(a, i - 1);
    const jLo = Math.max(1, i - BAND);
    const jHi = Math.min(m, i + BAND);
    for (let j = jLo; j <= jHi; j++) {
      const bj = at(b, j - 1);
      let cost = 0;
      for (let ch = 0; ch < ai.length; ch++) {
        const d = get(ai, ch) - get(bj, ch);
        cost += d * d;
      }
      cur[j] = cost + Math.min(get(prev, j), get(cur, j - 1), get(prev, j - 1));
    }
    [prev, cur] = [cur, prev];
  }
  return Math.sqrt(get(prev, m) / (n + m));
}

/** 1-nearest-neighbor over the template library; null when the library is empty. */
export function nearestTemplate(
  series: Series,
  templates: TemplateEntry[],
): TemplateMatch | null {
  let best: TemplateMatch | null = null;
  for (const t of templates) {
    const distance = dtwDistance(series, t.series);
    if (!best || distance < best.distance) {
      best = { label: t.label, distance };
    }
  }
  return best;
}
