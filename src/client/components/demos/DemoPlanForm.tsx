import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, FilePlus2, Flame, ListOrdered, MessageCircleQuestion, MousePointerClick, NotebookPen, Package, Pencil, Presentation, Save, Target, Trash2, Users, X } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button, buttonVariants } from '../ui/button.js'
import { Spinner } from '../ui/spinner.js'
import { cn } from '../../lib/utils.js'
import { buildDemoPlan, MAX_DEMO_PRODUCTS, MAX_MEETING_MINUTES, MIN_MEETING_MINUTES } from '../../../shared/demoPlan.js'
import { groupDemoRoles, painsForProducts, type DemoCustomOutcome } from '../../../shared/demoContent.js'
import { PlanOutcomes } from './plan/PlanOutcomes.js'
import {
  DEMO_TITLE_MAX,
  type DemoActivityLink, type DemoNoteRef, type DemoPlanningOptions, type DemoSummary, type ExpectedOutcomeKey,
} from '../../../shared/demoRecord.js'
import {
  DEMO_CRM_TEXT_MAX as DEAL_NAME_MAX, demoCompanyName, discoveryStepFlags, planDiscoveryQuestions, readPlanReturnTo, isDemoCrmType, isInternalEmail, peopleWithoutRole, planPeopleBody, planPeopleRows,
  initialPresenters, ownerOnCall, planPresentersBody, presenterKey, presenterOptions,
  type DemoActivityDetails, type DemoCrmLink, type DemoCrmSnapshot, type DemoPlanSectionKey, type PlanPersonRow,
} from '../../../shared/demoPlanPage.js'
import { DemoTemplateBar } from './DemoTemplateBar.js'
import { demoTemplateChoices, type DemoTemplate } from '../../../shared/demoTemplate.js'
import { demoMeetingWindow, meetingMinutesBetween, type DemoCalendarResult, type DemoMeetingChoice, type DemoMeetingMeta, type DemoMeetingPrefill } from '../../../shared/demoMeeting.js'
import type { Suggestion } from '../../hooks/useSuggestions.js'
import type { ActivityType } from '../../store/team.js'
import { useCrmProvider } from '../../store/crmProvider.js'
import { useSalesforce } from '../../hooks/useSalesforce.js'
import { useCrmMe } from '../../hooks/useCrmMe.js'
import { ActivityForm, type CalendarEventPrefill, type DeferredActivity } from '../activities/ActivityForm.js'
import { meetingPrefillFromSuggestion } from './plan/meetingSuggestion.js'
import type { PlanMeetingType } from './plan/PlanMeetingPicker.js'
import type { SfSelection } from '../salesforce/SfSearch.js'
import { CARD, ERROR_BOX, OK_PILL, fromLocalInput, toLocalInput } from './demoUi.js'
import { DynamicIcon } from '../ui/icon-picker.js'
import { PlanCard, PlanPhase, PlanToolbar, THEME_TEXT, usePlanOpen, type PlanStepState } from './plan/planUi.js'
import { PHASE_ICON, PLAN_PHASES, PLAN_STEP_ORDER, PlanStepper, phaseOf } from './plan/PlanStepper.js'
import { PlanDealBar, type PlanDealInfo, type PlanDealMode } from './plan/PlanDealBar.js'
import { PlanActivityPanel } from './plan/PlanActivityPanel.js'
import { DeletedActivityCard } from './DeletedActivityCard.js'
import { PlanActivityEdit } from './plan/PlanActivityEdit.js'
import { PlanTimeline } from './plan/PlanTimeline.js'
import { PlanFocus, PlanReady } from './plan/PlanFocus.js'
import { PlanDiscovery } from './plan/PlanDiscovery.js'
import { PlanPeople } from './plan/PlanPeople.js'
import { PlanPresenters } from './plan/PlanPresenters.js'
import { PlanScript } from './plan/PlanScript.js'
import { scriptForProducts, scriptItemTime, type DemoScriptItem } from '../../../shared/demoScript.js'
import type { TimelinePresenter } from './plan/PlanTimeline.js'
import type { DemoPresenter } from '../../../shared/demoPeople.js'
import { PlanGoal, PlanNotes, PlanProducts } from './plan/PlanFields.js'
import { PlanMeetingFields } from './plan/PlanMeetingFields.js'

// Plan a Demo, and the same form to change a planned demo (v1.531.0, option
// D2). A deal bar on top (v1.576.0: its company and deal are required, picked
// from the CRM or typed), then the steps grouped in phases; under them
// three columns: the activity the demo is planned from, the phases with their
// step cards (all collapsed until opened), and what the discovery answers mean
// plus whether the plan can be saved. The run timeline at the bottom uses the
// same builder the server uses when the demo is opened, and lights up the part
// of the run the card open last shapes.

const STEP_ICON = { meeting: Target, products: Package, people: Users, discovery: MessageCircleQuestion, pain: Flame, presenters: Presentation, notes: NotebookPen, script: ListOrdered } as const

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] ?? '' : '')).toLocaleUpperCase()
}
const REQUIRED_STEPS: ReadonlySet<DemoPlanSectionKey> = new Set(['meeting', 'products', 'people'])

function selectionFromLink(link: DemoCrmLink | null): SfSelection | null {
  if (!link) return null
  return { id: link.id, name: link.name, type: link.type, extra: { amount: link.amount, closeDate: link.closeDate, stageName: link.salesStage, forecastCategoryName: link.forecastCategory, ownerName: link.ownerName, accountId: link.accountId, accountName: link.accountName } }
}

function selectionFromMeeting(crm: DemoMeetingContextCrm | null): SfSelection | null {
  if (!crm) return null
  return { id: crm.id, name: crm.name, type: crm.type, extra: { accountId: crm.accountId, accountName: crm.accountName ?? (crm.type === 'Account' ? crm.name : null) } }
}
type DemoMeetingContextCrm = NonNullable<NonNullable<DemoMeetingPrefill['context']>['crm']>

function linkFromSelection(s: SfSelection | null): DemoCrmLink | null {
  if (!s || !isDemoCrmType(s.type)) return null
  const x = s.extra ?? {}
  const text = (v: string | null | undefined) => (v?.trim() ? v.trim().slice(0, 255) : null)
  const close = x.closeDate?.slice(0, 10) ?? null
  const isOpp = s.type === 'Opportunity'
  return {
    type: s.type, id: s.id, name: s.name.slice(0, 255), accountName: text(x.accountName),
    accountId: isOpp ? text(x.accountId) : null,
    salesStage: isOpp ? text(x.stageName) : null, forecastCategory: isOpp ? text(x.forecastCategoryName) : null,
    amount: isOpp && typeof x.amount === 'number' && Number.isFinite(x.amount) && x.amount >= 0 ? x.amount : null,
    closeDate: isOpp && close && /^\d{4}-\d{2}-\d{2}$/.test(close) ? close : null,
    ownerName: text(x.ownerName),
  }
}

export function DemoPlanForm({ teamId, demo, activity: activityProp, fromMeeting, templateId }: {
  /** The team the demo is planned for (the demo's own team when editing). */
  teamId: string
  /** The demo being changed, or undefined to plan a new one. */
  demo?: DemoSummary & { attachedNotes?: DemoNoteRef[] }
  /** The activity a new demo is planned from: it gives the name, time, length, products and people to start with. */
  activity?: DemoActivityLink
  /** The suggested meeting a new demo is planned on: the form opens with it picked. */
  fromMeeting?: DemoMeetingPrefill
  /** A new demo opened from the Demo Library (?template=): that template is applied once the form has loaded. */
  templateId?: string | null
}) {
  // A demo being changed that was planned from an activity shows that activity too.
  const [loaded, setLoaded] = useState<{ link: DemoActivityLink | null } | null>(demo?.activityId && !activityProp ? null : { link: activityProp ?? null })
  useEffect(() => {
    if (loaded || !demo?.activityId) return
    let cancelled = false
    void api.get<DemoActivityLink>(`/api/demos/activity/${encodeURIComponent(demo.activityId)}`).then((res) => {
      // An activity that can't be read leaves the form without the left column.
      if (!cancelled) setLoaded({ link: res.data ?? null })
    })
    return () => { cancelled = true }
  }, [loaded, demo?.activityId])
  if (!loaded) return <div className="flex justify-center p-10"><Spinner /></div>
  return <PlanForm teamId={teamId} demo={demo} activity={loaded.link} isNew={!demo} fromMeeting={fromMeeting} templateId={templateId ?? null} />
}

function PlanForm({ teamId, demo, activity: activityProp, isNew, fromMeeting, templateId }: {
  teamId: string
  demo: (DemoSummary & { attachedNotes?: DemoNoteRef[] }) | undefined
  activity: DemoActivityLink | null
  isNew: boolean
  fromMeeting: DemoMeetingPrefill | undefined
  templateId: string | null
}) {
  const { t, i18n } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  // The activity the demo is planned from. The edit icon on its card changes the activity in a drawer on this page,
  // so the plan being filled in stays as it is; after a save the card is read again (v1.539.0).
  const [activity, setActivity] = useState<DemoActivityLink | null>(activityProp)
  const details = activity?.details ?? null
  const initialDetails = activityProp?.details ?? null
  const [editingActivity, setEditingActivity] = useState(false)
  // The activity the plan was opened from (or a deleted one's replacement): its meeting can't be changed here.
  // v1.576.0: without one, picking a meeting already logged as a demo activity links that activity instead.
  const [lockedActivity, setLockedActivity] = useState(!!activityProp || !!demo?.activityId)
  // v1.542.0: the activity this demo was planned from was deleted; the owner can link another here.
  const [deletedActivity, setDeletedActivity] = useState(demo?.deletedActivity ?? null)
  const fromActivity = !!activity || !!demo?.activityId
  // The meeting the plan is on when nobody has logged it: what its card on the Activities page shows. Set when the
  // plan was opened from a suggested meeting, and (v1.576.0) when a meeting is picked in the Meeting step.
  const [meetingPrefill, setMeetingPrefill] = useState<DemoMeetingPrefill | null>(isNew && !activityProp ? fromMeeting ?? null : null)
  const meetingContext = !activity ? meetingPrefill?.context ?? null : null
  const [options, setOptions] = useState<DemoPlanningOptions | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const meetingCrm = meetingContext?.crm ?? null
  // v1.576.0: the company typed in the deal bar (the demo's title), and the typed deal or "No deal yet".
  const [title, setTitle] = useState(demo?.title ?? '')
  const [dealName, setDealName] = useState(demo?.dealName ?? '')
  const [noDeal, setNoDeal] = useState(demo?.noDeal ?? false)
  const crmProvider = useCrmProvider()
  // The install's CRM connection is saved (Salesforce app or HubSpot key). Unknown while loading counts as saved.
  const sfStatus = useSalesforce().status
  const hsStatus = useCrmMe().status
  const crmConfigured = crmProvider === 'salesforce' ? (sfStatus?.configured ?? true)
    : crmProvider === 'hubspot' ? (hsStatus?.configured ?? true) : false
  const [dealMode, setDealMode] = useState<PlanDealMode>(demo && !demo.crmLink && demo.title.trim() ? 'typed' : 'crm')
  // A meeting's suggested record starts picked, as a snapshot like any record picked here.
  const [crmPick, setCrmPick] = useState<SfSelection | null>(selectionFromLink(demo?.crmLink ?? null) ?? selectionFromMeeting(meetingCrm))
  // The record was picked by the person (not filled in from a meeting): picking another meeting leaves it alone.
  const crmByUser = useRef(!!demo?.crmLink)
  // A CRM pick that would replace typed names waits here for a yes, asked once.
  const [pendingCrm, setPendingCrm] = useState<SfSelection | null>(null)
  const overwriteAsked = useRef(false)
  const [when, setWhen] = useState(toLocalInput(demo?.scheduledStart ?? (isNew ? activity?.scheduledStart : null) ?? fromMeeting?.start ?? null))
  const [minutes, setMinutes] = useState<number | null>(demo ? demo.meetingMinutes : activity?.meetingMinutes ?? (fromMeeting ? meetingMinutesBetween(fromMeeting.start, fromMeeting.end) : 60))
  const [productIds, setProductIds] = useState<string[]>(demo?.products.map((p) => p.id) ?? [])
  const [people, setPeople] = useState<PlanPersonRow[]>(() => planPeopleRows({ customer: demo?.customerPeople ?? [], partner: demo?.partnerPeople ?? [], internal: demo?.internalPeople ?? [] }, details?.invitees ?? [], details?.companyName ?? demo?.crm?.accountName ?? null))
  // Who presents each product; null until changed here, which means you on every product when you are on the call.
  const [presenters, setPresenters] = useState<DemoPresenter[] | null>(demo?.presenters ?? null)
  const [keptRoles, setKeptRoles] = useState<string[]>(() => (demo?.roles ?? []).filter((r) => !(demo?.customerPeople ?? []).some((p) => p.role.toLowerCase() === r.toLowerCase())))
  const [answers, setAnswers] = useState<Record<string, string>>(demo?.discoveryAnswers ?? {})
  // Questions waiting for approval that this demo asks anyway (Quick discovery → Add a Question).
  const [addedQuestions, setAddedQuestions] = useState<string[]>(demo?.discoveryAdded ?? [])
  // The use cases picked for this demo, in order (Deliver The Demo → Script). Empty: the demo runs them all.
  const [script, setScript] = useState<DemoScriptItem[]>(demo?.script ?? [])
  const [painId, setPainId] = useState<string | null>(demo?.painId ?? null)
  const [subtypeId, setSubtypeId] = useState<string | null>(demo ? demo.subtypeId : activity?.subtypeId ?? null)
  const [outcomes, setOutcomes] = useState<ExpectedOutcomeKey[]>(demo?.expectedOutcomes ?? [])
  const [outcomeOther, setOutcomeOther] = useState(demo?.expectedOutcomeOther ?? '')
  const [customOutcomes, setCustomOutcomes] = useState<DemoCustomOutcome[]>(demo?.customOutcomes ?? [])
  const [notes, setNotes] = useState(demo?.notes ?? '')
  const [noteIds, setNoteIds] = useState<string[]>(demo?.attachedNotes?.map((n) => n.id) ?? [])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [template, setTemplate] = useState<DemoTemplate | null>(null)
  const [templateSkipped, setTemplateSkipped] = useState<string[]>([])
  const [templateTouched, setTemplateTouched] = useState(false)
  const [meetings, setMeetings] = useState<DemoMeetingChoice[] | null>(null)
  const [calendar, setCalendar] = useState<DemoMeetingMeta>({ connected: false, canWrite: false })
  const [meetingId, setMeetingId] = useState<string | null>(demo?.meeting?.id ?? fromMeeting?.id ?? null)
  const [block, setBlock] = useState(!!demo?.meeting?.block)
  const [savedWith, setSavedWith] = useState<{ id: string; calendar: DemoCalendarResult } | null>(null)
  // v1.576.0: each meeting's suggested type (the Activities page's), for the meetings nobody has logged.
  const [suggestions, setSuggestions] = useState<Map<string, Suggestion> | null>(null)
  const [suggestionsLoading, setSuggestionsLoading] = useState(false)
  // v1.576.0: a new demo activity filled in from the plan, saved only together with the demo.
  const [teamTypes, setTeamTypes] = useState<ActivityType[] | null>(null)
  const [newActivity, setNewActivity] = useState<{ prefill: CalendarEventPrefill; hidden: boolean } | null>(null)
  const [draft, setDraft] = useState<DeferredActivity | null>(null)
  const draftRef = useRef<DeferredActivity | null>(null)
  // The people rows filled in from a meeting or an activity, so picking another one can replace them.
  const autoPeople = useRef<PlanPersonRow[] | null>(null)
  const peopleFor = useRef<string | null>(null)
  const open = usePlanOpen()
  const openedOnce = useRef(false)
  const statesRef = useRef<Record<DemoPlanSectionKey, PlanStepState> | null>(null)
  // The card opened last: ringed in the stepper and lighting up the timeline.
  const [focus, setFocus] = useState<DemoPlanSectionKey | null>(null)

  useEffect(() => {
    if (lockedActivity) return
    let cancelled = false
    void api.get<DemoMeetingChoice[]>('/api/demos/meetings').then((res) => {
      if (cancelled || !res.data) return
      setMeetings(res.data)
      const meta = res.meta as Partial<DemoMeetingMeta> | undefined
      setCalendar({ connected: !!meta?.connected, canWrite: !!meta?.canWrite })
    })
    return () => { cancelled = true }
  }, [lockedActivity])

  // v1.576.0: the type the Activities page suggests for each meeting nobody has logged (keyword rules, then the AI
  // classifier, answers cached per meeting), so the meeting list can show it and offer only demo types.
  useEffect(() => {
    if (lockedActivity || !calendar.connected) return
    let cancelled = false
    const { from, to } = demoMeetingWindow()
    const params = new URLSearchParams({ teamId, start: from.toISOString(), end: to.toISOString() })
    setSuggestionsLoading(true)
    void api.get<Suggestion[]>(`/api/outlook/suggestions?${params.toString()}`).then((res) => {
      if (cancelled) return
      setSuggestionsLoading(false)
      setSuggestions(new Map((res.data ?? []).map((x) => [x.outlookEventId, x])))
    })
    return () => { cancelled = true }
  }, [lockedActivity, calendar.connected, teamId])

  // A saved demo on a meeting nobody has logged shows that meeting's card once its suggestion is known.
  useEffect(() => {
    if (!suggestions || meetingPrefill || activity || !meetingId) return
    const found = suggestions.get(meetingId)
    if (found) setMeetingPrefill(meetingPrefillFromSuggestion(found))
  }, [suggestions, meetingPrefill, activity, meetingId])

  useEffect(() => {
    let cancelled = false
    void api.get<DemoPlanningOptions>(`/api/demos/options?teamId=${encodeURIComponent(teamId)}`).then((res) => {
      if (cancelled) return
      if (!res.data) { setLoadError(res.error ?? 'errors.network'); return }
      setOptions(res.data)
      // A new demo from an activity starts with the activity's products that can be demoed.
      if (isNew && initialDetails) {
        const offered = new Set(res.data.products.map((p) => p.id))
        setProductIds((ids) => (ids.length > 0 ? ids : initialDetails.products.map((p) => p.id).filter((id) => offered.has(id)).slice(0, MAX_DEMO_PRODUCTS)))
      }
    })
    return () => { cancelled = true }
  }, [teamId, isNew, initialDetails])

  // The meeting's suggested record: Stage, Forecast, Amount and Close as ImpactIQ last stored them.
  useEffect(() => {
    if (!meetingCrm || crmByUser.current) return
    let cancelled = false
    void api.get<DemoCrmSnapshot | null>(`/api/demos/crm-snapshot?type=${encodeURIComponent(meetingCrm.type)}&id=${encodeURIComponent(meetingCrm.id)}`).then((res) => {
      const snap = res.data
      if (cancelled || !snap) return
      setCrmPick((cur) => (cur && cur.id === meetingCrm.id
        ? { ...cur, extra: { ...cur.extra, accountName: cur.extra?.accountName ?? snap.accountName, stageName: snap.salesStage, forecastCategoryName: snap.forecastCategory, amount: snap.amount, closeDate: snap.closeDate, ownerName: snap.ownerName } }
        : cur))
    })
    return () => { cancelled = true }
  }, [meetingCrm])

  // The meeting's invitees, sorted into ours and theirs once the internal domains are known.
  const meetingDetails: DemoActivityDetails | null = useMemo(() => {
    if (!meetingContext || !meetingPrefill) return null
    const domains = options?.internalDomains ?? []
    const minutesOf = meetingMinutesBetween(meetingPrefill.start, meetingPrefill.end)
    const link = linkFromSelection(crmPick) ?? linkFromSelection(selectionFromMeeting(meetingContext.crm))
    return {
      typeName: meetingContext.typeName, typeColor: meetingContext.typeColor, status: 'draft', subtypeName: null,
      start: meetingPrefill.start, end: meetingPrefill.end, effortHours: Math.round((minutesOf / 60) * 100) / 100,
      meetingSubject: meetingPrefill.title, isPrivateMeeting: meetingPrefill.title === null, meetingOwner: meetingContext.meetingOwner,
      crm: link, companyName: demoCompanyName(link), products: [],
      invitees: meetingContext.attendees.map((a) => ({ name: a.name, email: a.email, internal: isInternalEmail(a.email, domains), addedInImpactIQ: false })),
      notes: '',
    }
  }, [meetingContext, meetingPrefill, options?.internalDomains, crmPick])
  // The meeting's invitees fill Who is on the call while it is empty or still holds the last meeting's people.
  useEffect(() => {
    if (!meetingDetails || !options || !meetingPrefill || peopleFor.current === meetingPrefill.id) return
    peopleFor.current = meetingPrefill.id
    setPeople((rows) => {
      if (rows.length > 0 && rows !== autoPeople.current) return rows
      const next = planPeopleRows({ customer: [], internal: [] }, meetingDetails.invitees, meetingDetails.companyName)
      autoPeople.current = next
      return next
    })
  }, [meetingDetails, options, meetingPrefill])

  // v1.576.0: a new plan opens step 1 only; a saved demo opens its first unfinished step. Nothing else is remembered.
  useEffect(() => {
    if (!options || openedOnce.current || !statesRef.current) return
    openedOnce.current = true
    const states = statesRef.current
    const first = isNew ? 'meeting' : PLAN_STEP_ORDER.find((st) => states[st] !== 'done') ?? 'meeting'
    open.only([`phase:${phaseOf(first)}`, `step:${first}`])
    if (!isNew) setFocus(first)
    // open is a new object each render; this runs once, when the form first has its options.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, isNew])

  const [startTemplate, setStartTemplate] = useState<DemoTemplate | null>(null)
  useEffect(() => {
    if (!templateId || !isNew) return
    let cancelled = false
    void api.get<DemoTemplate[]>(`/api/demos/templates?teamId=${encodeURIComponent(teamId)}`).then((res) => {
      if (!cancelled) setStartTemplate(res.data?.find((x) => x.id === templateId) ?? null)
    })
    return () => { cancelled = true }
  }, [templateId, teamId, isNew])
  useEffect(() => {
    if (!startTemplate || !options) return
    applyTemplate(startTemplate)
    setStartTemplate(null)
    // applyTemplate reads the form's state of this render; it runs once per template.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTemplate, options])

  const retired = useMemo(() => (demo?.products ?? []).filter((p) => options && !options.products.some((o) => o.id === p.id)), [demo, options])
  const productSteps = useMemo(() => (options?.products ?? []).filter((p) => productIds.includes(p.id)).flatMap((p) => p.steps), [options, productIds])
  // Use cases in the order the products were picked; the script kept to the ones still on offer.
  const scriptUseCases = useMemo(() => productIds.flatMap((id) => (options?.scriptUseCases ?? []).filter((u) => u.productId === id)), [options, productIds])
  const shownScript = useMemo(() => scriptForProducts(script, scriptUseCases, productIds, productSteps).filter((i) => scriptItemTime(i.useCaseId, productSteps).steps > 0), [script, scriptUseCases, productIds, productSteps])
  const plan = useMemo(() => buildDemoPlan(productIds, (options?.products ?? []).flatMap((p) => p.steps), minutes, shownScript), [productIds, options, minutes, shownScript])
  const productNames = useMemo(() => new Map([...(options?.products ?? []), ...retired].map((p) => [p.id, p.name])), [options, retired])
  const pains = useMemo(() => painsForProducts(options?.pains ?? [], productIds), [options, productIds])
  const offeredOutcomes = useMemo(() => painsForProducts(options?.outcomes ?? [], productIds), [options, productIds])
  const roleGroups = useMemo(() => groupDemoRoles(options?.roles ?? []).map((g) => ({ group: g.group, labels: g.roles.map((r) => r.label) })), [options])
  // Every question of the picked products, the ones waiting for approval included.
  const productQuestions = useMemo(() => {
    const order = new Map(productIds.map((id, i) => [id, i]))
    // The picked products' questions in their order, then the ones kept for All products.
    const rank = (productId: string | null): number | undefined => (productId === null ? productIds.length : order.get(productId))
    if (productIds.length === 0) return []
    return (options?.discovery ?? []).filter((q) => rank(q.productId) !== undefined).sort((a, b) => rank(a.productId)! - rank(b.productId)! || a.position - b.position)
  }, [options, productIds])
  const questions = useMemo(() => planDiscoveryQuestions(productQuestions, addedQuestions), [productQuestions, addedQuestions])
  const availableQuestions = useMemo(() => productQuestions.filter((q) => !questions.includes(q)), [productQuestions, questions])
  // Answers whose question was deleted since: shown read only with the text the demo kept.
  const keptAnswers = useMemo(() => {
    if (!options || !demo) return []
    const known = new Set(options.discovery.map((q) => q.id))
    return Object.entries(answers).flatMap(([id, answer]) => {
      const question = demo.discoveryQuestions[id]
      return !known.has(id) && question ? [{ id, question, answer }] : []
    })
  }, [options, demo, answers])
  const answerQuestion = (id: string, label: string | null) => setAnswers((a) => (label ? { ...a, [id]: label } : Object.fromEntries(Object.entries(a).filter(([k]) => k !== id))))
  const stepFlags = useMemo(() => discoveryStepFlags(plan.steps, questions, answers), [plan.steps, questions, answers])
  const painGone = !!demo?.painLabel && painId === demo.painId && !pains.some((p) => p.id === painId)
  const subtypes = options?.subtypes ?? []
  const subtype = subtypeId ? subtypes.find((s) => s.id === subtypeId) ?? null : null
  const subtypeKept = !!demo?.subtypeName && subtypeId === demo.subtypeId && !subtype
  const subtypeLocked = demo ? demo.subtypeFromActivity : !!activity?.subtypeId && !!subtype

  // v1.576.0: each meeting's type for the meeting list: the logged activity's, else the one the Activities page suggests.
  const meetingTypes = useMemo(() => {
    const map = new Map<string, PlanMeetingType>()
    for (const m of meetings ?? []) {
      if (m.activity) {
        map.set(m.id, {
          name: m.activity.typeName, color: m.activity.typeColor, icon: m.activity.typeIcon, isDemo: m.activity.isDemoType, logged: true,
          hasDemo: !!m.activity.demoId && m.activity.demoId !== demo?.id,
        })
        continue
      }
      const found = suggestions?.get(m.id)
      if (!found) continue
      const none = found.isNonActivitySuggestion
      map.set(m.id, {
        name: none ? t('demos.meeting.non_activity') : found.suggestedActivityTypeName,
        color: none ? null : found.suggestedActivityTypeColor, icon: none ? 'CalendarOff' : found.suggestedActivityTypeIcon,
        isDemo: !none && !!found.suggestedActivityTypeIsDemo, logged: false, hasDemo: false,
      })
    }
    return map
  }, [meetings, suggestions, demo?.id, t])

  if (loadError) return <div className={ERROR_BOX}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(loadError, { defaultValue: loadError })}</span></div>
  if (!options) return <div className="flex justify-center p-10"><Spinner /></div>
  if (savedWith) {
    return (
      <div className={cn(CARD, 'mx-auto flex w-full max-w-xl flex-col items-start gap-3')}>
        <p className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.meeting.saved')}</p>
        <div className={ERROR_BOX}><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(`demos.meeting.calendar_${savedWith.calendar}`)}</span></div>
        <Link to={`/demos/${savedWith.id}`} className={buttonVariants({ size: 'sm' })}><ArrowRight className="h-3.5 w-3.5" />{t('demos.meeting.open_demo')}</Link>
      </div>
    )
  }

  const toggleProduct = (id: string) => {
    const adding = !productIds.includes(id)
    setProductIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
    // A product added later gets you as presenter when you present something already.
    if (adding) setPresenters((list) => (list && list.some((p) => p.kind === 'owner') ? [...list, { productId: id, kind: 'owner', name: '' }] : list))
  }
  const toggleCustomOutcome = (o: DemoCustomOutcome) => setCustomOutcomes((list) => (list.some((x) => x.id === o.id) ? list.filter((x) => x.id !== o.id) : [...list, o]))
  const toggleOutcome = (key: ExpectedOutcomeKey) => setOutcomes((list) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]))
  const peopleBody = planPeopleBody(people, keptRoles)
  const you = options.you
  const inviteDetails = details ?? meetingDetails
  const youOnCall = ownerOnCall(you, inviteDetails?.invitees ?? [], inviteDetails?.meetingOwner ?? null)
  const presenterChoices = presenterOptions(people, you)
  const shownPresenters = planPresentersBody(presenters ?? initialPresenters(null, productIds, youOnCall), productIds, presenterChoices)
  const productsCovered = productIds.filter((id) => shownPresenters.some((p) => p.productId === id)).length
  const presenterName = (p: { kind: DemoPresenter['kind']; name: string }) => (p.kind === 'owner' ? t('demos.plan_page.presenters_you') : p.name)
  const timelinePresenters = new Map<string, TimelinePresenter[]>(productIds.map((id) => [id, shownPresenters.filter((p) => p.productId === id).map((p) => ({
    key: presenterKey(p), label: p.kind === 'owner' ? `${t('demos.plan_page.presenters_you')} (${you.name})` : p.name,
    initials: initialsOf(p.kind === 'owner' ? you.name : p.name), partner: p.kind === 'partner',
  }))]))

  // Starting from a template replaces the form's choices. Roles the template
  // names wait beside the people until someone is given them.
  function applyTemplate(next: DemoTemplate | null) {
    setTemplate(next)
    setTemplateTouched(true)
    setTemplateSkipped([])
    if (!next || !options) return
    const c = demoTemplateChoices(next, options.products.map((p) => p.id), options.pains, MAX_DEMO_PRODUCTS, activity ? activity.meetingMinutes : meetingId ? minutes : undefined, options.subtypes, options.outcomes, options.discovery, options.scriptUseCases)
    setProductIds(c.productIds)
    setMinutes(c.meetingMinutes)
    setPainId(c.painId)
    setKeptRoles(c.roles.filter((r) => !people.some((p) => p.side === 'customer' && p.role.toLowerCase() === r.toLowerCase())))
    setOutcomes(c.expectedOutcomes)
    setOutcomeOther(c.expectedOutcomeOther)
    setCustomOutcomes(c.customOutcomeIds.flatMap((id) => { const o = options.outcomes.find((x) => x.id === id); return o ? [{ id: o.id, label: o.label }] : [] }))
    setAddedQuestions(c.discoveryAdded)
    setScript(c.script)
    setNotes(c.notes)
    if (c.subtypeId) setSubtypeId(c.subtypeId)
    setTemplateSkipped(c.skippedProducts)
  }

  // v1.576.0: only a meeting of a demo type can be picked (the list grays the rest out). One logged as an activity
  // links that activity, as if Plan Demo had been clicked on it; one nobody has logged fills the left card from what
  // the Activities page suggests for it, and its record when none was picked by hand.
  async function pickMeeting(id: string) {
    const picked = (meetings ?? []).find((m) => m.id === id) ?? null
    setMeetingId(picked ? picked.id : id || null)
    if (!picked) {
      if (!id) {
        setMeetingPrefill(null)
        if (!lockedActivity) setActivity(null)
      }
      return
    }
    setWhen(toLocalInput(picked.start))
    setMinutes(picked.minutes)
    setBlock(false)
    if (picked.activity && !lockedActivity) {
      setMeetingPrefill(null)
      const res = await api.get<DemoActivityLink>(`/api/demos/activity/${encodeURIComponent(picked.activity.id)}`)
      if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
      const link = res.data
      setActivity(link)
      if (link.subtypeId) setSubtypeId(link.subtypeId)
      const d = link.details
      if (d) {
        peopleFor.current = `activity:${link.activityId}`
        setPeople((rows) => {
          if (rows.length > 0 && rows !== autoPeople.current) return rows
          const next = planPeopleRows({ customer: [], internal: [] }, d.invitees, d.companyName)
          autoPeople.current = next
          return next
        })
      }
      return
    }
    if (!lockedActivity) setActivity(null)
    const found = suggestions?.get(picked.id)
    const prefill: DemoMeetingPrefill = found ? meetingPrefillFromSuggestion(found) : { id: picked.id, title: picked.subject, start: picked.start, end: picked.end }
    setMeetingPrefill(prefill)
    const crm = prefill.context?.crm ?? null
    const typedEmpty = !title.trim() && !dealName.trim()
    if (crm && hasCrm && !crmByUser.current && (dealMode === 'crm' || typedEmpty)) {
      setCrmPick(selectionFromMeeting(crm))
      setDealMode('crm')
      if (crm.type === 'Opportunity') setNoDeal(false)
    } else if (crm && typedEmpty) {
      // Typing only (no CRM connection, or the typed mode is on): the meeting's suggested names fill the empty fields.
      setTitle((demoCompanyName(linkFromSelection(selectionFromMeeting(crm))) ?? '').slice(0, DEMO_TITLE_MAX))
      if (crm.type === 'Opportunity') { setDealName(crm.name.slice(0, DEAL_NAME_MAX)); setNoDeal(false) }
    }
  }

  // Picking a CRM record names the demo after its company. Names typed by hand are replaced only after a yes.
  function pickCrm(s: SfSelection | null) {
    if (s && !overwriteAsked.current) {
      const company = demoCompanyName(linkFromSelection(s)) ?? ''
      const deal = s.type === 'Opportunity' ? s.name : ''
      const typedCompany = title.trim()
      const typedDeal = dealName.trim()
      if ((typedCompany && company && typedCompany !== company) || (typedDeal && deal && typedDeal !== deal)) { setPendingCrm(s); return }
    }
    applyCrm(s)
  }
  function applyCrm(s: SfSelection | null) {
    crmByUser.current = !!s
    setCrmPick(s)
    setPendingCrm(null)
    if (!s) return
    const company = demoCompanyName(linkFromSelection(s))
    if (company) setTitle(company.slice(0, DEMO_TITLE_MAX))
    if (s.type === 'Opportunity') { setDealName(s.name.slice(0, DEAL_NAME_MAX)); setNoDeal(false) }
  }
  // Typing starts from the names the record gave, so nothing has to be typed twice.
  function changeMode(next: PlanDealMode) {
    if (next === 'typed' && crmPick) {
      const link = linkFromSelection(crmPick)
      if (!title.trim()) setTitle((demoCompanyName(link) ?? '').slice(0, DEMO_TITLE_MAX))
      if (!dealName.trim() && link?.type === 'Opportunity') setDealName(link.name.slice(0, DEAL_NAME_MAX))
    }
    setPendingCrm(null)
    setDealMode(next)
  }

  async function openNewActivity() {
    if (newActivity) { setNewActivity({ ...newActivity, hidden: false }); return }
    let types = teamTypes
    if (!types) {
      const res = await api.get<ActivityType[]>(`/api/teams/${encodeURIComponent(teamId)}/activity-types`)
      if (!res.data) { setFormError(res.error ?? 'errors.network'); return }
      types = res.data
      setTeamTypes(types)
    }
    const demoTypes = types.filter((x) => x.isDemoType)
    if (demoTypes.length === 0) { setFormError('demos.plan_page.new_activity_no_type'); return }
    const m = meetingPrefill
    const found = m ? suggestions?.get(m.id) : undefined
    const startIso = m?.start ?? fromLocalInput(when) ?? new Date().toISOString()
    const endIso = m?.end ?? new Date(Date.parse(startIso) + (minutes ?? 60) * 60_000).toISOString()
    const typeId = found?.suggestedActivityTypeId && demoTypes.some((x) => x.id === found.suggestedActivityTypeId) ? found.suggestedActivityTypeId : demoTypes[0]!.id
    setNewActivity({
      hidden: false,
      prefill: {
        outlookEventId: m?.id ?? '',
        title: m?.title ?? companyName,
        startDatetime: startIso,
        endDatetime: endIso,
        activityTypeId: typeId,
        ...(found?.meetingOwner ? { meetingOwner: found.meetingOwner } : {}),
        meetingOwnerEmail: found?.organizerEmail ?? null,
        attendees: found && !found.isPrivate ? found.attendees ?? [] : [],
        isPrivate: found?.isPrivate ?? false,
        crm: dealModeShown === 'crm' ? crmPick : null,
      },
    })
  }
  function discardNewActivity() {
    draftRef.current = null
    setDraft(null)
    setNewActivity(null)
  }

  // v1.576.0: the company and the deal. From a linked activity (or the new one waiting to be saved) they come from its
  // record; otherwise from the record picked in the bar, or typed there. Typed names have no Stage or Forecast.
  const hasCrm = crmConfigured
  const activityMode = fromActivity || !!draft
  const dealModeShown: PlanDealMode = !hasCrm ? 'typed' : dealMode
  const draftLink = draft ? linkFromSelection(draft.crm) : null
  const crmLink = activityMode || dealModeShown === 'typed' ? null : linkFromSelection(crmPick)
  const actCrm = details?.crm ?? draftLink
  const deal: PlanDealInfo | null = actCrm
    ? { companyName: details?.crm ? details.companyName : demoCompanyName(actCrm), recordType: actCrm.type, recordName: actCrm.name, salesStage: actCrm.salesStage, forecastCategory: actCrm.forecastCategory, amount: actCrm.amount, closeDate: actCrm.closeDate, source: 'activity' }
    : crmLink
      ? { companyName: demoCompanyName(crmLink), recordType: crmLink.type, recordName: crmLink.name, salesStage: crmLink.salesStage, forecastCategory: crmLink.forecastCategory, amount: crmLink.amount, closeDate: crmLink.closeDate, source: 'demo' }
      : fromActivity && demo?.crm?.whatName
        ? { companyName: demo.crm.accountName, recordType: demo.crm.whatType, recordName: demo.crm.whatName, salesStage: demo.crm.salesStage, forecastCategory: demo.crm.forecastCategory, amount: demo.crm.amount, closeDate: demo.crm.closeDate, source: demo.crm.source }
        : null
  const dealIsOpp = deal?.recordType === 'Opportunity'
  const typingAllowed = activityMode || dealModeShown === 'typed'
  const companyName = (deal?.companyName?.trim() || (typingAllowed ? title.trim() : '')).slice(0, DEMO_TITLE_MAX)
  const typedDeal = typingAllowed && !dealIsOpp ? dealName.trim() : ''
  const dealText = dealIsOpp ? deal?.recordName ?? '' : noDeal ? t('demos.plan_page.deal_none') : typedDeal
  const dealGiven = !!dealText

  const minutesValid = minutes === null || (Number.isInteger(minutes) && minutes >= MIN_MEETING_MINUTES && minutes <= MAX_MEETING_MINUTES)
  const subtypeMissing = !(subtypes.length === 0 || subtype || subtypeKept || subtypeLocked)
  const noRole = peopleWithoutRole(people)
  const answered = questions.filter((q) => answers[q.id]).length
  const missing = [
    ...(companyName ? [] : [t('demos.plan_page.deal_company_label')]),
    ...(dealGiven ? [] : [t('demos.plan_page.deal_deal_label')]),
    ...(subtypeMissing ? [t('demos.form.field_subtype')] : []),
    ...(minutesValid ? [] : [t('demos.form.field_length')]),
    ...(productIds.length > 0 ? [] : [t('demos.form.field_products')]),
    ...noRole.map((r) => t('demos.plan_page.ready_no_role', { name: r.name })),
  ]
  const states: Record<DemoPlanSectionKey, PlanStepState> = {
    meeting: !subtypeMissing && minutesValid ? 'done' : 'todo',
    products: productIds.length > 0 ? 'done' : 'todo',
    people: people.length === 0 && keptRoles.length === 0 ? 'todo' : noRole.length > 0 ? 'partial' : 'done',
    discovery: questions.length > 0 && answered === questions.length ? 'done' : answered > 0 ? 'partial' : 'todo',
    pain: painId || outcomes.length > 0 || customOutcomes.length > 0 ? 'done' : 'todo',
    presenters: productIds.length > 0 && productsCovered === productIds.length ? 'done' : productsCovered > 0 ? 'partial' : 'todo',
    notes: notes.trim() || noteIds.length > 0 ? 'done' : 'todo',
    script: shownScript.length > 0 ? 'done' : 'todo',
  }
  statesRef.current = states
  const done = [
    ...(companyName ? [t('demos.plan_page.ready_company', { name: companyName })] : []),
    ...(dealGiven ? [t('demos.plan_page.ready_deal', { name: dealText })] : []),
    ...(productIds.length > 0 ? [t('demos.plan_page.ready_products', { count: productIds.length, steps: plan.steps.length })] : []),
    ...(people.length > 0 && noRole.length === 0 ? [t('demos.plan_page.ready_people', { count: people.length })] : []),
    ...(answered > 0 ? [t('demos.plan_page.focus_count', { answered, total: questions.length })] : []),
  ]
  // Back (and Cancel) return where Plan a Demo was opened from: the Activities
  // week its Plan Demo button was on, else the demo being changed, else Demos.
  const returnTo = demo ? null : readPlanReturnTo(location.state)
  const backTo = returnTo ?? (demo ? `/demos/${demo.id}` : '/demos')
  const backLabel = t(returnTo ? 'demos.plan_page.back_to_activities' : demo ? 'demos.plan_page.back_to_demo' : 'demos.plan_page.back_to_demos')
  const selectedPain = pains.find((p) => p.id === painId)?.label ?? (painGone ? demo?.painLabel ?? null : null)
  const minutesText = minutes === null ? t('demos.form.length_none') : t('demos.minutes', { count: minutes })
  const productText = productIds.map((id) => productNames.get(id) ?? '').filter(Boolean).join(', ')
  const summaries: Record<DemoPlanSectionKey, string> = {
    meeting: [companyName || t('demos.plan_page.summary_no_name'), minutesText, subtype?.name ?? (subtypeKept ? demo?.subtypeName : null)].filter(Boolean).join(' · '),
    products: productIds.length === 0 ? t('demos.plan_page.summary_no_products') : `${productText} · ${t('demos.plan_page.summary_steps_fit', { count: plan.steps.length })}`,
    people: people.length === 0 ? t('demos.plan_page.summary_no_people') : noRole.length > 0 ? t('demos.plan_page.summary_people_missing', { count: people.length, missing: noRole.length }) : t('demos.plan_page.summary_people', { count: people.length }),
    discovery: questions.length === 0 ? t('demos.plan_page.discovery_empty_short') : t('demos.plan_page.focus_count', { answered, total: questions.length }),
    pain: [selectedPain, ...outcomes.map((k) => t(`demos.outcome.${k}`)), ...customOutcomes.map((o) => o.label)].filter(Boolean).join(' · ') || t('demos.plan_page.summary_nothing'),
    presenters: productIds.length === 0
      ? t('demos.plan_page.summary_no_products')
      : shownPresenters.length === 0
        ? t('demos.plan_page.summary_no_presenters')
        : `${[...new Map(shownPresenters.map((p) => [presenterKey(p), presenterName(p)])).values()].join(', ')} · ${t('demos.plan_page.summary_presenters_covered', { covered: productsCovered, total: productIds.length })}`,
    notes: notes.trim() ? notes.trim().slice(0, 80) : noteIds.length > 0 ? t('demos.plan_page.summary_notes_attached', { count: noteIds.length }) : t('demos.plan_page.summary_nothing'),
    script: shownScript.length === 0
      ? t('demos.script.summary_none')
      : t('demos.script.summary', { count: shownScript.length, minutes: shownScript.reduce((n, i) => n + scriptItemTime(i.useCaseId, productSteps, i.skipStepIds).minutes, 0) }),
  }
  const phaseSummary = { setup: `${summaries.meeting} · ${productText || t('demos.plan_page.summary_no_products')}`, audience: `${summaries.people} · ${summaries.presenters}`, shape: `${summaries.discovery} · ${summaries.pain}`, deliver: summaries.script }

  function pickStep(step: DemoPlanSectionKey) {
    open.open([`phase:${phaseOf(step)}`, `step:${step}`])
    setFocus(step)
    requestAnimationFrame(() => document.getElementById(`demo-plan-${step}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }
  function toggleStep(step: DemoPlanSectionKey) {
    const wasOpen = open.isOpen(`step:${step}`)
    open.toggle(`step:${step}`)
    setFocus(wasOpen ? (focus === step ? null : focus) : step)
  }
  const allKeys = [...PLAN_PHASES.map((p) => `phase:${p.key}`), ...PLAN_STEP_ORDER.map((s) => `step:${s}`)]

  async function save() {
    if (missing.length > 0) return
    setSaving(true)
    setFormError(null)
    // v1.576.0: a new activity filled in from the plan is saved first, then the demo is planned from it; if the demo
    // can't be saved, the new activity is removed again, so a cancelled or failed plan never leaves one behind.
    let createdId: string | null = null
    if (draft) {
      const made = await draft.run()
      if ('error' in made) { setSaving(false); setFormError(made.error); return }
      createdId = made.id
    }
    const activityId = createdId ?? activity?.activityId ?? null
    const linkAfter = !!demo && !demo.activityId && !!activityId
    const body = {
      title: companyName,
      dealName: dealIsOpp ? null : typedDeal || null,
      noDeal: !dealIsOpp && noDeal,
      productIds,
      meetingMinutes: minutes,
      scheduledStart: fromLocalInput(when),
      ...(painGone ? {} : { painId }),
      roles: peopleBody.roles,
      customerPeople: peopleBody.customerPeople,
      internalPeople: peopleBody.internalPeople,
      partnerPeople: peopleBody.partnerPeople,
      presenters: shownPresenters,
      expectedOutcomes: outcomes,
      expectedOutcomeOther: outcomes.includes('other') ? outcomeOther.trim() : '',
      customOutcomeIds: customOutcomes.map((o) => o.id),
      notes,
      noteIds,
      // Only answers to questions of the products still picked.
      discoveryAnswers: Object.fromEntries([...questions.filter((q) => answers[q.id]).map((q) => [q.id, answers[q.id]!] as const), ...keptAnswers.map((k) => [k.id, k.answer] as const)]),
      discoveryAdded: addedQuestions.filter((id) => questions.some((q) => q.id === id)),
      script: shownScript,
      ...(activityId ? {} : { crmLink }),
      ...(demo && !templateTouched ? {} : { templateId: template?.id ?? null }),
      ...(subtypeKept || demo?.subtypeFromActivity ? {} : { subtypeId: subtype?.id ?? null }),
      ...(activityId ? {} : { outlookEventId: meetingId, calendarBlock: !meetingId && block && !!when && minutes !== null }),
    }
    let res = demo
      ? await api.patch<DemoSummary>(`/api/demos/${demo.id}`, body)
      : await api.post<DemoSummary>('/api/demos', { ...body, teamId, activityId })
    // A saved demo with no activity takes the one picked (or made) here through the link route.
    if (res.data && demo && linkAfter) res = await api.put<DemoSummary>(`/api/demos/${demo.id}/activity`, { activityId })
    if (!res.data && createdId) await api.delete(`/api/activities/${encodeURIComponent(createdId)}?deleteNotes=1&deleteOutlookEvent=1`)
    setSaving(false)
    if (!res.data) { setFormError(res.error === 'errors.demos.meeting_not_available' ? 'demos.meeting.gone' : res.error ?? 'errors.network'); return }
    const result = (res.meta as { calendar?: DemoCalendarResult } | undefined)?.calendar
    if (result === 'failed' || result === 'reconnect') { setSavedWith({ id: res.data.id, calendar: result }); return }
    navigate(`/demos/${res.data.id}`)
  }

  function cardBody(step: DemoPlanSectionKey) {
    switch (step) {
      case 'meeting':
        return (
          <PlanMeetingFields
            activityMeeting={lockedActivity ? { subject: details?.meetingSubject ?? null, isPrivate: !!details?.isPrivateMeeting } : null}
            subtypes={subtypes} subtypeValue={subtypeKept ? '__kept' : subtype?.id ?? ''} subtypeRequired={subtypes.length > 0 && !subtypeLocked}
            subtypeLocked={subtypeLocked} keptSubtypeName={subtypeKept ? demo?.subtypeName ?? null : null} showSubtype={subtypes.length > 0 || subtypeKept || subtypeLocked}
            onSubtype={(v) => setSubtypeId(v === '__kept' ? demo?.subtypeId ?? null : v || null)}
            meetings={meetings} calendar={calendar} meetingId={meetingId} meetingKnown={!!meetingId && (meetings ?? []).some((m) => m.id === meetingId)}
            ownDemoId={demo?.id ?? null} ownMeetingId={demo?.meeting?.id ?? null} onMeeting={(id) => void pickMeeting(id)}
            meetingTypes={meetingTypes} meetingTypesLoading={suggestionsLoading}
            meetingLockedReason={draft ? 'demos.plan_page.new_activity_locks_meeting' : null} timeLocked={!!activity || !!draft}
            when={when} onWhen={setWhen} minutes={minutes} onMinutes={setMinutes} block={block} onBlock={setBlock}
          />
        )
      case 'products':
        return <PlanProducts products={[...options!.products, ...retired.map((p) => ({ ...p, tagline: '', steps: [] as DemoPlanningOptions['products'][number]['steps'], gone: true }))]} picked={productIds} onToggle={toggleProduct} />
      case 'people':
        return <PlanPeople rows={people} onChange={setPeople} roleGroups={roleGroups} personas={options?.roles ?? []} keptRoles={keptRoles} onDropKeptRole={(r) => setKeptRoles((list) => list.filter((x) => x !== r))} fromActivity={fromActivity} />
      case 'discovery':
        return (
          <PlanDiscovery
            questions={questions}
            answers={answers}
            productNames={productNames}
            kept={keptAnswers}
            onAnswer={answerQuestion}
            add={{
              teamId,
              products: productIds.flatMap((id) => (options?.products ?? []).filter((p) => p.id === id).map((p) => ({ id: p.id, name: p.name }))),
              available: availableQuestions,
              onAdd: (id) => setAddedQuestions((list) => (list.includes(id) ? list : [...list, id])),
              onRemove: (id) => { setAddedQuestions((list) => list.filter((x) => x !== id)); answerQuestion(id, null) },
              onCreated: (q) => {
                setOptions((o) => (o ? { ...o, discovery: [...o.discovery, q] } : o))
                setAddedQuestions((list) => [...list, q.id])
              },
              onDelete: async (q) => {
                const res = await api.delete<{ id: string }>(`/api/demos/content/discovery-questions/${q.id}`)
                if (!res.data) return res.error ?? 'errors.network'
                setOptions((o) => (o ? { ...o, discovery: o.discovery.filter((x) => x.id !== q.id) } : o))
                setAddedQuestions((list) => list.filter((x) => x !== q.id))
                return null
              },
            }}
          />
        )
      case 'pain':
        return <PlanGoal pains={pains} painId={painId} keptPainLabel={painGone ? demo?.painLabel ?? null : null} onPain={setPainId} teamId={teamId} productIds={productIds} onPainCreated={(p) => { setOptions((o) => (o ? { ...o, pains: [...o.pains, p] } : o)); setPainId(p.id) }} onPainDeleted={(id) => { setOptions((o) => (o ? { ...o, pains: o.pains.filter((x) => x.id !== id) } : o)); setPainId((cur) => (cur === id ? null : cur)) }} outcomes={outcomes} onToggleOutcome={toggleOutcome} outcomeOther={outcomeOther} onOutcomeOther={setOutcomeOther} addedOutcomes={(
          <PlanOutcomes
            offered={offeredOutcomes}
            picked={customOutcomes}
            onToggle={toggleCustomOutcome}
            teamId={teamId}
            productIds={productIds}
            onCreated={(o) => { setOptions((cur) => (cur ? { ...cur, outcomes: [...cur.outcomes, o] } : cur)); setCustomOutcomes((list) => [...list, { id: o.id, label: o.label }]) }}
            onDeleted={(id) => { setOptions((cur) => (cur ? { ...cur, outcomes: cur.outcomes.filter((x) => x.id !== id) } : cur)); setCustomOutcomes((list) => list.filter((x) => x.id !== id)) }}
          />
        )} />
      case 'presenters':
        return (
          <PlanPresenters
            products={productIds.map((id) => {
              const steps = plan.steps.filter((st) => st.productId === id)
              return { id, name: productNames.get(id) ?? '', steps: steps.length, minutes: steps.reduce((sum, st) => sum + st.durationMinutes, 0) }
            })}
            options={presenterChoices}
            presenters={shownPresenters}
            onChange={setPresenters}
          />
        )
      case 'script':
        return (
          <PlanScript
            useCases={scriptUseCases} steps={productSteps} script={shownScript} onChange={setScript}
            productIds={productIds} productNames={productNames}
            recommend={{ painId: painGone ? null : painId, outcomeKeys: outcomes, outcomeIds: customOutcomes.map((o) => o.id) }}
            opening={plan.steps.find((st) => st.role === 'opening') ?? null} closing={plan.steps.find((st) => st.role === 'closing') ?? null}
            clock={{ reserveMinutes: plan.reserveMinutes, plannedMinutes: plan.plannedMinutes, budgetMinutes: plan.budgetMinutes }}
          />
        )
      case 'notes':
        return <PlanNotes notes={notes} onNotes={setNotes} noteIds={noteIds} onNoteIds={setNoteIds} attached={demo?.attachedNotes ?? []} />
    }
  }

  // v1.576.0: a new demo activity for this plan, filled in in the activity drawer and saved with the demo.
  // Icon only on the meeting card, where the heading column is narrow; labelled on the blank card.
  const newActivityButton = (compact: boolean): React.ReactNode => (!lockedActivity && !activity && !draft
    ? (
      <button
        type="button" onClick={() => void openNewActivity()} title={t('demos.plan_page.new_activity_hint')}
        aria-label={compact ? t('demos.plan_page.new_activity') : undefined}
        className={cn('-mr-1 -mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md border border-gray-300 bg-white text-[11px] font-medium hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:hover:bg-gray-700', compact ? 'p-1' : 'px-2 py-0.5', THEME_TEXT)}
      >
        <FilePlus2 className="h-3.5 w-3.5" />{!compact && t('demos.plan_page.new_activity')}
      </button>
    )
    : null)

  // Back is a bold icon at the start of the deal bar; its tooltip says where it goes.
  const backLink = (
    <Link to={backTo} title={backLabel} aria-label={backLabel} className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-gray-100 dark:hover:bg-gray-700', THEME_TEXT)}>
      <ArrowLeft className="h-5 w-5" strokeWidth={2.75} />
    </Link>
  )

  return (
    <div className="flex w-full flex-col gap-3">
      <PlanDealBar
        deal={deal}
        leading={backLink}
        picker={activityMode ? null : { teamId, onPick: pickCrm }}
        mode={activityMode ? 'typed' : dealModeShown}
        {...(!activityMode && hasCrm ? { onMode: changeMode } : {})}
        typed={{
          company: title, deal: dealName, noDeal,
          onCompany: setTitle,
          onDeal: (v) => { setDealName(v); if (v.trim()) setNoDeal(false) },
          onNoDeal: setNoDeal,
        }}
        {...(fromActivity ? { emptyText: t('demos.plan_page.deal_none_activity') } : {})}
      />
      {pendingCrm && (
        <div role="alertdialog" aria-label={t('demos.plan_page.deal_overwrite_title')} className="flex flex-wrap items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">{t('demos.plan_page.deal_overwrite', { company: title.trim() || '—', deal: dealName.trim() || '—' })}</span>
          <Button size="sm" onClick={() => { overwriteAsked.current = true; applyCrm(pendingCrm) }}><CheckCircle2 className="h-3.5 w-3.5" />{t('demos.plan_page.deal_overwrite_yes')}</Button>
          <Button size="sm" variant="outline" onClick={() => setPendingCrm(null)}><X className="h-3.5 w-3.5" />{t('common.cancel')}</Button>
        </div>
      )}
      <PlanStepper states={states} focus={focus} onPick={pickStep} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)_minmax(15rem,1fr)]">
        <div className="flex min-w-0 flex-col gap-3">
          {details && activity && (
            <PlanActivityPanel
              title={activity.title}
              details={details}
              onEdit={() => setEditingActivity(true)}
            />
          )}
          {editingActivity && activity && (
            <PlanActivityEdit
              activityId={activity.activityId}
              teamId={activity.teamId}
              start={activity.scheduledStart}
              onClose={() => setEditingActivity(false)}
              onSaved={() => {
                void api.get<DemoActivityLink>(`/api/demos/activity/${encodeURIComponent(activity.activityId)}`).then((res) => {
                  if (res.data) setActivity(res.data)
                })
              }}
            />
          )}
          {meetingDetails && meetingPrefill && (
            <PlanActivityPanel kind="meeting" title={meetingPrefill.title ?? t('demos.meeting.private')} details={meetingDetails} action={newActivityButton(true)} />
          )}
          {draft && (
            <section className={cn(CARD, 'flex flex-col gap-1.5')}>
              <div className="flex items-start justify-between gap-2">
                <p className={cn('flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide', THEME_TEXT)}><FilePlus2 className="h-3.5 w-3.5" />{t('demos.plan_page.new_activity_heading')}</p>
                <span className="-mr-1 -mt-1 flex shrink-0 items-center">
                  <button type="button" onClick={() => void openNewActivity()} title={t('demos.plan_page.new_activity_edit')} aria-label={t('demos.plan_page.new_activity_edit')} className={cn('rounded p-1 hover:bg-black/5 dark:hover:bg-white/10', THEME_TEXT)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={discardNewActivity} title={t('demos.plan_page.new_activity_discard')} aria-label={t('demos.plan_page.new_activity_discard')} className="rounded p-1 text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
              <p className="break-words text-sm font-semibold text-gray-900 dark:text-gray-100">{draft.title || t('demos.plan_page.summary_no_name')}</p>
              <p className="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-300">
                {(() => {
                  const type = teamTypes?.find((x) => x.id === draft.activityTypeId)
                  return type ? <><DynamicIcon name={type.icon} className="h-3.5 w-3.5 shrink-0" style={type.color ? { color: type.color } : undefined} />{type.name}</> : null
                })()}
              </p>
              <p className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                <CalendarDays className="h-3 w-3 shrink-0" />
                {new Date(draft.startIso).toLocaleString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                {' – '}{new Date(draft.endIso).toLocaleTimeString(i18n.language, { timeStyle: 'short' })}
              </p>
              <p className="text-xs text-gray-500 dark:text-gray-400">{t(draft.status === 'submitted' ? 'demos.plan_page.new_activity_pending_submit' : 'demos.plan_page.new_activity_pending_draft')}</p>
            </section>
          )}
          {deletedActivity && demo && !activity && (
            <DeletedActivityCard
              demoId={demo.id}
              deleted={deletedActivity}
              isOwner
              onLinked={(saved) => {
                if (!saved.activityId) return
                setLockedActivity(true)
                void api.get<DemoActivityLink>(`/api/demos/activity/${encodeURIComponent(saved.activityId)}`).then((res) => {
                  if (res.data) { setActivity(res.data); setDeletedActivity(null) }
                })
              }}
            />
          )}
          {!details && !meetingDetails && !demo?.activityId && !deletedActivity && !draft && (
            <section className={cn(CARD, 'flex flex-col gap-1.5')}>
              <div className="flex items-start justify-between gap-2">
                <p className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100"><MousePointerClick className={cn('h-4 w-4 shrink-0', THEME_TEXT)} />{t('demos.plan_page.blank_title')}</p>
                {newActivityButton(false)}
              </div>
              <p className="text-xs text-gray-500 dark:text-gray-400">{t('demos.plan_page.blank_body')}</p>
            </section>
          )}
          <DemoTemplateBar
            teamId={teamId}
            applied={template}
            skipped={templateSkipped}
            keptLength={!template ? null : activity ? 'activity' : meetingId ? 'meeting' : null}
            onApply={applyTemplate}
            current={() => ({
              productIds, meetingMinutes: minutesValid ? minutes : null, painId: painGone ? null : painId, roles: peopleBody.roles,
              expectedOutcomes: outcomes, expectedOutcomeOther: outcomes.includes('other') ? outcomeOther.trim() : '', customOutcomeIds: customOutcomes.map((o) => o.id), notes,
              discoveryAdded: addedQuestions.filter((id) => questions.some((q) => q.id === id)),
              script: shownScript,
              subtypeName: subtype?.name ?? (subtypeKept ? demo?.subtypeName ?? null : null),
            })}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <PlanToolbar
            allOpen={allKeys.every((k) => open.isOpen(k))}
            onToggleAll={() => {
              if (allKeys.every((k) => open.isOpen(k))) { open.setAll(allKeys, false); setFocus(null) } else open.setAll(allKeys, true)
            }}
          />
          {PLAN_PHASES.map((phase, p) => {
            const doneN = phase.steps.filter((s) => states[s] === 'done').length
            const reqLeft = phase.steps.some((s) => REQUIRED_STEPS.has(s) && states[s] !== 'done' && (s !== 'people' || noRole.length > 0))
            return (
              <PlanPhase
                key={phase.key} id={phase.key} n={p + 1} icon={PHASE_ICON[phase.key]} title={t(`demos.plan_page.phase_${phase.key}`)} summary={phaseSummary[phase.key]}
                status={reqLeft ? { kind: 'missing', label: t('demos.plan_page.phase_required_missing') } : { kind: doneN === phase.steps.length ? 'done' : 'muted', label: t('demos.plan_page.phase_count', { done: doneN, total: phase.steps.length }) }}
                open={open.isOpen(`phase:${phase.key}`)} onToggle={() => open.toggle(`phase:${phase.key}`)}
              >
                {phase.steps.map((step) => (
                  <PlanCard
                    key={step} id={step} n={PLAN_STEP_ORDER.indexOf(step) + 1} icon={STEP_ICON[step]} title={t(`demos.plan_page.step_${step}`)}
                    required={step === 'meeting' || step === 'products'} summary={summaries[step]} state={states[step]}
                    open={open.isOpen(`step:${step}`)} onToggle={() => toggleStep(step)}
                  >
                    {cardBody(step)}
                  </PlanCard>
                ))}
              </PlanPhase>
            )
          })}
        </div>

        <aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-0 lg:self-start">
          <PlanFocus questions={questions} answers={answers} onAsk={() => pickStep('discovery')} />
          <PlanReady done={done} missing={missing} error={formError}>
            <Link to={backTo} className={buttonVariants({ variant: 'outline', size: 'sm' })}><X className="h-3.5 w-3.5" />{t('common.cancel')}</Link>
            <Button size="sm" onClick={() => void save()} disabled={saving || missing.length > 0}>
              {saving ? <Spinner className="h-3.5 w-3.5" /> : <Save className="h-3.5 w-3.5" />}{demo ? t('demos.form.save_changes') : t('demos.form.save_new')}
            </Button>
          </PlanReady>
        </aside>
      </div>

      {newActivity && teamTypes && (
        <ActivityForm
          open
          hidden={newActivity.hidden}
          teamId={teamId}
          activityTypes={teamTypes.filter((x) => x.isDemoType)}
          prefill={newActivity.prefill}
          onSaved={() => undefined}
          // Closed without a Save: nothing is kept unless an earlier Save already handed the activity over.
          onClose={() => setNewActivity((a) => (a && draftRef.current ? { ...a, hidden: true } : null))}
          deferSave={(d) => {
            draftRef.current = d
            setDraft(d)
            setWhen(toLocalInput(d.startIso))
            setMinutes(meetingMinutesBetween(d.startIso, d.endIso))
          }}
        />
      )}
      <PlanTimeline plan={plan} productIds={productIds} productNames={productNames} focus={focus} flags={stepFlags} presenters={timelinePresenters} useCases={options?.useCases ?? []} scripted={shownScript.length > 0} />
    </div>
  )
}
