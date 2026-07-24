import type { GestureFeatures } from "./features";
import type { GestureName } from "./types";

export interface ClassifyOptions {
  /** Minimum |net rotation| on the dominant axis for a rotate, degrees. */
  minNetAngleDeg: number;
}

export const DEFAULT_CLASSIFY_OPTIONS: ClassifyOptions = {
  minNetAngleDeg: 90,
};

const WAVE_MIN_SWING_DEG = 150;
const WAVE_MIN_REVERSALS = 3;
/** A wave swings back and forth, so its net rotation stays a small share of the total swing. */
const WAVE_MAX_NET_RATIO = 0.45;
const ROTATE_MAX_REVERSALS = 2;
const PUNCH_MIN_ACCEL_G = 1.2;
const PUNCH_MAX_NET_ANGLE_DEG = 80;

/**
 * Rule-based classifier over segment features. The four gestures occupy
 * near-orthogonal regions of the feature space:
 *
 * - wave:         oscillation (many reversals, large swing, small net angle)
 * - rotate front: one-directional rotation, positive net angle
 * - rotate back:  one-directional rotation, negative net angle
 * - punch:        linear impact (accel spike) without sustained rotation
 *
 * Returns null when the segment matches nothing (treated as idle).
 */
export function classifyGesture(
  f: GestureFeatures,
  options: ClassifyOptions = DEFAULT_CLASSIFY_OPTIONS,
): GestureName | null {
  const net = f.netAngle[f.dominantAxis];
  const swing = f.totalSwing[f.dominantAxis];

  if (
    f.reversals >= WAVE_MIN_REVERSALS &&
    swing >= WAVE_MIN_SWING_DEG &&
    Math.abs(net) <= swing * WAVE_MAX_NET_RATIO
  ) {
    return "wave";
  }

  if (
    Math.abs(net) >= options.minNetAngleDeg &&
    f.reversals <= ROTATE_MAX_REVERSALS
  ) {
    return net > 0 ? "rotate_front" : "rotate_back";
  }

  if (
    f.peakAccelDev >= PUNCH_MIN_ACCEL_G &&
    Math.abs(net) <= PUNCH_MAX_NET_ANGLE_DEG
  ) {
    return "punch";
  }

  return null;
}
