import { Router } from 'express'
import { z } from 'zod'
import { loadDemo } from './demoRun.js'
import { logAudit } from '../services/audit/log.js'
import { buildDemoTranscriptView, keepDemoTranscript, removeDemoTranscript } from '../services/demos/transcript.js'
import { DEMO_TRANSCRIPT_KINDS, DEMO_TRANSCRIPT_MAX_CHARS, DEMO_TRANSCRIPT_NAME_MAX, storableTranscript } from '../../shared/demoTranscript.js'

// A demo's call transcript (v1.583.0, src/shared/demoTranscript.ts), mounted
// at /api/demos/:id/transcript behind the Demos switch and the "demos" page key
// (routes/demos.ts). Owner only: anyone else who can open the demo reads
// visible: false and can't change it. A file or pasted text is kept with the
// demo; a provider call is linked to the demo's activity through the activity
// Transcripts routes (/api/gong/activities/:id/calls) and never copied here.
export const demoTranscriptRouter = Router({ mergeParams: true })

const fail = (error: string) => ({ data: null, error, meta: {} })

const keepSchema = z.object({
  kind: z.enum(DEMO_TRANSCRIPT_KINDS),
  fileName: z.string().trim().max(DEMO_TRANSCRIPT_NAME_MAX).nullable().default(null),
  text: z.string().min(1).max(DEMO_TRANSCRIPT_MAX_CHARS),
})

// GET /api/demos/:id/transcript
demoTranscriptRouter.get('/', async (req, res) => {
  const row = await loadDemo(req, res, false)
  if (!row) return
  res.json({ data: await buildDemoTranscriptView(req.user!.id, row), error: null, meta: {} })
})

// PUT /api/demos/:id/transcript { kind, fileName, text } — keep a file or
// pasted text as the demo's transcript, replacing one kept before.
demoTranscriptRouter.put('/', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  const parsed = keepSchema.safeParse(req.body)
  if (!parsed.success) { res.status(400).json(fail('errors.demos.transcript_invalid')); return }
  const kept = storableTranscript(parsed.data.text)
  if ('error' in kept) { res.status(400).json(fail(kept.error === 'too_short' ? 'errors.demo_assessment.too_short' : 'errors.demos.transcript_too_long')); return }
  const fileName = parsed.data.kind === 'upload' ? parsed.data.fileName || null : null
  await keepDemoTranscript(req.user!.id, row.id, { kind: parsed.data.kind, fileName, text: kept.text })
  await logAudit(req, { action: 'demo.transcript.attach', targetType: 'demo', targetId: row.id, meta: { kind: parsed.data.kind, chars: kept.text.length } })
  res.json({ data: await buildDemoTranscriptView(req.user!.id, row), error: null, meta: {} })
})

// DELETE /api/demos/:id/transcript — remove the kept file or paste. Linked
// provider calls are unlinked from the activity's own Transcripts routes.
demoTranscriptRouter.delete('/', async (req, res) => {
  const row = await loadDemo(req, res, true)
  if (!row) return
  if (!(await removeDemoTranscript(row.id))) { res.status(404).json(fail('errors.not_found')); return }
  await logAudit(req, { action: 'demo.transcript.remove', targetType: 'demo', targetId: row.id })
  res.json({ data: await buildDemoTranscriptView(req.user!.id, row), error: null, meta: {} })
})
