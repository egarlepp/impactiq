# Demos

Demos is guided demo planning and running, built into ImpactIQ: pick a calendar meeting, plan the demo to fit its
length, follow the plan step by step in a presenter view while sharing the product, then wrap up into the activity.
It is being built in phases. This file is the reference for the area; add to it with each phase.

## Rules that hold for every phase

- **One app.** Every install has Demos. An App Admin can turn it off (Admin → Integrations → Demo Feature), which
  hides every Demos screen and the demo fields on Products and deletes nothing. There is no demo-only install.
- **Check the switch on both sides.** Client: `useDemosEnabled()` (`src/client/store/demos.ts`). Server:
  `isDemosEnabled()` (`src/server/services/demos/settings.ts`). A new Demos route refuses when it is off; a new Demos
  screen or button does not render. The setting is `system_settings.demos_settings` (`src/shared/demos.ts`), cached 30
  seconds and cleared on write and after a restore.
- **Products stay Products.** Demos uses the existing `products` catalog (Playbooks → Products), not a second
  list. Demo screens say Product.
- **Like the rest of the app:** every string through `t()` in all seven locales, light and dark, theme colors, team
  scoping, Role Management page keys (an absent key is denied), nothing sent to the CRM unless a phase says so.
- **No vendor content.** Sample demo content is fictional (Acme-style) and is seeded by Demo Data, never by a migration.
- **Who sees a demo's detail:** its owner and their leaders. The capacity-not-performance positioning still applies to
  anything shown above the person level.

## Phase 1: foundations (v1.483.0)

- **The switch.** `GET /api/demos/settings` (any signed-in user), `GET` / `PUT /api/admin/demos/settings` (App Admin,
  audited as `demos.settings.update`). Off by default while the Demos pages are being built; the default flips to on
  when a demo can be run end to end.
- **Demo fields on products** (migration 0188): `tagline`, `family` and `module_label` (a product demoed in parts:
  family "Acme Vault", components "Cloud" and "On-premises"), `closing_question`, `resonated_options` (the choices under
  "What resonated most?" at wrap-up), `icon` / `icon_color` (a lucide icon, used when the product has no image),
  `demo_status` and `demo_reviewed_at` / `demo_reviewed_by`. The API accepts them whether or not Demos is on; the
  Products page shows and sends them only while it is on, so a save with Demos off never touches them.
- **Demo status** is `draft` | `published` | `retired`, separate from `is_active`. `is_active` decides whether a product
  can be picked on an activity; the demo status decides whether it is offered when planning a demo. Existing products
  start as `draft`. Each status change is audited (`product.demo_status.update`).
- **Reviewed.** `PATCH /api/playbooks/products/:id` with `markDemoReviewed: true` stamps now and the caller
  (`product.demo_reviewed`). Content not reviewed for `DEMO_REVIEW_STALE_DAYS` (180) is flagged on the Products page.
- **The plan builder** (`src/shared/demoPlan.ts`, pure, no I/O): `buildDemoPlan(productIds, steps, meetingMinutes)`.
  One opening and one closing step (from the first product that has one), required steps before optional ones, products
  taking turns, and steps cut to fit the meeting. The meeting length is whatever the calendar meeting is
  (`meetingMinutesBetween()`), not a fixed set; `reserveMinutesFor()` keeps a sixth of it (5 to 30 minutes) for
  discovery and questions. Nothing calls the builder yet; phase 3 does.

## Import products from CriteriaIQ (v1.484.0)

Playbooks → Products → **Import from CriteriaIQ** (anyone with the Playbooks page, shown once CriteriaIQ is connected) brings in CriteriaIQ's
active solutions and components, so both apps list the same ones. It works whether Demos is on or off.

- **Source.** `listCriteriaIqSolutions()` (`services/criteriaiq/client.ts`) reads `GET /api/v1/solutions` with the same
  `projects:read` key as everything else. A CriteriaIQ from before that endpoint answers 403 or 404, reported as
  `errors.criteriaiq.solutions_unsupported`. Never cached. The import never writes to CriteriaIQ.
- **Mapping** (`src/shared/criteriaiqImport.ts`, pure): a solution with components becomes one product per component
  (family = the solution, component = the component, name "Family - Component"); a solution without components becomes
  one product. Each product remembers its source in `products.criteriaiq_ref` (`solution:<id>` or
  `component:<solution id>:<component id>`, unique when set, migration 0189).
- **What an import does** (`routes/playbooks/productsImport.ts`): *new* adds an active product with demo status Draft and
  no team; *match* (exactly one unlinked product with the same name, or the same family and component) links it and sets
  family and component but keeps its name; *linked* refreshes family and component. An icon is only set on a product
  that has none. Nothing is deleted, and two candidates for one item is treated as no match.
- **Preview then apply.** `GET /api/playbooks/products/criteriaiq-import` lists every item with its state and changes
  nothing; `POST` with `{ refs }` reads CriteriaIQ again and applies in one transaction (audit
  `product.criteriaiq_import` with the counts). A ref CriteriaIQ no longer lists is skipped and counted.
- **Not imported:** the uploaded solution graphic (its file route needs a different CriteriaIQ key scope) and the
  description (products have no description field yet).

## Phase 2: Demo Content

Built one page at a time under Admin → Demo Content, and moved to **Playbooks** in v1.504.0 (see "Playbooks" below):
the pages are a sidebar entry of their own, their routes are under `/api/playbooks` (`routes/playbooks/`), and they need
the `playbooks` page key instead of App Admin. Every route uses `requireDemosEnabled` (`middleware/demos.ts`, 409
`errors.demos.disabled` while Demos is off) and `requirePlaybooks` (`middleware/playbooks.ts`).

### Demo Steps (v1.485.0)

- **What a step is** (`src/shared/demoSteps.ts`, table `demo_steps`, migration 0190): a title, a length in minutes
  (0 to 120), a role (`opening` | `core` | `closing`, shown as Opening / Main / Closing), an optional flag, a talk
  track (lines to say), do steps (action, where to find it, a tip), key points, a why line for the presenter, a
  check-in question, and an icon with a color. These are the fields `buildDemoPlan()` reads.
- **Routes** (`routes/playbooks/demoSteps.ts`): `GET /api/playbooks/demo-steps?productId=`, `GET .../demo-steps/summary`
  (step count and minutes per product), `POST`, `PATCH /:id`, `DELETE /:id`, `POST .../demo-steps/reorder`
  (`{ productId, ids }`, where `ids` must be exactly that product's steps). Audited `demo_step.create` / `.update` /
  `.delete` (destructive) / `.reorder`.
- **Order.** `position` is 0..n-1 within a product and is rewritten on every add, delete and reorder. There is no
  unique index on it; do not add one, a reorder updates rows one at a time.
- **No status per step.** The product's demo status (draft / published / retired) decides whether its demo is offered.
  Steps are deleted with their product.
- **The page** warns when a product has no opening or closing step, or more than one (only the first is used).

### Discovery Questions and Objections (v1.486.0)

- **Discovery question** (`src/shared/demoContent.ts`, table `demo_discovery_questions`, migration 0191): the question,
  an optional "why ask it" line for the presenter, and 2 to 12 answers. Each answer has a label, what it means for the
  demo (`impactType` `ok` | `warn` | `info`, shown as Good sign / Watch out / Context) and a note. Blank answers are
  dropped on save; two answers with the same text (case ignored) are refused.
- **Objection** (table `demo_objections`): what the buyer says and the answer to give. Both are required.
- **All products and open questions (v1.541.0, migration 0220).** `product_id` is nullable on discovery questions,
  objections and competitor cards: null is the list kept for All products, which the pages pick as the first entry of
  the Product list (`productId: 'all'` on the wire, `parseProductScope()` / `inScope()` in `services/demos/ordered.ts`).
  All products content is listed after each product's own in the Demo Library, on the run sheet and in the presenter
  view. A discovery question has a `kind`: `choice` (answers to pick, asked in Quick discovery, read by the prep brief)
  or `open` (asked aloud after showing something, no answers; listed under its `group_label` heading by
  `groupOpenQuestions()`). The kind is set when the question is added and cannot change, because Quick discovery
  answers are stored by question id. **Add Starter Questions** on the All products list posts the validation bank
  (24 open questions in 8 headings, text from the locale files in the clicker's language) to
  `POST /api/playbooks/demo-discovery-questions/starter`, which adds only the ones not there yet.
- **Script libraries (v1.543.0, migration 0222).** Three lists under Playbooks → Build The Script that a demo script
  draws on, each scoped like a pain (every product, or the products it names) and under the approval rule:
  **Open-Ended Questions** (`demo_open_questions`: the question and an optional heading; asked while showing
  something, not the same list as open Discovery Questions, which validate after), **Value Statements**
  (`demo_value_statements`: the statement and its `kind`, `business` or `technology`; `demo_value_statement_links`
  ties it to pains, added outcomes and built-in outcome keys, and a deleted pain or outcome takes its tie with it) and
  **Stories** (`demo_stories`: title, who the customer is without naming them, situation, what they did, result; a
  story needs its title and a situation or a result). Add Starter Questions on Open-Ended Questions adds eight
  questions under three headings for every product, from the locale files, skipping any already there. Every install
  starts with the same eight in English (v1.548.0, migration 0225, `DEMO_BASE_OPEN_QUESTIONS` in
  `services/demos/baseOpenQuestions.ts`): approved, editable, and one an admin deletes stays deleted. The Demo
  Library lists the approved items of each product and searches them. Use Cases (v1.547.0, below) pick from these lists; nothing on Plan a Demo, the run sheet or
  the presenter view reads them yet.
- **Use Cases (v1.547.0, migration 0224).** Playbooks → Build The Script → Use Cases replaces the Demo Steps page
  (same section key, `demo_steps`). A product's demo is written as use cases, each told in five parts: **Goal** (the
  goal in the buyer's words, the outcomes it serves, and "you'll know it worked when"), **Value** (value statements),
  **Show** (the demo steps, which now belong to a use case through `demo_steps.use_case_id`), **Story** and
  **Engage & Validate** (open-ended questions). `demo_use_cases` holds the goal; `demo_use_case_links` holds what it
  draws on, and a deleted library item takes its tie with it. A use case's typical time is the sum of its steps
  (`useCaseTime()`). A use case belongs to one product. The migration puts each product's existing steps into one
  use case titled "Main demo". The server keeps a product's step positions grouped by use case (`regroupSteps()`), so
  the plan builder, the run sheet and the presenter view read steps as before; a step in no use case runs last. A use
  case that still has steps is not deleted. Use cases follow the approval rule; the Demo Library lists the approved
  ones first for each product. Since v1.567.0 every list of a demo's steps (the Overview plan, the run sheet, the
  Run Timeline on Plan a Demo, the presenter view) shows them under their use case and its goal
  (`groupStepsByUseCase()`, `UseCaseGroupHead`); the steps and their order are unchanged. Since v1.568.0 the presenter
  view's step card also shows what the step's use case picked to say (`DemoRunView.scripts`, `useCaseScripts()`): Value,
  Story and Ask folds, closed by default, on a dark stage in the theme color. Since v1.569.0 the presenter's tools
  are panels on an icon dock (`DemoRunTools.tsx`): pinned beside the step (a column that only exists while something
  is pinned; pins kept in the browser) or opened as a drawer; the Run timeline (`run_state.events`,
  written by the server on a step change, pause and resume) and On the call (`run_state.absentPeople`) open above the
  step on demand (v1.636.0); and 10 and 5
  minutes before the end (`runDeadlineSeconds()`) the frame turns amber, then red. Since v1.570.0 Plan a Demo has
  a fourth phase, Deliver The Demo, with the Script card (`plan/PlanScript.tsx`, `src/shared/demoScript.ts`): the
  approved use cases of the products picked on the left, the demo's script on the right, between the demo's own
  opening and closing steps. A use case is added by dragging or its Add button and reordered by dragging or its
  arrows; its (i) opens its context (goal, success signal, outcomes, value statements, steps, stories, questions) in a
  side drawer, where a step of a use case in the script can be unticked. The script is `demos.script`
  (`[{ useCaseId, skipStepIds }]`, migration 0229), also kept on a Demo Template (`demo_templates.script`). It starts
  empty and an empty script changes nothing. `buildDemoPlan()` takes the script as its fourth argument: the middle of
  the plan is then the script's use cases in its order without the unticked steps, nothing is cut for time (the Run
  Timeline shows minutes over instead), and a script naming no use case of the steps counts as none. "Recommended" is
  `isRecommendedUseCase()`: the use case serves an outcome the demo expects, or one of its value statements answers
  the demo's pain; read from the Playbooks links, never an AI call. Since v1.571.0 every reader passes the
  script to the builder: the demo's detail (so the Overview, run sheet and presenter view), the prep brief, MCP's
  `demos.get` and the Demo Library's template view. A scripted plan says so (`plan.scripted`) and lists the main
  steps the script leaves out as cut with the reason `script`; `ScriptPlanPills` / `ScriptLeftOut`
  (`demos/DemoScriptMarks.tsx`) show both wherever a plan's steps are listed, and the demo's `useCases` are then the
  script's use cases in its order, so the presenter's script panels cover only what will be shown.
  Since v1.572.0 the presenter's Discovery and Stories panels list each question and story as a numbered row that
  folds open (a folded question shows its planned Quick discovery answer; the ones that fit the step on screen open by
  themselves), with header buttons for one-at-a-time view and fold/open all; **Asked** / **Told** ticks dim a row and
  live in the browser for that run only. A story always shows Situation, Approach and Result together. Since v1.573.0
  Notes is step 8, after Script, in Deliver The Demo. Since v1.574.0 the Available Use Cases cards start folded: the
  name (two lines) and a row with time, steps, (i) and an icon-only Add; clicking the name shows the goal.
  Since v1.584.0 a Discovery Question or an Open-Ended Question can be tied in Playbooks to whole Use Cases or single
  steps (**Ask During**, optional, `src/shared/demoQuestionLinks.ts`, table `demo_question_links`): a tied question
  comes first under This step with a link icon, is listed in the step's Ask fold, marks only its own steps on the Run
  Timeline, and is never also matched by its wording; an untied one is word-matched as before.
  Since v1.586.0 a use case, and its steps, can be for All products (null `product_id`, Product: All products on the
  page): its steps are in every demo that has a product, after the opening and before the products' own use cases
  (`stepsOfferedFor()`), it is first in the script builder, and it draws only on all-products content. A prep brief
  notes when the planned steps changed after it was written (`planChanged`), and a scripted demo lists only the use
  cases its script picked (`scriptedUseCaseIds()`).
- **Routes** (`routes/playbooks/demoDiscovery.ts`, `routes/playbooks/demoObjections.ts`): the same six as Demo Steps under
  `/api/playbooks/demo-discovery-questions` and `/api/playbooks/demo-objections`. Audited `demo_discovery.*` and
  `demo_objection.*` (deletes are destructive). At most 100 of each per product (`errors.demos.content_limit`).
- **Shared pieces for ordered, per-product content.** Server: `services/demos/ordered.ts` (`countForProduct`,
  `closeGaps`, `applyOrder`, `countsByProduct`). Client: `components/admin/demoContent/` (`useProductContent()` for
  the product picker and add / edit / delete / reorder, `ProductContentShell` for the page frame). A new page of this
  kind uses both and supplies only its row and its editor. Demo Steps predates them and has its own copy.

### Competitor Cards and Rescue Me Answers (v1.487.0)

- **Competitor card** (table `demo_competitor_cards`, migration 0192): ordered per product like steps. A competitor name
  and up to 20 points, each a headline with optional detail (points with no headline are dropped on save). One card per
  competitor name per product, case ignored (`errors.demos.competitor_duplicate`). Routes
  `/api/playbooks/demo-competitor-cards` (`routes/playbooks/demoCompetitors.ts`), audited `demo_competitor.*`. The page uses
  `ProductContentShell`.
- **Rescue Me answer** (tables `demo_rescue_answers`, `demo_rescue_answer_products`): a question, an answer and up to 20
  keywords. Not ordered and not owned by one product: `all_products` says it covers every product, otherwise it covers
  the linked ones. Routes `/api/playbooks/demo-rescue-answers` (`routes/playbooks/demoRescue.ts`), audited `demo_rescue.*`; a
  second answer to the same question is refused (`errors.demos.rescue_duplicate`). At most 2,000 answers.
- **Deleting a product never widens an answer.** The links cascade away, but `all_products` stays false, so an answer
  written for one product is left with no product: kept, shown with a warning on the admin page (filter "Not on any
  product"), and never offered to a presenter. Do not treat "no links" as "every product".
- **Search** (`searchRescueAnswers()` in `src/shared/demoContent.ts`): plain word matching over question, keywords and
  answer, scoped to one product, best three. No AI call, so it costs nothing and works with the AI Assistant off. The
  presenter view (phase 4) calls this; nothing reads it yet.

### Demo Personas and Pains (v1.488.0)

- **Demo persona** (table `demo_roles`, migration 0193; called Demo Roles until v1.540.0, and still "roles" in the
  table, API, i18n keys and `demos.roles`): a typical person on the call. A label, an optional heading
  (`group_label`, '' = none) and, since v1.540.0 (migration 0219), a profile: `goals`, `context` and `frustrations`,
  free text up to `DEMO_PERSONA_TEXT_MAX` each, all optional. Plan a Demo shows the profiles of the personas picked for
  the customer side (`demos/PersonaProfiles.tsx`), the run sheet has a Personas on the call section
  (`DemoDetail.personas`, matched to `demos.roles` by name through `personasForLabels()`, approved personas only), and
  the prep brief sends them to the AI. **Base library:** every install starts with 11 generic personas with profiles
  (`DEMO_BASE_PERSONAS`, `services/demos/basePersonas.ts`), added once by migration 0219 as approved content (a deleted
  one stays deleted). The migration also fills that text into same-named rows with no profile and takes rows Demo Data
  had added under those names out of its seed, so removing Demo Data no longer deletes them. Demo Data uses the same
  list and only adds back the ones missing. Not tied to a product and not ordered by hand: `groupDemoRoles()` sorts headings and
  roles A to Z, roles with no heading last. Labels are unique, case ignored. Routes `/api/playbooks/demo-roles`
  (`routes/playbooks/demoRoles.ts`), audited `demo_role.*`.
- **Pain** (tables `demo_pains`, `demo_pain_products`): the problem a demo is aimed at. Scoped exactly like a Rescue
  Me answer (`all_products` or linked products, never widened when a product is deleted). `painsForProducts()` gives
  the list to offer for a demo: pains written for one of its products first, then the ones for every product. Routes
  `/api/playbooks/demo-pains` (`routes/playbooks/demoPains.ts`), audited `demo_pain.*`.
- **Shared scope pieces.** Server: `scopeProductIds()` (`services/demos/productScope.ts`). Client:
  `demoContent/ProductScopeField.tsx` (`ProductScopeField`, `ProductScopePills`, `scopeIsSet`). Rescue Me Answers and
  Pains both use them; a new "every product or chosen products" item does too.
- The v1.486.0 and v1.487.0 delete actions (`demo_discovery`, `demo_objection`, `demo_competitor`, `demo_rescue`) were
  listed twice in `AUDIT_ACTIONS` and missing from `DESTRUCTIVE_AUDIT_ACTIONS`; fixed here.

### Sample demo content in Demo Data (v1.490.0)

Phase 2 is complete with this.

- **Where**: `services/demo/demoContentFixtures.ts`. `generateDemoData()` calls `seedDemoContent()` right after it
  creates the six `[Demo] ` products; `removeDemoData()` calls `removeDemoContent()` before deleting them. It is seeded
  whether or not Demos is on, so turning Demos on later shows it.
- **What**: four of the demo products (Core Platform, Analytics, Integrations Hub, Security Add-on) get the product
  demo fields and `demo_status = published`, five steps each (one opening, one closing, one optional), three discovery
  questions, three objections and two competitor cards. Mobile Suite and Professional Services stay drafts, so the
  Products page shows both states. Plus the 11 base library personas where missing, 9 pains and 7 Rescue Me answers, some for every product and
  some for chosen ones. All of it is invented; competitors are placeholder names.
- **Removal**: per-product rows cascade with the demo product. Roles, pains and Rescue Me answers have no team and (for
  every-product ones) no product to hang on, so the ids the seed created are kept in `system_settings` under
  `demo_content_seed` and exactly those are deleted. A role, pain or answer an admin already had with the same name is
  left as it is and never recorded, so it survives removal. A seeded row an admin edited is still removed.
- A pain or answer whose product is not among the demo products is skipped, never widened to every product.
- Add to the fixtures when a later phase adds a content type; `generator.test.ts` checks them against the limits the
  admin pages enforce.

## Phase 3: Demos page, planning, Demo Library

### Demos page and planning (v1.492.0)

- **Page:** Demos under Work (`pages/Demos.tsx`, routes `/demos`, `/demos/new`, `/demos/:id`, `/demos/:id/edit`),
  Role Management key `demos`, granted to every role by migration 0194. `AppPage.needsDemos` hides it from the sidebar
  and search while Demos is off, and the page itself redirects to Activities.
- **Tables:** `demos` (owner, team, title, status, meeting time and length, pain id and label, roles, expected outcomes,
  notes, plus `activity_id` and `outlook_event_id` for the next slice) and `demo_products` (products in the order
  chosen). Types and limits in `src/shared/demoRecord.ts`.
- **The plan is never stored.** `GET /api/demos/:id` runs `buildDemoPlan()` over the products' current steps, so the
  run sheet always shows today's content. The Plan a Demo form runs the same builder in the browser for its "What fits"
  box, from the step summaries in `GET /api/demos/options`.
- **Text copies:** the pain's label and the role labels are stored on the demo. Deleting a pain or a role under Demo
  Content never blanks a planned demo. Clearing the pain on a demo also clears a label kept from a deleted pain.
- **Products:** only published products linked to the demo's team (`product_teams`) can be added. A product already on
  a demo stays after it is retired, and can be kept or unticked when editing.
- **Access** (`services/demos/access.ts`): every route needs Demos on and the `demos` page key. A demo is read by its
  owner, an App Admin, and a leader, team admin or admin of its team (any team with can-see-all-teams). Only the owner
  changes or deletes it, and only while it is `planned`. A demo the caller may not see answers 404, same as a missing one.
- **Expected outcomes** are stored as keys (`EXPECTED_OUTCOME_KEYS`), worded in the locale files (`demos.outcome.*`).
- **Run sheet** (`components/demos/DemoRunSheet.tsx`): steps that fit, steps left out, discovery questions, closing
  questions, objections and competitor cards. Prints through the app's print rules.
- `demoPhase()` (plan / start / review from the meeting time) is used for the status pill now and for the Plan a Demo /
  Start Demo button in the next slice.

### Demo types, the button on activities, notes from My Notes (v1.493.0)

- **Demo type:** `team_activity_types.is_demo_type` (migration 0195), the "This is a demo type" checkbox on Admin →
  Activity Types (shown while Demos is on). Migration 0195 marks types named "Demo" once, and new teams' default Demo
  type starts marked; after that only the checkbox decides, never the name. Carried by Activity Types Export / Import
  (a file without the field leaves the team's setting alone).
- **The button** (`components/demos/DemoActivityButton.tsx`, on `ActivityCard` and, since v1.502.0, on
  `SuggestedActivityCard`): shown to the owner when Demos is on, the (suggested) type is a demo type and they have the
  `demos` page. It has two slots (v1.507.1, from Eric's review): only the Plan Demo pill sits in the card's time column, under the times (`slot="rail"`, `TimeRail` children; a long label wraps inside the pill because the column is narrow), and a planned demo's monitor icon or Start Demo pill sits in the title row, right of the transcripts icon (`slot="title"`). With no demo it is the **Plan Demo** pill (monitor-activity icon), whatever the time. With a demo the
  pill gives way to a monitor-check icon with a hover message that opens the demo; it is filled in the review colour
  while `demoNeedsReview()` holds and then opens the Review tab. Since v1.509.2 the icon takes the team board's color
  for the demo's status (`demoCardStage()` in `src/shared/demoBoard.ts`: Planning sky, Ready amber, Reviewed emerald;
  Needs review keeps the filled red), its hover text starts with that status (`demos.activity.status_hint`), and it is
  sized and spaced like the notes and transcripts icons. The two list routes send `demoReviewed` beside
  `demoNeedsReview`; Ready here means the meeting starts today or earlier, in the reader's own time zone. In the hour before the meeting it is the Start Demo
  pill, which opens the presenter view (v1.503.0, phase 4).
- **From a logged activity** the pill opens `/demos/new?activityId=`. **From a suggested meeting** (not logged yet) it
  opens `/demos/new` with the meeting in the router's state (`DemoMeetingPrefill`, never in the URL; a private
  meeting's subject is not carried), and the form starts with that meeting picked, so the demo is saved on it like any
  picked meeting. `GET /api/outlook/suggestions` sends `suggestedActivityTypeIsDemo`, `demoId` and `demoNeedsReview`
  (`demoStateOnMeetings()`, the caller's own demos only, never when reading someone else's calendar), and
  `GET /api/activities` sends `demoNeedsReview` beside `demoId`. When the meeting is later logged as an activity,
  `adoptDemoForActivity()` makes the demo that activity's.
- **One demo per activity:** `demos.activity_id` with a unique index. `GET /api/demos/activity/:activityId` (owner only)
  gives the name, time and length the form starts from and the demo already planned; `POST /api/demos` takes
  `activityId` (own activity, same team) and answers 409 `errors.demos.activity_has_demo` with `meta.demoId` for a
  second one. The weekly list (`GET /api/activities`) returns `activityTypeIsDemo` and the caller's own `demoId`.
  Deleting the activity keeps the demo and clears the link.
- **Notes from My Notes:** `demo_notes` (demo, note, position). The form's picker (`DemoNotePicker.tsx`) lists the
  caller's own notes from `GET /api/demos/notes` (newest 200, first 240 characters each); `noteIds` on create and
  change must all be notes the caller wrote (`errors.demos.note_not_available`), at most 20. The run sheet shows them
  in full under the prep notes. A note marked private is sent only to its author and App Admins, so a leader reading
  the demo does not get it; a private meeting's name is never sent. Deleting a note removes it from the demo.
- **Demo Data** (`services/demo/demoRecordFixtures.ts`): marks the demo team's Demo type, plans a demo from up to two
  past Demo activities of up to four people, plans four upcoming ones for the generating admin (one inside the hour,
  one with no time), and attaches up to two of each owner's shared notes. All in the demo team, so Remove takes them.
  *(v1.557+)* Generate can turn the Demos switch on (the **Turn on Demos** box, shown while Demos is off, ticked by
  default; audited as `demos.settings.update` with `source: 'demo_data'`); it stays on after Remove. Demos from a past
  activity were run in the presenter view (`sampleRunColumns()`: one optional step skipped, one short pause, a step
  note, a competitor), and the reviewed ones carry their wrap-up in the activity's notes (`sampleWrapupText()`, through
  `applyWrapupToNotes()`). Two demos are in progress: the admin's Live and a teammate's Paused. The Paused one ends on
  its own after 6 hours (`demo_run_auto_end`); the Live one ends on its own 2 hours after its meeting's end (v1.565.0)
  unless someone ends it or Reseed runs first.
  *(v1.585+)* Up to three demos per person from past activities (the newest still needs its review). One teammate's
  newest was left paused and ended on its own (`runAutoEnded`, no Audit Log row). Upcoming demos carry Quick discovery
  answers, an added unapproved question, Expected Next Steps from Playbooks and, on the security demo, a second
  presenter (`planDetails()`, `presentersFor()`); with no CRM connected one uses typed names. Two upcoming demos of a
  teammate's are orphans (deleted activity; deleted Opportunity and Account). The first team template keeps a script.
  Sales Stages: `services/demo/stageFixtures.ts` sets the demo deals' `Closed Cancelled` / `Closed Duplicate` stages
  only where nobody has, and Remove takes off only those (`demo_stage_outcomes_seed`).
- **Sidebar:** Work is Activities, Demos, Scheduling, My Notes.

### Demo Templates (v1.494.0)

- **What a template holds:** everything chosen on Plan a Demo: products (ordered), meeting length, pain, who is in the
  room, expected outcomes (and the Other text) and prep notes. Never the meeting time, the linked activity or attached
  notes. Tables `demo_templates` and `demo_template_products` (migration 0196); types and helpers in
  `src/shared/demoTemplate.ts`.
- **Three scopes** (`demo_templates.scope`, with a CHECK tying it to `owner_id` / `team_id`): `personal` (the owner
  only), `team` (anyone who can see the team; its leaders, team admins and App Admins save and change), `system`
  (everyone; App Admins save and change). At most 50 per person, per team and system-wide.
- **Routes** (`routes/demoTemplates.ts`, mounted at `/api/demos/templates` behind the Demos gate): `GET /?teamId=`
  (own, the team's and system ones; `meta.scopes` names the scopes the caller may save into), `POST /`, `PATCH /:id`
  (rename and/or replace the choices), `DELETE /:id`. Someone else's personal template or another team's answers 404;
  one the caller can read but not manage answers 403.
- **On the form** (`components/demos/DemoTemplateBar.tsx`, first card of `DemoPlanForm`): Start from a Template, Save as
  Template (new, or update the applied one) and Manage Templates (rename, delete). There is no separate admin page.
  Applying goes through `demoTemplateChoices()`: products the team cannot plan with are left out and named, a pain that
  no longer applies is dropped, and a demo planned from an activity keeps the activity's meeting length.
- A template is a starting point only: changing or deleting a template never changes a planned demo's choices.
- *(v1.498.0)* A demo remembers which template its plan was started from, for display only: `demos.template_id`
  (set null when the template is deleted) and `demos.template_name` (migration 0199). Plan a Demo sends `templateId`
  on create, and on an edit only when a template was picked or cleared on that visit; the server takes it only when
  the caller can read that template (`readableDemoTemplate()`, else `errors.demos.template_not_available`). Renaming a
  template updates the name on its demos; a deleted template leaves the last name. `DemoSummary.templateName` drives
  `DemoTemplateMark` (`demoUi.tsx`): a template icon with the name on hover, on the list cards, the demo's header, the
  team board cards and the board's drawer. Anyone who can read the demo reads the name, a personal template's included.
- **Demo Data** seeds four team templates for the demo team (`seedDemoTemplates()`, `demoRecordFixtures.ts`).
- The AI Assistant page's AI Assessments row links to Admin → Activities & Rules → AI Assessments, where they are defined.

### Demos page layout and the review (v1.495.0)

- **Three panes** (`components/demos/DemoWorkspace.tsx`, used for `/demos` and `/demos/:id`): the list, the chosen demo
  in tabs, and a context rail. Each pane scrolls by itself; below 768px one pane shows at a time, and below `xl` the rail
  moves under the tabs. The open tab, the team filter and the board are in the URL (`?tab=`, `?scope=team`,
  `?view=board`). On a wide screen the first demo opens by itself.
- **List** (`DemoSideList.tsx`): grouped Today / This week / This quarter / Next quarter / Later quarters / Last quarter / Past quarters /
  No meeting time by default (`groupDemosByDate()`, fiscal quarters), or by status (Upcoming, Needs review,
  Reviewed folded, each heading in its color with an icon). A reviewed demo reads "Reviewed" everywhere (v1.582+: its Reviewed pill shows the review, see "The review" below). Under My Demos a third toggle shows only the demos waiting for a review; it is red with a
  count when there are any. The Show filter (My Demos / My Team's Demos) is offered to anyone on a team.
  *(v1.633.0)* Arrows on This week swap it for a later week, one at a time, up to the last week with a demo
  (`demosInWeek()`, `lastDemoWeek()`). Today stays above it, and a later week's demos stay under their quarter as well.
  *(v1.632.0)* Only Today and This week start open. Every quarter is split by month and year, and opening a group shows its
  first month. A demo with no meeting time goes by the month it was created ("Created December 2026"). The list holds every
  demo the page loaded (`DEMO_LIST_MAX`, latest first); older reviewed ones no longer leave it. List and rail cards use `SIDE_CARD_TONE` (light gray), the middle stays white.
  *(v1.550.0)* Demos being presented (run started, not ended: `runningDemos()`) are listed once, in an **In progress**
  group at the top of the date and status groupings, with **Resume** for the owner; a group button (`'live'`) lists only
  them, theme-filled with a count while one runs.
  *(v1.551.0)* A demo in progress shows **Live** or **Paused** with the time in that state (`demoLiveState()`, `DemoLivePill`), in the list and at the top right of the open demo. Live counts time presented, less pauses; Paused counts from the pause.
  *(v1.552.0)* A run paused for more than 6 hours (`DEMO_AUTO_END_PAUSE_HOURS`) is ended by the `demo_run_auto_end` job at the moment it was paused, and the Audit Log records `demo.run.auto_ended` with no actor; End Demo records `demo.run.ended`.
  *(v1.558.0)* The auto-end now ends the run when the limit ran out and counts the 6 hours as paused, and marks it `run_auto_ended`; the Review's run card and banner say it ended automatically.
  *(v1.565.0)* A live (not paused) run still going 2 hours (`DEMO_AUTO_END_OVERRUN_HOURS`) after its meeting's end is ended by the same job, when that limit ran out. The meeting's end is `scheduled_start` + `meeting_minutes` (60 when unset); a demo with no meeting time, or a run started after that, counts the meeting from the run's start (`runOverrunDeadline()`). Any automatic end counts at most the meeting's length as presented (`demos.run_presented_seconds`, `autoEndPresentedSeconds()`), which `runElapsedSeconds()` and `demoPresentedMinutes()` prefer, and stores its reason (`run_auto_end_reason`: `paused` | `overran`). The paused time stays the real one. The audit row's `reason` is `paused_too_long` or `live_past_meeting_end`. Start and Reset clear both.
- **Needs review** is never stored: `demoNeedsReview()` (`src/shared/demoBoard.ts`) is a demo that is not completed or
  abandoned and whose meeting has ended. That file also holds the grouping, the board columns and `demoMetrics()`; all
  of it runs on the client over the list the page already has, in the reader's timezone.
- **Metric cards** (`DemoMetricCards.tsx`, App Health tile style): Upcoming, Until next demo, Needs review, Completed
  today, Hours this week, This quarter (the quarter of the fiscal calendar set in Admin → Workplace → Calendars, read with
  `useFiscalConfig()` like the header's quarter countdown, and named on the card). A demo's hours are the linked activity's effort, else the
  meeting length. The Metrics checkbox hides them (localStorage, per browser). They cover the demos in the list, so they
  follow the Show filter.
- **Header** *(v1.634.0)* (`DemoHeader.tsx`, `.demo-head` in `index.css`): the demo's name, pills, buttons and tabs on the theme's dark
  color with the world map; the open tab takes the page's color. The Review tab reads To do while the demo needs its review.
  Under 62rem of width only the open tab shows its name, the rest are icons.
- **Tabs** (`DemoTabs.tsx`, `DemoRunSheet.tsx`, `DemoReviewTab.tsx`): Overview (facts, who is on the call from the
  chosen roles, the plan), Run sheet (what prints; v1.496.0: each section and each step folds, and folded content still
  prints), Lifecycle (before / during / after), Projects (the Project on the linked activity), History, Review and Notes.
- **History** (v1.496.0, `GET /api/demos/:id/history`, `DemoHistory` in `demoRecord.ts`): the activities ImpactIQ has for
  the demo's Opportunity, or for the whole Account with one folding group per Opportunity (plus one for activities
  linked straight to the Account). Matched through the linked activity's `crm_what_id` / `crm_account_id`. An activity
  is listed only when it is submitted and in a team the caller can see, or is the caller's own; a private meeting's
  name is never sent; `demoId` is set only for a demo the caller can open. Up to `DEMO_HISTORY_MAX` (500), newest first.
- **Review** (`src/shared/demoReview.ts`, `PATCH /api/demos/:id/review`, owner only): since v1.582 a disposition, the
  After The Demo picks, a summary and up to 20 follow-ups (see "The review" below). Setting a disposition sets
  `status = completed` and `reviewed_at`; clearing it puts the demo back to `in_progress` (if run) or `planned`. Every
  field is optional in the request, so ticking a follow-up in the rail sends only the follow-ups.
- **Who reads a demo**: the owner, their leaders, App Admins and now teammates (`canSeeDemo()`,
  `services/demos/access.ts`). Writes stay owner-only. The linked activity's hours, Opportunity, Account and Project are
  sent only when that activity is submitted or the caller's own, and a private meeting's name never is.
- **Leaders' board** (`DemoBoard.tsx`, `meta.isLeader`): Planning, Ready (starts today or within the hour), Needs
  review, Reviewed; a card opens a drawer built from the list row, with a link to the demo.
- **Demo Data**: each person's newest sample demo from a past activity is left needing review; the older ones get a
  disposition, the base Assessment / Sentiment / Next Step picks, a summary and follow-ups (`DEMO_REVIEW_FIXTURES`;
  *(v1.585+)* ordered so a small set shows Completed, No-Show and Cancelled, and every Assessment and Sentiment category;
  No-Show and Cancelled demos have no run, wrap-up or coaching, and one assessment is a written-in User Created item).
- **Projects tab** *(v1.516.0)*: a demo never links a Project. `GET /api/demos/:id/projects` (`routes/demoProjects.ts`,
  `services/demos/projects.ts`, `src/shared/demoProjects.ts`) lists the Projects that other activities link on the demo's
  Opportunity, and, folded, the earlier ones on the rest of its Account (a Project with any activity on the Opportunity is
  never repeated there). The Opportunity and Account come only from the activity the demo was planned from, so a demo
  planned on its own stays empty: there is no Deal or Account picker on a demo, by decision. Read from ImpactIQ's own
  activities only (no CRM, CriteriaIQ or AI call), under History's read rule; details are the newest activity's snapshot.
  A CriteriaIQ project links out to CriteriaIQ. Empty while Projects are off. `DemoDetail.project` is no longer shown.
- **Not built yet**: live CriteriaIQ criteria on the Projects tab (phase 5), attendee names (needs the Outlook meeting link).

### Demo AI assessment: the Coaching tab (v1.497.0)

One run, two readers. The presenter gives the demo a transcript and gets coaching; their leaders get the same coaching
plus levels, scores and a place for their own overall score.

- **Files**: `src/shared/demoAssessment.ts` (types, limits, `presentDemoRubrics()`, `cleanTranscriptText()`),
  `services/demos/assessmentPrompt.ts` (pure: prompt, JSON schema, `chunkPlainText()`, `parseDemoAssessmentAnswer()`),
  `services/demos/assessment.ts` (view, run, leader score), routes in `routes/demos.ts`, `components/demos/DemoCoachingTab.tsx`.
- **What is assessed**: the AI Assessments (Admin → Activities & Rules → AI Assessments) assigned to the linked
  activity's type and Subtype, exactly as for an activity (`assessmentsForActivity()`). A demo with no activity uses the
  type-wide assignments on the team's demo types (`assessmentsForDemoTypes()`). With none assigned the run still writes
  general coaching, with no criteria and no scores. The demo's plan (products, pain, roles, expected outcomes) goes into
  the prompt so the AI can say what was planned and never covered.
- **Transcript** *(v1.583+)*: the demo's attached transcript (see "The call transcript" below): a kept upload or paste,
  else the provider calls linked to the demo's activity while that activity is still the presenter's own. Run is off
  until one is attached and the run request carries no text. Over 120,000 characters it is condensed in at most four
  parts first. The coaching keeps short quotes, never the transcript itself.
- **Stored** in `demo_assessments` (migration 0198, one row per demo, goes with the demo): `analysis` (summary,
  strengths, improvements, missed), `rubrics` (a snapshot per assessment: criteria with level, rationale, coaching,
  quotes, and both scores from `computeAssessmentScores()`), and the leader's `leader_score` (1-5) and `leader_note`. A
  rerun replaces the analysis and rubrics and keeps the leader's score.
- **Who reads what** (`buildDemoAssessmentView()`):
  - the presenter: the coaching, and per criterion the rationale, the tip and whether it was observed. Never a level,
    weight or score, and never the leader's score (`presentDemoRubrics(…, false)` leaves them out of the response);
  - a leader of the demo's team with Role Management's `activities.ai_assessments` grant, or an App Admin, when the demo
    is not their own (`leadsAssessmentTeam()`): everything, and `PATCH /:id/assessment/leader`;
  - a teammate who can open the demo: `visible: false`.
- **Running it** (`POST /:id/assessment/run`, presenter only, 4 a minute): through `runAi()` as feature
  `demo_assessment` (its own switch on the AI Assistant page), charged to the demo's team, refused when the team's AI
  switch is off (`team_off`), the app or team is over budget, or the team is the Demo Data team (`demo_data`). Nothing
  runs in the background.
- **Demo Data** (`services/demo/demoCoachingFixtures.ts`): each Completed sample demo gets coaching that fits its Technical Assessment's category,
  scored against whatever assessment is assigned to the demo team's Demo type; a few carry a leader score.
- **Across Your Demos** *(v1.621+)*, the tab's last card, under "Get coaching on this demo": `GET /:id/coaching-patterns`
  (`services/demos/coachingPatterns.ts`, rules in `src/shared/skillGaps.ts` `findCoachingPatterns()`), over the presenter's
  newest 6 coached demos on the demo's team. A criterion is a theme when it was at level 2 or lower, or not seen, in at
  least two demos and at least half; "Getting better" needs the newest three clear. Nothing before the third coached demo.
  Same split as above: levels and averages go in the response only for a leader, a teammate gets `visible: false`. It has
  its own Role Management row (`demos.coaching_patterns`), shows the Playbooks content that fits by matching words
  (`services/skills/content.ts`), and makes no AI call. Demo Data gives the admin and a teammate enough coached demos.
- **Not built**: leaders cannot run it or score before a run exists; the dashboard over demo scores came in v1.525.0 (see "Demos dashboard"); other
  transcript providers come with Call Transcripts (phase 6).

### Run sheet shortcuts and card icons (v1.498.0)

- **Run sheet** (`DemoRunSheet.tsx`): a bar on top (sticky, not printed) with one icon per section the demo has; an
  icon opens that section if it is folded and scrolls to it. The last button folds or opens every section. Section
  fold state lives in `DemoRunSheet`, not in each `Section`. Expand all / Collapse all in Steps is icon-only. All of
  them keep `title` and `aria-label`.
- **Team board cards** lead with the demo icon, like the list's cards.
- **Template mark** on every demo card: see Demo Templates above. Demo Data marks some sample demos as planned from a
  sample template (`seedDemoTemplates()`).

### Demo Library (v1.499.0)

A page under Learn (`/demo-library`, `pages/DemoLibrary.tsx`), below the Guide: every published product of the team with
all of its demo content, to read and search without planning a demo.

- **Route:** `GET /api/demos/library?teamId=` (`routes/demoLibrary.ts`, mounted in `routes/demos.ts` ahead of `/:id`,
  so behind the Demos switch and the `demos` page key). Read only. Sends the team's published products (never draft or
  retired ones) with every step, discovery question, objection, competitor card, the closing question and the Rescue Me
  answers that apply (for every product, or linked to that one; an answer left with no product is not sent). 403 for a
  team the caller cannot see.
- **Page:** products on the left under their type, the chosen product on the right, drawn by `DemoSheetSections`
  (exported from `DemoRunSheet.tsx`, the same sections, jump icons and fold button as a demo's run sheet, plus a Rescue
  Me section). Unlike a run sheet nothing is cut to a meeting length. The product and the search are in the URL
  (`?product=&q=`). Under All Teams the page shows the person's default team, like Plan a Demo.
- **Search** (`src/shared/demoLibrary.ts`, `filterLibraryProduct()`): on the client, no AI call. Every word must be in
  the same item (a step, a question, an objection, a card, an answer). A search that matches the product's own name,
  tagline, type or component keeps the whole product. Products with nothing left drop off the list; the rest show a
  match count.
- **Template categories** (v1.524.0, `demos/LibraryNav.tsx`, `demos/LibraryTemplate.tsx`): the left column has three
  categories, System (the products above, with the system Demo Templates), My Templates and Team Templates, read from
  `GET /api/demos/templates?teamId=` (no new route). Icon-only buttons show or hide a category and one button folds or
  opens them all; the choice is kept in the browser (`readLibraryCategoryPrefs()`, never on the server). A template
  opens with `?template=` and shows what it sets plus the content of its products the team has published
  (`libraryTemplateContent()`). Read only: templates are kept on the Plan a Demo form, which
  `/demos/new?template=<id>` opens with that template applied (read from the caller's own list). The search also
  filters templates (`filterLibraryTemplates()`), in the browser.
- **How to Use ImpactIQ** has Demos sections (`how_to_use.demos_*`, `demo_script_*`; `visibleHowToUseGroups()` hides them while Demos is off,
  and `howToUseText()` hides the `[[demos]]` passages in the other sections);
  the header's ? on `/demos` and `/demo-library` opens it. Keep it in step when a phase changes what users do.
- **Navigation:** one `APP_PAGES` entry (`needsDemos`, page key `demos`), so the sidebar and global search list it only
  while Demos is on. Sample content comes from the Demo Data fixtures that already exist.

### The Outlook meeting and the calendar block (v1.500.0)

A demo not planned from an activity can sit on one of its owner's own Outlook meetings, or ask for its own calendar
block (`src/shared/demoMeeting.ts`, `services/demos/meetings.ts`, migration 0200 `demos.outlook_block`).

- **Picking a meeting:** `GET /api/demos/meetings` lists the caller's own meetings from 12 hours back to 14 days ahead,
  read from the `outlook_events` cache after the usual throttled sync (sample data's calendar is read the same way).
  All-day, cancelled and declined meetings are left out; a private meeting is listed without its subject. On save the
  server takes the time and length from the meeting itself, whatever the form sent, and stores its id in
  `demos.outlook_event_id`. A meeting that is not the caller's is refused (400), and so is one a demo of theirs is
  already on (409). A later save follows the meeting if it moved; a meeting that left the cache is kept as it is.
- **The calendar block:** with no meeting, a time and a length, the owner can tick "Add this demo to my Outlook
  calendar". It needs `users.outlook_writeback_enabled` and a connected Microsoft account (`demoCalendarMeta()`), and is
  never offered for sample data's calendar. `saveDemoCalendarBlock()` makes the event through the same Graph helpers
  as activity write-back, with no attendees, and sets `outlook_block`. The demo is saved first: a calendar that can't
  be written answers `meta.calendar` `failed` or `reconnect`, and the form says so. A change to the name, time or
  length moves the block; turning it off, picking a meeting, clearing the time or deleting the demo removes it. Only a
  block ImpactIQ made is ever changed or removed, never a meeting the owner picked.
- **The activity logged later:** `adoptDemoForActivity()` (called when an activity is created from an Outlook event)
  makes the owner's demo on that event the activity's demo, so the demo button opens it. From then on the calendar
  event is the activity's and the demo no longer moves or removes it.
- **What is sent:** `DemoSummary.meeting` is `{ id, block }`; the id goes only to the owner, for a meeting they picked,
  and is never shown. Templates do not carry the meeting or the block (like the name and the time), and a template
  applied to a demo on a meeting keeps the meeting's length.
- **Not tested against a live Microsoft tenant:** the Graph calls are stubbed in the route tests.

### The demo's Subtype (v1.501.0)

A demo keeps the Subtype of the demo, taken from the Subtypes of the team's demo types (the activity types with
`is_demo_type`), the same rows Log Activity offers for a Demo activity.

- **Data**: `demos.subtype_id` (set null when the Subtype is deleted) and `demos.subtype_name`, the name as it was when
  picked, the same convention as `activities.subtype_name` (migration 0201). `demo_templates.subtype_name` keeps a name
  only: a personal or system template is used by several teams and each team has its own Subtype rows.
- **What is offered**: `demoSubtypesForTeam()` (`services/demos/subtypes.ts`), sent as `subtypes` by
  `GET /api/demos/options`. Nothing while the team has Subtypes turned off (`teams.subtypes_enabled`), and nothing from
  a type that is not a demo type or from another team. With more than one demo type the picker groups by type.
- **Plan a Demo**: the Demo Subtype field shows when the team offers any and is then required, the same as on Log
  Activity. The requirement is the form's; the route only refuses an id the team does not offer
  (`errors.demos.subtype_not_available`), so demos planned before this still save from other screens. A demo planned
  from an activity starts with that activity's Subtype (`DemoActivityLink.subtypeId`).
- **Pipeline Influenced** (v1.502.0): `DemoSummary.pipeline` is `{ acv, key }` when the demo's activity is on an
  Opportunity (a HubSpot Deal is stored as one) and has an ACV (`activities.acv`); `pipelineOf()` in `routes/demos.ts`.
  The key is a hash of the Opportunity id, so two demos on one Opportunity can be told from two Opportunities while the
  CRM id stays on the activity. Like the activity's hours, a teammate gets it only once the activity is submitted. Demo
  Details shows it, and `demoMetrics().pipelineThisWeek` is the metric card: demos whose meeting fell in this week and
  has ended, not abandoned and not a no-show or rescheduled, each Opportunity once at its highest ACV. Shown in USD
  (`formatDemoAcv()`), the same as the Activities page's ACV figures; there is no display-currency conversion here.
- **Open pipeline and Revenue Impacted** (v1.523.0): `DemoPipeline` also has `stage` (`open` | `won` | `lost`) and
  `closeDate`, from the activity's `crm_is_closed` / `crm_is_won` / `crm_opp_close_date` snapshot and its Sales Stage,
  classified by `stageOutcomeOf()` (`src/shared/stageOutcomes.ts`, v1.575+): Admin → Sales Stages can mark a stage
  Cancelled or Duplicate, and such a deal has no `pipeline` at all. Pipeline Influenced counts `open` only.
  `demoMetrics().impactedThisMonth` is the Impacted ACV card (`lostThisMonth` is its Lost line): Opportunities that are `won` with a close date in the
  reader's current calendar month and a demo held at any time (same held rule as above), each once at its highest ACV.
  As fresh as the snapshot refresh; the client counts only the demos the list returns (`DEMO_LIST_MAX`).
- **A linked activity's Subtype wins** (v1.502.0): when the demo's activity has a Subtype, every read shows that one
  (`DemoSummary.subtypeFromActivity`), so a Subtype set or changed on the activity shows on the demo, including demos
  planned before v1.501.0. The form then shows the field locked ("change it on the activity"). Like everything taken
  from the activity, a teammate gets it only once the activity is submitted; until then they see the demo's own.
- **A Subtype deleted or no longer offered** keeps its name on the demo. The form lists it as "(no longer offered)" and
  does not send it unless another is picked; the route also keeps the name when the same id is sent again.
- **Templates**: saving a template keeps the picked Subtype's name; applying one picks the team's Subtype of that name
  (`demoTemplateChoices()`, any case) and leaves the form's own when the team has none.
- **Where it shows**: the Overview tab's first card is titled Demo Details (closed-caption icon) and lists the Subtype
  with the monitor-play icon; the team board's cards and its drawer show it too, and so do the Group By list's cards (left of the time). A teammate reads it like the rest of
  the demo.
- **Demo Data**: sample demos planned from an activity take that activity's Subtype, the others take turns over the
  Demo type's Subtypes.

Phase 3 is complete with this.

### Who is on the call, by name (v1.508.0)

From Eric's review. A demo's call has two sides (`src/shared/demoPeople.ts`):

- **Customer side**: the roles picked on Plan a Demo (`demos.roles`, the titles), each with the names typed for it
  (`demos.customer_people`, `{ name, role }`). A name is kept only for a role the demo lists, so taking a role off the
  demo drops its names. The Overview lists both sides the same way, one row per person with a role pill; one icon button at the top right of the card (v1.509.1) switches both sides between titles only and titles with names.
  (`DemoPeopleCard.tsx`; the choice is a per-reader convenience in localStorage).
- **Internal**: the presenter (the demo's owner), the **Rep**, and anyone the presenter added on the form
  (`demos.internal_people`, name and role). The Rep is not stored on the demo: it is the owner of the Opportunity or Deal
  on the linked activity (`activities.crm_opp_owner_name`, kept by the Salesforce and HubSpot snapshot refresh jobs),
  sent as `DemoCrmContext.repName` under the same rule as the activity's other CRM names (submitted, or the caller's
  own). A demo with no linked activity, or one linked to an Account only, has no Rep.

The page before the clock starts (`DemoGreenRoom.tsx`, facts in `DemoStartFacts.tsx`) shows the meeting length, the Opportunity or Deal, the Account
and the Rep before the clock starts. Names are not part of a Demo Template: a template keeps the roles only.

Not built: picking customer names from the CRM's contacts or from the meeting's attendees.

## Phase 4: running a demo

### The green room and the presenter view's layout (v1.636.0)

- **Green room** (`DemoGreenRoom.tsx`): what Start Demo opens. The opening line, the meeting countdown
  (`meetingClock()`, v1.638 below), a warning when the steps are longer than the meeting, the Before You Share checklist
  (ticks are not saved) and where the notes go (`NOTES_PLACES`: page, window, floating; remembered in the browser).
  **Start the Demo** starts the clock and opens that place. A window is opened inside the click and closed again if the
  start is refused.
- **The stage** (`DemoRunStage.tsx`, `demoRunUi.ts`): both screens fill the page. On `isRunPath()` the page header is
  not drawn, the sidebar folds to icons (the person's own choice is not changed and returns on leaving), and
  `PageShell` draws no connection or announcement banner and no pop-up. Only the maintenance banner stays.
- **Demo Walkthrough** (`DemoWalkthrough.tsx`): one box per use case in its own color (`runTones()`, the `run-tone-*`
  values in `index.css`), only the current section open by default or all of them, remembered in the browser. The thin
  bar under the header, the Run timeline and the step's title bar (`.run-step-bar`) use the same colors.
- **The step card** (`DemoRunStep.tsx`): title, step clock and why on one row; Back, Skip and Next stay at the bottom
  while the text scrolls.
- **Tools** (`DemoRunTools.tsx`): `RunEdgeButton` sits in the stage's right margin and shows on hover, focus or a touch
  screen (T opens it too); it turns into the icons (`RunDock`). Pinning folds the icons back. Nothing is pinned the
  first time; pins already saved in a browser are kept. Under 1280px pinned panels sit below the walkthrough; under
  1024px the walkthrough is a step picker and the tools are a row.
- Own Window, Floating Window and the shortcuts are under the header's More button. Everything here is client only.

### What the green room shows (v1.638.0)

- **Top right**: the meeting's date, time and zone with a countdown (`meetingClock()`: days and hours, hours and minutes, a
  ticking clock in the last hour, amber in the last five minutes, then how long ago it started). No meeting time, no block.
- **Above the name**: the Account, the Opportunity or Deal and the customer's people. The record links to the CRM
  (`useCrmRecordHref()`) from `DemoRunView.record`, sent to the presenter only and never for a record deleted in the CRM.
- **The box** (`DemoDealFacts`): the Rep, the type of demo, the ACV and who presents what (`presenterRows()`, partners with a
  pill). The ACV starts hidden on every visit, because the screen may already be shared; the eye shows it.
- **The checklist** comes from Playbooks → Before You Share. The pencil shows only with the `playbooks` page key.

### Rehearsing (v1.637.0)

**Start Rehearsing**, left of Start the Demo in the green room, opens the presenter view on a run that only the page knows
(`src/shared/demoRehearsal.ts`): no route is called, so the demo stays planned, no event goes out and nobody sees it Live.
`canRehearse()` offers it until 30 minutes before the meeting, and always with no meeting time. `Running` gets
`onEndRehearsal`; while it is set, `useRunAutosave()` is off and pause and resume are worked out on the page. Leaving clears the
ticks and the privacy key too. Its own window is `?window=popout&rehearse=1` and says `rehearsing` instead of `here`.

### The presenter view (v1.503.0)

- **The run** is on the demo itself (migration 0202): `run_started_at`, `run_ended_at`, `run_paused_at`,
  `run_paused_seconds`, `run_pause_count` and `run_state` (jsonb). Types and the arithmetic are in
  `src/shared/demoRun.ts`: `DemoRunState` is the step the presenter is on, seconds per step, skipped step ids, a note
  per step and the competitor cards marked as mentioned. The plan is still never stored: the state points at steps by
  id, and `cleanRunState()` bounds whatever was stored or sent.
- **Routes** (`routes/demoRun.ts`, mounted at `/api/demos/:id/run` behind the same switch and page key):
  `GET /` answers `{ run, rescue }` to anyone who can read the demo; `POST /start`, `PATCH /` (saves the state, only
  the fields sent), `POST /pause`, `/resume`, `/end` and `/reset` are the owner's. Start, pause, resume and end are
  safe to repeat. After the end the clock is closed: a `PATCH` then changes only step notes and competitors.
- **Who reads what**: a teammate or leader gets the times, the steps and the competitors; the step notes go only to
  the presenter (`runOf()`). Keep that in any change, and in the wrap-up when it copies notes anywhere.
- **Status**: starting sets `in_progress`, and it stays that until the review gives the demo a disposition (`completed`).
  Taking the disposition back returns a demo that was run to `in_progress`, not `planned`. `demoNeedsReview()`
  (`src/shared/demoBoard.ts`) is true once the run was ended, false while a run is going (even past the meeting's
  end), and otherwise as before (never run, meeting ended). `DemoSummary` carries `runStartedAt` / `runEndedAt` for it;
  the two server callers (`demoStateOnMeetings()`, the activities list) pass them too.
- **Reset** (`POST /reset`) throws the run away and puts the demo back to `planned`, for a run started by mistake. Refused once the demo has a disposition (`errors.demos.run_closed`).
- **The page** is `/demos/:id/run` (`components/demos/DemoRunner.tsx`, hooks in `useDemoRun.ts`), inside the app shell.
  Before the run it asks once (Start the Demo), so opening it never starts the clock by itself. Then: a sticky bar
  with the clock against the minutes planned for the steps not skipped, Pause, the shortcuts and End Demo; the step
  rail; the step (why, say, do, land, check in, the closing question on the last step, the note); and the tools
  (Rescue Me, Objections, Competitors, Discovery). The state is saved a moment after each change and step time every
  30 seconds, so a closed tab loses at most that; opening the page again resumes on the same step. Anyone but the
  owner is sent to the demo, and an ended run to the Review tab.
- **Rescue Me here is the word search** (`rescueScore()`) over the answers `GET /run` sends: the ones for every product
  and the ones linked to one of the demo's products, never one left with no product. No AI call, so it works with the
  AI Assistant off. The AI answer from documentation is phase 5.
- **Where it starts**: Start Demo (or Resume Demo) on the demo's header for its owner, and the Start Demo pill on
  the activity in the hour before the meeting, which now opens the presenter view.
  Since v1.544.0 the header's button follows `demoStartState()` (`DemoStartButton.tsx`): once the demo is over it
  stays in place grayed out (`aria-disabled`, reason on hover): Start Demo when the meeting ended with no run, Demo
  Presented after an ended run, Demo Completed once reviewed; none on an abandoned demo. A new meeting time brings
  Start back. The server's start route still accepts any planned demo with no ended run.
- **The Demos list** (v1.544.0, `DemoSideList.tsx`): each card's status comes from `demoCardStatus()`
  (`src/shared/demoBoard.ts`) and is drawn as a left edge (`demoStatusEdge()`) and a round icon (`DemoStatusIcon`);
  the list shows a pill only for Starts soon, In progress, Needs review and Abandoned (`DemoStatusPill inList`).
  Reviewed and abandoned cards are dimmed until hover, focus or selection and stay clickable.
- **The Run** card on top of the Review tab (`DemoRunSummary.tsx`, `summarizeRun()`): started, time presented, pauses,
  steps shown, skipped and not reached, competitors mentioned, the presenter's step notes, and Reset Run.
- The own window and the floating window came in v1.506.0 and the wrap-up into the activity in v1.507.0 (both below).

### The presenter view in its own window (v1.506.0)

Two choices in the presenter view's More menu (buttons in the header before v1.636.0), for the two ways a demo is shared. Client only: no route, schema or AI change.

- **Own Window** (two or more monitors) opens `/demos/:id/run?window=popout` in a browser window of its own
  (`runPopOutUrl()`, `src/shared/demoRunWindow.ts`). `PageShell` (`App.tsx`) and `pages/Demos.tsx` read
  `isRunPopOut()` and draw the page alone: no sidebar, banners, toasts or page header.
- **One window presents.** Two views saving the same run would overwrite each other, so the windows talk over a
  `BroadcastChannel` named per demo (`useRunChannel()` in `useDemoRun.ts`): the own window says `here` on opening,
  when asked (`who`) and every 2 seconds; the opening page then unmounts its runner and shows "being presented in
  its own window" with Show That Window and Present Here. It presents again, after reading the run again, on
  `closed`, when the window it opened is closed, or after 7 seconds of silence. Present Here sends `takeover`: the own
  window saves and closes. End Demo there sends `ended`; the opening page answers `ack` and shows the review, and the
  window closes (with nobody listening it shows the review itself).
- **Opening it.** A window opened after an `await` is blocked as a pop-up, so the click opens an empty window at
  once and it is sent to the demo when the page has saved its step time (`openOwnWindow(saveFirst)`). A blocked
  pop-up shows `demos.run.popup_blocked`. Closing the own window with its X can lose up to 30 seconds of the current
  step's time (the same as closing the tab); the run's total time is not affected.
- **Floating Window** (one monitor) is Document Picture-in-Picture (`useFloatingWindow()`, `floatingWindowApi()`):
  a small always-on-top window, Chrome and Edge on a computer. Elsewhere the button is disabled and says why.
  `MiniRunner` (step, both clocks, what to say, what to land, the check-in, Back / Pause / Skip / Next, Full View) is
  drawn by the same `Running` component through a portal into that window, so there is one state and nothing to
  sync. The page's stylesheets, theme class and theme variables are copied in when it opens (`copyPageLook()`).
  Its keys are the step keys only (arrows, J, K, S, P). The clock ticks from the floating window's own timer
  (`useStepClock().tick`), because the page behind it may be hidden and a hidden page's timers slow down.
- Not checked outside headless Chromium: that the floating window really stays on top, and the timer throttling
  the tick is there for.

### The wrap-up into the activity (v1.507.0)

The last piece of phase 4. On the Review tab, **Add to the Activity** (`components/demos/DemoWrapupCard.tsx`) is shown
to the demo's owner once the run ended or the review has a disposition (`demoCanWrapUp()`, `src/shared/demoWrapup.ts`).

- **Nothing is written until the owner clicks.** The card has two modes (Eric's decision, 2026-12-02), and both end in
  the same fields, the same preview and the same Add button.
- **Manual.** All seven parts are listed (result, i.e. `demoReviewLine()`: disposition · assessment · sentiment, summary, next step, follow-ups, time presented and steps,
  competitors mentioned, their step notes). Ticking a part opens its field, filled in from the review as last saved and
  the ended run; the owner edits it and the preview follows. A part starts ticked when it has something to say, except
  step notes: today only the presenter reads them, while activity notes are read by the team and go to the CRM with the
  activity. Keep that default. Edits change only the text added to the activity, never the review.
- **From Transcript.** The owner ticks parts and clicks **Fill from Transcript**, which reads the demo's attached
  transcript (v1.583+; with none attached the mode shows Attach instead). `POST /api/demos/:id/wrapup/fill`
  (`services/demos/wrapupFill.ts`) makes **exactly one** `runAi()` call for all ticked fillable fields (summary,
  next step, follow-ups, competitors; `DEMO_WRAPUP_FILL_PARTS`), never one per checkbox and never a chunked
  read: a transcript over one pass (`DEMO_SINGLE_PASS_MAX_CHARS`) is cut and the card says so. The answer
  (`parseWrapupFill()`, bounded) lands in the fields as a draft marked "AI draft" that the owner edits; nothing is
  saved. Time presented and step notes always come from the run. AI feature
  `demo_wrapup` (own switch and routing on the AI Assistant page), under the team's AI switch and monthly limit, and
  refused for the Demo Data team, the same checks as demo coaching (`runBlockedReason()`). `GET /api/demos/:id/wrapup`
  answers whether a fill can run and the linked call count without calling the provider; when it can't, the mode shows
  why and Manual still works. Both routes are owner only and the fill is rate limited (4 a minute per person).
- **The text is built on the client** (`buildWrapupText()`) from the fields, so it is in the owner's language. The
  server takes it as text (3,000 characters at most) and never reads step notes into an activity by itself.
- **Route**: `POST /api/demos/:id/wrapup` (`routes/demoWrapup.ts`), body `{ text, effortHours? }`. Owner only; the
  linked activity must be theirs, not archived and inside the activity's 90-day edit window. `applyWrapupToNotes()`
  replaces the text added last time (`demos.wrapup_text`) where it still stands in the notes, else adds the new text
  at the end, and refuses a result over the 5,000 characters an activity's notes hold (`errors.demos.wrapup_too_long`).
  Both rows change in one transaction; `demos.wrapup_at` is sent as `wrappedUpAt`.
- **Hours** change only when the owner ticks it: the time presented to the quarter hour (`wrapupEffortHours()`).
- **CRM**: a submitted activity linked to a CRM record is set back to pending and queued (`queueCrmActivitySync()`),
  the same path as any other edit, so the new notes and hours reach the CRM. A draft is not sent.
- A demo with no linked activity has nowhere to write; the card says so. Adding to the activity makes no AI call.
- Not checked against a live call recording tenant; the fill route is covered by route tests with the provider mocked.

## Playbooks (v1.504.0)

From Eric's review: demo content should not need Admin, so the people who write it can be given just that.

- **Sidebar.** One link, **Playbooks**, right after Demos (`APP_PAGES`), opens a second-tier menu like Admin's
  (`pages/Playbooks.tsx`, `/playbooks?section=<key>`). The sections and their groups are in `lib/playbookSections.ts`,
  which the page, the header search and Role Management read. The groups are Plan The Demo, Build The Script, In The
  Room and Products (Products and Documentation Sources, v1.562.0). The sidebar entry is not behind the Demos switch:
  with Demos off the page shows the Products section only (`visiblePlaybookGroups()`), since the Log Activity form uses
  products too.
- **Permission.** One Role Management key, `playbooks`, covers every section. App Admins and team `admin` members
  always have it; since v1.535.0 `leader` and `team_admin` are granted it by default (migration 0215), because they approve content. The server check is `hasPlaybooksAccess()`
  (`services/playbooks/access.ts`), used by `requirePlaybooks` on every `/api/playbooks` route. The router is not under
  `adminRouter`, whose blanket gate turns away non-admins.
- **Setup Guide and Demo Readiness** (v1.591.0, polished v1.593.0). Playbooks opens on Start Here → Setup Guide
  (`components/admin/PlaybookSetupGuide.tsx`, rules in `src/shared/playbookSetup.ts`, counts from
  `GET /api/playbooks/setup`, approved rows across the install, no AI call). Steps in order: Admin (Demos on, a demo
  activity type), Required (a published product on a team, Use Case steps), Recommended, Optional and starter content.
  A product is demo ready when `productReadiness()` says so. The guide opens on one product while none is ready
  (`walkthroughProductId()`, `?product=`), else on the whole install; Walk Through switches. Only the section with the
  next step starts open (`currentSetupTier()`), the bar shows `setupPercent()`, and a product still holding up a
  required step is listed with its own icon, linking to its walkthrough. Playbooks → Products shows the same counts
  per product in the Demo Readiness table (`demoContent/DemoReadinessTable.tsx`).
  Since v1.595.0 the Products group comes right after Start Here, and every other Playbooks page opens with a
  "Used in" strip (`demoContent/PlaybookUsedIn.tsx`): the guide's own "used" text and tier for that page's step
  (`PLAYBOOK_SECTION_STEP` in `lib/playbookSections.ts`, `SETUP_STEP_TIER` in `src/shared/playbookSetup.ts`), no fetch,
  hidden with Demos off.
- **Products for the pickers.** `GET /api/playbooks/products` answers every product's id, name, demo status and active
  flag (demo content is app-wide, not per team).
- **Products** (v1.562.0, moved from Admin → Workplace): `pages/Playbooks.tsx` renders `ProductsConfig` as the
  `products` section. Its routes are `routes/playbooks/products.ts` (`GET /products/catalog`, `POST /products`,
  `PATCH` and `DELETE /products/:id`) and `routes/playbooks/productsImport.ts`, behind `requirePlaybooks` only, not
  `requireDemosEnabled`. Anyone with the key adds, edits, publishes, deletes and imports products, on any team; the
  Role Management row for `admin.products` is gone. `GET /api/admin/products` stays for Activity Templates.
- **System Demo Templates** can be managed by anyone with the `playbooks` key, as well as App Admins
  (`routes/demoTemplates.ts`, `managesSystem`).
- **Demo Feature** stays in Admin, App Admin only, now in the Integrations group. The per-page `admin.demo_*` Role
  Management keys are gone (the routes were App Admin only, so they never granted anything).
- The screens themselves did not move: `components/admin/Demo*Config.tsx` and `components/admin/demoContent/`, with
  their `admin.demo_*` strings.

## Content approval (v1.535.0)

From Eric: people who are not admins should be able to add content, and it should be clear what has been approved.

- **State.** Every content table has `created_by`, `approved_at` (null = unapproved) and `approved_by`. `approved_at`
  defaults to now, so anything not written by a Playbooks route (old rows, Demo Data, a later import) is approved.
- **Rules** (`src/shared/demoApproval.ts`). Content added by an App Admin, a Team Admin (`team_admin` or `admin` on any
  team) or a Leader starts approved; anyone else's starts unapproved. An unapproved item is edited by its creator or an
  approver, and deleted by its creator, an App Admin or a Team Admin. Approved content keeps the Playbooks rules it had.
- **Server.** `services/playbooks/approval.ts` (`approvalCaller()`, `newContentFor()`, `stamped()` / `stampShaped()`),
  `contentWriteGuard(table, 'edit' | 'delete')` on every PATCH and DELETE `/:id`, and
  `POST /api/playbooks/approval/:kind/:id { approved }` (`routes/playbooks/approval.ts`, audited `demo_content.approve` /
  `.unapprove`). Every item a Playbooks route answers carries `approval` (`ContentApproval`), including what this caller
  may do. A new content table adds the three columns, a kind in `APPROVAL_KINDS` and the guard.
- **Where unapproved content shows.** Only in Playbooks, in a folded **User Created** group per page (per product on the
  product pages), with the creator's name and an Unapproved mark; since v1.536.0 also on Plan a Demo (below). The Demo Library, a demo's
  content, Rescue Me and the prep brief read approved rows only (`isNotNull(approvedAt)`).
- **Order.** A product's ordered list keeps one run of positions; the pages order approved items by hand and send the
  unapproved ids after them on a reorder.

### Outcomes (v1.537.0), Expected Next Steps since v1.579.0

Every screen calls these **Expected Next Steps** since v1.579.0 (Eric, 2026-12-09), to keep them apart from what came of a demo on its Review tab. Only the wording changed; tables, routes and keys keep the `outcome` names.

From Eric: an Outcomes page that follows the other Playbooks pages, and outcomes people add while planning.

- **Two kinds.** The built-in outcomes (`EXPECTED_OUTCOME_KEYS`, wording in the locale files) stay as they were: keys in
  `demos.expected_outcomes`, offered for every product, not editable. **Added outcomes** are rows in `demo_outcomes`,
  for every product or the ones in `demo_outcome_products`, with the approval columns. `DemoOutcome` is the same shape
  as `DemoPain`; offer them with `painsForProducts()`.
- **Playbooks → Outcomes** (`routes/playbooks/demoOutcomes.ts`, `components/admin/DemoOutcomesConfig.tsx`): the
  built-in list read only on top, then the added ones with the Approved / User Created split. Approval kind `outcomes`.
- **On a demo and a template.** `demos.custom_outcomes` and `demo_templates.custom_outcomes` hold `{ id, label }[]`.
  The client sends `customOutcomeIds`; `customOutcomesFor()` (`services/demos/customOutcomes.ts`) stores the current
  wording, keeps the stored wording of an outcome deleted since, and drops ids it does not know. Read the column with
  `cleanCustomOutcomes()`. Anything that lists a demo's expected outcomes appends these labels (Overview, run sheet,
  board, Demo Library template, prep brief, assessment prompt).
- **Plan a Demo** (`plan/PlanOutcomes.tsx`): added outcomes for the picked products under the built-in ones, unapproved
  ones marked, and **Add an Outcome** (`POST /api/demos/content/outcomes`, `DELETE` for an unapproved one; same rules as
  pains). `GET /api/demos/options` sends them as `outcomes` with `approval`.
- **Templates.** `demoTemplateChoices(..., outcomes)` returns `customOutcomeIds`: the template's outcomes still offered
  for the products that remain.

### Adding content from Plan a Demo (v1.536.0)

From Eric: while planning a demo, people add their own discovery questions and pains for the products.

- **Routes** (`routes/demoContentAdd.ts`, `/api/demos/content`, behind the Demos switch and the `demos` page key, not the
  Playbooks key): `POST /discovery-questions` (team, one product, the text and at least two answers) and `POST /pains`
  (team, a label, the picked products). The product must be published and assigned to the team. The row starts approved
  or unapproved by the same rule as on the Playbooks pages. `DELETE` on either removes an **unapproved** row only, for its
  creator, an App Admin or a Team Admin; approved content is managed in Playbooks.
- **What the form is offered.** `GET /api/demos/options` sends every pain and every question of the team's published
  products with `approval`, unapproved ones included. Roles and steps stay approved only.
- **Questions on a demo.** Quick discovery asks the approved questions plus the unapproved ones the owner added
  (`demos.discovery_added`, `planDiscoveryQuestions()`), each marked Unapproved with its creator. **Add a Question**
  (`plan/PlanAddQuestion.tsx`) lists the waiting ones for the picked products and has the form for a new one.
- **Kept text.** A save stores the text of every answered question in `demos.discovery_questions`
  (`discoveryTextSnapshot()`), so an answer still reads, read only, after its question is deleted. A pain was already
  kept as `demos.pain_label`.
- **On a template** *(v1.538.0)*. `demo_templates.discovery_added` holds the same ids, saved from the form by Save as
  Template. `demoTemplateChoices()` returns only those that still exist for a product that remains, so a deleted
  question or one for a dropped product is left out. The Library's template view does not list them.
- The Demo Library, a demo's run sheet, Rescue Me and the prep brief still read approved rows only.

## Phase 5: documentation and AI

### Documentation Sources (v1.509.0)

Playbooks → Products → Documentation Sources. An admin points ImpactIQ at a GitHub repository of product
documentation; its Markdown pages are copied on a schedule and searched by word. **No AI call**: copying is retrieval
and the search is Postgres full-text search.

- **Tables** (migration 0205). `doc_sources`: `location` (`owner/name`), `branch` (blank = default branch),
  `include_paths`, `exclude_patterns` (a page whose path contains one is skipped), `max_pages`, `sync_interval_hours`
  (0 = only on Sync Now), `token_encrypted`, the last copy's status / error code / stats / commit, `page_count`,
  `is_sample`. `doc_source_products` links a source to products when it is not for every product. `doc_pages` is one
  row per Markdown file (`revision` = its git blob sha). `doc_chunks` holds a page's sections; the GIN index
  `doc_chunks_search_idx` is on the same expression `services/docSources/search.ts` searches (headings weigh more than
  body text), so keep the two in step.
- **Copying** (`services/docSources/sync.ts`, `github.ts`, `extract.ts`). The listing uses GitHub's REST API (a few
  calls per copy) and file contents come from raw.githubusercontent.com. Both hosts are fixed in the code and every
  request goes through `safeFetch()`. A file whose blob sha did not change is not downloaded again. A page that fails
  to download keeps its earlier copy and the run ends as `partial`; a page gone from the repository is deleted. A
  source is claimed with a conditional update, so two replicas never copy it at once, and a run with no heartbeat for
  10 minutes reads as `interrupted` (`docSyncState()`). Failures are stored as a code (`DOC_SYNC_ERRORS`) that the page
  words (`admin.doc_sources.sync_error.<code>`), never as English text.
- **Website sources (v1.522.0)** (`doc_sources.kind` = `website`, `services/docSources/website.ts`). The kind is
  chosen when a source is added and never changes; no migration (the column has been there since 0205). `location` is
  an https address (`normalizeWebsiteLocation()`: no plain http, sign-in part, port, IP address or single-label host):
  the site or docs folder that holds the files, or one `.txt` / `.md` file. A copy tries `llms-full.txt` first (one
  request; cut into a page per top-level `# ` heading outside code blocks, a `Source:` / `URL:` line under the heading
  becomes the page's link when it is on the same site), then `llms.txt` (its Markdown links on the same site, each
  fetched once; an HTML answer is retried at the address plus `.md`, or `index.html.md` for a folder). A page is
  recognised as unchanged by a sha256 of its text. Never followed: links to another host (counted in
  `stats.offSite`), plain http, a redirect to another site. Never parsed: HTML. A linked page with no Markdown version
  is counted (`stats.notMarkdown`) and left out, and after 25 such pages in a row with none copied the `.md` address
  is no longer tried. A website keeps no token, branch or folders; Leave Out and the page limit apply to the page
  path. Limits: 25 MB for the index file (`too_large`), 1 MB a page, 4 requests at once. New codes `no_llms_txt` and
  `too_large`; the page words `not_found` / `forbidden` / `rate_limited` / `unreachable` for a site from
  `admin.doc_sources.sync_error_website`. **Never tested against a real site** (the build environment has no outbound
  access to one): tests run against a fake site behind `safeFetch()`.
- **Token.** Only for a private repository. Stored with `encryptToken`, never sent back (the page gets `tokenSet`),
  sent only to the two GitHub hosts. A blank token on save keeps the saved one; `clearToken` removes it.
- **Job** `doc_source_sync` (`JOB_CATEGORY` `playbooks`, 15 minute tick): copies each source whose interval has passed
  since its last copy started. No run row when nothing was due, and nothing happens while Demos is off. A new source
  is copied straight after it is saved; **Sync Now** starts a copy in the background and the page polls until it ends.
- **Search** (`searchDocs(query, { productId, limit })`). Sections holding every word first
  (`websearch_to_tsquery`); when there are none, sections holding any of the words. With a product, only sources for
  that product or for every product; a source left with no product (its products were deleted) is never searched.
  Snippets come from `ts_headline` with matches wrapped in ⟦ ⟧ (`splitDocSnippet()` renders them without HTML).
  `GET /api/playbooks/doc-sources/search` backs the page's **Try a Search**.
- **Routes** `routes/playbooks/docSources.ts` (`requireDemosEnabled` + `requirePlaybooks`): list, create, read,
  update, delete, `POST /:id/sync`, `GET /:id/pages` (the 100 most recent). Audited as `doc_source.create|update|
  delete|sync`.
- **Demo Data** adds two sample sources (`services/demo/docSourceFixtures.ts`): invented pages for the generic demo
  products, marked `is_sample`. They are searchable, can't be edited or copied, and are removed by that flag.
- **Not built yet:** other source kinds (a website, Context7, file upload), and a GitHub tile on App Health.

### Rescue Me from the documentation (v1.510.0)

In the presenter view, **Find** in Rescue Me also searches the copied documentation. **No AI call.**

- `GET /api/demos/:id/run` sends `docs: boolean` (`docsAvailable()`): an enabled source with at least one page covers
  one of the demo's products or every product. Rescue Me shows its search box when there are saved answers or `docs`.
- `GET /api/demos/:id/run/docs?q=` (`routes/demoRun.ts`): `searchDocs(q, { productIds })` over the demo's products, at
  most `DEMO_RUN_DOC_HITS` (4) passages. Anyone who can read the demo may ask; 40 requests a minute per person. It is
  called once per click of Find, never while typing.
- `searchDocs()` takes `productIds` for several products at once (`sourceScope()` in `services/docSources/search.ts`);
  an empty list leaves only the sources for every product.
- The panel lists saved answers first, then **From the documentation**: heading, the passage with matched words marked
  (`splitDocSnippet()`), the page and source names and a link that opens the page in a new tab.
- The same search is in the Demo Library since v1.512.0 (below).

### Ask AI in Rescue Me (v1.511.0)

After **Find**, the presenter can click **Ask AI** for a short answer to say out loud. This is the only AI call in the
presenter view.

- **One call per click, never on its own.** `POST /api/demos/:id/run/ask { q }` (`routes/demoRun.ts`,
  `services/demos/rescueAsk.ts`) makes exactly one `runAi()` call (AI feature `demo_rescue`, low effort). Find itself
  still makes none. Six requests a minute per person.
- **What it reads:** the search is run again on the server, so the AI only gets what Find shows for the demo's
  products: the best `DEMO_RUN_ASK_ANSWERS` (3) saved answers (`rescueScore()`) and up to `DEMO_RUN_DOC_HITS` (4)
  documentation sections (`searchDocPassages()`, each cut to `DEMO_RUN_ASK_PASSAGE_CHARS`). With nothing found the
  route answers 409 `errors.demos.ask_nothing` and no call is made.
- **Who:** the demo's owner only. Under the AI Assistant switch and budget, the `demo_rescue` feature switch, and the
  team's AI switch and monthly limit (`runBlockedReason()`); never for the Demo Data team. `GET /run` sends
  `ask: boolean` (`canAskRescue()`, no provider call) and the button is hidden when it is false or Find found nothing.
- **The answer:** `{ answer, covered, sources }` (`parseRescueAsk()`). The prompt allows only what the material says,
  at most four sentences, in the question's language. `covered: false` shows a warning and no sources. Sources are
  the pieces the model said it used: documentation pages link out, saved answers are named.
- **Nothing is stored:** not the question, not the answer. The usage log keeps the usual `ai_requests` row.
- Not tested against a real provider: the tests mock the provider call.

### Documentation search in the Demo Library (v1.512.0)

The library's own search still runs in the browser as you type. The copied documentation is searched on the server,
and only when asked. **No AI call.**

- `GET /api/demos/library` adds `docs: boolean` per product (`productsWithDocs()` in `services/docSources/search.ts`,
  two queries for the whole list, the same rule as `docsAvailable()`).
- `GET /api/demos/library/docs?teamId=&productId=&q=` (`routes/demoLibrary.ts`): `searchDocs()` with at most
  `DEMO_LIBRARY_DOC_HITS` (6) passages. With `productId` it reads that product's sources and the ones for every
  product; without it, all of the team's published products. A draft, retired or other team's product answers 404.
  Same team check as the library, 40 requests a minute per person.
- `demos/LibraryDocs.tsx`: shown under a product's content while a search is typed and the product has `docs`, and in
  place of the empty product pane when the search leaves no product but some product has `docs`. It searches on the
  button or on Enter in the search box, never while typing, and clears when the words or the product change.
- `demos/DocHits.tsx` (`DocHitCard`, `DocSnippet`) draws a passage for both this page and Rescue Me.

### The prep brief (v1.513.0)

On a demo's Overview, **Write Prep Brief** asks the AI Assistant for a short brief: a summary of where things stand
and what the demo has to achieve, what to focus on, what to watch for and questions to ask. **One AI call per click**
(AI feature `demo_brief`), through `runAi()` under the team's AI switch and monthly limit.

- **Routes** (`routes/demoBrief.ts`, mounted at `/api/demos/:id/brief`). `GET` returns `DemoBriefView`
  (`src/shared/demoBrief.ts`): the stored brief and whether a new one can be written, with the reason when not. It
  calls no provider. `POST { language }` writes one (4 a minute per person) and stores it.
- **Owner only.** Anyone else who can read the demo gets `{ visible: false }` and a 403 on `POST`. The brief is
  written from the owner's attached notes, private ones included, so it is never part of `GET /api/demos/:id`.
- **What it reads** (`briefMaterial()` in `services/demos/prepBrief.ts`), all of it already in ImpactIQ: the title,
  time, length and Subtype; the products with their taglines; the pain, the roles with names, the expected outcomes and
  the presenter's notes; the planned steps and the ones cut for time (`buildDemoPlan()`); from the linked activity,
  when it is submitted or the owner's own, the Account, Opportunity, stage, Rep and Project; the last 12 earlier
  activities on that Opportunity or Account (the History tab's read rule: the owner's own, and submitted ones in teams
  they can see), without the subject of a private meeting; the owner's own earlier reviewed demos on those activities
  (disposition, assessment, sentiment, next step, summary; v1.582); up to five attached notes of their own; up to eight of the products' discovery
  questions. No transcript, no CRM, calendar or call-recording request.
- **Stored** in `demos.prep_brief` (jsonb) and `prep_brief_at` (migration 0206), so opening the demo again spends no
  call. Write Again replaces it. Writing a brief does not change `updated_at`. The Rescue Me answer and the wrap-up
  draft are not stored; this is, because it is read several times before a meeting.
- **When it is not offered:** a demo with no products (`no_products`, no call is spent), a demo whose run has ended or
  that is completed or abandoned (`closed`; a brief written before stays readable), and the usual AI reasons (team
  switch off, no provider, budget, the Demo Data team).
- **Language:** the app language the owner is using, sent with the click (`demoBriefLanguage()`).
- **Demo Data** seeds a sample brief on the upcoming sample demos (`DEMO_RECORD_FIXTURES[].brief`). The card labels
  it "Sample brief", never "Written by AI".
- Not tested against a real provider: the tests mock the provider call.

### No writes to CriteriaIQ (v1.518.0)

ImpactIQ only reads CriteriaIQ, with the connection's one Read only key. The CriteriaIQ project request from a demo's
Review tab (v1.514.0) was removed in v1.518.0, with its second key, its routes and its two `demos` columns (migration
0208). Don't add a write to CriteriaIQ without the owner's decision.


## The call transcript (v1.583.0)

One transcript per demo, attached once and read by Coaching and wrap-up's From Transcript.

- **Files**: `src/shared/demoTranscript.ts` (kinds, `demoTranscriptCardShown()`, `demoTranscriptReminder()`,
  `storableTranscript()`), `services/demos/transcript.ts` (`buildDemoTranscriptView()`, `demoTranscriptText()`,
  `keepDemoTranscript()`, `removeDemoTranscript()`), `routes/demoTranscript.ts` (`/api/demos/:id/transcript`),
  `demos/DemoTranscript.tsx` (rail card, attach drawer, card on Coaching).
- **Three ways in.** From the active provider (the calls linked to the demo's activity, offered through the existing
  `/api/gong/activities/:id/suggestions` and link routes, only while the activity is the owner's own and the provider
  is ready), an uploaded `.txt` / `.vtt` / `.srt` file (read in the browser, caption numbers and timings stripped) or
  pasted text. 200 to 200,000 characters (`storableTranscript()`; the server cleans again and never trusts the
  browser's count).
- **Kept vs linked.** An upload or paste is kept in `demo_transcripts` (migration 0234, one row per demo, goes with the
  demo, `kind` upload | paste, file name, `chars`, who and when) with **no time limit**. A provider call is a link
  only: its text is never copied in and is read through the provider's cache whenever a feature needs it. A kept
  transcript wins over linked calls (`demoTranscriptText()`); attaching a call removes a kept one; Remove on linked
  calls unlinks them from the activity.
- **Who sees it.** Owner only (`buildDemoTranscriptView()` answers hidden to anyone else). The text itself is never
  sent back to the browser, only kind, name, size and date. PUT audits `demo.transcript.attach` (kind, chars), DELETE
  `demo.transcript.remove` (destructive).
- **When the card shows.** On the context rail once the run ended or the demo has a disposition; for No-Show or
  Cancelled only while something is attached. With nothing attached after a Completed demo it turns into a reminder.
  Coaching shows the attached card only once something is attached.
- **App Health.** Data & Backups has a `demo_transcripts` line (count, total size, last 30 days, largest, demos with
  linked calls) while Demos is on; it turns into a warning past Demo Feature → **Demo transcripts warning size**
  (`demos_settings.transcriptWarnMb`, default 1024 MB). Backup copies the table like every other one.
- **Demo Data** keeps a fictional uploaded transcript on every second held demo (`sampleTranscriptText()`).

## Call Transcripts (v1.517.0)

Phase 6, first part: the provider switch, and Granola as the second provider.

- **One provider at a time** (`system_settings.transcript_provider`, `services/transcripts/provider.ts`), chosen on
  Admin → Integrations → Call Transcripts (`CallTranscriptsCard.tsx`, App Admin, audited
  `integration.transcripts.provider`). An install that never chose is on Gong. The client reads it from
  `GET /api/gong/provider` (`store/transcriptProvider.ts`) and points `{{transcriptProvider}}` at it.
- **Switching deletes nothing.** The other provider keeps its connection, index rows and cached transcripts; its jobs
  wait (`JOB_NEEDS` `gong` / `granola` mean "connected and active", `isTranscriptProviderLive()`), Gong's webhook
  answers 404, and its calls stop being suggested, searched, linked or fetched. A link already on an activity stays as
  its snapshot, and its transcript is read from the cache only, until the cache period ends.
- **One index for every provider.** Calls of every provider sit in `gong_calls`, links in `activity_gong_calls`, and
  transcripts in `gong_transcript_cache`; the id says whose call it is (`callSourceOf()`, `src/shared/transcriptProvider.ts`):
  numeric for Gong, `demo-gong-` for Demo Data, `granola-<note id>` for Granola. `providerCallScope()` is the SQL form.
  So suggestions, search, auto-linking, the access rule (`canReadTranscript()`), AI Notes, assessments and the demo
  wrap-up needed no second copy. The table names still say gong; renaming them is its own change, like the CRM rename.
- **Granola** (`services/granola/`, `src/shared/granola.ts`, card `GranolaConnectionCard.tsx`): one API key (a
  workspace key is the one to use), tried against Granola before it is saved, stored encrypted. Every call goes through
  `granolaRequest()` (fixed host `public-api.granola.ai`, 4 requests a second, 429 retried, reported to App Health).
  - `granola_note_index` (15 minutes): lists notes changed since the last pass plus one older 30-day slice while the
    first backfill walks back a year (`planIndexWindows()`, shared with Gong), and reads each new or changed note for
    its meeting time and attendees. A note is placed at its calendar event's start, else at the time it was made.
  - `granola_auto_link` (15 minutes): the same pass as Gong's (`autoLinkGongCalls({ provider: 'granola' })`).
  - A transcript is fetched on first open (`fetchGranolaTranscript()`, paged) and cached like Gong's. Granola names
    speakers in the transcript, so the route adds them to the note's people (`granolaSpeakerParties()`).
  - **Limits, from Granola's own rules:** a workspace key reads public notes and notes in spaces with API access on,
    never private ones; API keys need Granola's Business or Enterprise plan; a note is readable only once Granola has
    summarized it; a workspace admin can turn transcripts off for the API (the card's check says so). Matching is by
    email and time: Granola's calendar event id is the calendar's own, which is not always the id Outlook gives
    ImpactIQ, so "same meeting" matches only where the two agree.
- The transcript cache period is still the one on the Gong card (30 days when Gong was never set up).
- **Not tested against a live Granola:** there is no Granola workspace to test with. The client, the index and the
  transcript reader are built from Granola's API documentation and tested with answers written from it.

## Call Transcripts: Microsoft Teams (v1.519.0)

The third provider behind the switch (`services/teams/`, `src/shared/teamsTranscripts.ts`, card `TeamsTranscriptsCard.tsx`).

- **No connection of its own.** Teams is "configured" when the Microsoft integration is. Every Graph request is made
  as one person, with the delegated token they already have for Outlook (`teamsGraphGet()`, fixed host, reported to
  App Health under Microsoft). So a transcript is only reachable for a meeting that person organized or was invited to.
- **Permissions.** `OnlineMeetings.Read` and `OnlineMeetingTranscript.Read.All` (delegated; the second needs a tenant
  admin's consent). `microsoftScopes()` (`services/auth/microsoft.ts`) adds them to a connect only while Teams is the
  active provider, so an install on Gong or Granola never asks for a new consent. People already connected reconnect
  Outlook once. While Teams is active a token refresh leaves the scope out, so Microsoft answers with whatever the
  person consented to and a person who has not reconnected keeps a working calendar.
- **Finding transcripts.** A delegated token has no list of every recorded meeting, so the index starts from the
  calendar ImpactIQ already caches. The calendar sync now keeps a Teams meeting's join link
  (`outlook_events.online_meeting_url`, server only). `teams_transcript_index` (15 minutes,
  `indexTeamsTranscripts()`) takes meetings that ended more than ten minutes and less than two weeks ago, asks Graph
  for the meeting by its join link (`/me/onlineMeetings?$filter=JoinWebUrl eq ...`) and then for its transcripts, and
  keeps looking every two hours for two days (`outlook_events.teams_checked_at`), since Teams publishes a transcript
  late. At most 60 meetings a pass. A person Graph refuses, or whose token says the permission is missing
  (`teamsAccessOf()`), is skipped for the rest of the pass.
- **Never looked up:** all-day, cancelled and declined events, and any meeting marked Private or Confidential.
- **The index row.** One `gong_calls` row per transcript, id `teams-<hash of meeting id and transcript id>`. The Graph
  ids, the people whose connection can read it and their calendar event ids are in `gong_calls.source_ref` (new,
  migration 0209, server only). A recurring meeting is one online meeting, so only transcripts that started within 30
  minutes of this occurrence are taken (`transcriptsOfOccurrence()`). Title, times and attendees come from the
  calendar event.
- **Linking.** The lookup knows which calendar event it came from, so with Link calls automatically on it links the
  transcript straight to the activity logged from that event (`link_method` `calendar_event`), and never puts back a
  link someone removed (`gong_link_dismissals`). There is no separate auto-link job. Opening the Transcripts tab on an
  activity whose meeting has no transcript yet looks that one meeting up right away (`checkActivityMeetingNow()`, at
  most every five minutes), so nobody waits for the next pass.
- **Reading.** `fetchTeamsTranscript()` gets the WebVTT text (`.../transcripts/{id}/content?$format=text/vtt`) through
  any person in `source_ref.userIds` who still has a working connection, turns it into speaker runs (`parseTeamsVtt()`)
  and caches it like every other provider's. Speakers are matched to attendees by name. Who may read it is still
  `canReadTranscript()`.
- **Limits.** Transcription has to be on in the meeting. Only meetings on a connected person's calendar are found, so
  an ad hoc call with no calendar event is not. Channel meetings and meetings organized in another tenant may be
  refused by Graph. There is no link back to the recording in Teams.
- **Not tested against a live tenant:** there is no Microsoft 365 tenant with Teams transcripts to test with. The Graph
  calls are built from Microsoft's documentation and tested with answers written from it. The two things most likely
  to differ in a real tenant: whether an invited attendee (not only the organizer) can list a meeting's transcripts
  with a delegated token, and whether a refresh without a scope keeps the two new permissions.

## Call Transcripts: Kaia (v1.521.0)

The fourth provider behind the switch (`services/kaia/`, `src/shared/kaia.ts`, card `KaiaConnectionCard.tsx`). Eric
decided 2026-12-03 to build it from Kaia's Daily Export, since Kaia has no API to read a recording with.

- **What is read.** The Daily Export writes one zip per recording, once a day, into storage the customer owns. Each
  zip holds the transcript as text, the recording, and a JSON file about the meeting. ImpactIQ reads the storage, never
  Kaia, and only ever reads (list the folder, read a byte range). A meeting is therefore a day behind.
- **Storage** (`storage.ts`): an AWS S3 bucket (access key, requests signed with Signature Version 4 in
  `signS3Get()`, no AWS SDK) or an Azure Blob Storage container (SAS token). The host is built from the bucket and
  region or the account name, each held to the service's own naming rules (`parseKaiaStorage()`), and every request
  goes through `safeFetch()`, so a redirect is never followed. The secret is tried with a listing before it is saved
  and stored encrypted. Calls are reported to App Health as `kaia`. **SFTP is not read.**
- **Only the small files.** `zip.ts` reads a zip's directory from the end of the file and then single files, with
  ranged requests (zip64 too). The recording inside the zip is never downloaded; a read that would return the whole
  object (a 200 instead of a 206) is refused.
- **Index** (`recordings.ts`, `kaia_export_index`, hourly): lists the export folder (at most 100 pages), and for each
  zip not yet indexed, newest first and at most 100 a pass, reads the meeting JSON into a `gong_calls` row with id
  `kaia-<hash of the zip's path>`; the path and size are in `gong_calls.source_ref`. A zip that can't be read is
  remembered (`kaia_export_index_state.skipped`) and not tried again. Rows older than the one-year lookback are culled.
- **Linking** (`kaia_auto_link`, hourly, `runKaiaAutoLink()` in `connection.ts`): the shared pass. Kaia gives no
  calendar event id, so a link is by people and time only.
- **Reading.** `fetchKaiaTranscript()` reads the `.txt` out of the zip on first open, turns it into speaker runs
  (`parseKaiaTranscript()`) and caches it like every provider's. Who may read it is still `canReadTranscript()`: the
  export folder holds every recording, so ImpactIQ is the gate.
- **Not tested against a real export.** The zip's name (`KAIA-<time>+<instance id>.zip`), the JSON's field names and
  the transcript's line format (`00:00:06 - (2)Name:` then the words) come from Kaia's documentation. The readers
  accept snake_case or camelCase and fall back to the zip's name and then its modified time for the meeting time.
  Check the first real export: a zip with no people in its JSON is readable only by App Admins and can't auto-link.

## Phase 7: Demos dashboard (v1.525.0)

- **Where**: Dashboard → Demos (`components/leader/DemosDashboard.tsx`, tab key `demos` in its own group in
  `lib/dashboardTabs.ts`, hidden while Demos is off through `DEMO_TABS`). Role Management key `dashboard.demos`
  (migration 0210: leader and team_admin yes, contributor no).
- **Route**: `GET /api/dashboards/demos` (`routes/dashboards/demos.ts`), behind `requireDemosEnabled` and
  `requireDashboardAccess('demos')`. It reads the `demos` table for the teams in scope: a demo is placed by
  `coalesce(run_started_at, scheduled_start)` inside the dashboard's window, and the Team member and Products chips
  narrow it. No AI, CRM or calendar call.
- **Roll-up** (`src/shared/demoDashboard.ts`, `summarizeDemoDashboard()`): totals (demos, held, upcoming, needs
  review, reviewed, from a template, minutes presented with the average and the average planned length), dispositions,
  assessment and sentiment categories (v1.582), products, Subtypes, weeks (UTC Monday). "Held" is a reviewed demo
  that was Completed, or an unreviewed one whose run ended.
  "Needs review" is `demoNeedsReview()`, the same rule as the Demos page.
- **Who sees people**: `people` is sent only for the teams the caller leads (`demosAccess().leads`), else it is `null`
  and the screen says so. The leader's overall score follows the Coaching tab's rule (`leadsAssessmentTeam()`) and is
  never sent for a demo of the caller's own. Keep both rules in any change. The screen says it is not a performance
  review.
- **Not built**: a compare period, a drill-in from a row to the demos behind it, and scores by rubric criterion.
- **Demo Outcomes** (v1.596.0): Dashboard → Demos → Demo Outcomes (`components/leader/DemoOutcomes.tsx`, tab
  `demoOutcomes` in `DEMO_TABS`, grant `dashboard.demoOutcomes`, migration 0238). `GET /api/dashboards/demo-outcomes`
  (`routes/dashboards/demoOutcomes.ts`, roll-up in `src/shared/demoOutcomes.ts`) takes the held demos (`demoWasHeld()`)
  of the scope in the window and rolls them up by deal: a deal is read once, at its most recent demo, whose Technical
  Assessment category and Next Step become the deal's. The Opportunity comes from the demo's activity when the caller
  may read it (submitted, or their own), else from the demo's own snapshot; someone else's draft is never read and that
  demo counts as held with no deal. Open / Won / Lost is `stageOutcomeOf()` over the activity's nightly snapshot, or the
  pipeline snapshot (`crm_opportunity_coverage`) when that already has the deal closed or the demo has no activity;
  Cancelled and Duplicate deals are in no figure. "POx requested, Project started" counts deals whose latest demo
  picked the base next step `eval_requested` and that have a submitted activity linking a Project dated on or after
  that demo. Team level only: no person is named, and the record id never leaves the server. No AI, CRM or calendar
  call. The page carries a note that a demo on a deal already likely to close looks like a demo that worked.
- **Demo Follow-Through** (v1.598.0): Dashboard → Demos → Demo Follow-Through (`components/leader/DemoFollowThrough.tsx`,
  tab `demoFollowThrough` in `DEMO_TABS`, grant `dashboard.demoFollowThrough`, migration 0239).
  `GET /api/dashboards/demo-follow-through` (`routes/dashboards/demoFollowThrough.ts`, rules in
  `src/shared/demoFollowThrough.ts`) lists what is still open after the scope's demos of the last 365 days
  (`FOLLOW_THROUGH_LOOKBACK_DAYS`; abandoned demos left out): a follow-up not ticked off, a demo over with no review
  (`demoNeedsReview()`), and a held demo with nothing attached (`demoTranscriptReminder()`; a kept file or paste, or a
  call linked to the presenter's own activity, counts as attached). No date range: an item is open now or it is not.
  The route sends items; the page works out overdue / due within 7 days against the reader's own day
  (`followThroughStatus()`). A row names the presenter only for a leader of the demo's team and for the presenter, and
  a missing transcript is told only to those two (the transcript card is the presenter's own). Read only: each row
  links to the demo, where only its presenter can act. No AI, CRM, calendar or transcript provider call.
- **Playbook Usage** (v1.599.0): Dashboard → Demos → Playbook Usage (`components/leader/PlaybookUsage.tsx`, tab
  `playbookUsage` in `DEMO_TABS`, grant `dashboard.playbookUsage`, migration 0240). `GET /api/dashboards/playbook-usage`
  (`routes/dashboards/playbookUsage.ts`, roll-up in `src/shared/playbookUsage.ts`) reads the scope's demos in the
  window (abandoned ones left out): each demo's script (`cleanDemoScript()`) for "Scripted", and each finished run's
  `run_state` (`cleanRunState()`: `stepSeconds`, `skippedStepIds`, `competitorIds`) for the rest. The plan is never
  stored, so a step counts for a run only when the run touched it: shown (time on it, not skipped) or skipped. A step
  runs long when it averages `PLAYBOOK_LONG_RATIO` (1.5) times its `duration_minutes` over at least
  `PLAYBOOK_LONG_MIN_RUNS` (2) showings. Use cases listed: the approved ones of the products the scope's teams are on
  (`product_teams`, narrowed by the Products filter) plus the All products ones, so unused content shows as zeros.
  Competitors are grouped by name across cards. Content level only: no person, demo or step note is sent. No AI, CRM
  or calendar call. Rescue Me searches are not stored, so "questions with no answer" is not on it.
- **Product Fit and Revenue** (v1.600.0, Dashboard → Products, not a Demos tab: it shows with Demos off) reads held
  demos for its Demos Held, Fit, Gap and Top Competitor columns (`routes/dashboards/productFit.ts`): the review's
  Technical Assessment category and the run's flagged competitor cards, each demo counted under every product it
  showed. With Demos off the route sends `demos: false` and the page drops those columns.
- **Orphaned Demos** (v1.545.0): Dashboard → Demos → Orphaned Demos (`components/leader/DemosOrphaned.tsx`, tab
  `demosOrphaned` in `DEMO_TABS`, grant `dashboard.demosOrphaned`, migration 0223). `GET /api/dashboards/demos-orphaned`
  lists the scope's demos whose activity was deleted and not replaced (`activity_deleted_at`, no activity), or whose record
  is flagged deleted: the activity's `crm_what_deleted` when the activity has a record, else the demo's own
  `crm_what_deleted`. Reasons come from `demoOrphanReasons()` (`src/shared/demoOrphans.ts`). Someone else's draft activity
  is never read; the deleted activity's title goes to the demo's owner only, a record id to nobody. No date window and no
  AI, CRM or calendar call. The demo flag is set by the nightly Salesforce `detect_disconnected_links` and HubSpot link
  health jobs, which add `demoSnapshotWhatLinks()` to their What batches and write through `writeDemoWhatFlags()` only
  after a successful check (`services/demos/crmLinkHealth.ts`); a HubSpot merge moves the snapshot with
  `repointDemoWhat()`.
- **Account behind the Opportunity** (v1.549.0, migration 0226): a demo whose record is an Opportunity (HubSpot Deal) also
  shows `account_deleted` when that Opportunity's Account (Company) was deleted. The Account is the linked activity's
  `crm_account_id`, else the demo's own `demos.crm_account_id` (kept from the form's pick, a suggested meeting, or a
  deleted activity, `DemoCrmLink.accountId`, owner only like the record id). The same two jobs check those ids as
  Accounts (`demoAccountIds()`) and write `demos.crm_account_deleted` through `writeDemoAccountFlags()`; a HubSpot Company
  merge moves it with `repointDemoAccount()`. Picking another record or linking an activity clears the flags until the
  next check. The KPI "Opportunity or Account Deleted" counts both reasons.

## Phase 7: demo event webhooks (v1.529.0)

- **Events** (`src/shared/eventWebhooks.ts`, contract in `docs/event-webhooks.md`): `demo.planned` (`POST /api/demos`),
  `demo.started` (`POST /:id/run/start`, only when a run really starts) and `demo.reviewed` (`PATCH /:id/review`, only
  when the disposition, assessment or sentiment is set or changed). Raised with `emitDemoEvent()` (`services/webhooks/events.ts`), which only queues
  delivery rows and never throws. Scope: the demo's team and its presenter.
- **Payload** (`demoEventData()`): the demo's id, title, status, times, Subtype, template name, products, disposition and the
  assessment and sentiment categories (v1.582), and link; presenter; team; and the Opportunity / Account of the linked activity once that activity is submitted. Never
  notes, review text, follow-ups, people on the call, the prep brief, step notes or scores. The title is `null` when the
  linked activity is a private meeting or the picked Outlook meeting is Private / Confidential. Keep that list in any
  change.
- **Admin form**: the three events are offered only while Demos is on (`DEMO_EVENT_TYPES`), or when a webhook already
  has one ticked. Demo Data's sample demos are inserted directly and raise nothing.
- **Not built**: `demo.ended`, `demo.deleted`, and an event for a leader's score.

## Phase 8: the privacy key (v1.530.0)

- **What it is** (`demos/DemoRunner.tsx`, `PrivacyScreen`): **H**, **Esc** or the crossed-out eye in the presenter view's
  header covers the whole window (sidebar, banners and toasts included, `fixed inset-0 z-[100]`) with a blank screen
  that names nothing about the demo. The floating window shows the same cover, since it is a portal from the same
  component. **H**, **Esc** or Show brings it back.
- **Keys**: Esc hides from anywhere, a field being typed in included; H only outside one. The field in focus is
  blurred on hide, so nothing is typed behind the cover. While hidden, every other key is ignored: nothing changes on a
  screen the presenter can't see. The shortcuts dialog keeps Esc for itself.
- **State**: client only, in `sessionStorage` per demo (`impactiq.demoRun.hidden.<id>`), so a reload stays hidden. No
  route, no column, no migration. The clock and the autosave carry on; this is not Pause.
- **Limit**: it covers ImpactIQ's own windows, not the rest of the screen, and says so in How to Use.
- **Not built**: phone companion, offline queue.

## Plan a Demo redesign (v1.531.0)

Eric's option D2 (design canvas in the project's Demos thread). The form (`components/demos/DemoPlanForm.tsx`) is built
from `components/demos/plan/`:

- **Layout.** A deal bar (`PlanDealBar`) on top, the numbered steps (`PlanStepper`) in four phases (Set up: Meeting,
  Products; Audience: Who is on the call, Presenters (v1.534, moved here in v1.537.2); Shape the demo: Quick discovery (moved here in v1.537.2), Pain and outcome; Deliver The Demo (v1.570.0): Script, Notes (moved here in v1.573.0)), then three columns:
  the activity the demo is planned from (`PlanActivityPanel`) with the template bar, the phases with their step cards,
  and Demo focus plus Ready to save (`PlanFocus`, `PlanReady`). The run timeline (`PlanTimeline`) is at the bottom.
- **Collapse and expand** follow `admin/FormSection.tsx` (chevron, summary while closed, status pill, dashed line);
  `planUi.tsx` holds `PlanPhase`, `PlanCard`, `StepDot`, the Expand all / Collapse all toolbar and `usePlanOpen()`, which
  starts everything closed and remembers what is open in the browser (`impactiq.demoPlan.open`), never on the server.
- **A step's tick** means its required fields are filled: Meeting (who it is for, the Subtype where the team has them,
  a valid length), Products (at least one), Who is on the call (every customer person has a role). Clicking a number
  opens its phase and card and scrolls there.
- **The timeline** is `buildDemoPlan()` on the client: the minutes kept for discovery, every step as wide as its
  minutes, steps cut for time striped. The card opened last lights up the part it shapes (`timelinePartsFor()`,
  `src/shared/demoPlanPage.ts`); nothing links answers to single steps.
- **Deal bar.** From an activity, `GET /api/demos/activity/:id` sends `details.crm` with the activity's
  `sales_stage` / `forecast_category` / amount / close date (refreshed nightly for either CRM). A demo with no activity
  can pick a record with the same `SfSearch` as Log Activity; the pick is kept on the demo as a snapshot
  (`demos.crm_*`, migration 0213), not refreshed, and its id is sent to the owner only (`DemoSummary.crmLink`).
  `DemoSummary.crm` carries `source: 'activity' | 'demo'`. A demo of an activity never keeps a record of its own.
- **Who is on the call** starts from the demo's people, then everyone else on the activity's invite
  (`planPeopleRows()`), split by the Outlook internal domains (or the caller's own domain when none are set). A customer
  gets one of the team's roles or a typed one (Other). Saved people may carry an email (`DemoPerson.email`).
- **People added on the form** go on the linked activity's `attendees` with `addedInImpactIQ: true`
  (`withAddedAttendees()`). Outlook write-back skips them (`buildEventInput()`), and an activity edit keeps the flag
  (`keepAddedFlags()`), so they are never invited and never emailed. The CRM write-back still sees them like any
  attendee.
- **Quick discovery** is DemoIQ's: the picked products' questions (`GET /api/demos/options` sends `discovery`), one open
  at a time, an answer showing "So:" and opening the next. Answers are `demos.discovery_answers` (question id → option
  label, `cleanDiscoveryAnswers()`); only answers to the picked products' questions are saved. No AI call.

- Opened from a meeting suggested on the Activities page, the left column shows that meeting's card (type, owner, invitees sorted by `options.internalDomains`) and its suggested record starts picked; Stage, Forecast, Amount and Close come from `GET /api/demos/crm-snapshot` (the newest activity on that record the caller may read: their own, or submitted in a team they see; no CRM call). The card is handed over in router state and re-checked by `readMeetingContext()`. A blank Plan a Demo shows a short "Nothing clicked yet" card instead.
- The clicked card looks like an Activities card: `TimeRail`, type-color tint and a 3px left bar, dashed until the activity is submitted (a suggested meeting is always dashed), solid after.
- Run timeline marks (`discoveryStepFlags()`): ★ on a step whose title shares a word of 5+ letters with the picked answer's impact text, ? on a step an unanswered question of the same product could change, X on a step cut for time. Opening Quick discovery lights the marked steps. Plain word matching, no AI call.
- Back is an icon at the start of the deal bar. From the Activities page it returns to that week (`returnTo`, checked by `readPlanReturnTo()`: Activities paths only); else to the demo or Demos. The deal bar always shows. With nothing linked and no activity, its company and deal slots are "Pick a company" / "Pick a deal" buttons (the Log Activity search, opened on Accounts or Opportunities) and Stage, Forecast, Amount and Close read "—". From an activity with no record they read "—": link the record on the activity.
- Demo Data: customer meetings carry the suggested record (`suggestedCrmColumns()`), and upcoming sample demos keep an open Opportunity's snapshot (`demoRecordDeals()`).
- **Phase colors** (v1.612.0): each phase has its own color on the stepper and the Plan steps cards. The phase being worked in is full color, finished ones fade, ones not started have a dashed outline (`phaseTone()`, `planUi.tsx`). Each theme picks a set (Bright, Ocean, Sunset or Match the theme) on Admin → Appearance → Theming (`src/shared/demoPhaseColors.ts`, `app_themes.colors.demoPhaseColors`).

### Company, deal and meeting (v1.576.0, enforced on the server since v1.578.0)

- A new plan opens step 1 only; a saved demo opens its first unfinished step.
- Company and deal are required, with **No deal yet** for a company with no deal. The demo keeps a CRM pick as its
  record snapshot, or typed names (`demos.title` = company, `demos.deal_name`, `demos.no_deal`), read for display
  through `typedDemoDeal()`. "Who is this for?" is gone.
- With a CRM connected (`isDemoCrmConnected()`) the company is always a CRM record (an Account at least, then an
  Opportunity or No deal yet) and the form has no typing mode; typed names are only for installs with no CRM.
- `demoHasDeal()` is checked on POST, PATCH and PUT `/:id/activity`: the linked activity's Opportunity, else the
  demo's own, a typed deal name or No deal yet; otherwise `errors.demos.company_record_required` or the deal error.
  PATCH takes `activityId` so linking an activity and saving happen in one request, checked against that activity.
- The Outlook meeting list (`PlanMeetingPicker`, `GET /api/demos/meetings`) shows every meeting for the next two weeks
  with its activity type; only demo-type meetings can be picked, and a pick fills the activity card.
- **New activity** opens `ActivityForm` with `deferSave`: the activity is saved first inside the demo save and
  deleted again if the demo save fails.
- Demo Data names every sample demo's deal, with No deal yet where there is no Opportunity.

### Partners and Presenters (v1.534.0)

- **Who is on the call** has three sections: Customer side, Partners, Our side. Outside invitees are split by
  `outsideDomainSides()`: the domain that carries the company's name (joined name, acronym or a 4+ letter word, after
  dropping words like Inc or Group) is the customer; if none matches, the domain with the most people; on a tie, every
  outside person stays a customer. Other outside domains are partners. "Move to…" moves anyone between the three.
  Partners are `demos.partner_people` (migration 0214, same shape as `internal_people`) and go on the activity flagged
  `addedInImpactIQ`, like our side, so they are never invited or emailed.
- **Editing the activity** (v1.539): the pencil at the top right of the activity card opens the activity's own edit drawer (`PlanActivityEdit`, the Activities page's `ActivityForm`) over Plan a Demo, so the plan stays on screen. A save reads the card again (`GET /api/demos/activity/:id`); what was typed on the form is kept. A suggested meeting has no pencil (it is not an activity yet).
- **A deleted activity** (v1.542): deleting the activity a demo was planned from (its Delete, or Delete on the Outlook
  deleted queue) runs `detachDemosFromActivities()` first. The demo copies the activity's record into its `crm_*` snapshot,
  keeps `deleted_activity_title` (null for a private meeting), `deleted_activity_start` and `activity_deleted_at`, and is
  unlinked. `DeletedActivityCard` shows it on Plan a Demo and the demo page (title to the owner only) with **Link an
  activity**: `GET /api/demos/:id/activity-candidates` (the owner's unarchived activities in the team with no demo, same
  record first) and `PUT /api/demos/:id/activity`. The new activity's record wins; when it has none the demo keeps its
  snapshot. Projects and History read only the linked activity, so they are empty until one is linked.
- **Presenters** is step 4, in Audience after Who is on the call (v1.537.2; it was step 6 of Shape The Demo in v1.534). `demos.presenters` is null until changed: the owner presents
  every product. Once changed it is `{ productId, kind: owner | internal | partner, name }[]`, cleaned on the server
  against the demo's products and people (`cleanPresenters()`); read it through `effectivePresenters()`. The owner starts
  on every product only when on the call (`ownerOnCall()`), and can take themselves off. A product nobody presents gets
  a warning, not a block. Presenters show on the run sheet and as initials on the Run Timeline.
- **Styling**: the deal bar uses `THEME_TINT` with a 3px theme edge on top (`THEME_EDGE_TOP`); the Run Timeline is white
  with the theme outline (`THEME_OUTLINE`) and a 3px edge along the bottom (`THEME_EDGE_BOTTOM`, v1.534.1), from `plan/planUi.tsx`.

## Before You Share (v1.638)

Playbooks → **In The Room → Before You Share** holds the checklist the green room shows before the presenter shares their
screen (`src/shared/demoPrepSteps.ts`, `routes/playbooks/demoPrepSteps.ts`, `services/playbooks/prepSteps.ts`,
`admin/DemoPrepStepsConfig.tsx`):

- Tables `demo_prep_steps` and `demo_prep_step_products` (migration 0255). A step is for every demo or for demos of chosen
  products, and follows the approval rule pains use (kind `prep_steps`).
- Every install starts with three base steps (`BASE_PREP_STEPS`) that have a `key` and no label: show any step through
  `prepStepText()`. Rewording one stores a label; **Use the original text** clears it.
- `checksForDemo()` reads the approved steps for a demo's products. A step whose products were all deleted is for nothing,
  never for every demo. The page's "What Presenters See" card uses the same `checksForProducts()` and `DemoPrepChecks`.
- Ticks are never stored. No AI call.

## After The Demo lists (v1.580)

Playbooks → **After The Demo** holds the lists a demo's review picks from (`src/shared/demoReviewChoices.ts`,
`routes/playbooks/demoReviewChoices.ts`, `admin/DemoReviewChoicesConfig.tsx`):

- **What Came of It**: Technical Assessment (the SE's view of product-to-requirement fit), Technical Sentiment (the
  buyer's reaction) and Next Steps. **Follow-Ups** is its own page. Disposition (Completed, No-Show, Cancelled) is a fixed
  fact and has no list.
- One table, `demo_review_choices`, told apart by `kind` (`assessment | sentiment | next_step | follow_up`), with
  `demo_review_choice_products` for the product scope. Scoped and approved like pains (approval kind `review_choices`).
- Each item has a lucide `icon`, an `icon_color` (hex; null draws it in the theme color) and a `position` (the order
  the Review tab offers it; `PUT /demo-review-choices/order` takes a whole list). Assessment and Sentiment items also
  have a `category` (Counts as: fit / partial / gap / not_fit, positive / neutral / negative / blocked) so the Demos
  dashboard can chart written-in choices; `categoryFits()` checks it on the server.
- Every install starts with the base items (`BASE_REVIEW_CHOICES`, migration 0232). A base item has a `key` and no
  label: its text is `demos.review_choice.<key>` in the clicker's language, and the evaluation request follows
  Terminology (`{{evalTerm}} Requested`). Renaming stores a label; sending `label: null` brings the locale text back.
  A deleted base item stays deleted. `demoReviewChoices.test.ts` keeps the list, the migration and the locales in step.
- Names are meant to be 1 to 3 words; the page counts words but never refuses more.
- Demo Data adds two approved items and two user-created ones (ids in `demo_content_seed.reviewChoiceIds`).
- The Review tab, Reviewed pill and Follow-ups card read these lists since v1.582 (below).

## The review (v1.582)

What came of a demo, per Eric's After The Demo design (2026-12-09). Replaces the five fixed outcomes (`landed_well`,
`mixed`, `did_not_land`, `no_show`, `rescheduled`) and the free-text next step; migration 0233 drops `outcome` and
`next_step` (no conversion: the app is not deployed).

- **Columns** on `demos`: `disposition` (`completed | no_show | cancelled`, `DEMO_DISPOSITIONS`), and `review_assessment`,
  `review_sentiment`, `review_next_step` (jsonb `DemoReviewPick`: `choiceId`, `key`, `label`, `icon`, `iconColor`,
  `category`). A pick is a snapshot of the item, so its wording and icon survive a rename or delete in Playbooks.
  Read it through `cleanReviewPick()`, show it with `reviewPickText()` / `ReviewPickLabel`.
- **Rules (server, `PATCH /:id/review`)**: Assessment and Sentiment are required when the disposition is Completed
  (`errors.demos.review_needs_assessment`) and refused otherwise; a Next Step needs a disposition
  (`errors.demos.review_invalid`). Picks are cleared when the disposition stops being Completed, everything when it is
  cleared. `demo.reviewed` is raised when the disposition, assessment or sentiment changes.
- **Picking** (`GET /:id/review/choices`, owner only, `services/demos/reviewChoices.ts`): approved items plus the
  caller's own, scoped to the demo's products. A pick is `{ choiceId }` or `{ writeIn }`; a write-in reuses a same-named
  item of that kind or adds one for all products, approved only when the caller's role starts content approved
  (audited `demo_review_choice.create`, source `demo_review`). The demo's current pick stays valid after its item is
  gone. Assessment and Sentiment are chips while a list has at most `DEMO_REVIEW_CHIPS_MAX` (5) items, then a dropdown;
  Next Step is always a dropdown (`ReviewChoicePicker.tsx`). Names show a 1-to-3-word counter that never blocks.
- **Follow-ups** keep the `choiceId`, `icon` and `iconColor` of the item they came from (kept after it is deleted).
  The rail's **Follow-ups** card (`DemoFollowUps.tsx`) shows progress and `groupFollowUps()` (Overdue, Upcoming, Done
  folded), ticks and adds; each change saves the follow-ups alone.
- **Reviewed pill** (`DemoReviewedPill`, `demoUi.tsx`): Completed shows the assessment's icon and name and the
  sentiment's icon (both named on hover); No-Show and Cancelled show that disposition. The green left edge is unchanged.
- **"Held"** (`demoWasHeld()`, board and dashboard): a reviewed demo counts only when Completed; an unreviewed one when
  its run ended. The dashboard charts dispositions over all demos and the `category` of Completed demos' assessment and
  sentiment (`other` for a write-in with none); **Strong Fit** = assessment category `fit`.
- **Elsewhere**: the wrap-up's Result line is `demoReviewLine()` and the AI no longer fills it; webhooks and MCP send the
  disposition and the two categories, never the labels; the prep brief reads earlier demos' picks as text.

## Phases still to build
5. **Phase 5:** done with the Website documentation source in v1.522.0 (a site's `llms.txt` / `llms-full.txt`, copied on a schedule into the same search; never a live call during a demo). Not planned unless asked for: Context7, DeepWiki, file upload.
6. **Call Transcripts:** done. The provider switch and Granola shipped in v1.517.0, Microsoft Teams in v1.519.0 and Kaia in v1.521.0 (see the three "Call Transcripts" sections above). Left out on purpose: Kaia exports sent to an SFTP server.
7. **Demos dashboard:** done in v1.525.0 (above). Demo event webhooks: done in v1.529.0 (above). Demo MCP tools: done in v1.556.0 (`demos.list`, `demos.get`, `playbooks.search`, `docs.search`, read-only, `routes/mcpDemos.ts`; docs/mcp.md).
8. **Presenter extras:** the privacy key is done in v1.530.0 (above). Phone companion and offline queue: only if asked for (listed in the README as possible future features).
