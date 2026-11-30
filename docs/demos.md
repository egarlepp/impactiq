# Demos

Demos is guided demo planning and running, built into ImpactIQ: pick a calendar meeting, plan the demo to fit its
length, follow the plan step by step in a presenter view while sharing the product, then wrap up into the activity.
It is being built in phases. This file is the reference for the area; add to it with each phase.

## Rules that hold for every phase

- **One app.** Every install has Demos. An App Admin can turn it off (Admin → Demo Content → Demo Settings), which
  hides every Demos screen and the demo fields on Products and deletes nothing. There is no demo-only install.
- **Check the switch on both sides.** Client: `useDemosEnabled()` (`src/client/store/demos.ts`). Server:
  `isDemosEnabled()` (`src/server/services/demos/settings.ts`). A new Demos route refuses when it is off; a new Demos
  screen or button does not render. The setting is `system_settings.demos_settings` (`src/shared/demos.ts`), cached 30
  seconds and cleared on write and after a restore.
- **Products stay Products.** Demos uses the existing `products` catalog (Admin → Workplace → Products), not a second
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
- **Reviewed.** `PATCH /api/admin/products/:id` with `markDemoReviewed: true` stamps now and the caller
  (`product.demo_reviewed`). Content not reviewed for `DEMO_REVIEW_STALE_DAYS` (180) is flagged on the Products page.
- **The plan builder** (`src/shared/demoPlan.ts`, pure, no I/O): `buildDemoPlan(productIds, steps, meetingMinutes)`.
  One opening and one closing step (from the first product that has one), required steps before optional ones, products
  taking turns, and steps cut to fit the meeting. The meeting length is whatever the calendar meeting is
  (`meetingMinutesBetween()`), not a fixed set; `reserveMinutesFor()` keeps a sixth of it (5 to 30 minutes) for
  discovery and questions. Nothing calls the builder yet; phase 3 does.

## Import products from CriteriaIQ (v1.484.0)

Admin → Products → **Import from CriteriaIQ** (App Admin only, shown once CriteriaIQ is connected) brings in CriteriaIQ's
active solutions and components, so both apps list the same ones. It works whether Demos is on or off.

- **Source.** `listCriteriaIqSolutions()` (`services/criteriaiq/client.ts`) reads `GET /api/v1/solutions` with the same
  `projects:read` key as everything else. A CriteriaIQ from before that endpoint answers 403 or 404, reported as
  `errors.criteriaiq.solutions_unsupported`. Never cached. ImpactIQ never writes to CriteriaIQ.
- **Mapping** (`src/shared/criteriaiqImport.ts`, pure): a solution with components becomes one product per component
  (family = the solution, component = the component, name "Family - Component"); a solution without components becomes
  one product. Each product remembers its source in `products.criteriaiq_ref` (`solution:<id>` or
  `component:<solution id>:<component id>`, unique when set, migration 0189).
- **What an import does** (`routes/admin/productsImport.ts`): *new* adds an active product with demo status Draft and
  no team; *match* (exactly one unlinked product with the same name, or the same family and component) links it and sets
  family and component but keeps its name; *linked* refreshes family and component. An icon is only set on a product
  that has none. Nothing is deleted, and two candidates for one item is treated as no match.
- **Preview then apply.** `GET /api/admin/products/criteriaiq-import` lists every item with its state and changes
  nothing; `POST` with `{ refs }` reads CriteriaIQ again and applies in one transaction (audit
  `product.criteriaiq_import` with the counts). A ref CriteriaIQ no longer lists is skipped and counted.
- **Not imported:** the uploaded solution graphic (its file route needs a different CriteriaIQ key scope) and the
  description (products have no description field yet).

## Phases still to build

2. **Demo Content** (Admin category): demo steps, discovery questions, objections, competitor cards, Rescue Me answers,
   Demo Roles and pains, plus four fictional products of sample content in Demo Data.
3. **Demos page** under Work, Plan a Demo / Start a Demo on demo-type activities (a "This is a demo type" checkbox on
   the activity type, not a name match), the meeting picker, ad hoc demos, the Demo Library under Learn and the run sheet.
4. **Running a demo:** the presenter view for one monitor (floating mini window) and two or more (pop-out window), and
   the wrap-up into the activity.
5. **AI and Documentation Sources:** Rescue Me, the prep brief, CriteriaIQ project requests.
6. **Call Transcripts:** one provider at a time (Gong, Kaia, Granola or Microsoft Teams), switchable.
7. **Demos dashboards** (the per-person table is for leaders only), event webhooks and MCP tools.
8. **Presenter extras:** phone companion, privacy key, offline queue.
