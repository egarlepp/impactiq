import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.608.0',
  date: '2026-12-21',
  highlights: [
    { category: 'feature', text: 'Demo Data: give each person their own access link to sign in as the demo leader, with no password or authenticator code. Links expire, can be revoked (which signs that person out), and Login History shows who signed in.' },
    { category: 'security', text: 'Signed in with an access link, nobody can change the demo leader\'s password or MFA, create API keys, or see or end the other people\'s sessions.' },
    { category: 'security', text: 'Demo Data accounts never use the AI Assistant, so a shared demo login can\'t run up AI costs. My Notes shows its AI actions grayed out for them.' },
  ],
}

export default entry
