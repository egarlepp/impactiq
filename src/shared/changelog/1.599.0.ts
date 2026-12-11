import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.599.0',
  date: '2026-12-10',
  highlights: [
    { category: 'feature', text: 'New dashboard, Playbook Usage (Dashboard → Demos): which use cases your team scripts and shows, and which are never used' },
    { category: 'feature', text: 'Playbook Usage lists the steps presenters skip and the ones that run 50% or more over their planned time, plus the competitors raised in demos' },
    { category: 'improvement', text: 'Playbook Usage is about the content only: it names no one, and Leaders and Team Admins get it by default (Role Management)' },
  ],
}

export default entry
