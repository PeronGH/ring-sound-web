import type { AxisName, GestureSample } from "./types";

export interface GestureFeatures {
  durationMs: number;
  /** Signed integrated rotation per axis, degrees. */
  netAngle: Record<AxisName, number>;
  /** Integral of |angular rate| per axis, degrees. */
  totalSwing: Record<AxisName, number>;
  /** Axis with the largest total swing. */
  dominantAxis: AxisName;
  /** Direction reversals of the smoothed dominant-axis angular rate. */
  reversals: number;
  /** Peak deviation of |accel| from 1 g, in g. */
  peakAccelDev: number;
  /** Peak gyro magnitude, deg/s. */
  peakGyroDps: number;
}

const NOMINAL_DT_S = 0.04; // 25 Hz
const AXES: AxisName[] = ["x", "y", "z"];

/** Timestamp gaps and reboots yield garbage deltas; fall back to nominal. */
function sampleDt(prev: GestureSample, cur: GestureSample): number {
  const dt = cur.t - prev.t;
  return dt > 0.005 && dt < 0.2 ? dt : NOMINAL_DT_S;
}

export function accelDeviationG(s: GestureSample): number {
  return Math.abs(Math.hypot(s.ax, s.ay, s.az) - 1);
}

export function gyroMagnitudeDps(s: GestureSample): number {
  return Math.hypot(s.gx, s.gy, s.gz);
}

function movingAverage3(values: number[]): number[] {
  return values.map((v, i) => {
    const a = values[i - 1] ?? v;
    const c = values[i + 1] ?? v;
    return (a + v + c) / 3;
  });
}

/** Count sign changes, ignoring values inside a ±30%-of-peak dead band. */
function countReversals(values: number[]): number {
  const peak = values.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const band = peak * 0.3;
  let last = 0;
  let count = 0;
  for (const v of values) {
    const sign = v > band ? 1 : v < -band ? -1 : 0;
    if (sign === 0) continue;
    if (last !== 0 && sign !== last) count++;
    last = sign;
  }
  return count;
}

export function extractFeatures(samples: GestureSample[]): GestureFeatures {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (samples.length < 2 || !first || !last) {
    throw new Error(`gesture segment too short: ${samples.length} samples`);
  }

  const netAngle = { x: 0, y: 0, z: 0 };
  const totalSwing = { x: 0, y: 0, z: 0 };
  let peakAccelDev = 0;
  let peakGyroDps = 0;

  let prev: GestureSample | null = null;
  for (const s of samples) {
    const dt = prev ? sampleDt(prev, s) : NOMINAL_DT_S;
    const rates = { x: s.gx, y: s.gy, z: s.gz };
    for (const axis of AXES) {
      netAngle[axis] += rates[axis] * dt;
      totalSwing[axis] += Math.abs(rates[axis]) * dt;
    }
    peakAccelDev = Math.max(peakAccelDev, accelDeviationG(s));
    peakGyroDps = Math.max(peakGyroDps, gyroMagnitudeDps(s));
    prev = s;
  }

  const dominantAxis = AXES.reduce((best, axis) =>
    totalSwing[axis] > totalSwing[best] ? axis : best,
  );
  const dominantRates = samples.map((s) =>
    dominantAxis === "x" ? s.gx : dominantAxis === "y" ? s.gy : s.gz,
  );

  return {
    durationMs: (last.t - first.t) * 1000,
    netAngle,
    totalSwing,
    dominantAxis,
    reversals: countReversals(movingAverage3(dominantRates)),
    peakAccelDev,
    peakGyroDps,
  };
}
