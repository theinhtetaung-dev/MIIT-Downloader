export interface ZipEntry {
  path: string;
  file: Blob;
  modifiedAt?: number;
}

const encoder = new TextEncoder();
const MAX_ZIP32 = 0xffffffff;

function crc32(bytes: Uint8Array, previous: number): number {
  let crc = previous;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return crc;
}

async function checksum(file: Blob): Promise<number> {
  let crc = 0xffffffff;
  for (let offset = 0; offset < file.size; offset += 1024 * 1024) {
    const chunk = new Uint8Array(await file.slice(offset, offset + 1024 * 1024).arrayBuffer());
    crc = crc32(chunk, crc);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(timestamp?: number): { date: number; time: number } {
  const value = new Date(timestamp ?? Date.now());
  const year = Math.min(2107, Math.max(1980, value.getFullYear()));
  return {
    date: ((year - 1980) << 9) | ((value.getMonth() + 1) << 5) | value.getDate(),
    time: (value.getHours() << 11) | (value.getMinutes() << 5) | (value.getSeconds() >> 1),
  };
}

// ZIP uses stored entries so the original lecture files remain byte-for-byte unchanged.
export async function createZip(entries: ZipEntry[], onProgress?: (completed: number) => void): Promise<Blob> {
  if (!entries.length) throw new Error("There are no files to export.");
  if (entries.length > 0xffff) throw new Error("Too many files for one ZIP archive.");

  const parts: BlobPart[] = [];
  const central: ArrayBuffer[] = [];
  let offset = 0;
  let centralSize = 0;

  for (const [index, entry] of entries.entries()) {
    const name = encoder.encode(entry.path);
    if (!name.length || name.length > 0xffff || entry.file.size > MAX_ZIP32) {
      throw new Error(`The file is too large for a ZIP archive: ${entry.path}`);
    }
    const crc = await checksum(entry.file);
    const { date, time } = dosTime(entry.modifiedAt);
    const local = new Uint8Array(30 + name.length);
    const header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(6, 0x0800, true); // UTF-8 names
    header.setUint16(10, time, true);
    header.setUint16(12, date, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, entry.file.size, true);
    header.setUint32(22, entry.file.size, true);
    header.setUint16(26, name.length, true);
    local.set(name, 30);

    const record = new Uint8Array(46 + name.length);
    const directory = new DataView(record.buffer);
    directory.setUint32(0, 0x02014b50, true);
    directory.setUint16(4, 20, true);
    directory.setUint16(6, 20, true);
    directory.setUint16(8, 0x0800, true);
    directory.setUint16(12, time, true);
    directory.setUint16(14, date, true);
    directory.setUint32(16, crc, true);
    directory.setUint32(20, entry.file.size, true);
    directory.setUint32(24, entry.file.size, true);
    directory.setUint16(28, name.length, true);
    directory.setUint32(42, offset, true);
    record.set(name, 46);

    parts.push(local.buffer as ArrayBuffer, entry.file);
    central.push(record.buffer as ArrayBuffer);
    offset += local.length + entry.file.size;
    centralSize += record.length;
    if (offset + centralSize + 22 > MAX_ZIP32) {
      throw new Error("The offline files exceed the 4 GB ZIP size limit.");
    }
    onProgress?.(index + 1);
  }

  const end = new Uint8Array(22);
  const footer = new DataView(end.buffer);
  footer.setUint32(0, 0x06054b50, true);
  footer.setUint16(8, entries.length, true);
  footer.setUint16(10, entries.length, true);
  footer.setUint32(12, centralSize, true);
  footer.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer as ArrayBuffer], { type: "application/zip" });
}

export function uniqueZipName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let candidate = name;
  let suffix = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base} (${suffix++})${extension}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}
