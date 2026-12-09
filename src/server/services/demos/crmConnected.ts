import { isSalesforceConfigured } from '../auth/salesforce.js'
import { getCrmProviderId } from '../crm/providerSetting.js'
import { isHubspotConfigured } from '../hubspot/config.js'

/**
 * v1.578.0: whether the install's CRM connection is saved, the same test Plan a Demo makes on the client
 * (`/auth/salesforce/status` configured, or `/api/crm/me` configured on HubSpot). With a CRM connected a demo's company
 * must be a CRM record; with none, typed names are enough.
 */
export async function isDemoCrmConnected(): Promise<boolean> {
  const provider = await getCrmProviderId()
  if (provider === 'salesforce') return isSalesforceConfigured()
  if (provider === 'hubspot') return isHubspotConfigured().catch(() => false)
  return false
}
