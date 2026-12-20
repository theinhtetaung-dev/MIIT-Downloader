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
