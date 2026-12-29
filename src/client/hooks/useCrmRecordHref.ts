import { useCurrentUser } from './useCurrentUser.js'
import { useCrmProvider, useCrmRecordLinkBase } from '../store/crmProvider.js'
import { HUBSPOT_OBJECT_TYPE_IDS } from '../../shared/hubspot.js'

/** Where an Opportunity (Deal) or Account (Company) opens in the active CRM; null when the CRM's address isn't known. */
export function useCrmRecordHref(record: { type: 'Opportunity' | 'Account'; id: string } | null): string | null {
  const { user } = useCurrentUser()
  const provider = useCrmProvider()
  const hubspotBase = useCrmRecordLinkBase()
  if (!record) return null
  const id = encodeURIComponent(record.id)
  if (provider === 'hubspot') return hubspotBase ? `${hubspotBase}/${record.type === 'Opportunity' ? HUBSPOT_OBJECT_TYPE_IDS.deals : HUBSPOT_OBJECT_TYPE_IDS.companies}/${id}` : null
  if (provider !== 'salesforce' || !user?.sfInstanceUrl) return null
  return `${user.sfInstanceUrl.replace(/\/$/, '')}/lightning/r/${record.type}/${id}/view`
}
