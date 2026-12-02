import { eq } from 'drizzle-orm'
import { db } from '../../db/index.js'
import { docChunks, docPages, docSourceProducts, docSources } from '../../../../drizzle/schema.js'
import { EMPTY_DOC_SYNC_STATS } from '../../../shared/docSources.js'

// Sample Documentation Sources for Demo Data (v1.509.0). Two sources with a few
// invented documentation pages for the generic demo products, so Playbooks →
// Documentation Sources and its search show something without a GitHub
// repository. They are marked is_sample: searchable, never copied from GitHub,
// and removed by that flag (an admin's own sources are never touched). The
// links point at example.com, which is reserved for examples.

const SAMPLE_URL = 'https://example.com/acme-docs'
export const DEMO_DOC_SOURCE_PREFIX = '[Demo] '

interface PageFixture {
  path: string
  title: string
  /** [heading, text] */
  sections: [string, string][]
}

interface SourceFixture {
  name: string
  /** Demo product names without the "[Demo] " prefix, or 'all'. */
  products: string[] | 'all'
  pages: PageFixture[]
}

export const DEMO_DOC_SOURCE_FIXTURES: SourceFixture[] = [
  {
    name: 'Product documentation',
    products: 'all',
    pages: [
      {
        path: 'platform/getting-started.md',
        title: 'Getting started with Core Platform',
        sections: [
          ['Sign in and workspaces', 'Every person signs in with single sign-on. A workspace holds the projects, dashboards and connections for one team. An administrator creates a workspace, invites people by email and picks a role for each: Viewer, Editor or Owner. A person can belong to several workspaces and switch between them from the menu at the top left.'],
          ['Roles and permissions', 'Viewers read dashboards and reports. Editors create and change projects, dashboards and connections. Owners manage members, billing and audit settings. Permissions are checked on the server for every request, so hiding a button never grants or removes access. Custom roles are available on the Enterprise plan.'],
          ['Audit log', 'The audit log records who changed what and when: sign-ins, role changes, connection edits and exports. Entries are kept for 13 months and can be exported as CSV or streamed to a log collector over HTTPS.'],
        ],
      },
      {
        path: 'platform/deployment.md',
        title: 'Deployment options',
        sections: [
          ['Cloud and self-hosted', 'Core Platform runs as a managed cloud service in three regions or self-hosted from a container image. Both run the same release. Self-hosted installs need a Postgres database and outbound HTTPS for license checks, which can be turned off for air-gapped networks with an offline license file.'],
          ['High availability', 'The managed service runs across three availability zones with automatic failover. The published uptime target is 99.9 percent per month. Self-hosted installs reach the same result with two or more replicas behind a load balancer and a managed Postgres with a standby.'],
          ['Upgrades', 'Managed workspaces are upgraded every two weeks with no downtime. Self-hosted releases are published monthly; upgrade by pulling the new image and restarting. Database changes are applied automatically at start and are always backward compatible with the previous release, so a rollback is safe.'],
        ],
      },
      {
        path: 'analytics/dashboards.md',
        title: 'Building dashboards in Analytics',
        sections: [
          ['Charts and filters', 'A dashboard is a grid of charts that share a date range and filters. Add a chart, pick a data set, then choose measures and a breakdown. Filters set at the top apply to every chart; a chart can opt out. Dashboards refresh on open and on a schedule you choose, from every five minutes to daily.'],
          ['Sharing and scheduled reports', 'Share a dashboard with a workspace, a group or one person. A scheduled report emails a PDF or a link every day, week or month. Recipients only see the data their role allows, so one schedule can serve people with different access.'],
          ['Data freshness', 'Each chart shows when its data was last updated. Streaming data sets are usually under a minute behind; warehouse data sets follow the refresh schedule of their connection. A stale chart is marked with a clock icon and a tooltip naming the delayed connection.'],
        ],
      },
      {
        path: 'integrations/connectors.md',
        title: 'Connectors in Integrations Hub',
        sections: [
          ['Available connectors', 'Integrations Hub ships connectors for common databases, data warehouses, ticketing tools, chat tools and file storage. Each connector lists the objects it can read and write. A generic REST connector and a webhook receiver cover systems without a dedicated connector.'],
          ['Authentication and secrets', 'Connectors sign in with OAuth where the other system supports it, otherwise with an API key or a service account. Secrets are encrypted at rest and never shown again after they are saved. Rotating a secret takes effect on the next run without stopping the connection.'],
          ['Rate limits and retries', 'Each connector respects the rate limit of the system it calls and slows down before it is refused. A failed run is retried three times with a growing wait, then marked failed and reported to the workspace owners by email or chat.'],
        ],
      },
    ],
  },
  {
    name: 'Security Add-on guides',
    products: ['Security Add-on'],
    pages: [
      {
        path: 'security/single-sign-on.md',
        title: 'Single sign-on and provisioning',
        sections: [
          ['Supported identity providers', 'Security Add-on supports SAML 2.0 and OpenID Connect with any standards-based identity provider. Multi-factor authentication is enforced by the identity provider. A workspace can require single sign-on for everyone, with one break-glass owner account kept for emergencies.'],
          ['Automatic provisioning', 'With SCIM turned on, people are created, updated and deactivated from the identity provider. Group membership maps to workspace roles. A deactivated person loses access within a few minutes and their sessions and API keys are revoked.'],
        ],
      },
      {
        path: 'security/encryption.md',
        title: 'Encryption and key management',
        sections: [
          ['Data in transit and at rest', 'All traffic uses TLS 1.2 or later. Data at rest is encrypted with AES-256. Backups are encrypted with the same keys and kept for 35 days.'],
          ['Customer-managed keys', 'On the Enterprise plan a customer can bring a key from their own key management service. Revoking the key makes the workspace unreadable within an hour. Key use is written to the audit log.'],
          ['Compliance reports', 'Independent audit reports and a penetration test summary are available under a non-disclosure agreement from the trust page. Data processing terms and a list of sub-processors are published there as well.'],
        ],
      },
    ],
  },
]

/** Removes the sample sources (pages and sections cascade). */
export async function removeDemoDocSources(): Promise<void> {
  await db.delete(docSources).where(eq(docSources.isSample, true))
}

/**
 * Adds the sample sources. `productIdByName` maps a demo product's name without
 * its prefix to its id; a source for products that are not all there is skipped
 * rather than widened to every product.
 */
export async function seedDemoDocSources(opts: { adminUserId: string; productIdByName: ReadonlyMap<string, string>; now?: Date }): Promise<{ sources: number; pages: number }> {
  const now = opts.now ?? new Date()
  const counts = { sources: 0, pages: 0 }
  await removeDemoDocSources()
  for (const fixture of DEMO_DOC_SOURCE_FIXTURES) {
    const productIds = fixture.products === 'all' ? [] : fixture.products.map((n) => opts.productIdByName.get(n)).filter((id): id is string => !!id)
    if (fixture.products !== 'all' && productIds.length !== fixture.products.length) continue
    const [source] = await db.insert(docSources).values({
      name: `${DEMO_DOC_SOURCE_PREFIX}${fixture.name}`,
      location: 'acme/product-docs',
      allProducts: fixture.products === 'all',
      syncIntervalHours: 0,
      isSample: true,
      lastSyncStatus: 'ok',
      lastSyncStartedAt: now,
      lastSyncFinishedAt: now,
      lastSyncStats: { ...EMPTY_DOC_SYNC_STATS, added: fixture.pages.length },
      pageCount: fixture.pages.length,
      updatedBy: opts.adminUserId,
    }).returning({ id: docSources.id })
    if (!source) continue
    counts.sources += 1
    if (productIds.length > 0) await db.insert(docSourceProducts).values(productIds.map((productId) => ({ sourceId: source.id, productId })))
    for (const page of fixture.pages) {
      const [row] = await db.insert(docPages).values({
        sourceId: source.id,
        path: page.path,
        url: `${SAMPLE_URL}/${page.path.replace(/\.md$/, '')}`,
        title: page.title,
        revision: 'sample',
        bytes: page.sections.reduce((sum, [, text]) => sum + text.length, 0),
        fetchedAt: now,
      }).returning({ id: docPages.id })
      if (!row) continue
      counts.pages += 1
      await db.insert(docChunks).values(page.sections.map(([heading, body], position) => ({ pageId: row.id, sourceId: source.id, position, heading, body })))
    }
  }
  return counts
}
