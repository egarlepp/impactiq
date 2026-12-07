// v1.559.0: one changelog file per release. Every PR adds its own
// `src/shared/changelog/<version>.ts` (default export: one ChangelogEntry)
// instead of editing shared lines, so PRs from parallel work merge in any order
// without conflicts. The app version is the newest version among those files
// and the frozen archive (`changelog.ts`, every release up to and including
// CHANGELOG_ARCHIVE_LAST). Nothing here touches the file system, so the client
// and the server share it; each side lists the folder its own way
// (`import.meta.glob` on the client, `src/server/lib/appVersion.ts` on the server).

// The newest release in the frozen `changelog.ts` archive. Never changes:
// changelogFiles.test.ts checks it matches the archive's first entry.
export const CHANGELOG_ARCHIVE_LAST = '1.556.0'

// The folder, relative to the repository root (App Updates lists it on GitHub).
export const CHANGELOG_DIR = 'src/shared/changelog'

const CHANGELOG_FILE_RX = /^(\d+\.\d+\.\d+)\.(ts|js)$/

// '1.556.0.ts' (source) or '1.556.0.js' (built) → '1.556.0'. Anything else,
// including the '.d.ts' declarations the server build emits, → null. Takes a
// bare file name or a path ending in one.
export function versionFromChangelogFile(fileName: string): string | null {
  const base = fileName.slice(fileName.lastIndexOf('/') + 1)
  return CHANGELOG_FILE_RX.exec(base)?.[1] ?? null
}

// Dotted numeric version compare (1.331.1 vs 1.332.0). >0 if a is newer, <0 if
// b is newer, 0 if equal. Non-numeric segments compare as 0.
export function compareVersions(a: string, b: string): number {
  const as = a.split('.').map((p) => parseInt(p, 10) || 0)
  const bs = b.split('.').map((p) => parseInt(p, 10) || 0)
  const len = Math.max(as.length, bs.length)
  for (let i = 0; i < len; i++) {
    const diff = (as[i] ?? 0) - (bs[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

// The newest of the given versions, never older than the archive's last.
export function newestVersion(versions: Iterable<string>): string {
  let newest = CHANGELOG_ARCHIVE_LAST
  for (const v of versions) {
    if (compareVersions(v, newest) > 0) newest = v
  }
  return newest
}

// Per-release files plus the archive, newest first. A version present in both
// keeps the per-release file's entry.
export function mergeChangelog<T extends { version: string }>(releaseFiles: readonly T[], archive: readonly T[]): T[] {
  const seen = new Set(releaseFiles.map((e) => e.version))
  return [...releaseFiles, ...archive.filter((e) => !seen.has(e.version))]
    .sort((a, b) => compareVersions(b.version, a.version))
}

// Release versions on another branch (App Updates: the pinned branch) that this
// build doesn't carry, newest first. Set-based on purpose: a release merged
// after a higher-numbered one is still missing here, so it is still reported.
export function missingReleaseVersions(remote: readonly string[], local: readonly string[]): string[] {
  const have = new Set(local)
  return [...new Set(remote)].filter((v) => !have.has(v)).sort((a, b) => compareVersions(b, a))
}
