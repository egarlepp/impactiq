import { sql } from 'drizzle-orm'
import {
  pgTable,
  uuid,
  text,
  boolean,
  timestamp,
  decimal,
  integer,
  pgEnum,
  jsonb,
  date,
  unique,
  primaryKey,
  index,
  uniqueIndex,
  check,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

// Every generated key: a time-ordered UUID (version 7), so new rows go at the end of the primary
// key index. Postgres has uuidv7() from version 18; on an older server migration 0257 keeps
// gen_random_uuid() as the column default. Rows are always inserted without an id, so either works.
// Never sort by id: "newest" is created_at.
const NEW_ID = sql`uuidv7()`

export const roleEnum = pgEnum('role', ['contributor', 'leader', 'team_admin', 'admin'])
export const crmObjectTypeEnum = pgEnum('crm_object_type', ['Event', 'Task'])
export const activityStatusEnum = pgEnum('activity_status', ['draft', 'submitted'])
export const crmSyncStatusEnum = pgEnum('crm_sync_status', ['pending', 'synced', 'failed'])
// v1.156.0: status of writing a logged activity back to the user's Outlook
// calendar (per-user opt-in). Mirrors crm_sync_status.
export const outlookSyncStatusEnum = pgEnum('outlook_sync_status', ['pending', 'synced', 'failed'])
export const crmWhatTypeEnum = pgEnum('crm_what_type', ['Opportunity', 'Account', 'Campaign'])
// v1.258.0: admin triage state for activities.meetingTypeReason, reviewed
// from Admin → Monitoring → Activity Health. Null = not yet reviewed.
export const meetingReasonReviewStatusEnum = pgEnum('meeting_reason_review_status', ['ignore', 'will_watch', 'addressed'])
export const matchFieldEnum = pgEnum('match_field', ['subject', 'body', 'both'])
// v1.240.0: what a keyword rule does when it matches. 'suggest_type' is the
// original behavior (requires activityTypeId). 'mark_non_activity' skips
// suggesting a type entirely and instead auto-flags the event as a
// Non-Activity — see keywordRules.activityTypeId below and CLAUDE.md §7.
export const keywordRuleActionEnum = pgEnum('keyword_rule_action', ['suggest_type', 'mark_non_activity'])
export const nudgeTriggerTypeEnum = pgEnum('nudge_trigger_type', [
  'no_activity_days',
  'stage_no_type',
  'type_no_followup',
  'weekly_hours_below_target',
  'sf_sync_failed',
  'opportunity_stale',
  'product_gap',
])
// v1.225.0: 'calendar_derived' — the group's target is auto-computed from
// members' own trailing real Outlook meeting load (see resolver.ts and
// services/capacity/meetingLoad.ts) instead of a flat admin-set number.
// CLAUDE.md §12 for the full method table and the trust-boundary note this
// method carries (reading calendars for a capacity number, not just to
// pre-fill an activity).
export const capacityMethodEnum = pgEnum('capacity_method', [
  'fixed_hours',
  'self_declared',
  'exception_adjusted',
  'calendar_derived',
])
export const integrationProviderEnum = pgEnum('integration_provider', ['salesforce', 'microsoft'])
export const crmAlignmentRoleEnum = pgEnum('crm_alignment_role', ['manager', 'owner'])

export const teams = pgTable('teams', {
  id: uuid('id').primaryKey().default(NEW_ID),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  icon: text('icon'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  // Work-week defaults applied to new users on this team as starting values.
  // Users can then request changes via My Settings; the user row is the SOT.
  defaultWorkerType: text('default_worker_type').default('full_time').notNull(),
  defaultWorkDays: integer('default_work_days').default(31).notNull(),
  defaultWorkDayStartHour: integer('default_work_day_start_hour').default(9).notNull(),
  defaultWorkDayEndHour: integer('default_work_day_end_hour').default(18).notNull(),
  // Optional links to Salesforce User.Department values. Up to five.
  // Used by future dashboard scopes and by-department filters.
  crmDepartments: text('crm_departments').array().notNull().default([]),
  // Optional pointer to the ImpactIQ user who manages the team. Kept
  // nullable so an admin can create a team before picking a manager.
  managerUserId: uuid('manager_user_id').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  // v1.88.0: per-team active theme. When a user logs in, the app applies
  // their default team's active_theme_id (falling back to app_themes.
  // is_active, then the brand palette). Nullable so a team can inherit.
  activeThemeId: uuid('active_theme_id').references((): AnyPgColumn => appThemes.id, { onDelete: 'set null' }),
  // v1.64.0: Slack Incoming Webhook URL. When set, every in-app nudge
  // delivered to a team member also POSTs a compact card here. NULL =
  // Slack delivery off (in-app only). Not encrypted — webhooks are
  // per-team internal integrations, not user credentials.
  slackWebhookUrl: text('slack_webhook_url'),
  // v1.255.0: team-scoped free text rendered as the "Distinctions" section
  // at the bottom of the Guide page (e.g. Discovery vs Demo). Admin-edited
  // from the top of Admin → Activity Types since it isn't per-type.
  guideDistinctions: text('guide_distinctions'),
  // v1.256.0: team-wide kill switch for the Subtype picker on the Log
  // Activity form and Activity Templates (see teamActivityTypeSubtypes
  // below). Off by default — a team that hasn't configured any Subtypes
  // shouldn't suddenly grow an extra dropdown on every activity type just
  // because Subtypes shipped. Admin-toggled from Admin → Activity Types.
  subtypesEnabled: boolean('subtypes_enabled').default(false).notNull(),
  // v1.453.0 (Gong plan, phase 2): lets this team's leaders and team admins
  // read Gong transcripts on teammates' activities. Off by default; set by an
  // App Admin on Admin → Integrations → Gong. Read only by canReadTranscript().
  transcriptsLeaderAccess: boolean('transcripts_leader_access').default(false).notNull(),
  // v1.457.0 (Gong plan, phase 4): AI Notes. Off by default; a Team Admin
  // turns it on and picks the default sections, an App Admin sets the monthly
  // spend limit (USD, null = only the app-wide AI budget applies).
  aiNotesEnabled: boolean('ai_notes_enabled').default(false).notNull(),
  aiNotesMonthlyLimitUsd: decimal('ai_notes_monthly_limit_usd', { precision: 10, scale: 2 }),
  // Read until v1.471.0; now the team's Default AI Note profile holds them.
  aiNotesDefaultSections: text('ai_notes_default_sections').array(),
}, (t) => [
  index('teams_active_theme_id_idx').on(t.activeThemeId),
  index('teams_manager_user_id_idx').on(t.managerUserId),
  check('teams_default_worker_type_check', sql`default_worker_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'contractor'::text])`),
])

// Subteams — arbitrary sub-groupings inside a team. `kind` is admin
// categorization (region / type / other or null). Users are attached via
// subteamUsers, which carries the role (leader | member).
export const subteams = pgTable('subteams', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  kind: text('kind'),
  // v1.177.0: subteam hierarchy — a subteam may nest under another subteam in
  // the SAME team, up to 4 levels deep. Null = top-level. Self-referential FK.
  parentSubteamId: uuid('parent_subteam_id').references((): AnyPgColumn => subteams.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('idx_subteams_parent').on(t.parentSubteamId),
  unique('subteams_team_id_name_key').on(t.teamId, t.name),
])

export const subteamUsers = pgTable('subteam_users', {
  subteamId: uuid('subteam_id').notNull().references(() => subteams.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.subteamId, t.userId, t.role] }),
  index('idx_subteam_users_user').on(t.userId),
  check('subteam_users_role_check', sql`role = ANY (ARRAY['leader'::text, 'member'::text])`),
])

export const users = pgTable('users', {
  id: uuid('id').primaryKey().default(NEW_ID),
  oktaId: text('okta_id').notNull().unique(),
  // v1.178.0: Azure AD / Entra ID object id (oid/sub) for Azure SSO users.
  // Nullable — only set for users who signed in via Azure. oktaId still
  // carries a synthetic 'azure:<oid>' value to satisfy its NOT NULL/unique.
  azureId: text('azure_id').unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  // v1.127.0: First / last name split out of displayName so we can
  // group / sort / display by surname (e.g. All-users notes grouped
  // by last name). displayName stays as the canonical full-name field
  // rendered everywhere else — server keeps it in sync as
  // `${firstName} ${lastName}` on every user update.
  firstName: text('first_name'),
  lastName: text('last_name'),
  passwordHash: text('password_hash'),
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  // v1.323.0: when passwordHash was last set. Drives the 90-day password
  // expiry policy (§4) — only enforced for authMethod='password' accounts.
  // See migration 0142 for the deploy-day backfill rationale.
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
  // v1.425.0 (security audit L8): set when an App Admin disables the account.
  // requireAuth, every sign-in path and API keys refuse a disabled user.
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  disabledBy: uuid('disabled_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  crmUserId: text('crm_user_id'),
  // v1.453.0: a Gong user picked by an App Admin, overriding the email match.
  gongUserId: text('gong_user_id'),
  themePreference: text('theme_preference').default('system').notNull(),
  timezone: text('timezone').default('UTC').notNull(),
  timezoneCheckedAt: timestamp('timezone_checked_at', { withTimezone: true }),
  // v1.469.0: where users.timezone comes from ('auto' follows Outlook; 'crm' and
  // 'manual' are the user's own pick, which the Outlook check leaves alone) and
  // the mailbox's own timezone, kept so Settings can offer it back.
  timezoneSource: text('timezone_source').default('auto').notNull(),
  outlookTimezone: text('outlook_timezone'),
  isAppAdmin: boolean('is_app_admin').default(false).notNull(),
  canSeeAllTeams: boolean('can_see_all_teams').default(false).notNull(),
  isDefaultAdmin: boolean('is_default_admin').default(false).notNull(),
  authMethod: text('auth_method').default('both').notNull(),
  defaultTeamId: uuid('default_team_id').references(() => teams.id, { onDelete: 'set null' }),
  workDays: integer('work_days').default(31).notNull(),
  workDayStartHour: integer('work_day_start_hour').default(8).notNull(),
  workDayEndHour: integer('work_day_end_hour').default(18).notNull(),
  workHoursPerDay: jsonb('work_hours_per_day'),
  workerType: text('worker_type').default('full_time').notNull(),
  // v1.75.0: user's preferred display currency (ISO 4217 code). When
  // set, ACV/ARR/revenue pills convert from SF USD via the latest
  // fx_rates row. NULL = show raw USD.
  preferredCurrency: text('preferred_currency'),
  outlookEventsLastSyncedAt: timestamp('outlook_events_last_synced_at', { withTimezone: true }),
  // v1.156.0: per-user opt-in to write logged activities back to their own
  // Outlook calendar. Off by default — explicit, and requires reconnecting
  // Outlook to grant the Calendars.ReadWrite scope.
  outlookWritebackEnabled: boolean('outlook_writeback_enabled').default(false).notNull(),
  // v1.249.0: single flag behind both the Flight Deck modal's "Don't show
  // again" checkbox and the matching My Settings toggle — one boolean, two
  // entry points. Default true so a brand-new user sees it on first login.
  showFlightDeck: boolean('show_flight_deck').default(true).notNull(),
  // v1.243.0: personal Non-Activity subject keywords, set by the user in
  // My Settings → Data & Templates. A meeting whose subject contains any of
  // these is auto-marked Non-Activity in THIS user's ImpactIQ only — it never
  // affects anyone else, unlike the team-scoped admin keyword_rules.
  //
  // Evaluated AFTER the admin rules (so an admin rule that assigns a real
  // activity type still wins) but BEFORE the AI classifier, since an explicit
  // instruction from the user should outrank a guess.
  nonActivityKeywords: text('non_activity_keywords').array(),
  // v1.457.0: AI Notes sections this person wants (null = the team's default).
  aiNotesSections: text('ai_notes_sections').array(),
  // v1.262.0: "Private meetings → Non-Activity" — My Settings → Data &
  // Templates, next to Non-Activity Keywords, default checked. A distinct
  // rule from nonActivityKeywords above: this one consults the Outlook
  // event's sensitivity field (private/confidential), never subject text.
  // Same ordering as the keyword rule — after team keyword_rules, before
  // the AI classifier — and converges on the same non_activity_events
  // upsert as every other Non-Activity path (CLAUDE.md §7/§11).
  privateMeetingsAsNonActivity: boolean('private_meetings_as_non_activity').default(true).notNull(),
  // v1.263.0: self-service scheduling preference — My Settings → Work &
  // Notifications. Distinct from the admin-managed defaultTeamId ABOVE only
  // in that this route lets the user themselves change it (still the same
  // column/semantics everywhere else that reads it — Flight Deck, Themes,
  // cost-rate resolution). defaultSubteamId seeds the Scheduling page's
  // subteam filter and requires the user to actually belong to that subteam
  // under their default team; cleared whenever defaultTeamId changes since a
  // subteam only makes sense under the team it belongs to.
  defaultSubteamId: uuid('default_subteam_id').references(() => subteams.id, { onDelete: 'set null' }),
  totpSecretEncrypted: text('totp_secret_encrypted'),
  totpEnrolledAt: timestamp('totp_enrolled_at', { withTimezone: true }),
  mfaBackupCodesHash: jsonb('mfa_backup_codes_hash'),
  slackUserId: text('slack_user_id'),
  // v1.137.0: per-user throttle for manual SF Opp-snapshot refresh from Dashboard.
  snapshotRefreshLastAt: timestamp('snapshot_refresh_last_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('users_default_subteam_id_idx').on(t.defaultSubteamId),
  index('users_default_team_id_idx').on(t.defaultTeamId),
  index('users_slack_user_id').on(t.slackUserId),
  check('users_work_days_range', sql`(work_days >= 0) AND (work_days <= 127)`),
  check('users_work_day_start_range', sql`(work_day_start_hour >= 0) AND (work_day_start_hour <= 23)`),
  check('users_work_day_end_range', sql`work_day_end_hour BETWEEN 1 AND 24 AND work_day_end_hour > work_day_start_hour`),
  check('users_worker_type_check', sql`worker_type = ANY (ARRAY['full_time'::text, 'part_time'::text, 'contractor'::text])`),
  check('users_auth_method_check', sql`auth_method = ANY (ARRAY['password'::text, 'okta'::text, 'azure'::text, 'both'::text])`),
])

// v1.323.0: last few superseded password hashes for the reuse check —
// "can't reuse one of your last 5 passwords" checks the CURRENT hash on
// `users` plus the most recent PASSWORD_HISTORY_LIMIT-1 rows here. Only
// ever written for authMethod='password' accounts. Pruned to that count on
// every password change (see services/auth/passwordPolicy.ts) rather than
// growing unbounded.
export const passwordHistory = pgTable('password_history', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  passwordHash: text('password_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('password_history_user_id_idx').on(t.userId),
])

export const outlookEvents = pgTable('outlook_events', {
  id: text('id').primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  subject: text('subject'),
  bodyPreview: text('body_preview'),
  isAllDay: boolean('is_all_day').default(false).notNull(),
  startDatetime: timestamp('start_datetime', { withTimezone: true }).notNull(),
  endDatetime: timestamp('end_datetime', { withTimezone: true }).notNull(),
  location: text('location'),
  organizerName: text('organizer_name'),
  organizerEmail: text('organizer_email'),
  attendees: jsonb('attendees'),
  seriesMasterId: text('series_master_id'),
  eventType: text('event_type'),
  // v1.225.0: free/busy signal for calendar-derived capacity (§12). Graph
  // values verbatim, never re-encoded: showAs one of
  // free/tentative/busy/oof/workingElsewhere/unknown; responseStatus one of
  // organizer/none/tentativelyAccepted/accepted/declined/notResponded. Both
  // null on rows cached before this column existed, until the next sync
  // refreshes them — treated as "busy" by the capacity predicate in the
  // meantime (see src/server/services/capacity/meetingLoad.ts).
  showAs: text('show_as'),
  isCancelled: boolean('is_cancelled'),
  responseStatus: text('response_status'),
  // v1.262.0: Graph values normal/personal/private/confidential — see
  // GraphCalendarEvent.sensitivity in services/outlook/client.ts for the
  // full write-up. 'private' and 'confidential' both drive Private Meeting
  // treatment (CLAUDE.md §7).
  sensitivity: text('sensitivity'),
  // v1.519.0 (Call Transcripts, Microsoft Teams): the Teams join link of an
  // online meeting, and when its transcripts were last looked for
  // (services/teams/transcripts.ts). Never sent to the client.
  onlineMeetingUrl: text('online_meeting_url'),
  teamsCheckedAt: timestamp('teams_checked_at', { withTimezone: true }),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
  // v1.91.0: cached SF Account + Opportunity suggestions based on attendee
  // emails. Nulls when SF hasn't been consulted yet or found no matches.
  // Populated by src/server/services/outlook/sync.ts via
  // findSuggestionsForEmails; 24h TTL — rows older than that recompute on
  // the next sync. See notes in that file.
  suggestedCrmAccountId: text('suggested_crm_account_id'),
  suggestedCrmAccountName: text('suggested_crm_account_name'),
  suggestedCrmOpportunityId: text('suggested_crm_opportunity_id'),
  suggestedCrmOpportunityName: text('suggested_crm_opportunity_name'),
  // v1.117.0: cache the Opportunity's parent AccountId + Name so
  // approving the suggested card writes crmAccountId onto the activity
  // (enables the clickable Account link on ActivityCard).
  suggestedCrmOpportunityAccountId: text('suggested_crm_opportunity_account_id'),
  suggestedCrmOpportunityAccountName: text('suggested_crm_opportunity_account_name'),
  crmSuggestionComputedAt: timestamp('crm_suggestion_computed_at', { withTimezone: true }),
  crmSuggestionCandidates: jsonb('crm_suggestion_candidates'),
  userOverrideCrmWhatId: text('user_override_crm_what_id'),
  userOverrideCrmWhatType: text('user_override_crm_what_type'),
  userOverrideCrmWhatName: text('user_override_crm_what_name'),
}, (t) => [
  index('outlook_events_master').on(t.seriesMasterId),
  index('outlook_events_user_range').on(t.userId, t.startDatetime),
])

export const nonActivityEvents = pgTable('non_activity_events', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  outlookEventId: text('outlook_event_id').notNull(),
  markedAt: timestamp('marked_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.outlookEventId] })])

export const teamMembers = pgTable(
  'team_members',
  {
    id: uuid('id').primaryKey().default(NEW_ID),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: roleEnum('role').notNull(),
  },
  (t) => [unique().on(t.teamId, t.userId), index('team_members_user_idx').on(t.userId)],
)

export const teamActivityTypes = pgTable(
  'team_activity_types',
  {
    id: uuid('id').primaryKey().default(NEW_ID),
    teamId: uuid('team_id').references(() => teams.id),
    name: text('name').notNull(),
    crmObjectType: crmObjectTypeEnum('crm_object_type').default('Event').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    sortOrder: integer('sort_order').notNull(),
    color: text('color'),
    icon: text('icon'),
    // Optional override — the SF Type picklist value this activity type maps
    // to. NULL means "use the activity type name". Many activity types can
    // point at the same SF value (e.g. Build out / Test / Architect → Eval Work).
    crmPicklistValue: text('crm_picklist_value'),
    // v1.125.0: per-team typical duration used by the Estimated vs
    // Logged dashboard. When set, the orange "estimated" bar =
    // typical × activity count. Nullable — falls back to the SF
    // picklist config (sf_event_type_config.typical_duration_minutes)
    // matched by name for backwards compat.
    typicalDurationMinutes: integer('typical_duration_minutes'),
    // v1.240.0: the type the Outlook suggestion fallback picks when NO
    // keyword rule and NO AI classification produced a result. Previously
    // this fell back to "the first row an unordered query happened to
    // return", which was never actually configured — see the /suggestions
    // route. At most one true per team; enforced in the admin route, not
    // here, since teamId is a plain column on this table rather than a
    // many-to-many (see activityTypeTeams) — the per-team uniqueness is
    // therefore just "unset any other row with the same teamId".
    isDefaultSuggestion: boolean('is_default_suggestion').default(false).notNull(),
    // v1.493.0: activities of this type get the Plan a Demo / Start a Demo /
    // Review demo button (docs/demos.md). Set by a checkbox, never by the name.
    isDemoType: boolean('is_demo_type').default(false).notNull(),
    // v1.255.0: Guide fields — free text surfaced read-only on the new
    // Guide page so reps have an in-app reference for when to use this
    // type, what it's usually attached to, and worked examples. Optional;
    // a type with all three blank is simply skipped on the Guide page.
    useThisWhen: text('use_this_when'),
    usuallyAttachTo: text('usually_attach_to'),
    examples: text('examples'),
  },
  (t) => [unique().on(t.teamId, t.name)],
)

// v1.67.0: per-activity-type Salesforce Extras — additional SF context
// surfaced on the Activity form when that type is chosen. Two kinds:
// 'opp_field_display' (read-only field readout from the linked Opp) and
// 'related_object_picker' (SE picks one related SF record; Id + Name
// stored on activities.sf_related_*).
export const teamActivityTypeCrmExtras = pgTable('team_activity_type_crm_extras', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamActivityTypeId: uuid('team_activity_type_id').notNull().references(() => teamActivityTypes.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  config: jsonb('config').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('idx_atse_type').on(t.teamActivityTypeId),
])

// v1.337.0: multi-valued Salesforce ticket attachment, opt-in per Activity
// Type via a 'ticket_picker' teamActivityTypeCrmExtras row above (the kind
// column is plain text, so a new kind needs no migration here — only the
// app-level Zod/TS unions that dispatch on it). ImpactIQ-only storage: the
// ticket number links out to Salesforce for viewing, but nothing here is
// ever written back (buildSfRecord() in writeback.ts never reads this
// table) — same convention as Subtypes/Marketing Event Name. One activity
// can have many tickets, hence its own table rather than a column on
// activities — same shape as activityProducts below, but with a
// denormalized per-row snapshot (crmSubject/crmStatus/etc.) since a ticket is
// a live SF record with no local admin-managed row to join back to, the
// same reason crmWhatName/crmRelatedName are stored directly on activities
// rather than re-read live on every render.
export const activityCrmTickets = pgTable('activity_crm_tickets', {
  id: uuid('id').primaryKey().default(NEW_ID),
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  crmTicketId: text('crm_ticket_id').notNull(),
  crmTicketNumber: text('crm_ticket_number').notNull(),
  crmSubject: text('crm_subject'),
  crmDateOpened: timestamp('crm_date_opened', { withTimezone: true }),
  crmStatus: text('crm_status'),
  crmContact: text('crm_contact'),
  crmDescription: text('crm_description'),
  crmPlatform: text('crm_platform'),
  crmOwner: text('crm_owner'),
  attachedBy: uuid('attached_by').references(() => users.id, { onDelete: 'set null' }),
  attachedAt: timestamp('attached_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique().on(t.activityId, t.crmTicketId)])

// v1.255.0: free-text subtype labels an admin can attach to an activity
// type (e.g. Discovery → Initial Discovery / Technical Discovery /
// Architecture). Mirrors teamActivityTypeCrmExtras's shape.
// v1.256.0: no longer display-only — selectable on the Log Activity form
// and Activity Templates when teams.subtypes_enabled is true (see
// activities.subtype_id / activity_templates.subtype_id below). Never
// written back to Salesforce; ImpactIQ-only classification.
export const teamActivityTypeSubtypes = pgTable('team_activity_type_subtypes', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamActivityTypeId: uuid('team_activity_type_id').notNull().references(() => teamActivityTypes.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').default(100).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('team_activity_type_subtypes_team_activity_type_id_idx').on(t.teamActivityTypeId),
])

export const activities = pgTable('activities', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id),
  teamId: uuid('team_id')
    .notNull()
    .references(() => teams.id),
  title: text('title').notNull(),
  activityTypeId: uuid('activity_type_id')
    .notNull()
    .references(() => teamActivityTypes.id),
  // v1.256.0: optional finer-grained classification under activityTypeId
  // (e.g. Discovery → Technical Discovery). ImpactIQ-only — never part of
  // the Salesforce writeback payload (see buildSfRecord in writeback.ts).
  // subtypeName is a denormalized snapshot taken at selection time, same
  // convention as crmWhatName below: an admin renaming or deleting the
  // Subtype later must not blank out what a contributor actually picked.
  // onDelete: 'set null' so a deleted Subtype clears the FK but the
  // historical name label survives.
  subtypeId: uuid('subtype_id').references(() => teamActivityTypeSubtypes.id, { onDelete: 'set null' }),
  subtypeName: text('subtype_name'),
  // v1.257.0: optional free text captured only when the chosen activity
  // type is named "Meeting" (name-matched the same way Guide.tsx already
  // special-cases Meeting — see teamActivityTypes.name). "Meeting" is the
  // highest-volume, most generic type; this is product research (PRD §7
  // roadmap) to learn whether recurring reasons should become new/expanded
  // activity types, not a field anyone reports on yet. Optional by design —
  // requiring it on the single most common type would cut against the
  // contributor-first, low-friction logging goal in CLAUDE.md §1.
  meetingTypeReason: text('meeting_type_reason'),
  // v1.258.0: App Admin triage of the above, from Admin → Monitoring →
  // Activity Health. Null status = not yet reviewed ("New"). reviewedBy
  // uses onDelete: 'set null' — same convention as subtypeId — so deleting
  // the reviewing admin's account doesn't cascade into losing the review.
  meetingTypeReasonStatus: meetingReasonReviewStatusEnum('meeting_type_reason_status'),
  meetingTypeReasonReviewedBy: uuid('meeting_type_reason_reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  meetingTypeReasonReviewedAt: timestamp('meeting_type_reason_reviewed_at', { withTimezone: true }),
  // v1.334.0: optional free text captured only when the chosen activity
  // type is named "Marketing" (same name-matched convention as
  // meetingTypeReason above). ImpactIQ-only — never part of the Salesforce
  // writeback payload (see buildSfRecord in writeback.ts). No admin triage
  // workflow like meetingTypeReason's Activity Health page — this is just
  // a free-text label the contributor fills in (e.g. "Innovate Security
  // Summit"), not product research needing review.
  marketingEventName: text('marketing_event_name'),
  status: activityStatusEnum('status').default('draft').notNull(),
  startDatetime: timestamp('start_datetime', { withTimezone: true }).notNull(),
  endDatetime: timestamp('end_datetime', { withTimezone: true }).notNull(),
  effortHours: decimal('effort_hours', { precision: 4, scale: 2 }).notNull(),
  notes: text('notes'),
  location: text('location'),
  descriptionBody: text('description_body'),
  locationMode: text('location_mode').default('remote').notNull(),
  meetingOwner: text('meeting_owner'),
  // v1.319.0: kept alongside meetingOwner (name only) rather than folded into
  // one combined string, so cards can render the name and use the email only
  // for a hover tooltip / disambiguation — two people can share a display
  // name across different orgs. Never sent to Salesforce (writeback.ts keeps
  // using meetingOwner's plain name in its free-text notes, matching
  // Subtypes' "ImpactIQ-only, never in the SF payload" convention).
  meetingOwnerEmail: text('meeting_owner_email'),
  attendees: jsonb('attendees'),
  acv: decimal('acv', { precision: 14, scale: 2 }),
  // v1.176.0: out-of-pocket travel spend for a Remote activity ("Direct Costs").
  // Entered in the contributor's My-Settings display currency (stored in
  // incidentalCurrency) and FX-converted to USD for the cost dashboards.
  costTransportation: decimal('cost_transportation', { precision: 14, scale: 2 }),
  costLodging: decimal('cost_lodging', { precision: 14, scale: 2 }),
  costFood: decimal('cost_food', { precision: 14, scale: 2 }),
  incidentalCurrency: text('incidental_currency'),
  salesStage: text('sales_stage'),
  forecastCategory: text('forecast_category'),
  oppAmount: decimal('opp_amount', { precision: 14, scale: 2 }),
  // v1.137.0: refreshed from SF nightly + via manual endpoint. Lets the
  // User Leaderboard's Efficiency Ratio use CLOSED-WON ACV rather than
  // total ACV touched (an Opp still in Prospecting doesn't count as won).
  crmIsClosed: boolean('crm_is_closed').default(false),
  crmIsWon: boolean('crm_is_won').default(false),
  crmSnapshotRefreshedAt: timestamp('crm_snapshot_refreshed_at', { withTimezone: true }),
  oppCloseDate: date('opp_close_date'),
  outlookEventId: text('outlook_event_id'),
  // v1.262.0: snapshotted from the source Outlook event's sensitivity at
  // approval time (see outlookEvents.sensitivity), so the card can render
  // the Private Meeting treatment without a live Graph re-fetch and so it
  // survives even if outlookEventId later disconnects. Never flipped back
  // to false automatically — see CLAUDE.md §7 Private Meetings.
  isPrivateMeeting: boolean('is_private_meeting').default(false).notNull(),
  crmWhatId: text('crm_what_id'),
  crmWhatType: crmWhatTypeEnum('crm_what_type'),
  crmWhatName: text('crm_what_name'),
  // v1.97.0: display cache — Account of the linked Opportunity + current
  // Assigned SE — snapshotted from the ActivityForm's SF picker on save.
  // The card renders from these directly; the live SF fetches remain as
  // a fallback / refresh for the clickable Account URL.
  crmAccountId: text('crm_account_id'),
  crmAccountName: text('crm_account_name'),
  crmAssignedSeName: text('crm_assigned_se_name'),
  // v1.138.0: refreshed by refreshOppSnapshots when the matching
  // crm_field_mappings row has background_refresh = true.
  crmPrimaryEngineerName: text('crm_primary_engineer_name'),
  crmOppOwnerId: text('crm_opp_owner_id'),
  crmOppOwnerName: text('crm_opp_owner_name'),
  crmOppCloseDate: date('crm_opp_close_date'),
  // v1.67.0: SF child link surfaced by a per-activity-type extras
  // config (currently only Eval Work → Evaluation__c). Separate from
  // sfWhat so an activity can point at BOTH the parent Opportunity and
  // the specific Evaluation record.
  crmRelatedType: text('crm_related_type'),
  crmRelatedId: text('crm_related_id'),
  crmRelatedName: text('crm_related_name'),
  // v1.148.0: Evaluation__c ("Project") field snapshot — refreshed
  // nightly by refreshOppSnapshots and updated live whenever a user
  // edits them via PATCH /api/salesforce/evaluations/:id. Kept in the
  // sfRelated* group; avoids colliding with crmRelatedType (which holds
  // the SF object API name, e.g. "Evaluation__c").
  crmEvalStatus: text('crm_eval_status'),
  crmEvalStage: text('crm_eval_stage'),
  crmEvalType: text('crm_eval_type'),
  crmEvalStartDate: date('crm_eval_start_date'),
  crmEvalEndDate: date('crm_eval_end_date'),
  // v1.285.0: Evaluation__c Primary Engineer snapshot, same convention as
  // the other sf_eval_* fields above — refreshed nightly and by the Project
  // preview popover's live read, once a team maps eval_primary_engineer.
  crmEvalPrimaryEngineer: text('crm_eval_primary_engineer'),
  // Salesforce WhoId — accepts Contact and Lead. Free-form text with a
  // CHECK constraint so the polymorphic type can grow without an enum
  // migration if SF later adds Person Accounts as a valid Who target.
  crmWhoId: text('crm_who_id'),
  crmWhoType: text('crm_who_type'),
  crmWhoName: text('crm_who_name'),
  // v1.344.0: set by the nightly detect_disconnected_links job and by the
  // activity drawer's own live check (GET /api/salesforce/activity-link-status)
  // whenever a What/Who/Related id was requested from Salesforce but not
  // returned by a SUCCESSFUL query — never on a failed/thrown check, which
  // leaves these columns untouched. One boolean per link since each is an
  // independently-managed lookup. Self-healing: cleared back to false the
  // next time the linked record is found again.
  crmWhatDeleted: boolean('crm_what_deleted').default(false).notNull(),
  crmWhoDeleted: boolean('crm_who_deleted').default(false).notNull(),
  crmRelatedDeleted: boolean('crm_related_deleted').default(false).notNull(),
  crmDisconnectCheckedAt: timestamp('crm_disconnect_checked_at', { withTimezone: true }),
  crmRecordId: text('crm_record_id'),
  // v1.410.0: the CRM record in crm_record_id was already there and ImpactIQ
  // adopted it (a HubSpot meeting logged by HubSpot's own calendar sync)
  // rather than creating it. ImpactIQ then only fills in its own fields,
  // never the title/times/owner/body, and never deletes it.
  crmRecordAdopted: boolean('crm_record_adopted').default(false).notNull(),
  crmSyncStatus: crmSyncStatusEnum('crm_sync_status'),
  crmSyncError: text('crm_sync_error'),
  crmSyncedAt: timestamp('crm_synced_at', { withTimezone: true }),
  // v1.212.0: automatic retry of failed write-backs with exponential backoff.
  // attempts counts failed tries; nextRetryAt gates when the worker may re-pick
  // a failed row (null once it's exhausted the cap → parked for manual retry).
  crmSyncAttempts: integer('crm_sync_attempts').default(0).notNull(),
  crmNextRetryAt: timestamp('crm_next_retry_at', { withTimezone: true }),
  // v1.156.0: Outlook calendar write-back. The Graph event id we CREATED for
  // this activity (distinct from outlookEventId, which is the inbound meeting
  // an activity was created FROM). Only set for activities the user opted to
  // write to their calendar.
  outlookWritebackEventId: text('outlook_writeback_event_id'),
  outlookSyncStatus: outlookSyncStatusEnum('outlook_sync_status'),
  outlookSyncError: text('outlook_sync_error'),
  outlookSyncedAt: timestamp('outlook_synced_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  // v1.241.0: when this activity was APPROVED (status draft -> submitted).
  // Distinct from updatedAt, which any later edit moves, and from createdAt,
  // which is when the row appeared. Set once on the transition and not
  // cleared on un-approve, so a re-approve overwrites it with the newer date
  // rather than leaving a stale one.
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  // v1.242.0: the Outlook event this APPROVED activity came from (or that
  // ImpactIQ wrote back) has disappeared from the user's calendar.
  //
  // Only ever set from the deletion-reconcile pass in syncUserCalendar, which
  // runs solely after a SUCCESSFUL Graph fetch — "absent from Graph" and
  // "deleted" are not the same thing, and flagging a real activity because a
  // fetch failed would be worse than missing one. Cleared automatically if the
  // event reappears in a later sync.
  outlookDeletedAt: timestamp('outlook_deleted_at', { withTimezone: true }),
  // Set when the user picks Keep on the review card: the activity stays in
  // ImpactIQ + Salesforce and stops being re-flagged on every subsequent sync
  // (which would otherwise resurface it forever, since the event stays gone).
  // Also cleared on reappearance, so a re-created meeting starts fresh.
  outlookDeletedKept: boolean('outlook_deleted_kept').default(false).notNull(),
  isArchived: boolean('is_archived').default(false).notNull(),
  // v1.481.0: the logging tool's own id for an activity created through
  // POST /api/v1/activities/log (activities:log key), e.g. "demoiq:run:<id>".
  // Unique when set (partial index, migration 0187), so a retried call never
  // creates a second activity. Null for activities logged in ImpactIQ.
  externalRef: text('external_ref'),
}, (t) => [
  index('activities_account_idx').on(t.crmAccountId).where(sql`crm_account_id IS NOT NULL`),
  index('activities_activity_type_id_idx').on(t.activityTypeId),
  uniqueIndex('activities_external_ref_uniq').on(t.externalRef).where(sql`external_ref IS NOT NULL`),
  index('activities_opp15_idx').on(sql`"left"(crm_what_id, 15)`).where(sql`crm_what_type = 'Opportunity'::crm_what_type`),
  index('activities_outlook_deleted_idx').on(t.userId, t.outlookDeletedAt).where(sql`(outlook_deleted_at IS NOT NULL) AND (outlook_deleted_kept = false)`),
  index('activities_related15_idx').on(sql`"left"(crm_related_id, 15)`).where(sql`crm_related_id IS NOT NULL`),
  index('activities_sf_disconnect_flags_idx').on(t.teamId).where(sql`crm_what_deleted OR crm_who_deleted OR crm_related_deleted`),
  index('activities_subtype_id_idx').on(t.subtypeId),
  index('activities_team_created_submitted_idx').on(t.teamId, t.createdAt).where(sql`(status = 'submitted'::activity_status) AND (is_archived = false)`),
  index('activities_team_related_idx').on(t.teamId, t.crmRelatedId).where(sql`crm_related_id IS NOT NULL`),
  index('activities_team_start_submitted_idx').on(t.teamId, t.startDatetime).where(sql`(status = 'submitted'::activity_status) AND (is_archived = false)`),
  index('activities_user_outlook_idx').on(t.userId, t.outlookEventId),
  index('activities_user_start_idx').on(t.userId, t.startDatetime).where(sql`is_archived = false`),
  index('activities_what_idx').on(t.crmWhatType, t.crmWhatId).where(sql`crm_what_id IS NOT NULL`),
  index('activities_who_idx').on(t.crmWhoType, t.crmWhoId).where(sql`crm_who_id IS NOT NULL`),
  check('activities_location_mode_chk', sql`location_mode = ANY (ARRAY['remote'::text, 'onsite'::text])`),
  check('activities_sf_who_type_chk', sql`(crm_who_type IS NULL) OR (crm_who_type = ANY (ARRAY['Contact'::text, 'Lead'::text]))`),
])

// v1.259.0: generalized from an activity-writeback-only log into the
// tenant-wide "every Salesforce write attempt" trail behind Admin → CRM
// Sync → History. activityId is now nullable — a note push or an Engineer
// Notes prepend-update doesn't always originate from one specific activity
// row (an Evaluation record can be touched by several logged activities),
// so a row can stand on crmObject/crmRecordId/userId alone. `source`
// discriminates which subsystem wrote the row (see SyncSource in
// services/salesforce/syncAudit.ts); it defaults to 'activity_writeback'
// so every pre-existing row is correctly attributed without a backfill
// pass. `userId` is the acting user for sources that aren't necessarily
// the activity owner (e.g. an admin editing someone else's linked record).
export const activitySyncAudit = pgTable('activity_sync_audit', {
  id: uuid('id').primaryKey().default(NEW_ID),
  source: text('source').notNull().default('activity_writeback'),
  activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  attemptedAt: timestamp('attempted_at', { withTimezone: true }).defaultNow().notNull(),
  status: text('status').notNull(),
  operation: text('operation').notNull(),
  crmObject: text('crm_object'),
  crmRecordId: text('crm_record_id'),
  errorMessage: text('error_message'),
  payload: jsonb('payload'),
}, (t) => [
  index('activity_sync_audit_user_id_idx').on(t.userId),
  index('idx_activity_sync_audit_activity').on(t.activityId, t.attemptedAt.desc().nullsFirst()),
])

// v1.261.0: manual "I've handled this" annotation for a CRM Sync issue —
// Admin -> CRM Sync -> Issues -> Resolve. Deliberately NOT a status flip on
// the underlying row (activities.crmSyncStatus / activity_note_pushes.status
// stay whatever they actually are) — this is a separate admin annotation
// layered on top, so a resolution can never mask a genuinely new failure.
// issueKey is source-specific: activities.id for 'activity_writeback';
// `${activityNoteId}:${crmTargetType}:${crmTargetId}` for 'note_push' (the
// same latest-per-target grouping key the Issues query already uses — see
// admin.ts's /sync-issues route). A row is "currently resolved" only if
// this resolvedAt is >= the issue's own failure timestamp (updatedAt for
// activities, createdAt for note pushes) — computed at query time, not
// stored — so a fresh failure after resolution naturally reopens the
// issue with no extra bookkeeping. Multiple rows can accumulate per
// issueKey over time (resolve -> fails again -> resolve again); callers
// only ever care about the latest one.
export const syncIssueResolutions = pgTable('sync_issue_resolutions', {
  id: uuid('id').primaryKey().default(NEW_ID),
  source: text('source').notNull(),
  issueKey: text('issue_key').notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedBy: uuid('resolved_by').references(() => users.id, { onDelete: 'set null' }),
})

export const crmFieldMappings = pgTable('crm_field_mappings', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id')
    .notNull()
    .references(() => teams.id),
  appField: text('app_field').notNull(),
  crmFieldApi: text('crm_field_api').notNull(),
  // Free-form so admins can map into any SF SObject (Opportunity, Account,
  // custom objects) — not only Event/Task. Writeback still validates the
  // target against team_activity_types.crm_object_type for the Activity path.
  crmObject: text('crm_object').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  // 'read' | 'write' | 'read_write'. Writeback skips mappings whose direction
  // doesn't include write, letting admins pull reference data (ACV, Owner name)
  // without granting ImpactIQ authority to overwrite it.
  direction: text('direction').default('read_write').notNull(),
  // v1.138.0: when true, refreshOppSnapshots pulls this SF field on each
  // run and stamps its value back onto the linked activity row. Ignored
  // for write-only mappings.
  backgroundRefresh: boolean('background_refresh').default(false).notNull(),
  // v1.140.0: when true, this mapping is refresh-only — the SF field is
  // read from Salesforce on every refresh (implied backgroundRefresh),
  // but writeback + form-read paths skip the row entirely. Useful for
  // Opportunity metadata fields that dashboards depend on (Stage,
  // Forecast, IsWon, Assigned SE, …) which we never want to push back.
  refreshOnlyForReports: boolean('refresh_only_for_reports').default(false).notNull(),
  // Populated when the SF field is a reference type — the target SObject name
  // (e.g. OwnerId → 'User'). Enables future SOQL traversal for display.
  referenceTo: text('reference_to'),
  // When set, writeback forces crmFieldApi = constantValue and ignores appField
  // — used to hard-code fields like Activity_Status__c='Completed' or ShowAs='Busy'.
  constantValue: text('constant_value'),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }),
}, (t) => [
  index('crm_field_mappings_team_id_idx').on(t.teamId),
  check('sf_field_mappings_direction_chk', sql`direction = ANY (ARRAY['read'::text, 'write'::text, 'read_write'::text])`),
])

// v1.187.0: which SF fields mark an Opportunity as having a Solutions
// Engineer "attached" — drives the Attach Rate coverage dashboard. Team-
// scoped and admin-editable so an org whose engineer fields live on a
// different object (e.g. Evaluation__c) can point at them without a code
// deploy. Seeded with the four proven Opportunity fields.
export const attachRateFields = pgTable('attach_rate_fields', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id')
    .notNull()
    .references(() => teams.id),
  // SObject the field lives on (e.g. 'Opportunity'). Free-form to allow
  // custom objects; validated against a describe() before use.
  crmObject: text('crm_object').notNull(),
  // SF field API name (e.g. 'Assigned_SE__c').
  fieldApi: text('field_api').notNull(),
  // 'equals' → field != null; 'includes' → multi-select INCLUDES check.
  matchType: text('match_type').default('equals').notNull(),
  // v1.189.0: when true the field's values are Salesforce User Ids that the
  // dashboard resolves to display names via users.crm_user_id. When false the
  // values are already display names (e.g. a multi-select name picklist) and
  // are shown as-is. Lookup fields → true; name multi-selects → false.
  resolveUsers: boolean('resolve_users').default(true).notNull(),
  // v1.189.0: for fields on a non-Opportunity object (e.g. Evaluations__c),
  // the API name of the lookup on THAT object pointing back to Opportunity,
  // used to roll the object's rows up to their parent opp. Null for
  // Opportunity-object fields; defaults to 'Opportunity__c' server-side.
  oppLinkField: text('opp_link_field'),
  // v1.192.0: admin-editable label for the role this field represents
  // (e.g. 'Assigned SE', 'Primary Engineer'), shown in the dashboard's
  // per-role breakdown card. Falls back to a humanized field API name.
  roleLabel: text('role_label'),
  isActive: boolean('is_active').default(true).notNull(),
}, (t) => [
  index('attach_rate_fields_team_id_idx').on(t.teamId),
])

// v1.188.0: local snapshot of Salesforce opportunities used by the Attach
// Rate dashboard. Refreshed on a schedule so the dashboard, its Compare
// modes, and its trend series all read from Postgres (fast local GROUP BYs)
// instead of hammering SF with a live query per view. One row per opp.
// `fieldValues` stores the SE user ids found in each configured attach field
// ({ fieldApi: [crmUserId, …] }) rather than a precomputed boolean, so each
// team can define "attached" differently and the rate is computed at query
// time against that team's active attach_rate_fields config.
export const crmOpportunityCoverage = pgTable('crm_opportunity_coverage', {
  oppId: text('opp_id').primaryKey(),
  createdDate: date('created_date'),
  closeDate: date('close_date'),
  stageName: text('stage_name'),
  forecastCategory: text('forecast_category'),
  isClosed: boolean('is_closed').default(false).notNull(),
  // v1.572.0: closed won, so the weekly Impacted ACV tiles can tell Won from Lost.
  isWon: boolean('is_won').default(false).notNull(),
  fieldValues: jsonb('field_values'),
  // v1.192.0: Opportunity OwnerId (for the Sales-Team-Alignment rep-owned
  // breakdown) and Amount (for the ACV-weighted attach rate).
  ownerId: text('owner_id'),
  amount: decimal('amount', { precision: 18, scale: 2 }),
  // v1.203.0: Opportunity Total_Acv__c — the ACV figure the rest of the app
  // shows and filters on. Attach-rate ACV weighting + the ACV-range filter
  // prefer this over Amount (falling back to Amount until a refresh runs).
  totalAcv: decimal('total_acv', { precision: 18, scale: 2 }),
  // v1.193.0: Opportunity Name, so the "no Assigned SE" call-out can name
  // the opportunities that are attached only via secondary signals.
  oppName: text('opp_name'),
  // v1.194.0: Opportunity Owner Name, shown in the call-out alongside a
  // suggested SE (from Sales Team Alignment on the owner).
  ownerName: text('owner_name'),
  snapshotAt: timestamp('snapshot_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('idx_opp_coverage_close').on(t.closeDate),
  index('idx_opp_coverage_created').on(t.createdDate),
  index('idx_opp_coverage_open').on(t.isClosed),
  index('idx_opp_coverage_owner').on(t.ownerId),
])

// v1.190.0: daily point-in-time history of the open-pipeline attach rate
// per team, so the Attach Rate dashboard's Open Pipeline basis can show
// week-over-week Compare and a weekly trend (the live snapshot alone has no
// past to compare against). Overall per team only — Stage/Forecast slices
// are not retained. Accrues from deploy onward; one row per team per day.
export const attachRateHistory = pgTable('attach_rate_history', {
  teamId: uuid('team_id').notNull().references(() => teams.id),
  snapshotDate: date('snapshot_date').notNull(),
  total: integer('total').default(0).notNull(),
  attached: integer('attached').default(0).notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.snapshotDate] })])

// v1.191.0: Salesforce User Id → Name cache, filled during the coverage
// refresh so the Attach Rate per-SE breakdown can show display names for
// engineer lookup fields even when the SF user isn't an ImpactIQ user.
export const sfUserNames = pgTable('sf_user_names', {
  sfUserId: text('sf_user_id').primaryKey(),
  name: text('name'),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).defaultNow().notNull(),
})

// ---------------------------------------------------------------------------
// v1.213.0: Historical Salesforce Event import (pre-ImpactIQ activity).
//
// HARD RULE: rows in crm_historical_events are NEVER joined into cost,
// capacity, utilization, or any dollar figure. Their hours are ESTIMATES
// derived from the meeting length scheduled in Salesforce, not effort a
// person logged. There is deliberately no cost column, no FK to activities,
// and the hours column is named estimatedHours (not effortHours) so nothing
// in services/capacity/resolver.ts can pick it up by accident.
//
// These live outside `activities` because activities.userId / .teamId /
// .activityTypeId are all NOT NULL, and historical rows legitimately have
// none of the three (departed employees, unmapped SF Type values).
//
// Partial indexes for these tables are declared as raw SQL in
// drizzle/migrations/0111_historical_events.sql (Drizzle's index builder
// can't express `WHERE ...`), following the 0109_perf_indexes precedent.
// ---------------------------------------------------------------------------

// Declared before crmHistoricalEvents because that table FKs into it.
export const crmHistoricalImportRuns = pgTable('crm_historical_import_runs', {
  id: uuid('id').primaryKey().default(NEW_ID),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  // 'running' | 'ok' | 'error' | 'cancelled' | 'paused'
  status: text('status').notNull(),
  triggeredBy: uuid('triggered_by').references(() => users.id, { onDelete: 'set null' }),
  // 'backfill' | 'opp_refresh' | 'relink'
  kind: text('kind').notNull(),
  // The time slice this run covered — the human-readable provenance anchor.
  sliceFrom: timestamp('slice_from', { withTimezone: true }),
  sliceTo: timestamp('slice_to', { withTimezone: true }),
  eventsFetched: integer('events_fetched').default(0).notNull(),
  eventsInserted: integer('events_inserted').default(0).notNull(),
  eventsSkipped: integer('events_skipped').default(0).notNull(),
  // v1.215.0: dropped by an exclusion rule. Deliberately separate from
  // eventsSkipped, which means "malformed, no Id".
  eventsExcluded: integer('events_excluded').default(0).notNull(),
  oppsUpserted: integer('opps_upserted').default(0).notNull(),
  accountsUpserted: integer('accounts_upserted').default(0).notNull(),
  usersMatched: integer('users_matched').default(0).notNull(),
  usersUnmatched: integer('users_unmatched').default(0).notNull(),
  typesMatched: integer('types_matched').default(0).notNull(),
  typesUnmatched: integer('types_unmatched').default(0).notNull(),
  crmApiCalls: integer('crm_api_calls').default(0).notNull(),
  durationMs: integer('duration_ms'),
  error: text('error'),
  detail: jsonb('detail'),
})

export const crmHistoricalEvents = pgTable('crm_historical_events', {
  // SF Event Id — natural key, which is what makes slice replay idempotent.
  crmEventId: text('crm_event_id').primaryKey(),

  // --- raw Salesforce payload, always kept verbatim ---
  subject: text('subject'),
  crmType: text('crm_type'), // Event.Type picklist, unmodified
  activityDate: date('activity_date'),
  startDatetime: timestamp('start_datetime', { withTimezone: true }),
  endDatetime: timestamp('end_datetime', { withTimezone: true }),
  durationMinutes: integer('duration_minutes'),
  isAllDayEvent: boolean('is_all_day_event').default(false).notNull(),
  isRecurrence: boolean('is_recurrence').default(false).notNull(),
  ownerCrmUserId: text('owner_crm_user_id'),
  ownerCrmUserName: text('owner_crm_user_name'),
  // v1.215.0: who CREATED the Event in Salesforce, as opposed to who owns it.
  // Integrations like Outreach create Events and assign them to a human owner,
  // so this is the only field that identifies machine-generated activity.
  createdByCrmUserId: text('created_by_crm_user_id'),
  createdByCrmUserName: text('created_by_crm_user_name'),
  whatId: text('what_id'),
  whatType: text('what_type'),
  whatName: text('what_name'),
  whoId: text('who_id'),
  accountId: text('account_id'),
  description: text('description'),
  location: text('location'),
  crmCreatedDate: timestamp('crm_created_date', { withTimezone: true }),
  crmSystemModstamp: timestamp('crm_system_modstamp', { withTimezone: true }),

  // --- best-effort local linkage; ALL nullable, by design ---
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
  activityTypeId: uuid('activity_type_id').references(() => teamActivityTypes.id, { onDelete: 'set null' }),
  // How each link was made: 'sf_user_id' (stored value, kept) | 'email' | null, and
  // 'picklist_override' | 'name_exact' | 'admin_map' | null.
  userMatchMethod: text('user_match_method'),
  typeMatchMethod: text('type_match_method'),

  // --- derived, explicitly non-monetary ---
  estimatedHours: decimal('estimated_hours', { precision: 6, scale: 2 }),

  // --- provenance ---
  importRunId: uuid('import_run_id').references(() => crmHistoricalImportRuns.id, { onDelete: 'set null' }),
  importedAt: timestamp('imported_at', { withTimezone: true }).defaultNow().notNull(),
  relinkedAt: timestamp('relinked_at', { withTimezone: true }),
}, (t) => [
  index('idx_hist_events_account').on(t.accountId, t.activityDate.desc().nullsFirst()).where(sql`account_id IS NOT NULL`),
  index('idx_hist_events_created_by').on(t.createdByCrmUserId).where(sql`created_by_crm_user_id IS NOT NULL`),
  index('idx_hist_events_date').on(t.activityDate.desc().nullsFirst()),
  index('idx_hist_events_run').on(t.importRunId),
  index('idx_hist_events_team_date').on(t.teamId, t.activityDate.desc().nullsFirst()).where(sql`team_id IS NOT NULL`),
  index('idx_hist_events_type').on(t.activityTypeId, t.activityDate.desc().nullsFirst()).where(sql`activity_type_id IS NOT NULL`),
  index('idx_hist_events_unmatched').on(t.ownerCrmUserId).where(sql`user_id IS NULL`),
  index('idx_hist_events_user_date').on(t.userId, t.activityDate.desc().nullsFirst()).where(sql`user_id IS NOT NULL`),
  index('idx_hist_events_what').on(t.whatId, t.activityDate.desc().nullsFirst()).where(sql`what_id IS NOT NULL`),
])

// Local mirror of every Opportunity referenced by an imported historical
// Event. Deliberately NOT crm_opportunity_coverage: that table is
// attach-rate-config-gated, row-capped, culls closed opps after 2 years, and
// continuously re-snapshots open ones. This one is uncapped,
// config-independent, and immutable once the opp closes.
export const crmHistoricalOpportunities = pgTable('crm_historical_opportunities', {
  oppId: text('opp_id').primaryKey(),
  oppName: text('opp_name'),
  accountId: text('account_id'),
  accountName: text('account_name'),
  stageName: text('stage_name'),
  forecastCategory: text('forecast_category'),
  isClosed: boolean('is_closed').default(false).notNull(),
  isWon: boolean('is_won').default(false).notNull(),
  amount: decimal('amount', { precision: 18, scale: 2 }),
  totalAcv: decimal('total_acv', { precision: 18, scale: 2 }),
  closeDate: date('close_date'),
  createdDate: date('created_date'),
  ownerId: text('owner_id'),
  ownerName: text('owner_name'),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).defaultNow().notNull(),
  firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).defaultNow().notNull(),
  // Set once, the first time IsClosed = true is observed; never cleared.
  // A non-null frozenAt permanently excludes the row from the refresh SELECT —
  // this is the enforcement point for "closed opps are never refreshed".
  frozenAt: timestamp('frozen_at', { withTimezone: true }),
}, (t) => [
  index('idx_hist_opps_account').on(t.accountId),
  index('idx_hist_opps_to_refresh').on(t.refreshedAt).where(sql`frozen_at IS NULL`),
])

// Immutable account name cache so history views don't need a live SF call.
export const crmHistoricalAccounts = pgTable('crm_historical_accounts', {
  accountId: text('account_id').primaryKey(),
  name: text('name'),
  ownerId: text('owner_id'),
  industry: text('industry'),
  importedAt: timestamp('imported_at', { withTimezone: true }).defaultNow().notNull(),
})

// Admin override for SF Event.Type -> local activity type, consulted after
// the picklist/name ladders. Exists so a mis-mapped 3-year history is fixable
// by re-running relink instead of re-importing from Salesforce.
export const crmHistoricalTypeMap = pgTable('crm_historical_type_map', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  crmTypeValue: text('crm_type_value').notNull(), // lowercased Event.Type
  activityTypeId: uuid('activity_type_id').references(() => teamActivityTypes.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.teamId, t.crmTypeValue] }),
  index('crm_historical_type_map_activity_type_id_idx').on(t.activityTypeId),
])

// v1.215.0: admin-managed exclusion lists for the historical import.
//
// Two independent rules — by Salesforce CreatedById and by OwnerId — kept in
// one table with a closed two-value discriminator. They're structurally
// identical and differ only in which event column the predicate targets, so
// splitting them would duplicate the loader, routes, and types to express a
// single ternary. The composite PK is deliberate: the same SF Id can
// legitimately appear in both lists.
//
// This exists because integration users are indistinguishable from humans in
// Salesforce — Outreach has UserType 'Standard' and a System Administrator
// profile — so there is no heuristic, only an explicit list.
export const crmHistoricalExclusions = pgTable('crm_historical_exclusions', {
  // 'created_by' | 'owner' (CHECK constraint lives in migration 0112)
  kind: text('kind').notNull(),
  crmUserId: text('crm_user_id').notNull(),
  label: text('label'),
  note: text('note'),
  isActive: boolean('is_active').default(true).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  lastPurgedAt: timestamp('last_purged_at', { withTimezone: true }),
  purgedCount: integer('purged_count').default(0).notNull(),
}, (t) => [
  primaryKey({ columns: [t.kind, t.crmUserId] }),
  index('idx_hist_excl_active').on(t.kind).where(sql`is_active`),
  check('sf_historical_exclusions_kind_check', sql`kind = ANY (ARRAY['created_by'::text, 'owner'::text])`),
])

// Backward-walking cursor for the resumable backfill. Distinct from
// crm_snapshot_state, which is a forward watermark; the ongoing open-opp
// refresh does reuse that table under key 'historical_opp_refresh'.
export const crmHistoricalBackfillState = pgTable('crm_historical_backfill_state', {
  key: text('key').primaryKey(), // 'events'
  // Everything strictly OLDER than this is still to do.
  cursorBefore: timestamp('cursor_before', { withTimezone: true }).notNull(),
  // Hard floor; cursorBefore <= floorAt means the backfill is complete.
  floorAt: timestamp('floor_at', { withTimezone: true }).notNull(),
  sliceDays: integer('slice_days').default(90).notNull(),
  // 'idle' | 'running' | 'paused' | 'complete' | 'error'
  status: text('status').default('idle').notNull(),
  lastRunId: uuid('last_run_id').references(() => crmHistoricalImportRuns.id, { onDelete: 'set null' }),
  totalEventsImported: integer('total_events_imported').default(0).notNull(),
  totalSlicesDone: integer('total_slices_done').default(0).notNull(),
  lastError: text('last_error'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const sfEventTypeConfig = pgTable('sf_event_type_config', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id')
    .notNull()
    .references(() => teams.id),
  sfPicklistValue: text('sf_picklist_value').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  fallbackValue: text('fallback_value'),
  typicalDurationMinutes: integer('typical_duration_minutes'),
}, (t) => [
  index('sf_event_type_config_team_id_idx').on(t.teamId),
])

export const keywordRules = pgTable('keyword_rules', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').references(() => teams.id),
  keywords: text('keywords').array().notNull(),
  // v1.240.0: nullable — NULL when action = 'mark_non_activity', since that
  // action doesn't suggest a type at all. Required (enforced in the admin
  // route, not a DB constraint) when action = 'suggest_type'.
  activityTypeId: uuid('activity_type_id')
    .references(() => teamActivityTypes.id),
  matchField: matchFieldEnum('match_field').notNull(),
  priority: integer('priority').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  action: keywordRuleActionEnum('action').default('suggest_type').notNull(),
}, (t) => [
  index('keyword_rules_activity_type_id_idx').on(t.activityTypeId),
  index('keyword_rules_team_id_idx').on(t.teamId),
])

export const nudgeRules = pgTable('nudge_rules', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').references(() => teams.id),
  // v1.324.0: admin-editable display name, used to tell apart rules that
  // share a triggerType — the Nudge History page's "Nudge" filter/column
  // and Audit Log both identify a rule by this, not the raw trigger_type.
  // Backfilled (migration 0143) to a Title Case version of trigger_type for
  // every pre-existing rule; admin can rename freely afterward.
  name: text('name').notNull(),
  triggerType: nudgeTriggerTypeEnum('trigger_type').notNull(),
  triggerConfig: jsonb('trigger_config').notNull(),
  messageTemplate: text('message_template').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  // v1.62.0 (Batch A): severity drives notification card color +
  // downstream email urgency; icon is a lucide identifier rendered as
  // a chip on the notification card. Null icon → default per trigger.
  severity: text('severity').notNull().default('info'),
  icon: text('icon'),
  // v1.63.0 (Batch B): minimum hours between deliveries of this rule to
  // the same user. NULL → no cooldown (fires whenever the trigger holds).
  cooldownHours: integer('cooldown_hours'),
  // v1.65.0 (Final batch): optional AND/OR combinator layered on top of
  // the base trigger. Shape: {op:'AND'|'OR', clauses:[{triggerType,config}]}.
  // NULL preserves single-trigger behavior.
  conditions: jsonb('conditions'),
  // v1.65.0 (Final batch): when non-null, this rule is a LEADER rollup —
  // it fires for a team leader whose direct reports have ≥ threshold total
  // overdue nudges of the same base type. Ignored for non-leaders.
  leaderRollupThreshold: integer('leader_rollup_threshold'),
  // v1.96.0: per-rule email delivery toggle. When true, the nudge is
  // ALSO sent as an email using the team's active theme email template
  // (in addition to the in-app card). Defaults false — teams opt in per
  // rule so noisy rules don't blast mailboxes.
  sendEmail: boolean('send_email').default(false).notNull(),
  // v1.433.0: per-rule "Also send as a Slack DM" toggle. Delivered by the
  // workspace bot (Admin → Integrations → Slack) to the user's linked
  // users.slack_user_id, unless they turned Slack DMs off in My Settings.
  // Defaults false, same opt-in reasoning as sendEmail.
  sendSlackDm: boolean('send_slack_dm').default(false).notNull(),
}, (t) => [
  index('nudge_rules_team_id_idx').on(t.teamId),
])

// v1.125.0: per-locale translations for a nudge rule's message_template.
// Admin adds one row per language they want to support. Server picks the
// row matching the recipient's locale; if missing, falls back to the
// base nudge_rules.message_template. Deleting the parent rule cascades.
export const nudgeRuleTranslations = pgTable('nudge_rule_translations', {
  id: uuid('id').primaryKey().default(NEW_ID),
  nudgeRuleId: uuid('nudge_rule_id').notNull().references(() => nudgeRules.id, { onDelete: 'cascade' }),
  locale: text('locale').notNull(),
  messageTemplate: text('message_template').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique().on(t.nudgeRuleId, t.locale)])

export const nudgeEvents = pgTable('nudge_events', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  nudgeRuleId: uuid('nudge_rule_id').references(() => nudgeRules.id, { onDelete: 'set null' }),
  triggerType: text('trigger_type').notNull(),
  message: text('message').notNull(),
  channel: text('channel').notNull().default('in_app'),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  index('idx_nudge_events_delivered').on(t.deliveredAt.desc().nullsFirst()),
  index('idx_nudge_events_user').on(t.userId, t.deliveredAt.desc().nullsFirst()),
  index('nudge_events_nudge_rule_id_idx').on(t.nudgeRuleId),
  index('nudge_events_team_id_idx').on(t.teamId),
])

export const nudgeDismissals = pgTable('nudge_dismissals', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  nudgeRuleId: uuid('nudge_rule_id')
    .notNull()
    .references(() => nudgeRules.id, { onDelete: 'cascade' }),
  dismissedAt: timestamp('dismissed_at', { withTimezone: true }).defaultNow().notNull(),
  // v1.287.0: nullable — NULL means "closed out permanently" (never
  // re-fire this rule for this user), as opposed to a snooze that expires
  // at a specific time. See migration 0140.
  expiresAt: timestamp('expires_at', { withTimezone: true }),
}, (t) => [
  index('nudge_dismissals_nudge_rule_id_idx').on(t.nudgeRuleId),
  index('nudge_dismissals_user_id_idx').on(t.userId),
])

// "Closed Lost — Needs Review" dashboard dismissals. A leader/admin marking
// one Opportunity as "reviewed, genuinely nothing to relink" so it stops
// resurfacing in that team's queue. Modeled on nudgeDismissals above but
// simpler — no expiresAt/nullable-permanent split, since this is a one-time
// judgment call about an already-closed Opportunity, not a recurring
// reminder that needs re-surfacing on a schedule. crmOppName is denormalized
// (same convention as activities.crmWhatName) so the Show Dismissed view
// never needs a live SF read just to render.
export const oppReviewDismissals = pgTable('opp_review_dismissals', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id),
  crmOppId: text('crm_opp_id').notNull(),
  crmOppName: text('crm_opp_name').notNull(),
  dismissedBy: uuid('dismissed_by').notNull().references(() => users.id),
  dismissedAt: timestamp('dismissed_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique().on(t.teamId, t.crmOppId)])

// Capacity groups — a named policy setting a weekly-hour target. Attached
// to any number of teams via capacity_group_teams. Overrides in
// capacity_user_overrides beat the group target for specific users +
// dated windows (PTO, ramp, rotation, etc.). Resolved through a single
// server-side function: src/server/services/capacity/resolver.ts.
export const capacityGroups = pgTable('capacity_groups', {
  id: uuid('id').primaryKey().default(NEW_ID),
  name: text('name').notNull(),
  targetHoursPerWeek: decimal('target_hours_per_week', { precision: 4, scale: 1 }),
  capacityMethod: capacityMethodEnum('capacity_method').notNull(),
  region: text('region'),
  roleType: text('role_type'),
  // v1.225.0: admin opt-in, per group — shows the calendar-derived "Meeting
  // Load" figure alongside logged/target hours on leader dashboards for this
  // group's members. Independent of capacityMethod: a fixed_hours group can
  // still show the signal without switching its target-setting method.
  showRealMeetingLoad: boolean('show_real_meeting_load').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const capacityGroupTeams = pgTable(
  'capacity_group_teams',
  {
    groupId: uuid('group_id').notNull().references(() => capacityGroups.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.groupId, t.teamId] }),
    // A team belongs to at most one capacity group — the constraint that
    // makes the resolver deterministic.
    teamUnique: unique('capacity_group_teams_team_id_unique').on(t.teamId),
  }),
)

export const capacityUserOverrides = pgTable('capacity_user_overrides', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  targetHoursPerWeek: decimal('target_hours_per_week', { precision: 4, scale: 1 }).notNull(),
  reason: text('reason').notNull(),
  effectiveFrom: date('effective_from').notNull(),
  effectiveTo: date('effective_to'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('capacity_user_overrides_team_id_idx').on(t.teamId),
  index('capacity_user_overrides_user_team_idx').on(t.userId, t.teamId, t.effectiveFrom),
])

// Cost groups — mirror of capacity_groups but for hourly cost + currency.
// Same resolver pattern (override → group-via-team → unset).
export const costGroups = pgTable('cost_groups', {
  id: uuid('id').primaryKey().default(NEW_ID),
  name: text('name').notNull(),
  hourlyCostRate: decimal('hourly_cost_rate', { precision: 10, scale: 2 }).notNull(),
  currency: text('currency').default('USD').notNull(),
  region: text('region'),
  roleType: text('role_type'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const costGroupTeams = pgTable(
  'cost_group_teams',
  {
    groupId: uuid('group_id').notNull().references(() => costGroups.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.groupId, t.teamId] }),
    teamUnique: unique('cost_group_teams_team_id_unique').on(t.teamId),
  }),
)

export const costUserOverrides = pgTable('cost_user_overrides', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  hourlyCostRate: decimal('hourly_cost_rate', { precision: 10, scale: 2 }).notNull(),
  currency: text('currency').default('USD').notNull(),
  reason: text('reason').notNull(),
  effectiveFrom: date('effective_from').notNull(),
  effectiveTo: date('effective_to'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('cost_user_overrides_team_id_idx').on(t.teamId),
  index('cost_user_overrides_user_team_idx').on(t.userId, t.teamId, t.effectiveFrom),
])

// Daily FX rates fetched from the European Central Bank (or manually
// entered). Every rate is quoted vs USD as the reference so dashboards can
// convert any cost currency to a single display currency.
//   rate = value in `currency` per 1 USD
// Refreshed by an admin-triggered POST /api/admin/fx-rates/refresh.
export const fxRates = pgTable(
  'fx_rates',
  {
    id: uuid('id').primaryKey().default(NEW_ID),
    currency: text('currency').notNull(),
    ratePerUsd: decimal('rate_per_usd', { precision: 20, scale: 8 }).notNull(),
    source: text('source').notNull(), // 'ecb' | 'manual'
    asOf: date('as_of').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.currency, t.asOf)],
)

export const userIntegrations = pgTable(
  'user_integrations',
  {
    id: uuid('id').primaryKey().default(NEW_ID),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    provider: integrationProviderEnum('provider').notNull(),
    accessTokenEncrypted: text('access_token_encrypted'),
    refreshTokenEncrypted: text('refresh_token_encrypted'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    // Per-user instance URL returned by the provider's OAuth token endpoint.
    // SF uses *.my.salesforce.com for production, *.sandbox.my.salesforce.com for sandboxes.
    instanceUrl: text('instance_url'),
    // v1.78.0: friendly label for the connected OAuth account
    // (Salesforce username, Microsoft UPN, …). Populated on the OAuth
    // callback so My Settings can show "Connected as X" and admins
    // can debug which mailbox / SF user is wired up.
    accountLabel: text('account_label'),
    // v1.444.0: the last token refresh failure (App Health counts these as
    // users who need to reconnect). Cleared by a successful refresh or reconnect.
    lastError: text('last_error'),
    lastErrorAt: timestamp('last_error_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [unique().on(t.userId, t.provider)],
)

// Junction tables: many-to-many team assignments for shared configs.
// A rule/type with no entries here is unassigned and invisible to all teams.
export const activityTypeTeams = pgTable(
  'activity_type_teams',
  {
    activityTypeId: uuid('activity_type_id').notNull().references(() => teamActivityTypes.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.activityTypeId, t.teamId] }), index('activity_type_teams_team_id_idx').on(t.teamId)],
)

export const keywordRuleTeams = pgTable(
  'keyword_rule_teams',
  {
    keywordRuleId: uuid('keyword_rule_id').notNull().references(() => keywordRules.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.keywordRuleId, t.teamId] }), index('keyword_rule_teams_team_id_idx').on(t.teamId)],
)

export const nudgeRuleTeams = pgTable(
  'nudge_rule_teams',
  {
    nudgeRuleId: uuid('nudge_rule_id').notNull().references(() => nudgeRules.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.nudgeRuleId, t.teamId] }), index('nudge_rule_teams_team_id_idx').on(t.teamId)],
)

export const crmFieldMappingTeams = pgTable(
  'crm_field_mapping_teams',
  {
    crmFieldMappingId: uuid('crm_field_mapping_id').notNull().references(() => crmFieldMappings.id, { onDelete: 'cascade' }),
    teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.crmFieldMappingId, t.teamId] }), index('crm_field_mapping_teams_team_id_idx').on(t.teamId)],
)

export const appThemes = pgTable('app_themes', {
  id: uuid('id').primaryKey().default(NEW_ID),
  name: text('name').notNull(),
  colors: jsonb('colors').notNull(),
  isActive: boolean('is_active').default(false).notNull(),
  logoLight: text('logo_light'),
  logoDark: text('logo_dark'),
  // v1.85.0: outbound email template — per-theme so switching theme swaps
  // email look too. Nulls fall back to a system default in the renderer.
  emailTopBarColor: text('email_top_bar_color'),
  emailBottomBarColor: text('email_bottom_bar_color'),
  emailFooterLeftText: text('email_footer_left_text'),
  emailHeaderLogoVariant: text('email_header_logo_variant'), // 'light' | 'dark'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// v1.603.0: a team's own What Changed settings (src/shared/whatChanged.ts).
// No row = the team uses the app-wide settings in system_settings
// ('what_changed_settings').
export const teamWhatChangedSettings = pgTable('team_what_changed_settings', {
  teamId: uuid('team_id').primaryKey().references(() => teams.id, { onDelete: 'cascade' }),
  settings: jsonb('settings').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// v1.617.0: the saved AI summary of a team's What Changed findings, one per
// completed week (services/dashboards/whatChangedSummary.ts).
export const whatChangedSummaries = pgTable('what_changed_summaries', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  weekStart: date('week_start').notNull(),
  sentences: jsonb('sentences').notNull(),
  findingsHash: text('findings_hash').notNull(),
  model: text('model'),
  writtenBy: uuid('written_by').references(() => users.id, { onDelete: 'set null' }),
  writtenAt: timestamp('written_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.weekStart] })])

// v1.618.0 (services/dashboards/closedLostAi.ts): the AI review of a lost deal,
// one per team and Opportunity (HubSpot Deal), written on a leader's click.
// Each point keeps the keys of the sources it came from.
export const closedLostAiReviews = pgTable('closed_lost_ai_reviews', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  crmOppId: text('crm_opp_id').notNull(),
  points: jsonb('points').notNull(),
  sourcesHash: text('sources_hash').notNull(),
  model: text('model'),
  writtenBy: uuid('written_by').references(() => users.id, { onDelete: 'set null' }),
  writtenAt: timestamp('written_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.crmOppId] })])

// v1.450.0: accepted CriteriaIQ live-refresh webhooks, keyed by signature,
// so a replay inside the signature's five-minute window is refused on every
// replica (routes/criteriaiqWebhook.ts).
export const criteriaiqWebhookReceipts = pgTable('criteriaiq_webhook_receipts', {
  signature: text('signature').primaryKey(),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('criteriaiq_webhook_receipts_received_at_idx').on(t.receivedAt),
])

// v1.386.0: the CriteriaIQ project a person picked for a CRM Evaluation
// record, when several CriteriaIQ projects point at it (CriteriaIQ as the
// secondary Project source, CLAUDE.md §9). An Evaluation with exactly one
// match links on its own and has no row here.
export const criteriaiqEvaluationLinks = pgTable('criteriaiq_evaluation_links', {
  crmRecordId: text('crm_record_id').primaryKey(),
  criteriaiqProjectId: integer('criteriaiq_project_id').notNull(),
  linkedBy: uuid('linked_by').references(() => users.id, { onDelete: 'set null' }),
  linkedAt: timestamp('linked_at', { withTimezone: true }).defaultNow().notNull(),
})

// v1.389.0: the HubSpot portal's owners (HubSpot plan, phase 2a), copied by
// the daily hubspot_owner_sync job. HubSpot has no per-user logins in
// ImpactIQ: a user's HubSpot owner is the owner with the same email, which is
// how write-back (phase 2b) sets hubspot_owner_id. Keyed by HubSpot's owner id.
export const hubspotOwners = pgTable('hubspot_owners', {
  id: text('id').primaryKey(),
  hubspotUserId: text('hubspot_user_id'),
  email: text('email'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  archived: boolean('archived').default(false).notNull(),
  // v1.406.0: the owner's HubSpot teams, as the owners list reports them.
  teams: jsonb('teams').$type<HubspotOwnerTeam[]>().default([]).notNull(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('hubspot_owners_email_idx').on(sql`lower(email)`),
])

// v1.452.0 (Gong plan, phase 1): the Gong tenant's users, refreshed daily by
// gong_user_sync. ImpactIQ users match a Gong user by email
// (case-insensitive), which is how a call's participants are tied to
// ImpactIQ people. Inactive Gong users stay listed so older calls still
// resolve their speakers.
export const gongUsers = pgTable('gong_users', {
  id: text('id').primaryKey(),
  email: text('email'),
  firstName: text('first_name'),
  lastName: text('last_name'),
  title: text('title'),
  active: boolean('active').default(true).notNull(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('gong_users_email_lower_idx').on(sql`lower(email)`),
])

// v1.453.0 (Gong plan, phase 2): ImpactIQ's index of Gong calls, filled by
// gong_call_index. Metadata only, never transcript text, so suggestions and
// search run locally without spending Gong's daily request allowance.
export const gongCalls = pgTable('gong_calls', {
  id: text('id').primaryKey(),
  workspaceId: text('workspace_id'),
  title: text('title'),
  url: text('url'),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  durationS: integer('duration_s'),
  scope: text('scope'),
  isPrivate: boolean('is_private').default(false).notNull(),
  calendarEventId: text('calendar_event_id'),
  primaryUserId: text('primary_user_id'),
  // [{ name, email, affiliation, speakerId, userId, title }]
  parties: jsonb('parties').notNull().default([]),
  partyEmails: text('party_emails').array().notNull().default([]),
  partyUserIds: text('party_user_ids').array().notNull().default([]),
  // [{ system, objectType, objectId }]
  crmObjects: jsonb('crm_objects').notNull().default([]),
  crmObjectIds: text('crm_object_ids').array().notNull().default([]),
  // v1.519.0: what a provider needs to fetch this call's transcript again
  // when its call id doesn't carry it. Teams: { meetingId, transcriptId,
  // userIds } (whose Microsoft connection can read it). Server only.
  sourceRef: jsonb('source_ref'),
  indexedAt: timestamp('indexed_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('gong_calls_calendar_event_idx').on(t.calendarEventId),
  index('gong_calls_party_emails_idx').using('gin', t.partyEmails),
  index('gong_calls_party_user_ids_idx').using('gin', t.partyUserIds),
  index('gong_calls_started_at_idx').on(t.startedAt),
])

// v1.619.0: Deal Discovery Check. One row per deal and call: for each checklist
// item asked about, where the call covered it, or null when it didn't
// (src/shared/dealDiscovery.ts). Nothing here is shown unless the call is
// still linked to the deal and its transcript may still be read.
export const dealDiscoveryReads = pgTable('deal_discovery_reads', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  crmOppId: text('crm_opp_id').notNull(),
  gongCallId: text('gong_call_id').notNull().references(() => gongCalls.id, { onDelete: 'cascade' }),
  hasTranscript: boolean('has_transcript').notNull(),
  items: jsonb('items').notNull().default({}),
  readBy: uuid('read_by').references(() => users.id, { onDelete: 'set null' }),
  readAt: timestamp('read_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.teamId, t.crmOppId, t.gongCallId] }),
  index('deal_discovery_reads_gong_call_id_idx').on(t.gongCallId),
])

// Which Gong calls an activity links to. The title/start/duration snapshot
// keeps the link readable after the call drops out of the index.
export const activityGongCalls = pgTable('activity_gong_calls', {
  id: uuid('id').primaryKey().default(NEW_ID),
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  gongCallId: text('gong_call_id').notNull(),
  title: text('title'),
  url: text('url'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  durationS: integer('duration_s'),
  linkMethod: text('link_method').notNull(), // manual | calendar_event | auto
  matchScore: integer('match_score'),
  linkedBy: uuid('linked_by').references(() => users.id, { onDelete: 'set null' }),
  linkedAt: timestamp('linked_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('activity_gong_calls_activity_call_uq').on(t.activityId, t.gongCallId),
  index('activity_gong_calls_call_idx').on(t.gongCallId),
])

// v1.457.0 (Gong plan, phase 4): one AI Note per activity, written from its
// linked Gong transcript(s) and its owner's own notes when the owner clicks
// Generate. used_private_notes limits who can read it to the owner and App
// Admins.
export const activityAiNotes = pgTable('activity_ai_notes', {
  id: uuid('id').primaryKey().default(NEW_ID),
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  generatedAt: timestamp('generated_at', { withTimezone: true }).defaultNow().notNull(),
  generatedBy: uuid('generated_by').references(() => users.id, { onDelete: 'set null' }),
  providerId: uuid('provider_id').references(() => aiProviders.id, { onDelete: 'set null' }),
  model: text('model'),
  inputHash: text('input_hash'),
  gongCallIds: text('gong_call_ids').array().notNull().default([]),
  noteCount: integer('note_count').default(0).notNull(),
  usedPrivateNotes: boolean('used_private_notes').default(false).notNull(),
}, (t) => [
  unique('activity_ai_notes_activity_uq').on(t.activityId),
  index('activity_ai_notes_provider_id_idx').on(t.providerId),
])

// The items of an AI Note. to_review items are replaced by Regenerate and
// culled with the transcript cache; kept items stay.
export const activityAiNoteItems = pgTable('activity_ai_note_items', {
  id: uuid('id').primaryKey().default(NEW_ID),
  aiNoteId: uuid('ai_note_id').notNull().references(() => activityAiNotes.id, { onDelete: 'cascade' }),
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  section: text('section').notNull(), // AiNoteSection
  text: text('text').notNull(),
  verdict: text('verdict'), // checked section: confirmed | not_in_notes | differs
  ownerName: text('owner_name'), // next_steps section
  meddpiccKey: text('meddpicc_key'), // meddpicc section
  // A custom (profile) section's { name, icon, color } when it was written (v1.466.0).
  sectionMeta: jsonb('section_meta'),
  citations: jsonb('citations').notNull().default([]),
  status: text('status').notNull().default('to_review'), // to_review | kept
  sortOrder: integer('sort_order').default(0).notNull(),
  fromTranscript: boolean('from_transcript').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  copiedNoteId: uuid('copied_note_id').references(() => activityNotes.id, { onDelete: 'set null' }),
}, (t) => [
  index('activity_ai_note_items_activity_idx').on(t.activityId),
  index('activity_ai_note_items_ai_note_id_idx').on(t.aiNoteId),
  index('activity_ai_note_items_copied_note_id_idx').on(t.copiedNoteId),
  index('activity_ai_note_items_review_idx').on(t.status, t.createdAt),
])

// v1.461.0: AI Assessments (Admin → Activities & Rules → AI Assessments). A
// scored rubric a team defines and assigns to Activity Types / Subtypes. The
// home team_id is only where it was created; real team assignment is
// ai_assessment_teams (same split as keyword_rules / keyword_rule_teams).
// v1.466.0: AI Note profiles. A named set of AI Note sections (built-in keys
// plus custom sections with their own instructions) attached to AI
// Assessments; its sections are added to the owner's own for that AI Note.
export const aiNoteProfiles = pgTable('ai_note_profiles', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  icon: text('icon'),
  iconColor: text('icon_color'),
  sections: text('sections').array().notNull().default([]),
  customSections: jsonb('custom_sections').notNull().default([]),
  // The team's Default profile (v1.471.0, at most one per team): the
  // sections of anyone who hasn't picked their own.
  isDefault: boolean('is_default').default(false).notNull(),
  // What this profile does to the default sections where its assessment
  // runs: 'add' to them or 'replace' them (never a person's own sections).
  combineMode: text('combine_mode').$type<'add' | 'replace'>().default('add').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  // Partial unique index ai_note_profiles_one_default_idx (migration 0184).
}, (t) => [
  uniqueIndex('ai_note_profiles_one_default_idx').on(t.teamId).where(sql`is_default`),
  index('ai_note_profiles_team_idx').on(t.teamId),
  check('ai_note_profiles_combine_mode_check', sql`combine_mode = ANY (ARRAY['add'::text, 'replace'::text])`),
])

export const aiAssessments = pgTable('ai_assessments', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description'),
  // Lucide icon name and hex color (v1.465.0); null = default clipboard icon.
  icon: text('icon'),
  iconColor: text('icon_color'),
  // AI Note profile whose sections this assessment adds (v1.466.0).
  aiNoteProfileId: uuid('ai_note_profile_id').references(() => aiNoteProfiles.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').default(true).notNull(),
  // Only an App Admin changes or deletes a locked rubric.
  isLocked: boolean('is_locked').default(false).notNull(),
  // Bumped on every rubric change; stored with each score.
  version: integer('version').default(1).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('ai_assessments_ai_note_profile_id_idx').on(t.aiNoteProfileId),
  index('ai_assessments_team_id_idx').on(t.teamId),
])

export const aiAssessmentTeams = pgTable('ai_assessment_teams', {
  assessmentId: uuid('assessment_id').notNull().references(() => aiAssessments.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ name: 'ai_assessment_teams_pk', columns: [t.assessmentId, t.teamId] }),
  index('ai_assessment_teams_team_idx').on(t.teamId),
])

export const aiAssessmentCriteria = pgTable('ai_assessment_criteria', {
  id: uuid('id').primaryKey().default(NEW_ID),
  assessmentId: uuid('assessment_id').notNull().references(() => aiAssessments.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  lookFor: text('look_for'),
  weight: integer('weight').default(10).notNull(),
  // AiAssessmentAnchors: { "1": "...", "5": "..." }, what each level means.
  anchors: jsonb('anchors').notNull().default({}),
  sortOrder: integer('sort_order').default(0).notNull(),
}, (t) => [
  index('ai_assessment_criteria_assessment_idx').on(t.assessmentId),
])

// Which rubric runs for an Activity Type (subtype_id null = every Subtype
// without its own row) on a team. Unique on (team, type, subtype, assessment)
// via a COALESCE index in migration 0178.
export const aiAssessmentAssignments = pgTable('ai_assessment_assignments', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  activityTypeId: uuid('activity_type_id').notNull().references(() => teamActivityTypes.id, { onDelete: 'cascade' }),
  subtypeId: uuid('subtype_id').references(() => teamActivityTypeSubtypes.id, { onDelete: 'cascade' }),
  assessmentId: uuid('assessment_id').notNull().references(() => aiAssessments.id, { onDelete: 'cascade' }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('ai_assessment_assignments_activity_type_id_idx').on(t.activityTypeId),
  index('ai_assessment_assignments_assessment_id_idx').on(t.assessmentId),
  index('ai_assessment_assignments_lookup_idx').on(t.teamId, t.activityTypeId),
  index('ai_assessment_assignments_subtype_id_idx').on(t.subtypeId),
  uniqueIndex('ai_assessment_assignments_uq').on(t.teamId, t.activityTypeId, sql`COALESCE(subtype_id, '00000000-0000-0000-0000-000000000000'::uuid)`, t.assessmentId),
])

// v1.462.0: one AI Assessment score per activity and rubric, with a
// snapshot of the rubric it was scored against. Leaders only (see
// services/aiAssessments/access.ts).
export const activityAiAssessmentScores = pgTable('activity_ai_assessment_scores', {
  id: uuid('id').primaryKey().default(NEW_ID),
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
  assessmentId: uuid('assessment_id').references(() => aiAssessments.id, { onDelete: 'set null' }),
  assessmentName: text('assessment_name').notNull(),
  assessmentVersion: integer('assessment_version').notNull(),
  zeroedScore: integer('zeroed_score').notNull(),
  observedScore: integer('observed_score'),
  notObservedCount: integer('not_observed_count').notNull(),
  criteriaCount: integer('criteria_count').notNull(),
  // AiAssessmentCriterionResult[]
  criteria: jsonb('criteria').notNull().default([]),
  gongCallIds: text('gong_call_ids').array().notNull().default([]),
  providerId: uuid('provider_id').references(() => aiProviders.id, { onDelete: 'set null' }),
  model: text('model'),
  runBy: uuid('run_by').references(() => users.id, { onDelete: 'set null' }),
  runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('activity_ai_assessment_scores_uq').on(t.activityId, t.assessmentId),
  index('activity_ai_assessment_scores_assessment_id_idx').on(t.assessmentId),
  index('activity_ai_assessment_scores_provider_id_idx').on(t.providerId),
  index('activity_ai_assessment_scores_team_idx').on(t.teamId, t.runAt),
])

// v1.456.0 (Gong plan, phase 3): a call someone unlinked from an activity.
// Auto-linking skips these pairs; linking the call by hand removes the row.
export const gongLinkDismissals = pgTable('gong_link_dismissals', {
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  gongCallId: text('gong_call_id').notNull(),
  dismissedBy: uuid('dismissed_by').references(() => users.id, { onDelete: 'set null' }),
  dismissedAt: timestamp('dismissed_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ name: 'gong_link_dismissals_pk', columns: [t.activityId, t.gongCallId] })])

// Accepted Gong webhooks, keyed by a SHA-256 of the signed token, so a replay
// is refused on every replica (routes/gongWebhook.ts). Kept for a day.
export const gongWebhookReceipts = pgTable('gong_webhook_receipts', {
  tokenHash: text('token_hash').primaryKey(),
  receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
})

// Transcripts fetched from Gong, kept for the admin-set cache period (1-365
// days) and culled by the housekeeping sweep. Never sent in an event webhook
// or an MCP response.
export const gongTranscriptCache = pgTable('gong_transcript_cache', {
  gongCallId: text('gong_call_id').primaryKey(),
  // [{ speakerId, topic, sentences: [{ start, end, text }] }]
  monologues: jsonb('monologues').notNull(),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('gong_transcript_cache_fetched_at_idx').on(t.fetchedAt),
])

export interface HubspotOwnerTeam {
  id: string
  name: string
  primary: boolean
}

// v1.391.0: AI providers for the AI Assistant (Admin → Integrations → AI
// Assistant, CLAUDE.md §14). Replaces the single Azure OpenAI integration
// (system_settings.integration_config_azure_openai, moved here by migration
// 0156). `secret_encrypted` is the provider's one credential (an API key, or
// the AWS secret access key for Bedrock), AES-256-GCM like every other stored
// secret. At most one row is the default (partial unique index), and only an
// active provider is ever used.
export const aiProviders = pgTable('ai_providers', {
  id: uuid('id').primaryKey().default(NEW_ID),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  isDefault: boolean('is_default').default(false).notNull(),
  model: text('model').notNull(),
  secretEncrypted: text('secret_encrypted'),
  endpoint: text('endpoint'),
  apiVersion: text('api_version'),
  allowedCustomHost: text('allowed_custom_host'),
  region: text('region'),
  accessKeyId: text('access_key_id'),
  resource: text('resource'),
  organization: text('organization'),
  // Webhook providers only: the URL may be a private-network address
  // (v1.426.0). Loopback and link-local stay blocked.
  allowPrivateNetwork: boolean('allow_private_network').default(false).notNull(),
  // USD per million tokens; null uses the built-in price for the model, if any.
  inputPricePerMTok: decimal('input_price_per_mtok', { precision: 10, scale: 4 }),
  outputPricePerMTok: decimal('output_price_per_mtok', { precision: 10, scale: 4 }),
  lastTestedAt: timestamp('last_tested_at', { withTimezone: true }),
  lastTestOk: boolean('last_test_ok'),
  lastTestMessage: text('last_test_message'),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('ai_providers_one_default').on(t.isDefault).where(sql`is_default`),
])

// Which provider a feature uses. No row (or an inactive provider) means the
// default provider.
export const aiFeatureRoutes = pgTable('ai_feature_routes', {
  feature: text('feature').primaryKey(),
  providerId: uuid('provider_id').notNull().references(() => aiProviders.id, { onDelete: 'cascade' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('ai_feature_routes_provider_id_idx').on(t.providerId),
])

// One row per AI call: usage, estimated cost and a hash of the input, never
// the input itself. Feeds the monthly budget and the usage table.
export const aiRequests = pgTable('ai_requests', {
  id: uuid('id').primaryKey().default(NEW_ID),
  feature: text('feature').notNull(),
  providerId: uuid('provider_id').references(() => aiProviders.id, { onDelete: 'set null' }),
  providerKind: text('provider_kind'),
  providerName: text('provider_name'),
  model: text('model'),
  requestedBy: uuid('requested_by').references(() => users.id, { onDelete: 'set null' }),
  // v1.457.0: the team a call was made for (AI Notes), so a team's monthly
  // spend can be summed. Null for calls that aren't charged to a team.
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'set null' }),
  inputHash: text('input_hash'),
  // v1.473.0: how many items one request covered (batched calendar
  // suggestions). Null = one.
  itemCount: integer('item_count'),
  inputTokens: integer('input_tokens').default(0).notNull(),
  outputTokens: integer('output_tokens').default(0).notNull(),
  costUsd: decimal('cost_usd', { precision: 12, scale: 6 }).default('0').notNull(),
  status: text('status').notNull(),
  error: text('error'),
  durationMs: integer('duration_ms'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('ai_requests_created_at_idx').on(t.createdAt),
  index('ai_requests_provider_id_idx').on(t.providerId),
  index('ai_requests_requested_by_idx').on(t.requestedBy),
  index('ai_requests_team_created_idx').on(t.teamId, t.createdAt),
])

// Calendar-event classifications already answered, so the same meeting isn't
// sent to the AI again on every sync. The hash covers the provider, model,
// the team's active activity types and the event text, so changing any of
// them asks again. A null activity type caches "no type fits".
export const aiClassificationCache = pgTable('ai_classification_cache', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  inputHash: text('input_hash').notNull(),
  providerId: uuid('provider_id').references(() => aiProviders.id, { onDelete: 'cascade' }),
  activityTypeId: uuid('activity_type_id').references(() => teamActivityTypes.id, { onDelete: 'cascade' }),
  // v1.615.0: the Subtype answered with the type, while the team uses Subtypes.
  activityTypeSubtypeId: uuid('activity_type_subtype_id').references(() => teamActivityTypeSubtypes.id, { onDelete: 'set null' }),
  confidence: decimal('confidence', { precision: 4, scale: 3 }),
  hitCount: integer('hit_count').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  unique('ai_classification_cache_team_hash').on(t.teamId, t.inputHash),
  index('ai_classification_cache_activity_type_id_idx').on(t.activityTypeId),
  index('ai_classification_cache_activity_type_subtype_id_idx').on(t.activityTypeSubtypeId),
  index('ai_classification_cache_last_used_idx').on(t.lastUsedAt),
  index('ai_classification_cache_provider_id_idx').on(t.providerId),
])

// v1.427.0: outbound event webhooks (Admin → Integrations → Event Webhooks,
// docs/event-webhooks.md). Each row is one subscriber URL: which event types
// it gets, optionally only for some teams, signed with its own secret.
export const eventWebhooks = pgTable('event_webhooks', {
  id: uuid('id').primaryKey().default(NEW_ID),
  name: text('name').notNull(),
  url: text('url').notNull(),
  secretEncrypted: text('secret_encrypted').notNull(),
  events: text('events').array().notNull(),
  // Empty = every team. Events with no team (job.failed) go only to a
  // webhook with no team filter.
  teamIds: uuid('team_ids').array().notNull().default([]),
  // Empty = everyone. Events not about one person (job failures, the AI
  // budget, a team's anomalies) ignore it.
  userIds: uuid('user_ids').array().notNull().default([]),
  allowPrivateNetwork: boolean('allow_private_network').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// One row per event per subscribed webhook, worked by the
// event_webhook_worker job with retries. `event_id` is the same for every
// webhook that got the event, so a receiver can de-duplicate.
export const eventWebhookDeliveries = pgTable('event_webhook_deliveries', {
  id: uuid('id').primaryKey().default(NEW_ID),
  webhookId: uuid('webhook_id').notNull().references(() => eventWebhooks.id, { onDelete: 'cascade' }),
  eventId: uuid('event_id').notNull(),
  eventType: text('event_type').notNull(),
  payload: jsonb('payload').notNull(),
  // pending | delivered | failed
  status: text('status').default('pending').notNull(),
  attempts: integer('attempts').default(0).notNull(),
  nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).defaultNow().notNull(),
  lastStatusCode: integer('last_status_code'),
  lastError: text('last_error'),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('event_webhook_deliveries_due_idx').on(t.status, t.nextAttemptAt),
  index('event_webhook_deliveries_webhook_idx').on(t.webhookId, t.createdAt),
])

// Which (team, week) the anomaly_webhook_scan job has already checked, so a
// team's anomaly.found event goes out at most once per completed week.
export const eventWebhookAnomalyScans = pgTable('event_webhook_anomaly_scans', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  weekStart: date('week_start').notNull(),
  findings: integer('findings').notNull(),
  scannedAt: timestamp('scanned_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.teamId, t.weekStart] })])

export const userNotificationPrefs = pgTable('user_notification_prefs', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  emailEnabled: boolean('email_enabled').default(true).notNull(),
  emailTransport: text('email_transport').default('graph').notNull(),
  timezone: text('timezone').default('UTC').notNull(),
  lastDigestAt: timestamp('last_digest_at', { withTimezone: true }),
  weeklyRecapEnabled: boolean('weekly_recap_enabled').default(true).notNull(),
  lastWeeklyRecapAt: timestamp('last_weekly_recap_at', { withTimezone: true }),
  // v1.433.0: the user's own switch for Slack DMs (nudges and announcements).
  slackDmEnabled: boolean('slack_dm_enabled').default(true).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const dashboardPresets = pgTable('dashboard_presets', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  filters: jsonb('filters').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => ({
  uniquePerUser: unique().on(t.userId, t.name),
}))

// v1.527.0: a person's dashboard navigation (pinned tabs, favorites,
// recently opened), one row per person. Shape rules in src/shared/dashboardNav.ts.
export const dashboardNavPrefs = pgTable('dashboard_nav_prefs', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  pinned: text('pinned').array().notNull().default([]),
  favorites: text('favorites').array().notNull().default([]),
  recent: text('recent').array().notNull().default([]),
  // v1.528.0: pins last for one sign-in. They are shown only to the session
  // that set them, so signing out (or the session expiring) clears them.
  pinnedSessionId: uuid('pinned_session_id'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(),
  message: text('message').notNull(),
  link: text('link'),
  isRead: boolean('is_read').default(false).notNull(),
  dedupeKey: text('dedupe_key'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  // v1.62.0: propagated from nudge_rules so the bell card can render an
  // icon + colored border without a second query.
  severity: text('severity').notNull().default('info'),
  icon: text('icon'),
  // vNext: light/dark icon colors for kind='announcement' rows only — see
  // announcements.iconColorLight/iconColorDark. Populated exclusively by
  // syncAnnouncementNotifications(); left null for every other kind
  // (nudges use icon alone, with no color override).
  iconColorLight: text('icon_color_light'),
  iconColorDark: text('icon_color_dark'),
}, (t) => [
  uniqueIndex('notifications_dedupe_idx').on(t.userId, t.dedupeKey).where(sql`dedupe_key IS NOT NULL`),
  index('notifications_team_id_idx').on(t.teamId),
  index('notifications_user_unread_idx').on(t.userId, t.isRead, t.createdAt.desc().nullsFirst()),
])

export const oktaGroupRoleMappings = pgTable('okta_group_role_mappings', {
  id: uuid('id').primaryKey().default(NEW_ID),
  oktaGroup: text('okta_group').notNull(),
  role: roleEnum('role').notNull(),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'cascade' }),
  sortOrder: integer('sort_order').default(0).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('okta_group_role_mappings_team_id_idx').on(t.teamId),
])

export const rolePermissions = pgTable(
  'role_permissions',
  {
    role: roleEnum('role').notNull(),
    pageKey: text('page_key').notNull(),
    hasAccess: boolean('has_access').default(false).notNull(),
  },
  (t) => [primaryKey({ columns: [t.role, t.pageKey] })],
)

// --- Holiday calendars (assignable to users; days on the calendar are excluded from capacity math) ---
export const holidayCalendars = pgTable('holiday_calendars', {
  id: uuid('id').primaryKey().default(NEW_ID),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  locale: text('locale').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
})

export const holidayDates = pgTable('holiday_dates', {
  id: uuid('id').primaryKey().default(NEW_ID),
  calendarId: uuid('calendar_id').notNull().references(() => holidayCalendars.id, { onDelete: 'cascade' }),
  date: date('date').notNull(),
  name: text('name').notNull(),
}, (t) => [unique().on(t.calendarId, t.date)])

export const userHolidayCalendars = pgTable('user_holiday_calendars', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  calendarId: uuid('calendar_id').notNull().references(() => holidayCalendars.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.userId, t.calendarId] }),
  index('user_holiday_calendars_calendar_id_idx').on(t.calendarId),
])

// --- Per-user PTO days (excluded from that user's weekly capacity) ---
export const userPtoDays = pgTable('user_pto_days', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  date: date('date').notNull(),
  note: text('note'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.date] })])

// --- Team → holiday calendar assignments (up to 3 per team; user picks take precedence) ---
export const teamHolidayCalendars = pgTable('team_holiday_calendars', {
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  calendarId: uuid('calendar_id').notNull().references(() => holidayCalendars.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.teamId, t.calendarId] }),
  index('team_holiday_calendars_calendar_id_idx').on(t.calendarId),
])

// --- Products (app-owned, no SF link) ---
export const products = pgTable('products', {
  id: uuid('id').primaryKey().default(NEW_ID),
  name: text('name').notNull(),
  space: text('space'),
  abbreviation: text('abbreviation'),
  isActive: boolean('is_active').default(true).notNull(),
  // v1.93.0: PNG/SVG/BMP up to ~1MB decoded, stored as a data URL so
  // product pills across the app can render "icon + label".
  iconDataUrl: text('icon_data_url'),
  // v1.483.0: what Demos needs to know about a product (src/shared/demos.ts).
  // Shown on Admin → Products only while Demos is on. `family` groups the
  // components of one product ("Acme Vault" with components "Cloud" and
  // "On-premises"); `moduleLabel` is this row's component, or null.
  tagline: text('tagline').default('').notNull(),
  family: text('family'),
  moduleLabel: text('module_label'),
  // Asked at the end of a demo, and the choices under "What resonated most?".
  closingQuestion: text('closing_question').default('').notNull(),
  resonatedOptions: jsonb('resonated_options').$type<string[]>().default([]).notNull(),
  // A lucide icon name and color, used when there is no uploaded image.
  icon: text('icon'),
  iconColor: text('icon_color'),
  // draft | published | retired. Separate from isActive, which decides whether
  // the product can be picked on an activity.
  demoStatus: text('demo_status').$type<'draft' | 'published' | 'retired'>().default('draft').notNull(),
  demoReviewedAt: timestamp('demo_reviewed_at', { withTimezone: true }),
  demoReviewedBy: uuid('demo_reviewed_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  // v1.484.0: the CriteriaIQ solution or component this product was imported
  // from (src/shared/criteriaiqImport.ts), so a later import updates it.
  // Unique when set (partial index in migration 0189).
  criteriaiqRef: text('criteriaiq_ref'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('products_criteriaiq_ref_uq').on(t.criteriaiqRef).where(sql`criteriaiq_ref IS NOT NULL`),
  check('products_demo_status_ck', sql`demo_status = ANY (ARRAY['draft'::text, 'published'::text, 'retired'::text])`),
])

// v1.485.0: the steps of one product's demo, in order (Admin → Demo Content →
// Demo Steps, src/shared/demoSteps.ts). The plan builder picks from them to
// fit a meeting. Checks and the (product_id, position) index are in migration 0190.
export const demoSteps = pgTable('demo_steps', {
  id: uuid('id').primaryKey().default(NEW_ID),
  // v1.585.0: null = a step of a use case kept for All products.
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  title: text('title').notNull(),
  durationMinutes: integer('duration_minutes').notNull(),
  optional: boolean('optional').default(false).notNull(),
  // opening | core | closing: a demo of several products opens and closes once.
  role: text('role').$type<'opening' | 'core' | 'closing'>().default('core').notNull(),
  talkTrack: jsonb('talk_track').$type<string[]>().default([]).notNull(),
  doSteps: jsonb('do_steps').$type<{ action: string; nav: string; tip: string }[]>().default([]).notNull(),
  keyPoints: jsonb('key_points').$type<string[]>().default([]).notNull(),
  why: text('why').default('').notNull(),
  checkIn: text('check_in').default('').notNull(),
  icon: text('icon'),
  iconColor: text('icon_color'),
  // v1.547.0: the use case the step shows (demo_use_cases, below). Null = not in a use case yet.
  useCaseId: uuid('use_case_id').references((): AnyPgColumn => demoUseCases.id, { onDelete: 'set null' }),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_steps_use_case_idx').on(t.useCaseId),
  index('demo_steps_product_idx').on(t.productId, t.position),
  check('demo_steps_duration_ck', sql`(duration_minutes >= 0) AND (duration_minutes <= 120)`),
  check('demo_steps_role_ck', sql`role = ANY (ARRAY['opening'::text, 'core'::text, 'closing'::text])`),
])

// v1.486.0: discovery questions for one product's demo, in order (Admin → Demo
// Content → Discovery Questions, src/shared/demoContent.ts). Each answer option
// says what it means for the demo. Index in migration 0191.
export const demoDiscoveryQuestions = pgTable('demo_discovery_questions', {
  id: uuid('id').primaryKey().default(NEW_ID),
  // null = All products (v1.541.0).
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  question: text('question').notNull(),
  hint: text('hint').default('').notNull(),
  options: jsonb('options').$type<{ label: string; impactType: 'ok' | 'warn' | 'info'; impactText: string }[]>().default([]).notNull(),
  // v1.541.0: 'choice' has answers to pick from (Quick discovery); 'open' is asked aloud and keeps no answer.
  kind: text('kind').$type<'choice' | 'open'>().default('choice').notNull(),
  // v1.541.0: an optional heading the question is listed under ("Value / Impact").
  groupLabel: text('group_label').default('').notNull(),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_discovery_questions_product_idx').on(t.productId, t.position),
])

// v1.486.0: objections a buyer raises about one product and the answer to
// give, in order (Admin → Demo Content → Objections).
export const demoObjections = pgTable('demo_objections', {
  id: uuid('id').primaryKey().default(NEW_ID),
  // null = All products (v1.541.0).
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_objections_product_idx').on(t.productId, t.position),
])

// v1.487.0: one card per competitor of a product, in order, with the points to
// make against it (Admin → Demo Content → Competitor Cards).
export const demoCompetitorCards = pgTable('demo_competitor_cards', {
  id: uuid('id').primaryKey().default(NEW_ID),
  // null = All products (v1.541.0).
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  competitor: text('competitor').notNull(),
  points: jsonb('points').$type<{ headline: string; detail: string }[]>().default([]).notNull(),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_competitor_cards_product_idx').on(t.productId, t.position),
])

// v1.487.0: Rescue Me answers, found by keyword when a question comes up
// mid-demo (Admin → Demo Content → Rescue Me Answers). An answer is for every
// product (allProducts) or for the ones linked in demo_rescue_answer_products;
// one left with neither (its products were deleted) is not offered.
export const demoRescueAnswers = pgTable('demo_rescue_answers', {
  id: uuid('id').primaryKey().default(NEW_ID),
  question: text('question').notNull(),
  answer: text('answer').notNull(),
  keywords: text('keywords').array().notNull().default([]),
  allProducts: boolean('all_products').notNull().default(true),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const demoRescueAnswerProducts = pgTable('demo_rescue_answer_products', {
  answerId: uuid('answer_id').notNull().references(() => demoRescueAnswers.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.answerId, t.productId] }),
  index('demo_rescue_answer_products_product_idx').on(t.productId),
])

// Demo Personas (v1.488.0 as Demo Roles; renamed for users in v1.540.0, the table and API keep
// "roles"): who is on the call, grouped under a heading. Picked when planning a demo.
export const demoRoles = pgTable('demo_roles', {
  id: uuid('id').primaryKey().default(NEW_ID),
  label: text('label').notNull(),
  groupLabel: text('group_label').notNull().default(''),
  // v1.540.0: shown to users as Demo Personas. What this person is after, the situation they
  // work in and what gets in their way (src/shared/demoContent.ts, DEMO_PERSONA_TEXT_MAX each).
  goals: text('goals').notNull().default(''),
  context: text('context').notNull().default(''),
  frustrations: text('frustrations').notNull().default(''),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// Pains (v1.488.0): the problem a demo is aimed at. Scoped like Rescue Me
// answers: every product (allProducts) or the ones in demo_pain_products.
export const demoPains = pgTable('demo_pains', {
  id: uuid('id').primaryKey().default(NEW_ID),
  label: text('label').notNull(),
  allProducts: boolean('all_products').notNull().default(true),
  // v1.535.0 (src/shared/demoApproval.ts): who added it, and whether it is approved. approved_at
  // defaults to now, so only the Playbooks routes ever store an unapproved (null) item.
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const demoPainProducts = pgTable('demo_pain_products', {
  painId: uuid('pain_id').notNull().references(() => demoPains.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.painId, t.productId] }),
  index('demo_pain_products_product_idx').on(t.productId),
])

// Outcomes (v1.537.0): what a demo is expected to lead to, beyond the built-in list
// (EXPECTED_OUTCOME_KEYS in src/shared/demoRecord.ts). Scoped and approved like pains.
export const demoOutcomes = pgTable('demo_outcomes', {
  id: uuid('id').primaryKey().default(NEW_ID),
  label: text('label').notNull(),
  allProducts: boolean('all_products').notNull().default(true),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const demoOutcomeProducts = pgTable('demo_outcome_products', {
  outcomeId: uuid('outcome_id').notNull().references(() => demoOutcomes.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.outcomeId, t.productId] }), index('demo_outcome_products_product_idx').on(t.productId)])

// After The Demo lists (v1.580.0, src/shared/demoReviewChoices.ts): Technical Assessment,
// Technical Sentiment, Next Steps and Follow-Ups, told apart by `kind`. A base item (migration
// 0232) has a `key` and no label until renamed; its text comes from the locale files. Scoped and
// approved like pains (approval kind `review_choices`).
export const demoReviewChoices = pgTable('demo_review_choices', {
  id: uuid('id').primaryKey().default(NEW_ID),
  kind: text('kind').$type<'assessment' | 'sentiment' | 'next_step' | 'follow_up'>().notNull(),
  key: text('key'),
  label: text('label'),
  icon: text('icon'),
  iconColor: text('icon_color'),
  category: text('category'),
  position: integer('position').notNull().default(0),
  allProducts: boolean('all_products').notNull().default(true),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_review_choices_kind_idx').on(t.kind, t.position),
  uniqueIndex('demo_review_choices_key_idx').on(t.kind, t.key),
])

export const demoReviewChoiceProducts = pgTable('demo_review_choice_products', {
  choiceId: uuid('choice_id').notNull().references(() => demoReviewChoices.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.choiceId, t.productId] }), index('demo_review_choice_products_product_idx').on(t.productId)])

// Before You Share (v1.638.0, src/shared/demoPrepSteps.ts): the checklist the Green room shows
// before a demo starts. A base step has a `key` and no label (locale text). Scoped and approved
// like pains (approval kind `prep_steps`).
export const demoPrepSteps = pgTable('demo_prep_steps', {
  id: uuid('id').primaryKey().default(NEW_ID),
  key: text('key'),
  label: text('label'),
  position: integer('position').notNull().default(0),
  allProducts: boolean('all_products').notNull().default(true),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex('demo_prep_steps_key_idx').on(t.key)])

export const demoPrepStepProducts = pgTable('demo_prep_step_products', {
  stepId: uuid('step_id').notNull().references(() => demoPrepSteps.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.stepId, t.productId] }), index('demo_prep_step_products_product_idx').on(t.productId)])

// Script libraries (v1.543.0, src/shared/demoScriptLibrary.ts): Open-Ended
// Questions to ask while showing something, Value Statements (business or
// technology, tied to pains and outcomes) and Stories. Written once in
// Playbooks and picked by a Use Case later. Scoped and approved like pains.
export const demoOpenQuestions = pgTable('demo_open_questions', {
  id: uuid('id').primaryKey().default(NEW_ID),
  question: text('question').notNull(),
  groupLabel: text('group_label').notNull().default(''),
  allProducts: boolean('all_products').notNull().default(true),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const demoOpenQuestionProducts = pgTable('demo_open_question_products', {
  questionId: uuid('question_id').notNull().references(() => demoOpenQuestions.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.questionId, t.productId] }), index('demo_open_question_products_product_idx').on(t.productId)])

export const demoValueStatements = pgTable('demo_value_statements', {
  id: uuid('id').primaryKey().default(NEW_ID),
  statement: text('statement').notNull(),
  kind: text('kind').notNull().default('business'),
  allProducts: boolean('all_products').notNull().default(true),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const demoValueStatementProducts = pgTable('demo_value_statement_products', {
  valueId: uuid('value_id').notNull().references(() => demoValueStatements.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.valueId, t.productId] }), index('demo_value_statement_products_product_idx').on(t.productId)])

// What a value statement is tied to: one row per pain, added outcome or built-in outcome key.
export const demoValueStatementLinks = pgTable('demo_value_statement_links', {
  id: uuid('id').primaryKey().default(NEW_ID),
  valueId: uuid('value_id').notNull().references(() => demoValueStatements.id, { onDelete: 'cascade' }),
  painId: uuid('pain_id').references(() => demoPains.id, { onDelete: 'cascade' }),
  outcomeId: uuid('outcome_id').references(() => demoOutcomes.id, { onDelete: 'cascade' }),
  outcomeKey: text('outcome_key'),
}, (t) => [
  index('demo_value_statement_links_value_idx').on(t.valueId),
  index('demo_value_statement_links_outcome_id_idx').on(t.outcomeId),
  index('demo_value_statement_links_pain_id_idx').on(t.painId),
])

export const demoStories = pgTable('demo_stories', {
  id: uuid('id').primaryKey().default(NEW_ID),
  title: text('title').notNull(),
  customerProfile: text('customer_profile').notNull().default(''),
  situation: text('situation').notNull().default(''),
  approach: text('approach').notNull().default(''),
  result: text('result').notNull().default(''),
  allProducts: boolean('all_products').notNull().default(true),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const demoStoryProducts = pgTable('demo_story_products', {
  storyId: uuid('story_id').notNull().references(() => demoStories.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.storyId, t.productId] }), index('demo_story_products_product_idx').on(t.productId)])

// Documentation Sources (v1.508.0, src/shared/docSources.ts): a GitHub
// repository of product documentation copied into doc_pages and cut into
// searchable sections (doc_chunks). Scoped like Rescue Me answers: every
// product (allProducts) or the ones in doc_source_products. The access token
// is encrypted (encryptToken). The full-text index on doc_chunks is in
// migration 0204; the search reads the same expression.
export const docSources = pgTable('doc_sources', {
  id: uuid('id').primaryKey().default(NEW_ID),
  kind: text('kind').notNull().default('github'),
  name: text('name').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  allProducts: boolean('all_products').notNull().default(true),
  location: text('location').notNull(),
  branch: text('branch').notNull().default(''),
  includePaths: text('include_paths').array().notNull().default([]),
  excludePatterns: text('exclude_patterns').array().notNull().default([]),
  maxPages: integer('max_pages').notNull().default(2000),
  tokenEncrypted: text('token_encrypted'),
  syncIntervalHours: integer('sync_interval_hours').notNull().default(24),
  isSample: boolean('is_sample').notNull().default(false),
  lastSyncStatus: text('last_sync_status').notNull().default('never'),
  lastSyncError: text('last_sync_error'),
  lastSyncStartedAt: timestamp('last_sync_started_at', { withTimezone: true }),
  lastSyncHeartbeatAt: timestamp('last_sync_heartbeat_at', { withTimezone: true }),
  lastSyncFinishedAt: timestamp('last_sync_finished_at', { withTimezone: true }),
  lastSyncStats: jsonb('last_sync_stats').notNull().default({}),
  lastRevision: text('last_revision'),
  pageCount: integer('page_count').notNull().default(0),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

export const docSourceProducts = pgTable('doc_source_products', {
  sourceId: uuid('source_id').notNull().references(() => docSources.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.sourceId, t.productId] }),
  index('doc_source_products_product_id_idx').on(t.productId),
])

export const docPages = pgTable('doc_pages', {
  id: uuid('id').primaryKey().default(NEW_ID),
  sourceId: uuid('source_id').notNull().references(() => docSources.id, { onDelete: 'cascade' }),
  path: text('path').notNull(),
  url: text('url').notNull(),
  title: text('title').notNull(),
  // The file's git blob sha: an unchanged file is recognised without downloading it.
  revision: text('revision').notNull(),
  bytes: integer('bytes').notNull().default(0),
  fetchedAt: timestamp('fetched_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [uniqueIndex('doc_pages_source_path_idx').on(t.sourceId, t.path)])

export const docChunks = pgTable('doc_chunks', {
  id: uuid('id').primaryKey().default(NEW_ID),
  pageId: uuid('page_id').notNull().references(() => docPages.id, { onDelete: 'cascade' }),
  sourceId: uuid('source_id').notNull().references(() => docSources.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  heading: text('heading').notNull().default(''),
  body: text('body').notNull(),
}, (t) => [
  index('doc_chunks_page_idx').on(t.pageId), index('doc_chunks_source_idx').on(t.sourceId),
  index('doc_chunks_search_idx').using('gin', sql`(setweight(to_tsvector('english'::regconfig, heading), 'A'::"char") || setweight(to_tsvector('english'::regconfig, body), 'B'::"char"))`),
])

// v1.492.0: a planned demo (Demos page, src/shared/demoRecord.ts). The plan is
// built from the products' current steps when the demo is opened, never stored.
// painLabel and roles are text copies, so editing or deleting a pain or role
// under Admin → Demo Content never blanks what the presenter picked. Checks
// and indexes are in migration 0194.
export const demos = pgTable('demos', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references((): AnyPgColumn => teams.id, { onDelete: 'cascade' }),
  // Set when the demo was planned from an activity (one demo per activity, migration 0195).
  activityId: uuid('activity_id').references((): AnyPgColumn => activities.id, { onDelete: 'set null' }),
  // The Outlook meeting the demo is for (v1.500.0): one the presenter picked,
  // or, with outlookBlock, a calendar block ImpactIQ made for the demo.
  outlookEventId: text('outlook_event_id'),
  outlookBlock: boolean('outlook_block').notNull().default(false),
  // Who the demo is for (the customer or prospect), or any name the presenter gives it.
  title: text('title').notNull(),
  // v1.576.0: the deal typed on Plan a Demo when no CRM record is picked, or "No deal yet".
  dealName: text('deal_name'),
  noDeal: boolean('no_deal').notNull().default(false),
  status: text('status').$type<'planned' | 'in_progress' | 'completed' | 'abandoned'>().default('planned').notNull(),
  scheduledStart: timestamp('scheduled_start', { withTimezone: true }),
  meetingMinutes: integer('meeting_minutes'),
  painId: uuid('pain_id').references((): AnyPgColumn => demoPains.id, { onDelete: 'set null' }),
  painLabel: text('pain_label'),
  roles: text('roles').array().notNull().default([]),
  // v1.508.0 (src/shared/demoPeople.ts): the named people for those roles, and the people added to our side.
  customerPeople: jsonb('customer_people').notNull().default([]),
  internalPeople: jsonb('internal_people').notNull().default([]),
  // v1.534.0: partners on the call, and who presents each product (null until chosen: the owner presents every product).
  partnerPeople: jsonb('partner_people').notNull().default([]),
  presenters: jsonb('presenters'),
  expectedOutcomes: text('expected_outcomes').array().notNull().default([]),
  expectedOutcomeOther: text('expected_outcome_other').notNull().default(''),
  // v1.537.0: outcomes picked from Playbooks → Outcomes, kept with their wording (a deleted outcome still reads).
  customOutcomes: jsonb('custom_outcomes').$type<{ id: string; label: string }[]>().notNull().default([]),
  notes: text('notes').notNull().default(''),
  // What came of the demo, written by its owner after the meeting (v1.495.0, src/shared/demoReview.ts).
  // v1.582.0: what came of the demo. disposition = completed | no_show | cancelled; the three picks are
  // snapshots of After The Demo items (src/shared/demoReview.ts DemoReviewPick), null when not picked.
  disposition: text('disposition').$type<'completed' | 'no_show' | 'cancelled'>(),
  reviewAssessment: jsonb('review_assessment'),
  reviewSentiment: jsonb('review_sentiment'),
  reviewNextStep: jsonb('review_next_step'),
  outcomeSummary: text('outcome_summary').notNull().default(''),
  followUps: jsonb('follow_ups').$type<{ id: string; text: string; done: boolean; due: string | null; choiceId?: string | null; icon?: string | null; iconColor?: string | null }[]>().notNull().default([]),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  // The Demo Template the plan was started from (v1.498.0), with its name as
  // it was then, so the demo's cards still say so after the template is gone.
  templateId: uuid('template_id').references((): AnyPgColumn => demoTemplates.id, { onDelete: 'set null' }),
  templateName: text('template_name'),
  // The Subtype of the demo (v1.501.0), one of the team's demo types' Subtypes,
  // with its name as it was when picked (same convention as activities.subtype_name).
  subtypeId: uuid('subtype_id').references((): AnyPgColumn => teamActivityTypeSubtypes.id, { onDelete: 'set null' }),
  subtypeName: text('subtype_name'),
  // Running the demo (v1.503.0, src/shared/demoRun.ts): when the run started
  // and ended, time paused, and where the presenter is in it.
  runStartedAt: timestamp('run_started_at', { withTimezone: true }),
  runEndedAt: timestamp('run_ended_at', { withTimezone: true }),
  runPausedAt: timestamp('run_paused_at', { withTimezone: true }),
  runPausedSeconds: integer('run_paused_seconds').notNull().default(0),
  runPauseCount: integer('run_pause_count').notNull().default(0),
  // v1.558.0: the run was ended by the demo_run_auto_end job after the pause limit, not by the presenter.
  runAutoEnded: boolean('run_auto_ended').notNull().default(false),
  // v1.565.0: which limit ended it ('paused' after 6 hours paused, 'overran' 2 hours past the meeting's scheduled end),
  // and the seconds counted as presented: at most the meeting's length. Both null when the presenter ended the run.
  runAutoEndReason: text('run_auto_end_reason').$type<'paused' | 'overran'>(),
  runPresentedSeconds: integer('run_presented_seconds'),
  runState: jsonb('run_state').$type<Record<string, unknown>>().notNull().default({}),
  // The wrap-up into the linked activity (v1.507.0, src/shared/demoWrapup.ts):
  // when it was last added and the text that went into the activity's notes.
  wrapupAt: timestamp('wrapup_at', { withTimezone: true }),
  wrapupText: text('wrapup_text').notNull().default(''),
  // The prep brief (v1.513.0, src/shared/demoBrief.ts): what the AI Assistant
  // wrote on the owner's click, kept so reopening the demo spends no AI call.
  // Sent only to the demo's owner.
  prepBrief: jsonb('prep_brief').$type<Record<string, unknown>>(),
  prepBriefAt: timestamp('prep_brief_at', { withTimezone: true }),
  // Quick discovery on Plan a Demo (v1.530.0, src/shared/demoPlanPage.ts): question id → answer picked.
  discoveryAnswers: jsonb('discovery_answers').$type<Record<string, string>>().notNull().default({}),
  // v1.536.0: the unapproved questions the owner added to this demo's Quick discovery (ids), and the text of
  // every answered question, kept so an answer still reads after its question is deleted.
  discoveryAdded: jsonb('discovery_added').$type<string[]>().notNull().default([]),
  // v1.570.0: the use cases picked for this demo, in order, with the steps left out (src/shared/demoScript.ts). Empty = none picked.
  script: jsonb('script').$type<{ useCaseId: string; skipStepIds: string[] }[]>().notNull().default([]),
  discoveryQuestions: jsonb('discovery_questions').$type<Record<string, string>>().notNull().default({}),
  // The CRM record a demo with no activity is for (v1.530.0), picked with Log
  // Activity's search, as the search gave it. A demo planned from an activity
  // reads the activity's instead, so these stay empty there.
  crmWhatType: text('crm_what_type'),
  crmWhatId: text('crm_what_id'),
  crmWhatName: text('crm_what_name'),
  crmAccountName: text('crm_account_name'),
  // v1.549.0: the Account (HubSpot Company) behind a kept Opportunity (Deal), so the nightly check can find it deleted.
  crmAccountId: text('crm_account_id'),
  crmSalesStage: text('crm_sales_stage'),
  crmForecastCategory: text('crm_forecast_category'),
  crmAmount: decimal('crm_amount', { precision: 14, scale: 2 }),
  crmCloseDate: date('crm_close_date'),
  crmOwnerName: text('crm_owner_name'),
  // v1.542.0 (services/demos/detachActivity.ts): the activity the demo was planned from was deleted. The demo
  // keeps that activity's record above, its title (null for a private meeting) and start, until the owner links another.
  deletedActivityTitle: text('deleted_activity_title'),
  deletedActivityStart: timestamp('deleted_activity_start', { withTimezone: true }),
  activityDeletedAt: timestamp('activity_deleted_at', { withTimezone: true }),
  // v1.545.0: the nightly deleted-record check (detect_disconnected_links / hubspot_link_health) found the
  // snapshot's record above gone. Only ever set from a successful check; the Orphaned Demos dashboard reads it.
  crmWhatDeleted: boolean('crm_what_deleted').default(false).notNull(),
  crmDisconnectCheckedAt: timestamp('crm_disconnect_checked_at', { withTimezone: true }),
  // v1.549.0: the same check found the Account (Company) behind the demo's Opportunity (Deal) gone: the linked
  // activity's crm_account_id when there is one, else crm_account_id above. Only ever set from a successful check.
  crmAccountDeleted: boolean('crm_account_deleted').default(false).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  uniqueIndex('demos_activity_id_unique').on(t.activityId).where(sql`activity_id IS NOT NULL`),
  index('demos_pain_id_idx').on(t.painId),
  index('demos_subtype_id_idx').on(t.subtypeId),
  index('demos_team_idx').on(t.teamId, t.createdAt),
  index('demos_template_id_idx').on(t.templateId),
  index('demos_user_idx').on(t.userId, t.createdAt),
  check('demos_status_check', sql`status = ANY (ARRAY['planned'::text, 'in_progress'::text, 'completed'::text, 'abandoned'::text])`),
  check('demos_meeting_minutes_check', sql`(meeting_minutes IS NULL) OR ((meeting_minutes >= 10) AND (meeting_minutes <= 480))`),
])

export const demoProducts = pgTable('demo_products', {
  demoId: uuid('demo_id').notNull().references(() => demos.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
}, (t) => [
  primaryKey({ columns: [t.demoId, t.productId] }),
  index('demo_products_product_idx').on(t.productId),
])

// My Notes notes attached to a demo as prep material (v1.493.0), in the order
// attached. Only the demo's owner attaches their own notes.
export const demoNotes = pgTable('demo_notes', {
  demoId: uuid('demo_id').notNull().references(() => demos.id, { onDelete: 'cascade' }),
  noteId: uuid('note_id').notNull().references((): AnyPgColumn => activityNotes.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
}, (t) => [
  primaryKey({ columns: [t.demoId, t.noteId] }),
  index('demo_notes_note_id_idx').on(t.noteId),
])

// v1.497.0: the demo AI assessment (src/shared/demoAssessment.ts). One per
// demo: the coaching its presenter reads, the rubric results only leaders
// see, and the leader's own overall score. The transcript itself is never
// stored; a rerun replaces the analysis and keeps the leader's score.
export const demoAssessments = pgTable('demo_assessments', {
  demoId: uuid('demo_id').primaryKey().references(() => demos.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').references((): AnyPgColumn => teams.id, { onDelete: 'set null' }),
  source: text('source').$type<'upload' | 'calls'>().notNull(),
  // The uploaded file's name, when there was one.
  sourceName: text('source_name'),
  sourceChars: integer('source_chars').notNull().default(0),
  truncated: boolean('truncated').notNull().default(false),
  // DemoAnalysis
  analysis: jsonb('analysis').notNull().default({}),
  // DemoRubricResult[]
  rubrics: jsonb('rubrics').notNull().default([]),
  providerId: uuid('provider_id').references((): AnyPgColumn => aiProviders.id, { onDelete: 'set null' }),
  model: text('model'),
  runBy: uuid('run_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  runAt: timestamp('run_at', { withTimezone: true }).defaultNow().notNull(),
  // The leader's overall score (1-5) and note. Leaders only.
  leaderScore: integer('leader_score'),
  leaderNote: text('leader_note').notNull().default(''),
  leaderScoredBy: uuid('leader_scored_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  leaderScoredAt: timestamp('leader_scored_at', { withTimezone: true }),
}, (t) => [
  index('demo_assessments_provider_id_idx').on(t.providerId),
  index('demo_assessments_team_idx').on(t.teamId),
  check('demo_assessments_source_chk', sql`source = ANY (ARRAY['upload'::text, 'calls'::text])`),
  check('demo_assessments_leader_score_chk', sql`(leader_score IS NULL) OR ((leader_score >= 1) AND (leader_score <= 5))`),
])

// v1.583.0: a demo's call transcript, uploaded or pasted by the owner (src/shared/demoTranscript.ts).
// One per demo, kept with no time limit (App Health watches the table). A call from the
// transcript provider is never copied here: it is linked to the demo's activity instead.
export const demoTranscripts = pgTable('demo_transcripts', {
  demoId: uuid('demo_id').primaryKey().references(() => demos.id, { onDelete: 'cascade' }),
  kind: text('kind').$type<'upload' | 'paste'>().notNull(),
  // The uploaded file's name, when there was one.
  fileName: text('file_name'),
  // Plain text, cleaned of caption markup (cleanTranscriptText()).
  body: text('body').notNull(),
  chars: integer('chars').notNull(),
  attachedBy: uuid('attached_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  attachedAt: timestamp('attached_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_transcripts_attached_at_idx').on(t.attachedAt),
  check('demo_transcripts_kind_check', sql`kind = ANY (ARRAY['upload'::text, 'paste'::text])`),
])

// v1.494.0: Demo Templates (src/shared/demoTemplate.ts). What Plan a Demo
// chooses, kept to start a demo from. scope 'personal' has an owner, 'team' a
// team, 'system' neither (the check is in migration 0196).
export const demoTemplates = pgTable('demo_templates', {
  id: uuid('id').primaryKey().default(NEW_ID),
  scope: text('scope').$type<'personal' | 'team' | 'system'>().notNull(),
  ownerId: uuid('owner_id').references((): AnyPgColumn => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').references((): AnyPgColumn => teams.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  meetingMinutes: integer('meeting_minutes'),
  painId: uuid('pain_id').references((): AnyPgColumn => demoPains.id, { onDelete: 'set null' }),
  roles: text('roles').array().notNull().default([]),
  expectedOutcomes: text('expected_outcomes').array().notNull().default([]),
  expectedOutcomeOther: text('expected_outcome_other').notNull().default(''),
  // v1.537.0: outcomes picked from Playbooks → Outcomes, kept with their wording (a deleted outcome still reads).
  customOutcomes: jsonb('custom_outcomes').$type<{ id: string; label: string }[]>().notNull().default([]),
  // v1.538.0: the questions waiting for approval that the demo it was saved from asked (ids, like demos.discovery_added).
  discoveryAdded: jsonb('discovery_added').$type<string[]>().notNull().default([]),
  // v1.570.0: the script of the demo it was saved from (like demos.script).
  script: jsonb('script').$type<{ useCaseId: string; skipStepIds: string[] }[]>().notNull().default([]),
  notes: text('notes').notNull().default(''),
  // A Subtype by name only (v1.501.0): applying the template picks the team's Subtype of that name.
  subtypeName: text('subtype_name'),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('demo_templates_owner_idx').on(t.ownerId),
  index('demo_templates_pain_id_idx').on(t.painId),
  index('demo_templates_team_idx').on(t.teamId),
  check('demo_templates_scope_check', sql`((scope = 'personal'::text) AND (owner_id IS NOT NULL) AND (team_id IS NULL)) OR ((scope = 'team'::text) AND (team_id IS NOT NULL) AND (owner_id IS NULL)) OR ((scope = 'system'::text) AND (team_id IS NULL) AND (owner_id IS NULL))`),
])

export const demoTemplateProducts = pgTable('demo_template_products', {
  templateId: uuid('template_id').notNull().references(() => demoTemplates.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
}, (t) => [
  primaryKey({ columns: [t.templateId, t.productId] }),
  index('demo_template_products_product_id_idx').on(t.productId),
])

export const productTeams = pgTable('product_teams', {
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.productId, t.teamId] }),
  index('product_teams_team_id_idx').on(t.teamId),
])

export const activityProducts = pgTable('activity_products', {
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [
  primaryKey({ columns: [t.activityId, t.productId] }),
  index('activity_products_product_idx').on(t.productId),
])

// --- Audit log ---
export const auditEvents = pgTable('audit_events', {
  id: uuid('id').primaryKey().default(NEW_ID),
  actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email'),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: text('target_id'),
  meta: jsonb('meta'),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('audit_events_action').on(t.action, t.createdAt.desc().nullsFirst()),
  index('audit_events_actor').on(t.actorUserId, t.createdAt.desc().nullsFirst()),
  index('audit_events_created_at').on(t.createdAt.desc().nullsFirst()),
])

// --- Personal API keys ---
export const apiKeys = pgTable('api_keys', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  keyHash: text('key_hash').notNull(),
  keySalt: text('key_salt').notNull(),
  keyPrefix: text('key_prefix').notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  // v1.145.0: scoped API keys. `rest:full` = legacy full-access; MCP keys
  // carry `mcp:read` (and later `mcp:write`). Existing keys default to
  // rest:full via migration 0089 so nothing breaks.
  scopes: text('scopes').array().notNull().default(['rest:full']),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('api_keys_prefix').on(t.keyPrefix),
  index('api_keys_user').on(t.userId),
])

// v1.145.0: per-MCP-call audit trail. args_hash is a SHA-256 of the JSON
// args — never the raw args — so PII stays out. Retained 30 days.
export const mcpToolCalls = pgTable('mcp_tool_calls', {
  id: uuid('id').primaryKey().default(NEW_ID),
  apiKeyId: uuid('api_key_id').references(() => apiKeys.id, { onDelete: 'set null' }),
  userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
  tool: text('tool').notNull(),
  argsHash: text('args_hash'),
  status: text('status').notNull(),
  latencyMs: integer('latency_ms'),
  error: text('error'),
  calledAt: timestamp('called_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('mcp_tool_calls_api_key_id_idx').on(t.apiKeyId),
  index('mcp_tool_calls_called_at_idx').on(t.calledAt.desc().nullsFirst()),
  index('mcp_tool_calls_user_id_idx').on(t.userId),
])

// --- Activity templates ---
export const activityTemplates = pgTable('activity_templates', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  teamId: uuid('team_id').references(() => teams.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  activityTypeId: uuid('activity_type_id').references(() => teamActivityTypes.id, { onDelete: 'set null' }),
  // v1.256.0: pre-fills the Log Activity form's Subtype picker when this
  // template is applied. Same denormalized-name convention as
  // activities.subtype_name above.
  subtypeId: uuid('subtype_id').references(() => teamActivityTypeSubtypes.id, { onDelete: 'set null' }),
  subtypeName: text('subtype_name'),
  titleTemplate: text('title_template').notNull(),
  notesTemplate: text('notes_template'),
  effortHoursDefault: decimal('effort_hours_default', { precision: 4, scale: 2 }),
  locationModeDefault: text('location_mode_default'),
  productIds: jsonb('product_ids'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('activity_templates_activity_type_id_idx').on(t.activityTypeId),
  index('activity_templates_subtype_id_idx').on(t.subtypeId),
  index('activity_templates_team_id_idx').on(t.teamId),
  index('activity_templates_user').on(t.userId),
])

// --- Salesforce Users cache + alignment (Sales Team Breakdown) ---
export const crmUsers = pgTable('crm_users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email'),
  managerId: text('manager_id').references((): AnyPgColumn => crmUsers.id),
  title: text('title'),
  isActive: boolean('is_active').default(true).notNull(),
  lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('sf_users_email_idx').on(sql`lower(email)`),
  index('sf_users_manager_id_idx').on(t.managerId),
  index('sf_users_name_idx').on(sql`lower(name)`),
])

export const crmUserAlignments = pgTable('crm_user_alignments', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  crmUserId: text('crm_user_id').notNull().references(() => crmUsers.id, { onDelete: 'cascade' }),
  role: crmAlignmentRoleEnum('role').notNull(),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.crmUserId, t.role] }),
  index('sf_user_alignments_sf_user_id_idx').on(t.crmUserId),
])

// --- SF object → owner cache ---
// Local mirror of Opportunity/Account → OwnerId + parent Account for the
// Sales Team Breakdown dashboard. Populated by demo mode (so demo opps
// resolve without a live SF call) and, in the future, by a background SF
// sync. The dashboard endpoint checks this table before issuing SOQL.
export const sfObjectOwnerCache = pgTable('sf_object_owner_cache', {
  sfId: text('sf_id').primaryKey(),
  objectType: text('object_type').notNull(), // 'Opportunity' | 'Account'
  name: text('name'),
  accountId: text('account_id'),
  accountName: text('account_name'),
  ownerId: text('owner_id'),
  ownerName: text('owner_name'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('sf_object_owner_cache_account_idx').on(t.accountId),
  index('sf_object_owner_cache_owner_idx').on(t.ownerId),
  check('sf_object_owner_cache_object_type_check', sql`object_type = ANY (ARRAY['Opportunity'::text, 'Account'::text])`),
])

// v1.608.0: personal access links to the Demo Data leader account. Each link
// names the person it was made for and signs them in as the demo leader with no
// password or MFA, until it expires or is revoked (services/demo/accessLinks.ts).
// No user_id: a link means "the current demo leader", so it survives Reseed;
// Remove deletes every link. Only the SHA-256 of the token is kept.
export const demoAccessLinks = pgTable('demo_access_links', {
  id: uuid('id').primaryKey().default(NEW_ID),
  label: text('label').notNull(),
  // Null for a website reviewer (v1.609.0): they come in with a signed pass, never a stored token.
  tokenHash: text('token_hash').unique(),
  // The reviewer's id on the website that keeps the list; null for a link made in Admin.
  reviewerId: text('reviewer_id').unique(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  useCount: integer('use_count').default(0).notNull(),
})

// Reviewer passes already used (v1.609.0, services/demo/reviewerPass.ts). Rows go once the pass would have expired.
export const demoAccessUsedPasses = pgTable('demo_access_used_passes', {
  passId: text('pass_id').primaryKey(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
})

// --- Server-side sessions ---
export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  // password | okta | totp | backup_code | access_link — how this session was minted.
  mfaMethod: text('mfa_method'),
  // v1.608.0: set when the session came from a demo access link; revoking the
  // link deletes its sessions.
  demoAccessLinkId: uuid('demo_access_link_id').references(() => demoAccessLinks.id, { onDelete: 'cascade' }),
}, (t) => [
  index('sessions_demo_access_link_idx').on(t.demoAccessLinkId).where(sql`demo_access_link_id IS NOT NULL`),
  index('sessions_user').on(t.userId, t.lastUsedAt.desc().nullsFirst()),
])

// --- Suspicious-login detection audit trail ---
export const loginEvents = pgTable('login_events', {
  id: uuid('id').primaryKey().default(NEW_ID),
  // userId is nullable so failed logins for unknown emails can still be
  // recorded (audit trail for brute-force attempts).
  userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
  // Email typed by the caller, kept even when userId is null so the admin
  // sees what account was being tried.
  attemptedEmail: text('attempted_email'),
  success: boolean('success').default(true).notNull(),
  // Free-text failure reason when success = false (invalid_password,
  // mfa_required_no_code, unknown_user, etc.).
  failureReason: text('failure_reason'),
  method: text('method').notNull(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  isSuspicious: boolean('is_suspicious').default(false).notNull(),
  alertSentAt: timestamp('alert_sent_at', { withTimezone: true }),
  // v1.608.0: a sign-in through a demo access link keeps the link and the name
  // it was made for (the name stays after the link is deleted).
  demoAccessLinkId: uuid('demo_access_link_id').references(() => demoAccessLinks.id, { onDelete: 'set null' }),
  accessLinkLabel: text('access_link_label'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('login_events_demo_access_link_id_idx').on(t.demoAccessLinkId),
  index('login_events_success_idx').on(t.success, t.createdAt.desc().nullsFirst()),
  index('login_events_user_created').on(t.userId, t.createdAt.desc().nullsFirst()),
])

// v1.440.0: one row per outbound email the app tried to send through the
// admin-configured transport (SMTP or Graph App-Only), so App Health can show
// when email stops going out. Never holds the body. `category` is the email
// rule key, or 'daily_digest' / 'weekly_recap' / 'test' for the senders that
// aren't rules. Culled by sync_audit_cull (EMAIL_DELIVERIES_RETENTION_DAYS).
export const emailDeliveries = pgTable('email_deliveries', {
  id: uuid('id').primaryKey().default(NEW_ID),
  category: text('category').notNull(),
  recipient: text('recipient').notNull(),
  subject: text('subject').notNull(),
  transport: text('transport').notNull(),
  status: text('status').notNull(),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('email_deliveries_created_idx').on(t.createdAt),
  index('email_deliveries_status_created_idx').on(t.status, t.createdAt),
])

// v1.444.0: last successful and failed call per integration, recorded from the
// app's own calls (recordIntegrationCall, services/health/integrationStatus.ts)
// for App Health's Integrations tile. One row per integration key.
export const integrationStatus = pgTable('integration_status', {
  integration: text('integration').primaryKey(),
  lastSuccessAt: timestamp('last_success_at', { withTimezone: true }),
  lastFailureAt: timestamp('last_failure_at', { withTimezone: true }),
  lastError: text('last_error'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
})

// Work-Week change requests queue. When a contributor edits their work-week
// on Settings, we create a pending request instead of mutating `users`
// directly; an app admin approves or rejects it from User Management.
export const workWeekChangeRequests = pgTable('work_week_change_requests', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  requestedBy: uuid('requested_by').notNull().references(() => users.id),
  beforeSnapshot: jsonb('before_snapshot').notNull(),
  afterSnapshot: jsonb('after_snapshot').notNull(),
  status: text('status').default('pending').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  resolvedBy: uuid('resolved_by').references(() => users.id),
  notes: text('notes'),
}, (t) => [
  index('work_week_change_requests_status_created_idx').on(t.status, t.createdAt.desc().nullsFirst()),
  index('work_week_change_requests_user_id_idx').on(t.userId),
  check('work_week_change_requests_status_check', sql`status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])`),
])

// Timestamped notes stream per activity. Rolled up to Opportunity /
// Account at read time via joins on activities.sf_what_*.
export const activityNotes = pgTable('activity_notes', {
  id: uuid('id').primaryKey().default(NEW_ID),
  activityId: uuid('activity_id').notNull().references(() => activities.id, { onDelete: 'cascade' }),
  body: text('body').notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  // Per-note MEDDPICC tags, shape { metrics: [...], champion: [...], … }.
  meddpicc: jsonb('meddpicc').notNull().default({}),
  // v1.127.0: private note — visible only to the creator and App
  // Admins. Team Admins / Team Leaders / peers on the team CANNOT
  // see private notes. Default false so existing notes stay shared.
  isPrivate: boolean('is_private').default(false).notNull(),
}, (t) => [
  index('activity_notes_activity_idx').on(t.activityId),
  index('activity_notes_created_at_idx').on(t.createdAt),
])

// Audit log of notes pushed to Salesforce as ContentNote records. One
// row per push target (a single note can be pushed to both an
// Opportunity and its Account — two rows). Kept out of activity_notes
// so re-editing a note doesn't reset the audit trail.
export const activityNotePushes = pgTable('activity_note_pushes', {
  id: uuid('id').primaryKey().default(NEW_ID),
  activityNoteId: uuid('activity_note_id').notNull().references(() => activityNotes.id, { onDelete: 'cascade' }),
  pushedBy: uuid('pushed_by').references(() => users.id, { onDelete: 'set null' }),
  crmTargetType: text('crm_target_type').notNull(),
  crmTargetId: text('crm_target_id').notNull(),
  crmTargetName: text('crm_target_name'),
  crmContentNoteId: text('crm_content_note_id'),
  status: text('status').notNull().default('pending'),
  error: text('error'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true }),
}, (t) => [
  index('activity_note_pushes_note_idx').on(t.activityNoteId),
  index('activity_note_pushes_status_idx').on(t.status),
])

// v1.113.0: Email Communications registry. Each outbound email code
// path checks this table before dispatching; admins can disable a
// rule from Admin → Integrations → Email Communications.
export const emailRules = pgTable("email_rules", {
  key: text("key").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  isActive: boolean("is_active").notNull().default(true),
  subjectTemplate: text("subject_template"),
  bodyTemplate: text("body_template"),
  // v1.436.0: also DM the recipient on Slack (only rules in
  // SLACK_DM_EMAIL_RULES, src/shared/emailRuleSlack.ts).
  sendSlack: boolean("send_slack").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})


// v1.116.0: one-shot password-reset tokens. Token itself is never
// stored — only sha256(token). Rows are considered spent once
// used_at is set; 60-minute expiry from creation.
export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  ip: text('ip'),
  userAgent: text('user_agent'),
}, (t) => [
  index('prt_token_idx').on(t.tokenHash),
  index('prt_user_idx').on(t.userId),
])

// v1.137.0: refresh-state and Lead→Account cache tables used by
// refreshOppSnapshots() to keep activities.salesStage / forecastCategory
// fresh against SF, and to roll up Lead-linked activity cost under the
// Account it converted to.
export const crmSnapshotState = pgTable('crm_snapshot_state', {
  key: text('key').primaryKey(),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).notNull(),
  lastError: text('last_error'),
})

export const crmLeadAccountLink = pgTable('crm_lead_account_link', {
  leadId: text('lead_id').primaryKey(),
  accountId: text('account_id'),
  refreshedAt: timestamp('refreshed_at', { withTimezone: true }).defaultNow().notNull(),
})

// v1.138.0: rolling log of background job runs, surfaced by the new
// Admin → Monitoring → Scheduling page. Each successful or failed
// invocation of a cron/interval worker writes one row here so admins can
// spot silent regressions (e.g. digest worker throwing since last deploy).
export const jobRuns = pgTable('job_runs', {
  id: uuid('id').primaryKey().default(NEW_ID),
  jobKey: text('job_key').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  durationMs: integer('duration_ms'),
  status: text('status').notNull(),
  message: text('message'),
  detail: jsonb('detail'),
}, (t) => [
  index('job_runs_key_started_idx').on(t.jobKey, t.startedAt.desc().nullsFirst()),
])

// v1.141.0: per-job admin config. When notifyOnError is on, the job's
// runner sends a summary email to app admins on failure — deduped to at
// most one email per job per day via lastErrorEmailAt.
//
// v1.227.0: enabled + intervalMs — see src/server/services/jobs/scheduler.ts.
// A missing row (or enabled=null-equivalent default true) behaves exactly
// like today: every job runs, on its hardcoded default interval. intervalMs
// is only honored for jobs the Scheduling admin page marks
// `cadenceEditable: true` — the two time-of-day-gated jobs (digest,
// weekly-recap) and the manually-triggered historical backfill ignore it.
export const jobConfig = pgTable('job_config', {
  jobKey: text('job_key').primaryKey(),
  notifyOnError: boolean('notify_on_error').default(false).notNull(),
  lastErrorEmailAt: timestamp('last_error_email_at', { withTimezone: true }),
  enabled: boolean('enabled').default(true).notNull(),
  intervalMs: integer('interval_ms'),
  // v1.230.0: local send-time override for the two clock-gated jobs
  // (digest_worker, weekly_recap_worker) — see CLAUDE.md §14. Null means
  // "use the hardcoded default" (digest: 08:00; weekly recap: Friday
  // 17:00), same fallback contract as intervalMs. scheduleDayOfWeek is
  // Sunday-indexed (0=Sun…6=Sat), matching Date#getDay(), and is only
  // consulted by weekly_recap_worker.
  scheduleHour: integer('schedule_hour'),
  scheduleMinute: integer('schedule_minute'),
  scheduleDayOfWeek: integer('schedule_day_of_week'),
})

// v1.249.0: Flight Deck — a login welcome modal with a team-configurable
// onboarding checklist (see CLAUDE.md §14, Workplace admin category).
// Team-scoped like every other admin ruleset in this app.
export const flightDeckLinkTypeEnum = pgEnum('flight_deck_link_type', ['app_page', 'external_url'])

export const flightDeckItems = pgTable('flight_deck_items', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  tooltip: text('tooltip'),
  icon: text('icon').notNull(),
  // v1.250.0: optional hex color tint for the icon, same convention as
  // team_activity_types.color — a plain text hex string, no enum.
  iconColor: text('icon_color'),
  // v1.250.0: optional screenshots shown as thumbnails on the checklist item,
  // click to expand. Stored as data-URI strings (same approach as app_themes
  // logo upload) — no separate file storage/bucket to stand up for this.
  screenshots: text('screenshots').array(),
  linkType: flightDeckLinkTypeEnum('link_type').notNull(),
  linkValue: text('link_value').notNull(),
  // Seeded default items are ordinary rows — an admin can edit, reorder,
  // deactivate, or delete them exactly like a custom item. This flag only
  // drives a "Default" badge in the admin list, never an edit restriction.
  isPreset: boolean('is_preset').default(false).notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  isActive: boolean('is_active').default(true).notNull(),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('flight_deck_items_team_id_idx').on(t.teamId),
])

// Per-locale translations for a Flight Deck item's label/tooltip — same
// shape and fallback contract as nudge_rule_translations (see that table):
// admin adds one row per language on top of the base item text, which stays
// as the fallback. Server resolves to the viewer's active locale; if
// missing, falls back to the base flight_deck_items row.
export const flightDeckItemTranslations = pgTable('flight_deck_item_translations', {
  id: uuid('id').primaryKey().default(NEW_ID),
  itemId: uuid('item_id').notNull().references(() => flightDeckItems.id, { onDelete: 'cascade' }),
  locale: text('locale').notNull(),
  label: text('label').notNull(),
  tooltip: text('tooltip'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [unique().on(t.itemId, t.locale)])

// Per-user, per-item completion state. Persists across logins even as an
// admin adds new items later — checking off item #3 today doesn't get lost
// when item #4 is added next month. Deleting the parent item cascades.
export const flightDeckCompletions = pgTable('flight_deck_completions', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  itemId: uuid('item_id').notNull().references(() => flightDeckItems.id, { onDelete: 'cascade' }),
  completedAt: timestamp('completed_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.itemId] }),
  index('flight_deck_completions_item_id_idx').on(t.itemId),
])

// Announcements — Admin/Team Admin/Leader broadcasts a message to a team, a
// subteam, or a specific user, shown in the top-header banner and the
// notification bell. Exactly one of subteamId/targetUserId is set, matching
// targetType — enforced in the admin route (Zod refine), not a DB CHECK
// constraint, same convention keyword_rules.action='mark_non_activity'
// already uses for its own conditional-NULL invariant (see keywordRules
// below). teamId is always required — the "home"/creating-context team,
// same convention nudge_rules.team_id and capacity_user_overrides.team_id
// already use, even when the actual target is a subteam or a single user.
export const announcementTargetTypeEnum = pgEnum('announcement_target_type', ['team', 'subteam', 'user'])

export const announcements = pgTable('announcements', {
  id: uuid('id').primaryKey().default(NEW_ID),
  teamId: uuid('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  targetType: announcementTargetTypeEnum('target_type').notNull(),
  subteamId: uuid('subteam_id').references(() => subteams.id, { onDelete: 'cascade' }),
  targetUserId: uuid('target_user_id').references(() => users.id, { onDelete: 'cascade' }),
  message: text('message').notNull(),
  // Plain text + default, NOT a pgEnum — matches notifications.severity's
  // exact existing convention so the bell and the header banner can share
  // one severity->color/icon styling map with no translation layer.
  severity: text('severity').notNull().default('info'),
  // Optional custom icon for the top-header banner ONLY (never the bell or
  // the bottom toast, which always use the plain severity icon) — a lucide
  // icon name, same IconPicker/DynamicIcon convention as
  // flight_deck_items.icon. iconColorLight/iconColorDark are separate hex
  // values (not one value assumed to work in both themes, unlike
  // flight_deck_items.iconColor) because an icon color chosen in light mode
  // frequently reads poorly against a dark banner and vice versa. All three
  // null = fall back to the plain severity icon/color, unchanged.
  icon: text('icon'),
  iconColorLight: text('icon_color_light'),
  iconColorDark: text('icon_color_dark'),
  startDate: date('start_date').notNull(),
  endDate: date('end_date'),
  // Reappears at each viewer's own local midnight until endDate. When
  // false, a single dismiss suppresses it forever for that viewer — see
  // services/announcements/engine.ts for the exact read-time semantics.
  recurringDaily: boolean('recurring_daily').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  // v1.433.0: also send to Slack once, when the announcement first becomes
  // active (services/slack/announcements.ts). slackSentAt is the claim that
  // makes it send-once; editing the message afterwards doesn't resend.
  sendSlack: boolean('send_slack').notNull().default(false),
  slackSentAt: timestamp('slack_sent_at', { withTimezone: true }),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [
  index('announcements_subteam_id_idx').on(t.subteamId),
  index('announcements_target_user_id_idx').on(t.targetUserId),
  index('announcements_team_id_idx').on(t.teamId),
])

// One row per (user, announcement) — an UPSERT target, not an insert-many
// table like nudge_dismissals. There is only ever ONE piece of state per
// viewer per announcement ("the local calendar day I last dismissed this"),
// and whether that suppresses it for just that day or forever is entirely
// determined by announcements.recurringDaily at READ time (see engine.ts) —
// so flipping that flag later immediately changes behavior for every
// existing dismissal with no data migration needed.
export const announcementDismissals = pgTable('announcement_dismissals', {
  id: uuid('id').primaryKey().default(NEW_ID),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  announcementId: uuid('announcement_id').notNull().references(() => announcements.id, { onDelete: 'cascade' }),
  dismissedAt: timestamp('dismissed_at', { withTimezone: true }).defaultNow().notNull(),
  // YYYY-MM-DD in the viewer's OWN timezone at dismiss time (via the shared
  // localDayKeyFor() helper in src/server/lib/localDate.ts) — not a UTC
  // expiresAt timestamp, so "tomorrow" means the viewer's own local
  // tomorrow, not a fixed UTC cutoff.
  dismissedLocalDate: text('dismissed_local_date').notNull(),
}, (t) => [
  unique().on(t.userId, t.announcementId),
  index('announcement_dismissals_announcement_id_idx').on(t.announcementId),
])

// v1.547.0: Use Cases (Playbooks → Build The Script, src/shared/demoUseCases.ts). A product's
// demo told goal first: what the buyer wants to reach, then the value, the steps that show it
// (demo_steps.use_case_id), a story and the questions to engage with. Ordered per product.
export const demoUseCases = pgTable('demo_use_cases', {
  id: uuid('id').primaryKey().default(NEW_ID),
  // v1.585.0: null = kept for All products (its own list, told in every demo).
  productId: uuid('product_id').references(() => products.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  title: text('title').notNull(),
  goal: text('goal').notNull().default(''),
  // "You'll know it worked when ..."
  successSignal: text('success_signal').notNull().default(''),
  createdBy: uuid('created_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  approvedAt: timestamp('approved_at', { withTimezone: true }).defaultNow(),
  approvedBy: uuid('approved_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  updatedBy: uuid('updated_by').references((): AnyPgColumn => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
}, (t) => [index('demo_use_cases_product_idx').on(t.productId, t.position)])

// What a use case draws on: one row per outcome served (added or built-in key), value statement,
// story or open-ended question, in the order picked.
export const demoUseCaseLinks = pgTable('demo_use_case_links', {
  id: uuid('id').primaryKey().default(NEW_ID),
  useCaseId: uuid('use_case_id').notNull().references(() => demoUseCases.id, { onDelete: 'cascade' }),
  position: integer('position').notNull().default(0),
  outcomeId: uuid('outcome_id').references(() => demoOutcomes.id, { onDelete: 'cascade' }),
  outcomeKey: text('outcome_key'),
  valueId: uuid('value_id').references(() => demoValueStatements.id, { onDelete: 'cascade' }),
  storyId: uuid('story_id').references(() => demoStories.id, { onDelete: 'cascade' }),
  questionId: uuid('question_id').references(() => demoOpenQuestions.id, { onDelete: 'cascade' }),
}, (t) => [
  index('demo_use_case_links_use_case_idx').on(t.useCaseId),
  index('demo_use_case_links_outcome_id_idx').on(t.outcomeId),
  index('demo_use_case_links_question_id_idx').on(t.questionId),
  index('demo_use_case_links_story_id_idx').on(t.storyId),
  index('demo_use_case_links_value_id_idx').on(t.valueId),
])

// v1.584.0: Ask During (src/shared/demoQuestionLinks.ts). Where a question is asked: a Discovery
// Question or an Open-Ended Question tied to a whole Use Case or to a single step. Exactly one
// question and one target per row (checks in migration 0235). An Open-Ended Question's tie to a
// whole Use Case stays in demo_use_case_links, so its rows here always name a step.
export const demoQuestionLinks = pgTable('demo_question_links', {
  id: uuid('id').primaryKey().default(NEW_ID),
  discoveryQuestionId: uuid('discovery_question_id').references(() => demoDiscoveryQuestions.id, { onDelete: 'cascade' }),
  openQuestionId: uuid('open_question_id').references(() => demoOpenQuestions.id, { onDelete: 'cascade' }),
  useCaseId: uuid('use_case_id').references(() => demoUseCases.id, { onDelete: 'cascade' }),
  stepId: uuid('step_id').references(() => demoSteps.id, { onDelete: 'cascade' }),
}, (t) => [
  index('demo_question_links_discovery_idx').on(t.discoveryQuestionId),
  index('demo_question_links_open_idx').on(t.openQuestionId),
  index('demo_question_links_use_case_idx').on(t.useCaseId),
  index('demo_question_links_step_idx').on(t.stepId),
  check('demo_question_links_one_question', sql`(discovery_question_id IS NULL) <> (open_question_id IS NULL)`),
  check('demo_question_links_one_target', sql`(use_case_id IS NULL) <> (step_id IS NULL)`),
  check('demo_question_links_open_step_only', sql`(open_question_id IS NULL) OR (step_id IS NOT NULL)`),
])
