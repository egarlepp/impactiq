// v1.559.0: the running app's version, worked out at startup from the release
// files in src/shared/changelog/ (see src/shared/changelogFiles.ts). There is
// no version to bump by hand: adding `src/shared/changelog/<version>.ts` is
// the release. The server build (tsc) emits those files next to this one's
// output, so the same relative path works under tsx (`.ts`) and in dist (`.js`).
import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { newestVersion, versionFromChangelogFile } from '../../shared/changelogFiles.js'

const CHANGELOG_DIR_URL = new URL('../../shared/changelog/', import.meta.url)

// Versions of every release file this build carries (not the archive).
export function shippedReleaseVersions(): string[] {
  let names: string[]
  try {
    names = readdirSync(fileURLToPath(CHANGELOG_DIR_URL))
  } catch {
    names = [] // no release files yet: the archive's last version applies
  }
  return [...new Set(names.flatMap((name) => versionFromChangelogFile(name) ?? []))]
}

export const APP_VERSION = newestVersion(shippedReleaseVersions())
