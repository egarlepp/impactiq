import { useCallback, useEffect, useRef, useState } from 'react'
import { api } from '../../lib/api.js'
import { copyPageLook, floatingWindowApi, readRunWindowMessage, runChannelName, type RunWindowMessage } from '../../lib/demoRunWindow.js'
import type { DemoRun, DemoRunState } from '../../../shared/demoRun.js'

// The clock and the saving behind the presenter view (DemoRunner.tsx).

/**
 * Seconds spent on each step. `base` is what the server already has; time on
 * the current step builds up from when it was entered and is folded into the
 * totals by `commit`. Nothing builds up while paused.
 */
export function useStepClock(base: Record<string, number>, currentStepId: string | null, paused: boolean) {
  const totals = useRef<Record<string, number>>({ ...base })
  const enteredAt = useRef<number>(Date.now())
  const stepRef = useRef<string | null>(currentStepId)
  const pausedRef = useRef(paused)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])

  /** Folds the time on the current step into the totals and returns a copy to save. */
  const commit = useCallback((): Record<string, number> => {
    const step = stepRef.current
    const t = Date.now()
    if (step && !pausedRef.current) {
      totals.current = { ...totals.current, [step]: (totals.current[step] ?? 0) + Math.round((t - enteredAt.current) / 1000) }
    }
    enteredAt.current = t
    return { ...totals.current }
  }, [])

  // Pausing banks the time so far; resuming counts again from now.
  useEffect(() => {
    if (paused === pausedRef.current) return
    if (paused) commit()
    else enteredAt.current = Date.now()
    pausedRef.current = paused
  }, [paused, commit])

  /** Moves the clock to another step, banking the time on the one left. */
  const switchTo = useCallback((stepId: string | null): Record<string, number> => {
    const snapshot = commit()
    stepRef.current = stepId
    return snapshot
  }, [commit])

  const secondsOn = (stepId: string): number =>
    (totals.current[stepId] ?? 0) + (stepId === stepRef.current && !pausedRef.current ? Math.max(0, Math.round((now - enteredAt.current) / 1000)) : 0)

  /** Moves the clock on now. A floating window calls it from its own timer, since a hidden page's timers slow down. */
  const tick = useCallback(() => setNow(Date.now()), [])

  return { now, commit, switchTo, secondsOn, tick }
}

/** What the presenter view saves; the timeline's events are the server's to write. */
export type RunSavePatch = Partial<Omit<DemoRunState, 'events'>>

export type RunSaveState = 'idle' | 'saving' | 'saved' | 'error'

/**
 * Saves the run's state a moment after the last change, one request at a
 * time, merging what changed meanwhile. A failed save is tried again with the
 * next one, and `flush` sends whatever is waiting now. With `off` (a rehearsal)
 * nothing is ever kept or sent.
 */
export function useRunAutosave(demoId: string, off = false) {
  const pending = useRef<RunSavePatch>({})
  const timer = useRef<number | null>(null)
  const inFlight = useRef<Promise<void> | null>(null)
  const [state, setState] = useState<RunSaveState>('idle')

  const send = useCallback(async (): Promise<void> => {
    if (inFlight.current) await inFlight.current
    const body = pending.current
    if (Object.keys(body).length === 0) return
    pending.current = {}
    setState('saving')
    const request = api.patch<DemoRun>(`/api/demos/${encodeURIComponent(demoId)}/run`, body).then((res) => {
      if (res.data) { setState('saved'); return }
      // Keep what failed under anything newer, and try again shortly.
      pending.current = { ...body, ...pending.current }
      setState('error')
      if (timer.current === null) timer.current = window.setTimeout(() => { timer.current = null; void send() }, 5000)
    })
    inFlight.current = request
    await request
    inFlight.current = null
  }, [demoId])

  const save = useCallback((patch: RunSavePatch, immediate = false) => {
    if (off) return
    pending.current = { ...pending.current, ...patch }
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => { timer.current = null; void send() }, immediate ? 0 : 800)
  }, [off, send])

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null }
    await send()
  }, [send])

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current) }, [])

  return { save, flush, state }
}

/**
 * The line between the page and the presenter view's own window (one channel
 * per demo). `onMessage` is always the latest one given; `post` sends to the
 * other window. Where the browser has no BroadcastChannel nothing is sent,
 * and each window simply presents by itself.
 */
export function useRunChannel(demoId: string, onMessage: (message: RunWindowMessage) => void): (message: RunWindowMessage) => void {
  const channel = useRef<BroadcastChannel | null>(null)
  const handler = useRef(onMessage)
  handler.current = onMessage

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return
    const opened = new BroadcastChannel(runChannelName(demoId))
    opened.onmessage = (e: MessageEvent) => {
      const message = readRunWindowMessage(e.data)
      if (message) handler.current(message)
    }
    channel.current = opened
    return () => { channel.current = null; opened.close() }
  }, [demoId])

  return useCallback((message: RunWindowMessage) => { channel.current?.postMessage({ type: message }) }, [])
}

/**
 * The floating window: a small always-on-top window the browser gives this
 * page (Document Picture-in-Picture). The caller draws into `win.document.body`
 * with a portal. Closed with the page, and by the reader from the window itself.
 */
export function useFloatingWindow(title: string) {
  const [win, setWin] = useState<Window | null>(null)
  const current = useRef<Window | null>(null)
  const supported = floatingWindowApi() !== null

  const close = useCallback(() => {
    current.current?.close()
    current.current = null
    setWin(null)
  }, [])

  /** Must be called from a click: the browser only opens the window on a user's action. False when it refused. */
  const open = useCallback(async (): Promise<boolean> => {
    const pip = floatingWindowApi()
    if (!pip) return false
    try {
      const opened = await pip.requestWindow({ width: 400, height: 560 })
      copyPageLook(document, opened.document)
      opened.document.title = title
      opened.document.body.className = 'bg-gray-100 text-gray-900 dark:bg-gray-900 dark:text-gray-100'
      opened.addEventListener('pagehide', () => { if (current.current === opened) { current.current = null; setWin(null) } })
      current.current = opened
      setWin(opened)
      return true
    } catch {
      return false
    }
  }, [title])

  useEffect(() => () => { current.current?.close() }, [])

  return { supported, win, open, close }
}
