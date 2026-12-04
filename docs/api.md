# ImpactIQ API Reference

This document is the integration contract for external orchestration engines (n8n, Zapier, internal scripts, future automations) and any consumer that talks to ImpactIQ over HTTP.

The endpoint tables at the bottom of this file are **generated**: re-run `node scripts/gen-api-routes.mjs --write` after every route change. It reads every route file under `src/server/routes/`, subfolders included, and rewrites the block under `## Endpoint inventory`.

---

## Auth model

Every API call is authenticated by a **session cookie** issued by one of:

- `POST /auth/login` — local password credentials.
- `GET /auth/callback` — Okta OIDC callback (sets the cookie after a successful federation flow).

Send the cookie on every `/api/*` call (`credentials: 'same-origin'` if you're using `fetch`). The cookie is HTTP-only, secure when served over HTTPS, and tied to a server-side JWT-style session payload.

There is **no API-key auth model today**. Orchestration tools that can't keep a cookie jar need to perform `POST /auth/login` first and re-use the `Set-Cookie` header.

### Role enforcement

Three trust tiers, checked server-side on every protected route:

| Tier | Middleware | Description |
|------|------------|-------------|
| Session | `requireAuth` | Any logged-in user. |
| Team role | `requireRole('leader' \| 'admin' \| ...)` | Membership in the targeted team with the named role. |
| App admin | `requireAppAdmin` | The `users.is_app_admin` flag — bypasses team scoping entirely. |

The client mirrors this in `src/client/hooks/useCurrentUser.ts` via the `permissions` map returned by `GET /auth/me`.

## Response envelope

**Every** endpoint returns:

```json
{ "data": <T> | null, "error": <string> | null, "meta": <object> }
```

- `data` carries the resource (or `null` on error).
- `error` is `null` on success, or an **i18n key** (`errors.team_id_required`, `errors.salesforce.not_connected`, …) the client will localize, or — for legacy routes still being migrated — a free-text English string.
- `meta` carries pagination, range echoes, or sync diagnostics. Always an object, never `null`.

### Error key format

Error keys live under the `errors.*` namespace in `src/client/i18n/locales/en/translation.json`. A consumer that wants its own localization layer can read the EN file directly. Errors with interpolation arrive as `errors.foo|key=value|other=value2` — split on `|`, the first segment is the key, the rest are interpolation params.

Common error keys:

| Key | Meaning |
|-----|---------|
| `errors.unauthorized` | Session missing or expired |
| `errors.forbidden` | Authenticated but lacks the required role |
| `errors.not_found` | Resource doesn't exist |
| `errors.validation.team_id_required` | `teamId` query param missing |
| `errors.validation.field_required` | A required body field is missing |
| `errors.database.insert_failed` | DB write returned no rows (rare) |

Full inventory in [`errors.*`](../src/client/i18n/locales/en/translation.json).

## Conventions

- **UUIDs everywhere** for resource IDs. Activity IDs, user IDs, team IDs all v4 UUIDs.
- **ISO 8601** timestamps with `Z` suffix. Activity `startDatetime`, `endDatetime`, all `createdAt` / `updatedAt`.
- **`teamId` accepts the literal `'all'`** on dashboard endpoints when the caller has `canSeeAllTeams=true` — the server unions across every accessible team.
- **Soft delete via `is_archived`** on `activities`. There is no DELETE; clients call `PATCH /api/activities/:id` with `{ isArchived: true }` to retire a record.
- **No rate limits today.** Self-throttle to ≤ 5 req/sec per consumer. Aggressive batches against `/api/admin/*` can starve the request loop.

## Orchestration-friendly endpoints

These six are the safe surface for automation — idempotent inputs, structured outputs, no UI side effects:

### `POST /api/activities` — log a new activity

Request body:

```json
{
  "teamId": "uuid",
  "title": "string (≤ 200 chars)",
  "activityTypeId": "uuid",
  "status": "draft | submitted",
  "startDatetime": "2026-06-30T13:00:00Z",
  "endDatetime":   "2026-06-30T14:00:00Z",
  "effortHours": 1.0,
  "notes": "optional string",
  "outlookEventId": "optional — used for de-duplication when present",
  "crmWhatId": "optional — Salesforce Opportunity or Account Id",
  "crmWhatType": "Opportunity | Account",
  "crmWhatName": "optional display name"
}
```

Response: `{ data: { id, status, crmSyncStatus, createdAt }, error: null, meta: {} }`. The activity is queued for async Salesforce write-back if `status === 'submitted'` and `crmWhatId` is set; poll the same record's `crmSyncStatus` to track that. The endpoint is idempotent on `outlookEventId` — same Outlook event will not double-log.

### `GET /api/dashboards/*` — read-only analytics

30+ read-only dashboards today (CLAUDE.md §13 has the full, current list by group — Capacity/Activity/Accounts/Health/Products/Revenue/Manager/Infrastructure/Coverage/History — new ones ship often, so treat any count here as a snapshot). Each accepts `?teamId=<uuid>|all&weeks=<integer>` and returns aggregated rows. No mutation, safe to poll. A representative sample (see the `dashboards.ts` table in the generated inventory below for the complete, always-current list of every route):

- `heatmap` — contributor × week effort matrix with capacity color buckets.
- `breakdown` — effort hours per activity type, optionally filtered by `userId`.
- `burn` — Account/Opportunity time concentration ranking.
- `capacity-trend` — team total vs capacity per week.
- `this-week-capacity` — current-week per-contributor bar chart.
- `plan-vs-actual` — logged vs (count × typical-duration) per type.
- `compliance` — % of contributors logging weekly + non-loggers.
- `lag` — average days between activity end and creation.
- `mix` — per-contributor activity type mix.
- `concentration` — distribution across SF Accounts/Opps.
- `wow` — week-over-week delta.

### `GET /api/teams` — list accessible teams

Returns every team the requesting user is a member of, plus `canSeeAllTeams` if the user has the flag. Use this to discover valid `teamId` values before calling scoped endpoints.

### CRM search: `/api/salesforce/search/*` or `/api/crm/search/*`

The install runs one CRM (Salesforce, HubSpot, or none; see `docs/crm.md`). Call `GET /api/crm/provider` first to learn which.

- **Salesforce**: `GET /api/salesforce/search/opportunities` and `/accounts` (also `/contacts`, `/leads`, `/campaigns`). Pass `?q=<term>`. Returns up to 20 SF records. Filtered server-side by the contributor's SF user id when the **Open Search** toggle is off (the default). The whole `/api/salesforce/*` router answers 409 `errors.crm.provider_mismatch` when Salesforce isn't the active CRM.
- **HubSpot** (and any future CRM): the CRM-neutral `GET /api/crm/search/{opportunities,accounts,contacts,leads,campaigns}`, plus `/api/crm/preview/:type/:id`, tickets, Projects, Assigned SE and attendee routes. Results keep ImpactIQ's field names (a Deal comes back as an Opportunity, a Company as an Account). 401 `errors.crm.not_connected` when the CRM connection is missing; Leads and Campaigns answer 403 when switched off or not offered by the portal.

### `POST /api/ai/classify` — single-call activity type suggestion

Request: `{ teamId, subject, body? }`. Returns `{ activityTypeId, activityTypeName, confidence, source: 'keyword' | 'ai' | 'none' }`. Stateless — safe to call from automations that want to pre-label an incoming meeting.

### `GET /api/notifications` — list current in-app notifications

Returns up to 50 most recent notifications for the calling user across all their teams. Use `?since=<iso>` to poll for new ones.

## OAuth callbacks are NOT integration points

`/auth/okta`, `/auth/salesforce`, `/auth/microsoft`, `/auth/callback`, `/auth/salesforce/callback`, `/auth/microsoft/callback` exist for **interactive** sign-in / authorization only. They set session cookies, redirect to `/`, and consume one-time HMAC state tokens. Do not call them from server-side code.

## Versioning

The API is **unversioned**. Breaking changes will be communicated via the CHANGELOG in the repo and called out in the PR description that introduces them. Consumers should pin to a known-good commit if stability matters.

## Endpoint inventory

> The tables below are auto-generated from `src/server/routes/` (subfolders included) and `src/server/index.ts`. Re-run `node scripts/gen-api-routes.mjs --write` after route changes. The Auth column names the strongest check in front of a route: `app-admin`, `admin`, `role: …`, `dashboard: …`, `playbooks`, `setup-token`, `api-key`, `signed` (a signed webhook), `session`, or `public`. Finer rules inside a handler (team scope, ownership) are not shown.

<!-- BEGIN AUTOGEN -->

Total endpoints: **714**. Source: `node scripts/gen-api-routes.mjs --write`.

## `index.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/health` | public |
| GET | `/public/theme-logo/:themeId/:variant.png` | public |
| GET | `/ready` | public |

## `routes/activities.ts` (18 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/activities` | session |
| POST | `/api/activities` | session |
| DELETE | `/api/activities/:id` | session |
| GET | `/api/activities/:id` | session |
| PATCH | `/api/activities/:id` | session |
| POST | `/api/activities/:id/resync` | session |
| GET | `/api/activities/:id/sync-audit` | session |
| GET | `/api/activities/account-drill` | session |
| GET | `/api/activities/by-sf` | session |
| GET | `/api/activities/eval-fields` | session |
| POST | `/api/activities/import` | session |
| GET | `/api/activities/month-heatmap` | session |
| DELETE | `/api/activities/outlook-deleted` | session |
| GET | `/api/activities/outlook-deleted` | session |
| POST | `/api/activities/outlook-deleted/keep` | session |
| POST | `/api/activities/relink-opportunity` | role: leader,admin |
| GET | `/api/activities/search` | session |
| GET | `/api/activities/sf-extras/:typeId` | session |

## `routes/activityLogApi.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/v1/activities/log` | api-key |
| GET | `/api/v1/activities/subtypes` | api-key |

## `routes/admin.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/fiscal-year` | admin |
| GET | `/api/admin/maintenance-window` | admin |

## `routes/admin/activityTypes.ts` (22 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/activity-types` | app-admin |
| POST | `/api/admin/activity-types` | app-admin |
| DELETE | `/api/admin/activity-types/:typeId` | app-admin |
| PATCH | `/api/admin/activity-types/:typeId` | app-admin |
| GET | `/api/admin/teams/:teamId/activity-types` | admin |
| POST | `/api/admin/teams/:teamId/activity-types` | admin |
| DELETE | `/api/admin/teams/:teamId/activity-types/:typeId` | admin |
| PATCH | `/api/admin/teams/:teamId/activity-types/:typeId` | admin |
| GET | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras` | admin |
| POST | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras` | admin |
| DELETE | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras/:extraId` | admin |
| PATCH | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras/:extraId` | admin |
| GET | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes` | admin |
| POST | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes` | admin |
| DELETE | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes/:subtypeId` | admin |
| PATCH | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes/:subtypeId` | admin |
| GET | `/api/admin/teams/:teamId/activity-types/export` | admin |
| POST | `/api/admin/teams/:teamId/activity-types/import/apply` | admin |
| POST | `/api/admin/teams/:teamId/activity-types/import/preview` | admin |
| PATCH | `/api/admin/teams/:teamId/guide-distinctions` | admin |
| POST | `/api/admin/teams/:teamId/seed-guide-content` | admin |
| PATCH | `/api/admin/teams/:teamId/subtypes-enabled` | admin |

## `routes/admin/aiAssessments.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/admin/teams/:teamId/ai-assessment-assignments` | admin |
| DELETE | `/api/admin/teams/:teamId/ai-assessment-assignments/:assignmentId` | admin |
| GET | `/api/admin/teams/:teamId/ai-assessments` | admin |
| POST | `/api/admin/teams/:teamId/ai-assessments` | admin |
| DELETE | `/api/admin/teams/:teamId/ai-assessments/:assessmentId` | admin |
| PATCH | `/api/admin/teams/:teamId/ai-assessments/:assessmentId` | admin |

## `routes/admin/aiNotes.ts` (7 endpoints)

| Method | Path | Auth |
|--------|------|------|
| PUT | `/api/admin/teams/:teamId/ai-note-profile-default` | admin |
| GET | `/api/admin/teams/:teamId/ai-note-profiles` | admin |
| POST | `/api/admin/teams/:teamId/ai-note-profiles` | admin |
| DELETE | `/api/admin/teams/:teamId/ai-note-profiles/:profileId` | admin |
| PUT | `/api/admin/teams/:teamId/ai-note-profiles/:profileId` | admin |
| GET | `/api/admin/teams/:teamId/ai-notes` | admin |
| PUT | `/api/admin/teams/:teamId/ai-notes` | admin |

## `routes/admin/alignment.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/sales-team-alignment/roster` | admin |
| POST | `/api/admin/salesforce/sync-users` | app-admin |
| GET | `/api/admin/sf-users` | admin |
| GET | `/api/admin/users/:userId/sf-alignment` | admin |
| PUT | `/api/admin/users/:userId/sf-alignment` | admin |

## `routes/admin/calendars.ts` (16 endpoints)

| Method | Path | Auth |
|--------|------|------|
| DELETE | `/api/admin/demo-data` | app-admin |
| POST | `/api/admin/demo-data/generate` | app-admin |
| POST | `/api/admin/demo-data/reseed` | app-admin |
| GET | `/api/admin/demo-data/status` | app-admin |
| GET | `/api/admin/holiday-calendars` | app-admin |
| POST | `/api/admin/holiday-calendars` | app-admin |
| DELETE | `/api/admin/holiday-calendars/:id` | app-admin |
| GET | `/api/admin/holiday-calendars/:id/dates` | app-admin |
| POST | `/api/admin/holiday-calendars/:id/dates` | app-admin |
| DELETE | `/api/admin/holiday-calendars/:id/dates/:dateId` | app-admin |
| POST | `/api/admin/holiday-calendars/:id/refresh` | app-admin |
| GET | `/api/admin/holiday-calendars/assignments` | app-admin |
| PUT | `/api/admin/holiday-calendars/assignments/:userId` | app-admin |
| POST | `/api/admin/holiday-calendars/refresh` | app-admin |
| GET | `/api/admin/teams/:teamId/holiday-calendars` | app-admin |
| PUT | `/api/admin/teams/:teamId/holiday-calendars` | app-admin |

## `routes/admin/capacityCost.ts` (24 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/capacity-groups` | app-admin |
| POST | `/api/admin/capacity-groups` | app-admin |
| DELETE | `/api/admin/capacity-groups/:groupId` | app-admin |
| PATCH | `/api/admin/capacity-groups/:groupId` | app-admin |
| DELETE | `/api/admin/capacity-groups/:groupId/teams/:teamId` | app-admin |
| POST | `/api/admin/capacity-groups/:groupId/teams/:teamId` | app-admin |
| GET | `/api/admin/capacity-user-overrides` | app-admin |
| POST | `/api/admin/capacity-user-overrides` | app-admin |
| DELETE | `/api/admin/capacity-user-overrides/:id` | app-admin |
| PATCH | `/api/admin/capacity-user-overrides/:id` | app-admin |
| GET | `/api/admin/capacity/effective` | app-admin |
| GET | `/api/admin/cost-groups` | app-admin |
| POST | `/api/admin/cost-groups` | app-admin |
| DELETE | `/api/admin/cost-groups/:groupId` | app-admin |
| PATCH | `/api/admin/cost-groups/:groupId` | app-admin |
| DELETE | `/api/admin/cost-groups/:groupId/teams/:teamId` | app-admin |
| POST | `/api/admin/cost-groups/:groupId/teams/:teamId` | app-admin |
| GET | `/api/admin/cost-user-overrides` | app-admin |
| POST | `/api/admin/cost-user-overrides` | app-admin |
| DELETE | `/api/admin/cost-user-overrides/:id` | app-admin |
| PATCH | `/api/admin/cost-user-overrides/:id` | app-admin |
| GET | `/api/admin/cost/effective` | app-admin |
| GET | `/api/admin/fx-rates` | app-admin |
| POST | `/api/admin/fx-rates/refresh` | app-admin |

## `routes/admin/catalog.ts` (10 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/activity-templates` | app-admin |
| POST | `/api/admin/activity-templates` | app-admin |
| DELETE | `/api/admin/activity-templates/:id` | app-admin |
| PATCH | `/api/admin/activity-templates/:id` | app-admin |
| POST | `/api/admin/activity-templates/:id/clone` | app-admin |
| PATCH | `/api/admin/fiscal-year` | app-admin |
| GET | `/api/admin/products` | admin |
| POST | `/api/admin/products` | app-admin |
| DELETE | `/api/admin/products/:id` | app-admin |
| PATCH | `/api/admin/products/:id` | app-admin |

## `routes/admin/crmMetadata.ts` (8 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/integrations/status` | app-admin |
| GET | `/api/admin/sf/departments` | app-admin |
| GET | `/api/admin/sf/fields` | app-admin |
| GET | `/api/admin/sf/objects` | app-admin |
| GET | `/api/admin/sf/picklist-values` | app-admin |
| GET | `/api/admin/sf/users` | app-admin |
| GET | `/api/admin/users/:userId/sf-details` | app-admin |
| GET | `/api/admin/users/by-sf/:crmUserId` | app-admin |

## `routes/admin/demos.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/demos/settings` | app-admin |
| PUT | `/api/admin/demos/settings` | app-admin |

## `routes/admin/eventWebhooks.ts` (8 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/event-webhooks` | admin |
| POST | `/api/admin/event-webhooks` | admin |
| DELETE | `/api/admin/event-webhooks/:id` | admin |
| PATCH | `/api/admin/event-webhooks/:id` | admin |
| POST | `/api/admin/event-webhooks/:id/rotate-secret` | admin |
| POST | `/api/admin/event-webhooks/:id/test` | admin |
| GET | `/api/admin/event-webhooks/deliveries/:id` | admin |
| POST | `/api/admin/event-webhooks/retry` | admin |

## `routes/admin/fieldMappings.ts` (10 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/sf-field-mappings` | app-admin |
| GET | `/api/admin/teams/:teamId/sf-field-mappings` | app-admin |
| POST | `/api/admin/teams/:teamId/sf-field-mappings` | app-admin |
| DELETE | `/api/admin/teams/:teamId/sf-field-mappings/:mappingId` | app-admin |
| PATCH | `/api/admin/teams/:teamId/sf-field-mappings/:mappingId` | app-admin |
| GET | `/api/admin/teams/:teamId/sf-field-mappings/export` | app-admin |
| POST | `/api/admin/teams/:teamId/sf-field-mappings/import/apply` | app-admin |
| POST | `/api/admin/teams/:teamId/sf-field-mappings/import/preview` | app-admin |
| GET | `/api/admin/teams/:teamId/sf-field-mappings/sample` | app-admin |
| POST | `/api/admin/teams/:teamId/sf-field-mappings/validate` | app-admin |

## `routes/admin/flightDeck.ts` (9 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/teams/:teamId/flight-deck-items` | admin |
| POST | `/api/admin/teams/:teamId/flight-deck-items` | admin |
| DELETE | `/api/admin/teams/:teamId/flight-deck-items/:itemId` | admin |
| PATCH | `/api/admin/teams/:teamId/flight-deck-items/:itemId` | admin |
| GET | `/api/admin/teams/:teamId/flight-deck-items/:itemId/translations` | admin |
| DELETE | `/api/admin/teams/:teamId/flight-deck-items/:itemId/translations/:locale` | admin |
| PUT | `/api/admin/teams/:teamId/flight-deck-items/:itemId/translations/:locale` | admin |
| PATCH | `/api/admin/teams/:teamId/flight-deck-items/reorder` | admin |
| POST | `/api/admin/teams/:teamId/flight-deck-items/seed-defaults` | admin |

## `routes/admin/historicalImport.ts` (12 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/admin/historical-import/exclusions` | app-admin |
| DELETE | `/api/admin/historical-import/exclusions/:kind/:crmUserId` | app-admin |
| PATCH | `/api/admin/historical-import/exclusions/:kind/:crmUserId` | app-admin |
| GET | `/api/admin/historical-import/exclusions/:kind/:crmUserId/preview` | app-admin |
| POST | `/api/admin/historical-import/exclusions/:kind/:crmUserId/purge` | app-admin |
| POST | `/api/admin/historical-import/pause` | app-admin |
| POST | `/api/admin/historical-import/relink` | app-admin |
| POST | `/api/admin/historical-import/reset` | app-admin |
| POST | `/api/admin/historical-import/resume` | app-admin |
| PUT | `/api/admin/historical-import/settings` | app-admin |
| POST | `/api/admin/historical-import/start` | app-admin |
| GET | `/api/admin/historical-import/status` | app-admin |

## `routes/admin/integrations.ts` (95 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/admin/activities/import` | admin |
| GET | `/api/admin/email-rules` | app-admin |
| PATCH | `/api/admin/email-rules/:key` | app-admin |
| POST | `/api/admin/email-rules/:key/preview` | app-admin |
| POST | `/api/admin/email-rules/:key/send-test` | app-admin |
| GET | `/api/admin/hubspot/project-objects` | admin |
| GET | `/api/admin/hubspot/properties` | admin |
| GET | `/api/admin/integrations/config` | app-admin |
| DELETE | `/api/admin/integrations/config/azure_sso` | app-admin |
| PUT | `/api/admin/integrations/config/azure_sso` | app-admin |
| DELETE | `/api/admin/integrations/config/microsoft` | app-admin |
| PUT | `/api/admin/integrations/config/microsoft` | app-admin |
| DELETE | `/api/admin/integrations/config/okta` | app-admin |
| PUT | `/api/admin/integrations/config/okta` | app-admin |
| DELETE | `/api/admin/integrations/config/salesforce` | app-admin |
| PUT | `/api/admin/integrations/config/salesforce` | app-admin |
| DELETE | `/api/admin/integrations/config/smtp` | app-admin |
| PUT | `/api/admin/integrations/config/smtp` | app-admin |
| DELETE | `/api/admin/integrations/criteriaiq` | app-admin |
| GET | `/api/admin/integrations/criteriaiq` | app-admin |
| PUT | `/api/admin/integrations/criteriaiq` | app-admin |
| DELETE | `/api/admin/integrations/criteriaiq/live-refresh` | app-admin |
| POST | `/api/admin/integrations/criteriaiq/live-refresh` | app-admin |
| GET | `/api/admin/integrations/criteriaiq/lookup` | app-admin |
| POST | `/api/admin/integrations/criteriaiq/test` | app-admin |
| GET | `/api/admin/integrations/crm-features` | app-admin |
| PUT | `/api/admin/integrations/crm-features` | app-admin |
| GET | `/api/admin/integrations/crm-provider` | app-admin |
| PUT | `/api/admin/integrations/crm-provider` | app-admin |
| POST | `/api/admin/integrations/email/send-test` | app-admin |
| GET | `/api/admin/integrations/evaluation-source` | app-admin |
| PUT | `/api/admin/integrations/evaluation-source` | app-admin |
| DELETE | `/api/admin/integrations/gong` | app-admin |
| GET | `/api/admin/integrations/gong` | app-admin |
| PUT | `/api/admin/integrations/gong` | app-admin |
| POST | `/api/admin/integrations/gong/index-calls` | app-admin |
| PUT | `/api/admin/integrations/gong/linking` | app-admin |
| POST | `/api/admin/integrations/gong/sync-users` | app-admin |
| POST | `/api/admin/integrations/gong/test` | app-admin |
| GET | `/api/admin/integrations/gong/transcript-access` | app-admin |
| PUT | `/api/admin/integrations/gong/transcript-access/:teamId` | app-admin |
| PUT | `/api/admin/integrations/gong/user-links/:userId` | app-admin |
| GET | `/api/admin/integrations/gong/users` | app-admin |
| GET | `/api/admin/integrations/gong/workspaces` | app-admin |
| DELETE | `/api/admin/integrations/granola` | app-admin |
| GET | `/api/admin/integrations/granola` | app-admin |
| PUT | `/api/admin/integrations/granola` | app-admin |
| POST | `/api/admin/integrations/granola/test` | app-admin |
| DELETE | `/api/admin/integrations/hubspot` | app-admin |
| GET | `/api/admin/integrations/hubspot` | app-admin |
| PUT | `/api/admin/integrations/hubspot` | app-admin |
| GET | `/api/admin/integrations/hubspot/deal-edit` | app-admin |
| PUT | `/api/admin/integrations/hubspot/deal-edit` | app-admin |
| POST | `/api/admin/integrations/hubspot/sync-owners` | app-admin |
| POST | `/api/admin/integrations/hubspot/test` | app-admin |
| DELETE | `/api/admin/integrations/kaia` | app-admin |
| GET | `/api/admin/integrations/kaia` | app-admin |
| PUT | `/api/admin/integrations/kaia` | app-admin |
| POST | `/api/admin/integrations/kaia/test` | app-admin |
| GET | `/api/admin/integrations/login-logo` | app-admin |
| PUT | `/api/admin/integrations/login-logo` | app-admin |
| GET | `/api/admin/integrations/okta-allow-unverified-email` | app-admin |
| PUT | `/api/admin/integrations/okta-allow-unverified-email` | app-admin |
| GET | `/api/admin/integrations/outlook-app-only` | app-admin |
| PUT | `/api/admin/integrations/outlook-app-only` | app-admin |
| GET | `/api/admin/integrations/outlook-sync` | app-admin |
| PUT | `/api/admin/integrations/outlook-sync` | app-admin |
| GET | `/api/admin/integrations/public-base-url` | app-admin |
| PUT | `/api/admin/integrations/public-base-url` | app-admin |
| GET | `/api/admin/integrations/sf-internal-domains` | app-admin |
| PUT | `/api/admin/integrations/sf-internal-domains` | app-admin |
| DELETE | `/api/admin/integrations/slack` | app-admin |
| GET | `/api/admin/integrations/slack` | app-admin |
| PUT | `/api/admin/integrations/slack` | app-admin |
| POST | `/api/admin/integrations/slack/sync-users` | app-admin |
| GET | `/api/admin/integrations/support-email` | app-admin |
| PUT | `/api/admin/integrations/support-email` | app-admin |
| GET | `/api/admin/integrations/teams-transcripts` | app-admin |
| PUT | `/api/admin/integrations/teams-transcripts` | app-admin |
| POST | `/api/admin/integrations/test/admin-salesforce` | app-admin |
| POST | `/api/admin/integrations/test/microsoft` | app-admin |
| POST | `/api/admin/integrations/test/okta` | app-admin |
| POST | `/api/admin/integrations/test/salesforce` | app-admin |
| POST | `/api/admin/integrations/test/smtp` | app-admin |
| GET | `/api/admin/integrations/transcripts` | app-admin |
| PUT | `/api/admin/integrations/transcripts` | app-admin |
| DELETE | `/api/admin/maintenance-window` | app-admin |
| PUT | `/api/admin/maintenance-window` | app-admin |
| GET | `/api/admin/rate-limit` | app-admin |
| PUT | `/api/admin/rate-limit` | app-admin |
| POST | `/api/admin/updates/check-now` | app-admin |
| DELETE | `/api/admin/updates/settings` | app-admin |
| GET | `/api/admin/updates/settings` | app-admin |
| PUT | `/api/admin/updates/settings` | app-admin |
| GET | `/api/admin/updates/status` | app-admin |

## `routes/admin/monitoring.ts` (13 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/admin/activities/:id/retry-sync` | app-admin |
| POST | `/api/admin/activities/retry-sync-batch` | app-admin |
| GET | `/api/admin/activity-health` | app-admin |
| PATCH | `/api/admin/activity-health/:id` | app-admin |
| GET | `/api/admin/audit` | app-admin |
| GET | `/api/admin/audit/summary` | app-admin |
| GET | `/api/admin/login-history` | app-admin |
| POST | `/api/admin/note-pushes/:id/retry` | app-admin |
| GET | `/api/admin/nudge-history` | admin |
| DELETE | `/api/admin/sessions/:id` | app-admin |
| GET | `/api/admin/sync-history` | app-admin |
| GET | `/api/admin/sync-issues` | app-admin |
| POST | `/api/admin/sync-issues/:source/:id/resolve` | app-admin |

## `routes/admin/productsImport.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/products/criteriaiq-import` | app-admin |
| POST | `/api/admin/products/criteriaiq-import` | app-admin |
| GET | `/api/admin/products/criteriaiq-import/status` | app-admin |

## `routes/admin/rules.ts` (18 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/teams/:teamId/attach-rate-fields` | admin |
| POST | `/api/admin/teams/:teamId/attach-rate-fields` | admin |
| DELETE | `/api/admin/teams/:teamId/attach-rate-fields/:fieldId` | admin |
| PATCH | `/api/admin/teams/:teamId/attach-rate-fields/:fieldId` | admin |
| GET | `/api/admin/teams/:teamId/keyword-rules` | admin |
| POST | `/api/admin/teams/:teamId/keyword-rules` | admin |
| DELETE | `/api/admin/teams/:teamId/keyword-rules/:ruleId` | admin |
| PATCH | `/api/admin/teams/:teamId/keyword-rules/:ruleId` | admin |
| GET | `/api/admin/teams/:teamId/nudge-dismissals` | admin |
| DELETE | `/api/admin/teams/:teamId/nudge-dismissals/:userId/:ruleId` | admin |
| GET | `/api/admin/teams/:teamId/nudge-rules` | admin |
| POST | `/api/admin/teams/:teamId/nudge-rules` | admin |
| DELETE | `/api/admin/teams/:teamId/nudge-rules/:ruleId` | admin |
| PATCH | `/api/admin/teams/:teamId/nudge-rules/:ruleId` | admin |
| GET | `/api/admin/teams/:teamId/nudge-rules/:ruleId/preview` | admin |
| GET | `/api/admin/teams/:teamId/nudge-rules/:ruleId/translations` | admin |
| DELETE | `/api/admin/teams/:teamId/nudge-rules/:ruleId/translations/:locale` | admin |
| PUT | `/api/admin/teams/:teamId/nudge-rules/:ruleId/translations/:locale` | admin |

## `routes/admin/scheduling.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/scheduling` | app-admin |
| POST | `/api/admin/scheduling/:jobKey/run-now` | app-admin |
| PUT | `/api/admin/scheduling/pause` | app-admin |
| POST | `/api/admin/scheduling/recent-runs/clear` | app-admin |

## `routes/admin/system.ts` (7 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/db-health` | app-admin |
| GET | `/api/admin/health-overview` | app-admin |
| GET | `/api/admin/mcp-activity` | app-admin |
| GET | `/api/admin/mcp-config` | app-admin |
| PATCH | `/api/admin/mcp-config` | app-admin |
| POST | `/api/admin/run-migrations` | app-admin |
| PATCH | `/api/admin/scheduling/:jobKey` | app-admin |

## `routes/admin/teamMembers.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/teams/:teamId/users` | admin |
| POST | `/api/admin/teams/:teamId/users` | admin |
| DELETE | `/api/admin/teams/:teamId/users/:userId` | admin |
| PATCH | `/api/admin/teams/:teamId/users/:userId/role` | admin |

## `routes/admin/teams.ts` (12 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/teams` | admin |
| POST | `/api/admin/teams` | app-admin |
| DELETE | `/api/admin/teams/:teamId` | app-admin |
| PATCH | `/api/admin/teams/:teamId` | app-admin |
| POST | `/api/admin/teams/:teamId/clone` | app-admin |
| GET | `/api/admin/teams/:teamId/subteams` | app-admin |
| POST | `/api/admin/teams/:teamId/subteams` | app-admin |
| DELETE | `/api/admin/teams/:teamId/subteams/:subteamId` | app-admin |
| PATCH | `/api/admin/teams/:teamId/subteams/:subteamId` | app-admin |
| GET | `/api/admin/users/:userId/subteam-options` | app-admin |
| GET | `/api/admin/users/:userId/subteams` | app-admin |
| PUT | `/api/admin/users/:userId/subteams` | app-admin |

## `routes/admin/terminology.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/terminology` | app-admin |
| PUT | `/api/admin/terminology` | app-admin |
| POST | `/api/admin/terminology/preview` | app-admin |

## `routes/admin/themes.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/themes` | app-admin |
| POST | `/api/admin/themes` | app-admin |
| DELETE | `/api/admin/themes/:id` | app-admin |
| PATCH | `/api/admin/themes/:id` | app-admin |
| POST | `/api/admin/themes/:id/clone` | app-admin |
| POST | `/api/admin/themes/email-preview` | app-admin |

## `routes/admin/users.ts` (16 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/auth-policy` | app-admin |
| PUT | `/api/admin/auth-policy` | app-admin |
| GET | `/api/admin/okta-group-mappings` | app-admin |
| PUT | `/api/admin/okta-group-mappings` | app-admin |
| GET | `/api/admin/role-permissions` | app-admin |
| PUT | `/api/admin/role-permissions` | app-admin |
| GET | `/api/admin/users` | admin |
| POST | `/api/admin/users` | app-admin |
| PATCH | `/api/admin/users/:userId` | app-admin |
| POST | `/api/admin/users/:userId/disable` | app-admin |
| POST | `/api/admin/users/:userId/enable` | app-admin |
| GET | `/api/admin/users/:userId/notification-prefs` | app-admin |
| PUT | `/api/admin/users/:userId/notification-prefs` | app-admin |
| POST | `/api/admin/users/:userId/reset-mfa` | app-admin |
| POST | `/api/admin/users/:userId/reset-password` | app-admin |
| POST | `/api/admin/users/:userId/verify-connection` | admin |

## `routes/admin/workWeek.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/work-week-requests` | app-admin |
| POST | `/api/admin/work-week-requests/:id/approve` | app-admin |
| POST | `/api/admin/work-week-requests/:id/reject` | app-admin |

## `routes/ai.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/ai/classify` | session |
| GET | `/api/ai/features` | session |
| POST | `/api/ai/link-suggestions` | session |
| POST | `/api/ai/notes-chat` | session |
| POST | `/api/ai/organize-note` | session |

## `routes/aiAdmin.ts` (10 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/ai` | app-admin |
| POST | `/api/admin/ai/models` | app-admin |
| POST | `/api/admin/ai/providers` | app-admin |
| DELETE | `/api/admin/ai/providers/:id` | app-admin |
| PATCH | `/api/admin/ai/providers/:id` | app-admin |
| POST | `/api/admin/ai/providers/:id/default` | app-admin |
| POST | `/api/admin/ai/providers/:id/test` | app-admin |
| PUT | `/api/admin/ai/routes` | app-admin |
| PUT | `/api/admin/ai/settings` | app-admin |
| GET | `/api/admin/ai/usage` | app-admin |

## `routes/aiAssessments.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/ai-assessments/activities/:id` | session |
| POST | `/api/ai-assessments/activities/:id/run` | session |

## `routes/aiNotes.ts` (9 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/ai-notes/activities/:id` | session |
| POST | `/api/ai-notes/activities/:id/generate` | session |
| POST | `/api/ai-notes/activities/:id/keep-all` | session |
| DELETE | `/api/ai-notes/items/:itemId` | session |
| PATCH | `/api/ai-notes/items/:itemId` | session |
| POST | `/api/ai-notes/items/:itemId/copy-to-notes` | session |
| GET | `/api/ai-notes/mine` | session |
| GET | `/api/ai-notes/settings` | session |
| PUT | `/api/ai-notes/settings` | session |

## `routes/auth.ts` (14 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/auth/change-password` | session |
| POST | `/auth/forgot-password` | public |
| POST | `/auth/login` | public |
| POST | `/auth/logout` | public |
| GET | `/auth/me/logins` | session |
| POST | `/auth/mfa/enroll` | public |
| POST | `/auth/mfa/regenerate-backup-codes` | session |
| POST | `/auth/mfa/verify` | public |
| POST | `/auth/mfa/verify-enrollment` | public |
| POST | `/auth/reset-password` | public |
| POST | `/auth/reset-password/verify` | public |
| DELETE | `/auth/sessions` | session |
| GET | `/auth/sessions` | session |
| DELETE | `/auth/sessions/:id` | session |

## `routes/auth/apiKeys.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/api-keys` | session |
| POST | `/auth/api-keys` | session |
| DELETE | `/auth/api-keys/:id` | session |

## `routes/auth/azure.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/azure` | public |
| GET | `/auth/azure/callback` | public |
| GET | `/auth/azure/configured` | public |

## `routes/auth/gong.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/gong` | app-admin |
| GET | `/auth/gong/callback` | public |

## `routes/auth/microsoft.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/microsoft` | session |
| GET | `/auth/microsoft/callback` | public |
| POST | `/auth/microsoft/disconnect` | session |
| GET | `/auth/microsoft/status` | session |

## `routes/auth/okta.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/callback` | public |
| GET | `/auth/okta` | public |
| GET | `/auth/okta/configured` | public |

## `routes/auth/profile.ts` (24 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/fx-rates` | session |
| GET | `/auth/holiday-calendars` | session |
| GET | `/auth/me` | session |
| PATCH | `/auth/me/default-subteam` | session |
| PATCH | `/auth/me/default-team` | session |
| GET | `/auth/me/holiday-calendars` | session |
| PUT | `/auth/me/holiday-calendars` | session |
| GET | `/auth/me/holidays` | session |
| GET | `/auth/me/non-activity-keywords` | session |
| PATCH | `/auth/me/non-activity-keywords` | session |
| GET | `/auth/me/outlook-working-hours` | session |
| PATCH | `/auth/me/outlook-writeback` | session |
| GET | `/auth/me/preferred-currency` | session |
| PUT | `/auth/me/preferred-currency` | session |
| PATCH | `/auth/me/private-meetings-as-non-activity` | session |
| GET | `/auth/me/pto` | session |
| POST | `/auth/me/pto` | session |
| DELETE | `/auth/me/pto/:date` | session |
| GET | `/auth/me/teams` | session |
| GET | `/auth/me/timezone` | session |
| PATCH | `/auth/me/timezone` | session |
| PATCH | `/auth/me/work-week` | session |
| GET | `/auth/me/work-week-request` | session |
| DELETE | `/auth/me/work-week-request/:id` | session |

## `routes/auth/salesforce.ts` (7 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/auth/salesforce` | session |
| GET | `/auth/salesforce-admin` | app-admin |
| POST | `/auth/salesforce-admin/disconnect` | app-admin |
| GET | `/auth/salesforce-admin/status` | app-admin |
| GET | `/auth/salesforce/callback` | public |
| POST | `/auth/salesforce/disconnect` | session |
| GET | `/auth/salesforce/status` | session |

## `routes/backup.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/admin/backup/export` | app-admin |
| POST | `/api/admin/backup/import` | app-admin |
| DELETE | `/api/admin/backup/import/:token` | app-admin |
| POST | `/api/admin/backup/import/:token/apply` | app-admin |
| GET | `/api/admin/backup/info` | app-admin |
| PUT | `/api/admin/backup/reminder` | app-admin |

## `routes/criteriaiq.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| DELETE | `/api/criteriaiq/evaluation-link` | session |
| GET | `/api/criteriaiq/evaluation-link` | session |
| PUT | `/api/criteriaiq/evaluation-link` | session |
| GET | `/api/criteriaiq/projects` | session |
| GET | `/api/criteriaiq/projects/:id` | session |

## `routes/criteriaiqWebhook.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/webhooks/criteriaiq` | signed |

## `routes/crm.ts` (28 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/crm/accounts/:id/contacts` | session |
| GET | `/api/crm/activity-link-status` | session |
| GET | `/api/crm/evaluation-source` | session |
| GET | `/api/crm/evaluations/:relatedId` | session |
| PATCH | `/api/crm/evaluations/:relatedId` | session |
| GET | `/api/crm/evaluations/picklist-values` | session |
| GET | `/api/crm/features` | session |
| POST | `/api/crm/field-prepend` | session |
| GET | `/api/crm/field-prepend/meta` | session |
| GET | `/api/crm/me` | session |
| GET | `/api/crm/me/tz` | session |
| GET | `/api/crm/opportunities/:id/assigned-se` | session |
| PATCH | `/api/crm/opportunities/:id/assigned-se` | session |
| GET | `/api/crm/opportunities/:id/field` | session |
| PATCH | `/api/crm/opportunities/:id/field` | session |
| GET | `/api/crm/opportunities/:id/related` | session |
| GET | `/api/crm/picklists/opportunity/assigned-se` | session |
| GET | `/api/crm/preview/:type/:id` | session |
| GET | `/api/crm/provider` | session |
| GET | `/api/crm/search/accounts` | session |
| GET | `/api/crm/search/campaigns` | session |
| GET | `/api/crm/search/contacts` | session |
| GET | `/api/crm/search/from-attendees` | session |
| GET | `/api/crm/search/leads` | session |
| GET | `/api/crm/search/opportunities` | session |
| POST | `/api/crm/suggestions/by-attendees` | session |
| GET | `/api/crm/tickets/refresh` | session |
| GET | `/api/crm/tickets/search` | session |

## `routes/dashboards.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/fx-status` | session |
| GET | `/api/dashboards/nav-prefs` | session |
| PUT | `/api/dashboards/nav-prefs` | session |
| GET | `/api/dashboards/presets` | session |
| POST | `/api/dashboards/presets` | session |
| DELETE | `/api/dashboards/presets/:id` | session |

## `routes/dashboards/activity.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/account-concentration` | dashboard: concentration |
| GET | `/api/dashboards/activity-mix` | dashboard: mix |
| GET | `/api/dashboards/burn` | dashboard: burn |
| GET | `/api/dashboards/products-breakdown` | dashboard: productsBreakdown |
| GET | `/api/dashboards/wow-delta` | dashboard: wow |

## `routes/dashboards/aiAssessments.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/ai-assessments` | dashboard: aiAssessments |

## `routes/dashboards/attachRate.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/attach-rate` | dashboard: attachRate |
| GET | `/api/dashboards/attach-rate-breakdown` | dashboard: attachRate |

## `routes/dashboards/capacity.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/breakdown` | dashboard: breakdown |
| GET | `/api/dashboards/capacity-trend` | dashboard: capacityTrend |
| GET | `/api/dashboards/heatmap` | dashboard: heatmap |
| GET | `/api/dashboards/plan-vs-actual` | dashboard: planVsActual |
| GET | `/api/dashboards/this-week-capacity` | dashboard: thisWeek |

## `routes/dashboards/costs.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/most-expensive` | session |
| GET | `/api/dashboards/project-costing` | dashboard: projectCosting |
| GET | `/api/dashboards/user-leaderboard` | session |

## `routes/dashboards/demos.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/demos` | dashboard: demos |

## `routes/dashboards/health.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/logging-compliance` | dashboard: compliance |
| GET | `/api/dashboards/logging-entry-heatmap` | dashboard: compliance |
| GET | `/api/dashboards/logging-lag` | dashboard: lag |
| GET | `/api/dashboards/outlook-disconnected` | dashboard: outlookDisconnected |
| GET | `/api/dashboards/sf-disconnected` | dashboard: sfDisconnected |

## `routes/dashboards/history.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/history-accounts` | session |
| GET | `/api/dashboards/history-coverage` | session |
| GET | `/api/dashboards/history-overview` | session |

## `routes/dashboards/manager.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/closed-lost-review` | dashboard: closedLostReview |
| DELETE | `/api/dashboards/closed-lost-review/dismiss` | role: leader,admin |
| POST | `/api/dashboards/closed-lost-review/dismiss` | role: leader,admin |
| GET | `/api/dashboards/manager-rollup` | session |
| GET | `/api/dashboards/team-activity-deep-dive` | dashboard: teamActivityDeepDive |
| GET | `/api/dashboards/won-without-poc` | dashboard: wonWithoutPoc |

## `routes/dashboards/opportunityData.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/anomalies` | role: leader,admin |
| GET | `/api/dashboards/my-acv-impact` | session |
| POST | `/api/dashboards/refresh-opp-snapshots` | session |
| GET | `/api/dashboards/refresh-opp-snapshots/status` | session |
| GET | `/api/dashboards/stage-forecast-options` | session |

## `routes/dashboards/revenue.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/revenue/cost-per-acv` | dashboard: costPerAcv |
| GET | `/api/dashboards/revenue/opp-roi` | dashboard: oppRoi |

## `routes/dashboards/salesTeam.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/dashboards/sales-team-breakdown` | dashboard: sales_team_breakdown |

## `routes/demoBrief.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/:id/brief` | session |
| POST | `/api/demos/:id/brief` | session |

## `routes/demoLibrary.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/library` | session |
| GET | `/api/demos/library/docs` | session |

## `routes/demoProjects.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/:id/projects` | session |

## `routes/demoRun.ts` (9 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/:id/run` | session |
| PATCH | `/api/demos/:id/run` | session |
| POST | `/api/demos/:id/run/ask` | session |
| GET | `/api/demos/:id/run/docs` | session |
| POST | `/api/demos/:id/run/end` | session |
| POST | `/api/demos/:id/run/pause` | session |
| POST | `/api/demos/:id/run/reset` | session |
| POST | `/api/demos/:id/run/resume` | session |
| POST | `/api/demos/:id/run/start` | session |

## `routes/demoTemplates.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/templates` | session |
| POST | `/api/demos/templates` | session |
| DELETE | `/api/demos/templates/:id` | session |
| PATCH | `/api/demos/templates/:id` | session |

## `routes/demoWrapup.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/:id/wrapup` | session |
| POST | `/api/demos/:id/wrapup` | session |
| POST | `/api/demos/:id/wrapup/fill` | session |

## `routes/demos.ts` (14 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos` | session |
| POST | `/api/demos` | session |
| DELETE | `/api/demos/:id` | session |
| GET | `/api/demos/:id` | session |
| PATCH | `/api/demos/:id` | session |
| GET | `/api/demos/:id/assessment` | session |
| PATCH | `/api/demos/:id/assessment/leader` | session |
| POST | `/api/demos/:id/assessment/run` | session |
| GET | `/api/demos/:id/history` | session |
| PATCH | `/api/demos/:id/review` | session |
| GET | `/api/demos/activity/:activityId` | session |
| GET | `/api/demos/meetings` | session |
| GET | `/api/demos/notes` | session |
| GET | `/api/demos/options` | session |

## `routes/effortApi.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/v1/effort` | api-key |
| GET | `/api/v1/effort/activity-types` | api-key |
| POST | `/api/v1/effort/project-activities` | api-key |
| POST | `/api/v1/effort/project-counts` | api-key |

## `routes/firstRun.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/first-run/admin` | setup-token |
| GET | `/api/first-run/status` | public |

## `routes/flightDeck.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/flight-deck` | session |
| PATCH | `/api/flight-deck/items/:itemId/complete` | session |
| PATCH | `/api/flight-deck/preference` | session |

## `routes/gong.ts` (9 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/gong/activities/:id/calls` | session |
| POST | `/api/gong/activities/:id/calls` | session |
| DELETE | `/api/gong/activities/:id/calls/:callId` | session |
| GET | `/api/gong/activities/:id/calls/:callId/transcript` | session |
| GET | `/api/gong/activities/:id/search` | session |
| GET | `/api/gong/activities/:id/suggestions` | session |
| GET | `/api/gong/provider` | session |
| GET | `/api/gong/status` | session |
| GET | `/api/gong/week` | session |

## `routes/gongWebhook.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/webhooks/gong` | signed |

## `routes/history.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/history/by-sf` | session |
| GET | `/api/history/me` | session |

## `routes/index.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/demos/settings` | session |
| GET | `/api/me` | session |
| GET | `/api/terminology` | session |

## `routes/mcp.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/mcp` | api-key |
| POST | `/api/mcp` | api-key |

## `routes/non-activities.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/non-activities` | session |
| POST | `/api/non-activities` | session |
| DELETE | `/api/non-activities/:outlookEventId` | session |

## `routes/notes.ts` (5 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/notes` | session |
| POST | `/api/notes` | session |
| DELETE | `/api/notes/:id` | session |
| PATCH | `/api/notes/:id` | session |
| POST | `/api/notes/:id/push` | session |

## `routes/notifications.ts` (7 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/notifications` | session |
| DELETE | `/api/notifications/:id` | session |
| PATCH | `/api/notifications/:id/read` | session |
| POST | `/api/notifications/clear-all` | session |
| GET | `/api/notifications/prefs` | session |
| PUT | `/api/notifications/prefs` | session |
| POST | `/api/notifications/read-all` | session |

## `routes/nudges.ts` (3 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/nudges` | session |
| POST | `/api/nudges/dismiss` | session |
| POST | `/api/nudges/mark-read` | session |

## `routes/outlook.ts` (7 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/outlook/calendar` | session |
| POST | `/api/outlook/refresh` | session |
| GET | `/api/outlook/status` | session |
| GET | `/api/outlook/suggestions` | session |
| PATCH | `/api/outlook/suggestions/:eventId/override` | session |
| POST | `/api/outlook/suggestions/:eventId/recompute` | session |
| GET | `/api/outlook/writeback-config` | session |

## `routes/playbooks/demoCompetitors.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-competitor-cards` | session |
| POST | `/api/playbooks/demo-competitor-cards` | session |
| DELETE | `/api/playbooks/demo-competitor-cards/:id` | session |
| PATCH | `/api/playbooks/demo-competitor-cards/:id` | session |
| POST | `/api/playbooks/demo-competitor-cards/reorder` | session |
| GET | `/api/playbooks/demo-competitor-cards/summary` | session |

## `routes/playbooks/demoDiscovery.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-discovery-questions` | session |
| POST | `/api/playbooks/demo-discovery-questions` | session |
| DELETE | `/api/playbooks/demo-discovery-questions/:id` | session |
| PATCH | `/api/playbooks/demo-discovery-questions/:id` | session |
| POST | `/api/playbooks/demo-discovery-questions/reorder` | session |
| GET | `/api/playbooks/demo-discovery-questions/summary` | session |

## `routes/playbooks/demoObjections.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-objections` | session |
| POST | `/api/playbooks/demo-objections` | session |
| DELETE | `/api/playbooks/demo-objections/:id` | session |
| PATCH | `/api/playbooks/demo-objections/:id` | session |
| POST | `/api/playbooks/demo-objections/reorder` | session |
| GET | `/api/playbooks/demo-objections/summary` | session |

## `routes/playbooks/demoPains.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-pains` | session |
| POST | `/api/playbooks/demo-pains` | session |
| DELETE | `/api/playbooks/demo-pains/:id` | session |
| PATCH | `/api/playbooks/demo-pains/:id` | session |

## `routes/playbooks/demoRescue.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-rescue-answers` | session |
| POST | `/api/playbooks/demo-rescue-answers` | session |
| DELETE | `/api/playbooks/demo-rescue-answers/:id` | session |
| PATCH | `/api/playbooks/demo-rescue-answers/:id` | session |

## `routes/playbooks/demoRoles.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-roles` | session |
| POST | `/api/playbooks/demo-roles` | session |
| DELETE | `/api/playbooks/demo-roles/:id` | session |
| PATCH | `/api/playbooks/demo-roles/:id` | session |

## `routes/playbooks/demoSteps.ts` (6 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/demo-steps` | session |
| POST | `/api/playbooks/demo-steps` | session |
| DELETE | `/api/playbooks/demo-steps/:id` | session |
| PATCH | `/api/playbooks/demo-steps/:id` | session |
| POST | `/api/playbooks/demo-steps/reorder` | session |
| GET | `/api/playbooks/demo-steps/summary` | session |

## `routes/playbooks/docSources.ts` (8 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/doc-sources` | session |
| POST | `/api/playbooks/doc-sources` | session |
| DELETE | `/api/playbooks/doc-sources/:id` | session |
| GET | `/api/playbooks/doc-sources/:id` | session |
| PUT | `/api/playbooks/doc-sources/:id` | session |
| GET | `/api/playbooks/doc-sources/:id/pages` | session |
| POST | `/api/playbooks/doc-sources/:id/sync` | session |
| GET | `/api/playbooks/doc-sources/search` | session |

## `routes/playbooks/index.ts` (1 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/playbooks/products` | playbooks |

## `routes/salesforce.ts` (29 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/salesforce/accounts/:id/contacts` | session |
| GET | `/api/salesforce/activity-link-status` | session |
| GET | `/api/salesforce/evaluations/:relatedId` | session |
| PATCH | `/api/salesforce/evaluations/:relatedId` | session |
| GET | `/api/salesforce/evaluations/picklist-values` | session |
| POST | `/api/salesforce/field-prepend` | session |
| GET | `/api/salesforce/field-prepend/meta` | session |
| GET | `/api/salesforce/me/tz` | session |
| GET | `/api/salesforce/opportunities/:id/assigned-se` | session |
| PATCH | `/api/salesforce/opportunities/:id/assigned-se` | session |
| GET | `/api/salesforce/opportunities/:id/field` | session |
| PATCH | `/api/salesforce/opportunities/:id/field` | session |
| GET | `/api/salesforce/opportunities/:id/related` | session |
| POST | `/api/salesforce/opportunities/accounts` | session |
| GET | `/api/salesforce/picklists/opportunity/assigned-se` | session |
| GET | `/api/salesforce/preview/:type/:id` | session |
| GET | `/api/salesforce/search/accounts` | session |
| GET | `/api/salesforce/search/campaigns` | session |
| GET | `/api/salesforce/search/contacts` | session |
| GET | `/api/salesforce/search/from-attendees` | session |
| GET | `/api/salesforce/search/leads` | session |
| GET | `/api/salesforce/search/opportunities` | session |
| GET | `/api/salesforce/search/users` | session |
| GET | `/api/salesforce/sobjects` | session |
| GET | `/api/salesforce/sobjects/:sobject/fields` | session |
| POST | `/api/salesforce/suggestions/by-attendees` | session |
| GET | `/api/salesforce/tickets/refresh` | session |
| GET | `/api/salesforce/tickets/search` | session |
| GET | `/api/salesforce/users` | session |

## `routes/scheduling.ts` (2 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/scheduling/refresh` | session |
| GET | `/api/scheduling/week` | session |

## `routes/setup.ts` (11 endpoints)

| Method | Path | Auth |
|--------|------|------|
| POST | `/api/setup/ai-provider` | setup-token |
| POST | `/api/setup/create-admin` | setup-token |
| POST | `/api/setup/crm-provider` | setup-token |
| GET | `/api/setup/generate-key` | setup-token |
| POST | `/api/setup/migrate` | setup-token |
| GET | `/api/setup/status` | public |
| POST | `/api/setup/test-ai-provider` | setup-token |
| POST | `/api/setup/test-db` | setup-token |
| POST | `/api/setup/test-okta` | setup-token |
| POST | `/api/setup/test-salesforce` | setup-token |
| POST | `/api/setup/verify-token` | setup-token |

## `routes/teams.ts` (14 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/teams` | session |
| GET | `/api/teams/:teamId/activity-type-subtypes` | session |
| GET | `/api/teams/:teamId/activity-types` | session |
| GET | `/api/teams/:teamId/announcements` | role: leader,admin |
| POST | `/api/teams/:teamId/announcements` | role: leader,admin |
| DELETE | `/api/teams/:teamId/announcements/:id` | role: leader,admin |
| PATCH | `/api/teams/:teamId/announcements/:id` | role: leader,admin |
| GET | `/api/teams/:teamId/guide-distinctions` | session |
| GET | `/api/teams/:teamId/members` | session |
| GET | `/api/teams/:teamId/nudge-rules` | session |
| GET | `/api/teams/:teamId/products` | session |
| GET | `/api/teams/:teamId/sf-field-mappings` | session |
| GET | `/api/teams/:teamId/subteams` | session |
| GET | `/api/teams/:teamId/subteams/:subteamId/members` | session |

## `routes/templates.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/templates` | session |
| POST | `/api/templates` | session |
| DELETE | `/api/templates/:id` | session |
| PATCH | `/api/templates/:id` | session |

## `routes/themes.ts` (4 endpoints)

| Method | Path | Auth |
|--------|------|------|
| GET | `/api/themes` | session |
| GET | `/api/themes/active` | public |
| GET | `/api/themes/login-logo` | public |
| GET | `/api/themes/support-email` | public |

<!-- END AUTOGEN -->
