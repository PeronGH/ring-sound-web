import type { SensorSample } from "../ring";
import { store } from "../store.svelte";
import { classifyGesture } from "./classify";
import { extractFeatures, type GestureFeatures } from "./features";
import { DEFAULT_SEGMENT_CONFIG, SegmentDetector } from "./segment";
import { GESTURE_LABELS, type GestureName, type GestureSample } from "./types";

export interface Detection {
  id: number;
  gesture: GestureName | null;
  features: GestureFeatures;
  samples: GestureSample[];
  detectedAt: number;
  /** Set when the segment was recorded by the capture tool. */
  label?: string;
}

const MAX_DETECTIONS = 30;
/** A stream gap longer than this means the ring left gesture mode; restart. */
const STREAM_RESET_MS = 2000;
const I16_FULL_SCALE = 32768;

export class GestureRecognizer {
  /** Normalized motion energy of the latest sample (1.0 = trigger level). */
  energy = $state(0);
  segmentActive = $state(false);
  detections = $state<Detection[]>([]);
  lastGesture = $state<Detection | null>(null);

  /** Capture tool: while set, every finished segment is saved under this label. */
  captureLabel = $state<string | null>(null);
  captures = $state<Detection[]>([]);

  // Tunables surfaced in the UI.
  gyroStartDps = $state(DEFAULT_SEGMENT_CONFIG.gyroStartDps);
  minNetAngleDeg = $state(90);

  private detector = new SegmentDetector(() => ({
    ...DEFAULT_SEGMENT_CONFIG,
    gyroStartDps: this.gyroStartDps,
  }));
  private seq = 0;
  private lastBatchWallMs = 0;

  constructor() {
    store.onImuBatch((samples) => {
      this.handleBatch(samples);
    });
  }

  private handleBatch(raw: SensorSample[]): void {
    // Ranges arrive with the 0x0602 response before any 0x0605 frame.
    if (store.accelRangeG === 0 || store.gyroRangeDps === 0) return;

    const now = Date.now();
    if (now - this.lastBatchWallMs > STREAM_RESET_MS) this.detector.reset();
    this.lastBatchWallMs = now;

    const accelScale = store.accelRangeG / I16_FULL_SCALE;
    const gyroScale = store.gyroRangeDps / I16_FULL_SCALE;
    for (const s of raw) {
      const segment = this.detector.feed({
        t: s.timestampMs / 1000,
        gx: s.gyroX * gyroScale,
        gy: s.gyroY * gyroScale,
        gz: s.gyroZ * gyroScale,
        ax: s.accelX * accelScale,
        ay: s.accelY * accelScale,
        az: s.accelZ * accelScale,
      });
      if (segment) this.handleSegment(segment);
    }
    this.energy = this.detector.lastEnergy;
    this.segmentActive = this.detector.active;
  }

  private handleSegment(samples: GestureSample[]): void {
    const features = extractFeatures(samples);
    const gesture = classifyGesture(features, {
      minNetAngleDeg: this.minNetAngleDeg,
    });
    const detection: Detection = {
      id: ++this.seq,
      gesture,
      features,
      samples,
      detectedAt: Date.now(),
    };

    this.detections = [detection, ...this.detections].slice(0, MAX_DETECTIONS);
    if (gesture) {
      this.lastGesture = detection;
      store.addLocalEvent(
        "Web gesture",
        GESTURE_LABELS[gesture],
        Math.round((samples.at(-1)?.t ?? 0) * 1000),
      );
    }
    if (this.captureLabel !== null) {
      this.captures = [
        ...this.captures,
        { ...detection, label: this.captureLabel },
      ];
    }
  }

  clearCaptures(): void {
    this.captures = [];
  }

  exportCaptures(): void {
    const payload = {
      exportedAt: Date.now(),
      sampleRateHz: store.sampleRateHz,
      accelRangeG: store.accelRangeG,
      gyroRangeDps: store.gyroRangeDps,
      captures: this.captures.map((c) => ({
        label: c.label,
        classified: c.gesture,
        features: c.features,
        samples: c.samples,
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gesture-captures-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
}

export const recognizer = new GestureRecognizer();
