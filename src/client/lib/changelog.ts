// v1.559.0: What's new reads the per-release files in src/shared/changelog/
// and the frozen archive (src/shared/changelog.ts), newest first. Lazy-loaded
// by the version chip (nav.tsx), so none of it ships in the main bundle.
import { CHANGELOG as ARCHIVE, type ChangelogEntry } from '../../shared/changelog.js'
import { mergeChangelog } from '../../shared/changelogFiles.js'

const releaseFiles = import.meta.glob<ChangelogEntry>('../../shared/changelog/*.ts', { eager: true, import: 'default' })

export const CHANGELOG: ChangelogEntry[] = mergeChangelog(Object.values(releaseFiles), ARCHIVE)
