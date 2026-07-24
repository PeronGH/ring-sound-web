import type { SensorSample } from "../ring";
import { store } from "../store.svelte";

/**
 * A faithful, lossless capture of the IMU stream: raw i16 ADC counts and the
 * device timestamps exactly as parsed off the wire, plus the sensor ranges
 * active at capture time so the counts can be converted back to physical units.
 */
export interface RawRecording {
  exportedAt: number;
  sampleRateHz: number;
  accelRangeG: number;
  gyroRangeDps: number;
  /** Raw device samples: i16 accel/gyro counts + device timestamp (ms). */
  samples: SensorSample[];
}

/**
 * Records the uninterrupted IMU stream, unlike the gesture capture tool which
 * only keeps energy-detected segments. Nothing is trimmed, thresholded, or
 * converted — the samples are stored as the ring reported them.
 */
export class RawRecorder {
  recording = $state(false);
  sampleCount = $state(0);
  /** Device-timestamp span of the current recording, ms. */
  durationMs = $state(0);

  private samples: SensorSample[] = [];
  private meta = { sampleRateHz: 0, accelRangeG: 0, gyroRangeDps: 0 };

  constructor() {
    store.onImuBatch((batch) => {
      if (!this.recording) return;
      for (const s of batch) this.samples.push(s);
      this.sampleCount = this.samples.length;
      const first = this.samples[0];
      const last = this.samples.at(-1);
      if (first && last) this.durationMs = last.timestampMs - first.timestampMs;
    });
  }

  start(): void {
    this.clear();
    this.meta = {
      sampleRateHz: store.sampleRateHz,
      accelRangeG: store.accelRangeG,
      gyroRangeDps: store.gyroRangeDps,
    };
    this.recording = true;
  }

  stop(): void {
    this.recording = false;
  }

  toggle(): void {
    if (this.recording) this.stop();
    else this.start();
  }

  clear(): void {
    this.samples = [];
    this.sampleCount = 0;
    this.durationMs = 0;
  }

  export(): void {
    if (this.samples.length === 0) return;
    const payload: RawRecording = {
      exportedAt: Date.now(),
      ...this.meta,
      samples: this.samples,
    };
    const blob = new Blob([JSON.stringify(payload)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `imu-raw-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}

export const rawRecorder = new RawRecorder();
