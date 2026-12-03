import { describe, expect, it } from 'vitest'
import { deflateRawSync } from 'node:zlib'
import { parseKaiaStorage } from './config.js'
import { kaiaCallId, parseKaiaMeeting, parseKaiaTranscript, parseKaiaZipName, toKaiaCallRow } from './recordings.js'
import { kaiaStorageHost, parseAzureListing, parseS3Listing, signS3Get } from './storage.js'
import { ZipFormatError, readZipDirectory, readZipEntry, type RangeReader } from './zip.js'
import { KAIA_CALL_ID_RX } from '../../../shared/transcriptProvider.js'
import { normalizeKaiaPrefix } from '../../../shared/kaia.js'

// A small zip built by hand: local headers, a directory, an end record.
function buildZip(files: { name: string; data: Buffer; store?: boolean }[]): Buffer {
  const locals: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8')
    const packed = f.store ? f.data : deflateRawSync(f.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x800, 6)
    local.writeUInt16LE(f.store ? 0 : 8, 8)
    local.writeUInt32LE(packed.length, 18)
    local.writeUInt32LE(f.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    locals.push(local, name, packed)
    const c = Buffer.alloc(46)
    c.writeUInt32LE(0x02014b50, 0)
    c.writeUInt16LE(0x800, 8)
    c.writeUInt16LE(f.store ? 0 : 8, 10)
    c.writeUInt32LE(packed.length, 20)
    c.writeUInt32LE(f.data.length, 24)
    c.writeUInt16LE(name.length, 28)
    c.writeUInt32LE(offset, 42)
    central.push(c, name)
    offset += 30 + name.length + packed.length
  }
  const dir = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(dir.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, dir, end])
}

function readerOf(zip: Buffer, log: [number, number][] = []): RangeReader {
  return async (start, end) => { log.push([start, end]); return zip.subarray(start, end + 1) }
}

describe('reading files out of a remote zip', () => {
  const recording = Buffer.alloc(300_000, 7)
  const transcript = Buffer.from('00:00:01 - (1)Dana Lee:\nHello there.\n', 'utf8')
  const meta = Buffer.from(JSON.stringify({ title: 'Acme demo' }), 'utf8')
  const zip = buildZip([
    { name: 'recording.mp4', data: recording, store: true },
    { name: 'transcript.txt', data: transcript },
    { name: 'meeting.json', data: meta, store: true },
  ])

  it('lists the directory and unpacks one file without reading the recording', async () => {
    const log: [number, number][] = []
    const read = readerOf(zip, log)
    const entries = await readZipDirectory(read, zip.length)
    expect(entries.map((e) => e.name)).toEqual(['recording.mp4', 'transcript.txt', 'meeting.json'])
    const txt = await readZipEntry(read, entries[1]!, 1_000_000)
    expect(txt.toString('utf8')).toBe(transcript.toString('utf8'))
    expect((await readZipEntry(read, entries[2]!, 1_000_000)).toString('utf8')).toBe(meta.toString('utf8'))
    // Only the end of the archive and the two small files were read.
    expect(log.reduce((n, [start, end]) => n + end - start + 1, 0)).toBeLessThan(70_000)
    expect(log.every(([start]) => start >= 300_000 - 66_000)).toBe(true)
  })

  it('refuses a file over the limit and a file that is not a zip', async () => {
    const read = readerOf(zip)
    const entries = await readZipDirectory(read, zip.length)
    await expect(readZipEntry(read, entries[0]!, 1000)).rejects.toBeInstanceOf(ZipFormatError)
    const junk = Buffer.alloc(500, 1)
    await expect(readZipDirectory(readerOf(junk), junk.length)).rejects.toBeInstanceOf(ZipFormatError)
  })
})

describe('the export zip and its meeting file', () => {
  it('reads the time and the instance id from the zip name', () => {
    const n = parseKaiaZipName('exports/KAIA-2026-11-30T15:04:05Z+abc123.zip')
    expect(n?.at?.toISOString()).toBe('2026-11-30T15:04:05.000Z')
    expect(n?.instanceId).toBe('abc123')
    expect(parseKaiaZipName('exports/KAIA-2026-11-30T15:04:05-08:00+abc.zip')?.at?.toISOString()).toBe('2026-11-30T23:04:05.000Z')
    expect(parseKaiaZipName('exports/other.zip')).toEqual({ at: null, instanceId: null })
    expect(parseKaiaZipName('exports/readme.txt')).toBeNull()
  })

  it('reads the meeting file in either naming style', () => {
    const m = parseKaiaMeeting({
      title: 'Acme demo', instance_id: 'abc123', startTime: '2026-11-30T15:00:00Z', endTime: '2026-11-30T15:45:00Z',
      participants: [{ name: 'Dana Lee', email: 'Dana@Example.com' }, { name: 'Sam Roe' }, { name: 'dana', email: 'dana@example.com' }, { email: 'not an email' }],
    })
    expect(m).toMatchObject({ title: 'Acme demo', instanceId: 'abc123', durationS: 2700 })
    expect(m?.people).toEqual([{ name: 'Dana Lee', email: 'dana@example.com' }, { name: 'Sam Roe', email: null }])
    expect(parseKaiaMeeting({ meeting_title: 'X', start_time: 1796050800, duration_in_seconds: 60 })).toMatchObject({ title: 'X', durationS: 60 })
    expect(parseKaiaMeeting('nope')).toBeNull()
  })

  it('builds an index row, with the meeting time first', () => {
    const obj = { key: 'exports/KAIA-2026-11-30T15:04:05Z+abc123.zip', size: 1000, lastModified: new Date('2026-12-01T09:00:00Z') }
    const row = toKaiaCallRow(obj, parseKaiaMeeting({ title: 'Acme demo', startTime: '2026-11-30T15:00:00Z', participants: [{ name: 'Dana Lee', email: 'dana@example.com' }] }))
    expect(row?.id).toBe(kaiaCallId(obj.key))
    expect(KAIA_CALL_ID_RX.test(row!.id)).toBe(true)
    expect(row?.startedAt.toISOString()).toBe('2026-11-30T15:00:00.000Z')
    expect(row?.url).toBe('https://web.outreach.io/kaia/record/abc123')
    expect(row?.partyEmails).toEqual(['dana@example.com'])
    expect(row?.sourceRef).toEqual({ key: obj.key, size: 1000 })
    // No meeting file: the time in the name. An id that is not plain is no link.
    expect(toKaiaCallRow(obj, null)?.startedAt.toISOString()).toBe('2026-11-30T15:04:05.000Z')
    expect(toKaiaCallRow({ key: 'KAIA-2026-11-30T15:04:05Z+a b?c.zip', size: 10, lastModified: null }, null)?.url).toBeNull()
  })

  it('turns the transcript text into runs by speaker', () => {
    const out = parseKaiaTranscript([
      '00:00:06 - (2)Mike Goodwin:', 'Hi everyone,', 'thanks for joining.', '',
      '00:00:12 - (2)Mike Goodwin: One more thing.',
      '01:02:03 - (1)Dana Lee:', 'Sure.',
      '00:00:20 - Empty Speaker:',
    ].join('\r\n'))
    expect(out).toEqual([
      { speakerId: 'Mike Goodwin', topic: null, sentences: [{ start: 6000, text: 'Hi everyone, thanks for joining.' }, { start: 12000, text: 'One more thing.' }] },
      { speakerId: 'Dana Lee', topic: null, sentences: [{ start: 3_723_000, text: 'Sure.' }] },
    ])
    expect(parseKaiaTranscript('no speakers here')).toEqual([])
  })
})

describe('the storage settings and requests', () => {
  it('accepts only names the storage services allow', () => {
    expect(parseKaiaStorage({ kind: 's3', bucket: 'acme-kaia', region: 'us-east-1', accessKeyId: 'AKIAABCDEFGHIJKLMNOP', prefix: '/exports//daily' }))
      .toEqual({ kind: 's3', bucket: 'acme-kaia', region: 'us-east-1', accessKeyId: 'AKIAABCDEFGHIJKLMNOP', prefix: 'exports/daily/' })
    expect(parseKaiaStorage({ kind: 's3', bucket: 'evil.example.com/x', region: 'us-east-1', accessKeyId: 'AKIAABCDEFGHIJKLMNOP' })).toBeNull()
    expect(parseKaiaStorage({ kind: 's3', bucket: 'acme', region: 'us-east-1.evil.example', accessKeyId: 'AKIAABCDEFGHIJKLMNOP' })).toBeNull()
    expect(parseKaiaStorage({ kind: 'azure_blob', account: 'acmestore', container: 'kaia-export', prefix: '' }))
      .toEqual({ kind: 'azure_blob', account: 'acmestore', container: 'kaia-export', prefix: '' })
    expect(parseKaiaStorage({ kind: 'azure_blob', account: 'acme.evil', container: 'kaia' })).toBeNull()
    expect(parseKaiaStorage({ kind: 'sftp' })).toBeNull()
    expect(normalizeKaiaPrefix('  ')).toBe('')
  })

  it('builds the host from the checked names', () => {
    expect(kaiaStorageHost({ kind: 's3', bucket: 'acme-kaia', region: 'eu-west-1', prefix: '', accessKeyId: 'AKIAABCDEFGHIJKLMNOP' })).toBe('acme-kaia.s3.eu-west-1.amazonaws.com')
    expect(kaiaStorageHost({ kind: 'azure_blob', account: 'acmestore', container: 'kaia', prefix: '' })).toBe('acmestore.blob.core.windows.net')
  })

  // AWS's own worked example for listing a bucket ("GET Bucket (List
  // Objects)", Signature Version 4 documentation).
  it('signs an S3 request the way AWS documents', () => {
    const signed = signS3Get({
      host: 'examplebucket.s3.amazonaws.com', region: 'us-east-1', path: '/', query: { 'max-keys': '2', prefix: 'J' },
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', now: new Date('2013-05-24T00:00:00Z'),
    })
    expect(signed.canonicalQuery).toBe('max-keys=2&prefix=J')
    expect(signed.headers['x-amz-date']).toBe('20130524T000000Z')
    expect(signed.headers['Authorization']).toBe(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7',
    )
  })

  it('reads a listing page from each service', () => {
    const s3 = parseS3Listing('<ListBucketResult><IsTruncated>true</IsTruncated><Contents><Key>exports/KAIA-1+a&amp;b.zip</Key><LastModified>2026-12-01T09:00:00.000Z</LastModified><Size>1234</Size></Contents><Contents><Key>x</Key><Size>oops</Size></Contents><NextContinuationToken>tok==</NextContinuationToken></ListBucketResult>')
    expect(s3.cursor).toBe('tok==')
    expect(s3.objects).toEqual([{ key: 'exports/KAIA-1+a&b.zip', size: 1234, lastModified: new Date('2026-12-01T09:00:00.000Z') }])
    const az = parseAzureListing('<EnumerationResults><Blobs><Blob><Name>exports/a.zip</Name><Properties><Last-Modified>Tue, 01 Dec 2026 09:00:00 GMT</Last-Modified><Content-Length>99</Content-Length></Properties></Blob></Blobs><NextMarker></NextMarker></EnumerationResults>')
    expect(az.cursor).toBeNull()
    expect(az.objects).toEqual([{ key: 'exports/a.zip', size: 99, lastModified: new Date('2026-12-01T09:00:00.000Z') }])
  })
})
