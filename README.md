# ImpactIQ Value Narrative

> **Status:** in production · **License:** [Apache-2.0 with Commons Clause](LICENSE)
> Release notes for each version are in [`src/shared/changelog/`](src/shared/changelog/) (one file per release; [`src/shared/changelog.ts`](src/shared/changelog.ts) holds the earlier releases) and surfaced in-app via the version chip in the sidebar.
> PRD was originally written as a pre-development spec for the MVP; it has since been reconciled against what actually exists. It provides a roadmap to features and work coming related to token constraints. [`/PRD.md`](/PRD.md)

ImpactIQ is a revenue-capacity intelligence platform that connects technical and channel activity to your CRM (Salesforce or HubSpot, with a provider layer ready for more), creating a common view of resource consumption, opportunity coverage, utilization, and future capacity requirements.

Its business case should answer five leadership questions:
1. Where are SE and Channel resources spending their time?
2. Which opportunities, accounts, campaigns, and partners are consuming capacity?
3. Are the right opportunities receiving the right level of technical support?
4. Where will capacity constraints affect future revenue?
5. When should the organization rebalance resources, hire, or change coverage models?

## What it does

**Contributors** (SEs, Channel, Sales) log what they work on — demos, discoveries, evals, and more — linked directly to records in the install's CRM (Salesforce or HubSpot). Activities can be pre-filled from Outlook calendar events, saved as templates for one-click re-use, and imported in bulk from CSV. A hybrid intelligence engine suggests activity types via keyword rules with an AI provider as a fallback, and warns when a source calendar event is all-day, recurring, or multi-day (which would inflate capacity).

**Team Leaders** get read-only dashboards covering capacity, activity mix, account/opportunity burn, revenue (ACV vs SE hours), and a team-of-teams manager rollup.

**Admins** configure the system per team: the CRM (Salesforce, HubSpot, or none), activity types (with color/icon), CRM field mappings, picklist values, keyword rules, nudge rules, capacity groups, products, holiday calendars, hourly cost rates, integrations (Salesforce or HubSpot, Microsoft Graph, Okta, an AI provider, Slack, SMTP). Every admin action is written to an append-only audit log; login history + active sessions across all users are visible in the admin console.

## Screenshots

**Activities**: log the week's work from your calendar, with type suggestions, CRM links and capacity at a glance.

![Activities page with suggested meetings, the Outlook calendar and weekly capacity](docs/screenshots/01-activities.png)

**Presenter view**: run a demo one step at a time, with its Use Case's script on the step, the clock and the walkthrough of every Use Case beside it, and Rescue Me, Objections and other tools that stay out of sight until you need them.

![Presenter view with the Demo Walkthrough, the current step, and the Objections and Rescue Me panels pinned](docs/screenshots/09-presenter-view.png)

**Team Dashboard**: capacity heatmap by person and week, one of 37 leader dashboards. The radar icon above the dashboard list opens What Changed.

![Team Dashboard showing the dashboard list and the capacity heatmap](docs/screenshots/04-team-heatmap.png)

More screenshots (the Dashboard home, AI Assessment Scores, Scheduling, App Health, the Guide, My Notes, a demo's review, the Demo Library, Plan a Demo's script builder, Playbooks → Use Cases and the page Start Demo opens) are in [docs/screenshots/](docs/screenshots/).

## Feature Highlights

### CRM: Salesforce or HubSpot (v1.383+)
- **One CRM per install**, chosen on Setup step 6 or Admin → Integrations → CRM: Salesforce (default), HubSpot, or None. Once activities link to CRM records the install is locked to that CRM (switching to None and back is always allowed), since record ids don't carry across CRMs
- **HubSpot** (v1.389+) connects with one portal-wide service key or private app token (no OAuth, no env vars), runs an access check that lists each capability and the scope that grants it, and matches ImpactIQ users to HubSpot owners by email (overridable in User Management)
- On HubSpot: Deal/Company/Contact search (Leads and Campaigns when the portal has them), hover previews, meeting/task write-back with associations, nightly Deal snapshot refresh, notes push, Support Tickets, HubSpot Projects or custom objects as Projects, link health with automatic merge handling, Relink, attendee suggestions, Attach Rate, Sales Team Alignment, historical import and MCP tools
- **CRM-neutral everywhere** (v1.403+) — every on-screen "Salesforce"/"SF" follows the chosen CRM, CRM Field Mappings has a Salesforce / HubSpot toggle so the other CRM's mappings can be prepared ahead of a switch, and Activity Types extras, Team Management and User Management follow the CRM
- **Built for more CRMs** — all CRM work goes through a `CrmProvider` interface (`src/server/services/crm/`); adding a CRM means a new provider plus a display name, not edits across the app. See [docs/crm.md](docs/crm.md)

### Contributor (My Settings + Activities)
- Weekly activity log with Outlook calendar side-panel
- Auto-suggested activity types (keyword rules, then the AI provider your admin set up, which reads the team's Guide text and can suggest a Subtype too, v1.615+)
- **Draft With AI** (v1.616+) — beside the Event description, a short draft from your own notes and the AI Note items you kept. Private notes are never read, because the description goes to the CRM; nothing is saved until you save the activity
- Meeting warnings: all-day / recurring / multi-day events
- Attendee-based Account/Opportunity (Company/Deal) suggestions via a CRM Contact lookup
- Activity templates + "New from template" quick-log + "Approve with template" one-click
- CSV backlog import (personal)
- Personal API keys for programmatic access
- Active Sessions ("sign out this device" / "sign out all others")
- Two-factor authentication (TOTP) required for password login — backup codes included
- Work-week + working hours; PTO days; holiday calendars
- **My History** (v1.214+) — read-only view of your own pre-ImpactIQ CRM activity (Salesforce Events or HubSpot meetings)
- **Inline CRM record preview** (v1.218+, Projects v1.222+, HubSpot v1.390+) — hover an Opportunity / Account / Project name on a card for current CRM state (stage, forecast, value, close date, owner, Assigned SE). Layers a live read over the local snapshot field-by-field, so it still works before you've connected your CRM
- **Attendee awareness** (v1.240+) — your own Required / Optional status from the Outlook invite shown on unapproved meeting cards and in the Log Activity drawer's Meeting responses summary, plus an All / Optional / Required filter on the day list
- **Tentative meetings** (v1.241+) — a subtle diagonal hatch on cards and calendar blocks when your RSVP is Tentative, tracking the live RSVP rather than freezing at approval
- **"No Match" instead of a guess** (v1.241+) — a meeting no keyword rule matched stays visible and approvable with a white No Match pill, instead of being silently assigned a type nobody configured
- **My Non-Activity Keywords** (v1.243+) — My Settings → Data & Templates. Comma-separated subject text that auto-marks matching meetings Non-Activity in *your* ImpactIQ only. Runs after your team's keyword rules and before the AI classifier
- **Deleted-meeting review** (v1.242+) — if an approved activity's Outlook meeting is deleted, it moves to a "This Week's Deleted Activities (Approved)" section with Keep (stays in ImpactIQ + Salesforce, badged "Not In Outlook") or Delete (removed everywhere, permanently)
- **Approved meetings are categorized in Outlook** (v1.244+) — approving an activity stamps the `ImpactIQ` category on the linked meeting, including meetings someone else organized (merged into your existing categories, never overwriting them). A companion **title sync** (v1.336+) does the same mailbox-local, merge-never-overwrite PATCH for a subject you edit on an existing meeting invite
- **Support Ticket attachment** (v1.337+, HubSpot Tickets v1.394+) — attach multiple CRM support tickets to an activity (any Activity Type an admin turns it on for), searched by default against the activity's linked Account with an Open Search toggle. Read-only link-out, ImpactIQ-only storage — never part of the CRM write-back
- **Marketing "Event Name"** (v1.334+) — optional free-text field on the Marketing activity type ("e.g. Innovate Security Summit, Black Hat"), ImpactIQ-only
- **Required-field markers** (v1.334+) — a red `*` on the Log/Edit Activity drawer's schema-required fields (and Products/Subtype when the picker is actually shown for your team), with Save/Submit blocked and an inline error until they're filled in
- **Activities Disconnected from SF** (v1.344+, HubSpot v1.399+) — a rose badge on any activity whose linked CRM What/Who/Related record has been deleted, detected by a nightly job plus a live check when you open the drawer
- **Pending deleted-Outlook-meeting indicators** (v1.363+) — a red dot on the month heatmap and a red day number on the week Outlook panel flag a day with an activity still awaiting Keep/Delete review, so the exception queue is visible without opening it
- **Markdown help icon** (v1.351+) — every notes field (Notes drawer, Log Activity's inline Notes, My Notes) has a click-to-open cheat-sheet popover showing bold/italic/headings/lists/links/code/blockquotes rendered live through the same Markdown pipeline a saved note uses, plus a tip that a single Enter is enough for a line break
- **In-app "How to Use ImpactIQ" guide** (v1.367+) — a full onboarding manual, opened from Guide in the sidebar or the header's ? button, with its own search and a grouped menu in the order a new user needs it (starting with Your First Day) beside the open section, listing only what each person can open: the weekly workflow, when to use each of the team's activity types, Salesforce linking, nudges/notifications, leader dashboards, admin orientation, My Settings, and an FAQ

### Demos (v1.483+)
Guided demos, built into ImpactIQ. An App Admin turns the feature on or off under Admin → Integrations → Demo Feature; while it is off, nothing about Demos shows. Full write-up in [docs/demos.md](docs/demos.md).
- **Plan a Demo** — pick products, the meeting length, who is on the call (the customer's roles, with names if you have them, and your own side: you, the Rep from your CRM and anyone you add, v1.508+), the pain to focus on and the next steps you expect (Expected Next Steps, v1.579+). The plan is built from each product's demo steps and drops optional steps so it fits the meeting. Start from the Demos page or from the Plan a Demo button on an activity, or a suggested meeting, whose type is marked as a demo type; your own notes from My Notes can be attached. A demo can be put on one of your own Outlook meetings (it takes the meeting's time and length, v1.500+) or added to your calendar as a block that invites nobody. Where the team uses Subtypes, the demo also keeps its Demo Subtype (v1.501+), shown under Demo Details and on the team board
- **Use Cases everywhere** (v1.567+) — the plan on Overview, the run sheet, the Run Timeline and the presenter view group a demo's steps under their Use Case and its goal
- **Script builder** (v1.570+) — Plan a Demo's last phase, Deliver The Demo, holds the Script card: drag the products' approved Use Cases (cards start folded, v1.574+) into your script, reorder them, untick steps, or **Add recommended** for the ones that serve the pain or expected next steps you picked (from links kept in Playbooks, no AI call). The Run Timeline follows every change and a script longer than the meeting shows as over instead of cutting steps. An empty script runs every approved Use Case; a saved one is what the Overview, run sheet, presenter view and prep brief show (v1.571+). Notes from My Notes come after the Script card (v1.573+)
- **Partners and Presenters** (v1.534+) — Plan a Demo sorts outside invitees into the customer and partners (resellers, integrators) by email domain, and a Presenters step assigns our side and partners to each product; you present every product by default when you are on the call
- **Edit the activity from Plan a Demo** (v1.539+) — the pencil on the activity card opens the activity's edit drawer on the same page, so the plan you are filling in stays as it is
- **Company, deal and meeting on Plan a Demo** (v1.576+) — company and deal are required (or "No deal yet"), enforced by the server too (v1.578+): picked from the CRM when one is connected (an Account at least), typed only without a CRM; the Outlook meeting list shows every meeting with its activity type and lets you pick demo-type ones only; **New activity** creates the demo activity in a drawer and saves it together with the demo
- **A deleted activity** (v1.542+) — a demo keeps its Opportunity and Account when its activity is deleted, shows which activity it was, and Link an activity picks another of yours
- **Prep brief** (v1.513+) — on a demo's Overview, where the AI Assistant is on: Write Prep Brief asks for a short brief (where things stand, what to focus on, what to watch for, questions to ask) written from the plan, who is on the call, the linked activity's CRM details, earlier activities and demos with the customer and your attached notes. One AI request per click; the brief is saved on the demo and only its owner sees it
- **Run sheet** — steps (say, do, land, check in), discovery questions, the closing question, likely objections and competitor cards, with jump icons, fold all and a print layout
- **Run a demo** (v1.503+) — Start Demo first opens a full-screen page with your opening line, the meeting countdown, who presents what, your team's checklist before you share your screen (kept in Playbooks > Before You Share, v1.638+) and the choice of where your notes go (this page, their own window, or floating on top; v1.636+). Start Rehearsing, until 30 minutes before the meeting, opens the same view for practice and saves nothing (v1.637+). Then the presenter view: the plan one step at a time with a clock against the time planned, pause, skip, a note per step and keyboard shortcuts. Rescue Me finds a saved answer to a question you were asked and, since v1.510, the matching passages of the documentation copied for the demo's products (word search, no AI call) and, since v1.511 where the AI Assistant is on, Ask AI writes a short answer from them (one AI request per click), with objections, competitor cards and discovery questions beside it. Ending the demo moves it to its review, which shows what the run came to
- **Presenter tools** (v1.568+) — the step card carries its Use Case's Value, Story and Ask (folded), on a dark stage with time left or over; Demo Walkthrough lists the steps in a colored box per Use Case, all open or only the current one; a Tools button that appears when the mouse reaches the right edge (or T) opens Rescue Me, Objections, Competitors, Discovery, Value, Stories and Questions over the step or pins them beside it; the app's header, notices and menu labels stay hidden while you present (v1.636+); a run timeline with a dot per step change and pause, an On the call list, and amber/red frames at 10 and 5 minutes left. Discovery and Stories are numbered rows with Asked / Told ticks (v1.572+). A demo still Live 2 hours after its meeting's end, or paused for more than 6, ends on its own (v1.565+)
- **Demo Templates** (v1.494+) — personal, team (leaders manage) or system (App Admins and people with Playbooks access manage); a template keeps the discovery questions added to the demo (v1.538+); a demo planned from one shows a template icon on its cards
- **Review, History and the Team board** (v1.495+) — a demo needs a review once its meeting has ended: Completed, No-Show or Cancelled, a Technical Assessment and Sentiment for a Completed demo, a next step, a summary and follow-ups, picked from the After The Demo lists or written in (v1.582+); the Reviewed pill shows the assessment and sentiment, and a Follow-ups card tracks what is overdue, upcoming and done; History lists the activities on the same Opportunity; Projects (v1.516+) lists the Projects on that Opportunity and, folded, the earlier ones on its Account, taken from the activities that link a Project and never from the demo; leaders get a board of their teams' demos. Teammates read each other's demos, only the owner changes one
- **Coaching** (v1.497+) — the presenter runs an AI assessment on the call's transcript, on an explicit click and under the AI Assistant's monthly budget. The presenter gets coaching; scores and the leader's own overall score go to leaders only. The transcript is attached once per demo (v1.583+): link the call from your transcript provider (never copied in), or upload or paste it (kept until the demo is deleted, size watched on App Health). From the third coached demo on, **Across Your Demos** (v1.621+) shows what keeps coming up and what got better: the presenter reads themes and tips, never a number, and leaders also read the levels. No AI call
- **Demos dashboard** (v1.525+) — Dashboard → Demos: demos held, waiting for review and how they went (disposition, Technical Assessment and Sentiment, v1.582+) in the date range, by week, product and Subtype; leaders also get a table by person. Not a performance review, and no AI call
- **Demo Outcomes** (v1.596+) — Dashboard → Demos → Demo Outcomes: what the deals behind held demos did next (open, Closed Won, Closed Lost), by the Technical Assessment and Next Step of each deal's latest demo, with Influenced Pipeline and Impacted ACV. Team level only, no AI call
- **Demo Follow-Through** (v1.598+) — Dashboard → Demos → Demo Follow-Through: one list of what is still open after the team's demos (overdue and upcoming follow-ups, demos waiting for their review, held demos with no call transcript), each row linking to the demo. No AI call
- **Playbook Usage** (v1.599+) — Dashboard → Demos → Playbook Usage: how Playbooks content behaved in real demos (use cases scripted and shown, steps skipped or running long against their planned time, competitors raised). About the content, never a person. No AI call
- **Orphaned Demos** (v1.545+) — Dashboard → Demos → Orphaned Demos: demos whose activity was deleted and not replaced, or whose Opportunity, Account, Deal or Company the nightly check found deleted in the CRM, including the Account behind a demo's Opportunity (v1.549+)
- **Demo Library** (v1.499+) — under Learn: every published product's steps, discovery questions, objections, competitor cards and Rescue Me answers, with a search that runs in the browser and, since v1.512, can be carried into the documentation copied for a product (word search, no AI call)
- **Playbooks** (v1.504+, sidebar, after Demos) — the demo content, open to anyone given the Playbooks page in Role Management: Use Cases (v1.547+: a product's demo written goal first, each use case with its goal, value statements, the steps that show it, a story and questions; Demo Steps before; v1.586+: a use case can be for All products and is then told in every demo), Discovery Questions, Objections, Competitor Cards, Rescue Me Answers, Demo Personas (each with goals, context and frustrations; every install starts with 11, v1.540+), Pains and Expected Next Steps (v1.537+, added beside the built-in list; named Outcomes before v1.579) per product, plus Value Statements (business or technology, tied to pains and expected next steps), Stories and Open-Ended Questions (v1.543+) that a demo script draws on. Each item shows who added it and whether it is approved: content added by App Admins, Team Admins and Leaders is approved, anyone else's waits in a collapsed User Created group until one of them approves it. Discovery questions, pains and expected next steps can also be added while planning a demo (v1.536+), under the same rule; a product has a demo status (draft / published / retired) and only published products can be planned. The product catalog itself lives here too, under Playbooks → Products with Documentation Sources (v1.562+; it is the only section shown while Demos is off). Products can be imported from CriteriaIQ
- **Setup Guide** (v1.591+, Playbooks → Start Here) — what to write before a demo can be planned and run, in order (two Admin settings, then the two required steps: a published product on a team and Use Cases with steps, then recommended and optional content), with live counts across the install or walked through one product; only the section with the next step opens, and a bar shows the percentage done (v1.593+). Playbooks → Products (the menu's second group, v1.595+) shows a **Demo Readiness** table per product; every other Playbooks page opens with a **Used in** strip saying where its content shows up in a demo and how the guide counts it
- **Documentation Sources** (v1.509+, Playbooks) — point ImpactIQ at a GitHub repository of product documentation, or (v1.522+) at a website that publishes `llms.txt` / `llms-full.txt`: its Markdown pages are copied on a schedule and searched by word (Postgres full-text search, no AI call). A source is for every product or the ones you pick; a private repository's token is stored encrypted
- **After The Demo** (v1.580+, Playbooks) — the lists a demo's review picks from: What Came of It holds Technical Assessment (Strong Fit, Partial Fit, Gap Identified, Not a Fit), Technical Sentiment (Champion Engaged, Neutral/Passive, Skeptical, Hostile/Blocked) and Next Steps (Deep Dive Demo, the evaluation request in your Terminology, Stalled and more); Follow-Ups holds the follow-up tasks offered after a demo. Each choice has an icon and color, is for every product or chosen ones, and follows the same approval rule; Assessment and Sentiment choices say what they count as for the Demos dashboard
- **Demo access for visitors** (v1.608+, Admin → Demo Data) — a personal, expiring link per person to the demo leader account (off until an App Admin turns it on, v1.610+). An install whose own website keeps a reviewer list can let them in with a signed single-use pass, offered only when the server sets `DEMO_REVIEWER_ACCESS=on` ([docs/reviewer-access.md](docs/reviewer-access.md)). Login History shows who came in; visitors read Playbooks but can't change them, and never use AI. They see most Admin pages view only, with the demo team's data; security pages such as Audit Log, Login History and User Management stay hidden (v1.611+)
- **Sample content** — Demo Data seeds four fictional products with full demos, templates and planned demos
- **Wrap-up into the activity** (v1.507+) — after a demo, Add to the Activity puts a summary into the activity's notes and can set its hours to the time presented. Fill it in by hand (a ticked part opens its field, filled in from your review and the run) or from the call's transcript: tick the fields and one AI read of the demo's attached transcript drafts them for you to edit. Nothing is added until you click.
- **Presenter view in its own window** (v1.506+) — Own Window moves the presenter view to a browser window of its own for a second monitor; Floating Window keeps the current step and the clock in a small always-on-top window for one monitor (Chrome and Edge); a privacy key (H or Esc, v1.530+) covers both with a blank screen at once
- **Call Transcripts** (v1.517+, Admin → Integrations) — one provider at a time, Gong, Granola, Microsoft Teams (v1.519+) or Kaia (v1.521+), switchable without losing anything. Kaia is read from its Daily Export in your own AWS S3 bucket or Azure Blob Storage container (transcripts and meeting details only, a day behind). Teams reads each meeting's transcript through the person's own Outlook connection, after a Microsoft 365 admin grants two meeting permissions. Granola connects with a workspace API key and its meeting notes are matched to activities like Gong calls

**Possible future features (built only on request):**
- **Phone companion** — a phone page paired to a running demo (QR code) that shows the current step, the talk track and the clock, with Next, Back and Rescue Me, so the presenter's notes stay off the shared screen when there is one monitor. Needs live sync between phone and laptop and a secure way to pair the phone
- **Offline queue** — step ticks, notes and timing kept in the browser when the connection drops during a demo and sent when it returns. Rescue Me search and Ask AI would still need the network

### Leader Dashboards (11 groups, 37 dashboards)
- **Capacity**: team heatmap, this-week capacity, capacity trend
- **Activity**: activity breakdown, activity mix, plan vs actual, **activity subtype breakdown** (v1.267+, for teams with Subtypes enabled), **activities disconnected from SF** (v1.344+, every submitted activity whose linked What/Who/Related Salesforce record has been deleted, one row per activity with a link to the last-known record), **activities disconnected from Outlook** (v1.362+, read-only mirror for the other side: an approved activity whose Outlook meeting was deleted, still sitting in the owner's own Keep/Delete queue)
- **Accounts**: account/opportunity burn, concentration, **most expensive** (top-25 by cost of effort — Accounts / Opps / Campaigns / Leads toggle, with Account rollup)
- **Health & Trend**: logging compliance, logging lag, week-over-week delta, **AI assessment scores** (v1.463+, submitted activities only, never the viewer's own), topped by **Skill Gaps** (v1.621+): the team's weakest assessment criteria over scored calls and coached demos, the change on the period before, and the Playbooks content that fits. Team level only, no AI call. **1:1 Prep** (v1.622+) opens from a person's name: what to praise and what to work on from their newest scored calls and demos, for the leaders of their team only
- **Demos** (while Demos is on): demos, demo outcomes, demo follow-through, playbook usage and orphaned demos, described under [Demos](#demos-v1483)
- **Products**: product breakdown, and **Product Fit and Revenue** (v1.600+): per product, SE hours, how its demos were assessed (Fit and Gap share, top competitor) and the deals it was part of (Influenced Pipeline, Impacted ACV, Closed Lost). Team level only, no AI call
- **Revenue**: opportunity ROI (ACV × hours), total cost of engagement (cost per $ of ACV), and **SE Engagement and Win Rate** (v1.602+): deals that closed in the range, split by whether the team logged activity on them before the close: win rate, Impacted ACV and Closed Lost with and without SE, by SE hours and by fiscal quarter. Carries a note that the gap is not proof of cause. Team level only, no AI call
- **Manager**: team-of-teams rollup with 6 colored KPI cards, sales-team breakdown, **user leaderboard** (Total ACV / Closed ACV / Net Deal Margin / Efficiency Ratio), **team activity deep-dive** (v1.245+, single-team 3-tier tree with a subteam/user-first view toggle), **closed lost — needs review** (v1.345+, Closed-Lost/Duplicate Opps that still have ImpactIQ activity, with a one-click Relink action that bulk-moves every activity to the real, live Opportunity and re-queues its Salesforce write-back; **Review With AI**, v1.618+, lists why a deal was lost, the concerns raised and what was left open, every point linked to where the team wrote it), and **1:1 Prep** (v1.628+): one page for a 1:1 with one person, with what to raise first (fixed rules, no AI call), workload against target, open deals, demos and skills. Only for the leaders of that person's team and App Admins
- **Projects**: project-specific costing (cost/hours/ACV by Project, Opportunity, Account, or Team/Subteam) and **won without POC** (v1.268+, live SF read for Closed-Won Opps with no linked Evaluation)
- **Coverage**: attach rate (pipeline coverage by rep, with SE-credit resolution for both User-lookup and picklist-shaped Salesforce fields), and **Pipeline Coverage Gaps** (v1.601+): the open deals of the reps a team covers that have no SE activity or went quiet for 30 days, the ones closing soon, the wait for a first SE activity and the gaps by Sales Stage. No date range, no AI call
- **History** (v1.214+): pre-ImpactIQ Salesforce activity — volume by year, top accounts, account coverage over time. Estimated hours only; excluded from all cost and capacity math
- **Influenced Pipeline vs Impacted ACV** (v1.575+) — Admin → Sales Stages lines up each CRM stage as Pipeline, Closed Won, Closed Lost, Cancelled or Duplicate. Open deals count as Influenced Pipeline, won ones as Impacted ACV and lost ones as Impacted ACV (Closed Lost), kept apart on the weekly ACV tiles, Demos, Team-of-Teams and the User Leaderboard; Opportunity ROI, Cost per ACV and Project Costing show the split with a stage pill per deal (v1.577+). Cancelled and Duplicate deals add no ACV anywhere
- **Global filters on Manager / Revenue / Accounts groups**: Sales Stage + Forecast Category multi-select chips (v1.137+), plus a manual "Refresh from Salesforce" button
- **"What changed" anomaly callouts** (v1.220+) on the Dashboard home, and inside any dashboard from the radar icon at the top of the dashboard list (v1.603+) — burn spikes, over-capacity contributors, people who stopped logging, activity-type swings, unlinked-activity spikes, SF write-back failures. Compares the last completed week against a trailing baseline (deliberately independent of the date filter), capped at a few findings, and stays quiet when history is too thin to judge. App Admins tune the window, the cap and each check's thresholds or turn checks off under Admin → What Changed, and a Team Admin can give their team its own settings (v1.603+). Five more checks (deal gone quiet, drafts piling up, under capacity, demo no-shows and overdue reviews, logging lag), at most six on at once, and per-check ignored activity types (v1.604+). A twelfth, Skill slipped (v1.622+), adds one line when a skill the team is scored on dropped; only people who can see assessment scores get it. **Summarize With AI** (v1.617+) restates one team's findings in a few sentences, each numbered to the finding it came from; it gives no causes, leaves out findings about people and is one saved call per team and week

### Admin
- Team CRUD (hard delete supported for dev/reset)
- Activity types with color + icon
- **CRM** (v1.384+): choose Salesforce, HubSpot or None on Admin → Integrations → CRM; per-CRM connection cards (Salesforce Connected App + admin connection; HubSpot key, access check, owner sync); **CRM features** switches for Campaigns and Leads (v1.381+, also hidden automatically when a HubSpot portal lacks them); **Projects (POC|POV)** source: CRM object, CriteriaIQ, or Off (v1.385+)
- **CRM Field Mappings** (renamed from SF Field Mappings, v1.404+): app field → CRM field per team, with a Salesforce / HubSpot toggle and live HubSpot property pickers; Export / Import as JSON
  - v1.138+: per-mapping **Background refresh (nightly)** and **Refresh only for reports (no writeback)** flags — nightly `refresh_opp_snapshots` job pulls flagged fields from SF and snapshots them onto activity rows for dashboards
- Keyword rules — including **Non-Activity** as a target, so a team rule can auto-exclude recurring meetings (v1.240+); an info banner states what happens to a meeting no rule matches
- Activity types — per-team **Default suggestion** star pill (v1.240+) that drives the "nothing matched" fallback; without one, unmatched meetings stay untyped rather than being guessed at
- Nudge rules (assignable per team, with Slack + Email delivery per rule) — each rule has an admin-editable **Name** (v1.324+) so rules sharing the same trigger type can be told apart in the rule list, Nudge History, and audit logs
- **CRM field mapping Validate & dry run** (v1.219+, HubSpot v1.391+) — static checks (duplicate/dead mappings, read-only flags on fields write-back needs), org describe checks (field exists, createable, type fits, picklist membership), and the real `buildSfRecord()` run against your most recent submitted activity so you see the exact payload a sync would send (a HubSpot meeting/task on HubSpot). Always returns 200 — a CRM outage degrades to static-only rather than blanking the page
- Capacity groups (fixed / self-declared / exception-adjusted / **calendar-derived** — v1.225+, target auto-computed from members' trailing 8-week real meeting load), plus an admin-gated per-group "Meeting Load" figure on leader dashboards
- Cost groups (per-user hourly cost, drives the $ KPIs)
- Products (team-linked, activity-linked)
- Fiscal year + holiday calendars (team-assignable)
- Integrations: Okta OIDC, Salesforce or HubSpot, CriteriaIQ, Microsoft Graph (Outlook calendar, Teams meeting transcripts), AI Assistant (Anthropic, Azure OpenAI, OpenAI, Amazon Bedrock, Microsoft Foundry, Google Gemini, xAI), SMTP/Graph email, Slack per-team bot
- **App Updates** (v1.332+, App Admin) — a self-fetching card checking a pinned GitHub branch for release files the running build doesn't have, with a changed-lines preview. **Scheduled maintenance window** (v1.333+) — the default admin schedules a restart (or fires one ~15s out via **Restart Now**, v1.336+); every signed-in user sees an advance-notice banner that becomes a non-dismissible 30-minute countdown, then the app exits its own process and the container's restart policy brings it back up. Deliberately host-independent and **not** an auto-redeploy — it puts a newer version live only if an admin already staged a rebuilt image out-of-band
- **Themes** (architecture finalized v1.347+) — every color/logo/email-header combination is a real, assignable row (`app_themes`); the app always has ≥1 theme and exactly one Active one, enforced server-side. Any team can be assigned any theme; a team with none inherits the Active one, which is also what an unauthenticated Login page visitor sees. **13 built-in presets** (v1.357+, v1.365+) including a hue-neutral Gray and a Dark X quartet (Purple/Blue/Yellow/Green). A single **unified color picker** (v1.361+) — swatch + hex + gradient popover, plus a screen `EyeDropper` button on supporting browsers — now backs every color field in the app, replacing the last native `<input type="color">` holdouts. Each theme also picks the look of its card title bars (fading grid, solid, soft fade or no bar, v1.614+) and the phase colors on Plan a Demo (v1.612+)
- **Setup wizard** — step 6 chooses the CRM (Salesforce with its Connected App details, HubSpot connected afterwards from Admin → Integrations, or None); shares the same branded gradient + world-map background as Login/ForgotPassword (v1.352+), enforces the same full password-complexity policy on the initial admin account as every other password-write path (v1.353+), and no longer mentions Dokploy by name (v1.352+)
- Role Management: what each role can open, area by area in sidebar order (All / some / None per role, with a page picker), built from the app's own menus; a dot marks any level that differs from a new install's default, with Reset to default per role (v1.566+)
- **Sales Stages** (v1.575+) — how each CRM sales stage counts for ACV: Pipeline, Closed Won, Closed Lost, Cancelled or Duplicate
- **Monitoring** (App Admin): **App Health** (v1.146+: live DB size, per-table row/size/scan stats with missing-index flags, slowest queries, connections, uptime/memory — default section on opening Admin) · Audit Log · Login History · Sync Issues · Sync History (tenant-wide SF write-back attempts) · **Nudge History** (v1.324+: team-scoped like every other Nudge Rules screen — App Admins can still switch to All Teams for the old tenant-wide view — with a History/Dismissals tab switcher and a 4-KPI row: Top Nudge, Top User, Most Snoozed Nudge, Top Snoozing User) · **Scheduling** (v1.138+: read-only status table for every registered background job, per-job "Email admins on error" toggle deduped to one email per job per day, with a **Run now** button per job — v1.283+). Admin submenu categories are collapsible; Monitoring & Audit is expanded by default. Login History, Audit Log, and Scheduling each carry a 5-stat KPI row (v1.330+)
- **Workplace**: **Flight Deck** (v1.249+) — a team-configurable login onboarding checklist shown in a post-login welcome modal, reopenable anytime from the header. **Announcements** (v1.349+) — team broadcast messages targeted at a team, a subteam, or one person, shown in the header banner and notification bell until dismissed, with an optional custom icon and light/dark color
- **AI Notes** (v1.457+) — on an activity with a linked call, its owner can generate notes (summary, next steps, risks and the sections your team picks) from the transcript and their own notes, then keep, copy or delete each item. My Notes has an AI view of them. Off per team until an admin turns it on, with a monthly limit
- **AI Assessments** (v1.461+) — scored rubrics (weighted criteria with 1 to 5 anchors) a team assigns to its activity types or subtypes and runs on a call's transcript. Scores are for leaders only, never shown to the activity's owner
- **Discovery Check** (v1.619+) — on a deal, a leader can have the AI read the deal's call transcripts and see which discovery topics and Playbooks questions nobody has asked about yet, which got no clear answer and which were answered. Each call is read once; needs the team's leader access to transcripts
- **Event Webhooks** (v1.428+, App Admin) — signed outbound POSTs when, for example, an activity is submitted, a CRM sync or job fails, a nudge is sent or a demo is reviewed, filtered by team and person ([docs/event-webhooks.md](docs/event-webhooks.md))
- User management with MFA-required onboarding. **Connections column** (v1.348+) shows live-vs-stale Salesforce/Outlook status per user with an admin-triggered **Verify** probe
- Bulk CSV activity import (by team, with `user_email` column for team-wide imports)
- Slack bot user sync via `users.lookupByEmail`
- **Single-button SSO login** (v1.346+) — one "Sign in with Identity Provider" button when only one of Okta/Azure is configured; a small inline picker (with a "remember my choice" option) when both are

### MCP server (v1.145+)
- Read-only [MCP (Model Context Protocol)](https://modelcontextprotocol.io) endpoint at `POST /api/mcp` for LLM agents (Claude Desktop, Claude Code, Cursor, **n8n MCP Client Tool**, Cowork)
- Scoped API tokens: `mcp:read` tokens can only call MCP tools; `rest:full` tokens can only call REST endpoints
- Admin → Integrations → MCP Server for the on/off kill switch + copy-paste config snippets — n8n, Claude Desktop, and (v1.350+) **claude.ai web (Connectors)**, with a documented caveat that its dialog has no field for a Bearer token so a `mcp:read` key can't be reliably connected through it today — plus the MCP activity KPIs + audit log of every tool call (retained 30 days) with per-token stats + revoke (the former standalone "MCP Activity" monitoring page was merged in here in v1.146)
- Per-token rate limits (60/min, 1000/hr) + tenant daily cap (5000/day), env-configurable
- *(v1.556+)* Demos tools while Demos is on: `demos.list` / `demos.get` (Live or Paused, needs review, run plan; never notes, review text or people), `playbooks.search` (approved Demo Library content and personas) and `docs.search` (copied documentation), all read-only with no AI call
- Full docs: [docs/mcp.md](docs/mcp.md)

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, shadcn/ui |
| Backend | Express 5, TypeScript 6 |
| Database | PostgreSQL, Drizzle ORM |
| Auth | Okta OIDC (PKCE + JWKS) or local email/password + TOTP MFA |
| CRM | Salesforce (JSForce v3, per-user OAuth 2.0) or HubSpot (CRM v3/v4 REST APIs, portal-wide service key / private app token), behind a `CrmProvider` interface |
| Calendar | Microsoft Graph API v1.0 (Outlook), delegated + optional app-only |
| Slack | Web API (bot token, `users.lookupByEmail` + `chat.postMessage`) |
| AI | Admin's choice of Anthropic, Azure OpenAI, OpenAI, Amazon Bedrock, Microsoft Foundry, Google Gemini or xAI |
| Email | Microsoft Graph `sendMail` (app-only) OR SMTP |
| i18n | react-i18next (en, de, fr, es, ja, pt, it) |
| Deployment | Docker + Dokploy |

## Security Posture

Highlights from the audit-driven hardening pass:

- **MFA required** for every password login (TOTP RFC 6238 + backup codes). Okta/Azure SSO users continue to rely on IdP-level MFA.
- **Password reuse + 90-day expiry policy** *(v1.323+)* — scoped to password-only accounts (Okta/Azure SSO and "All Login Options" accounts are exempt, since the expiry gate would also block their SSO login). Rejects a new password matching the current hash or any of the last 4 rows in `password_history`; a daily job flags any password-only account past 90 days via the same forced-change flow first login already uses.
- **Server-side session table** with active-sessions listing + force-revoke; session cookies are opaque random tokens, and nothing else is accepted.
- **PKCE + JWKS** for Okta id_token verification; `email_verified` gate on JIT provisioning (admin can opt-out per deployment). The PKCE verifier + OIDC nonce cookie itself is AES-256-GCM encrypted (v1.256.1), not just signed.
- **Azure/Entra SSO** as a fourth, mutually-exclusive Sign-in Method choice alongside Okta-only, password-only, and "All Login Options" *(v1.323+)*.
- **CSRF** double-submit cookie on every non-GET.
- **Login rate limiting** — 10 attempts / 15 min per IP, **plus a per-account (email) ceiling** *(v1.289+)* so a distributed attacker spread across many IPs can't bypass the per-IP limit on one known account.
- **Security headers** on every response: CSP, HSTS (prod), X-Frame-Options, X-Content-Type-Options, Referrer-Policy, Permissions-Policy.
- **Postgres TLS** in production — opportunistic by default (encrypts when the server offers it, connects plain otherwise; never a hard failure just because the target Postgres doesn't support TLS), with `DATABASE_SSL_REQUIRE=true` or `DATABASE_SSL_CA` available for strict, verified TLS against a genuinely public/external Postgres.
- **SSRF guards** on setup wizard + admin config-save/`test-*` endpoints (Salesforce, Azure OpenAI, Okta), the real Azure OpenAI classification call, and the per-team Slack webhook sender — refuses non-HTTPS, RFC1918, loopback, link-local, and cloud-metadata addresses, plus a `*.salesforce.com`/`*.force.com` and `*.openai.azure.com` host allowlist (with an admin-configurable custom-domain exception for Azure OpenAI Private Link) for the two endpoints that route a real secret through the request *(pentest 2026-09, F-01/F-02)*. The HubSpot client only ever calls `https://api.hubapi.com` (callers pass a path, never a host, and redirects aren't followed), and the CriteriaIQ base URL goes through the same guard with an explicit private-network opt-in.
- **Safe SOQL escape** (backslash-first, `safeSoqlLiteral()`) across all Salesforce searches — two CodeQL `js/incomplete-sanitization` findings (ticket search *v1.342.1*, Opportunity Relink *v1.349.6*) were fixed by wiring the missed call site up to the same shared helper, not a one-off patch.
- **Dedicated rate limiters** *(v1.327+)* on the Okta/Azure OIDC callbacks (30/15min per IP) and router-wide on `salesforce.ts` (60/min per user) and `history.ts` (30/min per user), on top of the app-wide session limiter.
- **Suspicious login alerts** — email on first login from a new IP, with token substitution HTML-escaped by default *(v1.289+)* so a client-controlled value (e.g. User-Agent) can't inject markup into the notification.
- **Fail-loud env validation** — production refuses to start without `SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY` set to 32+ chars.
- **Pentest remediation (Sept 2026)** *(v1.356+)* — an external manual pentest reported 2 High (self-escalation to App Admin via the role-set endpoints; an IDOR pattern missing a team-ownership check on a nested resource, found and fixed on ~23 routes after the audit) and 2 Medium (SSRF via the Salesforce `loginUrl`/Azure OpenAI `endpoint` admin config fields) findings, plus one Informational (unvalidated Flight Deck link/screenshot values). All fixed the same pass.
- **Cross-team data scoping audit** *(v1.288–v1.289)* — a full RBAC/data-scoping pass found and fixed five cross-team leaks (MCP server tools had no team/user scoping at all; any Contributor could self-issue an `mcp:read` key; History dashboards and `/admin/users`/`/admin/teams` trusted a client-supplied team without checking membership) plus five lower-severity findings (stack-trace disclosure on one dashboard, unaudited SF Field Mapping changes, a theme-logo upload MIME gap).
- **Audit log** on team/user/permission/integration mutations, including SF Field Mapping create/update/delete with a before/after diff *(v1.289+)*.
- Encrypted at rest: SF/MS refresh tokens, the HubSpot key, CriteriaIQ and AI provider keys, Okta/Azure OAuth state cookies, TOTP secrets, Slack bot tokens (AES-256-GCM).

## Getting Started

### Prerequisites

- Docker and Docker Compose
- Node.js 22.9+ (for local dev without Docker — needed for `--env-file-if-exists`, which the dev server uses to load `.env`)
- Access credentials for Okta (optional), your CRM (a Salesforce Connected App, or a HubSpot service key / private app token), Microsoft Graph, an AI provider (optional), Slack (optional)

### 1. Clone and configure

```bash
git clone https://github.com/egarlepp/impactiq.git
cd impactiq
cp .env.example .env
```

Fill in the three required secrets in `.env`, then add any integration credentials (see [Environment Variables](#environment-variables) below):

```bash
# Paste each value into .env
openssl rand -hex 24   # POSTGRES_PASSWORD
openssl rand -hex 32   # SESSION_SECRET
openssl rand -hex 32   # TOKEN_ENCRYPTION_KEY
```

Docker Compose refuses to start without `POSTGRES_PASSWORD`, and in production the app refuses to start while `SESSION_SECRET` or `TOKEN_ENCRYPTION_KEY` still holds the `change-me` placeholder from `.env.example`. The bundled Postgres listens on `127.0.0.1:5432` only, never on a public interface.

### 2. Run with Docker (recommended)

```bash
docker compose up -d
```

Migrations apply automatically on server boot. The app is available at `http://localhost:3000`. With `DATABASE_URL` unset, the first visit opens `/setup`, a guided wizard for the database, the first admin and integrations. With `DATABASE_URL` already set (Docker Compose), the server prints a setup token to its log while no account exists, and the sign-in page shows **Create the first admin**: enter that token (or the value of `SETUP_TOKEN`) with the admin's name, email and password.

### 3. Run locally (development)

```bash
# Start Postgres (needs POSTGRES_PASSWORD in .env)
docker compose up postgres -d
# Then set DATABASE_URL in .env to
# postgresql://impactiq:<POSTGRES_PASSWORD>@localhost:5432/impactiq

# Install dependencies
npm install

# Start dev servers (client + server concurrently)
npm run dev
```

Client runs on `http://localhost:5173`, server on `http://localhost:3000` (proxied).

## Environment Variables

Copy `.env.example` to `.env`. In **production** the app refuses to start unless `SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY` are both set to at least 32 chars and neither is the `change-me` placeholder.

```env
# App
NODE_ENV=production
PORT=3000
APP_URL=https://impactiq.internal.example.com

# Database
DATABASE_URL=postgresql://impactiq:<POSTGRES_PASSWORD>@postgres:5432/impactiq
# Optional: for strict TLS to an external Postgres with a private CA
# DATABASE_SSL_CA=/etc/ssl/certs/postgres-ca.pem
# Optional: force strict TLS (verified against Node's trusted CA bundle)
# instead of production's opportunistic-by-default TLS. Ignored if
# DATABASE_SSL_CA is set.
# DATABASE_SSL_REQUIRE=true

# Security-critical secrets (REQUIRED in production; 32+ chars)
SESSION_SECRET=<generate: openssl rand -hex 32>
TOKEN_ENCRYPTION_KEY=<generate: openssl rand -hex 32>

# Okta OIDC (optional — password login always available)
OKTA_DOMAIN=your-domain.okta.com
OKTA_CLIENT_ID=your-client-id
OKTA_CLIENT_SECRET=your-client-secret
OKTA_REDIRECT_URI=https://impactiq.example.com/auth/callback

# Salesforce Connected App (only when Salesforce is the CRM)
# HubSpot has no env vars: paste its key in Admin → Integrations → HubSpot
SF_CLIENT_ID=your-sf-client-id
SF_CLIENT_SECRET=your-sf-client-secret
SF_REDIRECT_URI=https://impactiq.example.com/auth/salesforce/callback
# SF_LOGIN_URL=https://test.salesforce.com  # uncomment for sandboxes

# Microsoft Graph (Azure App Registration)
MS_CLIENT_ID=your-azure-client-id
MS_CLIENT_SECRET=your-azure-client-secret
MS_TENANT_ID=your-azure-tenant-id

# AI providers are set up in the app: Admin → Integrations → AI Assistant

# Performance / observability (all optional — defaults shown)
DB_POOL_MAX=10                    # max Postgres pool connections
DB_STATEMENT_TIMEOUT_MS=30000     # per-query statement_timeout (ms)
# DB_IDLE_TIMEOUT_S=              # idle client timeout (s)
# DB_CONNECT_TIMEOUT_S=          # connection acquire timeout (s)
# DB_QUERY_LOG=1                 # echo SQL to logs
SLOW_REQUEST_MS=1500              # log HTTP requests slower than this
# REQUEST_TIMING_LOG=1           # log timing for every request
DASH_MAX_WINDOW_DAYS=1095         # cap "All time" dashboard ranges (~3 years)

# Retention culls (run in the 6h housekeeping sweep)
AUDIT_EVENTS_RETENTION_DAYS=1095
JOB_RUNS_RETENTION_DAYS=90
AI_REQUESTS_RETENTION_DAYS=395              # AI Assistant usage log
EVENT_WEBHOOK_DELIVERIES_RETENTION_DAYS=30  # event webhook delivery log
EMAIL_DELIVERIES_RETENTION_DAYS=30          # outbound email delivery log
LOGIN_EVENTS_RETENTION_DAYS=60              # Login History
ATTACH_RATE_HISTORY_RETENTION_DAYS=1095
# ACTIVITIES_ARCHIVE_DAYS=       # off by default; soft-archive only (is_archived=true), never hard-deletes

# Optional
# SUPPORT_EMAIL=support@example.com  # support contact shown in the app; Admin → Integrations overrides it
BACKUP_MAX_UPLOAD_MB=2048            # largest file Backup & Restore accepts
# TRUSTED_PROXY_HOPS=1               # proxies in front of the app (0-3)
# SETUP_TOKEN=                       # 16+ chars; choose the setup token instead of a random one
# DEMO_REVIEWER_ACCESS=on            # offer website reviewer access on Demo Data
# SENTRY_DSN=                        # error tracking (Sentry or GlitchTip), off unless set
# SENTRY_ENVIRONMENT=production
```

Most integrations can also be configured **through the admin UI** (Admin → Integrations); env vars are the fallback / bootstrap path. Slack, HubSpot, the CRM choice and CRM features, Outlook forward-window/retention, SF internal-domain filter, and Okta email-verified override live only in the admin UI (they persist to the `system_settings` table).

## RBAC

Four roles, enforced server-side on every endpoint, scoped per team:

| Role | Access |
|---|---|
| **Contributor** | Log/view own activities; read-only view of team's submitted activities; personal Settings (templates, API keys, MFA, sessions) |
| **Team Leader** | Read-only leader dashboards for their team(s) |
| **Team Admin** | Everything a leader can see + manage team-scoped rules, users, picklists, activity types, capacity, bulk CSV import for their team |
| **App Admin** | Full access: cross-team config, integrations, role permissions, audit log, login history, all-team import |

A user can hold different roles on different teams. Roles are never trusted from the client. The specific pages a role can see are configurable per deployment via **Admin → Role Management** (areas and levels per role).

## CRM Integration

ImpactIQ talks to **one CRM per install**: Salesforce (default), HubSpot, or none. Full setup,
scopes, feature matrix, limits and the guide for adding another CRM are in
**[docs/crm.md](docs/crm.md)**. In short:

- **Choose** on Setup step 6 or Admin → Integrations → CRM. Either CRM can be chosen before its
  connection is saved (an amber warning says so). Once CRM-linked data exists, the install can
  only move between that data's CRM and None.
- **Provider layer** — routes, MCP tools, the activity save path, notes push and the dashboard
  Refresh button all go through `getActiveCrmProvider()` (`src/server/services/crm/`). CRM-only
  routes and jobs are guarded so they stand down when their CRM isn't active.
- **Data model** — tables, columns and enum types that hold data for any CRM are named `crm_*`
  (`crm_what_id`, `crm_record_id`, `crm_field_mappings`, `crm_users`, …) and hold whichever CRM's
  ids the install uses; Salesforce-only tables keep `sf_*`.
- **Wording** — UI strings use `{{crm}}` / `{{crmShort}}` i18next variables, so a new CRM needs
  only a display name, plus `_<id>` variants where terms differ (Deal, Company, meeting).

### Salesforce

- Field mappings stored per team — no hardcoded SF API names.
- Per-user OAuth (auth-code flow); tokens AES-256-GCM encrypted.
- Async write-back (background worker every 30s + on-submit trigger). Status visible per activity with retry on failure.
- Opportunity search lists the user's own Opportunities plus any where they're named in a field mapped as **SE Filter** in CRM Field Mappings (for example an Assigned SE lookup you create in Salesforce), with an "Open Search" override.
- Attendee-based Account/Opportunity suggestions via `Contact.Email` + `OpportunityContactRole` lookup on external meeting attendees (skips configurable internal domains).
- Safe SOQL escape (backslash-first, single-quote second).
- Nightly snapshot refreshes are **incremental** (`SystemModstamp` watermark minus a 15-minute
  skew buffer) with bulk writes, so unchanged records aren't re-pulled or re-written.

### HubSpot

- **Connect**: create a HubSpot service key (Development → Keys → Service Keys) or private app
  token, paste it in Admin → Integrations → HubSpot, run **Check access**, **Sync owners**, then
  choose HubSpot on the CRM card. Stored encrypted; no env vars and no per-user login.
- **Required scopes**: Deals/Companies/Contacts/owners read, their property schemas, and
  `crm.objects.contacts.write` for meetings and tasks. Tickets, Leads, Campaigns, Deal write and
  Projects are optional and switch off on their own when missing.
- **Users** are matched to HubSpot owners by email; an admin can link a specific owner in User
  Management. Deal writes require a matched owner.
- **Write-back** creates a HubSpot meeting (Event types) or task (Task types), associated to the
  Deal, its Company, the Who and attendee Contacts, on the same async queue and retry rules as
  Salesforce. Mappings for meetings, tasks, Deals and Projects live under CRM Field Mappings.
- **Jobs**: `hubspot_writeback_worker`, `hubspot_notes_push_worker`, `refresh_hubspot_snapshots`,
  `hubspot_detect_disconnected_links`, `refresh_hubspot_opp_coverage`, `hubspot_owner_sync`, all
  on Admin → Scheduling and silent unless HubSpot is the active, connected CRM.
- Calls go only to `https://api.hubapi.com` through a rate limiter that follows HubSpot's limit
  headers.

### Historical activity import (v1.214+, HubSpot v1.401+)

Years of CRM activity logged before ImpactIQ existed can be imported and linked to
users, Opportunities, and Accounts: Salesforce Events, or HubSpot meetings linked to a Deal,
Company or Project. The details below describe Salesforce; HubSpot uses the same tables,
exclusions, Relink and screens (see [docs/crm.md](docs/crm.md)).

- Admin → Integrations → **CRM Historical Import** triggers a **resumable** backfill that walks backwards in 90-day slices, advancing
  its cursor only after each slice commits. Replay is idempotent (keyed on the SF Event Id).
  `?dryRun=true` runs one slice without writing so match rates can be checked first.
- Scope is Events linked to an Opportunity / Account / `Evaluations__c` over a 3-year lookback.
- Imported rows live in `crm_historical_*` tables, **never** in `activities` — historical rows
  legitimately have no ImpactIQ user, team, or activity type (departed employees, unmapped SF
  Types), and `activities` requires all three.
- **Hours are estimates** derived from SF scheduled meeting length, capped at 8h for all-day
  events. They are excluded from every cost, capacity, and utilization figure and are always
  labelled as estimates in the UI.
- **Machine-generated events are excluded** via two admin-managed lists (by Salesforce creator
  and by owner). Sales-engagement and scheduling tools (Outreach, for example) can create a large
  share of an org's Events, often most of those typed `Meeting`. Integration
  users are indistinguishable from people in Salesforce, so this is an explicit list rather than
  a rule. Adding one reports how many imported rows it matches before anything is deleted.
- Recurring and all-day events are imported and badged, with show/hide filters on the history
  views, rather than being dropped at ingest.
- Only Opportunities that haven't closed are refreshed nightly; `frozen_at` freezes the rest
  permanently. A separate relink pass re-resolves user/team/type links with no SF calls.

## AI Classification

Activity type suggestion uses two layers:

1. **Keyword rules** — DB-backed, team-scoped, priority-ordered.
2. **AI Assistant** — fallback when no keyword rule matches, using whichever provider the admin set up (Admin → Integrations → AI Assistant). It reads each type's Guide text, the team's Distinctions and, where the team uses them, Subtypes (v1.615+). Answers are cached per event, and the AI stops for the rest of the month once the admin's monthly budget is reached.

All suggestions require contributor confirmation. The engine never auto-selects a type.

## Outlook Calendar Sync

- 30-day forward window (admin-configurable up to 90d).
- Every user's events persisted locally in `outlook_events` (throttled sync on `/api/outlook/calendar`).
- Retention default 730 days (admin-configurable 30–3650). Older events pruned on next sync.
- Optional **app-only Graph** for admins to view other users' calendars in the person switcher.

## Database

Migrations live in `drizzle/migrations/`. Never modify existing migration files — only add new ones. The server applies migrations on boot; there's no separate `migrate` step in production.

```bash
# Local dev — apply migrations manually
npm run db:migrate

# Seed default data (Sales Engineering team, activity types, SF mappings, rules)
npm run db:seed
```

To change the schema, write the migration by hand (`drizzle/migrations/NNNN_name.sql`) and make the same change in `drizzle/schema.ts`. A test builds a database from each and fails when they differ.

## Observability / Performance

Admin → Monitoring → **App Health** (`/admin/db-health`) surfaces live Postgres database
size, per-table row counts + total/index size + sequential-vs-index scan counts (amber-flagged
when a sizeable table is read mostly via seq scans, i.e. a likely missing index), the slowest
queries, connection used/max, and app uptime/memory.

The slow-query panel reads from `pg_stat_statements`. The docker-compose Postgres already
preloads it via `shared_preload_libraries`; run this once against the database to enable it:

```sql
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
```

Connection pooling, per-query `statement_timeout`, slow-request logging, dashboard window caps,
and retention culls are all tunable via the performance env vars documented above. Retention
culls run in the 6h housekeeping sweep (audit events, job runs, attach-rate history), with an
optional activities soft-archive (`is_archived=true`, never a hard delete).

## Project Structure

```
impactiq/
├── drizzle/
│   ├── schema.ts              # Single source of truth for DB schema
│   ├── migrations/            # Never modify existing migrations
│   └── seed.ts                # Default team, activity types, rules
├── src/
│   ├── client/
│   │   ├── components/
│   │   │   ├── ui/            # shadcn/ui base components
│   │   │   ├── activities/    # Activity logging, suggestions, templates
│   │   │   ├── calendar/      # Outlook calendar panel
│   │   │   ├── salesforce/    # CRM lookup, drill-downs (Salesforce and HubSpot)
│   │   │   ├── leader/        # Leader dashboards (37)
│   │   │   ├── demos/         # Demos page, plan form, run sheet, templates, coaching
│   │   │   ├── admin/         # Admin sections (audit, login history, slack, import…)
│   │   │   └── settings/      # My Settings sections (templates, api keys, sessions…)
│   │   ├── pages/             # Top-level page components
│   │   ├── hooks/             # Data-fetching + state hooks
│   │   ├── store/             # Global state
│   │   └── i18n/locales/      # Translation files (7 languages)
│   ├── server/
│   │   ├── routes/            # Express route handlers
│   │   ├── middleware/        # auth, rbac, csrf, rate-limit, security headers
│   │   └── services/
│   │       ├── auth/          # Okta (PKCE+JWKS), SF, MS, TOTP, sessions, API keys
│   │       ├── audit/         # Audit log writer
│   │       ├── crm/           # CrmProvider interface, active-CRM setting, lock, features
│   │       ├── salesforce/    # JSForce client, write-back, contacts, safe SOQL
│   │       ├── hubspot/       # HubSpot client, rate limiter, owners, search, write-back, jobs
│   │       ├── criteriaiq/    # CriteriaIQ client + Projects source setting
│   │       ├── demos/         # Demos switch, access rules, AI assessment
│   │       ├── outlook/       # Graph client, sync, event store
│   │       ├── slack/         # Slack Web API wrapper
│   │       ├── ai/            # AI providers, gateway, classification
│   │       ├── email/         # Graph sendMail + SMTP
│   │       ├── net/           # SSRF guard
│   │       ├── nudge/         # Rules-based nudge engine
│   │       ├── notifications/ # Digest worker
│   │       ├── activities/    # CSV import
│   │       └── config/        # System settings, env validation, crypto
│   └── shared/schemas/        # Zod schemas shared client ↔ server
└── CLAUDE.md                  # Architecture decisions and project bible
```

## Deployment

Ships as a single Docker image alongside a Postgres container. Compatible with Dokploy, a bare VM, or any Docker
Compose host.

```bash
cp .env.example .env     # set POSTGRES_PASSWORD, SESSION_SECRET, TOKEN_ENCRYPTION_KEY, APP_URL
docker compose up -d --build
docker compose logs app | grep -i "setup token"   # for "Create the first admin"
```

The image runs with `NODE_ENV=production`, so the server refuses to start unless `SESSION_SECRET` and
`TOKEN_ENCRYPTION_KEY` are real 32+ character values.

### Reverse proxy and TLS

Run ImpactIQ behind a reverse proxy that terminates HTTPS (Caddy, nginx, Traefik, a cloud load balancer). Session
cookies are `Secure` in production, so plain HTTP sign-in won't work.

- Set `APP_URL` to the public `https://` address. OAuth redirect URIs (Okta, Azure, Salesforce, Microsoft) and email
  links are built from it.
- Set **Trusted proxy hops** to the number of proxies in front of the app (Admin → Integrations → Rate Limiting, or
  `TRUSTED_PROXY_HOPS`). Leave it at 0 with no proxy. A wrong value lets clients spoof their IP for the per-IP rate
  limits.
- Point the proxy's health check or your uptime monitor at `/ready` (checks the database). `/health` is liveness only
  and is what Docker's HEALTHCHECK uses.
- Keep Postgres private. The Compose file binds it to `127.0.0.1:5432`. Never publish it on a public interface.

A minimal Caddyfile:

```
impactiq.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

with `TRUSTED_PROXY_HOPS=1`.

### External Postgres

Override `DATABASE_URL`. TLS to it is opportunistic by default (encrypts if offered, plain otherwise). Add
`DATABASE_SSL_CA` if its certificate comes from a private CA, or `DATABASE_SSL_REQUIRE=true` to require TLS against a
publicly trusted one.

### Backups

Back up two things, and keep them apart:

1. **The database.** Use `pg_dump` on a schedule, for example
   `docker compose exec postgres pg_dump -U impactiq -Fc impactiq > impactiq-$(date +%F).dump`, or use your managed
   Postgres's snapshots. Admin → Backup & Restore also downloads a full-data file, but it only restores into the same
   ImpactIQ version, so use it alongside `pg_dump`, not instead of it.
2. **`TOKEN_ENCRYPTION_KEY`.** Stored integration tokens and keys are encrypted with it. A database restored without
   the same key loses every connection (users reconnect Salesforce and Outlook, admins re-enter integration keys).

### Upgrades

```bash
git pull
docker compose up -d --build
```

Migrations run automatically at startup, in order, one transaction per file. Take a `pg_dump` first. Downgrades
aren't supported: restore the dump and run the older version instead. Admin → Integrations → App Updates can tell the
default admin when a newer release is on `main`.

Since v1.479.1 `docker-compose.yml` mounts the Postgres volume at `/var/lib/postgresql`, the layout Postgres 18 images
expect. If your volume was created by an older compose file with a different Postgres major version, don't point the new
image at it: `pg_dump` the old database, start the new stack on a fresh volume, and restore the dump with `pg_restore`.

## i18n

All user-facing strings go through `react-i18next`. Translation files live in `src/client/i18n/locales/{lang}/translation.json`. English (`en`) is the authoritative source. A missing key does **not** visibly fall back to English — `t(key, 'English default')` resolves to the inline default argument, not the `en` locale — so every PR that adds or renames a user-facing string must update all seven locale files in the same PR. `python3 scripts/check-i18n-parity.py` enforces key parity across all seven; it cannot catch a key that exists but still holds literal English text as its value, which is a separate, real defect class this project hit and closed out for every locale (v1.312–v1.326).

Supported: `en`, `de`, `fr`, `es`, `ja`, `pt`, `it` — all seven are fully translated as of v1.326.0, not just key-parity-complete.

## Roadmap possibilities

Ideas that are written up but not built or scheduled. Each one says what it is, the value it could bring and what it would take.

### Separate CriteriaIQ API address

**What it is.** Today the CriteriaIQ connection (Admin → Integrations → Projects (POC|POV)) has one address. ImpactIQ uses it both to read project data with the read-only key and to build the "Open in CriteriaIQ" links people click. Some teams give CriteriaIQ a second address just for machine-to-machine calls, such as `api.criteriaiq.example.com`. It is usually not a second server: the reverse proxy routes both addresses to the same CriteriaIQ container.

**Value it could bring.**
- **Tighter security.** People reach the main CriteriaIQ address through SSO and MFA, while the API address can be limited on its own, for example to ImpactIQ's server only, with its own rate limits and logging.
- **A private main site.** The CriteriaIQ app can stay behind a VPN or an identity-aware proxy while only the API address is reachable from where ImpactIQ runs.
- **Room to scale.** If API traffic grows, the API address can later point at its own server without changing anything in ImpactIQ.

**What works already.** Pointing the CriteriaIQ address at an API host works today for project data and Live refresh. The Live refresh webhook is set up by hand in CriteriaIQ with ImpactIQ's own endpoint URL, its signature covers only the time and the body, and ImpactIQ reads the changed project back through the configured address.

**What it would take.** Project links are built as `<configured address>/project/<id>`, so with an API host they would open on the API address and show "not found" or ask people to sign in again. The fix is an optional **CriteriaIQ app URL** field on the connection card, used only for those links and falling back to the API address when blank. It is one optional setting with no database migration and no change in CriteriaIQ. Leaving it blank keeps today's behavior.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) to get started, and [CLAUDE.md](./CLAUDE.md) for the full architecture spec, locked decisions, data model, and coding conventions. All PRs must follow the conventions in that file. Please read the [Code of Conduct](./CODE_OF_CONDUCT.md), and report security issues as described in [SECURITY.md](./SECURITY.md).

## License

Apache License 2.0 with the [Commons Clause](https://commonsclause.com/) License Condition v1.0. See [LICENSE](./LICENSE), [NOTICE](./NOTICE) and [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

In short: you may use, change and share ImpactIQ, including inside a company, for free. You may not sell ImpactIQ or a
changed copy of it, or charge for hosting, support or consulting whose value comes entirely or substantially from it.
Because of that condition this is a source-available license, not an OSI-approved open-source one.

Versions published before v1.607.0 were released under plain Apache-2.0 and stay under it. This summary is not legal
advice; the LICENSE file is what applies.
