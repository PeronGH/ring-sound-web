import { describe, expect, test } from "bun:test";
import { BinaryWriter } from "./binary";
import { crc16Compute } from "./crc";
import { ProtocolError } from "./errors";
import { decodePacket, encodePacket } from "./packet";
import {
  parseGestureEvent,
  parseSensorDataBatch,
  parseSystemInfo,
} from "./parsers";
import { PacketStream } from "./stream";

const enc = (s: string) => new TextEncoder().encode(s);

describe("crc16Compute", () => {
  // Reference values from the device SDK (CRC-16/CCITT-FALSE, init 0xFFFF).
  test("known vectors", () => {
    expect(crc16Compute(enc("123456789"))).toBe(0x29b1);
    expect(crc16Compute(enc("hello"))).toBe(0xd26e);
    expect(crc16Compute(new Uint8Array([0, 1, 2, 3]))).toBe(0xe5f1);
    expect(crc16Compute(new Uint8Array([0xff]))).toBe(0xff00);
  });
});

describe("packet", () => {
  test("encodes an empty-body packet identically to the SDK", () => {
    expect(Buffer.from(encodePacket(0x0101)).toString("hex")).toBe(
      "3f00040101000000000000",
    );
  });

  test("round-trips command and body", () => {
    const body = new Uint8Array([0, 1, 2, 3]);
    const packet = decodePacket(encodePacket(0x0605, body));
    expect(packet.command).toBe(0x0605);
    expect([...packet.body]).toEqual([0, 1, 2, 3]);
  });

  test("rejects bad magic", () => {
    const bytes = encodePacket(0x0101);
    bytes[0] = 0x00;
    expect(() => decodePacket(bytes)).toThrow(ProtocolError);
  });

  test("rejects CRC mismatch", () => {
    const bytes = encodePacket(0x0605, new Uint8Array([1, 2, 3, 4]));
    const dv = new DataView(bytes.buffer);
    const last = bytes.length - 1;
    dv.setUint8(last, dv.getUint8(last) ^ 0xff);
    expect(() => decodePacket(bytes)).toThrow(ProtocolError);
  });

  test("rejects oversized body length", () => {
    const bytes = encodePacket(0x0101);
    new DataView(bytes.buffer).setUint32(5, 6000, false); // > MAX_BODY_LENGTH
    expect(() => decodePacket(bytes)).toThrow(ProtocolError);
  });
});

describe("PacketStream", () => {
  test("reassembles a packet split across chunks", () => {
    const packet = encodePacket(0x0605, new Uint8Array([9, 8, 7, 6]));
    const stream = new PacketStream();
    expect(stream.feed(packet.subarray(0, 5))).toHaveLength(0);
    const out = stream.feed(packet.subarray(5));
    expect(out).toHaveLength(1);
    expect(out[0]?.command).toBe(0x0605);
  });

  test("emits multiple packets from one chunk", () => {
    const a = encodePacket(0x0101);
    const b = encodePacket(0x0102, new Uint8Array([0, 0]));
    const merged = new Uint8Array(a.length + b.length);
    merged.set(a);
    merged.set(b, a.length);
    const out = new PacketStream().feed(merged);
    expect(out.map((p) => p.command)).toEqual([0x0101, 0x0102]);
  });

  test("resyncs after leading garbage", () => {
    const packet = encodePacket(0x0101);
    const noisy = new Uint8Array([0xaa, 0xbb, ...packet]);
    const out = new PacketStream().feed(noisy);
    expect(out).toHaveLength(1);
    expect(out[0]?.command).toBe(0x0101);
  });
});

describe("parsers", () => {
  test("parseSystemInfo decodes fields in order", () => {
    const body = new BinaryWriter()
      .u16(0) // error_code
      .u16(3)
      .string("1.0")
      .u32(1_700_000_000)
      .u32(1000)
      .u32(400)
      .u16(87)
      .u8(1)
      .u16(2)
      .string("SN")
      .u16(3)
      .string("CPU")
      .u16(2)
      .string("RG")
      .build();
    const info = parseSystemInfo(body);
    expect(info.firmwareVersion).toBe("1.0");
    expect(info.batteryPercent).toBe(87);
    expect(info.batteryCharging).toBe(true);
    expect(info.sn).toBe("SN");
    expect(info.model).toBe("RG");
  });

  test("parseSensorDataBatch validates sample size and length", () => {
    const good = new BinaryWriter()
      .u16(0)
      .u32(10) // sequence_start
      .u16(1) // frame_count
      .u16(16) // sample_size
      .u32(1234) // timestamp_ms
      .i16(-1)
      .i16(2)
      .i16(3)
      .i16(-4)
      .i16(5)
      .i16(6)
      .build();
    const batch = parseSensorDataBatch(good);
    expect(batch.sequenceStart).toBe(10);
    expect(batch.samples).toHaveLength(1);
    expect(batch.samples[0]?.accelX).toBe(-1);
    expect(batch.samples[0]?.gyroY).toBe(5);

    const badSize = new BinaryWriter().u16(0).u32(0).u16(0).u16(12).build();
    expect(() => parseSensorDataBatch(badSize)).toThrow(ProtocolError);

    const shortBody = new BinaryWriter()
      .u16(0)
      .u32(0)
      .u16(2)
      .u16(16)
      .u32(1)
      .build();
    expect(() => parseSensorDataBatch(shortBody)).toThrow(ProtocolError);
  });

  test("parseGestureEvent reads timestamp and gesture id", () => {
    const body = new BinaryWriter().u32(5555).u8(3).build();
    const event = parseGestureEvent(body);
    expect(event.timestampMs).toBe(5555);
    expect(event.gestureId).toBe(3);
  });
});
