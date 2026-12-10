import type { ChangelogEntry } from '../changelog.js'

const entry: ChangelogEntry = {
  version: '1.583.0',
  date: '2026-12-10',
  highlights: [
    { category: 'feature', text: 'Attach a demo’s call transcript once, from a new card beside the demo: link the call from your transcript provider, upload a .txt/.vtt/.srt file, or paste it. After a completed demo with nothing attached the card reminds you' },
    { category: 'improvement', text: 'Coaching and wrap-up’s From Transcript now read the attached transcript, so there is nothing to paste or upload each time' },
    { category: 'feature', text: 'Uploaded and pasted transcripts are kept with the demo; linked provider calls stay links and are never copied in' },
    { category: 'improvement', text: 'App Health shows how much space demo transcripts use and warns past a size you set in Demo Settings (1 GB by default)' },
  ],
}

export default entry
