import { useEffect, useState } from 'react'
import { api } from '../../../lib/api.js'
import type { PlaybookSetupStatus } from '../../../../shared/playbookSetup.js'

/** The Setup Guide's counts (GET /api/playbooks/setup), read again whenever `refreshKey` changes. */
export function usePlaybookSetup(refreshKey?: unknown): { status: PlaybookSetupStatus | null; loading: boolean; failed: boolean } {
  const [status, setStatus] = useState<PlaybookSetupStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let alive = true
    setLoading(true)
    void api.get<PlaybookSetupStatus>('/api/playbooks/setup').then((res) => {
      if (!alive) return
      setStatus(res.data ?? null)
      setFailed(!res.data)
      setLoading(false)
    })
    return () => { alive = false }
  }, [refreshKey])
  return { status, loading, failed }
}
