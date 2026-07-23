export interface SystemInfo {
  firmwareVersion: string;
  systemTime: number;
  audioStorageTotal: number;
  audioStorageAvailable: number;
  batteryPercent: number;
  batteryCharging: boolean;
  sn: string;
  cpuid: string;
  model: string;
}

export interface AudioFileInfo {
  fileIndex: number;
  recordTime: number;
  dataSize: number;
}

export interface AudioDataFrame {
  fileIndex: number;
  frameOffset: number;
  frameSize: number;
  isEnd: boolean;
  data: Uint8Array;
}

export interface SensorStartInfo {
  sampleRateHz: number;
  accelRangeG: number;
  gyroRangeDps: number;
}

export interface SensorSample {
  timestampMs: number;
  accelX: number;
  accelY: number;
  accelZ: number;
  gyroX: number;
  gyroY: number;
  gyroZ: number;
}

export interface SensorDataBatch {
  sequenceStart: number;
  frameCount: number;
  sampleSize: number;
  samples: SensorSample[];
}

export interface TimestampEvent {
  timestampMs: number;
}

export interface GestureEvent extends TimestampEvent {
  gestureId: number;
}
