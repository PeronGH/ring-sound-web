import { describe, expect, test } from "bun:test";
import { classifyGesture } from "./classify";
import {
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

describe("extractFeatures + classifyGesture", () => {
  test("single forward lobe classifies as rotate_front", () => {
    const f = extractFeatures(synth(1, rotateLobe(300, 1)));
    expect(f.dominantAxis).toBe("x");
    expect(f.netAngle.x).toBeGreaterThan(150);
    expect(f.reversals).toBe(0);
    expect(classifyGesture(f)).toBe("rotate_front");
  });

  test("single backward lobe classifies as rotate_back", () => {
    const f = extractFeatures(synth(1, rotateLobe(-300, 1)));
    expect(classifyGesture(f)).toBe("rotate_back");
  });

  test("oscillation classifies as wave", () => {
    const f = extractFeatures(synth(1.2, waveOscillation(250, 3, 1.2)));
    expect(f.dominantAxis).toBe("y");
    expect(f.reversals).toBeGreaterThanOrEqual(3);
    expect(Math.abs(f.netAngle.y)).toBeLessThan(50);
    expect(classifyGesture(f)).toBe("wave");
  });

  test("accel spike without rotation classifies as punch", () => {
    const f = extractFeatures(synth(0.5, punchSpike(2.2, 0.5)));
    expect(f.peakAccelDev).toBeGreaterThan(1.2);
    expect(classifyGesture(f)).toBe("punch");
  });

  test("low-level noise classifies as nothing", () => {
    const f = extractFeatures(
      synth(1, (t) => ({ gx: 20 * Math.sin(t * 30), ay: 0.05 })),
    );
    expect(classifyGesture(f)).toBeNull();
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

  test("nearestTemplate picks the matching label", () => {
    const templates = [
      { label: "rotate", series: rotate },
      { label: "wave", series: wave },
      { label: "punch", series: punch },
    ];
    const query = toTemplateSeries(synth(0.9, waveOscillation(300, 3, 0.9)));
    expect(nearestTemplate(query, templates)?.label).toBe("wave");
    expect(nearestTemplate(query, [])).toBeNull();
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
    const durationMs = extractFeatures(seg).durationMs;
    expect(durationMs).toBeGreaterThan(600);
    expect(durationMs).toBeLessThan(2500);
    expect(classifyGesture(extractFeatures(seg))).toBe("rotate_front");
  });

  test("triggers on accel-only motion (punch)", () => {
    const detector = new SegmentDetector();
    const stream = [
      ...synth(1, () => ({}), 0),
      ...synth(0.5, punchSpike(2.2, 0.5), 1),
      ...synth(1.5, () => ({}), 1.5),
    ];
    const seg = only(feedAll(detector, stream));
    expect(classifyGesture(extractFeatures(seg))).toBe("punch");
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
});
