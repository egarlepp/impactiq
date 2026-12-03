import { inflateRawSync } from 'node:zlib'

// Reads single files out of a zip that lives somewhere else, with ranged
// reads: the directory at the end of the archive first, then only the bytes
// of the files asked for. A Kaia export zip holds a recording of hundreds of
// megabytes next to a few kilobytes of text, and this never touches the
// recording. Zip64 archives (over 4 GB) are read too.

export type RangeReader = (start: number, end: number) => Promise<Buffer>

export interface ZipEntry {
  name: string
  // 0 = stored, 8 = deflate.
  method: number
  compressedSize: number
  size: number
  localHeaderOffset: number
}

export class ZipFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ZipFormatError'
  }
}

const EOCD_SIG = 0x06054b50
const EOCD64_LOCATOR_SIG = 0x07064b50
const EOCD64_SIG = 0x06064b50
const CENTRAL_SIG = 0x02014b50
const LOCAL_SIG = 0x04034b50
// The end record is 22 bytes plus a comment of at most 65,535, and the zip64
// locator sits 20 bytes before it.
const TAIL_BYTES = 22 + 65_535 + 20
const MAX_DIRECTORY_BYTES = 4 * 1024 * 1024
const MAX_ENTRIES = 10_000

function u64(buf: Buffer, at: number): number {
  const n = buf.readBigUInt64LE(at)
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) throw new ZipFormatError('value too large')
  return Number(n)
}

// The archive's directory. `size` is the archive's length in bytes.
export async function readZipDirectory(read: RangeReader, size: number): Promise<ZipEntry[]> {
  if (!Number.isSafeInteger(size) || size < 22) throw new ZipFormatError('not a zip')
  const tailStart = Math.max(0, size - TAIL_BYTES)
  const tail = await read(tailStart, size - 1)
  let eocd = -1
  for (let i = tail.length - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === EOCD_SIG && i + 22 + tail.readUInt16LE(i + 20) === tail.length) { eocd = i; break }
  }
  if (eocd < 0) throw new ZipFormatError('no end record')
  let count = tail.readUInt16LE(eocd + 10)
  let dirSize = tail.readUInt32LE(eocd + 12)
  let dirOffset = tail.readUInt32LE(eocd + 16)
  if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
    const loc = eocd - 20
    if (loc < 0 || tail.readUInt32LE(loc) !== EOCD64_LOCATOR_SIG) throw new ZipFormatError('no zip64 locator')
    const at = u64(tail, loc + 8)
    if (at + 56 > size) throw new ZipFormatError('bad zip64 record')
    const rec = at >= tailStart ? tail.subarray(at - tailStart, at - tailStart + 56) : await read(at, at + 55)
    if (rec.length < 56 || rec.readUInt32LE(0) !== EOCD64_SIG) throw new ZipFormatError('bad zip64 record')
    count = u64(rec, 32)
    dirSize = u64(rec, 40)
    dirOffset = u64(rec, 48)
  }
  if (count > MAX_ENTRIES || dirSize > MAX_DIRECTORY_BYTES || dirOffset + dirSize > size) throw new ZipFormatError('directory out of bounds')
  if (dirSize === 0) return []
  const dir = dirOffset >= tailStart
    ? tail.subarray(dirOffset - tailStart, dirOffset - tailStart + dirSize)
    : await read(dirOffset, dirOffset + dirSize - 1)

  const entries: ZipEntry[] = []
  let p = 0
  while (p + 46 <= dir.length && entries.length < count) {
    if (dir.readUInt32LE(p) !== CENTRAL_SIG) throw new ZipFormatError('bad directory entry')
    const flags = dir.readUInt16LE(p + 8)
    const method = dir.readUInt16LE(p + 10)
    let compressedSize = dir.readUInt32LE(p + 20)
    let fileSize = dir.readUInt32LE(p + 24)
    const nameLen = dir.readUInt16LE(p + 28)
    const extraLen = dir.readUInt16LE(p + 30)
    const commentLen = dir.readUInt16LE(p + 32)
    let localHeaderOffset = dir.readUInt32LE(p + 42)
    const next = p + 46 + nameLen + extraLen + commentLen
    if (next > dir.length) throw new ZipFormatError('bad directory entry')
    const name = dir.subarray(p + 46, p + 46 + nameLen).toString(flags & 0x800 ? 'utf8' : 'latin1')
    // Zip64 extra field: the sizes and the offset that did not fit, in order.
    let e = p + 46 + nameLen
    const extraEnd = e + extraLen
    while (e + 4 <= extraEnd) {
      const id = dir.readUInt16LE(e)
      const len = dir.readUInt16LE(e + 2)
      if (id === 0x0001) {
        let q = e + 4
        const end = Math.min(q + len, extraEnd)
        if (fileSize === 0xffffffff && q + 8 <= end) { fileSize = u64(dir, q); q += 8 }
        if (compressedSize === 0xffffffff && q + 8 <= end) { compressedSize = u64(dir, q); q += 8 }
        if (localHeaderOffset === 0xffffffff && q + 8 <= end) { localHeaderOffset = u64(dir, q) }
      }
      e += 4 + len
    }
    entries.push({ name, method, compressedSize, size: fileSize, localHeaderOffset })
    p = next
  }
  return entries
}

// One file's content. Refuses a file over `maxBytes`, packed or unpacked.
export async function readZipEntry(read: RangeReader, entry: ZipEntry, maxBytes: number): Promise<Buffer> {
  if (entry.method !== 0 && entry.method !== 8) throw new ZipFormatError('unsupported compression')
  if (entry.compressedSize > maxBytes || entry.size > maxBytes) throw new ZipFormatError('file too large')
  const header = await read(entry.localHeaderOffset, entry.localHeaderOffset + 29)
  if (header.length < 30 || header.readUInt32LE(0) !== LOCAL_SIG) throw new ZipFormatError('bad file header')
  const dataStart = entry.localHeaderOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
  if (entry.compressedSize === 0) return Buffer.alloc(0)
  const packed = await read(dataStart, dataStart + entry.compressedSize - 1)
  if (entry.method === 0) return packed
  try {
    return inflateRawSync(packed, { maxOutputLength: maxBytes })
  } catch {
    throw new ZipFormatError('could not unpack')
  }
}
