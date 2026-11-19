import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Clock, Search, X } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Modal, Spinner, Tabs } from '../../components/ui'
import { Drawer, EmptyRow, FileGrid, KV, Loadable, Pager, Pill, ReasonModal, Section, StatusPill, Timeline, claimStatus, errorText, useDebounced } from '../../components/kit'
import { api, qs } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

function ClaimPanel({ id, onChanged }) {
  const { t, money, date, time, num } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/admin/claims/${id}`, [id])
  const [approve, setApprove] = useState(null)
  const [reject, setReject] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <Loadable state={st}>
      {({ claim: c, history, previousAgainst }) => (
        <div className="space-y-4">
          <Section>
            <div className="mb-3 flex flex-wrap items-center gap-2"><b className="text-lg">{c.code}</b><StatusPill map={claimStatus} value={c.status} />
              <Pill tone="blue">{c.claimantRole === 'Host' ? t('مالك ضد ضيف', 'Host vs guest') : t('ضيف ضد مالك', 'Guest vs host')}</Pill></div>
            <KV items={[
              [t('مقدم الطلب', 'Claimant'), <Link className="text-brand-700" to={`/admin/users?id=${c.claimant.id}`}>{c.claimant.fullName}</Link>],
              [t('ضد', 'Against'), <Link className="text-brand-700" to={`/admin/users?id=${c.respondent.id}`}>{c.respondent.fullName}</Link>],
              [t('الحجز', 'Booking'), <Link className="text-brand-700" to={`/admin/bookings?id=${c.booking.id}`}>{c.booking.code} · {c.booking.property.title}</Link>],
              [t('الإقامة', 'Stay'), `${date(c.booking.checkIn)} → ${date(c.booking.checkOut)}`],
              [t('التأمين في الحجز', 'Booking deposit'), `${money(c.booking.deposit)}${c.booking.depositReleased ? ` · ${t('مُفرج عنه', 'released')}` : ''}`],
              [t('مطالبات سابقة ضد نفس الطرف', 'Previous claims against them'), num(previousAgainst)],
            ]} />
          </Section>
          <Section title={t('التوقيت', 'Timing')}>
            <div className="grid gap-2 text-sm sm:grid-cols-3">
              <div className="rounded-2xl bg-sand p-3"><div className="text-xs text-ink/50">{t('انتهاء الحجز', 'Stay ended')}</div><b>{date(c.bookingEndAt)} {time(c.bookingEndAt)}</b></div>
              <div className="rounded-2xl bg-sand p-3"><div className="text-xs text-ink/50">{t('تقديم الطلب', 'Submitted')}</div><b>{date(c.submittedAt)} {time(c.submittedAt)}</b></div>
              <div className="rounded-2xl bg-sand p-3"><div className="text-xs text-ink/50">{c.claimantRole === 'Host' ? t('المهلة (48 ساعة)', 'Window (48h)') : t('بعد انتهاء الحجز', 'After stay end')}</div>
                <b className="flex items-center gap-1"><Clock className="size-4" />{c.hoursAfterEnd < 0 ? t('أثناء الإقامة', 'During stay') : t(`بعد ${c.hoursAfterEnd} ساعة`, `${c.hoursAfterEnd}h after`)}</b>
                {c.deadlineAt && <div className="text-xs text-mint">{t('ضمن المهلة — تحقق النظام تلقائياً', 'Within the window — checked automatically')}</div>}</div>
            </div>
          </Section>
          <Section title={t('السبب والوصف', 'Reason & description')}><b>{c.reason}</b><p className="mt-1 whitespace-pre-wrap text-sm text-ink/70">{c.description}</p></Section>
          {c.items.map((i) => (
            <Section key={i.id} title={`${i.title} · ${money(i.amount)}`}>
              {i.description && <p className="mb-2 text-sm text-ink/60">{i.description}</p>}
              <div className="grid gap-3 md:grid-cols-2">
                <div><div className="mb-1 text-xs font-semibold text-ink/50">{t('قبل الإقامة', 'Before the stay')}</div><FileGrid files={i.before} /></div>
                <div><div className="mb-1 text-xs font-semibold text-ink/50">{t('بعد الإقامة', 'After the stay')}</div><FileGrid files={i.after} /></div>
              </div>
            </Section>
          ))}
          {c.documents.length > 0 && <Section title={t('مستندات إضافية', 'Other documents')}><FileGrid files={c.documents} /></Section>}
          <Section title={t('القرار', 'Decision')}>
            <KV items={[[t('المطلوب', 'Requested'), <b>{money(c.amountRequested)}</b>], c.amountApproved != null && [t('المعتمد', 'Approved'), <b className="text-mint">{money(c.amountApproved)}</b>], c.decidedAt && [t('تاريخ القرار', 'Decided'), `${date(c.decidedAt)} ${time(c.decidedAt)}`], c.decisionReason && [t('السبب', 'Reason'), c.decisionReason]]} />
            {c.status === 'UnderReview' && (
              <div className="mt-3 flex gap-2">
                <button className="btn-primary flex-1" onClick={() => setApprove({ amount: c.amountRequested, reason: '' })}><CheckCircle2 className="size-4" />{t('قبول (كلي أو جزئي)', 'Approve (full or partial)')}</button>
                <button className="btn flex-1 bg-coral text-white" onClick={() => setReject(true)}><X className="size-4" />{t('رفض', 'Reject')}</button>
              </div>
            )}
          </Section>
          <Section title={t('سجل الإجراءات', 'Activity')}><Timeline items={history} /></Section>
          <Modal open={!!approve} onClose={() => setApprove(null)} title={t('قبول طلب التعويض', 'Approve claim')}>
            {approve && (
              <div className="space-y-3">
                <div><label className="label">{t('المبلغ المعتمد', 'Approved amount')} ({t('حتى', 'up to')} {money(c.amountRequested)})</label><input type="number" className="input" value={approve.amount} onChange={(e) => setApprove({ ...approve, amount: e.target.value })} /></div>
                <div><label className="label">{t('سبب القرار *', 'Decision reason *')}</label><textarea className="input" value={approve.reason} onChange={(e) => setApprove({ ...approve, reason: e.target.value })} /></div>
                <p className="text-xs text-ink/55">{c.claimantRole === 'Host' ? t('يُضاف المبلغ لمستحقات المالك ويُخصم من الضيف (من التأمين عند الإفراج عنه).', 'Credited to the host and charged to the guest (taken from the deposit on release).') : t('يُضاف المبلغ للضيف (تحويل معلق) ويُخصم من مستحقات المالك.', 'Credited to the guest (pending transfer) and deducted from the host.')}</p>
                <button className="btn-primary w-full" disabled={busy || !approve.reason.trim() || !(+approve.amount > 0)} onClick={async () => {
                  setBusy(true)
                  try { await api.post(`/api/admin/claims/${id}/decision`, { approve: true, amount: +approve.amount, reason: approve.reason }); toast(t('تم حفظ القرار', 'Decision saved')); setApprove(null); st.reload(); onChanged() }
                  catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
                }}>{busy && <Spinner className="size-4" />}{t('اعتماد', 'Approve')}</button>
              </div>
            )}
          </Modal>
          <ReasonModal open={reject} onClose={() => setReject(false)} danger title={t('رفض طلب التعويض', 'Reject claim')} text={t('يصل السبب للطرفين.', 'Both parties see the reason.')}
            onSubmit={async (reason) => { await api.post(`/api/admin/claims/${id}/decision`, { approve: false, reason }); toast(t('تم الرفض', 'Rejected')); st.reload(); onChanged() }} />
        </div>
      )}
    </Loadable>
  )
}

export function AdminClaims() {
  const { t, money, date } = useLang()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('UnderReview')
  const [role, setRole] = useState('')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/claims' + qs({ status, role, q: dq, page }), [status, role, dq, page])
  const open = params.get('id')
  const setOpen = (id) => setParams(id ? { id } : {})
  const count = (s) => st.data?.counts.find((c) => c.status === s)?.count || 0
  return (
    <div>
      <DashHeader title={t('التعويضات', 'Compensation')} subtitle={t('مطالبات الملاك ضد الضيوف والضيوف ضد الملاك', 'Host-vs-guest and guest-vs-host claims')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1) }} tabs={[...Object.entries(claimStatus).map(([k, v]) => [k, `${t(v[0], v[1])} (${count(k)})`]), ['', t('الكل', 'All')]]} />
        <Select className="input !w-auto" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}><option value="">{t('كل الاتجاهات', 'Both directions')}</option><option value="Host">{t('مالك ضد ضيف', 'Host vs guest')}</option><option value="Guest">{t('ضيف ضد مالك', 'Guest vs host')}</option></Select>
        <div className="relative ms-auto w-full sm:w-72"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('رمز الطلب/الحجز أو الاسم', 'Claim/booking code or name')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} /></div>
      </div>
      <Loadable state={st} isEmpty={(d) => !d.result.items.length} empty={<EmptyRow text={t('لا توجد طلبات تعويض', 'No claims')} />}>
        {(d) => (
          <>
            <Table cols={[t('الرمز', 'Code'), t('الاتجاه', 'Direction'), t('مقدم الطلب', 'Claimant'), t('ضد', 'Against'), t('الحجز', 'Booking'), t('السبب', 'Reason'), t('المطلوب', 'Requested'), t('المعتمد', 'Approved'), t('أدلة', 'Evidence'), t('التاريخ', 'Date'), t('الحالة', 'Status')]} empty="—"
              rows={d.result.items.map((c) => [
                <button className="font-mono text-xs text-brand-700" onClick={() => setOpen(c.id)}>{c.code}</button>, c.claimantRole === 'Host' ? t('مالك ← ضيف', 'Host → guest') : t('ضيف ← مالك', 'Guest → host'),
                c.claimant, c.respondent, <span className="font-mono text-xs">{c.booking}</span>, <span className="line-clamp-1 max-w-40 whitespace-normal">{c.reason}</span>,
                money(c.amountRequested), c.amountApproved != null ? money(c.amountApproved) : '—', c.evidence, date(c.submittedAt), <StatusPill map={claimStatus} value={c.status} />,
              ])} />
            <Pager page={d.result.page} total={d.result.total} pageSize={d.result.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={t('طلب التعويض', 'Compensation claim')}>{open && <ClaimPanel id={open} onChanged={st.reload} />}</Drawer>
    </div>
  )
}
