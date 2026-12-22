import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.611.0',
  date: '2026-12-22',
  highlights: [
    { category: 'improvement', text: 'Demo Data: people who open the demo with an access link or from your website now see the Admin settings pages, grayed out and view only, with the demo team\'s data.' },
    { category: 'security', text: 'Demo Data: those visitors never see Audit Log, Login History, App Health, Backup & Restore, User Management, Role Management, CRM Sync or Demo Data, and connection details are left out of what they can see.' },
    { category: 'security', text: 'Announcements: demo visitors can read them but no longer post, edit or delete them.' },
  ],
}

export default entry
