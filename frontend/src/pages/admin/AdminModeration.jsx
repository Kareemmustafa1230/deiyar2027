import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Eye, EyeOff, Search, Star, Trash2 } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Tabs } from '../../components/ui'
import { EmptyRow, Loadable, Pager, Pill, ReasonModal, useDebounced } from '../../components/kit'
import { api, qs } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

export function AdminReviews() {
  const { t, date } = useLang()
  const toast = useToast()
  const [params] = useSearchParams()
  const [kind, setKind] = useState('property')
  const [hidden, setHidden] = useState('')
  const [maxScore, setMaxScore] = useState(params.get('maxScore') || '')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/reviews' + qs({ kind, hidden, maxScore, q: dq, page }), [kind, hidden, maxScore, dq, page])
  const [act, setAct] = useState(null)
  const reset = (fn) => (v) => { fn(v); setPage(1) }
  const actions = { hide: [t('إخفاء التقييم', 'Hide review'), t('يُستبعد من العرض ومن متوسط التقييم.', 'Removed from display and from the average.')], show: [t('إظهار التقييم', 'Show review'), ''], delete: [t('حذف التقييم نهائياً', 'Delete review'), t('يُحفظ نصه في سجل الإجراءات.', 'Its text is kept in the audit log.')] }
  return (
    <div>
      <DashHeader title={t('التقييمات', 'Reviews & ratings')} subtitle={t('مراجعة تقييمات الضيوف للوحدات وتقييمات الملاك للضيوف واتخاذ إجراء على المخالف', 'Review guest and host ratings and act on policy violations')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={kind} onChange={reset(setKind)} tabs={[['property', t('تقييمات الضيوف للوحدات', 'Guests → units')], ['guest', t('تقييمات الملاك للضيوف', 'Hosts → guests')]]} />
        <Select className="input !w-auto" value={hidden} onChange={(e) => reset(setHidden)(e.target.value)}><option value="">{t('الظاهرة والمخفية', 'Visible & hidden')}</option><option value="false">{t('الظاهرة', 'Visible')}</option><option value="true">{t('المخفية', 'Hidden')}</option></Select>
        <Select className="input !w-auto" value={maxScore} onChange={(e) => reset(setMaxScore)(e.target.value)}><option value="">{t('كل الدرجات', 'Any score')}</option><option value="4">{t('منخفضة: 4 من 10 أو أقل', 'Low: 4/10 or less')}</option><option value="6">{t('6 من 10 أو أقل', '6/10 or less')}</option></Select>
        <div className="relative ms-auto w-full sm:w-72"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('نص التقييم أو الاسم', 'Text or name')} value={q} onChange={(e) => reset(setQ)(e.target.value)} /></div>
      </div>
      <Loadable state={st} isEmpty={(d) => !d.items.length} empty={<EmptyRow text={t('لا توجد تقييمات', 'No reviews')} />}>
        {(d) => (
          <>
            <Table cols={[t('الدرجة', 'Score'), t('الكاتب', 'Author'), kind === 'property' ? t('الوحدة / المالك', 'Unit / host') : t('الضيف', 'Guest'), t('التعليق', 'Comment'), t('الحجز', 'Booking'), t('التاريخ', 'Date'), t('الحالة', 'Status'), '']} empty="—"
              rows={d.items.map((r) => [
                <span className="flex items-center gap-1 font-semibold"><Star className="size-4 fill-gold text-gold" />{r.score}/{r.scale}</span>,
                <Link className="text-brand-700" to={`/admin/users?id=${r.author.id}`}>{r.author.fullName}</Link>,
                kind === 'property' ? <span>{r.target}<div className="text-xs text-ink/45">{r.subject?.fullName}</div></span> : <Link className="text-brand-700" to={`/admin/users?id=${r.subject.id}`}>{r.subject.fullName}</Link>,
                <span className="line-clamp-2 max-w-72 whitespace-normal text-xs">{r.comment || '—'}{r.hostReply && <div className="text-ink/45">↩ {r.hostReply}</div>}</span>,
                <span className="font-mono text-xs">{r.booking}</span>, date(r.createdAt),
                r.isHidden ? <span><Pill tone="red">{t('مخفي', 'Hidden')}</Pill>{r.moderationReason && <div className="max-w-40 whitespace-normal text-xs text-ink/45">{r.moderationReason}</div>}</span> : <Pill tone="green">{t('ظاهر', 'Visible')}</Pill>,
                <div className="flex gap-1">
                  {r.isHidden ? <button className="btn-ghost btn-sm" title={t('إظهار', 'Show')} onClick={() => setAct({ r, action: 'show' })}><Eye className="size-4" /></button>
                    : <button className="btn-ghost btn-sm" title={t('إخفاء', 'Hide')} onClick={() => setAct({ r, action: 'hide' })}><EyeOff className="size-4" /></button>}
                  <button className="btn-ghost btn-sm text-coral" title={t('حذف', 'Delete')} onClick={() => setAct({ r, action: 'delete' })}><Trash2 className="size-4" /></button>
                </div>,
              ])} />
            <Pager page={d.page} total={d.total} pageSize={d.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
      <ReasonModal open={!!act} onClose={() => setAct(null)} danger={act?.action !== 'show'} title={act && actions[act.action][0]} text={act && `${actions[act.action][1]} "${act.r.comment?.slice(0, 120) || ''}"`}
        onSubmit={async (reason) => { await api.post(`/api/admin/reviews/${kind}/${act.r.id}/moderate`, { action: act.action, reason }); toast(t('تم تنفيذ الإجراء وتسجيله', 'Done and logged')); st.reload() }} />
    </div>
  )
}

const entityLink = { user: '/admin/users?id=', property: '/admin/properties?id=', booking: '/admin/bookings?id=', claim: '/admin/claims?id=', ticket: '/admin/tickets?id=' }

export function AdminAudit() {
  const { t, date, time } = useLang()
  const [entityType, setEntityType] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/audit' + qs({ entityType, q: dq, page, pageSize: 30 }), [entityType, dq, page])
  const types = { user: t('حسابات', 'Accounts'), property: t('وحدات', 'Listings'), booking: t('حجوزات', 'Bookings'), claim: t('تعويضات', 'Claims'), ticket: t('دعم', 'Support'), transfer: t('تحويلات', 'Transfers'), policy: t('سياسات الإلغاء', 'Policies'), review: t('تقييمات', 'Reviews'), guest_rating: t('تقييمات الضيوف', 'Guest ratings'), settings: t('الإعدادات', 'Settings'), service: t('خدمات', 'Services'), notification: t('إشعارات', 'Notifications') }
  return (
    <div>
      <DashHeader title={t('سجل العمليات الإدارية', 'Audit log')} subtitle={t('كل إجراء حساس: من نفّذه، متى، وعلى ماذا', 'Every sensitive action: who, when and on what')} />
      <div className="mb-4 flex flex-wrap gap-3">
        <Select className="input !w-auto" value={entityType} onChange={(e) => { setEntityType(e.target.value); setPage(1) }}><option value="">{t('كل الأقسام', 'All sections')}</option>{Object.entries(types).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <input className="input sm:w-72" placeholder={t('المسؤول أو التفاصيل', 'Admin or details')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
      </div>
      <Loadable state={st} isEmpty={(d) => !d.items.length} empty={<EmptyRow text={t('لا توجد عمليات مسجلة', 'Nothing logged')} />}>
        {(d) => (
          <>
            <Table cols={[t('الوقت', 'Time'), t('المسؤول', 'Admin'), t('الإجراء', 'Action'), t('القسم', 'Section'), t('التفاصيل', 'Details'), 'IP']} empty="—"
              rows={d.items.map((a) => [
                `${date(a.createdAt)} ${time(a.createdAt)}`, a.actorName, <span className="font-mono text-xs">{a.action}</span>,
                entityLink[a.entityType] ? <Link className="text-brand-700" to={entityLink[a.entityType] + a.entityId}>{types[a.entityType] || a.entityType}</Link> : (types[a.entityType] || a.entityType),
                <span className="line-clamp-2 max-w-96 whitespace-normal text-xs">{a.summary}</span>, <span className="text-xs text-ink/45" dir="ltr">{a.ip}</span>,
              ])} />
            <Pager page={d.page} total={d.total} pageSize={d.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
    </div>
  )
}
