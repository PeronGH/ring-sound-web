import { describe, expect, test } from "bun:test";
import { classifyGesture } from "./classify";
import { extractFeatures, type GestureFeatures } from "./features";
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

describe("classifyGesture", () => {
  /** Build a feature vector from per-axis swings and a peak gyro rate. */
  function feat(
    swing: { x: number; y: number; z: number },
    peakGyroDps: number,
  ): GestureFeatures {
    const dominantAxis =
      swing.x >= swing.y && swing.x >= swing.z
        ? "x"
        : swing.y >= swing.z
          ? "y"
          : "z";
    return {
      durationMs: 1500,
      netAngle: { x: 0, y: 0, z: 0 },
      totalSwing: swing,
      dominantAxis,
      reversals: 0,
      peakAccelDev: 1,
      peakGyroDps,
    };
  }

  test("X-dominant rotation is allow", () => {
    // Slow multi-rep allow: swing (312,88,97), peak ~981.
    expect(classifyGesture(feat({ x: 312, y: 88, z: 97 }, 981)).gesture).toBe(
      "allow",
    );
    // Single quick allow: small X swing but high rate must still fire.
    expect(classifyGesture(feat({ x: 219, y: 40, z: 37 }, 1168)).gesture).toBe(
      "allow",
    );
  });

  test("transverse rotation is slide", () => {
    // Short single slide: modest swing, high rate.
    expect(classifyGesture(feat({ x: 37, y: 150, z: 148 }, 803)).gesture).toBe(
      "slide",
    );
    expect(
      classifyGesture(feat({ x: 232, y: 1072, z: 1100 }, 1100)).gesture,
    ).toBe("slide");
  });

  test("low-energy noise is rejected as idle (null)", () => {
    // Noisiest real `idle`: swing (186,153,179), peak 457.
    expect(classifyGesture(feat({ x: 186, y: 153, z: 179 }, 457)).gesture).toBe(
      null,
    );
    expect(classifyGesture(feat({ x: 33, y: 21, z: 23 }, 101)).gesture).toBe(
      null,
    );
  });

  test("allow and slide boundaries are mutually exclusive", () => {
    // X fraction alone splits the classes; nothing lands in both.
    for (const peak of [500, 1000, 1600]) {
      const allow = classifyGesture(feat({ x: 900, y: 200, z: 200 }, peak));
      const slide = classifyGesture(feat({ x: 100, y: 900, z: 900 }, peak));
      expect(allow.gesture).toBe("allow");
      expect(slide.gesture).toBe("slide");
    }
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
