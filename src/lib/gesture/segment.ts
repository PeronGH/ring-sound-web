import { accelDeviationG, gyroMagnitudeDps } from "./features";
import type { GestureSample } from "./types";

export interface SegmentDetectorConfig {
  /** Gyro magnitude that counts as full trigger energy, deg/s. */
  gyroStartDps: number;
  /** Accel deviation from 1 g that counts as full trigger energy, g. */
  accelStartG: number;
  /** End (hysteresis) threshold as a fraction of the start threshold. */
  endRatio: number;
  minDurationMs: number;
  maxDurationMs: number;
  /** How long the signal must stay quiet before the segment closes. */
  endSilenceMs: number;
  /** Context kept from before the trigger point. */
  preRollMs: number;
}

export const DEFAULT_SEGMENT_CONFIG: SegmentDetectorConfig = {
  gyroStartDps: 80,
  accelStartG: 0.6,
  endRatio: 0.5,
  minDurationMs: 250,
  maxDurationMs: 3000,
  endSilenceMs: 280,
  preRollMs: 160,
};

/**
 * Online energy-based segmenter. Feed samples one by one; returns a finished
 * segment (pre-roll included) when the motion burst ends, otherwise null.
 *
 * Energy is normalized so that 1.0 = trigger level on either the gyro or the
 * accel channel — a punch is accel-dominant and would not clear a gyro-only
 * threshold.
 */
export class SegmentDetector {
  /** Normalized energy of the last sample fed (1.0 = trigger level). */
  lastEnergy = 0;
  active = false;

  private readonly getConfig: () => SegmentDetectorConfig;
  private preRoll: GestureSample[] = [];
  private segment: GestureSample[] = [];
  private segmentStartT = 0;
  private quietSinceT: number | null = null;

  constructor(
    getConfig: () => SegmentDetectorConfig = () => DEFAULT_SEGMENT_CONFIG,
  ) {
    this.getConfig = getConfig;
  }

  reset(): void {
    this.lastEnergy = 0;
    this.active = false;
    this.preRoll = [];
    this.segment = [];
    this.quietSinceT = null;
  }

  feed(sample: GestureSample): GestureSample[] | null {
    const cfg = this.getConfig();
    const energy = Math.max(
      gyroMagnitudeDps(sample) / cfg.gyroStartDps,
      accelDeviationG(sample) / cfg.accelStartG,
    );
    this.lastEnergy = energy;

    if (!this.active) {
      this.preRoll.push(sample);
      const cutoff = sample.t - cfg.preRollMs / 1000;
      let head = this.preRoll[0];
      while (this.preRoll.length > 1 && head && head.t < cutoff) {
        this.preRoll.shift();
        head = this.preRoll[0];
      }
      if (energy >= 1) {
        this.active = true;
        this.segment = [...this.preRoll];
        this.segmentStartT = head?.t ?? sample.t;
        this.preRoll = [];
        this.quietSinceT = null;
      }
      return null;
    }

    this.segment.push(sample);
    if (energy < cfg.endRatio) {
      this.quietSinceT ??= sample.t;
    } else {
      this.quietSinceT = null;
    }

    const startT = this.segmentStartT;
    const quietDone =
      this.quietSinceT !== null &&
      (sample.t - this.quietSinceT) * 1000 >= cfg.endSilenceMs;
    const tooLong = (sample.t - startT) * 1000 >= cfg.maxDurationMs;
    if (!quietDone && !tooLong) return null;

    const segment = this.segment;
    const activeEndT = this.quietSinceT ?? sample.t;
    this.active = false;
    this.segment = [];
    this.quietSinceT = null;

    const activeMs = (activeEndT - startT) * 1000 - cfg.preRollMs;
    return activeMs >= cfg.minDurationMs ? segment : null;
  }
}
