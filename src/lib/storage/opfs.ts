import { mimeFromFilename } from "../lms/file";

const rootFolder = "lms-offline-pdfs";

async function root() {
  if (!navigator.storage?.getDirectory) throw new Error("OPFS is not supported by this browser.");
  return (await navigator.storage.getDirectory()).getDirectoryHandle(rootFolder, { create: true });
}
export async function writePdf(key: string, blob: Blob) {
  const directory = await root();
  const handle = await directory.getFileHandle(key, { create: true });
  const writable = await handle.createWritable();
  try { await writable.write(blob); await writable.close(); } catch (error) { await writable.abort(); throw error; }
}
export async function readPdf(key: string) { return (await (await root()).getFileHandle(key)).getFile(); }
export async function readPdfAsFile(key: string, filename: string, mimeType?: string) {
  const file = await readPdf(key);
  const type = mimeType || mimeFromFilename(filename) || file.type || "application/octet-stream";
  return new File([file], filename, { type });
}
export async function savePdfToDownloads(key: string, filename: string, mimeType?: string) {
  const file = await readPdfAsFile(key, filename, mimeType);
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export async function deletePdf(key: string) {
  const directory = await root();
  try { await directory.removeEntry(key); } catch (error) {
    if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
  }
}
export async function storageEstimate() {
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();
  return { usage, quota, persistent: await navigator.storage.persisted() };
}
export async function requestPersistence() { return navigator.storage.persist(); }
