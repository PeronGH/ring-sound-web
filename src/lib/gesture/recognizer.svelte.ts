import type { SensorSample } from "../ring";
import { store } from "../store.svelte";
import { classifyGesture, type GestureDecision } from "./classify";
import { extractFeatures, type GestureFeatures } from "./features";
import { DEFAULT_SEGMENT_CONFIG, SegmentDetector } from "./segment";
import {
  GESTURE_COMMANDS,
  type GestureName,
  type GestureSample,
} from "./types";

export interface Detection {
  id: number;
  /** Recognized gesture, or null when the segment matched nothing. */
  gesture: GestureName | null;
  /** True when this recognition completed the confirmation and fired the command. */
  fired: boolean;
  /** Heuristic classifier output — shown in the UI to tune the thresholds. */
  decision: GestureDecision;
  features: GestureFeatures;
  samples: GestureSample[];
  detectedAt: number;
  /** Set when the segment was recorded by the capture tool. */
  label?: string;
}

const MAX_DETECTIONS = 30;
/** A stream gap longer than this means the ring left gesture mode; restart. */
const STREAM_RESET_MS = 2000;
/** Debounce: a command fires only after this many recognitions in a row. */
export const CONFIRM_COUNT = 2;
/** Max gap between consecutive recognitions of the same gesture. */
const CONFIRM_WINDOW_MS = 3000;
const I16_FULL_SCALE = 32768;
const STORAGE_KEY = "gesture-captures-v1";

function isGestureSample(v: unknown): v is GestureSample {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return ["t", "gx", "gy", "gz", "ax", "ay", "az"].every(
    (k) => typeof s[k] === "number",
  );
}

export class GestureRecognizer {
  /** Normalized motion energy of the latest sample (1.0 = trigger level). */
  energy = $state(0);
  segmentActive = $state(false);
  detections = $state<Detection[]>([]);
  lastGesture = $state<Detection | null>(null);
  /** A gesture seen once and awaiting its confirming repeat. */
  pending = $state<{ gesture: GestureName; count: number; at: number } | null>(
    null,
  );

  /** Capture tool: while set, every finished segment is saved under this label. */
  captureLabel = $state<string | null>(null);
  /** Labeled segments, kept for validation and export (not used for matching). */
  captures = $state<Detection[]>([]);

  // Tunable surfaced in the UI.
  gyroStartDps = $state(DEFAULT_SEGMENT_CONFIG.gyroStartDps);

  private detector = new SegmentDetector(() => ({
    ...DEFAULT_SEGMENT_CONFIG,
    gyroStartDps: this.gyroStartDps,
  }));
  private seq = 0;
  private lastBatchWallMs = 0;

  constructor() {
    this.captures = this.loadCaptures();
    store.onImuBatch((samples) => {
      this.handleBatch(samples);
    });
  }

  /** Fraction of recorded captures the classifier labels correctly. */
  get captureAccuracy(): { correct: number; total: number } {
    const labeled = this.captures.filter((c) => c.label !== undefined);
    const correct = labeled.filter(
      (c) => (c.decision.gesture ?? "idle") === c.label,
    ).length;
    return { correct, total: labeled.length };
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
    const decision = classifyGesture(features);
    const gesture = decision.gesture;

    // Debounce: fire only when the same gesture is recognized CONFIRM_COUNT
    // times in a row within the window. A stray single match never fires.
    let fired = false;
    const now = Date.now();
    if (gesture) {
      const p = this.pending;
      const count =
        p !== null && p.gesture === gesture && now - p.at <= CONFIRM_WINDOW_MS
          ? p.count + 1
          : 1;
      if (count >= CONFIRM_COUNT) {
        fired = true;
        this.pending = null;
      } else {
        this.pending = { gesture, count, at: now };
      }
    }

    const detection: Detection = {
      id: ++this.seq,
      gesture,
      fired,
      decision,
      features,
      samples,
      detectedAt: now,
    };

    this.detections = [detection, ...this.detections].slice(0, MAX_DETECTIONS);
    if (fired && gesture) {
      this.lastGesture = detection;
      store.addLocalEvent(
        "Web gesture",
        `${gesture} → ${GESTURE_COMMANDS[gesture]}`,
        Math.round((samples.at(-1)?.t ?? 0) * 1000),
      );
    }
    if (this.captureLabel !== null) {
      this.captures = [
        ...this.captures,
        { ...detection, label: this.captureLabel },
      ];
      this.persistCaptures();
    }
  }

  removeLabel(label: string): void {
    this.captures = this.captures.filter((c) => c.label !== label);
    this.persistCaptures();
  }

  clearCaptures(): void {
    this.captures = [];
    this.persistCaptures();
  }

  exportCaptures(): void {
    const payload = {
      exportedAt: Date.now(),
      sampleRateHz: store.sampleRateHz,
      accelRangeG: store.accelRangeG,
      gyroRangeDps: store.gyroRangeDps,
      captures: this.captures.map((c) => ({
        label: c.label,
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

  private persistCaptures(): void {
    const minimal = this.captures.map((c) => ({
      label: c.label,
      samples: c.samples,
      detectedAt: c.detectedAt,
    }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(minimal));
  }

  /** Boundary validation of untrusted storage: malformed entries are dropped. */
  private loadCaptures(): Detection[] {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    if (!Array.isArray(parsed)) return [];
    const out: Detection[] = [];
    for (const item of parsed) {
      if (typeof item !== "object" || item === null) continue;
      const c = item as Record<string, unknown>;
      const label = c["label"];
      const rawSamples = c["samples"];
      const detectedAt = c["detectedAt"];
      if (typeof label !== "string" || !Array.isArray(rawSamples)) continue;
      const samples = rawSamples.filter(isGestureSample);
      if (samples.length < 2) continue;
      const features = extractFeatures(samples);
      out.push({
        id: ++this.seq,
        gesture: null,
        fired: false,
        decision: classifyGesture(features),
        features,
        samples,
        detectedAt: typeof detectedAt === "number" ? detectedAt : 0,
        label,
      });
    }
    return out;
  }
}

export const recognizer = new GestureRecognizer();
