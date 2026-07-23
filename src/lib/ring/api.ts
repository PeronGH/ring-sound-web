import type { RingSoundClient } from "./client";
import { BinaryReader, BinaryWriter } from "./protocol/binary";
import { Command } from "./protocol/constants";
import { ensureSuccess } from "./protocol/errors";
import {
  parseDoubleTapEvent,
  parseGestureEvent,
  parseKeyDoublePressEvent,
  parseKeySinglePressEvent,
  parseSensorDataBatch,
  parseSystemInfo,
} from "./protocol/parsers";
import type {
  GestureEvent,
  SensorDataBatch,
  SensorStartInfo,
  SystemInfo,
  TimestampEvent,
} from "./protocol/types";

export async function getSystemInfo(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<SystemInfo> {
  const packet = await client.request(
    Command.SYSTEM_GET_INFO,
    Command.SYSTEM_INFO_RESP,
    undefined,
    timeoutMs,
  );
  return parseSystemInfo(packet.body);
}

async function sendTimeResponse(
  client: RingSoundClient,
  requestTime: number,
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const body = new BinaryWriter().u32(requestTime).u32(now).u32(now).build();
  await client.sendCommand(Command.TIME_RESPONSE, body);
}

/** Auto-reply to device time-sync requests (0x0401 -> 0x0402) for the connection. */
export function enableTimeSync(client: RingSoundClient): void {
  client.addPacketHandler(Command.TIME_REQUEST, (packet) => {
    void sendTimeResponse(client, new BinaryReader(packet.body).u32());
  });
}

/**
 * Enable 0x0605 BLE reports. The ring must already be in gesture mode; in
 * recording mode it replies DEVICE_BUSY (surfaced as DeviceError, code 2).
 */
export async function startSensorReport(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<SensorStartInfo> {
  const packet = await client.request(
    Command.SENSOR_START_REPORT,
    Command.SENSOR_START_REPORT_RESP,
    undefined,
    timeoutMs,
  );
  const reader = new BinaryReader(packet.body);
  ensureSuccess(reader.u16());
  return {
    sampleRateHz: reader.u16(),
    accelRangeG: reader.u16(),
    gyroRangeDps: reader.u16(),
  };
}

export async function stopSensorReport(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<void> {
  const packet = await client.request(
    Command.SENSOR_STOP_REPORT,
    Command.SENSOR_STOP_REPORT_RESP,
    undefined,
    timeoutMs,
  );
  ensureSuccess(new BinaryReader(packet.body).u16());
}

export async function waitSensorData(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<SensorDataBatch> {
  const packet = await client.waitForCommand(
    Command.SENSOR_DATA_FRAME,
    timeoutMs,
  );
  return parseSensorDataBatch(packet.body);
}

export async function waitDoubleTapEvent(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<TimestampEvent> {
  return parseDoubleTapEvent(
    (await client.waitForCommand(Command.EVENT_DOUBLE_TAP, timeoutMs)).body,
  );
}

export async function waitGestureEvent(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<GestureEvent> {
  return parseGestureEvent(
    (await client.waitForCommand(Command.EVENT_GESTURE, timeoutMs)).body,
  );
}

export async function waitKeyDoublePressEvent(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<TimestampEvent> {
  return parseKeyDoublePressEvent(
    (await client.waitForCommand(Command.EVENT_KEY_DOUBLE_PRESS, timeoutMs))
      .body,
  );
}

export async function waitKeySinglePressEvent(
  client: RingSoundClient,
  timeoutMs?: number,
): Promise<TimestampEvent> {
  return parseKeySinglePressEvent(
    (await client.waitForCommand(Command.EVENT_KEY_SINGLE_PRESS, timeoutMs))
      .body,
  );
}
