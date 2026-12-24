import { describe, expect, it } from "vitest";
import {
  DownloadSpeedTracker,
  formatBytes,
  formatSpeed,
  getConnectionStatus,
  isSlowConnectionInfo,
} from "./network";

describe("network helpers", () => {
  it("classifies connection status across offline, slow, and online states", () => {
    expect(getConnectionStatus(false, false, false)).toBe("offline");
    expect(getConnectionStatus(false, true, true)).toBe("offline");
    expect(getConnectionStatus(true, true, false)).toBe("slow");
    expect(getConnectionStatus(true, false, true)).toBe("slow");
    expect(getConnectionStatus(true, false, false)).toBe("online");
  });

  it("detects slow navigator connection from effectiveType, downlink, or rtt", () => {
    expect(isSlowConnectionInfo(undefined)).toBe(false);
    expect(isSlowConnectionInfo({ effectiveType: "4g", downlink: 10, rtt: 50 })).toBe(false);
    expect(isSlowConnectionInfo({ effectiveType: "4g", downlink: 0, rtt: 0 })).toBe(false);
    expect(isSlowConnectionInfo({ effectiveType: "3g", downlink: 1.5, rtt: 200 })).toBe(true);
    expect(isSlowConnectionInfo({ effectiveType: "2g" })).toBe(true);
    expect(isSlowConnectionInfo({ effectiveType: "4g", downlink: 0.5, rtt: 100 })).toBe(true);
    expect(isSlowConnectionInfo({ effectiveType: "4g", downlink: 5, rtt: 600 })).toBe(true);
  });

  it("formats byte sizes and download speeds", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(46080)).toBe("45 KB");
    expect(formatSpeed(undefined)).toBeUndefined();
    expect(formatSpeed(46080)).toBe("45 KB/s");
    expect(formatSpeed(1572864)).toBe("1.5 MB/s");
  });

  it("tracks slow and fast download speeds and stalled streams", () => {
    const tracker = new DownloadSpeedTracker(1000);
    expect(tracker.tick(2000)).toBeNull();
    expect(tracker.tick(3600)).toEqual({ speedBytesPerSec: undefined, slowConnection: true });

    // First chunk sets streaming baseline at 4000ms
    expect(tracker.record(10 * 1024, 4000)).toBeNull();
    // 45 KB/s over 1 second -> slowConnection = true
    const slowSample = tracker.record(55 * 1024, 5000);
    expect(slowSample?.slowConnection).toBe(true);
    expect(Math.round(slowSample?.speedBytesPerSec ?? 0)).toBe(45 * 1024);

    // Stall for > 2.5s drops speed and marks slow
    const stalled = tracker.tick(7600);
    expect(stalled?.slowConnection).toBe(true);
    expect(stalled?.speedBytesPerSec).toBeLessThan(45 * 1024);

    // Fast burst >= 100 KB/s marks slowConnection = false
    const fastTracker = new DownloadSpeedTracker(0);
    expect(fastTracker.record(50 * 1024, 100)).toBeNull();
    const fastSample = fastTracker.record(550 * 1024, 600);
    expect(fastSample?.slowConnection).toBe(false);
    expect(fastSample?.speedBytesPerSec).toBeGreaterThan(100 * 1024);
  });
});
