import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'

/** The team's Distinctions text (Admin → Activity Types), for the Guide and global search. A null team reads nothing. */
export function useGuideDistinctions(teamId: string | null): { distinctions: string | null; loading: boolean } {
  const [state, setState] = useState<{ teamId: string | null; text: string | null }>({ teamId: null, text: null })
  useEffect(() => {
    if (!teamId) return
    let cancelled = false
    api.get<{ guideDistinctions: string | null }>(`/api/teams/${teamId}/guide-distinctions`)
      .then((res) => { if (!cancelled) setState({ teamId, text: res.data?.guideDistinctions?.trim() || null }) })
      .catch(() => { if (!cancelled) setState({ teamId, text: null }) })
    return () => { cancelled = true }
  }, [teamId])
  const loaded = state.teamId === teamId
  return { distinctions: loaded ? state.text : null, loading: !loaded }
}
