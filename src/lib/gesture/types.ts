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

export type GestureName = "rotate_front" | "rotate_back" | "wave" | "punch";

export const GESTURE_LABELS: Record<GestureName, string> = {
  rotate_front: "Rotate front",
  rotate_back: "Rotate back",
  wave: "Wave",
  punch: "Punch",
};

export type AxisName = "x" | "y" | "z";
