import type { GestureFeatures } from "./features";
import { isGestureName, type GestureName } from "./types";

/**
 * Hardcoded heuristic gesture classifier.
 *
 * Derived from labeled captures (allow / slide / idle). Two motion primitives
 * separate the gesture set cleanly:
 *
 *   allow — rotation about the finger's long axis (gyro X). The X channel both
 *           dominates the total angular swing and carries a large absolute
 *           swing; idle/slide never exceed an X fraction of ~0.43.
 *   slide — transverse rotation (gyro Y/Z) with high angular rate. Idle noise
 *           stays well below the peak-rate and swing floors.
 *
 * The thresholds sit at the midpoint of the observed intra/inter-class gaps,
 * so the decision boundaries carry a wide margin rather than hugging the data.
 */

/** Minimum share of total angular swing on gyro X for `allow`. Idle/slide ≤ 0.43. */
const ALLOW_X_FRACTION = 0.5;
/** Minimum integrated |gyro X| (deg) for `allow`. Non-allow captures ≤ 232. */
const ALLOW_X_SWING = 270;
/** Peak gyro magnitude (deg/s) that qualifies a transverse burst as `slide`. Idle ≤ 457. */
const SLIDE_PEAK_GYRO_DPS = 650;
/** Integrated |gyro Y|+|gyro Z| (deg) that qualifies a `slide`. Idle ≤ 332. */
const SLIDE_YZ_SWING = 500;

export interface GestureDecision {
  /** Recognized gesture, or null when the motion looks like idle/noise. */
  gesture: GestureName | null;
  /** Human-readable rationale, shown in the UI to tune the thresholds. */
  reason: string;
  /** Share of total angular swing on gyro X. */
  xFraction: number;
  /** Integrated transverse (Y+Z) angular swing, deg. */
  yzSwing: number;
}

export function classifyGesture(f: GestureFeatures): GestureDecision {
  const { x, y, z } = f.totalSwing;
  const total = x + y + z || 1;
  const xFraction = x / total;
  const yzSwing = y + z;

  if (xFraction >= ALLOW_X_FRACTION && x >= ALLOW_X_SWING) {
    return decide(
      "allow",
      `X-dominant rotation (Xfrac ${pct(xFraction)})`,
      xFraction,
      yzSwing,
    );
  }
  if (
    xFraction < ALLOW_X_FRACTION &&
    (f.peakGyroDps >= SLIDE_PEAK_GYRO_DPS || yzSwing >= SLIDE_YZ_SWING)
  ) {
    return decide(
      "slide",
      `transverse rotation (peak ${Math.round(f.peakGyroDps)}°/s, YZ ${Math.round(yzSwing)}°)`,
      xFraction,
      yzSwing,
    );
  }
  return {
    gesture: null,
    reason: `below thresholds (Xfrac ${pct(xFraction)}, peak ${Math.round(f.peakGyroDps)}°/s)`,
    xFraction,
    yzSwing,
  };
}

function decide(
  label: string,
  reason: string,
  xFraction: number,
  yzSwing: number,
): GestureDecision {
  return {
    gesture: isGestureName(label) ? label : null,
    reason,
    xFraction,
    yzSwing,
  };
}

function pct(v: number): string {
  return `${Math.round(v * 100)}%`;
}
