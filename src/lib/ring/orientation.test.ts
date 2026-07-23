import { describe, expect, test } from "bun:test";
import { OrientationTracker } from "./orientation";
import type { SensorSample, SensorStartInfo } from "./protocol/types";

const INFO: SensorStartInfo = {
  sampleRateHz: 100,
  accelRangeG: 8,
  gyroRangeDps: 2000,
};
const ACCEL_1G = INFO.accelRangeG === 8 ? 32768 / 8 : 32768 / INFO.accelRangeG; // raw for 1 g

function sample(index: number, fields: Partial<SensorSample>): SensorSample {
  return {
    timestampMs: index * 10, // 100 Hz
    accelX: 0,
    accelY: 0,
    accelZ: 0,
    gyroX: 0,
    gyroY: 0,
    gyroZ: 0,
    ...fields,
  };
}

describe("OrientationTracker", () => {
  test("stays level and near-zero motion when resting under gravity", () => {
    const tracker = new OrientationTracker(INFO);
    for (let i = 0; i < 200; i++)
      tracker.pushSample(sample(i, { accelZ: ACCEL_1G }));

    const [w, x, y, z] = tracker.quaternion;
    // Unit quaternion.
    expect(Math.hypot(w, x, y, z)).toBeCloseTo(1, 3);
    // Resting at 1 g → motion pulse settles near zero.
    expect(tracker.motion).toBeLessThan(0.02);
  });

  test("integrates a constant gyro rate into the expected rotation angle", () => {
    const tracker = new OrientationTracker(INFO);
    const rawGyroZ = 1000;
    const gyroScale = (INFO.gyroRangeDps / 32768) * (Math.PI / 180);
    const rateRadPerSec = rawGyroZ * gyroScale;
    const steps = 50;
    const dt = 0.01;

    // accel = 0 disables Madgwick's accel correction → pure gyro integration.
    for (let i = 0; i < steps; i++)
      tracker.pushSample(sample(i, { gyroZ: rawGyroZ }));

    const [w, , , z] = tracker.quaternion;
    const angle = 2 * Math.atan2(Math.abs(z), w);
    expect(angle).toBeCloseTo(rateRadPerSec * steps * dt, 1);
  });

  test("calibrate() measures and removes a constant gyro bias", () => {
    const biasRaw = 500;
    const window = 10;
    const tracker = new OrientationTracker(INFO, window / INFO.sampleRateHz);

    // Without calibration, a constant gyro reading integrates into rotation.
    const uncalibrated = new OrientationTracker(INFO);
    for (let i = 0; i < 40; i++)
      uncalibrated.pushSample(sample(i, { gyroX: biasRaw }));
    const [uw, ux, uy, uz] = uncalibrated.quaternion;
    expect(2 * Math.atan2(Math.hypot(ux, uy, uz), uw)).toBeGreaterThan(0.2);

    // Calibrate while "still" (constant bias), then keep still: bias is removed
    // so the orientation no longer drifts.
    tracker.calibrate();
    expect(tracker.isCalibrating).toBe(true);
    for (let i = 0; i < window; i++)
      tracker.pushSample(sample(i, { gyroX: biasRaw }));
    expect(tracker.isCalibrating).toBe(false);

    for (let i = window; i < 60; i++)
      tracker.pushSample(sample(i, { gyroX: biasRaw }));
    const [w, x, y, z] = tracker.quaternion;
    expect(2 * Math.atan2(Math.hypot(x, y, z), w)).toBeLessThan(0.02);
  });

  test("raises the motion pulse on a shake", () => {
    const tracker = new OrientationTracker(INFO);
    for (let i = 0; i < 50; i++)
      tracker.pushSample(sample(i, { accelZ: ACCEL_1G }));
    const resting = tracker.motion;

    for (let i = 50; i < 60; i++)
      tracker.pushSample(sample(i, { accelZ: ACCEL_1G * 3 }));
    expect(tracker.motion).toBeGreaterThan(resting + 0.5);
  });
});
