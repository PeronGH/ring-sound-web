import type { GestureFeatures } from "./features";
import { isGestureName, type GestureName } from "./types";

/**
 * Hardcoded heuristic gesture classifier.
 *
 * Derived from labeled captures (allow / slide / idle). Two motion primitives
 * separate the gesture set cleanly:
 *
 *   allow — rotation of the hand about the finger's long axis (gyro X). The X
 *           channel dominates the total angular swing; idle/slide never exceed
 *           an X fraction of ~0.43.
 *   slide — transverse flick of the hand (gyro Y/Z).
 *
 * A deliberate gesture is separated from idle noise by its peak angular rate
 * (idle peaks ≤457°/s; gestures clear ~660°/s), with total swing kept as an
 * alternative gate for slow but large motions. A single quick rep and several
 * continuous reps classify the same way — repetition only lengthens the
 * segment, it does not change which primitive dominates.
 */

/** Peak gyro magnitude (deg/s) that marks a segment as a deliberate gesture. Idle ≤457. */
const GESTURE_PEAK_GYRO_DPS = 550;
/** Minimum share of total angular swing on gyro X for `allow`. Idle/slide ≤ 0.43. */
const ALLOW_X_FRACTION = 0.5;
/** Alternative `allow` gate for slow, large rotations. Non-allow captures ≤ 232. */
const ALLOW_X_SWING = 270;
/** Alternative `slide` gate for slow, large transverse motion. Idle ≤ 332. */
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

  if (
    xFraction >= ALLOW_X_FRACTION &&
    energetic(f.peakGyroDps, x >= ALLOW_X_SWING)
  ) {
    return decide(
      "allow",
      `X-dominant rotation (Xfrac ${pct(xFraction)}, peak ${Math.round(f.peakGyroDps)}°/s)`,
      xFraction,
      yzSwing,
    );
  }
  if (
    xFraction < ALLOW_X_FRACTION &&
    energetic(f.peakGyroDps, yzSwing >= SLIDE_YZ_SWING)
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

/** A deliberate gesture clears the peak-rate gate, or shows large enough swing. */
function energetic(peakGyroDps: number, largeSwing: boolean): boolean {
  return peakGyroDps >= GESTURE_PEAK_GYRO_DPS || largeSwing;
}
