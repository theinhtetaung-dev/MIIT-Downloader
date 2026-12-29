import { describe, expect, it } from "vitest";
import { createZip, uniqueZipName } from "./zip";

describe("offline ZIP export", () => {
  it("writes course folders and unmodified file bytes into a valid ZIP layout", async () => {
    const path = "2026-12-29-Lecture-Slides/CSE 3012/လက်ချာ.pdf";
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
    const archive = await createZip([{ path, file: new Blob([bytes]) }]);
    const data = new Uint8Array(await archive.arrayBuffer());
    const view = new DataView(data.buffer);
    const name = new TextEncoder().encode(path);
    const centralOffset = 30 + name.length + bytes.length;

    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint16(6, true)).toBe(0x0800);
    expect(view.getUint32(18, true)).toBe(bytes.length);
    expect(data.slice(30, 30 + name.length)).toEqual(name);
    expect(data.slice(30 + name.length, centralOffset)).toEqual(bytes);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    expect(view.getUint32(centralOffset + 16, true)).toBe(view.getUint32(14, true));
    expect(view.getUint32(centralOffset + 42, true)).toBe(0);
    expect(view.getUint32(data.length - 22, true)).toBe(0x06054b50);
    expect(view.getUint32(data.length - 6, true)).toBe(centralOffset);
  });

  it("keeps duplicate filenames by adding a suffix before the extension", () => {
    const used = new Set<string>();
    expect(uniqueZipName("Lecture.pdf", used)).toBe("Lecture.pdf");
    expect(uniqueZipName("lecture.pdf", used)).toBe("lecture (2).pdf");
    expect(uniqueZipName("Lecture.pdf", used)).toBe("Lecture (3).pdf");
  });
});
