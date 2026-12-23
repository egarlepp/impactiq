import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.611.2',
  date: '2026-12-23',
  highlights: [
    { category: 'security', text: 'Updated a package used by the MCP server (hono) to clear a low severity security alert' },
  ],
}

export default entry
