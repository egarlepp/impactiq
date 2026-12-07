// v1.559.0: the app version is the newest release file in src/shared/changelog/
// (see src/shared/changelogFiles.ts). Only the file names are read here; the
// files themselves load with the changelog popover.
import { newestVersion, versionFromChangelogFile } from '../../shared/changelogFiles.js'

const releaseFiles = Object.keys(import.meta.glob('../../shared/changelog/*.ts'))

export const APP_VERSION = newestVersion(releaseFiles.flatMap((path) => versionFromChangelogFile(path) ?? []))
