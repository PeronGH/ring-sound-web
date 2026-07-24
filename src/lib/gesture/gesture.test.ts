import { describe, expect, test } from "bun:test";
import {
  BUILTIN_REJECT_DISTANCE,
  BUILTIN_TEMPLATES,
} from "./builtin-templates";
import {
  calibrateRejectDistance,
  dtwDistance,
  nearestTemplate,
  TEMPLATE_LENGTH,
  toTemplateSeries,
} from "./dtw";
import { extractFeatures } from "./features";
import { DEFAULT_SEGMENT_CONFIG, SegmentDetector } from "./segment";
import type { GestureSample } from "./types";

const DT = 0.04; // 25 Hz

type Shape = (t: number) => Partial<Omit<GestureSample, "t">>;

/** Build samples over [0, duration); gravity on +z unless overridden. */
function synth(durationS: number, shape: Shape, t0 = 0): GestureSample[] {
  const samples: GestureSample[] = [];
  for (let t = 0; t < durationS; t += DT) {
    samples.push({
      t: t0 + t,
      gx: 0,
      gy: 0,
      gz: 0,
      ax: 0,
      ay: 0,
      az: 1,
      ...shape(t),
    });
  }
  return samples;
}

/** Half-sine gyro lobe: net rotation ≈ peak * (2/π) * duration degrees. */
const rotateLobe =
  (peakDps: number, durationS: number): Shape =>
  (t) => ({ gx: peakDps * Math.sin((Math.PI * t) / durationS) });

const waveOscillation =
  (peakDps: number, cycles: number, durationS: number): Shape =>
  (t) => ({ gy: peakDps * Math.sin((2 * Math.PI * cycles * t) / durationS) });

const punchSpike =
  (peakG: number, durationS: number): Shape =>
  (t) => ({
    ax: peakG * Math.sin((Math.PI * t) / durationS),
    gz: 40 * Math.sin((2 * Math.PI * t) / durationS),
  });

describe("extractFeatures", () => {
  test("captures one-directional rotation", () => {
    const f = extractFeatures(synth(1, rotateLobe(300, 1)));
    expect(f.dominantAxis).toBe("x");
    expect(f.netAngle.x).toBeGreaterThan(150);
    expect(f.reversals).toBe(0);
  });

  test("captures oscillation as reversals with small net angle", () => {
    const f = extractFeatures(synth(1.2, waveOscillation(250, 3, 1.2)));
    expect(f.dominantAxis).toBe("y");
    expect(f.reversals).toBeGreaterThanOrEqual(3);
    expect(Math.abs(f.netAngle.y)).toBeLessThan(50);
  });

  test("captures an accel spike", () => {
    const f = extractFeatures(synth(0.5, punchSpike(2.2, 0.5)));
    expect(f.peakAccelDev).toBeGreaterThan(1.2);
  });
});

describe("DTW template matching", () => {
  const rotate = toTemplateSeries(synth(1, rotateLobe(300, 1)));
  const wave = toTemplateSeries(synth(1.2, waveOscillation(250, 3, 1.2)));
  const punch = toTemplateSeries(synth(0.5, punchSpike(2.2, 0.5)));

  test("series has fixed length and 6 channels", () => {
    expect(rotate.length).toBe(TEMPLATE_LENGTH);
    expect(rotate.every((f) => f.length === 6)).toBeTrue();
  });

  test("time/amplitude-warped repeat is closer than a different gesture", () => {
    const rotateWarped = toTemplateSeries(synth(0.7, rotateLobe(220, 0.7)));
    const sameDist = dtwDistance(rotateWarped, rotate);
    expect(sameDist).toBeLessThan(dtwDistance(rotateWarped, wave));
    expect(sameDist).toBeLessThan(dtwDistance(rotateWarped, punch));
    expect(sameDist).toBeLessThan(2); // within the default reject threshold
  });

  test("calibrated threshold separates intra from inter distances", () => {
    const entries = [
      { label: "slide", series: rotate },
      {
        label: "slide",
        series: toTemplateSeries(synth(0.8, rotateLobe(260, 0.8))),
      },
      { label: "allow", series: wave },
      {
        label: "allow",
        series: toTemplateSeries(synth(0.9, waveOscillation(300, 3, 0.9))),
      },
    ];
    const threshold = calibrateRejectDistance(entries);
    for (const a of entries) {
      for (const b of entries) {
        if (a === b) continue;
        const d = dtwDistance(a.series, b.series);
        if (a.label === b.label) expect(d).toBeLessThan(threshold);
        else expect(d).toBeGreaterThan(threshold);
      }
    }
  });

  test("nearestTemplate picks the matching label", () => {
    const templates = [
      { label: "slide", series: rotate },
      { label: "allow", series: wave },
      { label: "idle", series: punch },
    ];
    const query = toTemplateSeries(synth(0.9, waveOscillation(300, 3, 0.9)));
    expect(nearestTemplate(query, templates)?.label).toBe("allow");
    expect(nearestTemplate(query, [])).toBeNull();
  });
});

describe("builtin templates", () => {
  test("are well-formed and cover the gesture set", () => {
    expect(BUILTIN_TEMPLATES.length).toBeGreaterThan(0);
    for (const t of BUILTIN_TEMPLATES) {
      expect(t.series.length).toBe(TEMPLATE_LENGTH);
      expect(t.series.every((f) => f.length === 6)).toBeTrue();
    }
    const labels = new Set(BUILTIN_TEMPLATES.map((t) => t.label));
    expect(labels.has("slide")).toBeTrue();
    expect(labels.has("allow")).toBeTrue();
    expect(BUILTIN_REJECT_DISTANCE).toBeGreaterThan(1);
    expect(BUILTIN_REJECT_DISTANCE).toBeLessThan(2.5);
  });
});

describe("SegmentDetector", () => {
  function feedAll(
    detector: SegmentDetector,
    samples: GestureSample[],
  ): GestureSample[][] {
    const segments: GestureSample[][] = [];
    for (const s of samples) {
      const seg = detector.feed(s);
      if (seg) segments.push(seg);
    }
    return segments;
  }

  function only(segments: GestureSample[][]): GestureSample[] {
    expect(segments.length).toBe(1);
    const seg = segments[0];
    if (!seg) throw new Error("unreachable");
    return seg;
  }

  test("extracts one segment around a motion burst", () => {
    const detector = new SegmentDetector();
    const stream = [
      ...synth(1, () => ({}), 0),
      ...synth(1, rotateLobe(300, 1), 1),
      ...synth(1.5, () => ({}), 2),
    ];
    const seg = only(feedAll(detector, stream));
    const features = extractFeatures(seg);
    expect(features.durationMs).toBeGreaterThan(600);
    expect(features.durationMs).toBeLessThan(2500);
    expect(features.netAngle.x).toBeGreaterThan(150);
  });

  test("triggers on accel-only motion", () => {
    const detector = new SegmentDetector();
    const stream = [
      ...synth(1, () => ({}), 0),
      ...synth(0.5, punchSpike(2.2, 0.5), 1),
      ...synth(1.5, () => ({}), 1.5),
    ];
    const seg = only(feedAll(detector, stream));
    expect(extractFeatures(seg).peakAccelDev).toBeGreaterThan(1.2);
  });

  test("discards bursts shorter than minDurationMs", () => {
    const detector = new SegmentDetector();
    const blip = DEFAULT_SEGMENT_CONFIG.minDurationMs / 1000 / 4;
    const stream = [
      ...synth(1, () => ({}), 0),
      ...synth(blip, () => ({ gx: 300 }), 1),
      ...synth(1.5, () => ({}), 1 + blip),
    ];
    expect(feedAll(detector, stream).length).toBe(0);
  });

  test("stays quiet on idle noise", () => {
    const detector = new SegmentDetector();
    const stream = synth(5, (t) => ({ gx: 15 * Math.sin(t * 20), ay: 0.03 }));
    expect(feedAll(detector, stream).length).toBe(0);
  });

  test("splits repeated gestures separated by pauses into separate segments", () => {
    const detector = new SegmentDetector();
    const stream = [
      ...synth(1, () => ({}), 0),
      ...synth(0.8, rotateLobe(300, 0.8), 1),
      ...synth(0.8, () => ({}), 1.8),
      ...synth(0.8, rotateLobe(300, 0.8), 2.6),
      ...synth(1.5, () => ({}), 3.4),
    ];
    expect(feedAll(detector, stream).length).toBe(2);
  });
});
