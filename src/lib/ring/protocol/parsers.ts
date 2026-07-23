import { BinaryReader } from "./binary";
import { ensureSuccess, ProtocolError } from "./errors";
import type {
  AudioDataFrame,
  AudioFileInfo,
  GestureEvent,
  SensorDataBatch,
  SensorSample,
  SystemInfo,
  TimestampEvent,
} from "./types";

export function parseSystemInfo(body: Uint8Array): SystemInfo {
  const reader = new BinaryReader(body);
  ensureSuccess(reader.u16());
  return {
    firmwareVersion: reader.stringU16(),
    systemTime: reader.u32(),
    audioStorageTotal: reader.u32(),
    audioStorageAvailable: reader.u32(),
    batteryPercent: reader.u16(),
    batteryCharging: reader.u8() !== 0,
    sn: reader.stringU16(),
    cpuid: reader.stringU16(),
    model: reader.stringU16(),
  };
}

export function parseAudioFileInfo(body: Uint8Array): AudioFileInfo {
  const reader = new BinaryReader(body);
  ensureSuccess(reader.u16());
  const info: AudioFileInfo = {
    fileIndex: reader.u32(),
    recordTime: reader.u32(),
    dataSize: reader.u32(),
  };
  if (reader.remaining) {
    throw new ProtocolError(
      `Unexpected trailing audio file info bytes: ${reader.remaining}`,
    );
  }
  return info;
}

export function parseAudioDataFrame(body: Uint8Array): AudioDataFrame {
  const reader = new BinaryReader(body);
  ensureSuccess(reader.u16());
  const fileIndex = reader.u32();
  const frameOffset = reader.u32();
  const frameSize = reader.u32();
  const isEnd = reader.u8() !== 0;
  if (reader.remaining !== frameSize) {
    throw new ProtocolError(
      `Audio frame size mismatch: declared ${frameSize}, got ${reader.remaining}`,
    );
  }
  // Copy so the frame outlives the transient stream buffer.
  return {
    fileIndex,
    frameOffset,
    frameSize,
    isEnd,
    data: reader.bytes(frameSize).slice(),
  };
}

function readSample(reader: BinaryReader): SensorSample {
  return {
    timestampMs: reader.u32(),
    accelX: reader.i16(),
    accelY: reader.i16(),
    accelZ: reader.i16(),
    gyroX: reader.i16(),
    gyroY: reader.i16(),
    gyroZ: reader.i16(),
  };
}

export function parseSensorDataBatch(body: Uint8Array): SensorDataBatch {
  const reader = new BinaryReader(body);
  ensureSuccess(reader.u16());
  const sequenceStart = reader.u32();
  const frameCount = reader.u16();
  const sampleSize = reader.u16();
  if (sampleSize !== 16) {
    throw new ProtocolError(`Unsupported sensor sample size: ${sampleSize}`);
  }
  const expectedRemaining = frameCount * sampleSize;
  if (reader.remaining !== expectedRemaining) {
    throw new ProtocolError(
      `Sensor batch length mismatch: expected ${expectedRemaining} sample bytes, got ${reader.remaining}`,
    );
  }
  const samples: SensorSample[] = [];
  for (let i = 0; i < frameCount; i++) samples.push(readSample(reader));
  return { sequenceStart, frameCount, sampleSize, samples };
}

function parseTimestampEvent(body: Uint8Array, label: string): TimestampEvent {
  const reader = new BinaryReader(body);
  const event = { timestampMs: reader.u32() };
  if (reader.remaining) {
    throw new ProtocolError(
      `Unexpected trailing ${label} event bytes: ${reader.remaining}`,
    );
  }
  return event;
}

export const parseDoubleTapEvent = (body: Uint8Array): TimestampEvent =>
  parseTimestampEvent(body, "double-tap");

export const parseKeyDoublePressEvent = (body: Uint8Array): TimestampEvent =>
  parseTimestampEvent(body, "key double-press");

export const parseKeySinglePressEvent = (body: Uint8Array): TimestampEvent =>
  parseTimestampEvent(body, "key single-press");

export function parseGestureEvent(body: Uint8Array): GestureEvent {
  const reader = new BinaryReader(body);
  const event = { timestampMs: reader.u32(), gestureId: reader.u8() };
  if (reader.remaining) {
    throw new ProtocolError(
      `Unexpected trailing gesture event bytes: ${reader.remaining}`,
    );
  }
  return event;
}
