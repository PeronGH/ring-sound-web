import { ByteBuffer, bytesEqual } from "./bytes";
import type { RingSoundClient } from "./client";
import { BinaryReader, BinaryWriter } from "./protocol/binary";
import { Command } from "./protocol/constants";
import {
  ensureSuccess,
  ProtocolError,
  RingTimeoutError,
  TransportError,
} from "./protocol/errors";
import { parseAudioDataFrame, parseAudioFileInfo } from "./protocol/parsers";
import type { AudioDataFrame, AudioFileInfo } from "./protocol/types";

export type ProgressCallback = (received: number, total: number) => void;

const extractBody = (fileIndex: number) =>
  new BinaryWriter().u16(0).u32(fileIndex).build();

// Firmware validates 0x0506 against a 12-byte struct but parses only the first
// 10 bytes, so two trailing padding bytes are required.
const frameRequestBody = (fileIndex: number, frameOffset: number) =>
  new BinaryWriter().u16(0).u32(fileIndex).u32(frameOffset).u16(0).build();

export async function getAudioFileCount(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<number> {
  const packet = await client.request(
    Command.AUDIO_GET_LIST,
    Command.AUDIO_LIST_RESP,
    undefined,
    timeoutMs,
  );
  const reader = new BinaryReader(packet.body);
  ensureSuccess(reader.u16());
  return reader.u32();
}

export async function getAudioFileInfo(
  client: RingSoundClient,
  fileIndex: number,
  timeoutMs?: number,
): Promise<AudioFileInfo> {
  const packet = await client.request(
    Command.AUDIO_START_EXTRACT,
    Command.AUDIO_FILE_INFO_RESP,
    extractBody(fileIndex),
    timeoutMs,
  );
  return parseAudioFileInfo(packet.body);
}

export async function clearAudioFiles(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<void> {
  const packet = await client.request(
    Command.AUDIO_CLEAR_ALL,
    Command.AUDIO_CLEAR_ALL_RESP,
    undefined,
    timeoutMs,
  );
  const reader = new BinaryReader(packet.body);
  ensureSuccess(reader.u16());
}

async function waitAudioFrame(
  client: RingSoundClient,
  fileIndex: number,
  timeoutMs?: number,
): Promise<AudioDataFrame> {
  const timeout = timeoutMs ?? client.commandTimeoutMs;
  const deadline = Date.now() + Math.max(1, timeout);
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw new RingTimeoutError(
        `Timed out waiting for audio frame for fileIndex=${fileIndex}`,
      );
    }
    const packet = await client.waitForCommand(
      Command.AUDIO_DATA_FRAME,
      remaining,
    );
    const frame = parseAudioDataFrame(packet.body);
    if (frame.fileIndex === fileIndex) return frame;
  }
}

const requestRetry = (
  client: RingSoundClient,
  fileIndex: number,
  frameOffset: number,
) =>
  client.sendCommand(
    Command.AUDIO_NEXT_FRAME,
    frameRequestBody(fileIndex, frameOffset),
  );

/**
 * Download a recording. `quick` uses the device-driven push link
 * (0x0509 -> 0x0504 -> 0x0505...); otherwise the caller-paced link.
 */
export async function downloadAudioFile(
  client: RingSoundClient,
  fileIndex: number,
  options: {
    quick?: boolean;
    onProgress?: ProgressCallback;
    timeoutMs?: number;
  } = {},
): Promise<{ info: AudioFileInfo; data: Uint8Array }> {
  const { quick = true, onProgress, timeoutMs } = options;
  return quick
    ? downloadQuick(client, fileIndex, onProgress, timeoutMs)
    : downloadNormal(client, fileIndex, onProgress, timeoutMs);
}

async function downloadQuick(
  client: RingSoundClient,
  fileIndex: number,
  onProgress?: ProgressCallback,
  timeoutMs?: number,
): Promise<{ info: AudioFileInfo; data: Uint8Array }> {
  await client.sendCommand(
    Command.AUDIO_START_EXTRACT_QUICK,
    extractBody(fileIndex),
  );

  const infoPacket = await client.waitForCommand(
    Command.AUDIO_FILE_INFO_RESP,
    timeoutMs,
  );
  const info = parseAudioFileInfo(infoPacket.body);
  if (info.fileIndex !== fileIndex) {
    throw new ProtocolError(
      `Audio metadata index mismatch: expected ${fileIndex}, got ${info.fileIndex}`,
    );
  }

  const received = new ByteBuffer();
  let gapRetries = 0;

  for (;;) {
    let frame: AudioDataFrame;
    try {
      frame = await waitAudioFrame(client, fileIndex, timeoutMs);
    } catch (err) {
      if (!(err instanceof RingTimeoutError)) throw err;
      if (++gapRetries > 3)
        throw new ProtocolError(
          `Audio stream stalled at offset ${received.length}`,
        );
      await requestRetry(client, fileIndex, received.length);
      frame = await waitAudioFrame(client, fileIndex, timeoutMs);
    }

    if (frame.frameOffset > received.length) {
      if (++gapRetries > 3) {
        throw new ProtocolError(
          `Audio frame gap: expected offset ${received.length}, got ${frame.frameOffset}`,
        );
      }
      await requestRetry(client, fileIndex, received.length);
      continue;
    }

    const grew = mergeFrame(received, frame, info.dataSize);
    if (grew) gapRetries = 0;

    onProgress?.(received.length, info.dataSize);
    if (info.dataSize > 0 && received.length >= info.dataSize) break;

    if (frame.isEnd) {
      if (++gapRetries > 3) {
        throw new ProtocolError(
          `Audio stream ended at ${received.length} of ${info.dataSize} bytes`,
        );
      }
      await requestRetry(client, fileIndex, received.length);
    } else if (frame.data.length === 0) {
      throw new ProtocolError(
        `Empty audio frame at offset ${frame.frameOffset} before end`,
      );
    }
  }

  if (info.dataSize > 0) received.truncate(info.dataSize);
  return { info, data: received.toUint8Array() };
}

async function downloadNormal(
  client: RingSoundClient,
  fileIndex: number,
  onProgress?: ProgressCallback,
  timeoutMs?: number,
): Promise<{ info: AudioFileInfo; data: Uint8Array }> {
  const info = await getAudioFileInfo(client, fileIndex, timeoutMs);
  if (info.fileIndex !== fileIndex) {
    throw new ProtocolError(
      `Audio metadata index mismatch: expected ${fileIndex}, got ${info.fileIndex}`,
    );
  }
  const received = new ByteBuffer();

  for (;;) {
    const packet = await client.request(
      Command.AUDIO_NEXT_FRAME,
      Command.AUDIO_DATA_FRAME,
      frameRequestBody(fileIndex, received.length),
      timeoutMs,
    );
    const frame = parseAudioDataFrame(packet.body);
    if (frame.frameOffset > received.length) {
      throw new ProtocolError(
        `Audio frame gap: expected offset ${received.length}, got ${frame.frameOffset}`,
      );
    }
    const grew = mergeFrame(received, frame, info.dataSize);
    onProgress?.(received.length, info.dataSize);
    if (info.dataSize > 0 && received.length >= info.dataSize) break;
    if (frame.isEnd) {
      throw new ProtocolError(
        `Audio stream ended at ${received.length} of ${info.dataSize} bytes`,
      );
    }
    if (!grew)
      throw new ProtocolError(
        `Audio transfer made no progress at offset ${received.length}`,
      );
  }

  await endAudioExtract(client, fileIndex, timeoutMs);
  if (info.dataSize > 0) received.truncate(info.dataSize);
  return { info, data: received.toUint8Array() };
}

async function endAudioExtract(
  client: RingSoundClient,
  fileIndex: number,
  timeoutMs?: number,
): Promise<void> {
  const packet = await client.request(
    Command.AUDIO_END_EXTRACT,
    Command.AUDIO_EXTRACT_DONE,
    extractBody(fileIndex),
    timeoutMs,
  );
  const reader = new BinaryReader(packet.body);
  ensureSuccess(reader.u16());
}

/**
 * Merge a contiguous/overlapping frame into `received`, validating overlaps and
 * clamping to `dataSize`. Returns whether the buffer grew.
 */
function mergeFrame(
  received: ByteBuffer,
  frame: AudioDataFrame,
  dataSize: number,
): boolean {
  const overlap = received.length - frame.frameOffset;
  const overlapSize = Math.min(overlap, frame.data.length);
  if (overlapSize > 0) {
    const existing = received.slice(
      frame.frameOffset,
      frame.frameOffset + overlapSize,
    );
    if (!bytesEqual(existing, frame.data.subarray(0, overlapSize))) {
      throw new ProtocolError(
        `Conflicting audio overlap at offset ${frame.frameOffset}`,
      );
    }
  }
  if (overlap < frame.data.length) {
    let newData = frame.data.subarray(overlap);
    if (dataSize > 0)
      newData = newData.subarray(0, Math.max(0, dataSize - received.length));
    received.append(newData);
    return true;
  }
  return false;
}

/**
 * Receive one recording that the ring pushes as consecutive 0x0505 frames after
 * saving (no preceding 0x0504). Returns the file index and assembled bytes.
 *
 * Must not run concurrently with `downloadAudioFile` — both consume 0x0505.
 */
export async function receiveAutoAudioFile(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<{ fileIndex: number; data: Uint8Array }> {
  if (!client.isConnected)
    throw new TransportError("BLE client is not connected");

  const first = parseAudioDataFrame(
    (await client.waitForCommand(Command.AUDIO_DATA_FRAME, timeoutMs)).body,
  );
  const fileIndex = first.fileIndex;
  const received = new ByteBuffer();
  const pending = new Map<number, AudioDataFrame>();
  const meta: { end: number | null; size: number | null } = {
    end: null,
    size: null,
  };
  let recoveryAttempts = 0;

  const addFrame = (current: AudioDataFrame): boolean => {
    if (current.fileIndex !== fileIndex) {
      throw new ProtocolError(
        `Audio file index mismatch: expected ${fileIndex}, got ${current.fileIndex}`,
      );
    }
    if (meta.size !== null && current.frameOffset > meta.size) {
      throw new ProtocolError(
        `Audio frame offset ${current.frameOffset} exceeds file size ${meta.size}`,
      );
    }

    let frameData = current.data;
    if (meta.size !== null) {
      frameData = frameData.subarray(
        0,
        Math.max(0, meta.size - current.frameOffset),
      );
    }

    const frameEnd = current.frameOffset + frameData.length;
    if (current.isEnd && meta.size === null) {
      if (meta.end !== null && meta.end !== frameEnd) {
        throw new ProtocolError(
          `Conflicting audio end offsets: ${meta.end} and ${frameEnd}`,
        );
      }
      meta.end = frameEnd;
    }

    const previousSize = received.length;
    if (frameEnd <= previousSize) {
      if (
        !bytesEqual(
          received.slice(current.frameOffset, frameEnd),
          frameData.subarray(0, frameData.length),
        )
      ) {
        throw new ProtocolError(
          `Conflicting audio data at offset ${current.frameOffset}`,
        );
      }
      return false;
    }
    if (current.frameOffset <= previousSize) {
      const overlap = previousSize - current.frameOffset;
      if (
        !bytesEqual(
          received.slice(current.frameOffset, previousSize),
          frameData.subarray(0, overlap),
        )
      ) {
        throw new ProtocolError(
          `Conflicting audio overlap at offset ${current.frameOffset}`,
        );
      }
      received.append(frameData.subarray(overlap));
      return received.length > previousSize;
    }

    const existing = pending.get(current.frameOffset);
    if (existing === undefined || existing.data.length < current.data.length) {
      pending.set(current.frameOffset, current);
    }
    return false;
  };

  const appendPending = (): boolean => {
    let grew = false;
    for (;;) {
      if (pending.size === 0) break;
      const offset = Math.min(...pending.keys());
      if (offset > received.length) break;
      const current = pending.get(offset);
      if (!current) break;
      pending.delete(offset);
      if (addFrame(current)) grew = true;
    }
    return grew;
  };

  const ensureRecoveryMetadata = async (): Promise<void> => {
    if (meta.size !== null) return;
    const info = await getAudioFileInfo(client, fileIndex, timeoutMs);
    if (info.fileIndex !== fileIndex) {
      throw new ProtocolError(
        `Audio metadata index mismatch: expected ${fileIndex}, got ${info.fileIndex}`,
      );
    }
    if (info.dataSize <= 0)
      throw new ProtocolError(
        `Audio metadata has invalid dataSize=${info.dataSize}`,
      );
    meta.size = info.dataSize;
    meta.end = meta.size;
    received.truncate(meta.size);
    for (const offset of [...pending.keys()])
      if (offset >= meta.size) pending.delete(offset);
  };

  let frame = first;
  for (;;) {
    let grew = addFrame(frame);
    if (appendPending()) grew = true;
    if (grew) recoveryAttempts = 0;

    if (meta.end !== null && received.length >= meta.end) {
      received.truncate(meta.end);
      return { fileIndex, data: received.toUint8Array() };
    }

    const hasGap =
      pending.size > 0 && Math.min(...pending.keys()) > received.length;
    if (hasGap) {
      if (++recoveryAttempts > 3) {
        throw new ProtocolError(
          `Audio frame gap: unable to recover offset ${received.length}`,
        );
      }
      await ensureRecoveryMetadata();
      if (meta.size !== null && received.length >= meta.size) {
        received.truncate(meta.size);
        return { fileIndex, data: received.toUint8Array() };
      }
      await requestRetry(client, fileIndex, received.length);
    }

    for (;;) {
      try {
        frame = await waitAudioFrame(client, fileIndex, timeoutMs);
        break;
      } catch (err) {
        if (!(err instanceof RingTimeoutError || err instanceof ProtocolError))
          throw err;
        if (++recoveryAttempts > 3) {
          throw new ProtocolError(
            `Audio stream stalled: unable to recover offset ${received.length}`,
          );
        }
        await ensureRecoveryMetadata();
        if (meta.size !== null && received.length >= meta.size) {
          received.truncate(meta.size);
          return { fileIndex, data: received.toUint8Array() };
        }
        await requestRetry(client, fileIndex, received.length);
      }
    }
  }
}
