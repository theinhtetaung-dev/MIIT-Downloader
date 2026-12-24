export const SLOW_DOWNLOAD_SPEED_BYTES = 100 * 1024;
export const SLOW_DOWNLINK_MBPS = 1;
export const SLOW_RTT_MS = 500;
export const STALL_THRESHOLD_MS = 2500;
const SPEED_WINDOW_MS = 2000;
const MIN_SPEED_SAMPLE_MS = 250;
const SPEED_EMIT_INTERVAL_MS = 350;

export type ConnectionStatus = "online" | "slow" | "offline";

export interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

export interface SpeedSampleResult {
  speedBytesPerSec?: number;
  slowConnection: boolean;
}

export function getNavigatorConnection(): NetworkInformationLike | undefined {
  if (typeof navigator === "undefined") {
    return undefined;
  }
  return (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
}

export function isSlowConnectionInfo(connection?: NetworkInformationLike | null): boolean {
  if (!connection) {
    return false;
  }
  if (
    connection.effectiveType === "slow-2g" ||
    connection.effectiveType === "2g" ||
    connection.effectiveType === "3g"
  ) {
    return true;
  }
  if (typeof connection.downlink === "number" && connection.downlink > 0 && connection.downlink < SLOW_DOWNLINK_MBPS) {
    return true;
  }
  if (typeof connection.rtt === "number" && connection.rtt >= SLOW_RTT_MS) {
    return true;
  }
  return false;
}

export function getConnectionStatus(
  online: boolean,
  slowNavigator: boolean,
  slowDownload = false
): ConnectionStatus {
  if (!online) {
    return "offline";
  }
  if (slowNavigator || slowDownload) {
    return "slow";
  }
  return "online";
}

export function formatBytes(value: number): string {
  if (!value || value < 1 || !Number.isFinite(value)) {
    return "0 B";
  }
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1);
  return `${(value / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

export function formatSpeed(bytesPerSec?: number): string | undefined {
  if (bytesPerSec === undefined || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) {
    return undefined;
  }
  return `${formatBytes(Math.round(bytesPerSec))}/s`;
}

export class DownloadSpeedTracker {
  private fetchStartedAt: number;
  private streamingStarted = false;
  private lastChunkAt: number;
  private lastBytes = 0;
  private lastEmitAt = 0;
  private samples: { at: number; bytes: number }[] = [];

  constructor(now = Date.now()) {
    this.fetchStartedAt = now;
    this.lastChunkAt = now;
  }

  record(bytes: number, now = Date.now()): SpeedSampleResult | null {
    if (!this.streamingStarted) {
      this.streamingStarted = true;
      this.lastChunkAt = now;
      this.lastBytes = bytes;
      this.samples = [{ at: now, bytes }];
      return null;
    }

    this.lastChunkAt = now;
    this.lastBytes = bytes;
    this.samples.push({ at: now, bytes });
    this.pruneSamples(now);

    const dt = now - this.samples[0].at;
    if (dt < MIN_SPEED_SAMPLE_MS || now - this.lastEmitAt < SPEED_EMIT_INTERVAL_MS) {
      return null;
    }

    this.lastEmitAt = now;
    const db = Math.max(0, bytes - this.samples[0].bytes);
    const speedBytesPerSec = (db / dt) * 1000;
    return {
      speedBytesPerSec,
      slowConnection: speedBytesPerSec < SLOW_DOWNLOAD_SPEED_BYTES,
    };
  }

  tick(now = Date.now()): SpeedSampleResult | null {
    if (!this.streamingStarted) {
      if (now - this.fetchStartedAt >= STALL_THRESHOLD_MS) {
        return { speedBytesPerSec: undefined, slowConnection: true };
      }
      return null;
    }

    if (now - this.lastChunkAt < 1200) {
      return null;
    }

    this.samples.push({ at: now, bytes: this.lastBytes });
    this.pruneSamples(now);
    const dt = now - this.samples[0].at;
    const db = Math.max(0, this.lastBytes - this.samples[0].bytes);
    const speedBytesPerSec = dt > 0 ? (db / dt) * 1000 : 0;
    this.lastEmitAt = now;
    return {
      speedBytesPerSec,
      slowConnection:
        speedBytesPerSec < SLOW_DOWNLOAD_SPEED_BYTES || now - this.lastChunkAt >= STALL_THRESHOLD_MS,
    };
  }

  private pruneSamples(now: number) {
    while (this.samples.length > 2 && now - this.samples[1].at > SPEED_WINDOW_MS) {
      this.samples.shift();
    }
  }
}
