import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { AlertCircle, AlertTriangle, ArrowLeft, ArrowRight, CalendarCheck, CalendarPlus, CheckCircle2, Clock, Flame, ListChecks, MonitorPlay, Package, Plus, Save, Scissors, Target, Trash2, Users, X, BadgeCheck, Building2 } from 'lucide-react'
import { api } from '../../lib/api.js'
import { Button, buttonVariants } from '../ui/button.js'
import { Input } from '../ui/input.js'
import { Select } from '../ui/select.js'
import { Spinner } from '../ui/spinner.js'
import { Textarea } from '../ui/textarea.js'
import { FieldLabel, FormSaveBar } from '../admin/FormSection.js'
import { cn } from '../../lib/utils.js'
import { buildDemoPlan, MAX_DEMO_PRODUCTS, MAX_MEETING_MINUTES, MEETING_LENGTH_PRESETS, MIN_MEETING_MINUTES } from '../../../shared/demoPlan.js'
import { groupDemoRoles, painsForProducts } from '../../../shared/demoContent.js'
import {
  DEMO_NOTES_MAX, DEMO_OUTCOME_OTHER_MAX, DEMO_TITLE_MAX, EXPECTED_OUTCOME_KEYS, groupDemoSubtypes,
  type DemoActivityLink, type DemoNoteRef, type DemoPlanningOptions, type DemoSummary, type ExpectedOutcomeKey,
} from '../../../shared/demoRecord.js'
import { DemoNotePicker } from './DemoNotePicker.js'
import {
  DEMO_CUSTOMER_PEOPLE_MAX, DEMO_INTERNAL_PEOPLE_MAX, DEMO_PERSON_NAME_MAX, DEMO_PERSON_ROLE_MAX, demoCustomerSide, parsePersonNames, type DemoPerson,
} from '../../../shared/demoPeople.js'
import { DemoTemplateBar } from './DemoTemplateBar.js'
import { demoTemplateChoices, type DemoTemplate } from '../../../shared/demoTemplate.js'
import { groupMeetingsByDay, meetingMinutesBetween, type DemoCalendarResult, type DemoMeetingChoice, type DemoMeetingMeta, type DemoMeetingPrefill } from '../../../shared/demoMeeting.js'
import { CARD, ERROR_BOX, INFO_PILL, MUTED_PILL, OK_PILL, ProductIcon, WARN_PILL, fromLocalInput, localDay, toLocalInput } from './demoUi.js'

// Plan a Demo, and the same form to change a planned demo. The products, the
// meeting length, who is on the call, the pain and the expected outcome. The
// box on the right shows what fits the meeting as the choices change; it uses
// the same builder the server uses when the demo is opened. A demo not planned
// from an activity can be put on one of the presenter's own Outlook meetings
// (its time and length become the demo's) or ask for its own calendar block.

const CHECK = 'h-4 w-4 rounded border-gray-300 dark:border-gray-600'
const SECTION_TITLE = 'mb-3 flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100'
const HINT = 'text-xs text-gray-500 dark:text-gray-400'

export function DemoPlanForm({ teamId, demo, activity, fromMeeting, templateId }: {
  /** The team the demo is planned for (the demo's own team when editing). */
  teamId: string
  /** The demo being changed, or undefined to plan a new one. */
  demo?: DemoSummary & { attachedNotes?: DemoNoteRef[] }
  /** The activity a new demo is planned from: it gives the name, time and length to start with. */
  activity?: DemoActivityLink
  /** The suggested meeting a new demo is planned on: the form opens with it picked. */
  fromMeeting?: DemoMeetingPrefill
  /** A new demo opened from the Demo Library (?template=): that template is applied once the form has loaded. */
  templateId?: string | null
}) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [options, setOptions] = useState<DemoPlanningOptions | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [title, setTitle] = useState(demo?.title ?? activity?.title ?? fromMeeting?.title?.slice(0, DEMO_TITLE_MAX) ?? '')
  const [when, setWhen] = useState(toLocalInput(demo?.scheduledStart ?? activity?.scheduledStart ?? fromMeeting?.start ?? null))
  const [minutes, setMinutes] = useState<number | null>(demo ? demo.meetingMinutes : activity?.meetingMinutes ?? (fromMeeting ? meetingMinutesBetween(fromMeeting.start, fromMeeting.end) : 60))
  const [productIds, setProductIds] = useState<string[]>(demo?.products.map((p) => p.id) ?? [])
  const [roles, setRoles] = useState<string[]>(demo?.roles ?? [])
  // Names typed for a role, keyed by the role in lower case: one comma-separated field per role.
  const [roleNames, setRoleNames] = useState<Record<string, string>>(() => Object.fromEntries(
    demoCustomerSide(demo?.roles ?? [], demo?.customerPeople ?? []).filter((r) => r.names.length > 0).map((r) => [r.role.toLowerCase(), r.names.join(', ')]),
  ))
  const [internalPeople, setInternalPeople] = useState<DemoPerson[]>(demo?.internalPeople ?? [])
  const [painId, setPainId] = useState<string | null>(demo?.painId ?? null)
  // The Subtype of the demo: a new demo planned from an activity starts with that activity's.
  const [subtypeId, setSubtypeId] = useState<string | null>(demo ? demo.subtypeId : activity?.subtypeId ?? null)
  const [outcomes, setOutcomes] = useState<ExpectedOutcomeKey[]>(demo?.expectedOutcomes ?? [])
  const [outcomeOther, setOutcomeOther] = useState(demo?.expectedOutcomeOther ?? '')
  const [notes, setNotes] = useState(demo?.notes ?? '')
  const [noteIds, setNoteIds] = useState<string[]>(demo?.attachedNotes?.map((n) => n.id) ?? [])
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [template, setTemplate] = useState<DemoTemplate | null>(null)
  const [templateSkipped, setTemplateSkipped] = useState<string[]>([])
  // Whether a template was picked or cleared on this visit; an untouched edit keeps the demo's own.
  const [templateTouched, setTemplateTouched] = useState(false)
  // The caller's own Outlook meetings; null until they load. Not asked for when the demo comes from an activity.
  const fromActivity = !!activity || !!demo?.activityId
  const [meetings, setMeetings] = useState<DemoMeetingChoice[] | null>(null)
  const [calendar, setCalendar] = useState<DemoMeetingMeta>({ connected: false, canWrite: false })
  const [meetingId, setMeetingId] = useState<string | null>(demo?.meeting?.id ?? fromMeeting?.id ?? null)
  const [block, setBlock] = useState(!!demo?.meeting?.block)
  // Set when the demo saved but its calendar block did not: the form gives way to that message.
  const [savedWith, setSavedWith] = useState<{ id: string; calendar: DemoCalendarResult } | null>(null)

  useEffect(() => {
    if (fromActivity) return
    let cancelled = false
    void api.get<DemoMeetingChoice[]>('/api/demos/meetings').then((res) => {
      if (cancelled) return
      // A calendar that can't be read leaves the form as it was: the time and length are typed in.
      if (!res.data) return
      setMeetings(res.data)
      const meta = res.meta as Partial<DemoMeetingMeta> | undefined
      setCalendar({ connected: !!meta?.connected, canWrite: !!meta?.canWrite })
    })
    return () => { cancelled = true }
  }, [fromActivity])

  useEffect(() => {
    let cancelled = false
    void api.get<DemoPlanningOptions>(`/api/demos/options?teamId=${encodeURIComponent(teamId)}`).then((res) => {
      if (cancelled) return
      if (res.data) setOptions(res.data)
      else setLoadError(res.error ?? 'errors.network')
    })
    return () => { cancelled = true }
  }, [teamId])

  // The template asked for in the URL, read from the caller's own list (so only one they may read), then applied once.
  const [startTemplate, setStartTemplate] = useState<DemoTemplate | null>(null)
  useEffect(() => {
    if (!templateId || demo) return
    let cancelled = false
    void api.get<DemoTemplate[]>(`/api/demos/templates?teamId=${encodeURIComponent(teamId)}`).then((res) => {
      if (!cancelled) setStartTemplate(res.data?.find((x) => x.id === templateId) ?? null)
    })
    return () => { cancelled = true }
  }, [templateId, teamId, demo])
  useEffect(() => {
    if (!startTemplate || !options) return
    applyTemplate(startTemplate)
    setStartTemplate(null)
    // applyTemplate reads the form's state of this render; it runs once per template.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startTemplate, options])

  // A product already on the demo stays listed after it is retired, so it can be kept or dropped.
  const retired = useMemo(
    () => (demo?.products ?? []).filter((p) => options && !options.products.some((o) => o.id === p.id)),
    [demo, options],
  )
  const plan = useMemo(
    () => buildDemoPlan(productIds, (options?.products ?? []).flatMap((p) => p.steps), minutes),
    [productIds, options, minutes],
  )
  const pains = useMemo(() => painsForProducts(options?.pains ?? [], productIds), [options, productIds])
  const roleGroups = useMemo(() => groupDemoRoles(options?.roles ?? []), [options])
  // A role or pain picked earlier and since renamed or deleted is still shown, so saving doesn't drop it.
  const extraRoles = roles.filter((r) => !(options?.roles ?? []).some((o) => o.label.toLowerCase() === r.toLowerCase()))
  const painGone = !!demo?.painLabel && painId === demo.painId && !pains.some((p) => p.id === painId)
  // Meetings another demo is on, and the block made for this one, are not offered.
  const meetingDays = useMemo(
    () => groupMeetingsByDay((meetings ?? []).filter((m) => m.demoId === null || (m.demoId === demo?.id && m.id === demo.meeting?.id)), localDay),
    [meetings, demo],
  )
  const meeting = meetingId ? (meetings ?? []).find((m) => m.id === meetingId) ?? null : null
  const subtypes = options?.subtypes ?? []
  const subtypeGroups = useMemo(() => groupDemoSubtypes(options?.subtypes ?? []), [options])
  const subtype = subtypeId ? subtypes.find((s) => s.id === subtypeId) ?? null : null
  // A Subtype picked earlier and since deleted, or one the team no longer offers, keeps its name until another is picked.
  const subtypeKept = !!demo?.subtypeName && subtypeId === demo.subtypeId && !subtype
  // A demo of an activity that has a Subtype shows that one; it is changed on the activity.
  const subtypeLocked = demo ? demo.subtypeFromActivity : !!activity?.subtypeId && !!subtype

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

  const toggleProduct = (id: string) => setProductIds((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]))
  const toggleRole = (label: string) => setRoles((list) => (list.includes(label) ? list.filter((x) => x !== label) : [...list, label]))
  const toggleOutcome = (key: ExpectedOutcomeKey) => setOutcomes((list) => (list.includes(key) ? list.filter((x) => x !== key) : [...list, key]))

  // Starting from a template replaces the form's choices. A demo planned from
  // a meeting keeps the meeting's own length; the name, time and attached
  // notes are never a template's.
  function applyTemplate(next: DemoTemplate | null) {
    setTemplate(next)
    setTemplateTouched(true)
    setTemplateSkipped([])
    if (!next || !options) return
    const c = demoTemplateChoices(next, options.products.map((p) => p.id), options.pains, MAX_DEMO_PRODUCTS, activity ? activity.meetingMinutes : meetingId ? minutes : undefined, options.subtypes)
    setProductIds(c.productIds)
    setMinutes(c.meetingMinutes)
    setPainId(c.painId)
    setRoles(c.roles)
    setOutcomes(c.expectedOutcomes)
    setOutcomeOther(c.expectedOutcomeOther)
    setNotes(c.notes)
    // A template that names no Subtype, or one this team does not have, leaves the form's own.
    if (c.subtypeId) setSubtypeId(c.subtypeId)
    setTemplateSkipped(c.skippedProducts)
  }

  // Picking a meeting takes its time and length, and its name when the demo has none yet.
  function pickMeeting(id: string) {
    const picked = (meetings ?? []).find((m) => m.id === id) ?? null
    setMeetingId(picked ? picked.id : id || null)
    if (!picked) return
    setWhen(toLocalInput(picked.start))
    setMinutes(picked.minutes)
    setBlock(false)
    if (!title.trim() && picked.subject) setTitle(picked.subject.slice(0, DEMO_TITLE_MAX))
  }
  const meetingLabel = (m: DemoMeetingChoice) => [
    new Date(m.start).toLocaleTimeString(i18n.language, { timeStyle: 'short' }),
    m.subject ?? t('demos.meeting.private'),
    t('demos.minutes', { count: m.minutes }),
  ].join(' · ')
  const canBlock = !!when && minutes !== null

  const minutesValid = minutes === null || (Number.isInteger(minutes) && minutes >= MIN_MEETING_MINUTES && minutes <= MAX_MEETING_MINUTES)
  const missing = [
    ...(title.trim() ? [] : [t('demos.form.field_title')]),
    ...(productIds.length > 0 ? [] : [t('demos.form.field_products')]),
    ...(minutesValid ? [] : [t('demos.form.field_length')]),
    // Required wherever the team offers Subtypes for its demo types, the same as on Log Activity.
    ...(subtypes.length === 0 || subtype || subtypeKept || subtypeLocked ? [] : [t('demos.form.field_subtype')]),
  ]
  const timeCut = plan.cut.filter((c) => c.reason === 'time')
  const noSteps = productIds.length > 0 && plan.steps.length === 0 && plan.cut.length === 0
  const backTo = demo ? `/demos/${demo.id}` : '/demos'

  async function save() {
    if (missing.length > 0) return
    setSaving(true)
    setFormError(null)
    const body = {
      title: title.trim(),
      productIds,
      meetingMinutes: minutes,
      scheduledStart: fromLocalInput(when),
      // An unchanged pain is not sent, so a label kept from a deleted pain survives the save.
      ...(painGone ? {} : { painId }),
      roles,
      customerPeople: roles.flatMap((role) => parsePersonNames(roleNames[role.toLowerCase()] ?? '').map((name) => ({ name: name.slice(0, DEMO_PERSON_NAME_MAX), role }))).slice(0, DEMO_CUSTOMER_PEOPLE_MAX),
      internalPeople: internalPeople.map((p) => ({ name: p.name.trim(), role: p.role.trim() })).filter((p) => p.name),
      expectedOutcomes: outcomes,
      expectedOutcomeOther: outcomes.includes('other') ? outcomeOther.trim() : '',
      notes,
      noteIds,
      ...(demo && !templateTouched ? {} : { templateId: template?.id ?? null }),
      // A kept Subtype is not sent, so its name survives the save; an id the team does not offer is never sent.
      ...(subtypeKept || demo?.subtypeFromActivity ? {} : { subtypeId: subtype?.id ?? null }),
      ...(fromActivity ? {} : { outlookEventId: meetingId, calendarBlock: !meetingId && block && canBlock }),
    }
    const res = demo
      ? await api.patch<DemoSummary>(`/api/demos/${demo.id}`, body)
      : await api.post<DemoSummary>('/api/demos', { ...body, teamId, activityId: activity?.activityId ?? null })
    setSaving(false)
    if (!res.data) { setFormError(res.error === 'errors.demos.meeting_not_available' ? 'demos.meeting.gone' : res.error ?? 'errors.network'); return }
    const result = (res.meta as { calendar?: DemoCalendarResult } | undefined)?.calendar
    if (result === 'failed' || result === 'reconnect') { setSavedWith({ id: res.data.id, calendar: result }); return }
    navigate(`/demos/${res.data.id}`)
  }

  return (
    <div className="mx-auto w-full max-w-5xl">
      <Link to={backTo} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'mb-3')}>
        <ArrowLeft className="h-3.5 w-3.5" />{t('common.back')}
      </Link>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="flex flex-col gap-4 lg:col-span-2">
          <DemoTemplateBar
            teamId={teamId}
            applied={template}
            skipped={templateSkipped}
            keptLength={!template ? null : activity ? 'activity' : meetingId ? 'meeting' : null}
            onApply={applyTemplate}
            current={() => ({
              productIds, meetingMinutes: minutesValid ? minutes : null, painId: painGone ? null : painId, roles,
              expectedOutcomes: outcomes, expectedOutcomeOther: outcomes.includes('other') ? outcomeOther.trim() : '', notes,
              subtypeName: subtype?.name ?? (subtypeKept ? demo?.subtypeName ?? null : null),
            })}
          />
          <section className={CARD}>
            <h2 className={SECTION_TITLE}><Target className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.section_meeting')}</h2>
            <div className="flex flex-col gap-3">
              {activity && (
                <p className={cn(INFO_PILL, 'self-start')}><CalendarCheck className="h-3 w-3" />{t('demos.form.from_activity')}</p>
              )}
              <div>
                <FieldLabel required htmlFor="demo-title">{t('demos.form.field_title')}</FieldLabel>
                <Input id="demo-title" className="mt-1" value={title} maxLength={DEMO_TITLE_MAX} placeholder={t('demos.form.field_title_placeholder')} onChange={(e) => setTitle(e.target.value)} />
              </div>
              {(subtypes.length > 0 || subtypeKept || subtypeLocked) && (
                <div>
                  <FieldLabel required={subtypes.length > 0 && !subtypeLocked} htmlFor="demo-subtype"><span className="inline-flex items-center gap-1.5"><MonitorPlay className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />{t('demos.form.field_subtype')}</span></FieldLabel>
                  <Select id="demo-subtype" className="mt-1 max-w-md" disabled={subtypeLocked} value={subtypeKept ? '__kept' : subtype?.id ?? ''} onChange={(e) => setSubtypeId(e.target.value === '__kept' ? demo?.subtypeId ?? null : e.target.value || null)}>
                    <option value="">{t('demos.form.subtype_none')}</option>
                    {subtypeKept && <option value="__kept">{subtypeLocked ? demo?.subtypeName : t('demos.form.subtype_kept', { name: demo?.subtypeName ?? '' })}</option>}
                    {subtypeGroups.length === 1
                      ? subtypeGroups[0]!.subtypes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)
                      : subtypeGroups.map((g) => (
                        <optgroup key={g.typeId} label={g.typeName}>
                          {g.subtypes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </optgroup>
                      ))}
                  </Select>
                  <p className={cn(HINT, 'mt-1')}>{t(subtypeLocked ? 'demos.form.subtype_from_activity' : 'demos.form.field_subtype_hint')}</p>
                </div>
              )}
              {!fromActivity && meetings !== null && (
                <div>
                  <FieldLabel optional htmlFor="demo-meeting">{t('demos.meeting.field')}</FieldLabel>
                  {calendar.connected ? (
                    <>
                      <Select id="demo-meeting" className="mt-1 max-w-md" value={meetingId ?? ''} onChange={(e) => pickMeeting(e.target.value)}>
                        <option value="">{t('demos.meeting.none')}</option>
                        {meetingId && !meeting && <option value={meetingId}>{t('demos.meeting.current')}</option>}
                        {meetingDays.map((g) => (
                          <optgroup key={g.day} label={new Date(`${g.day}T12:00:00`).toLocaleDateString(i18n.language, { weekday: 'long', month: 'short', day: 'numeric' })}>
                            {g.meetings.map((m) => <option key={m.id} value={m.id}>{meetingLabel(m)}</option>)}
                          </optgroup>
                        ))}
                      </Select>
                      <p className={cn(HINT, 'mt-1')}>{meetingDays.length === 0 && !meetingId ? t('demos.meeting.empty') : t('demos.meeting.hint')}</p>
                    </>
                  ) : (
                    <p className={cn(HINT, 'mt-1')}>{t('demos.meeting.not_connected')} <Link to="/settings" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{t('demos.meeting.open_settings')}</Link></p>
                  )}
                </div>
              )}
              <div>
                <FieldLabel optional htmlFor="demo-when">{t('demos.form.field_when')}</FieldLabel>
                <Input id="demo-when" type="datetime-local" className="mt-1 max-w-xs" value={when} disabled={!!meetingId} onChange={(e) => setWhen(e.target.value)} />
                <p className={cn(HINT, 'mt-1')}>{meetingId ? t('demos.meeting.locked') : t('demos.form.field_when_hint')}</p>
              </div>
              <div>
                <FieldLabel>{t('demos.form.field_length')}</FieldLabel>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {MEETING_LENGTH_PRESETS.map((m) => (
                    <Button key={m} type="button" size="sm" variant={minutes === m ? 'default' : 'outline'} aria-pressed={minutes === m} disabled={!!meetingId} onClick={() => setMinutes(m)}>
                      <Clock className="h-3.5 w-3.5" />{t('demos.minutes', { count: m })}
                    </Button>
                  ))}
                  <Button type="button" size="sm" variant={minutes === null ? 'default' : 'outline'} aria-pressed={minutes === null} disabled={!!meetingId} onClick={() => setMinutes(null)}>
                    <X className="h-3.5 w-3.5" />{t('demos.form.length_none')}
                  </Button>
                  <Input
                    type="number" className="w-24" aria-label={t('demos.form.length_custom')} placeholder={t('demos.form.length_custom')}
                    min={MIN_MEETING_MINUTES} max={MAX_MEETING_MINUTES} value={minutes ?? ''} disabled={!!meetingId}
                    onChange={(e) => setMinutes(e.target.value === '' ? null : Number(e.target.value))}
                  />
                </div>
                <p className={cn(HINT, 'mt-1')}>{t('demos.form.field_length_hint', { min: MIN_MEETING_MINUTES, max: MAX_MEETING_MINUTES })}</p>
              </div>
              {!fromActivity && meetings !== null && !meetingId && calendar.connected && (
                <div>
                  <label className={cn('flex items-start gap-2 text-sm text-gray-800 dark:text-gray-200', (!canBlock || (!calendar.canWrite && !block)) && 'opacity-60')}>
                    <input type="checkbox" className={cn(CHECK, 'mt-0.5')} checked={block && canBlock} disabled={!canBlock || (!calendar.canWrite && !block)} onChange={(e) => setBlock(e.target.checked)} />
                    <span className="flex items-center gap-1.5"><CalendarPlus className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />{t('demos.meeting.block')}</span>
                  </label>
                  <p className={cn(HINT, 'mt-1')}>
                    {!calendar.canWrite && !block
                      ? <>{t('demos.meeting.block_off')} <Link to="/settings" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{t('demos.meeting.open_settings')}</Link></>
                      : canBlock ? t('demos.meeting.block_hint') : t('demos.meeting.block_needs_time')}
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className={CARD}>
            <h2 className={SECTION_TITLE}><Package className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.field_products')}<span className="font-bold text-red-600 dark:text-red-400" aria-hidden="true">*</span></h2>
            <p className={cn(HINT, 'mb-2')}>{t('demos.form.field_products_hint', { max: MAX_DEMO_PRODUCTS })}</p>
            {options.products.length === 0 && retired.length === 0 && (
              <div className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('demos.form.no_products')}</div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[...options.products, ...retired.map((p) => ({ ...p, tagline: '', steps: [] as DemoPlanningOptions['products'][number]['steps'], gone: true }))].map((p) => {
                const order = productIds.indexOf(p.id)
                const picked = order >= 0
                const full = !picked && productIds.length >= MAX_DEMO_PRODUCTS
                const total = p.steps.reduce((n, s) => n + s.durationMinutes, 0)
                return (
                  <label
                    key={p.id}
                    className={cn(
                      'flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm',
                      picked ? 'border-indigo-300 bg-indigo-50 dark:border-indigo-700 dark:bg-indigo-950/30' : 'border-gray-200 dark:border-gray-700',
                      full && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    <input type="checkbox" className={cn(CHECK, 'mt-0.5')} checked={picked} disabled={full} onChange={() => toggleProduct(p.id)} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 font-medium text-gray-900 dark:text-gray-100">
                        <ProductIcon product={p} className="h-4 w-4 shrink-0" />
                        <span className="break-words">{p.name}</span>
                        {picked && productIds.length > 1 && <span className={MUTED_PILL}>{order + 1}</span>}
                      </span>
                      {p.tagline && <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">{p.tagline}</span>}
                      <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
                        {'gone' in p ? t('demos.form.product_retired') : t('demos.form.product_steps', { count: p.steps.length, minutes: total })}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </section>

          <section className={CARD}>
            <h2 className={SECTION_TITLE}><Users className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.field_roles')}</h2>
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"><Building2 className="h-3.5 w-3.5" />{t('demos.people.customer')}</p>
            <p className={cn(HINT, 'mb-2')}>{t('demos.people.customer_hint')}</p>
            {roleGroups.length === 0 && extraRoles.length === 0 && <p className={HINT}>{t('demos.form.no_roles')}</p>}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[...roleGroups.map((g) => ({ group: g.group, labels: g.roles.map((r) => r.label) })), ...(extraRoles.length > 0 ? [{ group: t('demos.form.roles_earlier'), labels: extraRoles }] : [])].map((g) => (
                <fieldset key={g.group || '-'}>
                  <legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{g.group || t('demos.form.roles_other')}</legend>
                  <div className="flex flex-col gap-1">
                    {g.labels.map((label) => {
                      const checked = roles.some((r) => r.toLowerCase() === label.toLowerCase())
                      return (
                        <div key={label} className="flex flex-col gap-1">
                          <label className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                            <input type="checkbox" className={CHECK} checked={checked} onChange={() => toggleRole(roles.find((r) => r.toLowerCase() === label.toLowerCase()) ?? label)} />
                            {label}
                          </label>
                          {checked && (
                            <Input
                              className="ml-6 h-7 w-auto text-xs"
                              value={roleNames[label.toLowerCase()] ?? ''}
                              onChange={(e) => setRoleNames((m) => ({ ...m, [label.toLowerCase()]: e.target.value }))}
                              placeholder={t('demos.people.names_placeholder')}
                              aria-label={t('demos.people.names_label', { role: label })}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </fieldset>
              ))}
            </div>

            <div className="mt-4 border-t border-gray-200 pt-3 dark:border-gray-700">
              <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400"><BadgeCheck className="h-3.5 w-3.5" />{t('demos.people.internal')}</p>
              <p className={cn(HINT, 'mb-2')}>{t('demos.people.internal_hint')}</p>
              <div className="flex flex-col gap-1.5">
                {internalPeople.map((p, i) => (
                  <div key={i} className="flex flex-wrap items-center gap-1.5">
                    <Input
                      className="h-8 min-w-0 flex-1 text-sm" value={p.name} maxLength={DEMO_PERSON_NAME_MAX}
                      onChange={(e) => setInternalPeople((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                      placeholder={t('demos.people.person_name')} aria-label={t('demos.people.person_name')}
                    />
                    <Input
                      className="h-8 min-w-0 flex-1 text-sm" value={p.role} maxLength={DEMO_PERSON_ROLE_MAX}
                      onChange={(e) => setInternalPeople((list) => list.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
                      placeholder={t('demos.people.person_role')} aria-label={t('demos.people.person_role')}
                    />
                    <Button type="button" size="sm" variant="ghost" onClick={() => setInternalPeople((list) => list.filter((_, j) => j !== i))} title={t('common.remove')} aria-label={t('common.remove')}>
                      <Trash2 className="h-3.5 w-3.5 text-red-600 dark:text-red-400" />
                    </Button>
                  </div>
                ))}
              </div>
              <Button type="button" size="sm" variant="outline" className="mt-2" disabled={internalPeople.length >= DEMO_INTERNAL_PEOPLE_MAX} onClick={() => setInternalPeople((list) => [...list, { name: '', role: '' }])}>
                <Plus className="h-3.5 w-3.5" />{t('demos.people.add_person')}
              </Button>
            </div>
          </section>

          <section className={CARD}>
            <h2 className={SECTION_TITLE}><Flame className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.section_goal')}</h2>
            <div className="flex flex-col gap-3">
              <div>
                <FieldLabel optional htmlFor="demo-pain">{t('demos.form.field_pain')}</FieldLabel>
                <Select id="demo-pain" className="mt-1 max-w-md" value={painId ?? ''} onChange={(e) => setPainId(e.target.value || null)}>
                  <option value="">{t('demos.form.pain_none')}</option>
                  {painGone && <option value={painId ?? ''}>{demo?.painLabel}</option>}
                  {pains.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </Select>
                <p className={cn(HINT, 'mt-1')}>{t('demos.form.field_pain_hint')}</p>
              </div>
              <fieldset>
                <legend className="mb-1"><FieldLabel optional>{t('demos.form.field_outcomes')}</FieldLabel></legend>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {EXPECTED_OUTCOME_KEYS.map((key) => (
                    <label key={key} className="flex items-center gap-2 text-sm text-gray-800 dark:text-gray-200">
                      <input type="checkbox" className={CHECK} checked={outcomes.includes(key)} onChange={() => toggleOutcome(key)} />
                      {t(`demos.outcome.${key}`)}
                    </label>
                  ))}
                </div>
                {outcomes.includes('other') && (
                  <Input className="mt-2 max-w-md" value={outcomeOther} maxLength={DEMO_OUTCOME_OTHER_MAX} aria-label={t('demos.form.outcome_other')} placeholder={t('demos.form.outcome_other')} onChange={(e) => setOutcomeOther(e.target.value)} />
                )}
              </fieldset>
              <div>
                <FieldLabel optional htmlFor="demo-notes">{t('demos.form.field_notes')}</FieldLabel>
                <Textarea id="demo-notes" className="mt-1" rows={3} value={notes} maxLength={DEMO_NOTES_MAX} placeholder={t('demos.form.field_notes_placeholder')} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <div>
                <FieldLabel optional>{t('demos.notes.field')}</FieldLabel>
                <p className={cn(HINT, 'mb-1.5')}>{t('demos.notes.field_hint')}</p>
                <DemoNotePicker value={noteIds} onChange={setNoteIds} attached={demo?.attachedNotes ?? []} />
              </div>
            </div>
          </section>
        </div>

        <aside className="lg:sticky lg:top-0 lg:self-start">
          <section className={CARD}>
            <h2 className={SECTION_TITLE}><ListChecks className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />{t('demos.form.plan_title')}</h2>
            {productIds.length === 0 && <p className={HINT}>{t('demos.form.plan_empty')}</p>}
            {noSteps && <div className={WARN_PILL}><AlertTriangle className="h-3 w-3" />{t('demos.form.plan_no_steps')}</div>}
            {plan.steps.length > 0 && (
              <>
                <div className="mb-2 flex flex-wrap gap-1">
                  <span className={OK_PILL}><CheckCircle2 className="h-3 w-3" />{t('demos.plan.steps_minutes', { count: plan.steps.length, minutes: plan.plannedMinutes })}</span>
                  {plan.meetingMinutes !== null && <span className={MUTED_PILL}><Clock className="h-3 w-3" />{t('demos.plan.reserve', { minutes: plan.reserveMinutes })}</span>}
                  {timeCut.length > 0 && <span className={WARN_PILL}><Scissors className="h-3 w-3" />{t('demos.plan.cut_count', { count: timeCut.length })}</span>}
                </div>
                <ol className="flex flex-col gap-1 text-sm text-gray-800 dark:text-gray-200">
                  {plan.steps.map((s, i) => (
                    <li key={s.id} className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 break-words">{i + 1}. {s.title}</span>
                      <span className="shrink-0 text-xs text-gray-500 dark:text-gray-400">{t('demos.minutes', { count: s.durationMinutes })}</span>
                    </li>
                  ))}
                </ol>
                {timeCut.length > 0 && (
                  <div className="mt-3 border-t border-gray-200 pt-2 dark:border-gray-700">
                    <p className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">{t('demos.plan.cut_title')}</p>
                    <ul className="flex flex-col gap-1 text-xs text-gray-500 dark:text-gray-400">
                      {timeCut.map((c) => <li key={c.step.id} className="flex justify-between gap-2"><span className="min-w-0 break-words">{c.step.title}</span><span className="shrink-0">{t('demos.minutes', { count: c.step.durationMinutes })}</span></li>)}
                    </ul>
                  </div>
                )}
              </>
            )}
          </section>
        </aside>
      </div>

      <div className="mt-4">
        {formError && <div className={cn(ERROR_BOX, 'mb-3')}><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{t(formError, { defaultValue: formError })}</span></div>}
        <FormSaveBar missing={missing}>
          <Link to={backTo} className={buttonVariants({ variant: 'outline', size: 'sm' })}><X className="h-3.5 w-3.5" />{t('common.cancel')}</Link>
          <Button size="sm" onClick={() => void save()} disabled={saving || missing.length > 0}>
            <Save className="h-3.5 w-3.5" />{demo ? t('demos.form.save_changes') : t('demos.form.save_new')}
          </Button>
        </FormSaveBar>
      </div>
    </div>
  )
}
