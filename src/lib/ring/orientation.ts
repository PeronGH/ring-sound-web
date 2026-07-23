import AHRS from "ahrs";
import type { SensorSample, SensorStartInfo } from "./protocol/types";

const INT16_FULL_SCALE = 32768;
const DEG_TO_RAD = Math.PI / 180;
/** EMA smoothing for the motion pulse (0 = frozen, 1 = no smoothing). */
const MOTION_ALPHA = 0.25;
/** Seconds of "hold still" gyro averaging used to estimate the zero-rate bias. */
const DEFAULT_CALIBRATION_SECONDS = 1;

export type Quaternion = [w: number, x: number, y: number, z: number];

/**
 * Fuses raw IMU samples into an orientation quaternion (Madgwick, 6-axis) and a
 * smoothed motion-intensity value. Pure and DOM-free.
 *
 * The gyroscope has a large zero-rate bias (hundreds of raw counts at rest), so
 * without correction the model yaws on its own while the ring sits still. The
 * bias is never assumed: the user triggers `calibrate()`, which averages the
 * stationary gyro over a short window and subtracts that offset from every later
 * sample. Until then the bias is zero. `isCalibrating` reports the phase.
 *
 * Yaw still drifts slowly afterwards because the ring has no magnetometer; pitch
 * and roll are stable (accelerometer gravity is the reference). The sensor body
 * frame is applied to the 3D model directly — if the physical axes don't match
 * the on-screen model, adjust the offset where the quaternion is consumed (see
 * RingModel3D.svelte), not here.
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
  private readonly calibrationTarget: number;
  private quat: Quaternion = [1, 0, 0, 0];
  private motionValue = 0;

  private calibrating = false;
  private calibCount = 0;
  private biasX = 0;
  private biasY = 0;
  private biasZ = 0;
  private sumX = 0;
  private sumY = 0;
  private sumZ = 0;

  constructor(
    info: SensorStartInfo,
    calibrationSeconds = DEFAULT_CALIBRATION_SECONDS,
  ) {
    const rate = info.sampleRateHz > 0 ? info.sampleRateHz : 25;
    this.sampleIntervalMs = 1000 / rate;
    this.accelScale = info.accelRangeG / INT16_FULL_SCALE;
    this.gyroScale = (info.gyroRangeDps / INT16_FULL_SCALE) * DEG_TO_RAD;
    this.calibrationTarget = Math.max(1, Math.round(rate * calibrationSeconds));
    this.ahrs = this.createAhrs();
  }

  get isCalibrating(): boolean {
    return this.calibrating;
  }

  get quaternion(): Quaternion {
    return this.quat;
  }

  get motion(): number {
    return this.motionValue;
  }

  /**
   * Begin gyro-bias calibration: average the stationary gyro over the next
   * window of samples, then subtract that bias and reset orientation. The caller
   * must keep the ring still until `isCalibrating` returns to false.
   */
  calibrate(): void {
    this.calibrating = true;
    this.calibCount = 0;
    this.sumX = this.sumY = this.sumZ = 0;
  }

  pushSample(sample: SensorSample): void {
    const ax = sample.accelX * this.accelScale;
    const ay = sample.accelY * this.accelScale;
    const az = sample.accelZ * this.accelScale;

    // Motion pulse: acceleration magnitude with gravity (~1 g) removed.
    const motion = Math.abs(Math.hypot(ax, ay, az) - 1);
    this.motionValue += MOTION_ALPHA * (motion - this.motionValue);

    if (this.calibrating) {
      this.sumX += sample.gyroX;
      this.sumY += sample.gyroY;
      this.sumZ += sample.gyroZ;
      if (++this.calibCount >= this.calibrationTarget) {
        this.biasX = this.sumX / this.calibCount;
        this.biasY = this.sumY / this.calibCount;
        this.biasZ = this.sumZ / this.calibCount;
        this.calibrating = false;
        // Restart orientation from a clean level pose with the new bias applied.
        this.ahrs = this.createAhrs();
        this.quat = [1, 0, 0, 0];
      }
      // Hold orientation steady while averaging the stationary gyro.
      return;
    }

    const gx = (sample.gyroX - this.biasX) * this.gyroScale;
    const gy = (sample.gyroY - this.biasY) * this.gyroScale;
    const gz = (sample.gyroZ - this.biasZ) * this.gyroScale;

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
  }

  private createAhrs(): AHRS {
    return new AHRS({
      sampleInterval: this.sampleIntervalMs,
      algorithm: "Madgwick",
      beta: 0.4,
    });
  }
}
