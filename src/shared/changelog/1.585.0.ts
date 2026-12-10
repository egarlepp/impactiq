import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.585.0',
  date: '2026-12-10',
  highlights: [
    { category: 'improvement', text: 'Demo Data: reviewed sample demos now cover every Disposition (Completed, No-Show, Cancelled) and every Technical Assessment and Sentiment, including one assessment written in on the review, so the Demos dashboard cards all show something' },
    { category: 'improvement', text: 'Demo Data: one teammate\'s demo ended on its own after a long pause, and two upcoming demos show on Orphaned Demos (a deleted activity, a deleted deal and Account)' },
    { category: 'improvement', text: 'Demo Data: upcoming demos carry Quick discovery answers, an added question waiting for approval, Expected Next Steps from Playbooks and a second presenter; a Demo Template keeps a script; without a CRM one demo uses typed company and deal names' },
    { category: 'improvement', text: 'Demo Data: a Cancelled and a Duplicate deal, set on Admin → Sales Stages while Demo Data is in (only stages nobody had set, taken off again on Remove), so Influenced Pipeline, Impacted ACV and Lost show their full split' },
  ],
}

export default entry
