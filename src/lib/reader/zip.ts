interface ZipEntryMeta {
  name: string;
  method: number;
  compressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

export interface ZipArchive {
  names: string[];
  has(name: string): boolean;
  getBytes(name: string): Promise<Uint8Array | undefined>;
  getText(name: string): Promise<string | undefined>;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser does not support ZIP decompression.");
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

export function openZip(buffer: ArrayBuffer): ZipArchive {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder("utf-8");

  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65_557);
  for (let offset = bytes.length - 22; offset >= minOffset; offset--) {
    if (view.getUint32(offset, true) === EOCD_SIGNATURE) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid Office archive (ZIP header not found).");
  }

  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const cdEnd = Math.min(bytes.length, cdOffset + cdSize);

  const entries = new Map<string, ZipEntryMeta>();
  let cursor = cdOffset;
  while (cursor + 46 <= cdEnd) {
    if (view.getUint32(cursor, true) !== CD_SIGNATURE) break;
    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLen));
    entries.set(name, { name, method, compressedSize, localHeaderOffset });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  async function getBytes(name: string): Promise<Uint8Array | undefined> {
    const entry = entries.get(name);
    if (!entry) return undefined;
    const offset = entry.localHeaderOffset;
    if (offset + 30 > bytes.length || view.getUint32(offset, true) !== LOCAL_SIGNATURE) {
      throw new Error(`Corrupted archive entry: ${name}`);
    }
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const dataStart = offset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + entry.compressedSize;
    if (dataEnd > bytes.length) {
      throw new Error(`Truncated archive entry: ${name}`);
    }
    const slice = bytes.subarray(dataStart, dataEnd);
    if (entry.method === 0) return new Uint8Array(slice);
    if (entry.method === 8) return inflateRaw(slice);
    throw new Error(`Unsupported compression method (${entry.method}) for ${name}`);
  }

  return {
    names: [...entries.keys()],
    has: (name: string) => entries.has(name),
    getBytes,
    async getText(name: string) {
      const data = await getBytes(name);
      return data ? decoder.decode(data) : undefined;
    },
  };
}
