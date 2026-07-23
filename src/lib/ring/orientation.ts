import AHRS from "ahrs";
import type { SensorSample, SensorStartInfo } from "./protocol/types";

const INT16_FULL_SCALE = 32768;
const DEG_TO_RAD = Math.PI / 180;
/** EMA smoothing for the motion pulse (0 = frozen, 1 = no smoothing). */
const MOTION_ALPHA = 0.25;

export type Quaternion = [w: number, x: number, y: number, z: number];

/**
 * Fuses raw IMU samples into an orientation quaternion (Madgwick, 6-axis) and a
 * smoothed motion-intensity value. Pure and DOM-free.
 *
 * Yaw drifts slowly because the ring has no magnetometer; pitch and roll are
 * stable. The sensor body frame is applied to the 3D model directly — if the
 * physical axes don't match the on-screen model, adjust the base offset where
 * the quaternion is consumed (see RingModel3D.svelte), not here.
 *
 * `ahrs` integrates with the constructor's `sampleInterval`, not a per-sample
 * dt, so we assume the device's steady report rate. Its Madgwick step can also
 * divide by zero and produce NaN when the estimate is perfectly aligned with
 * gravity and the gyro reads exactly zero (only reachable with noise-free
 * input); `pushSample` detects that, keeps the last good quaternion, and
 * re-initialises the filter.
 */
export class OrientationTracker {
  private ahrs: AHRS;
  private readonly sampleIntervalMs: number;
  private readonly accelScale: number;
  private readonly gyroScale: number;
  private quat: Quaternion = [1, 0, 0, 0];
  private motionValue = 0;

  constructor(info: SensorStartInfo) {
    const rate = info.sampleRateHz > 0 ? info.sampleRateHz : 25;
    this.sampleIntervalMs = 1000 / rate;
    this.accelScale = info.accelRangeG / INT16_FULL_SCALE;
    this.gyroScale = (info.gyroRangeDps / INT16_FULL_SCALE) * DEG_TO_RAD;
    this.ahrs = this.createAhrs();
  }

  private createAhrs(): AHRS {
    return new AHRS({
      sampleInterval: this.sampleIntervalMs,
      algorithm: "Madgwick",
      beta: 0.4,
    });
  }

  pushSample(sample: SensorSample): void {
    const ax = sample.accelX * this.accelScale;
    const ay = sample.accelY * this.accelScale;
    const az = sample.accelZ * this.accelScale;
    const gx = sample.gyroX * this.gyroScale;
    const gy = sample.gyroY * this.gyroScale;
    const gz = sample.gyroZ * this.gyroScale;

    // Omit magnetometer args → ahrs uses its 6-axis (IMU-only) update.
    this.ahrs.update(gx, gy, gz, ax, ay, az);
    const q = this.ahrs.getQuaternion();
    if (
      Number.isFinite(q.w) &&
      Number.isFinite(q.x) &&
      Number.isFinite(q.y) &&
      Number.isFinite(q.z)
    ) {
      this.quat = [q.w, q.x, q.y, q.z];
    } else {
      // Degenerate step; keep the last good orientation and reset the filter.
      this.ahrs = this.createAhrs();
    }

    // Motion pulse: acceleration magnitude with gravity (~1 g) removed.
    const motion = Math.abs(Math.hypot(ax, ay, az) - 1);
    this.motionValue += MOTION_ALPHA * (motion - this.motionValue);
  }

  get quaternion(): Quaternion {
    return this.quat;
  }

  get motion(): number {
    return this.motionValue;
  }
}
