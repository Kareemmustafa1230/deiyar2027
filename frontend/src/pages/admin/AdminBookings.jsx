import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, Unlock, XCircle } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Confirm, StatusBadge, Tabs } from '../../components/ui'
import {
  Drawer, EmptyRow, KV, Loadable, Pager, Pill, ReasonModal, Section, StatusPill, Timeline, cancelledBy, claimStatus, errorText, ticketStatus, transferStatus, useDebounced,
} from '../../components/kit'
import { ledgerKind } from './AdminFinance'
import { api, qs } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

function Outcome({ o, label }) {
  const { t, money } = useLang()
  return (
    <div className="rounded-2xl bg-sand p-3 text-xs">
      <div className="mb-1 font-semibold">{label}</div>
      <div className="flex justify-between"><span>{t('استرداد للضيف', 'Guest refund')}</span><b>{money(o.refund)}</b></div>
      {o.penalty > 0 && <div className="flex justify-between text-coral"><span>{t('غرامة على المالك', 'Host penalty')}</span><span>{money(o.penalty)}</span></div>}
      {o.compensation > 0 && <div className="flex justify-between"><span>{t('تعويض للضيف', 'Guest compensation')}</span><span>{money(o.compensation)}</span></div>}
      <div className="mt-1 text-ink/50">{o.ruleText}</div>
    </div>
  )
}

function BookingPanel({ id, onChanged }) {
  const { t, money, date, time } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/admin/bookings/${id}`, [id])
  const [cancelBy, setCancelBy] = useState(null)
  const [release, setRelease] = useState(false)
  const depositText = {
    claim_window_open: t('مهلة مطالبات المالك (48 ساعة) لم تنتهِ', 'Host claim window (48h) still open'),
    claim_open: t('توجد مطالبة أضرار قيد المراجعة', 'A damage claim is under review'),
    nothing_to_release: t('لا يوجد تأمين للإفراج عنه', 'Nothing to release'),
  }
  return (
    <Loadable state={st}>
      {(d) => {
        const b = d.booking
        return (
          <div className="space-y-4">
            <Section>
              <div className="mb-3 flex flex-wrap items-center gap-2"><b className="text-lg">{b.code}</b><StatusBadge status={b.status} />{b.cancelledBy && <Pill tone="red">{t('ألغاه', 'By')}: {t(...cancelledBy[b.cancelledBy])}</Pill>}</div>
              <KV items={[
                [t('الوحدة', 'Unit'), <Link className="text-brand-700" to={`/admin/properties?id=${b.property.id}`}>{b.property.title}</Link>],
                [t('الضيف', 'Guest'), <Link className="text-brand-700" to={`/admin/users?id=${b.guest?.id}`}>{b.guest?.fullName}</Link>],
                [t('المالك', 'Host'), <Link className="text-brand-700" to={`/admin/users?id=${b.property.host?.id}`}>{b.property.host?.fullName}</Link>],
                [t('الإقامة', 'Stay'), `${date(b.checkIn)} → ${date(b.checkOut)} (${b.nights})`],
                [t('الضيوف', 'Guests'), b.guests], [t('تاريخ الحجز', 'Booked'), date(b.createdAt)], [t('طريقة الدفع', 'Payment'), b.paymentMethod],
                [t('سياسة الإلغاء', 'Policy'), d.policy?.nameAr || t('لا توجد (القواعد الاحتياطية)', 'None (fallback rules)')],
              ]} />
            </Section>
            <Section title={t('المبالغ', 'Amounts')}>
              <KV items={[
                [t('الإيجار', 'Stay'), money(b.subtotal)], [t('رسوم الخدمة', 'Service fee'), money(b.serviceFee)], [t('الضريبة', 'VAT'), money(b.vat)],
                [t('التأمين', 'Deposit'), `${money(b.deposit)}${b.deposit > 0 ? (b.depositReleased ? ` · ${t('مُفرج عنه', 'released')}` : ` · ${t('محجوز', 'held')}`) : ''}`],
                b.extraFees > 0 && [t('رسوم تعديل', 'Change fees'), money(b.extraFees)], [t('الإجمالي المدفوع', 'Total paid'), <b>{money(b.total)}</b>],
                [t('عمولة المنصة من المالك', 'Host commission'), money(b.hostCommission)], [t('صافي المالك', 'Host net'), money(b.subtotal - b.hostCommission)],
              ]} />
            </Section>
            {b.status === 'Cancelled' && (
              <Section title={t('تفاصيل الإلغاء', 'Cancellation')}>
                <KV items={[
                  [t('المسؤول عن الإلغاء', 'Responsible'), b.cancelledBy ? t(...cancelledBy[b.cancelledBy]) : '—'], [t('نفّذه', 'Done by'), d.cancelledByName],
                  [t('التاريخ', 'Date'), b.cancelledAt && `${date(b.cancelledAt)} ${time(b.cancelledAt)}`], [t('السبب', 'Reason'), b.cancellationReason],
                  [t('المسترد', 'Refund'), money(b.refund)], [t('الغرامة', 'Penalty'), money(b.cancellationPenalty)], [t('التعويض', 'Compensation'), money(b.cancellationCompensation)],
                ]} />
                {b.cancellationRuleApplied && <p className="mt-2 text-xs text-ink/55">{b.cancellationRuleApplied}</p>}
              </Section>
            )}
            {d.preview && (
              <Section title={t('إلغاء الحجز الآن', 'Cancel now')}>
                <div className="grid gap-2 md:grid-cols-3">
                  <Outcome o={d.preview.guest} label={t('إذا كان المسؤول الضيف', 'If the guest is responsible')} />
                  <Outcome o={d.preview.host} label={t('إذا كان المسؤول المالك', 'If the host is responsible')} />
                  <Outcome o={d.preview.platform} label={t('إلغاء من المنصة', 'Platform cancellation')} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {['Guest', 'Host', 'Platform'].map((k) => <button key={k} className="btn-danger btn-sm" onClick={() => setCancelBy(k)}><XCircle className="size-4" />{t('إلغاء على مسؤولية', 'Cancel as')} {t(...cancelledBy[k])}</button>)}
                </div>
              </Section>
            )}
            {b.deposit > 0 && !b.depositReleased && b.status !== 'Cancelled' && (
              <Section title={t('مبلغ التأمين', 'Deposit')}>
                <p className="text-sm text-ink/60">{t('آخر موعد لمطالبات المالك:', 'Host claim deadline:')} {date(d.claimDeadline)} {time(d.claimDeadline)}</p>
                {d.depositRelease ? <p className="mt-2 text-sm text-amber-700">{depositText[d.depositRelease] || d.depositRelease}</p>
                  : <button className="btn-soft btn-sm mt-2" onClick={() => setRelease(true)}><Unlock className="size-4" />{t('الإفراج عن التأمين', 'Release deposit')}</button>}
              </Section>
            )}
            <Section title={t('القيود المالية', 'Ledger')}>
              <div className="divide-y divide-black/5 text-sm">
                {d.ledger.map((l) => <div key={l.id} className="flex justify-between gap-2 py-1.5"><span>{t(...(ledgerKind[l.kind] || [l.kind]))}<span className="text-xs text-ink/45"> · {l.description}</span></span><span className={l.amount < 0 ? 'text-coral' : ''}>{money(l.amount)}</span></div>)}
              </div>
              {d.transfers.length > 0 && <div className="mt-3 space-y-1">{d.transfers.map((x) => <div key={x.id} className="flex justify-between text-sm"><span>{x.code} → {x.recipient}</span><span className="flex items-center gap-2">{money(x.amount)}<StatusPill map={transferStatus} value={x.status} /></span></div>)}</div>}
            </Section>
            {(d.claims.length > 0 || d.tickets.length > 0 || d.review) && (
              <Section title={t('مرتبطات', 'Related')}>
                {d.claims.map((c) => <Link key={c.id} to={`/admin/claims?id=${c.id}`} className="flex justify-between py-1 text-sm"><span>{t('مطالبة', 'Claim')} {c.code}</span><StatusPill map={claimStatus} value={c.status} /></Link>)}
                {d.tickets.map((x) => <Link key={x.id} to={`/admin/tickets?id=${x.id}`} className="flex justify-between py-1 text-sm"><span>{t('دعم', 'Ticket')} #{x.id} {x.subject}</span><StatusPill map={ticketStatus} value={x.status} /></Link>)}
                {d.review && <Link to="/admin/reviews" className="block py-1 text-sm">{t('تقييم', 'Review')}: {d.review.overall}/10 {d.review.isHidden && `(${t('مخفي', 'hidden')})`}</Link>}
              </Section>
            )}
            <Section title={t('سجل الإجراءات', 'Activity')}><Timeline items={d.history} /></Section>
            <ReasonModal open={!!cancelBy} onClose={() => setCancelBy(null)} danger title={t('إلغاء الحجز', 'Cancel booking')}
              text={cancelBy && t(`سيُطبق حساب "${cancelledBy[cancelBy][0]}" وفق سياسة الإلغاء، وتُنشأ القيود والتحويلات تلقائياً.`, `The ${cancelledBy[cancelBy][1]} rule of the policy is applied and the ledger/transfers are created.`)}
              onSubmit={async (reason) => { await api.post(`/api/admin/bookings/${id}/cancel`, { by: cancelBy, reason }); toast(t('تم الإلغاء', 'Cancelled')); st.reload(); onChanged() }} />
            <Confirm open={release} onClose={() => setRelease(false)} title={t('الإفراج عن التأمين؟', 'Release deposit?')} text={t('يُسجل استرداد التأمين للضيف (بعد خصم أي تعويض أضرار معتمد) ويُنشأ تحويل.', 'The deposit is credited back to the guest (minus approved damages) and a transfer is created.')}
              onConfirm={async () => { try { await api.post(`/api/admin/bookings/${id}/release-deposit`); toast(t('تم الإفراج عن التأمين', 'Deposit released')); st.reload() } catch (e) { toast(errorText(e, t), 'error') } }} />
          </div>
        )
      }}
    </Loadable>
  )
}

export function AdminBookings() {
  const { t, money, date } = useLang()
  const [params, setParams] = useSearchParams()
  const [f, setF] = useState({ status: '', cancelledBy: '', q: '', guest: '', host: '', property: '', from: '', to: '' })
  const [page, setPage] = useState(1)
  const df = useDebounced(f)
  const userId = params.get('userId') || ''
  const st = useFetch('/api/admin/bookings' + qs({ ...df, userId, page }), [JSON.stringify(df), userId, page])
  const set = (patch) => { setF({ ...f, ...patch }); setPage(1) }
  const open = params.get('id')
  const setOpen = (id) => setParams(id ? { id } : userId ? { userId } : {})
  const count = (s) => st.data?.counts.find((c) => c.status === s)?.count || 0
  return (
    <div>
      <DashHeader title={t('الحجوزات', 'Bookings')} subtitle={t('كل حجوزات الضيوف، الملغاة منها وأسباب إلغائها', 'All bookings, cancellations and their reasons')} />
      {userId && <div className="mb-3"><Pill tone="blue">{t('مفلترة لمستخدم واحد', 'Filtered to one user')}</Pill> <button className="text-sm text-brand-700" onClick={() => setParams({})}>{t('إزالة', 'Clear')}</button></div>}
      <div className="mb-4"><Tabs value={f.status} onChange={(v) => set({ status: v })} tabs={[['', t('الكل', 'All')], ...['Confirmed', 'CheckedIn', 'Completed', 'Cancelled'].map((k) => [k, `${t(...({ Confirmed: ['مؤكدة', 'Confirmed'], CheckedIn: ['جارية', 'In stay'], Completed: ['مكتملة', 'Completed'], Cancelled: ['ملغاة', 'Cancelled'] })[k])} (${count(k)})`])]} /></div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('رقم الحجز', 'Booking code')} value={f.q} onChange={(e) => set({ q: e.target.value })} /></div>
        <input className="input" placeholder={t('الضيف (اسم أو جوال)', 'Guest (name/phone)')} value={f.guest} onChange={(e) => set({ guest: e.target.value })} />
        <input className="input" placeholder={t('المالك (اسم أو جوال)', 'Host (name/phone)')} value={f.host} onChange={(e) => set({ host: e.target.value })} />
        <input className="input" placeholder={t('الوحدة (اسم أو رمز)', 'Unit (name/code)')} value={f.property} onChange={(e) => set({ property: e.target.value })} />
        <Select className="input" value={f.cancelledBy} onChange={(e) => set({ cancelledBy: e.target.value })}><option value="">{t('أي جهة إلغاء', 'Cancelled by: any')}</option>{Object.entries(cancelledBy).map(([k, v]) => <option key={k} value={k}>{t('ألغاه', 'By')} {t(...v)}</option>)}</Select>
        <div><input type="date" className="input" value={f.from} onChange={(e) => set({ from: e.target.value })} title={t('من', 'From')} /></div>
        <div><input type="date" className="input" value={f.to} onChange={(e) => set({ to: e.target.value })} title={t('إلى', 'To')} /></div>
      </div>
      <Loadable state={st} isEmpty={(d) => !d.result.items.length} empty={<EmptyRow text={t('لا توجد حجوزات مطابقة', 'No matching bookings')} />}>
        {(d) => (
          <>
            <Table cols={[t('الرمز', 'Code'), t('الضيف', 'Guest'), t('الوحدة', 'Unit'), t('المالك', 'Host'), t('الإقامة', 'Stay'), t('الإجمالي', 'Total'), t('الحالة', 'Status'), t('الإلغاء', 'Cancellation')]} empty="—"
              rows={d.result.items.map((b) => [
                <button className="font-mono text-xs text-brand-700" onClick={() => setOpen(b.id)}>{b.code}</button>, b.guest?.fullName,
                <span className="line-clamp-1 max-w-48 whitespace-normal">{b.property.title}</span>, b.property.host?.fullName,
                `${date(b.checkIn, { day: 'numeric', month: 'short' })} → ${date(b.checkOut, { day: 'numeric', month: 'short' })}`, money(b.total), <StatusBadge status={b.status} />,
                b.status === 'Cancelled' ? <span className="text-xs">{b.cancelledBy ? t(...cancelledBy[b.cancelledBy]) : '—'}{b.cancelledAt && ` · ${date(b.cancelledAt)}`}{b.cancellationReason && <div className="line-clamp-1 max-w-40 whitespace-normal text-ink/50">{b.cancellationReason}</div>}</span> : '—',
              ])} />
            <Pager page={d.result.page} total={d.result.total} pageSize={d.result.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={t('تفاصيل الحجز', 'Booking details')}>{open && <BookingPanel id={open} onChanged={st.reload} />}</Drawer>
    </div>
  )
}
