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

> The tables below are auto-generated from `src/server/routes/` (subfolders included) and `src/server/index.ts`. Re-run `node scripts/gen-api-routes.mjs --write` after route changes. The Auth column names the strongest gate in front of a route: `app-admin`, `admin`, `role: …`, `dashboard: …`, `playbooks`, `setup-token`, `api-key`, `signed` (a signed webhook), `session`, or `public`. The Also checks column names what else the route applies: a feature switch or CRM on its mount (`Demos on`, `CRM: salesforce`), a rate limit, and the access rules found in the handler or in a helper it calls (`team scope`, `own records`, a `can...()` rule, `page permission`, `caller's own data`). Both columns are read from the source text: they say a check is present, not that it is complete, and an empty Also checks cell means the gate in the Auth column is the whole rule or the route serves shared reference data.

<!-- BEGIN AUTOGEN -->

Total endpoints: **804**. Source: `node scripts/gen-api-routes.mjs --write`.

## `index.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/health` | public |  |
| GET | `/public/theme-logo/:themeId/:variant.png` | public |  |
| GET | `/ready` | public |  |

## `routes/activities.ts` (18 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/activities` | session | own records, Demos on, app admin rule |
| POST | `/api/activities` | session | team scope, own records, Demos on |
| DELETE | `/api/activities/:id` | session | own records |
| GET | `/api/activities/:id` | session | canViewActivity() |
| PATCH | `/api/activities/:id` | session | own records |
| POST | `/api/activities/:id/resync` | session | own records, app admin rule, team scope, page permission |
| GET | `/api/activities/:id/sync-audit` | session | own records, app admin rule |
| GET | `/api/activities/account-drill` | session | team scope, own records |
| GET | `/api/activities/by-sf` | session | team scope |
| GET | `/api/activities/eval-fields` | session | team scope |
| POST | `/api/activities/import` | session | own records |
| GET | `/api/activities/month-heatmap` | session | own records, app admin rule |
| DELETE | `/api/activities/outlook-deleted` | session | own records |
| GET | `/api/activities/outlook-deleted` | session | own records |
| POST | `/api/activities/outlook-deleted/keep` | session | own records |
| POST | `/api/activities/relink-opportunity` | role: leader,admin | team scope, own records, page permission |
| GET | `/api/activities/search` | session | own records |
| GET | `/api/activities/sf-extras/:typeId` | session | team scope |

## `routes/activityLogApi.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/v1/activities/log` | api-key | own records, app admin rule |
| GET | `/api/v1/activities/subtypes` | api-key | own records, app admin rule |

## `routes/admin.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/fiscal-year` | admin |  |
| GET | `/api/admin/maintenance-window` | admin | team scope, own records, page permission |

## `routes/admin/activityTypes.ts` (22 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/activity-types` | app-admin |  |
| POST | `/api/admin/activity-types` | app-admin |  |
| DELETE | `/api/admin/activity-types/:typeId` | app-admin |  |
| PATCH | `/api/admin/activity-types/:typeId` | app-admin |  |
| GET | `/api/admin/teams/:teamId/activity-types` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/activity-types` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/activity-types/:typeId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/activity-types/:typeId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras/:extraId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/activity-types/:typeId/sf-extras/:extraId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes/:subtypeId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/activity-types/:typeId/subtypes/:subtypeId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/activity-types/export` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/activity-types/import/apply` | admin | app admin rule, team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/activity-types/import/preview` | admin | app admin rule, team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/guide-distinctions` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/seed-guide-content` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/subtypes-enabled` | admin | team scope, own records, page permission |

## `routes/admin/aiAssessments.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/admin/teams/:teamId/ai-assessment-assignments` | admin | app admin rule, team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/ai-assessment-assignments/:assignmentId` | admin | app admin rule, team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/ai-assessments` | admin | app admin rule, team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/ai-assessments` | admin | app admin rule, team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/ai-assessments/:assessmentId` | admin | app admin rule, team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/ai-assessments/:assessmentId` | admin | app admin rule, team scope, own records, page permission |

## `routes/admin/aiNotes.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| PUT | `/api/admin/teams/:teamId/ai-note-profile-default` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/ai-note-profiles` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/ai-note-profiles` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/ai-note-profiles/:profileId` | admin | team scope, own records, page permission |
| PUT | `/api/admin/teams/:teamId/ai-note-profiles/:profileId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/ai-notes` | admin | app admin rule, team scope, own records, page permission |
| PUT | `/api/admin/teams/:teamId/ai-notes` | admin | app admin rule, team scope, own records, page permission |

## `routes/admin/alignment.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/sales-team-alignment/roster` | admin | team scope |
| POST | `/api/admin/salesforce/sync-users` | app-admin | own records |
| GET | `/api/admin/sf-users` | admin |  |
| GET | `/api/admin/users/:userId/sf-alignment` | admin | own records, canManageUserAlignment(), team scope, app admin rule |
| PUT | `/api/admin/users/:userId/sf-alignment` | admin | own records, canManageUserAlignment(), team scope, app admin rule |

## `routes/admin/calendars.ts` (16 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| DELETE | `/api/admin/demo-data` | app-admin |  |
| POST | `/api/admin/demo-data/generate` | app-admin | own records |
| POST | `/api/admin/demo-data/reseed` | app-admin | caller's own data |
| GET | `/api/admin/demo-data/status` | app-admin |  |
| GET | `/api/admin/holiday-calendars` | app-admin |  |
| POST | `/api/admin/holiday-calendars` | app-admin |  |
| DELETE | `/api/admin/holiday-calendars/:id` | app-admin |  |
| GET | `/api/admin/holiday-calendars/:id/dates` | app-admin |  |
| POST | `/api/admin/holiday-calendars/:id/dates` | app-admin |  |
| DELETE | `/api/admin/holiday-calendars/:id/dates/:dateId` | app-admin |  |
| POST | `/api/admin/holiday-calendars/:id/refresh` | app-admin |  |
| GET | `/api/admin/holiday-calendars/assignments` | app-admin |  |
| PUT | `/api/admin/holiday-calendars/assignments/:userId` | app-admin | own records |
| POST | `/api/admin/holiday-calendars/refresh` | app-admin |  |
| GET | `/api/admin/teams/:teamId/holiday-calendars` | app-admin |  |
| PUT | `/api/admin/teams/:teamId/holiday-calendars` | app-admin |  |

## `routes/admin/capacityCost.ts` (24 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/capacity-groups` | app-admin |  |
| POST | `/api/admin/capacity-groups` | app-admin |  |
| DELETE | `/api/admin/capacity-groups/:groupId` | app-admin |  |
| PATCH | `/api/admin/capacity-groups/:groupId` | app-admin |  |
| DELETE | `/api/admin/capacity-groups/:groupId/teams/:teamId` | app-admin |  |
| POST | `/api/admin/capacity-groups/:groupId/teams/:teamId` | app-admin |  |
| GET | `/api/admin/capacity-user-overrides` | app-admin | own records |
| POST | `/api/admin/capacity-user-overrides` | app-admin | caller's own data |
| DELETE | `/api/admin/capacity-user-overrides/:id` | app-admin |  |
| PATCH | `/api/admin/capacity-user-overrides/:id` | app-admin |  |
| GET | `/api/admin/capacity/effective` | app-admin |  |
| GET | `/api/admin/cost-groups` | app-admin |  |
| POST | `/api/admin/cost-groups` | app-admin |  |
| DELETE | `/api/admin/cost-groups/:groupId` | app-admin |  |
| PATCH | `/api/admin/cost-groups/:groupId` | app-admin |  |
| DELETE | `/api/admin/cost-groups/:groupId/teams/:teamId` | app-admin |  |
| POST | `/api/admin/cost-groups/:groupId/teams/:teamId` | app-admin |  |
| GET | `/api/admin/cost-user-overrides` | app-admin | own records |
| POST | `/api/admin/cost-user-overrides` | app-admin | caller's own data |
| DELETE | `/api/admin/cost-user-overrides/:id` | app-admin |  |
| PATCH | `/api/admin/cost-user-overrides/:id` | app-admin |  |
| GET | `/api/admin/cost/effective` | app-admin |  |
| GET | `/api/admin/fx-rates` | app-admin |  |
| POST | `/api/admin/fx-rates/refresh` | app-admin |  |

## `routes/admin/catalog.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/activity-templates` | app-admin |  |
| POST | `/api/admin/activity-templates` | app-admin |  |
| DELETE | `/api/admin/activity-templates/:id` | app-admin |  |
| PATCH | `/api/admin/activity-templates/:id` | app-admin |  |
| POST | `/api/admin/activity-templates/:id/clone` | app-admin |  |
| PATCH | `/api/admin/fiscal-year` | app-admin |  |
| GET | `/api/admin/products` | admin | own records, app admin rule |

## `routes/admin/crmMetadata.ts` (8 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/integrations/status` | app-admin |  |
| GET | `/api/admin/sf/departments` | app-admin | own records |
| GET | `/api/admin/sf/fields` | app-admin | own records |
| GET | `/api/admin/sf/objects` | app-admin | own records |
| GET | `/api/admin/sf/picklist-values` | app-admin | own records |
| GET | `/api/admin/sf/users` | app-admin | own records |
| GET | `/api/admin/users/:userId/sf-details` | app-admin | own records |
| GET | `/api/admin/users/by-sf/:crmUserId` | app-admin | own records |

## `routes/admin/demoAccessLinks.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/demo-data/access-links` | app-admin |  |
| POST | `/api/admin/demo-data/access-links` | app-admin | caller's own data |
| POST | `/api/admin/demo-data/access-links/:id/revoke` | app-admin |  |
| PUT | `/api/admin/demo-data/access-links/settings` | app-admin |  |
| GET | `/api/admin/demo-data/reviewer-access` | app-admin |  |
| PUT | `/api/admin/demo-data/reviewer-access` | app-admin |  |

## `routes/admin/demos.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/demos/settings` | app-admin |  |
| PUT | `/api/admin/demos/settings` | app-admin |  |

## `routes/admin/eventWebhooks.ts` (8 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/event-webhooks` | app-admin |  |
| POST | `/api/admin/event-webhooks` | app-admin | caller's own data |
| DELETE | `/api/admin/event-webhooks/:id` | app-admin |  |
| PATCH | `/api/admin/event-webhooks/:id` | app-admin |  |
| POST | `/api/admin/event-webhooks/:id/rotate-secret` | app-admin |  |
| POST | `/api/admin/event-webhooks/:id/test` | app-admin | caller's own data |
| GET | `/api/admin/event-webhooks/deliveries/:id` | app-admin |  |
| POST | `/api/admin/event-webhooks/retry` | app-admin |  |

## `routes/admin/fieldMappings.ts` (10 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/sf-field-mappings` | app-admin |  |
| GET | `/api/admin/teams/:teamId/sf-field-mappings` | app-admin |  |
| POST | `/api/admin/teams/:teamId/sf-field-mappings` | app-admin |  |
| DELETE | `/api/admin/teams/:teamId/sf-field-mappings/:mappingId` | app-admin |  |
| PATCH | `/api/admin/teams/:teamId/sf-field-mappings/:mappingId` | app-admin |  |
| GET | `/api/admin/teams/:teamId/sf-field-mappings/export` | app-admin |  |
| POST | `/api/admin/teams/:teamId/sf-field-mappings/import/apply` | app-admin |  |
| POST | `/api/admin/teams/:teamId/sf-field-mappings/import/preview` | app-admin |  |
| GET | `/api/admin/teams/:teamId/sf-field-mappings/sample` | app-admin | own records |
| POST | `/api/admin/teams/:teamId/sf-field-mappings/validate` | app-admin |  |

## `routes/admin/flightDeck.ts` (9 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/teams/:teamId/flight-deck-items` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/flight-deck-items` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/flight-deck-items/:itemId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/flight-deck-items/:itemId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/flight-deck-items/:itemId/translations` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/flight-deck-items/:itemId/translations/:locale` | admin | team scope, own records, page permission |
| PUT | `/api/admin/teams/:teamId/flight-deck-items/:itemId/translations/:locale` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/flight-deck-items/reorder` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/flight-deck-items/seed-defaults` | admin | team scope, own records, page permission |

## `routes/admin/historicalImport.ts` (12 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/admin/historical-import/exclusions` | app-admin |  |
| DELETE | `/api/admin/historical-import/exclusions/:kind/:crmUserId` | app-admin |  |
| PATCH | `/api/admin/historical-import/exclusions/:kind/:crmUserId` | app-admin |  |
| GET | `/api/admin/historical-import/exclusions/:kind/:crmUserId/preview` | app-admin |  |
| POST | `/api/admin/historical-import/exclusions/:kind/:crmUserId/purge` | app-admin |  |
| POST | `/api/admin/historical-import/pause` | app-admin |  |
| POST | `/api/admin/historical-import/relink` | app-admin | own records |
| POST | `/api/admin/historical-import/reset` | app-admin |  |
| POST | `/api/admin/historical-import/resume` | app-admin |  |
| PUT | `/api/admin/historical-import/settings` | app-admin |  |
| POST | `/api/admin/historical-import/start` | app-admin |  |
| GET | `/api/admin/historical-import/status` | app-admin |  |

## `routes/admin/integrations.ts` (95 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/admin/activities/import` | admin | own records, app admin rule |
| GET | `/api/admin/email-rules` | app-admin |  |
| PATCH | `/api/admin/email-rules/:key` | app-admin |  |
| POST | `/api/admin/email-rules/:key/preview` | app-admin |  |
| POST | `/api/admin/email-rules/:key/send-test` | app-admin | caller's own data |
| GET | `/api/admin/hubspot/project-objects` | admin |  |
| GET | `/api/admin/hubspot/properties` | admin |  |
| GET | `/api/admin/integrations/config` | app-admin |  |
| DELETE | `/api/admin/integrations/config/azure_sso` | app-admin |  |
| PUT | `/api/admin/integrations/config/azure_sso` | app-admin |  |
| DELETE | `/api/admin/integrations/config/microsoft` | app-admin |  |
| PUT | `/api/admin/integrations/config/microsoft` | app-admin |  |
| DELETE | `/api/admin/integrations/config/okta` | app-admin |  |
| PUT | `/api/admin/integrations/config/okta` | app-admin |  |
| DELETE | `/api/admin/integrations/config/salesforce` | app-admin |  |
| PUT | `/api/admin/integrations/config/salesforce` | app-admin |  |
| DELETE | `/api/admin/integrations/config/smtp` | app-admin |  |
| PUT | `/api/admin/integrations/config/smtp` | app-admin |  |
| DELETE | `/api/admin/integrations/criteriaiq` | app-admin |  |
| GET | `/api/admin/integrations/criteriaiq` | app-admin |  |
| PUT | `/api/admin/integrations/criteriaiq` | app-admin |  |
| DELETE | `/api/admin/integrations/criteriaiq/live-refresh` | app-admin |  |
| POST | `/api/admin/integrations/criteriaiq/live-refresh` | app-admin |  |
| GET | `/api/admin/integrations/criteriaiq/lookup` | app-admin |  |
| POST | `/api/admin/integrations/criteriaiq/test` | app-admin |  |
| GET | `/api/admin/integrations/crm-features` | app-admin |  |
| PUT | `/api/admin/integrations/crm-features` | app-admin |  |
| GET | `/api/admin/integrations/crm-provider` | app-admin |  |
| PUT | `/api/admin/integrations/crm-provider` | app-admin |  |
| POST | `/api/admin/integrations/email/send-test` | app-admin |  |
| GET | `/api/admin/integrations/evaluation-source` | app-admin |  |
| PUT | `/api/admin/integrations/evaluation-source` | app-admin |  |
| DELETE | `/api/admin/integrations/gong` | app-admin |  |
| GET | `/api/admin/integrations/gong` | app-admin |  |
| PUT | `/api/admin/integrations/gong` | app-admin |  |
| POST | `/api/admin/integrations/gong/index-calls` | app-admin |  |
| PUT | `/api/admin/integrations/gong/linking` | app-admin |  |
| POST | `/api/admin/integrations/gong/sync-users` | app-admin |  |
| POST | `/api/admin/integrations/gong/test` | app-admin |  |
| GET | `/api/admin/integrations/gong/transcript-access` | app-admin |  |
| PUT | `/api/admin/integrations/gong/transcript-access/:teamId` | app-admin |  |
| PUT | `/api/admin/integrations/gong/user-links/:userId` | app-admin |  |
| GET | `/api/admin/integrations/gong/users` | app-admin |  |
| GET | `/api/admin/integrations/gong/workspaces` | app-admin |  |
| DELETE | `/api/admin/integrations/granola` | app-admin |  |
| GET | `/api/admin/integrations/granola` | app-admin |  |
| PUT | `/api/admin/integrations/granola` | app-admin |  |
| POST | `/api/admin/integrations/granola/test` | app-admin |  |
| DELETE | `/api/admin/integrations/hubspot` | app-admin | own records |
| GET | `/api/admin/integrations/hubspot` | app-admin | own records |
| PUT | `/api/admin/integrations/hubspot` | app-admin | own records |
| GET | `/api/admin/integrations/hubspot/deal-edit` | app-admin |  |
| PUT | `/api/admin/integrations/hubspot/deal-edit` | app-admin |  |
| POST | `/api/admin/integrations/hubspot/sync-owners` | app-admin | own records |
| POST | `/api/admin/integrations/hubspot/test` | app-admin |  |
| DELETE | `/api/admin/integrations/kaia` | app-admin |  |
| GET | `/api/admin/integrations/kaia` | app-admin |  |
| PUT | `/api/admin/integrations/kaia` | app-admin |  |
| POST | `/api/admin/integrations/kaia/test` | app-admin |  |
| GET | `/api/admin/integrations/login-logo` | app-admin |  |
| PUT | `/api/admin/integrations/login-logo` | app-admin |  |
| GET | `/api/admin/integrations/okta-allow-unverified-email` | app-admin |  |
| PUT | `/api/admin/integrations/okta-allow-unverified-email` | app-admin |  |
| GET | `/api/admin/integrations/outlook-app-only` | app-admin |  |
| PUT | `/api/admin/integrations/outlook-app-only` | app-admin |  |
| GET | `/api/admin/integrations/outlook-sync` | app-admin |  |
| PUT | `/api/admin/integrations/outlook-sync` | app-admin |  |
| GET | `/api/admin/integrations/public-base-url` | app-admin |  |
| PUT | `/api/admin/integrations/public-base-url` | app-admin |  |
| GET | `/api/admin/integrations/sf-internal-domains` | app-admin |  |
| PUT | `/api/admin/integrations/sf-internal-domains` | app-admin |  |
| DELETE | `/api/admin/integrations/slack` | app-admin |  |
| GET | `/api/admin/integrations/slack` | app-admin |  |
| PUT | `/api/admin/integrations/slack` | app-admin |  |
| POST | `/api/admin/integrations/slack/sync-users` | app-admin |  |
| GET | `/api/admin/integrations/support-email` | app-admin |  |
| PUT | `/api/admin/integrations/support-email` | app-admin |  |
| GET | `/api/admin/integrations/teams-transcripts` | app-admin | caller's own data |
| PUT | `/api/admin/integrations/teams-transcripts` | app-admin | caller's own data |
| POST | `/api/admin/integrations/test/admin-salesforce` | app-admin |  |
| POST | `/api/admin/integrations/test/microsoft` | app-admin |  |
| POST | `/api/admin/integrations/test/okta` | app-admin |  |
| POST | `/api/admin/integrations/test/salesforce` | app-admin |  |
| POST | `/api/admin/integrations/test/smtp` | app-admin |  |
| GET | `/api/admin/integrations/transcripts` | app-admin |  |
| PUT | `/api/admin/integrations/transcripts` | app-admin |  |
| DELETE | `/api/admin/maintenance-window` | app-admin |  |
| PUT | `/api/admin/maintenance-window` | app-admin | caller's own data |
| GET | `/api/admin/rate-limit` | app-admin |  |
| PUT | `/api/admin/rate-limit` | app-admin |  |
| POST | `/api/admin/updates/check-now` | app-admin |  |
| DELETE | `/api/admin/updates/settings` | app-admin |  |
| GET | `/api/admin/updates/settings` | app-admin |  |
| PUT | `/api/admin/updates/settings` | app-admin |  |
| GET | `/api/admin/updates/status` | app-admin |  |

## `routes/admin/monitoring.ts` (13 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/admin/activities/:id/retry-sync` | app-admin |  |
| POST | `/api/admin/activities/retry-sync-batch` | app-admin |  |
| GET | `/api/admin/activity-health` | app-admin |  |
| PATCH | `/api/admin/activity-health/:id` | app-admin | caller's own data |
| GET | `/api/admin/audit` | app-admin |  |
| GET | `/api/admin/audit/summary` | app-admin |  |
| GET | `/api/admin/login-history` | app-admin |  |
| POST | `/api/admin/note-pushes/:id/retry` | app-admin |  |
| GET | `/api/admin/nudge-history` | admin | own records, app admin rule |
| DELETE | `/api/admin/sessions/:id` | app-admin |  |
| GET | `/api/admin/sync-history` | app-admin |  |
| GET | `/api/admin/sync-issues` | app-admin |  |
| POST | `/api/admin/sync-issues/:source/:id/resolve` | app-admin | caller's own data |

## `routes/admin/rules.ts` (18 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/teams/:teamId/attach-rate-fields` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/attach-rate-fields` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/attach-rate-fields/:fieldId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/attach-rate-fields/:fieldId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/keyword-rules` | admin | team scope, app admin rule, own records, page permission |
| POST | `/api/admin/teams/:teamId/keyword-rules` | admin | team scope, app admin rule, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/keyword-rules/:ruleId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/keyword-rules/:ruleId` | admin | team scope, app admin rule, own records, page permission |
| GET | `/api/admin/teams/:teamId/nudge-dismissals` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/nudge-dismissals/:userId/:ruleId` | admin | own records, team scope, page permission |
| GET | `/api/admin/teams/:teamId/nudge-rules` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/nudge-rules` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/nudge-rules/:ruleId` | admin | team scope, own records, page permission |
| PATCH | `/api/admin/teams/:teamId/nudge-rules/:ruleId` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/nudge-rules/:ruleId/preview` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/nudge-rules/:ruleId/translations` | admin | team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/nudge-rules/:ruleId/translations/:locale` | admin | team scope, own records, page permission |
| PUT | `/api/admin/teams/:teamId/nudge-rules/:ruleId/translations/:locale` | admin | team scope, own records, page permission |

## `routes/admin/salesStages.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/sales-stages` | app-admin |  |
| PUT | `/api/admin/sales-stages` | app-admin |  |

## `routes/admin/scheduling.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/scheduling` | app-admin |  |
| POST | `/api/admin/scheduling/:jobKey/run-now` | app-admin |  |
| PUT | `/api/admin/scheduling/pause` | app-admin | caller's own data |
| POST | `/api/admin/scheduling/recent-runs/clear` | app-admin |  |

## `routes/admin/system.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/db-health` | app-admin |  |
| GET | `/api/admin/health-overview` | app-admin |  |
| GET | `/api/admin/mcp-activity` | app-admin |  |
| GET | `/api/admin/mcp-config` | app-admin |  |
| PATCH | `/api/admin/mcp-config` | app-admin |  |
| POST | `/api/admin/run-migrations` | app-admin |  |
| PATCH | `/api/admin/scheduling/:jobKey` | app-admin |  |

## `routes/admin/teamMembers.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/teams/:teamId/users` | admin | team scope, own records, page permission |
| POST | `/api/admin/teams/:teamId/users` | admin | app admin rule, team scope, own records, page permission |
| DELETE | `/api/admin/teams/:teamId/users/:userId` | admin | own records, team scope, page permission |
| PATCH | `/api/admin/teams/:teamId/users/:userId/role` | admin | own records, app admin rule, team scope, page permission |

## `routes/admin/teams.ts` (12 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/teams` | admin | team scope |
| POST | `/api/admin/teams` | app-admin |  |
| DELETE | `/api/admin/teams/:teamId` | app-admin |  |
| PATCH | `/api/admin/teams/:teamId` | app-admin |  |
| POST | `/api/admin/teams/:teamId/clone` | app-admin | caller's own data |
| GET | `/api/admin/teams/:teamId/subteams` | app-admin |  |
| POST | `/api/admin/teams/:teamId/subteams` | app-admin |  |
| DELETE | `/api/admin/teams/:teamId/subteams/:subteamId` | app-admin |  |
| PATCH | `/api/admin/teams/:teamId/subteams/:subteamId` | app-admin |  |
| GET | `/api/admin/users/:userId/subteam-options` | app-admin |  |
| GET | `/api/admin/users/:userId/subteams` | app-admin | own records |
| PUT | `/api/admin/users/:userId/subteams` | app-admin | own records |

## `routes/admin/terminology.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/terminology` | app-admin |  |
| PUT | `/api/admin/terminology` | app-admin |  |
| POST | `/api/admin/terminology/preview` | app-admin |  |

## `routes/admin/themes.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/themes` | app-admin |  |
| POST | `/api/admin/themes` | app-admin |  |
| DELETE | `/api/admin/themes/:id` | app-admin |  |
| PATCH | `/api/admin/themes/:id` | app-admin |  |
| POST | `/api/admin/themes/:id/clone` | app-admin |  |
| POST | `/api/admin/themes/email-preview` | app-admin |  |

## `routes/admin/users.ts` (16 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/auth-policy` | app-admin |  |
| PUT | `/api/admin/auth-policy` | app-admin |  |
| GET | `/api/admin/okta-group-mappings` | app-admin |  |
| PUT | `/api/admin/okta-group-mappings` | app-admin |  |
| GET | `/api/admin/role-permissions` | app-admin |  |
| PUT | `/api/admin/role-permissions` | app-admin |  |
| GET | `/api/admin/users` | admin | team scope, app admin rule |
| POST | `/api/admin/users` | app-admin |  |
| PATCH | `/api/admin/users/:userId` | app-admin | own records |
| POST | `/api/admin/users/:userId/disable` | app-admin | caller's own data |
| POST | `/api/admin/users/:userId/enable` | app-admin |  |
| GET | `/api/admin/users/:userId/notification-prefs` | app-admin | own records |
| PUT | `/api/admin/users/:userId/notification-prefs` | app-admin | own records |
| POST | `/api/admin/users/:userId/reset-mfa` | app-admin |  |
| POST | `/api/admin/users/:userId/reset-password` | app-admin |  |
| POST | `/api/admin/users/:userId/verify-connection` | admin | own records, canManageUserAlignment() |

## `routes/admin/whatChanged.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| DELETE | `/api/admin/teams/:teamId/what-changed` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/what-changed` | admin | team scope, own records, page permission |
| PUT | `/api/admin/teams/:teamId/what-changed` | admin | team scope, own records, page permission |
| GET | `/api/admin/teams/:teamId/what-changed/activity-types` | admin | team scope, own records, page permission |
| GET | `/api/admin/what-changed/activity-types` | admin |  |
| GET | `/api/admin/what-changed/settings` | admin |  |
| PUT | `/api/admin/what-changed/settings` | app-admin |  |

## `routes/admin/workWeek.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/work-week-requests` | app-admin |  |
| POST | `/api/admin/work-week-requests/:id/approve` | app-admin | caller's own data |
| POST | `/api/admin/work-week-requests/:id/reject` | app-admin | caller's own data |

## `routes/ai.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/ai/classify` | session | rate limit, caller's own data |
| GET | `/api/ai/draft-description` | session | rate limit, team scope, own records |
| POST | `/api/ai/draft-description` | session | rate limit, team scope, own records |
| GET | `/api/ai/features` | session | rate limit, team scope, own records |
| POST | `/api/ai/link-suggestions` | session | rate limit, own records, app admin rule |
| POST | `/api/ai/notes-chat` | session | rate limit, own records |
| POST | `/api/ai/organize-note` | session | rate limit, own records, app admin rule |

## `routes/aiAdmin.ts` (10 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/ai` | app-admin |  |
| POST | `/api/admin/ai/models` | app-admin |  |
| POST | `/api/admin/ai/providers` | app-admin | caller's own data |
| DELETE | `/api/admin/ai/providers/:id` | app-admin |  |
| PATCH | `/api/admin/ai/providers/:id` | app-admin | caller's own data |
| POST | `/api/admin/ai/providers/:id/default` | app-admin |  |
| POST | `/api/admin/ai/providers/:id/test` | app-admin | caller's own data |
| PUT | `/api/admin/ai/routes` | app-admin |  |
| PUT | `/api/admin/ai/settings` | app-admin |  |
| GET | `/api/admin/ai/usage` | app-admin |  |

## `routes/aiAssessments.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/ai-assessments/activities/:id` | session | canSeeAssessmentScores() |
| POST | `/api/ai-assessments/activities/:id/run` | session | canSeeAssessmentScores() |

## `routes/aiNotes.ts` (9 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/ai-notes/activities/:id` | session | own records, canReadAiNote() |
| POST | `/api/ai-notes/activities/:id/generate` | session | own records, canReadAiNote() |
| POST | `/api/ai-notes/activities/:id/keep-all` | session | own records |
| DELETE | `/api/ai-notes/items/:itemId` | session | own records |
| PATCH | `/api/ai-notes/items/:itemId` | session | own records |
| POST | `/api/ai-notes/items/:itemId/copy-to-notes` | session | own records |
| GET | `/api/ai-notes/mine` | session | own records |
| GET | `/api/ai-notes/settings` | session | own records |
| PUT | `/api/ai-notes/settings` | session | caller's own data |

## `routes/auth.ts` (16 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/auth/change-password` | session | caller's own data |
| POST | `/auth/demo-access` | public | rate limit, own records |
| POST | `/auth/forgot-password` | public | rate limit |
| POST | `/auth/login` | public | rate limit |
| POST | `/auth/logout` | public | own records |
| GET | `/auth/me/logins` | session | own records |
| POST | `/auth/mfa/enroll` | public | rate limit |
| POST | `/auth/mfa/regenerate-backup-codes` | session | caller's own data |
| POST | `/auth/mfa/verify` | public | rate limit, own records |
| POST | `/auth/mfa/verify-enrollment` | public | rate limit, own records |
| POST | `/auth/reset-password` | public | own records |
| POST | `/auth/reset-password/verify` | public |  |
| POST | `/auth/reviewer-pass` | public | rate limit, own records |
| DELETE | `/auth/sessions` | session | own records |
| GET | `/auth/sessions` | session | own records |
| DELETE | `/auth/sessions/:id` | session | own records |

## `routes/auth/apiKeys.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/api-keys` | session | own records |
| POST | `/auth/api-keys` | session | app admin rule, own records |
| DELETE | `/auth/api-keys/:id` | session | own records |

## `routes/auth/azure.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/azure` | public | rate limit |
| GET | `/auth/azure/callback` | public | rate limit, own records |
| GET | `/auth/azure/configured` | public |  |

## `routes/auth/gong.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/gong` | app-admin | caller's own data |
| GET | `/auth/gong/callback` | public |  |

## `routes/auth/microsoft.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/microsoft` | session | caller's own data |
| GET | `/auth/microsoft/callback` | public |  |
| POST | `/auth/microsoft/disconnect` | session | own records |
| GET | `/auth/microsoft/status` | session | own records |

## `routes/auth/okta.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/callback` | public | rate limit, own records |
| GET | `/auth/okta` | public | rate limit |
| GET | `/auth/okta/configured` | public |  |

## `routes/auth/profile.ts` (24 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/fx-rates` | session |  |
| GET | `/auth/holiday-calendars` | session |  |
| GET | `/auth/me` | session | own records, app admin rule |
| PATCH | `/auth/me/default-subteam` | session | own records |
| PATCH | `/auth/me/default-team` | session | own records |
| GET | `/auth/me/holiday-calendars` | session | own records |
| PUT | `/auth/me/holiday-calendars` | session | own records |
| GET | `/auth/me/holidays` | session | own records |
| GET | `/auth/me/non-activity-keywords` | session | caller's own data |
| PATCH | `/auth/me/non-activity-keywords` | session | caller's own data |
| GET | `/auth/me/outlook-working-hours` | session | caller's own data |
| PATCH | `/auth/me/outlook-writeback` | session | caller's own data |
| GET | `/auth/me/preferred-currency` | session | caller's own data |
| PUT | `/auth/me/preferred-currency` | session | caller's own data |
| PATCH | `/auth/me/private-meetings-as-non-activity` | session | caller's own data |
| GET | `/auth/me/pto` | session | own records |
| POST | `/auth/me/pto` | session | caller's own data |
| DELETE | `/auth/me/pto/:date` | session | own records |
| GET | `/auth/me/teams` | session | own records |
| GET | `/auth/me/timezone` | session | caller's own data |
| PATCH | `/auth/me/timezone` | session | caller's own data |
| PATCH | `/auth/me/work-week` | session | own records |
| GET | `/auth/me/work-week-request` | session | own records |
| DELETE | `/auth/me/work-week-request/:id` | session | own records |

## `routes/auth/salesforce.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/auth/salesforce` | session | CRM: salesforce, own records |
| GET | `/auth/salesforce-admin` | app-admin | CRM: salesforce, caller's own data |
| POST | `/auth/salesforce-admin/disconnect` | app-admin |  |
| GET | `/auth/salesforce-admin/status` | app-admin |  |
| GET | `/auth/salesforce/callback` | public |  |
| POST | `/auth/salesforce/disconnect` | session | own records |
| GET | `/auth/salesforce/status` | session | own records |

## `routes/backup.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/admin/backup/export` | app-admin | caller's own data |
| POST | `/api/admin/backup/import` | app-admin | own records |
| DELETE | `/api/admin/backup/import/:token` | app-admin | own records |
| POST | `/api/admin/backup/import/:token/apply` | app-admin | own records |
| GET | `/api/admin/backup/info` | app-admin |  |
| PUT | `/api/admin/backup/reminder` | app-admin |  |

## `routes/criteriaiq.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| DELETE | `/api/criteriaiq/evaluation-link` | session | canChangeEvaluationLink(), own records, app admin rule |
| GET | `/api/criteriaiq/evaluation-link` | session | own records, canChangeEvaluationLink(), app admin rule |
| PUT | `/api/criteriaiq/evaluation-link` | session | canChangeEvaluationLink(), own records, app admin rule |
| GET | `/api/criteriaiq/projects` | session |  |
| GET | `/api/criteriaiq/projects/:id` | session |  |

## `routes/criteriaiqWebhook.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/webhooks/criteriaiq` | signed |  |

## `routes/crm.ts` (29 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/crm/accounts/:id/contacts` | session | rate limit |
| GET | `/api/crm/activity-link-status` | session | rate limit, team scope, own records, canViewActivityById(), canEditHubspotDeal() |
| GET | `/api/crm/evaluation-source` | session | caller's own data |
| GET | `/api/crm/evaluations/:relatedId` | session | rate limit |
| PATCH | `/api/crm/evaluations/:relatedId` | session | rate limit, canWriteHubspotDeals(), team scope |
| GET | `/api/crm/evaluations/picklist-values` | session | rate limit |
| GET | `/api/crm/features` | session |  |
| POST | `/api/crm/field-prepend` | session | rate limit, canWriteHubspotDeals(), team scope |
| GET | `/api/crm/field-prepend/meta` | session | rate limit |
| GET | `/api/crm/me` | session | own records |
| GET | `/api/crm/me/tz` | session | caller's own data |
| GET | `/api/crm/opportunities/:id/assigned-se` | session | rate limit, team scope, own records, canEditHubspotDeal() |
| PATCH | `/api/crm/opportunities/:id/assigned-se` | session | rate limit, team scope, own records, canEditHubspotDeal() |
| GET | `/api/crm/opportunities/:id/field` | session | rate limit, own records, canEditHubspotDeal() |
| PATCH | `/api/crm/opportunities/:id/field` | session | rate limit, team scope, own records, canEditHubspotDeal() |
| GET | `/api/crm/opportunities/:id/related` | session | rate limit |
| GET | `/api/crm/picklists/opportunity/assigned-se` | session | rate limit, team scope, own records |
| GET | `/api/crm/preview/:type/:id` | session | rate limit, team scope |
| GET | `/api/crm/provider` | session |  |
| GET | `/api/crm/search/accounts` | session | rate limit |
| GET | `/api/crm/search/campaigns` | session | rate limit |
| GET | `/api/crm/search/contacts` | session | rate limit |
| GET | `/api/crm/search/from-attendees` | session | rate limit |
| GET | `/api/crm/search/leads` | session | rate limit |
| GET | `/api/crm/search/opportunities` | session | rate limit |
| GET | `/api/crm/stage-outcomes` | session |  |
| POST | `/api/crm/suggestions/by-attendees` | session | rate limit |
| GET | `/api/crm/tickets/refresh` | session | rate limit, canViewActivityById() |
| GET | `/api/crm/tickets/search` | session | rate limit, team scope |

## `routes/dashboards.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/fx-status` | session |  |
| GET | `/api/dashboards/nav-prefs` | session | own records |
| PUT | `/api/dashboards/nav-prefs` | session |  |
| GET | `/api/dashboards/presets` | session | own records |
| POST | `/api/dashboards/presets` | session | own records |
| DELETE | `/api/dashboards/presets/:id` | session | own records |

## `routes/dashboards/activity.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/account-concentration` | dashboard: concentration | own records, team scope |
| GET | `/api/dashboards/activity-mix` | dashboard: mix | own records, team scope |
| GET | `/api/dashboards/burn` | dashboard: burn | team scope, own records |
| GET | `/api/dashboards/products-breakdown` | dashboard: productsBreakdown | own records, team scope |
| GET | `/api/dashboards/wow-delta` | dashboard: wow | own records, team scope |

## `routes/dashboards/aiAssessments.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/ai-assessments` | dashboard: aiAssessments | team scope, own records |
| GET | `/api/dashboards/one-to-one-prep` | dashboard: aiAssessments | team scope, own records |
| GET | `/api/dashboards/skill-gaps` | dashboard: aiAssessments | team scope, page permission, own records |

## `routes/dashboards/attachRate.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/attach-rate` | dashboard: attachRate | team scope, own records |
| GET | `/api/dashboards/attach-rate-breakdown` | dashboard: attachRate | team scope, own records |

## `routes/dashboards/capacity.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/breakdown` | dashboard: breakdown | team scope, own records |
| GET | `/api/dashboards/capacity-trend` | dashboard: capacityTrend | own records, team scope |
| GET | `/api/dashboards/heatmap` | dashboard: heatmap | own records, team scope |
| GET | `/api/dashboards/plan-vs-actual` | dashboard: planVsActual | own records, team scope |
| GET | `/api/dashboards/this-week-capacity` | dashboard: thisWeek | team scope, own records |

## `routes/dashboards/costs.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/most-expensive` | session | own records |
| GET | `/api/dashboards/project-costing` | dashboard: projectCosting | own records, team scope |
| GET | `/api/dashboards/user-leaderboard` | session | own records |

## `routes/dashboards/coverageGaps.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/coverage-gaps` | dashboard: coverageGaps | own records, team scope |

## `routes/dashboards/dealDiscovery.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/deal-discovery` | role: leader,admin | team scope, own records, page permission |
| POST | `/api/dashboards/deal-discovery` | role: leader,admin | team scope, own records, page permission |

## `routes/dashboards/demoFollowThrough.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/demo-follow-through` | dashboard: demoFollowThrough | Demos on, own records, demos access, team scope |

## `routes/dashboards/demoOutcomes.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/demo-outcomes` | dashboard: demoOutcomes | Demos on, team scope, own records |

## `routes/dashboards/demos.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/demos` | dashboard: demos | Demos on, own records, demos access, leader of the team, team scope |
| GET | `/api/dashboards/demos-orphaned` | dashboard: demosOrphaned | Demos on, own records, team scope |

## `routes/dashboards/health.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/logging-compliance` | dashboard: compliance | own records, team scope |
| GET | `/api/dashboards/logging-entry-heatmap` | dashboard: compliance | own records, team scope |
| GET | `/api/dashboards/logging-lag` | dashboard: lag | own records, team scope |
| GET | `/api/dashboards/outlook-disconnected` | dashboard: outlookDisconnected | own records, team scope |
| GET | `/api/dashboards/sf-disconnected` | dashboard: sfDisconnected | own records, team scope |

## `routes/dashboards/history.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/history-accounts` | session | team scope |
| GET | `/api/dashboards/history-coverage` | session | team scope |
| GET | `/api/dashboards/history-overview` | session | team scope |

## `routes/dashboards/manager.ts` (9 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/closed-lost-review` | dashboard: closedLostReview | team scope, own records |
| GET | `/api/dashboards/closed-lost-review/ai` | role: leader,admin | team scope, own records, page permission |
| POST | `/api/dashboards/closed-lost-review/ai` | role: leader,admin | team scope, own records, page permission |
| GET | `/api/dashboards/closed-lost-review/ai-status` | role: leader,admin | team scope, own records, page permission |
| DELETE | `/api/dashboards/closed-lost-review/dismiss` | role: leader,admin | team scope, own records, page permission |
| POST | `/api/dashboards/closed-lost-review/dismiss` | role: leader,admin | team scope, own records, page permission |
| GET | `/api/dashboards/manager-rollup` | session | app admin rule, own records |
| GET | `/api/dashboards/team-activity-deep-dive` | dashboard: teamActivityDeepDive | team scope, own records |
| GET | `/api/dashboards/won-without-poc` | dashboard: wonWithoutPoc | team scope, own records |

## `routes/dashboards/oneToOne.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/one-to-one` | session | caller's own data |
| GET | `/api/dashboards/one-to-one/people` | session | caller's own data |

## `routes/dashboards/opportunityData.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/anomalies` | role: leader,admin | team scope, own records, page permission |
| POST | `/api/dashboards/anomalies/summary` | role: leader,admin | team scope, own records, page permission |
| GET | `/api/dashboards/my-acv-impact` | session |  |
| POST | `/api/dashboards/refresh-opp-snapshots` | session | caller's own data |
| GET | `/api/dashboards/refresh-opp-snapshots/status` | session | caller's own data |
| GET | `/api/dashboards/stage-forecast-options` | session | own records |

## `routes/dashboards/playbookUsage.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/playbook-usage` | dashboard: playbookUsage | Demos on, team scope, own records |

## `routes/dashboards/productFit.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/product-fit` | dashboard: productFit | Demos on, team scope, own records |

## `routes/dashboards/revenue.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/revenue/cost-per-acv` | dashboard: costPerAcv | own records, team scope |
| GET | `/api/dashboards/revenue/opp-roi` | dashboard: oppRoi | own records, team scope |

## `routes/dashboards/salesTeam.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/sales-team-breakdown` | dashboard: sales_team_breakdown | team scope, own records |

## `routes/dashboards/seWinRate.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/dashboards/se-win-rate` | dashboard: seWinRate | own records, team scope |

## `routes/demoBrief.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/:id/brief` | session | Demos on, own records |
| POST | `/api/demos/:id/brief` | session | Demos on, caller's own data |

## `routes/demoContentAdd.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/demos/content/discovery-questions` | session | Demos on, team scope, own records |
| DELETE | `/api/demos/content/discovery-questions/:id` | session | Demos on, canDeleteContent(), own records |
| POST | `/api/demos/content/outcomes` | session | Demos on, team scope, own records |
| DELETE | `/api/demos/content/outcomes/:id` | session | Demos on, canDeleteContent(), own records |
| POST | `/api/demos/content/pains` | session | Demos on, team scope, own records |
| DELETE | `/api/demos/content/pains/:id` | session | Demos on, canDeleteContent(), own records |

## `routes/demoLibrary.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/library` | session | Demos on, team scope |
| GET | `/api/demos/library/docs` | session | Demos on, team scope |

## `routes/demoProjects.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/:id/projects` | session | Demos on, team scope, own records |

## `routes/demoRun.ts` (9 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/:id/run` | session | Demos on, canAskRescue(), own records, canSeeDemo(), demos access |
| PATCH | `/api/demos/:id/run` | session | Demos on, own records, canSeeDemo(), demos access |
| POST | `/api/demos/:id/run/ask` | session | Demos on, own records, canSeeDemo(), demos access |
| GET | `/api/demos/:id/run/docs` | session | Demos on, own records, canSeeDemo(), demos access |
| POST | `/api/demos/:id/run/end` | session | Demos on, own records, canSeeDemo(), demos access |
| POST | `/api/demos/:id/run/pause` | session | Demos on, own records, canSeeDemo(), demos access |
| POST | `/api/demos/:id/run/reset` | session | Demos on, own records, canSeeDemo(), demos access |
| POST | `/api/demos/:id/run/resume` | session | Demos on, own records, canSeeDemo(), demos access |
| POST | `/api/demos/:id/run/start` | session | Demos on, own records, canSeeDemo(), demos access |

## `routes/demoTemplates.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/templates` | session | Demos on, team scope, own records, app admin rule, page permission, canManage() |
| POST | `/api/demos/templates` | session | Demos on, team scope, canManage(), page permission, app admin rule, own records |
| DELETE | `/api/demos/templates/:id` | session | Demos on, canManage(), page permission, app admin rule, own records |
| PATCH | `/api/demos/templates/:id` | session | Demos on, canManage(), page permission, app admin rule, own records |

## `routes/demoTranscript.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| DELETE | `/api/demos/:id/transcript` | session | Demos on, own records |
| GET | `/api/demos/:id/transcript` | session | Demos on, own records |
| PUT | `/api/demos/:id/transcript` | session | Demos on, own records |

## `routes/demoWrapup.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/:id/wrapup` | session | Demos on, own records |
| POST | `/api/demos/:id/wrapup` | session | Demos on, own records |
| POST | `/api/demos/:id/wrapup/fill` | session | Demos on, own records |

## `routes/demos.ts` (19 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos` | session | Demos on, own records |
| POST | `/api/demos` | session | Demos on, team scope, own records |
| DELETE | `/api/demos/:id` | session | Demos on, own records, canSeeDemo() |
| GET | `/api/demos/:id` | session | Demos on, own records, app admin rule, canSeeDemo() |
| PATCH | `/api/demos/:id` | session | Demos on, own records, canSeeDemo() |
| PUT | `/api/demos/:id/activity` | session | Demos on, own records, canSeeDemo() |
| GET | `/api/demos/:id/activity-candidates` | session | Demos on, own records, canSeeDemo() |
| GET | `/api/demos/:id/assessment` | session | Demos on, canSeeDemo(), own records |
| PATCH | `/api/demos/:id/assessment/leader` | session | Demos on, canSeeDemo(), own records |
| POST | `/api/demos/:id/assessment/run` | session | Demos on, own records, canSeeDemo() |
| GET | `/api/demos/:id/coaching-patterns` | session | Demos on, canSeeDemo(), own records, leader of the team, page permission |
| GET | `/api/demos/:id/history` | session | Demos on, team scope, canSeeDemo() |
| PATCH | `/api/demos/:id/review` | session | Demos on, own records, canSeeDemo() |
| GET | `/api/demos/:id/review/choices` | session | Demos on, own records, canSeeDemo() |
| GET | `/api/demos/activity/:activityId` | session | Demos on, own records |
| GET | `/api/demos/crm-snapshot` | session | Demos on, team scope, own records |
| GET | `/api/demos/meetings` | session | Demos on, own records |
| GET | `/api/demos/notes` | session | Demos on, own records |
| GET | `/api/demos/options` | session | Demos on, team scope |

## `routes/effortApi.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/v1/effort` | api-key | team scope, own records |
| GET | `/api/v1/effort/activity-types` | api-key | team scope, own records |
| POST | `/api/v1/effort/project-activities` | api-key | team scope, own records |
| POST | `/api/v1/effort/project-counts` | api-key | team scope, own records |

## `routes/firstRun.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/first-run/admin` | setup-token | app admin rule |
| GET | `/api/first-run/status` | public |  |

## `routes/flightDeck.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/flight-deck` | session | own records |
| PATCH | `/api/flight-deck/items/:itemId/complete` | session | own records |
| PATCH | `/api/flight-deck/preference` | session | caller's own data |

## `routes/gong.ts` (9 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/gong/activities/:id/calls` | session | canReadTranscript(), canLinkGongCalls(), canViewActivity() |
| POST | `/api/gong/activities/:id/calls` | session | canLinkGongCalls(), canViewActivity() |
| DELETE | `/api/gong/activities/:id/calls/:callId` | session | canLinkGongCalls(), canViewActivity() |
| GET | `/api/gong/activities/:id/calls/:callId/transcript` | session | canReadTranscript(), canViewActivity() |
| GET | `/api/gong/activities/:id/search` | session | canViewActivity() |
| GET | `/api/gong/activities/:id/suggestions` | session | canViewActivity() |
| GET | `/api/gong/provider` | session | canViewActivity() |
| GET | `/api/gong/status` | session | caller's own data |
| GET | `/api/gong/week` | session | own records |

## `routes/gongWebhook.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/webhooks/gong` | signed |  |

## `routes/history.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/history/by-sf` | session | rate limit, team scope |
| GET | `/api/history/me` | session | rate limit, own records |
| GET | `/api/history/status` | session | rate limit, caller's own data |

## `routes/index.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/demos/settings` | session |  |
| GET | `/api/me` | session |  |
| GET | `/api/terminology` | session |  |

## `routes/mcp.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/mcp` | api-key | team scope, own records |
| POST | `/api/mcp` | api-key | team scope, own records |

## `routes/non-activities.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/non-activities` | session | own records |
| POST | `/api/non-activities` | session | caller's own data |
| DELETE | `/api/non-activities/:outlookEventId` | session | own records |

## `routes/notes.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/notes` | session | own records, app admin rule, canViewActivity() |
| POST | `/api/notes` | session | canViewActivity() |
| DELETE | `/api/notes/:id` | session | own records, app admin rule |
| PATCH | `/api/notes/:id` | session | own records, app admin rule |
| POST | `/api/notes/:id/push` | session | own records, app admin rule |

## `routes/notifications.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/notifications` | session | own records |
| DELETE | `/api/notifications/:id` | session | own records |
| PATCH | `/api/notifications/:id/read` | session | own records |
| POST | `/api/notifications/clear-all` | session | caller's own data |
| GET | `/api/notifications/prefs` | session | own records |
| PUT | `/api/notifications/prefs` | session | own records |
| POST | `/api/notifications/read-all` | session | own records |

## `routes/nudges.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/nudges` | session | own records |
| POST | `/api/nudges/dismiss` | session | caller's own data |
| POST | `/api/nudges/mark-read` | session | caller's own data |

## `routes/outlook.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/outlook/calendar` | session | own records, app admin rule |
| POST | `/api/outlook/refresh` | session | own records |
| GET | `/api/outlook/status` | session | own records |
| GET | `/api/outlook/suggestions` | session | own records, app admin rule, Demos on |
| PATCH | `/api/outlook/suggestions/:eventId/override` | session | own records |
| POST | `/api/outlook/suggestions/:eventId/recompute` | session | own records |
| GET | `/api/outlook/writeback-config` | session | caller's own data |

## `routes/playbooks/approval.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/playbooks/approval/:kind/:id` | playbooks | Demos on, own records, canEditContent(), canDeleteContent() |

## `routes/playbooks/demoCompetitors.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-competitor-cards` | playbooks | Demos on |
| POST | `/api/playbooks/demo-competitor-cards` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-competitor-cards/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-competitor-cards/:id` | playbooks | Demos on, caller's own data |
| POST | `/api/playbooks/demo-competitor-cards/reorder` | playbooks | Demos on |
| GET | `/api/playbooks/demo-competitor-cards/summary` | playbooks | Demos on |

## `routes/playbooks/demoDiscovery.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-discovery-questions` | playbooks | Demos on |
| POST | `/api/playbooks/demo-discovery-questions` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-discovery-questions/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-discovery-questions/:id` | playbooks | Demos on, caller's own data |
| POST | `/api/playbooks/demo-discovery-questions/reorder` | playbooks | Demos on |
| POST | `/api/playbooks/demo-discovery-questions/starter` | playbooks | Demos on, caller's own data |
| GET | `/api/playbooks/demo-discovery-questions/summary` | playbooks | Demos on |

## `routes/playbooks/demoObjections.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-objections` | playbooks | Demos on |
| POST | `/api/playbooks/demo-objections` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-objections/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-objections/:id` | playbooks | Demos on, caller's own data |
| POST | `/api/playbooks/demo-objections/reorder` | playbooks | Demos on |
| GET | `/api/playbooks/demo-objections/summary` | playbooks | Demos on |

## `routes/playbooks/demoOpenQuestions.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-open-questions` | playbooks | Demos on |
| POST | `/api/playbooks/demo-open-questions` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-open-questions/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-open-questions/:id` | playbooks | Demos on, caller's own data |
| POST | `/api/playbooks/demo-open-questions/starter` | playbooks | Demos on, caller's own data |

## `routes/playbooks/demoOutcomes.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-outcomes` | playbooks | Demos on |
| POST | `/api/playbooks/demo-outcomes` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-outcomes/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-outcomes/:id` | playbooks | Demos on, caller's own data |

## `routes/playbooks/demoPains.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-pains` | playbooks | Demos on |
| POST | `/api/playbooks/demo-pains` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-pains/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-pains/:id` | playbooks | Demos on, caller's own data |

## `routes/playbooks/demoPrepSteps.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-prep-steps` | playbooks | Demos on |
| POST | `/api/playbooks/demo-prep-steps` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-prep-steps/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-prep-steps/:id` | playbooks | Demos on, caller's own data |
| PUT | `/api/playbooks/demo-prep-steps/order` | playbooks | Demos on |

## `routes/playbooks/demoRescue.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-rescue-answers` | playbooks | Demos on |
| POST | `/api/playbooks/demo-rescue-answers` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-rescue-answers/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-rescue-answers/:id` | playbooks | Demos on, caller's own data |

## `routes/playbooks/demoReviewChoices.ts` (5 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-review-choices` | playbooks | Demos on |
| POST | `/api/playbooks/demo-review-choices` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-review-choices/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-review-choices/:id` | playbooks | Demos on, caller's own data |
| PUT | `/api/playbooks/demo-review-choices/order` | playbooks | Demos on |

## `routes/playbooks/demoRoles.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-roles` | playbooks | Demos on |
| POST | `/api/playbooks/demo-roles` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-roles/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-roles/:id` | playbooks | Demos on, caller's own data |

## `routes/playbooks/demoSteps.ts` (6 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-steps` | playbooks | Demos on |
| POST | `/api/playbooks/demo-steps` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-steps/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-steps/:id` | playbooks | Demos on, caller's own data |
| POST | `/api/playbooks/demo-steps/reorder` | playbooks | Demos on |
| GET | `/api/playbooks/demo-steps/summary` | playbooks | Demos on |

## `routes/playbooks/demoStories.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-stories` | playbooks | Demos on |
| POST | `/api/playbooks/demo-stories` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-stories/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-stories/:id` | playbooks | Demos on, caller's own data |

## `routes/playbooks/demoUseCases.ts` (7 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-use-cases` | playbooks | Demos on |
| POST | `/api/playbooks/demo-use-cases` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-use-cases/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-use-cases/:id` | playbooks | Demos on, caller's own data |
| GET | `/api/playbooks/demo-use-cases/ask-targets` | playbooks | Demos on |
| POST | `/api/playbooks/demo-use-cases/reorder` | playbooks | Demos on |
| GET | `/api/playbooks/demo-use-cases/summary` | playbooks | Demos on |

## `routes/playbooks/demoValueStatements.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/demo-value-statements` | playbooks | Demos on |
| POST | `/api/playbooks/demo-value-statements` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/demo-value-statements/:id` | playbooks | Demos on |
| PATCH | `/api/playbooks/demo-value-statements/:id` | playbooks | Demos on, caller's own data |

## `routes/playbooks/docSources.ts` (8 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/doc-sources` | playbooks | Demos on |
| POST | `/api/playbooks/doc-sources` | playbooks | Demos on, caller's own data |
| DELETE | `/api/playbooks/doc-sources/:id` | playbooks | Demos on |
| GET | `/api/playbooks/doc-sources/:id` | playbooks | Demos on |
| PUT | `/api/playbooks/doc-sources/:id` | playbooks | Demos on, caller's own data |
| GET | `/api/playbooks/doc-sources/:id/pages` | playbooks | Demos on |
| POST | `/api/playbooks/doc-sources/:id/sync` | playbooks | Demos on, rate limit |
| GET | `/api/playbooks/doc-sources/search` | playbooks | Demos on, rate limit |

## `routes/playbooks/index.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/products` | playbooks | Demos on |

## `routes/playbooks/products.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/playbooks/products` | playbooks |  |
| DELETE | `/api/playbooks/products/:id` | playbooks |  |
| PATCH | `/api/playbooks/products/:id` | playbooks | caller's own data |
| GET | `/api/playbooks/products/catalog` | playbooks |  |

## `routes/playbooks/productsImport.ts` (3 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/products/criteriaiq-import` | playbooks |  |
| POST | `/api/playbooks/products/criteriaiq-import` | playbooks |  |
| GET | `/api/playbooks/products/criteriaiq-import/status` | playbooks |  |

## `routes/playbooks/setup.ts` (1 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/playbooks/setup` | playbooks |  |

## `routes/salesforce.ts` (29 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/salesforce/accounts/:id/contacts` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/activity-link-status` | session | rate limit, CRM: salesforce, canViewActivityById(), own records |
| GET | `/api/salesforce/evaluations/:relatedId` | session | rate limit, CRM: salesforce, own records |
| PATCH | `/api/salesforce/evaluations/:relatedId` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/evaluations/picklist-values` | session | rate limit, CRM: salesforce, own records |
| POST | `/api/salesforce/field-prepend` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/field-prepend/meta` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/me/tz` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/opportunities/:id/assigned-se` | session | rate limit, CRM: salesforce, own records |
| PATCH | `/api/salesforce/opportunities/:id/assigned-se` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/opportunities/:id/field` | session | rate limit, CRM: salesforce, own records |
| PATCH | `/api/salesforce/opportunities/:id/field` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/opportunities/:id/related` | session | rate limit, CRM: salesforce, own records |
| POST | `/api/salesforce/opportunities/accounts` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/picklists/opportunity/assigned-se` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/preview/:type/:id` | session | rate limit, CRM: salesforce, team scope |
| GET | `/api/salesforce/search/accounts` | session | rate limit, CRM: salesforce, caller's own data |
| GET | `/api/salesforce/search/campaigns` | session | rate limit, CRM: salesforce, caller's own data |
| GET | `/api/salesforce/search/contacts` | session | rate limit, CRM: salesforce, caller's own data |
| GET | `/api/salesforce/search/from-attendees` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/search/leads` | session | rate limit, CRM: salesforce, caller's own data |
| GET | `/api/salesforce/search/opportunities` | session | rate limit, CRM: salesforce, caller's own data |
| GET | `/api/salesforce/search/users` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/sobjects` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/sobjects/:sobject/fields` | session | rate limit, CRM: salesforce, own records |
| POST | `/api/salesforce/suggestions/by-attendees` | session | rate limit, CRM: salesforce, own records |
| GET | `/api/salesforce/tickets/refresh` | session | rate limit, CRM: salesforce, canViewActivityById(), own records |
| GET | `/api/salesforce/tickets/search` | session | rate limit, CRM: salesforce |
| GET | `/api/salesforce/users` | session | rate limit, CRM: salesforce, own records |

## `routes/scheduling.ts` (2 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/scheduling/refresh` | session | rate limit, own records, app admin rule |
| GET | `/api/scheduling/week` | session | own records, app admin rule |

## `routes/setup.ts` (11 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| POST | `/api/setup/ai-provider` | setup-token |  |
| POST | `/api/setup/create-admin` | setup-token | team scope, app admin rule |
| POST | `/api/setup/crm-provider` | setup-token |  |
| GET | `/api/setup/generate-key` | setup-token |  |
| POST | `/api/setup/migrate` | setup-token |  |
| GET | `/api/setup/status` | public |  |
| POST | `/api/setup/test-ai-provider` | setup-token |  |
| POST | `/api/setup/test-db` | setup-token |  |
| POST | `/api/setup/test-okta` | setup-token |  |
| POST | `/api/setup/test-salesforce` | setup-token |  |
| POST | `/api/setup/verify-token` | setup-token |  |

## `routes/teams.ts` (14 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/teams` | session | own records, app admin rule |
| GET | `/api/teams/:teamId/activity-type-subtypes` | session | team scope |
| GET | `/api/teams/:teamId/activity-types` | session | team scope |
| GET | `/api/teams/:teamId/announcements` | role: leader,admin | team scope, own records, page permission |
| POST | `/api/teams/:teamId/announcements` | role: leader,admin | canPostAnnouncementTarget(), team scope, app admin rule, own records, page permission |
| DELETE | `/api/teams/:teamId/announcements/:id` | role: leader,admin | own records, app admin rule, team scope, page permission |
| PATCH | `/api/teams/:teamId/announcements/:id` | role: leader,admin | canPostAnnouncementTarget(), team scope, app admin rule, own records, page permission |
| GET | `/api/teams/:teamId/guide-distinctions` | session | team scope |
| GET | `/api/teams/:teamId/members` | session | own records, app admin rule, team scope |
| GET | `/api/teams/:teamId/nudge-rules` | session | team scope |
| GET | `/api/teams/:teamId/products` | session | team scope |
| GET | `/api/teams/:teamId/sf-field-mappings` | session | team scope |
| GET | `/api/teams/:teamId/subteams` | session | own records, app admin rule, team scope |
| GET | `/api/teams/:teamId/subteams/:subteamId/members` | session | team scope, own records, canPostAnnouncementTarget(), app admin rule, page permission |

## `routes/templates.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/templates` | session | own records |
| POST | `/api/templates` | session | caller's own data |
| DELETE | `/api/templates/:id` | session | own records |
| PATCH | `/api/templates/:id` | session | own records |

## `routes/themes.ts` (4 endpoints)

| Method | Path | Auth | Also checks |
|--------|------|------|-------------|
| GET | `/api/themes` | session |  |
| GET | `/api/themes/active` | public | caller's own data |
| GET | `/api/themes/login-logo` | public |  |
| GET | `/api/themes/support-email` | public |  |

<!-- END AUTOGEN -->
