// Reads a .zip / .cbz straight from a File or Blob (or any source that reads byte ranges),
// without loading the whole archive into memory: the central directory at the end gives each
// entry's place, and a stored (uncompressed) entry, which is how most comics keep their JPEGs,
// is just a slice of the file. Deflated entries are inflated with the browser's
// DecompressionStream. Handles ZIP64.

const EOCD = 0x06054b50; // end of central directory record
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EOCD = 0x06064b50;
const CENTRAL_HEADER = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const MAX_COMMENT = 0xffff;
const utf8 = new TextDecoder('utf-8');

// The archive is a Blob, or anything with a size and read(start, end) -> Promise<ArrayBuffer>
// (the Android app reads picked files a range at a time through its own server)
const asSource = (archive) => archive instanceof Blob
  ? { size: archive.size, read: (start, end) => archive.slice(start, end).arrayBuffer() }
  : archive;

async function view(source, start, end) {
  return new DataView(await source.read(start, end));
}

/**
 * The archive's entries, in the order the central directory lists them.
 * @param {Blob | { size: number, read: (start: number, end: number) => Promise<ArrayBuffer> }} archive
 * @returns {Promise<{ name: string, method: number, compressedSize: number, size: number,
 *   offset: number, encrypted: boolean, directory: boolean }[]>} offset: of the entry's local header
 */
export async function zipEntries(archive) {
  const source = asSource(archive);
  // The end record is in the last 22 bytes, unless the archive has a comment after it
  const tailStart = Math.max(0, source.size - 22 - MAX_COMMENT);
  const tail = await view(source, tailStart, source.size);
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD) { end = i; break; }
  }
  if (end < 0) throw new Error('Not a zip archive');

  let count = tail.getUint16(end + 10, true);
  let dirSize = tail.getUint32(end + 12, true);
  let dirOffset = tail.getUint32(end + 16, true);
  const locator = end - 20;
  if ((count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) &&
      locator >= 0 && tail.getUint32(locator, true) === ZIP64_LOCATOR) {
    const recordOffset = Number(tail.getBigUint64(locator + 8, true));
    const record = await view(source, recordOffset, recordOffset + 56);
    if (record.getUint32(0, true) !== ZIP64_EOCD) throw new Error('Damaged zip archive');
    count = Number(record.getBigUint64(32, true));
    dirSize = Number(record.getBigUint64(40, true));
    dirOffset = Number(record.getBigUint64(48, true));
  }

  const dir = await view(source, dirOffset, dirOffset + dirSize);
  const entries = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= dir.byteLength; n++) {
    if (dir.getUint32(p, true) !== CENTRAL_HEADER) break;
    const flags = dir.getUint16(p + 8, true);
    const method = dir.getUint16(p + 10, true);
    let compressedSize = dir.getUint32(p + 20, true);
    let size = dir.getUint32(p + 24, true);
    const nameLength = dir.getUint16(p + 28, true);
    const extraLength = dir.getUint16(p + 30, true);
    const commentLength = dir.getUint16(p + 32, true);
    let offset = dir.getUint32(p + 42, true);
    const name = utf8.decode(new Uint8Array(dir.buffer, p + 46, nameLength));

    // ZIP64 extra field: 64-bit values for the fields that were set to 0xFFFFFFFF, in this order
    const extraEnd = p + 46 + nameLength + extraLength;
    for (let e = p + 46 + nameLength; e + 4 <= extraEnd;) {
      const id = dir.getUint16(e, true);
      const length = dir.getUint16(e + 2, true);
      if (id === 0x0001) {
        let q = e + 4;
        if (size === 0xffffffff) { size = Number(dir.getBigUint64(q, true)); q += 8; }
        if (compressedSize === 0xffffffff) { compressedSize = Number(dir.getBigUint64(q, true)); q += 8; }
        if (offset === 0xffffffff) { offset = Number(dir.getBigUint64(q, true)); }
      }
      e += 4 + length;
    }

    entries.push({
      name, method, compressedSize, size, offset,
      encrypted: (flags & 1) !== 0,
      directory: name.endsWith('/'),
    });
    p = extraEnd + commentLength;
  }
  return entries;
}

/** An entry's contents as a Blob of the given MIME type */
export async function zipEntryBlob(blob, entry, type = '') {
  // The data starts after the local header, whose name and extra field can differ in length
  // from the central directory's
  const header = await view(asSource(blob), entry.offset, entry.offset + 30);
  if (header.getUint32(0, true) !== LOCAL_HEADER) throw new Error(`Damaged zip entry: ${entry.name}`);
  const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const data = blob.slice(start, start + entry.compressedSize, type);
  if (entry.method === 0) return data; // stored
  if (entry.method === 8) { // deflated
    const inflated = await new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    return inflated.slice(0, inflated.size, type);
  }
  throw new Error(`Unsupported compression (method ${entry.method}): ${entry.name}`);
}
