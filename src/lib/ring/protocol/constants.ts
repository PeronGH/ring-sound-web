// Nordic UART Service — the ring exposes the protocol over NUS.
// Web Bluetooth requires lowercase 128-bit UUIDs.
export const NUS_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e";
export const NUS_TX_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"; // ring -> host (notify)
export const NUS_RX_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"; // host -> ring (write)

// SDK write strategy: fixed 20-byte chunks, last chunk is the remainder.
export const NUS_WRITE_CHUNK_SIZE = 20;

export const HEADER_MAGIC = 0x3f;
export const PROTOCOL_VERSION = 4;
export const HEADER_SIZE = 11;
export const MAX_BODY_LENGTH = 5120;

export const DEFAULT_COMMAND_TIMEOUT_MS = 10_000;

export const ErrorCode = {
  SUCCESS: 0,
  UNKNOWN: 1,
  DEVICE_BUSY: 2,
  FILE_NOT_EXIST: 3,
  CMD_GROUP_NOT_EXIST: 4,
  CMD_NOT_EXIST: 5,
  TIMEOUT: 6,
  PARAM_INVALID: 7,
  COMMUNICATION: 8,
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const ERROR_MESSAGES: Record<number, string> = {
  [ErrorCode.SUCCESS]: "success",
  [ErrorCode.UNKNOWN]: "unknown error",
  [ErrorCode.DEVICE_BUSY]: "device busy",
  [ErrorCode.FILE_NOT_EXIST]: "file not exist",
  [ErrorCode.CMD_GROUP_NOT_EXIST]: "command group not exist",
  [ErrorCode.CMD_NOT_EXIST]: "command not exist",
  [ErrorCode.TIMEOUT]: "operation timeout",
  [ErrorCode.PARAM_INVALID]: "invalid parameter",
  [ErrorCode.COMMUNICATION]: "communication error",
};

export const Command = {
  SYSTEM_GET_INFO: 0x0101,
  SYSTEM_INFO_RESP: 0x0102,

  LOG_GET_STORAGE: 0x0301,
  LOG_STORAGE_RESP: 0x0302,
  LOG_GET: 0x0303,
  LOG_RESP: 0x0304,

  TIME_REQUEST: 0x0401,
  TIME_RESPONSE: 0x0402,

  AUDIO_GET_LIST: 0x0501,
  AUDIO_LIST_RESP: 0x0502,
  AUDIO_START_EXTRACT: 0x0503,
  AUDIO_FILE_INFO_RESP: 0x0504,
  AUDIO_DATA_FRAME: 0x0505,
  AUDIO_NEXT_FRAME: 0x0506,
  AUDIO_END_EXTRACT: 0x0507,
  AUDIO_EXTRACT_DONE: 0x0508,
  AUDIO_START_EXTRACT_QUICK: 0x0509,
  AUDIO_CLEAR_ALL: 0x050b,
  AUDIO_CLEAR_ALL_RESP: 0x050c,

  SENSOR_START_REPORT: 0x0601,
  SENSOR_START_REPORT_RESP: 0x0602,
  SENSOR_STOP_REPORT: 0x0603,
  SENSOR_STOP_REPORT_RESP: 0x0604,
  SENSOR_DATA_FRAME: 0x0605,

  EVENT_DOUBLE_TAP: 0x0701,
  EVENT_GESTURE: 0x0702,
  EVENT_KEY_DOUBLE_PRESS: 0x0703,
  EVENT_KEY_SINGLE_PRESS: 0x0704,
} as const;
export type Command = (typeof Command)[keyof typeof Command];

export const GestureId = {
  IDLE: 0,
  ROTATE_BACK: 1,
  ROTATE_FRONT: 2,
  WAVE: 3,
} as const;
export type GestureId = (typeof GestureId)[keyof typeof GestureId];

const GESTURE_NAMES: Record<number, string> = {
  [GestureId.IDLE]: "idle",
  [GestureId.ROTATE_BACK]: "rotate_back",
  [GestureId.ROTATE_FRONT]: "rotate_front",
  [GestureId.WAVE]: "wave",
};

export function sensorGestureName(gestureId: number): string {
  return GESTURE_NAMES[gestureId] ?? `unknown(${gestureId})`;
}
