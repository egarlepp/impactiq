# ImpactIQ Database Schema

This document describes the Postgres schema that backs ImpactIQ. The source of truth is `drizzle/schema.ts`; the tables and enums below are generated from it by `npx tsx scripts/gen-db-schema.mjs --write`. Migrations live in `drizzle/migrations/` and are applied at server boot by `runMigrations()` in `src/server/db/index.ts`.

---

## Overview

- **Engine**: Postgres (containerized via `docker-compose.yml`; no Neon).
- **151 tables**, 1,440+ columns, 270+ foreign keys.
- **All primary keys are `uuid`** with `defaultRandom()` unless explicitly composite.
- **Soft delete** via `is_archived` boolean on `activities`. Other tables hard-delete with `ON DELETE CASCADE` where appropriate.
- **JSONB** columns: `nudge_rules.trigger_config` (shape varies by trigger type), `app_themes.colors` (Tailwind-style palette), `system_settings.value` (config-bucket pattern).
- **Migrations are files.** Since v1.560 a migration is one new `drizzle/migrations/NNNN_name.sql`, applied in file-name order and tracked by name (`drizzle.__drizzle_migrations.tag`, `src/server/db/migrationFiles.ts`). `meta/_journal.json` is frozen at `0227_demo_run_auto_ended` and only names rows applied before then; never add an entry.
- **`password_history`** (migration 0142) holds the last few password hashes per `password`-auth user so `setUserPassword()` can reject reuse; `users.password_changed_at` drives the 90-day expiry check. `nudge_rules.name` (migration 0143) is an admin-editable display name distinguishing rules that share a `trigger_type`.
- **Recent additions (0145–0151)**: `activities.marketing_event_name` (0145); `activity_crm_tickets` — Support Ticket attachments, ImpactIQ-only, never part of the SF write-back (0146); `activities.crm_what_deleted`/`crm_who_deleted`/`crm_related_deleted`/`crm_disconnect_checked_at` — Activities Disconnected from SF (0147); `opp_review_dismissals` — the Closed Lost – Needs Review dashboard's per-Opportunity dismiss state (0148); the theme "palette" singleton was retired and promoted into a real `app_themes` row, so `app_themes` is now the single source of truth for every color/logo/email-header combination — see CLAUDE.md §14 (0149); `announcements` + `announcement_dismissals` — team broadcast messages surfaced in the header banner and notification bell (0150); `announcements.icon`/`icon_color_light`/`icon_color_dark` plus the matching pair on `notifications` — custom per-announcement header-banner icon (0151).
- **Recent additions (0152–0157)**: the fresh-install default theme renamed to "Default" (0152); default icons/colors on the ten seeded activity types (0153); `criteriaiq_evaluation_links` — a chosen CriteriaIQ project per CRM Evaluation record (0154); `hubspot_owners` — the HubSpot portal's owners, used to match ImpactIQ users by email (0155); `ai_providers`, `ai_feature_routes`, `ai_requests`, `ai_classification_cache` — the multi-provider AI Assistant (0156); `hubspot_owners.teams` — each owner's HubSpot teams, used as departments (0157).
- **Recent additions (0247–0250)**: `ai_classification_cache.activity_type_subtype_id` — the Subtype the AI suggested with a type (0247); `what_changed_summaries` — one saved AI summary per team and week (0248); `closed_lost_ai_reviews` — one saved AI review per team and lost deal (0249); `deal_discovery_reads` — what Discovery Check found in each call of a deal, one row per team, deal and call (0250). A theme's phase colors and card title bar look are names inside `app_themes.colors` (`demoPhaseColors`, `cardBarLook`), so they needed no migration.
- **CRM-neutral columns.** ImpactIQ talks to one CRM per install (Salesforce, HubSpot, or none — `system_settings.crm_provider`). Columns and tables that hold data for any CRM are named `crm_*` (`activities.crm_what_id`, `crm_record_id`, `crm_field_mappings`, `crm_users`, `crm_historical_*`, `activity_crm_tickets`, …; renamed from `sf_*` in v1.411–v1.413) and hold whichever CRM's ids the install uses; Salesforce-only tables (`sf_event_type_config`, `sf_user_names`, `sf_object_owner_cache`) keep `sf_*`; `crm_field_mappings.crm_object` holds the CRM's own object name (`Event`/`Opportunity` on Salesforce, `meetings`/`deals`/`0-970` on HubSpot). See `docs/crm.md`.

## Domain map

```
┌────────────────────────────────────────────────────────────┐
│                       Users / Auth                          │
│  users  ─┬─→  team_members ─→ teams                         │
│          ├─→  user_integrations (per-provider OAuth tokens) │
│          ├─→  user_notification_prefs                       │
│          └─→  okta_group_role_mappings (via teams.id)       │
│                                                              │
│       role_permissions (matrix — role × page_key)            │
└──┬─────────────────────────────────────────────────────────┘
   │
   ▼
┌────────────────────────────────────────────────────────────┐
│                          Teams                              │
│  teams ─┬─→ team_activity_types ─→ activities               │
│         ├─→ crm_field_mappings   (via junction)              │
│         ├─→ keyword_rules       (via junction)              │
│         ├─→ nudge_rules         (via junction)              │
│         ├─→ sf_event_type_config                            │
│         └─→ capacity_groups ─→ capacity_group_members → users
└────────────────────────────────────────────────────────────┘
```

Junction tables (`*_teams`) let one activity type / mapping / rule apply to multiple teams without duplicating rows. See [Junction tables](#junction-tables) below.

## Domain ER diagrams

### Users / Auth

```mermaid
erDiagram
  users ||--o{ team_members : "member of"
  users ||--o{ user_integrations : "owns OAuth tokens"
  users ||--|| user_notification_prefs : "has prefs"
  users }o--|| teams : "default_team_id"
  teams ||--o{ team_members : "has"
  teams ||--o{ okta_group_role_mappings : "target"
  role_permissions {
    role role PK
    text page_key PK
    boolean has_access
  }
```

### Activities

```mermaid
erDiagram
  users ||--o{ activities : "creates"
  teams ||--o{ activities : "owns"
  team_activity_types ||--o{ activities : "classifies"
  teams ||--o{ team_activity_types : "defines"
  teams ||--o{ sf_event_type_config : "picklist values"
  activities {
    uuid id PK
    uuid user_id FK
    uuid team_id FK
    uuid activity_type_id FK
    text title
    activity_status status
    timestamptz start_datetime
    timestamptz end_datetime
    decimal effort_hours
    text outlook_event_id
    text crm_what_id
    crm_sync_status crm_sync_status
    boolean is_archived
  }
```

### AI / Rules

```mermaid
erDiagram
  teams ||--o{ keyword_rules : "team rules"
  teams ||--o{ nudge_rules : "team rules"
  users ||--o{ nudge_dismissals : "dismisses"
  nudge_rules ||--o{ nudge_dismissals : "dismissed via"
  team_activity_types ||--o{ keyword_rules : "classifies as"
  keyword_rules {
    uuid id PK
    text[] keywords
    match_field match_field
    integer priority
  }
  nudge_rules {
    uuid id PK
    nudge_trigger_type trigger_type
    jsonb trigger_config
    text message_template
  }
```

### Capacity & Notifications

```mermaid
erDiagram
  teams ||--o{ capacity_groups : "defines"
  capacity_groups ||--o{ capacity_group_members : "members"
  users ||--o{ capacity_group_members : "membership"
  users ||--o{ notifications : "recipient"
  teams ||--o{ notifications : "scoped to"
  capacity_groups {
    uuid id PK
    decimal target_hours_per_week
    capacity_method capacity_method
  }
  notifications {
    uuid id PK
    text kind
    text message
    boolean is_read
    text dedupe_key
  }
```

## Junction tables

Four `*_teams` tables share a configuration resource across multiple teams without duplicating rows:

| Junction table | Composite PK | Configuration table |
|----------------|--------------|---------------------|
| `activity_type_teams` | `(activity_type_id, team_id)` | `team_activity_types` |
| `keyword_rule_teams` | `(keyword_rule_id, team_id)` | `keyword_rules` |
| `nudge_rule_teams` | `(nudge_rule_id, team_id)` | `nudge_rules` |
| `crm_field_mapping_teams` | `(crm_field_mapping_id, team_id)` | `crm_field_mappings` |

All four cascade-delete on either side. The pattern was introduced in migration `0005_team_assignment_junction_tables.sql` to let an admin reuse a keyword rule (e.g. matching "Demo") across the Sales Engineering and Channel teams without copy-paste.

## JSONB column shapes

### `nudge_rules.trigger_config`
The schema is keyed by `trigger_type`:
- `no_activity_days`: `{ "days": 5 }`
- `stage_no_type`: `{ "stage": "Eval", "type": "Eval Work", "days": 14 }`
- `type_no_followup`: `{ "fromType": "Discovery", "toType": "Demo", "days": 21 }`

Authoritative parsing lives in `src/server/services/nudge/engine.ts`.

### `app_themes.colors`
Tailwind-style palette object. Keys mirror the Tailwind class suffixes referenced in `src/client/components/ui/nav.tsx`:
```json
{
  "primary_light": "#2563eb",
  "primary_dark": "#3b82f6",
  "sidebar_bg_light": "#ffffff",
  "sidebar_bg_dark": "#111827",
  …
}
```

### `system_settings.value`
Free-shape config bucket keyed by `key` text. Current keys:
- `integration_config_okta`, `_salesforce`, `_microsoft`, `_azure`, `_smtp` — encrypted client_secret payloads.
- `auth_policy` — `{ requirePrecreatedUser: boolean }`.
- `okta_group_settings` — `{ groupClaimName, defaultRole, defaultTeamId, requestGroupsScope }`.
- `admin_sf_connection` — admin user's SF OAuth tokens (encrypted).
- `crm_provider` — `{ provider: 'salesforce' | 'hubspot' | 'none', dataProvider }`: the install's CRM and the CRM its existing links came from (drives the lock).
- `crm_features` — `{ campaignsEnabled, leadsEnabled }`: app-wide CRM feature switches.
- `hubspot_config` — HubSpot key (encrypted), portal id/name/domain, last access check.
- `evaluation_source` — `{ primary: 'crm' | 'criteriaiq' | 'off', dataSource, criteriaiqSecondary }`: where Projects come from.
- `criteriaiq_config` — CriteriaIQ base URL, API key (encrypted), private-network opt-in.
- `ai_settings` — `{ enabled, monthlyBudgetUsd, budgetAlertSentFor }` for the AI Assistant.
- `support_email`, `login_logo` — the help-icon address and the Login screen logo.
- `github_update_config` / `github_update_status` — App Updates (CLAUDE.md §14b): the pinned-branch owner/repo/PAT (encrypted) and the cached result of the last self-update check, respectively.
- `maintenance_window` — App Updates Phase 2 (CLAUDE.md §14b): `{ scheduledAt, message, status, createdBy, createdByEmail, createdAt, completedAt }` for the admin-scheduled self-restart countdown.

## Migration timeline

> Founding migrations only (0000–0013) — the schema has grown to more than 250 migrations since. For the full list, browse `drizzle/migrations/` directly; each `.sql` filename is self-describing.

| # | Migration | Summary |
|---|-----------|---------|
| 0000 | `initial_schema` | First cut: users, teams, team_members, activities, crm_field_mappings, keyword_rules, nudge_rules, capacity_groups, etc. |
| 0001 | `add_password_hash` | Local password login (Okta no longer mandatory at boot). |
| 0002 | `add_sf_instance_url` | Track which SF instance each user OAuth'd against. |
| 0003 | `add_team_icon_and_themes` | Per-team icon + `app_themes` table for branding. |
| 0004 | `app_admin_and_global_configs` | `users.is_app_admin`, nullable `team_id` on shared configs. |
| 0005 | `team_assignment_junction_tables` | The four `*_teams` junctions. |
| 0006 | `sf_mapping_teams_and_team_admin_role` | Adds `team_admin` to the `role` enum. |
| 0007 | `theme_logos_and_palette` | Per-theme light/dark logos + sidebar color variables. |
| 0008 | `must_change_password` | Forced password reset flag on `users`. |
| 0009 | `activity_fields_and_typical_duration` | `effort_hours` precision change + `sf_event_type_config.typical_duration_minutes`. |
| 0010 | `backfill_sf_mappings_and_notifications` | Seed SF mapping rows + `notifications` table. |
| 0011 | `notification_prefs` | `user_notification_prefs` for the email digest. |
| 0012 | `user_auth_and_default_team` | `users.default_team_id`, `is_default_admin`, `auth_method`. |
| 0013 | `okta_group_mappings_and_role_permissions` | `okta_group_role_mappings`, `role_permissions` matrix. |

## Tables (auto-generated)

> Run `npx tsx scripts/gen-db-schema.mjs --write` after a `drizzle/schema.ts` change. It loads the schema through Drizzle, so every table and column is listed. **Unique (some rows only)** is a unique index with a condition.

<!-- BEGIN AUTOGEN -->

Tables: **153** · Enums: **15**.

## Enums

### `activity_status`

Values: `draft`, `submitted`

### `announcement_target_type`

Values: `team`, `subteam`, `user`

### `capacity_method`

Values: `fixed_hours`, `self_declared`, `exception_adjusted`, `calendar_derived`

### `crm_alignment_role`

Values: `manager`, `owner`

### `crm_object_type`

Values: `Event`, `Task`

### `crm_sync_status`

Values: `pending`, `synced`, `failed`

### `crm_what_type`

Values: `Opportunity`, `Account`, `Campaign`

### `flight_deck_link_type`

Values: `app_page`, `external_url`

### `integration_provider`

Values: `salesforce`, `microsoft`

### `keyword_rule_action`

Values: `suggest_type`, `mark_non_activity`

### `match_field`

Values: `subject`, `body`, `both`

### `meeting_reason_review_status`

Values: `ignore`, `will_watch`, `addressed`

### `nudge_trigger_type`

Values: `no_activity_days`, `stage_no_type`, `type_no_followup`, `weekly_hours_below_target`, `sf_sync_failed`, `opportunity_stale`, `product_gap`

### `outlook_sync_status`

Values: `pending`, `synced`, `failed`

### `role`

Values: `contributor`, `leader`, `team_admin`, `admin`

## Tables

### `activities`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` |  |
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `title` | `text` | — | — |  |  |
| `activity_type_id` | `uuid` | — | — | `team_activity_types.id` |  |
| `subtype_id` | `uuid` | ✓ | — | `team_activity_type_subtypes.id` (on delete: set null) |  |
| `subtype_name` | `text` | ✓ | — |  |  |
| `meeting_type_reason` | `text` | ✓ | — |  |  |
| `meeting_type_reason_status` | `meeting_reason_review_status` | ✓ | — |  |  |
| `meeting_type_reason_reviewed_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `meeting_type_reason_reviewed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `marketing_event_name` | `text` | ✓ | — |  |  |
| `status` | `activity_status` | — | ✓ |  |  |
| `start_datetime` | `timestamp with time zone` | — | — |  |  |
| `end_datetime` | `timestamp with time zone` | — | — |  |  |
| `effort_hours` | `numeric(4, 2)` | — | — |  |  |
| `notes` | `text` | ✓ | — |  |  |
| `location` | `text` | ✓ | — |  |  |
| `description_body` | `text` | ✓ | — |  |  |
| `location_mode` | `text` | — | ✓ |  |  |
| `meeting_owner` | `text` | ✓ | — |  |  |
| `meeting_owner_email` | `text` | ✓ | — |  |  |
| `attendees` | `jsonb` | ✓ | — |  |  |
| `acv` | `numeric(14, 2)` | ✓ | — |  |  |
| `cost_transportation` | `numeric(14, 2)` | ✓ | — |  |  |
| `cost_lodging` | `numeric(14, 2)` | ✓ | — |  |  |
| `cost_food` | `numeric(14, 2)` | ✓ | — |  |  |
| `incidental_currency` | `text` | ✓ | — |  |  |
| `sales_stage` | `text` | ✓ | — |  |  |
| `forecast_category` | `text` | ✓ | — |  |  |
| `opp_amount` | `numeric(14, 2)` | ✓ | — |  |  |
| `crm_is_closed` | `boolean` | ✓ | ✓ |  |  |
| `crm_is_won` | `boolean` | ✓ | ✓ |  |  |
| `crm_snapshot_refreshed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `opp_close_date` | `date` | ✓ | — |  |  |
| `outlook_event_id` | `text` | ✓ | — |  |  |
| `is_private_meeting` | `boolean` | — | ✓ |  |  |
| `crm_what_id` | `text` | ✓ | — |  |  |
| `crm_what_type` | `crm_what_type` | ✓ | — |  |  |
| `crm_what_name` | `text` | ✓ | — |  |  |
| `crm_account_id` | `text` | ✓ | — |  |  |
| `crm_account_name` | `text` | ✓ | — |  |  |
| `crm_assigned_se_name` | `text` | ✓ | — |  |  |
| `crm_primary_engineer_name` | `text` | ✓ | — |  |  |
| `crm_opp_owner_id` | `text` | ✓ | — |  |  |
| `crm_opp_owner_name` | `text` | ✓ | — |  |  |
| `crm_opp_close_date` | `date` | ✓ | — |  |  |
| `crm_related_type` | `text` | ✓ | — |  |  |
| `crm_related_id` | `text` | ✓ | — |  |  |
| `crm_related_name` | `text` | ✓ | — |  |  |
| `crm_eval_status` | `text` | ✓ | — |  |  |
| `crm_eval_stage` | `text` | ✓ | — |  |  |
| `crm_eval_type` | `text` | ✓ | — |  |  |
| `crm_eval_start_date` | `date` | ✓ | — |  |  |
| `crm_eval_end_date` | `date` | ✓ | — |  |  |
| `crm_eval_primary_engineer` | `text` | ✓ | — |  |  |
| `crm_who_id` | `text` | ✓ | — |  |  |
| `crm_who_type` | `text` | ✓ | — |  |  |
| `crm_who_name` | `text` | ✓ | — |  |  |
| `crm_what_deleted` | `boolean` | — | ✓ |  |  |
| `crm_who_deleted` | `boolean` | — | ✓ |  |  |
| `crm_related_deleted` | `boolean` | — | ✓ |  |  |
| `crm_disconnect_checked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_record_id` | `text` | ✓ | — |  |  |
| `crm_record_adopted` | `boolean` | — | ✓ |  |  |
| `crm_sync_status` | `crm_sync_status` | ✓ | — |  |  |
| `crm_sync_error` | `text` | ✓ | — |  |  |
| `crm_synced_at` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_sync_attempts` | `integer` | — | ✓ |  |  |
| `crm_next_retry_at` | `timestamp with time zone` | ✓ | — |  |  |
| `outlook_writeback_event_id` | `text` | ✓ | — |  |  |
| `outlook_sync_status` | `outlook_sync_status` | ✓ | — |  |  |
| `outlook_sync_error` | `text` | ✓ | — |  |  |
| `outlook_synced_at` | `timestamp with time zone` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |
| `submitted_at` | `timestamp with time zone` | ✓ | — |  |  |
| `outlook_deleted_at` | `timestamp with time zone` | ✓ | — |  |  |
| `outlook_deleted_kept` | `boolean` | — | ✓ |  |  |
| `is_archived` | `boolean` | — | ✓ |  |  |
| `external_ref` | `text` | ✓ | — |  |  |

**Unique (some rows only):** `external_ref`

### `activity_ai_assessment_scores`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: set null) |  |
| `assessment_id` | `uuid` | ✓ | — | `ai_assessments.id` (on delete: set null) |  |
| `assessment_name` | `text` | — | — |  |  |
| `assessment_version` | `integer` | — | — |  |  |
| `zeroed_score` | `integer` | — | — |  |  |
| `observed_score` | `integer` | ✓ | — |  |  |
| `not_observed_count` | `integer` | — | — |  |  |
| `criteria_count` | `integer` | — | — |  |  |
| `criteria` | `jsonb` | — | ✓ |  |  |
| `gong_call_ids` | `text[]` | — | ✓ |  |  |
| `provider_id` | `uuid` | ✓ | — | `ai_providers.id` (on delete: set null) |  |
| `model` | `text` | ✓ | — |  |  |
| `run_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `run_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `activity_id`, `assessment_id`

### `activity_ai_note_items`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `ai_note_id` | `uuid` | — | — | `activity_ai_notes.id` (on delete: cascade) |  |
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `section` | `text` | — | — |  |  |
| `text` | `text` | — | — |  |  |
| `verdict` | `text` | ✓ | — |  |  |
| `owner_name` | `text` | ✓ | — |  |  |
| `meddpicc_key` | `text` | ✓ | — |  |  |
| `section_meta` | `jsonb` | ✓ | — |  |  |
| `citations` | `jsonb` | — | ✓ |  |  |
| `status` | `text` | — | ✓ |  |  |
| `sort_order` | `integer` | — | ✓ |  |  |
| `from_transcript` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `reviewed_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `reviewed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `copied_note_id` | `uuid` | ✓ | — | `activity_notes.id` (on delete: set null) |  |

### `activity_ai_notes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `generated_at` | `timestamp with time zone` | — | ✓ |  |  |
| `generated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `provider_id` | `uuid` | ✓ | — | `ai_providers.id` (on delete: set null) |  |
| `model` | `text` | ✓ | — |  |  |
| `input_hash` | `text` | ✓ | — |  |  |
| `gong_call_ids` | `text[]` | — | ✓ |  |  |
| `note_count` | `integer` | — | ✓ |  |  |
| `used_private_notes` | `boolean` | — | ✓ |  |  |

**Unique:** `activity_id`

### `activity_crm_tickets`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `crm_ticket_id` | `text` | — | — |  |  |
| `crm_ticket_number` | `text` | — | — |  |  |
| `crm_subject` | `text` | ✓ | — |  |  |
| `crm_date_opened` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_status` | `text` | ✓ | — |  |  |
| `crm_contact` | `text` | ✓ | — |  |  |
| `crm_description` | `text` | ✓ | — |  |  |
| `crm_platform` | `text` | ✓ | — |  |  |
| `crm_owner` | `text` | ✓ | — |  |  |
| `attached_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `attached_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `activity_id`, `crm_ticket_id`

### `activity_gong_calls`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `gong_call_id` | `text` | — | — |  |  |
| `title` | `text` | ✓ | — |  |  |
| `url` | `text` | ✓ | — |  |  |
| `started_at` | `timestamp with time zone` | ✓ | — |  |  |
| `duration_s` | `integer` | ✓ | — |  |  |
| `link_method` | `text` | — | — |  |  |
| `match_score` | `integer` | ✓ | — |  |  |
| `linked_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `linked_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `activity_id`, `gong_call_id`

### `activity_note_pushes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `activity_note_id` | `uuid` | — | — | `activity_notes.id` (on delete: cascade) |  |
| `pushed_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `crm_target_type` | `text` | — | — |  |  |
| `crm_target_id` | `text` | — | — |  |  |
| `crm_target_name` | `text` | ✓ | — |  |  |
| `crm_content_note_id` | `text` | ✓ | — |  |  |
| `status` | `text` | — | ✓ |  |  |
| `error` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `synced_at` | `timestamp with time zone` | ✓ | — |  |  |

### `activity_notes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `body` | `text` | — | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |
| `meddpicc` | `jsonb` | — | ✓ |  |  |
| `is_private` | `boolean` | — | ✓ |  |  |

### `activity_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `activity_id`, `product_id`

### `activity_sync_audit`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `source` | `text` | — | ✓ |  |  |
| `activity_id` | `uuid` | ✓ | — | `activities.id` (on delete: cascade) |  |
| `user_id` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `attempted_at` | `timestamp with time zone` | — | ✓ |  |  |
| `status` | `text` | — | — |  |  |
| `operation` | `text` | — | — |  |  |
| `crm_object` | `text` | ✓ | — |  |  |
| `crm_record_id` | `text` | ✓ | — |  |  |
| `error_message` | `text` | ✓ | — |  |  |
| `payload` | `jsonb` | ✓ | — |  |  |

### `activity_templates`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `activity_type_id` | `uuid` | ✓ | — | `team_activity_types.id` (on delete: set null) |  |
| `subtype_id` | `uuid` | ✓ | — | `team_activity_type_subtypes.id` (on delete: set null) |  |
| `subtype_name` | `text` | ✓ | — |  |  |
| `title_template` | `text` | — | — |  |  |
| `notes_template` | `text` | ✓ | — |  |  |
| `effort_hours_default` | `numeric(4, 2)` | ✓ | — |  |  |
| `location_mode_default` | `text` | ✓ | — |  |  |
| `product_ids` | `jsonb` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `activity_type_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `activity_type_id` | `uuid` | — | — | `team_activity_types.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `activity_type_id`, `team_id`

### `ai_assessment_assignments`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `activity_type_id` | `uuid` | — | — | `team_activity_types.id` (on delete: cascade) |  |
| `subtype_id` | `uuid` | ✓ | — | `team_activity_type_subtypes.id` (on delete: cascade) |  |
| `assessment_id` | `uuid` | — | — | `ai_assessments.id` (on delete: cascade) |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `ai_assessment_criteria`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `assessment_id` | `uuid` | — | — | `ai_assessments.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `look_for` | `text` | ✓ | — |  |  |
| `weight` | `integer` | — | ✓ |  |  |
| `anchors` | `jsonb` | — | ✓ |  |  |
| `sort_order` | `integer` | — | ✓ |  |  |

### `ai_assessment_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `assessment_id` | `uuid` | — | — | `ai_assessments.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `assessment_id`, `team_id`

### `ai_assessments`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: set null) |  |
| `name` | `text` | — | — |  |  |
| `description` | `text` | ✓ | — |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color` | `text` | ✓ | — |  |  |
| `ai_note_profile_id` | `uuid` | ✓ | — | `ai_note_profiles.id` (on delete: set null) |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `is_locked` | `boolean` | — | ✓ |  |  |
| `version` | `integer` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `ai_classification_cache`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `input_hash` | `text` | — | — |  |  |
| `provider_id` | `uuid` | ✓ | — | `ai_providers.id` (on delete: cascade) |  |
| `activity_type_id` | `uuid` | ✓ | — | `team_activity_types.id` (on delete: cascade) |  |
| `activity_type_subtype_id` | `uuid` | ✓ | — | `team_activity_type_subtypes.id` (on delete: set null) |  |
| `confidence` | `numeric(4, 3)` | ✓ | — |  |  |
| `hit_count` | `integer` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `last_used_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `team_id`, `input_hash`

### `ai_feature_routes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `feature` | `text` | — | — |  | PK |
| `provider_id` | `uuid` | — | — | `ai_providers.id` (on delete: cascade) |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `ai_note_profiles`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `description` | `text` | ✓ | — |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color` | `text` | ✓ | — |  |  |
| `sections` | `text[]` | — | ✓ |  |  |
| `custom_sections` | `jsonb` | — | ✓ |  |  |
| `is_default` | `boolean` | — | ✓ |  |  |
| `combine_mode` | `text` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique (some rows only):** `team_id`

### `ai_providers`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `kind` | `text` | — | — |  |  |
| `name` | `text` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `is_default` | `boolean` | — | ✓ |  |  |
| `model` | `text` | — | — |  |  |
| `secret_encrypted` | `text` | ✓ | — |  |  |
| `endpoint` | `text` | ✓ | — |  |  |
| `api_version` | `text` | ✓ | — |  |  |
| `allowed_custom_host` | `text` | ✓ | — |  |  |
| `region` | `text` | ✓ | — |  |  |
| `access_key_id` | `text` | ✓ | — |  |  |
| `resource` | `text` | ✓ | — |  |  |
| `organization` | `text` | ✓ | — |  |  |
| `allow_private_network` | `boolean` | — | ✓ |  |  |
| `input_price_per_mtok` | `numeric(10, 4)` | ✓ | — |  |  |
| `output_price_per_mtok` | `numeric(10, 4)` | ✓ | — |  |  |
| `last_tested_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_test_ok` | `boolean` | ✓ | — |  |  |
| `last_test_message` | `text` | ✓ | — |  |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique (some rows only):** `is_default`

### `ai_requests`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `feature` | `text` | — | — |  |  |
| `provider_id` | `uuid` | ✓ | — | `ai_providers.id` (on delete: set null) |  |
| `provider_kind` | `text` | ✓ | — |  |  |
| `provider_name` | `text` | ✓ | — |  |  |
| `model` | `text` | ✓ | — |  |  |
| `requested_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: set null) |  |
| `input_hash` | `text` | ✓ | — |  |  |
| `item_count` | `integer` | ✓ | — |  |  |
| `input_tokens` | `integer` | — | ✓ |  |  |
| `output_tokens` | `integer` | — | ✓ |  |  |
| `cost_usd` | `numeric(12, 6)` | — | ✓ |  |  |
| `status` | `text` | — | — |  |  |
| `error` | `text` | ✓ | — |  |  |
| `duration_ms` | `integer` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `announcement_dismissals`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `announcement_id` | `uuid` | — | — | `announcements.id` (on delete: cascade) |  |
| `dismissed_at` | `timestamp with time zone` | — | ✓ |  |  |
| `dismissed_local_date` | `text` | — | — |  |  |

**Unique:** `user_id`, `announcement_id`

### `announcements`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `target_type` | `announcement_target_type` | — | — |  |  |
| `subteam_id` | `uuid` | ✓ | — | `subteams.id` (on delete: cascade) |  |
| `target_user_id` | `uuid` | ✓ | — | `users.id` (on delete: cascade) |  |
| `message` | `text` | — | — |  |  |
| `severity` | `text` | — | ✓ |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color_light` | `text` | ✓ | — |  |  |
| `icon_color_dark` | `text` | ✓ | — |  |  |
| `start_date` | `date` | — | — |  |  |
| `end_date` | `date` | ✓ | — |  |  |
| `recurring_daily` | `boolean` | — | ✓ |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `send_slack` | `boolean` | — | ✓ |  |  |
| `slack_sent_at` | `timestamp with time zone` | ✓ | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `api_keys`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `key_hash` | `text` | — | — |  |  |
| `key_salt` | `text` | — | — |  |  |
| `key_prefix` | `text` | — | — |  |  |
| `last_used_at` | `timestamp with time zone` | ✓ | — |  |  |
| `expires_at` | `timestamp with time zone` | ✓ | — |  |  |
| `revoked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `scopes` | `text[]` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `app_themes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `name` | `text` | — | — |  |  |
| `colors` | `jsonb` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `logo_light` | `text` | ✓ | — |  |  |
| `logo_dark` | `text` | ✓ | — |  |  |
| `email_top_bar_color` | `text` | ✓ | — |  |  |
| `email_bottom_bar_color` | `text` | ✓ | — |  |  |
| `email_footer_left_text` | `text` | ✓ | — |  |  |
| `email_header_logo_variant` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `attach_rate_fields`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `crm_object` | `text` | — | — |  |  |
| `field_api` | `text` | — | — |  |  |
| `match_type` | `text` | — | ✓ |  |  |
| `resolve_users` | `boolean` | — | ✓ |  |  |
| `opp_link_field` | `text` | ✓ | — |  |  |
| `role_label` | `text` | ✓ | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |

### `attach_rate_history`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `snapshot_date` | `date` | — | — |  |  |
| `total` | `integer` | — | ✓ |  |  |
| `attached` | `integer` | — | ✓ |  |  |

**Composite PK:** `team_id`, `snapshot_date`

### `audit_events`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `actor_user_id` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `actor_email` | `text` | ✓ | — |  |  |
| `action` | `text` | — | — |  |  |
| `target_type` | `text` | ✓ | — |  |  |
| `target_id` | `text` | ✓ | — |  |  |
| `meta` | `jsonb` | ✓ | — |  |  |
| `ip` | `text` | ✓ | — |  |  |
| `user_agent` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `capacity_group_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `group_id` | `uuid` | — | — | `capacity_groups.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `group_id`, `team_id`

**Unique:** `team_id`

### `capacity_groups`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `name` | `text` | — | — |  |  |
| `target_hours_per_week` | `numeric(4, 1)` | ✓ | — |  |  |
| `capacity_method` | `capacity_method` | — | — |  |  |
| `region` | `text` | ✓ | — |  |  |
| `role_type` | `text` | ✓ | — |  |  |
| `show_real_meeting_load` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `capacity_user_overrides`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `target_hours_per_week` | `numeric(4, 1)` | — | — |  |  |
| `reason` | `text` | — | — |  |  |
| `effective_from` | `date` | — | — |  |  |
| `effective_to` | `date` | ✓ | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `closed_lost_ai_reviews`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `crm_opp_id` | `text` | — | — |  |  |
| `points` | `jsonb` | — | — |  |  |
| `sources_hash` | `text` | — | — |  |  |
| `model` | `text` | ✓ | — |  |  |
| `written_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `written_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `team_id`, `crm_opp_id`

### `cost_group_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `group_id` | `uuid` | — | — | `cost_groups.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `group_id`, `team_id`

**Unique:** `team_id`

### `cost_groups`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `name` | `text` | — | — |  |  |
| `hourly_cost_rate` | `numeric(10, 2)` | — | — |  |  |
| `currency` | `text` | — | ✓ |  |  |
| `region` | `text` | ✓ | — |  |  |
| `role_type` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `cost_user_overrides`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `hourly_cost_rate` | `numeric(10, 2)` | — | — |  |  |
| `currency` | `text` | — | ✓ |  |  |
| `reason` | `text` | — | — |  |  |
| `effective_from` | `date` | — | — |  |  |
| `effective_to` | `date` | ✓ | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `criteriaiq_evaluation_links`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `crm_record_id` | `text` | — | — |  | PK |
| `criteriaiq_project_id` | `integer` | — | — |  |  |
| `linked_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `linked_at` | `timestamp with time zone` | — | ✓ |  |  |

### `criteriaiq_webhook_receipts`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `signature` | `text` | — | — |  | PK |
| `received_at` | `timestamp with time zone` | — | ✓ |  |  |

### `crm_field_mapping_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `crm_field_mapping_id` | `uuid` | — | — | `crm_field_mappings.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `crm_field_mapping_id`, `team_id`

### `crm_field_mappings`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `app_field` | `text` | — | — |  |  |
| `crm_field_api` | `text` | — | — |  |  |
| `crm_object` | `text` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `direction` | `text` | — | ✓ |  |  |
| `background_refresh` | `boolean` | — | ✓ |  |  |
| `refresh_only_for_reports` | `boolean` | — | ✓ |  |  |
| `reference_to` | `text` | ✓ | — |  |  |
| `constant_value` | `text` | ✓ | — |  |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` |  |
| `updated_at` | `timestamp with time zone` | ✓ | — |  |  |

### `crm_historical_accounts`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `account_id` | `text` | — | — |  | PK |
| `name` | `text` | ✓ | — |  |  |
| `owner_id` | `text` | ✓ | — |  |  |
| `industry` | `text` | ✓ | — |  |  |
| `imported_at` | `timestamp with time zone` | — | ✓ |  |  |

### `crm_historical_backfill_state`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `key` | `text` | — | — |  | PK |
| `cursor_before` | `timestamp with time zone` | — | — |  |  |
| `floor_at` | `timestamp with time zone` | — | — |  |  |
| `slice_days` | `integer` | — | ✓ |  |  |
| `status` | `text` | — | ✓ |  |  |
| `last_run_id` | `uuid` | ✓ | — | `crm_historical_import_runs.id` (on delete: set null) |  |
| `total_events_imported` | `integer` | — | ✓ |  |  |
| `total_slices_done` | `integer` | — | ✓ |  |  |
| `last_error` | `text` | ✓ | — |  |  |
| `started_at` | `timestamp with time zone` | ✓ | — |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `crm_historical_events`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `crm_event_id` | `text` | — | — |  | PK |
| `subject` | `text` | ✓ | — |  |  |
| `crm_type` | `text` | ✓ | — |  |  |
| `activity_date` | `date` | ✓ | — |  |  |
| `start_datetime` | `timestamp with time zone` | ✓ | — |  |  |
| `end_datetime` | `timestamp with time zone` | ✓ | — |  |  |
| `duration_minutes` | `integer` | ✓ | — |  |  |
| `is_all_day_event` | `boolean` | — | ✓ |  |  |
| `is_recurrence` | `boolean` | — | ✓ |  |  |
| `owner_crm_user_id` | `text` | ✓ | — |  |  |
| `owner_crm_user_name` | `text` | ✓ | — |  |  |
| `created_by_crm_user_id` | `text` | ✓ | — |  |  |
| `created_by_crm_user_name` | `text` | ✓ | — |  |  |
| `what_id` | `text` | ✓ | — |  |  |
| `what_type` | `text` | ✓ | — |  |  |
| `what_name` | `text` | ✓ | — |  |  |
| `who_id` | `text` | ✓ | — |  |  |
| `account_id` | `text` | ✓ | — |  |  |
| `description` | `text` | ✓ | — |  |  |
| `location` | `text` | ✓ | — |  |  |
| `crm_created_date` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_system_modstamp` | `timestamp with time zone` | ✓ | — |  |  |
| `user_id` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: set null) |  |
| `activity_type_id` | `uuid` | ✓ | — | `team_activity_types.id` (on delete: set null) |  |
| `user_match_method` | `text` | ✓ | — |  |  |
| `type_match_method` | `text` | ✓ | — |  |  |
| `estimated_hours` | `numeric(6, 2)` | ✓ | — |  |  |
| `import_run_id` | `uuid` | ✓ | — | `crm_historical_import_runs.id` (on delete: set null) |  |
| `imported_at` | `timestamp with time zone` | — | ✓ |  |  |
| `relinked_at` | `timestamp with time zone` | ✓ | — |  |  |

### `crm_historical_exclusions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `kind` | `text` | — | — |  |  |
| `crm_user_id` | `text` | — | — |  |  |
| `label` | `text` | ✓ | — |  |  |
| `note` | `text` | ✓ | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |
| `last_purged_at` | `timestamp with time zone` | ✓ | — |  |  |
| `purged_count` | `integer` | — | ✓ |  |  |

**Composite PK:** `kind`, `crm_user_id`

### `crm_historical_import_runs`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `started_at` | `timestamp with time zone` | — | ✓ |  |  |
| `finished_at` | `timestamp with time zone` | ✓ | — |  |  |
| `status` | `text` | — | — |  |  |
| `triggered_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `kind` | `text` | — | — |  |  |
| `slice_from` | `timestamp with time zone` | ✓ | — |  |  |
| `slice_to` | `timestamp with time zone` | ✓ | — |  |  |
| `events_fetched` | `integer` | — | ✓ |  |  |
| `events_inserted` | `integer` | — | ✓ |  |  |
| `events_skipped` | `integer` | — | ✓ |  |  |
| `events_excluded` | `integer` | — | ✓ |  |  |
| `opps_upserted` | `integer` | — | ✓ |  |  |
| `accounts_upserted` | `integer` | — | ✓ |  |  |
| `users_matched` | `integer` | — | ✓ |  |  |
| `users_unmatched` | `integer` | — | ✓ |  |  |
| `types_matched` | `integer` | — | ✓ |  |  |
| `types_unmatched` | `integer` | — | ✓ |  |  |
| `crm_api_calls` | `integer` | — | ✓ |  |  |
| `duration_ms` | `integer` | ✓ | — |  |  |
| `error` | `text` | ✓ | — |  |  |
| `detail` | `jsonb` | ✓ | — |  |  |

### `crm_historical_opportunities`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `opp_id` | `text` | — | — |  | PK |
| `opp_name` | `text` | ✓ | — |  |  |
| `account_id` | `text` | ✓ | — |  |  |
| `account_name` | `text` | ✓ | — |  |  |
| `stage_name` | `text` | ✓ | — |  |  |
| `forecast_category` | `text` | ✓ | — |  |  |
| `is_closed` | `boolean` | — | ✓ |  |  |
| `is_won` | `boolean` | — | ✓ |  |  |
| `amount` | `numeric(18, 2)` | ✓ | — |  |  |
| `total_acv` | `numeric(18, 2)` | ✓ | — |  |  |
| `close_date` | `date` | ✓ | — |  |  |
| `created_date` | `date` | ✓ | — |  |  |
| `owner_id` | `text` | ✓ | — |  |  |
| `owner_name` | `text` | ✓ | — |  |  |
| `refreshed_at` | `timestamp with time zone` | — | ✓ |  |  |
| `first_seen_at` | `timestamp with time zone` | — | ✓ |  |  |
| `frozen_at` | `timestamp with time zone` | ✓ | — |  |  |

### `crm_historical_type_map`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `crm_type_value` | `text` | — | — |  |  |
| `activity_type_id` | `uuid` | ✓ | — | `team_activity_types.id` (on delete: cascade) |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `team_id`, `crm_type_value`

### `crm_lead_account_link`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `lead_id` | `text` | — | — |  | PK |
| `account_id` | `text` | ✓ | — |  |  |
| `refreshed_at` | `timestamp with time zone` | — | ✓ |  |  |

### `crm_opportunity_coverage`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `opp_id` | `text` | — | — |  | PK |
| `created_date` | `date` | ✓ | — |  |  |
| `close_date` | `date` | ✓ | — |  |  |
| `stage_name` | `text` | ✓ | — |  |  |
| `forecast_category` | `text` | ✓ | — |  |  |
| `is_closed` | `boolean` | — | ✓ |  |  |
| `is_won` | `boolean` | — | ✓ |  |  |
| `field_values` | `jsonb` | ✓ | — |  |  |
| `owner_id` | `text` | ✓ | — |  |  |
| `amount` | `numeric(18, 2)` | ✓ | — |  |  |
| `total_acv` | `numeric(18, 2)` | ✓ | — |  |  |
| `opp_name` | `text` | ✓ | — |  |  |
| `owner_name` | `text` | ✓ | — |  |  |
| `snapshot_at` | `timestamp with time zone` | — | ✓ |  |  |

### `crm_snapshot_state`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `key` | `text` | — | — |  | PK |
| `refreshed_at` | `timestamp with time zone` | — | — |  |  |
| `last_error` | `text` | ✓ | — |  |  |

### `crm_user_alignments`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `crm_user_id` | `text` | — | — | `crm_users.id` (on delete: cascade) |  |
| `role` | `crm_alignment_role` | — | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `user_id`, `crm_user_id`, `role`

### `crm_users`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `text` | — | — |  | PK |
| `name` | `text` | — | — |  |  |
| `email` | `text` | ✓ | — |  |  |
| `manager_id` | `text` | ✓ | — | `crm_users.id` |  |
| `title` | `text` | ✓ | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `last_synced_at` | `timestamp with time zone` | — | ✓ |  |  |

### `dashboard_nav_prefs`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) | PK |
| `pinned` | `text[]` | — | ✓ |  |  |
| `favorites` | `text[]` | — | ✓ |  |  |
| `recent` | `text[]` | — | ✓ |  |  |
| `pinned_session_id` | `uuid` | ✓ | — |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `dashboard_presets`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `filters` | `jsonb` | — | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `user_id`, `name`

### `deal_discovery_reads`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `crm_opp_id` | `text` | — | — |  |  |
| `gong_call_id` | `text` | — | — | `gong_calls.id` (on delete: cascade) |  |
| `has_transcript` | `boolean` | — | — |  |  |
| `items` | `jsonb` | — | ✓ |  |  |
| `read_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `read_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `team_id`, `crm_opp_id`, `gong_call_id`

### `demo_access_links`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `label` | `text` | — | — |  |  |
| `token_hash` | `text` | ✓ | — |  | unique |
| `reviewer_id` | `text` | ✓ | — |  | unique |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `expires_at` | `timestamp with time zone` | — | — |  |  |
| `revoked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_used_at` | `timestamp with time zone` | ✓ | — |  |  |
| `use_count` | `integer` | — | ✓ |  |  |

### `demo_access_used_passes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `pass_id` | `text` | — | — |  | PK |
| `expires_at` | `timestamp with time zone` | — | — |  |  |

### `demo_assessments`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `demo_id` | `uuid` | — | — | `demos.id` (on delete: cascade) | PK |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: set null) |  |
| `source` | `text` | — | — |  |  |
| `source_name` | `text` | ✓ | — |  |  |
| `source_chars` | `integer` | — | ✓ |  |  |
| `truncated` | `boolean` | — | ✓ |  |  |
| `analysis` | `jsonb` | — | ✓ |  |  |
| `rubrics` | `jsonb` | — | ✓ |  |  |
| `provider_id` | `uuid` | ✓ | — | `ai_providers.id` (on delete: set null) |  |
| `model` | `text` | ✓ | — |  |  |
| `run_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `run_at` | `timestamp with time zone` | — | ✓ |  |  |
| `leader_score` | `integer` | ✓ | — |  |  |
| `leader_note` | `text` | — | ✓ |  |  |
| `leader_scored_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `leader_scored_at` | `timestamp with time zone` | ✓ | — |  |  |

### `demo_competitor_cards`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `product_id` | `uuid` | ✓ | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |
| `competitor` | `text` | — | — |  |  |
| `points` | `jsonb` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_discovery_questions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `product_id` | `uuid` | ✓ | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |
| `question` | `text` | — | — |  |  |
| `hint` | `text` | — | ✓ |  |  |
| `options` | `jsonb` | — | ✓ |  |  |
| `kind` | `text` | — | ✓ |  |  |
| `group_label` | `text` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_notes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `demo_id` | `uuid` | — | — | `demos.id` (on delete: cascade) |  |
| `note_id` | `uuid` | — | — | `activity_notes.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |

**Composite PK:** `demo_id`, `note_id`

### `demo_objections`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `product_id` | `uuid` | ✓ | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |
| `question` | `text` | — | — |  |  |
| `answer` | `text` | — | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_open_question_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `question_id` | `uuid` | — | — | `demo_open_questions.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `question_id`, `product_id`

### `demo_open_questions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `question` | `text` | — | — |  |  |
| `group_label` | `text` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_outcome_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `outcome_id` | `uuid` | — | — | `demo_outcomes.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `outcome_id`, `product_id`

### `demo_outcomes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `label` | `text` | — | — |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_pain_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `pain_id` | `uuid` | — | — | `demo_pains.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `pain_id`, `product_id`

### `demo_pains`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `label` | `text` | — | — |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_prep_step_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `step_id` | `uuid` | — | — | `demo_prep_steps.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `step_id`, `product_id`

### `demo_prep_steps`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `key` | `text` | ✓ | — |  |  |
| `label` | `text` | ✓ | — |  |  |
| `position` | `integer` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `key`

### `demo_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `demo_id` | `uuid` | — | — | `demos.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |

**Composite PK:** `demo_id`, `product_id`

### `demo_question_links`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `discovery_question_id` | `uuid` | ✓ | — | `demo_discovery_questions.id` (on delete: cascade) |  |
| `open_question_id` | `uuid` | ✓ | — | `demo_open_questions.id` (on delete: cascade) |  |
| `use_case_id` | `uuid` | ✓ | — | `demo_use_cases.id` (on delete: cascade) |  |
| `step_id` | `uuid` | ✓ | — | `demo_steps.id` (on delete: cascade) |  |

### `demo_rescue_answer_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `answer_id` | `uuid` | — | — | `demo_rescue_answers.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `answer_id`, `product_id`

### `demo_rescue_answers`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `question` | `text` | — | — |  |  |
| `answer` | `text` | — | — |  |  |
| `keywords` | `text[]` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_review_choice_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `choice_id` | `uuid` | — | — | `demo_review_choices.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `choice_id`, `product_id`

### `demo_review_choices`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `kind` | `text` | — | — |  |  |
| `key` | `text` | ✓ | — |  |  |
| `label` | `text` | ✓ | — |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color` | `text` | ✓ | — |  |  |
| `category` | `text` | ✓ | — |  |  |
| `position` | `integer` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `kind`, `key`

### `demo_roles`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `label` | `text` | — | — |  |  |
| `group_label` | `text` | — | ✓ |  |  |
| `goals` | `text` | — | ✓ |  |  |
| `context` | `text` | — | ✓ |  |  |
| `frustrations` | `text` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_steps`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `product_id` | `uuid` | ✓ | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |
| `title` | `text` | — | — |  |  |
| `duration_minutes` | `integer` | — | — |  |  |
| `optional` | `boolean` | — | ✓ |  |  |
| `role` | `text` | — | ✓ |  |  |
| `talk_track` | `jsonb` | — | ✓ |  |  |
| `do_steps` | `jsonb` | — | ✓ |  |  |
| `key_points` | `jsonb` | — | ✓ |  |  |
| `why` | `text` | — | ✓ |  |  |
| `check_in` | `text` | — | ✓ |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color` | `text` | ✓ | — |  |  |
| `use_case_id` | `uuid` | ✓ | — | `demo_use_cases.id` (on delete: set null) |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_stories`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `title` | `text` | — | — |  |  |
| `customer_profile` | `text` | — | ✓ |  |  |
| `situation` | `text` | — | ✓ |  |  |
| `approach` | `text` | — | ✓ |  |  |
| `result` | `text` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_story_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `story_id` | `uuid` | — | — | `demo_stories.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `story_id`, `product_id`

### `demo_template_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `template_id` | `uuid` | — | — | `demo_templates.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |

**Composite PK:** `template_id`, `product_id`

### `demo_templates`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `scope` | `text` | — | — |  |  |
| `owner_id` | `uuid` | ✓ | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `description` | `text` | — | ✓ |  |  |
| `meeting_minutes` | `integer` | ✓ | — |  |  |
| `pain_id` | `uuid` | ✓ | — | `demo_pains.id` (on delete: set null) |  |
| `roles` | `text[]` | — | ✓ |  |  |
| `expected_outcomes` | `text[]` | — | ✓ |  |  |
| `expected_outcome_other` | `text` | — | ✓ |  |  |
| `custom_outcomes` | `jsonb` | — | ✓ |  |  |
| `discovery_added` | `jsonb` | — | ✓ |  |  |
| `script` | `jsonb` | — | ✓ |  |  |
| `notes` | `text` | — | ✓ |  |  |
| `subtype_name` | `text` | ✓ | — |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_transcripts`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `demo_id` | `uuid` | — | — | `demos.id` (on delete: cascade) | PK |
| `kind` | `text` | — | — |  |  |
| `file_name` | `text` | ✓ | — |  |  |
| `body` | `text` | — | — |  |  |
| `chars` | `integer` | — | — |  |  |
| `attached_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `attached_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_use_case_links`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `use_case_id` | `uuid` | — | — | `demo_use_cases.id` (on delete: cascade) |  |
| `position` | `integer` | — | ✓ |  |  |
| `outcome_id` | `uuid` | ✓ | — | `demo_outcomes.id` (on delete: cascade) |  |
| `outcome_key` | `text` | ✓ | — |  |  |
| `value_id` | `uuid` | ✓ | — | `demo_value_statements.id` (on delete: cascade) |  |
| `story_id` | `uuid` | ✓ | — | `demo_stories.id` (on delete: cascade) |  |
| `question_id` | `uuid` | ✓ | — | `demo_open_questions.id` (on delete: cascade) |  |

### `demo_use_cases`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `product_id` | `uuid` | ✓ | — | `products.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |
| `title` | `text` | — | — |  |  |
| `goal` | `text` | — | ✓ |  |  |
| `success_signal` | `text` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demo_value_statement_links`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `value_id` | `uuid` | — | — | `demo_value_statements.id` (on delete: cascade) |  |
| `pain_id` | `uuid` | ✓ | — | `demo_pains.id` (on delete: cascade) |  |
| `outcome_id` | `uuid` | ✓ | — | `demo_outcomes.id` (on delete: cascade) |  |
| `outcome_key` | `text` | ✓ | — |  |  |

### `demo_value_statement_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `value_id` | `uuid` | — | — | `demo_value_statements.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `value_id`, `product_id`

### `demo_value_statements`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `statement` | `text` | — | — |  |  |
| `kind` | `text` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `approved_at` | `timestamp with time zone` | ✓ | ✓ |  |  |
| `approved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `demos`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `activity_id` | `uuid` | ✓ | — | `activities.id` (on delete: set null) |  |
| `outlook_event_id` | `text` | ✓ | — |  |  |
| `outlook_block` | `boolean` | — | ✓ |  |  |
| `title` | `text` | — | — |  |  |
| `deal_name` | `text` | ✓ | — |  |  |
| `no_deal` | `boolean` | — | ✓ |  |  |
| `status` | `text` | — | ✓ |  |  |
| `scheduled_start` | `timestamp with time zone` | ✓ | — |  |  |
| `meeting_minutes` | `integer` | ✓ | — |  |  |
| `pain_id` | `uuid` | ✓ | — | `demo_pains.id` (on delete: set null) |  |
| `pain_label` | `text` | ✓ | — |  |  |
| `roles` | `text[]` | — | ✓ |  |  |
| `customer_people` | `jsonb` | — | ✓ |  |  |
| `internal_people` | `jsonb` | — | ✓ |  |  |
| `partner_people` | `jsonb` | — | ✓ |  |  |
| `presenters` | `jsonb` | ✓ | — |  |  |
| `expected_outcomes` | `text[]` | — | ✓ |  |  |
| `expected_outcome_other` | `text` | — | ✓ |  |  |
| `custom_outcomes` | `jsonb` | — | ✓ |  |  |
| `notes` | `text` | — | ✓ |  |  |
| `disposition` | `text` | ✓ | — |  |  |
| `review_assessment` | `jsonb` | ✓ | — |  |  |
| `review_sentiment` | `jsonb` | ✓ | — |  |  |
| `review_next_step` | `jsonb` | ✓ | — |  |  |
| `outcome_summary` | `text` | — | ✓ |  |  |
| `follow_ups` | `jsonb` | — | ✓ |  |  |
| `reviewed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `template_id` | `uuid` | ✓ | — | `demo_templates.id` (on delete: set null) |  |
| `template_name` | `text` | ✓ | — |  |  |
| `subtype_id` | `uuid` | ✓ | — | `team_activity_type_subtypes.id` (on delete: set null) |  |
| `subtype_name` | `text` | ✓ | — |  |  |
| `run_started_at` | `timestamp with time zone` | ✓ | — |  |  |
| `run_ended_at` | `timestamp with time zone` | ✓ | — |  |  |
| `run_paused_at` | `timestamp with time zone` | ✓ | — |  |  |
| `run_paused_seconds` | `integer` | — | ✓ |  |  |
| `run_pause_count` | `integer` | — | ✓ |  |  |
| `run_auto_ended` | `boolean` | — | ✓ |  |  |
| `run_auto_end_reason` | `text` | ✓ | — |  |  |
| `run_presented_seconds` | `integer` | ✓ | — |  |  |
| `run_state` | `jsonb` | — | ✓ |  |  |
| `wrapup_at` | `timestamp with time zone` | ✓ | — |  |  |
| `wrapup_text` | `text` | — | ✓ |  |  |
| `prep_brief` | `jsonb` | ✓ | — |  |  |
| `prep_brief_at` | `timestamp with time zone` | ✓ | — |  |  |
| `discovery_answers` | `jsonb` | — | ✓ |  |  |
| `discovery_added` | `jsonb` | — | ✓ |  |  |
| `script` | `jsonb` | — | ✓ |  |  |
| `discovery_questions` | `jsonb` | — | ✓ |  |  |
| `crm_what_type` | `text` | ✓ | — |  |  |
| `crm_what_id` | `text` | ✓ | — |  |  |
| `crm_what_name` | `text` | ✓ | — |  |  |
| `crm_account_name` | `text` | ✓ | — |  |  |
| `crm_account_id` | `text` | ✓ | — |  |  |
| `crm_sales_stage` | `text` | ✓ | — |  |  |
| `crm_forecast_category` | `text` | ✓ | — |  |  |
| `crm_amount` | `numeric(14, 2)` | ✓ | — |  |  |
| `crm_close_date` | `date` | ✓ | — |  |  |
| `crm_owner_name` | `text` | ✓ | — |  |  |
| `deleted_activity_title` | `text` | ✓ | — |  |  |
| `deleted_activity_start` | `timestamp with time zone` | ✓ | — |  |  |
| `activity_deleted_at` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_what_deleted` | `boolean` | — | ✓ |  |  |
| `crm_disconnect_checked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_account_deleted` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique (some rows only):** `activity_id`

### `doc_chunks`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `page_id` | `uuid` | — | — | `doc_pages.id` (on delete: cascade) |  |
| `source_id` | `uuid` | — | — | `doc_sources.id` (on delete: cascade) |  |
| `position` | `integer` | — | — |  |  |
| `heading` | `text` | — | ✓ |  |  |
| `body` | `text` | — | — |  |  |

### `doc_pages`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `source_id` | `uuid` | — | — | `doc_sources.id` (on delete: cascade) |  |
| `path` | `text` | — | — |  |  |
| `url` | `text` | — | — |  |  |
| `title` | `text` | — | — |  |  |
| `revision` | `text` | — | — |  |  |
| `bytes` | `integer` | — | ✓ |  |  |
| `fetched_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `source_id`, `path`

### `doc_source_products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `source_id` | `uuid` | — | — | `doc_sources.id` (on delete: cascade) |  |
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |

**Composite PK:** `source_id`, `product_id`

### `doc_sources`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `kind` | `text` | — | ✓ |  |  |
| `name` | `text` | — | — |  |  |
| `enabled` | `boolean` | — | ✓ |  |  |
| `all_products` | `boolean` | — | ✓ |  |  |
| `location` | `text` | — | — |  |  |
| `branch` | `text` | — | ✓ |  |  |
| `include_paths` | `text[]` | — | ✓ |  |  |
| `exclude_patterns` | `text[]` | — | ✓ |  |  |
| `max_pages` | `integer` | — | ✓ |  |  |
| `token_encrypted` | `text` | ✓ | — |  |  |
| `sync_interval_hours` | `integer` | — | ✓ |  |  |
| `is_sample` | `boolean` | — | ✓ |  |  |
| `last_sync_status` | `text` | — | ✓ |  |  |
| `last_sync_error` | `text` | ✓ | — |  |  |
| `last_sync_started_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_sync_heartbeat_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_sync_finished_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_sync_stats` | `jsonb` | — | ✓ |  |  |
| `last_revision` | `text` | ✓ | — |  |  |
| `page_count` | `integer` | — | ✓ |  |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `email_deliveries`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `category` | `text` | — | — |  |  |
| `recipient` | `text` | — | — |  |  |
| `subject` | `text` | — | — |  |  |
| `transport` | `text` | — | — |  |  |
| `status` | `text` | — | — |  |  |
| `error` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `email_rules`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `key` | `text` | — | — |  | PK |
| `name` | `text` | — | — |  |  |
| `description` | `text` | ✓ | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `subject_template` | `text` | ✓ | — |  |  |
| `body_template` | `text` | ✓ | — |  |  |
| `send_slack` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `event_webhook_anomaly_scans`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `week_start` | `date` | — | — |  |  |
| `findings` | `integer` | — | — |  |  |
| `scanned_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `team_id`, `week_start`

### `event_webhook_deliveries`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `webhook_id` | `uuid` | — | — | `event_webhooks.id` (on delete: cascade) |  |
| `event_id` | `uuid` | — | — |  |  |
| `event_type` | `text` | — | — |  |  |
| `payload` | `jsonb` | — | — |  |  |
| `status` | `text` | — | ✓ |  |  |
| `attempts` | `integer` | — | ✓ |  |  |
| `next_attempt_at` | `timestamp with time zone` | — | ✓ |  |  |
| `last_status_code` | `integer` | ✓ | — |  |  |
| `last_error` | `text` | ✓ | — |  |  |
| `delivered_at` | `timestamp with time zone` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `event_webhooks`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `name` | `text` | — | — |  |  |
| `url` | `text` | — | — |  |  |
| `secret_encrypted` | `text` | — | — |  |  |
| `events` | `text[]` | — | — |  |  |
| `team_ids` | `uuid[]` | — | ✓ |  |  |
| `user_ids` | `uuid[]` | — | ✓ |  |  |
| `allow_private_network` | `boolean` | — | ✓ |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `flight_deck_completions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `item_id` | `uuid` | — | — | `flight_deck_items.id` (on delete: cascade) |  |
| `completed_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `user_id`, `item_id`

### `flight_deck_item_translations`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `item_id` | `uuid` | — | — | `flight_deck_items.id` (on delete: cascade) |  |
| `locale` | `text` | — | — |  |  |
| `label` | `text` | — | — |  |  |
| `tooltip` | `text` | ✓ | — |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `item_id`, `locale`

### `flight_deck_items`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `label` | `text` | — | — |  |  |
| `tooltip` | `text` | ✓ | — |  |  |
| `icon` | `text` | — | — |  |  |
| `icon_color` | `text` | ✓ | — |  |  |
| `screenshots` | `text[]` | ✓ | — |  |  |
| `link_type` | `flight_deck_link_type` | — | — |  |  |
| `link_value` | `text` | — | — |  |  |
| `is_preset` | `boolean` | — | ✓ |  |  |
| `sort_order` | `integer` | — | ✓ |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `created_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `fx_rates`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `currency` | `text` | — | — |  |  |
| `rate_per_usd` | `numeric(20, 8)` | — | — |  |  |
| `source` | `text` | — | — |  |  |
| `as_of` | `date` | — | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `currency`, `as_of`

### `gong_calls`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `text` | — | — |  | PK |
| `workspace_id` | `text` | ✓ | — |  |  |
| `title` | `text` | ✓ | — |  |  |
| `url` | `text` | ✓ | — |  |  |
| `scheduled_at` | `timestamp with time zone` | ✓ | — |  |  |
| `started_at` | `timestamp with time zone` | — | — |  |  |
| `duration_s` | `integer` | ✓ | — |  |  |
| `scope` | `text` | ✓ | — |  |  |
| `is_private` | `boolean` | — | ✓ |  |  |
| `calendar_event_id` | `text` | ✓ | — |  |  |
| `primary_user_id` | `text` | ✓ | — |  |  |
| `parties` | `jsonb` | — | ✓ |  |  |
| `party_emails` | `text[]` | — | ✓ |  |  |
| `party_user_ids` | `text[]` | — | ✓ |  |  |
| `crm_objects` | `jsonb` | — | ✓ |  |  |
| `crm_object_ids` | `text[]` | — | ✓ |  |  |
| `source_ref` | `jsonb` | ✓ | — |  |  |
| `indexed_at` | `timestamp with time zone` | — | ✓ |  |  |

### `gong_link_dismissals`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `activity_id` | `uuid` | — | — | `activities.id` (on delete: cascade) |  |
| `gong_call_id` | `text` | — | — |  |  |
| `dismissed_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `dismissed_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `activity_id`, `gong_call_id`

### `gong_transcript_cache`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `gong_call_id` | `text` | — | — |  | PK |
| `monologues` | `jsonb` | — | — |  |  |
| `fetched_at` | `timestamp with time zone` | — | ✓ |  |  |

### `gong_users`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `text` | — | — |  | PK |
| `email` | `text` | ✓ | — |  |  |
| `first_name` | `text` | ✓ | — |  |  |
| `last_name` | `text` | ✓ | — |  |  |
| `title` | `text` | ✓ | — |  |  |
| `active` | `boolean` | — | ✓ |  |  |
| `last_synced_at` | `timestamp with time zone` | — | ✓ |  |  |

### `gong_webhook_receipts`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `token_hash` | `text` | — | — |  | PK |
| `received_at` | `timestamp with time zone` | — | ✓ |  |  |

### `holiday_calendars`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `code` | `text` | — | — |  | unique |
| `name` | `text` | — | — |  |  |
| `locale` | `text` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `holiday_dates`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `calendar_id` | `uuid` | — | — | `holiday_calendars.id` (on delete: cascade) |  |
| `date` | `date` | — | — |  |  |
| `name` | `text` | — | — |  |  |

**Unique:** `calendar_id`, `date`

### `hubspot_owners`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `text` | — | — |  | PK |
| `hubspot_user_id` | `text` | ✓ | — |  |  |
| `email` | `text` | ✓ | — |  |  |
| `first_name` | `text` | ✓ | — |  |  |
| `last_name` | `text` | ✓ | — |  |  |
| `archived` | `boolean` | — | ✓ |  |  |
| `teams` | `jsonb` | — | ✓ |  |  |
| `last_synced_at` | `timestamp with time zone` | — | ✓ |  |  |

### `integration_status`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `integration` | `text` | — | — |  | PK |
| `last_success_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_failure_at` | `timestamp with time zone` | ✓ | — |  |  |
| `last_error` | `text` | ✓ | — |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `job_config`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `job_key` | `text` | — | — |  | PK |
| `notify_on_error` | `boolean` | — | ✓ |  |  |
| `last_error_email_at` | `timestamp with time zone` | ✓ | — |  |  |
| `enabled` | `boolean` | — | ✓ |  |  |
| `interval_ms` | `integer` | ✓ | — |  |  |
| `schedule_hour` | `integer` | ✓ | — |  |  |
| `schedule_minute` | `integer` | ✓ | — |  |  |
| `schedule_day_of_week` | `integer` | ✓ | — |  |  |

### `job_runs`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `job_key` | `text` | — | — |  |  |
| `started_at` | `timestamp with time zone` | — | — |  |  |
| `finished_at` | `timestamp with time zone` | ✓ | — |  |  |
| `duration_ms` | `integer` | ✓ | — |  |  |
| `status` | `text` | — | — |  |  |
| `message` | `text` | ✓ | — |  |  |
| `detail` | `jsonb` | ✓ | — |  |  |

### `keyword_rule_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `keyword_rule_id` | `uuid` | — | — | `keyword_rules.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `keyword_rule_id`, `team_id`

### `keyword_rules`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | ✓ | — | `teams.id` |  |
| `keywords` | `text[]` | — | — |  |  |
| `activity_type_id` | `uuid` | ✓ | — | `team_activity_types.id` |  |
| `match_field` | `match_field` | — | — |  |  |
| `priority` | `integer` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `action` | `keyword_rule_action` | — | ✓ |  |  |

### `login_events`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | ✓ | — | `users.id` (on delete: cascade) |  |
| `attempted_email` | `text` | ✓ | — |  |  |
| `success` | `boolean` | — | ✓ |  |  |
| `failure_reason` | `text` | ✓ | — |  |  |
| `method` | `text` | — | — |  |  |
| `ip` | `text` | ✓ | — |  |  |
| `user_agent` | `text` | ✓ | — |  |  |
| `is_suspicious` | `boolean` | — | ✓ |  |  |
| `alert_sent_at` | `timestamp with time zone` | ✓ | — |  |  |
| `demo_access_link_id` | `uuid` | ✓ | — | `demo_access_links.id` (on delete: set null) |  |
| `access_link_label` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `mcp_tool_calls`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `api_key_id` | `uuid` | ✓ | — | `api_keys.id` (on delete: set null) |  |
| `user_id` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `tool` | `text` | — | — |  |  |
| `args_hash` | `text` | ✓ | — |  |  |
| `status` | `text` | — | — |  |  |
| `latency_ms` | `integer` | ✓ | — |  |  |
| `error` | `text` | ✓ | — |  |  |
| `called_at` | `timestamp with time zone` | — | ✓ |  |  |

### `non_activity_events`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `outlook_event_id` | `text` | — | — |  |  |
| `marked_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `user_id`, `outlook_event_id`

### `notifications`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: cascade) |  |
| `kind` | `text` | — | — |  |  |
| `message` | `text` | — | — |  |  |
| `link` | `text` | ✓ | — |  |  |
| `is_read` | `boolean` | — | ✓ |  |  |
| `dedupe_key` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `severity` | `text` | — | ✓ |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color_light` | `text` | ✓ | — |  |  |
| `icon_color_dark` | `text` | ✓ | — |  |  |

**Unique (some rows only):** `user_id`, `dedupe_key`

### `nudge_dismissals`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `nudge_rule_id` | `uuid` | — | — | `nudge_rules.id` (on delete: cascade) |  |
| `dismissed_at` | `timestamp with time zone` | — | ✓ |  |  |
| `expires_at` | `timestamp with time zone` | ✓ | — |  |  |

### `nudge_events`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `nudge_rule_id` | `uuid` | ✓ | — | `nudge_rules.id` (on delete: set null) |  |
| `trigger_type` | `text` | — | — |  |  |
| `message` | `text` | — | — |  |  |
| `channel` | `text` | — | ✓ |  |  |
| `delivered_at` | `timestamp with time zone` | — | ✓ |  |  |

### `nudge_rule_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `nudge_rule_id` | `uuid` | — | — | `nudge_rules.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `nudge_rule_id`, `team_id`

### `nudge_rule_translations`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `nudge_rule_id` | `uuid` | — | — | `nudge_rules.id` (on delete: cascade) |  |
| `locale` | `text` | — | — |  |  |
| `message_template` | `text` | — | — |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `nudge_rule_id`, `locale`

### `nudge_rules`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | ✓ | — | `teams.id` |  |
| `name` | `text` | — | — |  |  |
| `trigger_type` | `nudge_trigger_type` | — | — |  |  |
| `trigger_config` | `jsonb` | — | — |  |  |
| `message_template` | `text` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `severity` | `text` | — | ✓ |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `cooldown_hours` | `integer` | ✓ | — |  |  |
| `conditions` | `jsonb` | ✓ | — |  |  |
| `leader_rollup_threshold` | `integer` | ✓ | — |  |  |
| `send_email` | `boolean` | — | ✓ |  |  |
| `send_slack_dm` | `boolean` | — | ✓ |  |  |

### `okta_group_role_mappings`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `okta_group` | `text` | — | — |  |  |
| `role` | `role` | — | — |  |  |
| `team_id` | `uuid` | ✓ | — | `teams.id` (on delete: cascade) |  |
| `sort_order` | `integer` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `opp_review_dismissals`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `crm_opp_id` | `text` | — | — |  |  |
| `crm_opp_name` | `text` | — | — |  |  |
| `dismissed_by` | `uuid` | — | — | `users.id` |  |
| `dismissed_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `team_id`, `crm_opp_id`

### `outlook_events`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `text` | — | — |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `subject` | `text` | ✓ | — |  |  |
| `body_preview` | `text` | ✓ | — |  |  |
| `is_all_day` | `boolean` | — | ✓ |  |  |
| `start_datetime` | `timestamp with time zone` | — | — |  |  |
| `end_datetime` | `timestamp with time zone` | — | — |  |  |
| `location` | `text` | ✓ | — |  |  |
| `organizer_name` | `text` | ✓ | — |  |  |
| `organizer_email` | `text` | ✓ | — |  |  |
| `attendees` | `jsonb` | ✓ | — |  |  |
| `series_master_id` | `text` | ✓ | — |  |  |
| `event_type` | `text` | ✓ | — |  |  |
| `show_as` | `text` | ✓ | — |  |  |
| `is_cancelled` | `boolean` | ✓ | — |  |  |
| `response_status` | `text` | ✓ | — |  |  |
| `sensitivity` | `text` | ✓ | — |  |  |
| `online_meeting_url` | `text` | ✓ | — |  |  |
| `teams_checked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `fetched_at` | `timestamp with time zone` | — | ✓ |  |  |
| `suggested_crm_account_id` | `text` | ✓ | — |  |  |
| `suggested_crm_account_name` | `text` | ✓ | — |  |  |
| `suggested_crm_opportunity_id` | `text` | ✓ | — |  |  |
| `suggested_crm_opportunity_name` | `text` | ✓ | — |  |  |
| `suggested_crm_opportunity_account_id` | `text` | ✓ | — |  |  |
| `suggested_crm_opportunity_account_name` | `text` | ✓ | — |  |  |
| `crm_suggestion_computed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `crm_suggestion_candidates` | `jsonb` | ✓ | — |  |  |
| `user_override_crm_what_id` | `text` | ✓ | — |  |  |
| `user_override_crm_what_type` | `text` | ✓ | — |  |  |
| `user_override_crm_what_name` | `text` | ✓ | — |  |  |

### `password_history`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `password_hash` | `text` | — | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `password_reset_tokens`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `token_hash` | `text` | — | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `expires_at` | `timestamp with time zone` | — | — |  |  |
| `used_at` | `timestamp with time zone` | ✓ | — |  |  |
| `ip` | `text` | ✓ | — |  |  |
| `user_agent` | `text` | ✓ | — |  |  |

### `product_teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `product_id` | `uuid` | — | — | `products.id` (on delete: cascade) |  |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |

**Composite PK:** `product_id`, `team_id`

### `products`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `name` | `text` | — | — |  |  |
| `space` | `text` | ✓ | — |  |  |
| `abbreviation` | `text` | ✓ | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `icon_data_url` | `text` | ✓ | — |  |  |
| `tagline` | `text` | — | ✓ |  |  |
| `family` | `text` | ✓ | — |  |  |
| `module_label` | `text` | ✓ | — |  |  |
| `closing_question` | `text` | — | ✓ |  |  |
| `resonated_options` | `jsonb` | — | ✓ |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `icon_color` | `text` | ✓ | — |  |  |
| `demo_status` | `text` | — | ✓ |  |  |
| `demo_reviewed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `demo_reviewed_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `criteriaiq_ref` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique (some rows only):** `criteriaiq_ref`

### `role_permissions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `role` | `role` | — | — |  |  |
| `page_key` | `text` | — | — |  |  |
| `has_access` | `boolean` | — | ✓ |  |  |

**Composite PK:** `role`, `page_key`

### `sessions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `token_hash` | `text` | — | — |  | unique |
| `ip` | `text` | ✓ | — |  |  |
| `user_agent` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `last_used_at` | `timestamp with time zone` | — | ✓ |  |  |
| `expires_at` | `timestamp with time zone` | — | — |  |  |
| `revoked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `mfa_method` | `text` | ✓ | — |  |  |
| `demo_access_link_id` | `uuid` | ✓ | — | `demo_access_links.id` (on delete: cascade) |  |

### `sf_event_type_config`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `sf_picklist_value` | `text` | — | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `fallback_value` | `text` | ✓ | — |  |  |
| `typical_duration_minutes` | `integer` | ✓ | — |  |  |

### `sf_object_owner_cache`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `sf_id` | `text` | — | — |  | PK |
| `object_type` | `text` | — | — |  |  |
| `name` | `text` | ✓ | — |  |  |
| `account_id` | `text` | ✓ | — |  |  |
| `account_name` | `text` | ✓ | — |  |  |
| `owner_id` | `text` | ✓ | — |  |  |
| `owner_name` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `sf_user_names`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `sf_user_id` | `text` | — | — |  | PK |
| `name` | `text` | ✓ | — |  |  |
| `refreshed_at` | `timestamp with time zone` | — | ✓ |  |  |

### `subteam_users`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `subteam_id` | `uuid` | — | — | `subteams.id` (on delete: cascade) |  |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `role` | `text` | — | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `subteam_id`, `user_id`, `role`

### `subteams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `kind` | `text` | ✓ | — |  |  |
| `parent_subteam_id` | `uuid` | ✓ | — | `subteams.id` (on delete: set null) |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `team_id`, `name`

### `sync_issue_resolutions`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `source` | `text` | — | — |  |  |
| `issue_key` | `text` | — | — |  |  |
| `resolved_at` | `timestamp with time zone` | — | ✓ |  |  |
| `resolved_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |

### `system_settings`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `key` | `text` | — | — |  | PK |
| `value` | `jsonb` | — | — |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `team_activity_type_crm_extras`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_activity_type_id` | `uuid` | — | — | `team_activity_types.id` (on delete: cascade) |  |
| `kind` | `text` | — | — |  |  |
| `config` | `jsonb` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `team_activity_type_subtypes`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_activity_type_id` | `uuid` | — | — | `team_activity_types.id` (on delete: cascade) |  |
| `name` | `text` | — | — |  |  |
| `sort_order` | `integer` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

### `team_activity_types`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | ✓ | — | `teams.id` |  |
| `name` | `text` | — | — |  |  |
| `crm_object_type` | `crm_object_type` | — | ✓ |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `sort_order` | `integer` | — | — |  |  |
| `color` | `text` | ✓ | — |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `crm_picklist_value` | `text` | ✓ | — |  |  |
| `typical_duration_minutes` | `integer` | ✓ | — |  |  |
| `is_default_suggestion` | `boolean` | — | ✓ |  |  |
| `is_demo_type` | `boolean` | — | ✓ |  |  |
| `use_this_when` | `text` | ✓ | — |  |  |
| `usually_attach_to` | `text` | ✓ | — |  |  |
| `examples` | `text` | ✓ | — |  |  |

**Unique:** `team_id`, `name`

### `team_holiday_calendars`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `calendar_id` | `uuid` | — | — | `holiday_calendars.id` (on delete: cascade) |  |

**Composite PK:** `team_id`, `calendar_id`

### `team_members`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `team_id` | `uuid` | — | — | `teams.id` |  |
| `user_id` | `uuid` | — | — | `users.id` |  |
| `role` | `role` | — | — |  |  |

**Unique:** `team_id`, `user_id`

### `team_what_changed_settings`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) | PK |
| `settings` | `jsonb` | — | — |  |  |
| `updated_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `teams`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `name` | `text` | — | — |  |  |
| `slug` | `text` | — | — |  | unique |
| `description` | `text` | ✓ | — |  |  |
| `icon` | `text` | ✓ | — |  |  |
| `is_active` | `boolean` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `default_worker_type` | `text` | — | ✓ |  |  |
| `default_work_days` | `integer` | — | ✓ |  |  |
| `default_work_day_start_hour` | `integer` | — | ✓ |  |  |
| `default_work_day_end_hour` | `integer` | — | ✓ |  |  |
| `crm_departments` | `text[]` | — | ✓ |  |  |
| `manager_user_id` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `active_theme_id` | `uuid` | ✓ | — | `app_themes.id` (on delete: set null) |  |
| `slack_webhook_url` | `text` | ✓ | — |  |  |
| `guide_distinctions` | `text` | ✓ | — |  |  |
| `subtypes_enabled` | `boolean` | — | ✓ |  |  |
| `transcripts_leader_access` | `boolean` | — | ✓ |  |  |
| `ai_notes_enabled` | `boolean` | — | ✓ |  |  |
| `ai_notes_monthly_limit_usd` | `numeric(10, 2)` | ✓ | — |  |  |
| `ai_notes_default_sections` | `text[]` | ✓ | — |  |  |

### `user_holiday_calendars`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `calendar_id` | `uuid` | — | — | `holiday_calendars.id` (on delete: cascade) |  |

**Composite PK:** `user_id`, `calendar_id`

### `user_integrations`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` |  |
| `provider` | `integration_provider` | — | — |  |  |
| `access_token_encrypted` | `text` | ✓ | — |  |  |
| `refresh_token_encrypted` | `text` | ✓ | — |  |  |
| `expires_at` | `timestamp with time zone` | ✓ | — |  |  |
| `instance_url` | `text` | ✓ | — |  |  |
| `account_label` | `text` | ✓ | — |  |  |
| `last_error` | `text` | ✓ | — |  |  |
| `last_error_at` | `timestamp with time zone` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

**Unique:** `user_id`, `provider`

### `user_notification_prefs`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) | PK |
| `email_enabled` | `boolean` | — | ✓ |  |  |
| `email_transport` | `text` | — | ✓ |  |  |
| `timezone` | `text` | — | ✓ |  |  |
| `last_digest_at` | `timestamp with time zone` | ✓ | — |  |  |
| `weekly_recap_enabled` | `boolean` | — | ✓ |  |  |
| `last_weekly_recap_at` | `timestamp with time zone` | ✓ | — |  |  |
| `slack_dm_enabled` | `boolean` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `user_pto_days`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `date` | `date` | — | — |  |  |
| `note` | `text` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `user_id`, `date`

### `users`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `okta_id` | `text` | — | — |  | unique |
| `azure_id` | `text` | ✓ | — |  | unique |
| `email` | `text` | — | — |  | unique |
| `display_name` | `text` | — | — |  |  |
| `first_name` | `text` | ✓ | — |  |  |
| `last_name` | `text` | ✓ | — |  |  |
| `password_hash` | `text` | ✓ | — |  |  |
| `must_change_password` | `boolean` | — | ✓ |  |  |
| `password_changed_at` | `timestamp with time zone` | ✓ | — |  |  |
| `disabled_at` | `timestamp with time zone` | ✓ | — |  |  |
| `disabled_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `crm_user_id` | `text` | ✓ | — |  |  |
| `gong_user_id` | `text` | ✓ | — |  |  |
| `theme_preference` | `text` | — | ✓ |  |  |
| `timezone` | `text` | — | ✓ |  |  |
| `timezone_checked_at` | `timestamp with time zone` | ✓ | — |  |  |
| `timezone_source` | `text` | — | ✓ |  |  |
| `outlook_timezone` | `text` | ✓ | — |  |  |
| `is_app_admin` | `boolean` | — | ✓ |  |  |
| `can_see_all_teams` | `boolean` | — | ✓ |  |  |
| `is_default_admin` | `boolean` | — | ✓ |  |  |
| `auth_method` | `text` | — | ✓ |  |  |
| `default_team_id` | `uuid` | ✓ | — | `teams.id` (on delete: set null) |  |
| `work_days` | `integer` | — | ✓ |  |  |
| `work_day_start_hour` | `integer` | — | ✓ |  |  |
| `work_day_end_hour` | `integer` | — | ✓ |  |  |
| `work_hours_per_day` | `jsonb` | ✓ | — |  |  |
| `worker_type` | `text` | — | ✓ |  |  |
| `preferred_currency` | `text` | ✓ | — |  |  |
| `outlook_events_last_synced_at` | `timestamp with time zone` | ✓ | — |  |  |
| `outlook_writeback_enabled` | `boolean` | — | ✓ |  |  |
| `show_flight_deck` | `boolean` | — | ✓ |  |  |
| `non_activity_keywords` | `text[]` | ✓ | — |  |  |
| `ai_notes_sections` | `text[]` | ✓ | — |  |  |
| `private_meetings_as_non_activity` | `boolean` | — | ✓ |  |  |
| `default_subteam_id` | `uuid` | ✓ | — | `subteams.id` (on delete: set null) |  |
| `totp_secret_encrypted` | `text` | ✓ | — |  |  |
| `totp_enrolled_at` | `timestamp with time zone` | ✓ | — |  |  |
| `mfa_backup_codes_hash` | `jsonb` | ✓ | — |  |  |
| `slack_user_id` | `text` | ✓ | — |  |  |
| `snapshot_refresh_last_at` | `timestamp with time zone` | ✓ | — |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `updated_at` | `timestamp with time zone` | — | ✓ |  |  |

### `what_changed_summaries`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `team_id` | `uuid` | — | — | `teams.id` (on delete: cascade) |  |
| `week_start` | `date` | — | — |  |  |
| `sentences` | `jsonb` | — | — |  |  |
| `findings_hash` | `text` | — | — |  |  |
| `model` | `text` | ✓ | — |  |  |
| `written_by` | `uuid` | ✓ | — | `users.id` (on delete: set null) |  |
| `written_at` | `timestamp with time zone` | — | ✓ |  |  |

**Composite PK:** `team_id`, `week_start`

### `work_week_change_requests`

| Column | Type | Nullable | Default | FK | Notes |
|--------|------|----------|---------|----|----|
| `id` | `uuid` | — | ✓ |  | PK |
| `user_id` | `uuid` | — | — | `users.id` (on delete: cascade) |  |
| `requested_by` | `uuid` | — | — | `users.id` |  |
| `before_snapshot` | `jsonb` | — | — |  |  |
| `after_snapshot` | `jsonb` | — | — |  |  |
| `status` | `text` | — | ✓ |  |  |
| `created_at` | `timestamp with time zone` | — | ✓ |  |  |
| `resolved_at` | `timestamp with time zone` | ✓ | — |  |  |
| `resolved_by` | `uuid` | ✓ | — | `users.id` |  |
| `notes` | `text` | ✓ | — |  |  |

<!-- END AUTOGEN -->
