/** One IMU sample in physical units. */
export interface GestureSample {
  /** Device timestamp in seconds. */
  t: number;
  /** Gyroscope, deg/s. */
  gx: number;
  gy: number;
  gz: number;
  /** Accelerometer, g. */
  ax: number;
  ay: number;
  az: number;
}

/** The demo's gesture set: each gesture maps to the command it triggers. */
export const GESTURE_COMMANDS = {
  slide: "switch",
  allow: "confirm",
} as const;

export type GestureName = keyof typeof GESTURE_COMMANDS;

export function isGestureName(v: string): v is GestureName {
  return v in GESTURE_COMMANDS;
}

export type AxisName = "x" | "y" | "z";
