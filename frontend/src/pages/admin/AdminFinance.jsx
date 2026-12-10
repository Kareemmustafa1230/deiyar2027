import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { AlertTriangle, FileSpreadsheet, Send, Search } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Modal, Spinner, StatCard, Tabs } from '../../components/ui'
import { Drawer, EmptyRow, Loadable, Pager, Pill, StatusPill, errorText, transferStatus, useDebounced } from '../../components/kit'
import { OwnerFinancePanel } from '../host/HostFinance'
import { api, qs } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

export const ledgerKind = {
  GuestPayment: ['دفعة ضيف', 'Guest payment'], PlatformFee: ['رسوم خدمة (إيراد)', 'Service fee (revenue)'], HostCommission: ['عمولة من المالك (إيراد)', 'Host commission (revenue)'],
  Vat: ['ضريبة', 'VAT'], HostEarning: ['مستحق للمالك', 'Host earning'], DepositHeld: ['تأمين محجوز', 'Deposit held'], GuestRefund: ['استرداد للضيف', 'Guest refund'],
  HostEarningReversal: ['عكس مستحق المالك', 'Host earning reversed'], HostPenalty: ['غرامة/خصم على المالك', 'Host penalty'], GuestCompensation: ['تعويض للضيف', 'Guest compensation'],
  HostCompensation: ['تعويض للمالك', 'Host compensation'], DamageCharge: ['خصم أضرار من الضيف', 'Damage charge'], DepositRefund: ['إرجاع تأمين', 'Deposit refund'],
  TransferOut: ['تحويل منفّذ', 'Transfer paid'], PlatformPenaltyIncome: ['صافي غرامات (إيراد)', 'Net penalties (revenue)'],
}
const transferKind = { HostPayout: ['مستحقات مالك', 'Host payout'], GuestRefund: ['استرداد ضيف', 'Guest refund'], Compensation: ['تعويض', 'Compensation'] }

function Summary() {
  const { t, money } = useLang()
  const [range, setRange] = useState({ from: '', to: '' })
  const st = useFetch('/api/admin/finance/summary' + qs(range), [range.from, range.to])
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">{t('من', 'From')}<input type="date" className="input" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label>
        <label className="text-sm">{t('إلى', 'To')}<input type="date" className="input" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label>
        <span className="text-xs text-ink/45">{t('حسب تاريخ تسجيل القيد', 'By ledger entry date')}</span>
      </div>
      <Loadable state={st}>
        {(d) => (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard icon="wallet" label={t('مدفوعات الضيوف', 'Guest payments')} value={money(d.guestPayments)} />
              <StatCard icon="trending-up" tone="mint" label={t('إيراد المنصة', 'Platform revenue')} value={money(d.platformRevenue)} hint={t(`رسوم ${money(d.platformFees)} · عمولات ${money(d.hostCommission)} · غرامات ${money(d.penaltyIncome)}`, `Fees ${money(d.platformFees)} · commission ${money(d.hostCommission)} · penalties ${money(d.penaltyIncome)}`)} />
              <StatCard icon="building-2" tone="gold" label={t('مستحقات الملاك (صافي)', 'Host earnings (net)')} value={money(d.hostEarnings)} />
              <StatCard icon="receipt" tone="coral" label={t('الضريبة المحصلة', 'VAT collected')} value={money(d.vat)} />
              <StatCard icon="undo-2" tone="coral" label={t('الاستردادات', 'Refunds')} value={money(d.refunds)} />
              <StatCard icon="shield-alert" tone="gold" label={t('التعويضات', 'Compensation')} value={money(d.compensations)} />
              <StatCard icon="lock" label={t('تأمينات محجوزة حالياً', 'Deposits currently held')} value={money(d.depositsHeld)} />
              <StatCard icon="send" tone="mint" label={t('المبالغ المحوّلة', 'Paid out')} value={money(d.paidOut)} />
            </div>
            <div className="card mt-6 p-5">
              <h3 className="mb-3 font-semibold">{t('التحويلات حسب الحالة', 'Transfers by status')}</h3>
              {d.transfers.length ? (
                <div className="grid gap-2 sm:grid-cols-3">
                  {d.transfers.map((x, i) => <div key={i} className="flex items-center justify-between rounded-2xl bg-sand p-3 text-sm"><span>{t(...transferKind[x.kind])} <StatusPill map={transferStatus} value={x.status} /></span><b>{money(x.amount)} ({x.count})</b></div>)}
                </div>
              ) : <p className="text-sm text-ink/45">{t('لا توجد تحويلات', 'No transfers')}</p>}
            </div>
          </>
        )}
      </Loadable>
    </div>
  )
}

const scheduleText = (a, t, money) => ({ AfterCheckout: t('بعد كل إقامة', 'After each stay'), Threshold: t(`عند ${money(a.payoutThreshold)}`, `At ${money(a.payoutThreshold)}`), Weekly: t('أسبوعي', 'Weekly') })[a.payoutSchedule]

const payoutErrors = {
  no_bank_account: ['المالك ما أضاف حساب بنكي', 'The owner has no bank account'],
  exceeds_balance: ['المبلغ أكبر من رصيد المالك المتاح', 'Amount exceeds the available balance'],
  invalid_amount: ['المبلغ غير صحيح', 'Invalid amount'],
}

/** Owners with money to send, with their bank account and chosen schedule, so finance can create the payouts in one step. */
function DuePayouts({ onCreated }) {
  const { t, money, date } = useLang()
  const toast = useToast()
  const st = useFetch('/api/admin/finance/accounts?role=Host')
  const [picked, setPicked] = useState(null)
  const [busy, setBusy] = useState(false)
  return (
    <Loadable state={st} isEmpty={(list) => !list.some((a) => a.payable > 0)} empty={<EmptyRow text={t('ما فيه مستحقات للملاك الحين', 'No owner balances to pay')} />}>
      {(all) => {
        const list = all.filter((a) => a.payable > 0)
        const selected = picked || new Set(list.filter((a) => a.payoutDue && a.bank && !a.bankChangedRecently).map((a) => a.id))
        const toggle = (id) => { const next = new Set(selected); if (next.has(id)) next.delete(id); else next.add(id); setPicked(next) }
        const chosen = list.filter((a) => selected.has(a.id))
        const total = chosen.reduce((s, a) => s + a.payable, 0)
        const create = async () => {
          setBusy(true)
          try {
            const r = await api.post('/api/admin/finance/payouts/batch', { items: chosen.map((a) => ({ hostId: a.id, amount: a.payable })) })
            toast(t(`انعملت ${r.created.length} حوالة${r.skipped.length ? ` وما انعملت ${r.skipped.length}` : ''}`, `${r.created.length} payouts created${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}`), r.skipped.length ? 'error' : undefined)
            setPicked(null); st.reload(); if (r.created.length) onCreated()
          } catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
        }
        return (
          <div className="space-y-4">
            <p className="text-xs text-ink/55">{t('المحدد تلقائيًا: الملاك اللي جا موعد تحويلهم حسب اختيارهم وعندهم حساب بنكي. الحوالة تنعمل بحالة "معلقة"، وبعد التحويل من البنك غيّر حالتها إلى "تم التحويل" مع الرقم المرجعي من تبويب التحويلات.', 'Pre-selected: owners whose schedule is due and who have a bank account. Payouts start as Pending; after sending them from the bank, mark them Paid with the reference in the Transfers tab.')}</p>
            <Table cols={['', t('المالك', 'Owner'), t('الحساب البنكي', 'Bank account'), t('مدة التحويل', 'Schedule'), t('القابل للتحويل', 'Payable'), '']}
              rows={list.map((a) => [
                <input key="c" type="checkbox" className="accent-brand-600" disabled={!a.bank} checked={selected.has(a.id)} onChange={() => toggle(a.id)} aria-label={a.fullName} />,
                <Link key="n" className="font-semibold text-brand-700" to={`/admin/users?id=${a.id}`}>{a.fullName}</Link>,
                a.bank ? <span key="b" className="text-xs"><b>{a.bank.payoutBankName}</b> · {a.bank.payoutAccountName}<span className="block font-mono" dir="ltr">{a.bank.payoutIban}</span></span> : <span key="b" className="text-xs text-coral">{t('بدون حساب بنكي', 'No bank account')}</span>,
                scheduleText(a, t, money),
                <b key="p" className="text-mint">{money(a.payable)}</b>,
                <span key="f" className="flex flex-wrap gap-1">
                  {a.payoutDue ? <Pill tone="green">{t('جا موعده', 'Due')}</Pill> : <Pill tone="gray">{t('مو موعده', 'Not due')}</Pill>}
                  {a.bankChangedRecently && <Pill tone="red"><AlertTriangle className="me-1 size-3.5" />{t(`تغيّر الحساب ${date(a.payoutBankUpdatedAt)}`, `Bank changed ${date(a.payoutBankUpdatedAt)}`)}</Pill>}
                </span>,
              ])} />
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sand p-4">
              <span className="text-sm">{t(`المحدد: ${chosen.length} مالك · ${money(total)}`, `Selected: ${chosen.length} owners · ${money(total)}`)}</span>
              <button type="button" className="btn-primary" disabled={busy || chosen.length === 0} onClick={create}>{busy && <Spinner className="size-4" />}<Send className="size-4" />{t('إنشاء الحوالات', 'Create payouts')}</button>
            </div>
          </div>
        )
      }}
    </Loadable>
  )
}

function Accounts({ role, onPay }) {
  const { t, money } = useLang()
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/finance/accounts' + qs({ role, q: dq }), [role, dq])
  const host = role === 'Host'
  const [owner, setOwner] = useState(null)
  return (
    <div>
      <Drawer open={!!owner} onClose={() => setOwner(null)} wide title={owner ? t(`المعاملات المالية · ${owner.fullName}`, `Finance · ${owner.fullName}`) : ''}>{owner && <OwnerFinancePanel hostId={owner.id} />}</Drawer>
      <div className="relative mb-4 w-full sm:w-72"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('الاسم أو الجوال', 'Name or phone')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <p className="mb-3 text-xs text-ink/50">{host
        ? t('المستحق = أرباح الإقامات + التعويضات − العكوسات والغرامات. القابل للتحويل يستثني أرباح الإقامات اللي ما مر على مغادرتها 48 ساعة والتحويلات المعلقة.', 'Owed = stay earnings + compensation − reversals and penalties. Payable excludes stays not yet 48 hours past check-out and pending transfers.')
        : t('المستحق للضيف = الاستردادات والتعويضات وإرجاع التأمين − خصومات الأضرار.', 'Owed to guest = refunds, compensation and deposit returns − damage charges.')}</p>
      <Loadable state={st} empty={<EmptyRow text={t('لا توجد حسابات', 'No accounts')} />}>
        {(list) => (
          <Table cols={[t('الاسم', 'Name'), ...(host ? [] : [t('إجمالي ما دفعه', 'Paid in')]), t('المستحق', 'Credits'), t('الخصومات', 'Deductions'), t('المحوّل', 'Paid out'), t('المتبقي', 'Remaining'), ...(host ? [t('محجوز لحين المغادرة', 'On hold')] : []), t('معلق', 'Pending'), t('قابل للتحويل', 'Payable'), '']} empty="—"
            rows={list.map((a) => [
              <span key="name"><Link className="font-semibold text-brand-700" to={`/admin/users?id=${a.id}`}>{a.fullName}</Link>
                {host && <span className="block text-[11px] font-normal text-ink/50">{a.bank ? <span dir="ltr">{a.bank.payoutBankName} · {a.bank.payoutIban}</span> : <span className="text-coral">{t('بدون حساب بنكي', 'No bank account')}</span>}
                  {' · '}{scheduleText(a, t, money)}{a.bankChangedRecently && <b className="ms-1 text-coral">· {t('حساب بنكي جديد', 'New bank account')}</b>}
                  {a.payoutDue && <b className="ms-1 text-mint">· {t('موعد التحويل', 'Due now')}</b>}</span>}</span>, ...(host ? [] : [money(a.paidIn)]),
              money(a.credits), a.debits ? <span className="text-coral">{money(a.debits)}</span> : '—', money(a.paid),
              <b className={a.balance < 0 ? 'text-coral' : ''}>{money(a.balance)}</b>, ...(host ? [money(a.upcoming)] : []), a.pendingTransfers ? money(a.pendingTransfers) : '—',
              <b className="text-mint">{money(a.payable)}</b>,
              <span key="act" className="flex gap-1.5">
                {a.payable > 0 && <button className="btn-soft btn-sm" onClick={() => onPay(a, host ? 'HostPayout' : 'GuestRefund', st.reload)}><Send className="size-4" />{t('تحويل', 'Pay')}</button>}
                {host && <button className="btn-ghost btn-sm" onClick={() => setOwner(a)}><FileSpreadsheet className="size-4" />{t('كشف الحساب', 'Statement')}</button>}
              </span>,
            ])} />
        )}
      </Loadable>
    </div>
  )
}

function Transfers() {
  const { t, money, date } = useLang()
  const toast = useToast()
  const [status, setStatus] = useState('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const st = useFetch('/api/admin/finance/transfers' + qs({ status, kind, page }), [status, kind, page])
  const [act, setAct] = useState(null)
  const [f, setF] = useState({ reference: '', note: '' })
  const next = { Pending: ['Processing', 'Paid', 'Failed', 'Cancelled'], Processing: ['Paid', 'Failed'], Failed: ['Pending', 'Cancelled'] }
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-3">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1) }} tabs={[['', t('الكل', 'All')], ...Object.entries(transferStatus).map(([k, v]) => [k, t(v[0], v[1])])]} />
        <Select className="input !w-auto" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1) }}><option value="">{t('كل الأنواع', 'All kinds')}</option>{Object.entries(transferKind).map(([k, v]) => <option key={k} value={k}>{t(...v)}</option>)}</Select>
      </div>
      <Loadable state={st} isEmpty={(d) => !d.items.length} empty={<EmptyRow text={t('لا توجد تحويلات', 'No transfers')} />}>
        {(d) => (
          <>
            <Table cols={[t('الرمز', 'Code'), t('المستفيد', 'Recipient'), t('النوع', 'Kind'), t('المبلغ', 'Amount'), t('ملاحظة', 'Note'), t('المرجع', 'Reference'), t('التاريخ', 'Date'), t('الحالة', 'Status'), '']} empty="—"
              rows={d.items.map((x) => [
                <span className="font-mono text-xs">{x.code}</span>, <span key="r"><Link className="text-brand-700" to={`/admin/users?id=${x.recipient.id}`}>{x.recipient.fullName}</Link>{x.payoutIban && <span className="block text-[11px] text-ink/55">{x.payoutBankName} · <span className="font-mono" dir="ltr">{x.payoutIban}</span></span>}</span>, t(...transferKind[x.kind]), <b>{money(x.amount)}</b>,
                <span className="line-clamp-1 max-w-48 whitespace-normal text-xs">{x.note}{x.bookingId && <Link className="ms-1 text-brand-700" to={`/admin/bookings?id=${x.bookingId}`}>↗</Link>}</span>,
                x.reference ? <span dir="ltr">{x.reference}</span> : '—', `${date(x.createdAt)}${x.paidAt ? ` → ${date(x.paidAt)}` : ''}`, <StatusPill map={transferStatus} value={x.status} />,
                next[x.status] ? <Select className="rounded-xl border border-black/10 bg-white px-2 py-1 text-xs" value="" onChange={(e) => { setF({ reference: '', note: '' }); setAct({ x, to: e.target.value }) }}>
                  <option value="">{t('تغيير الحالة…', 'Change…')}</option>{next[x.status].map((k) => <option key={k} value={k}>{t(transferStatus[k][0], transferStatus[k][1])}</option>)}
                </Select> : null,
              ])} />
            <Pager page={d.page} total={d.total} pageSize={d.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
      <Modal open={!!act} onClose={() => setAct(null)} title={act && `${act.x.code}: ${t(transferStatus[act.to][0], transferStatus[act.to][1])}`}>
        {act && (
          <div className="space-y-3">
            <p className="text-sm">{act.x.recipient.fullName} · <b>{money(act.x.amount)}</b></p>
            {act.to === 'Paid' && <div><label className="label">{t('مرجع التحويل البنكي *', 'Bank reference *')}</label><input className="input" dir="ltr" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></div>}
            <div><label className="label">{t('ملاحظة', 'Note')}{['Failed', 'Cancelled'].includes(act.to) && ' *'}</label><textarea className="input" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></div>
            {act.to === 'Paid' && <p className="text-xs text-ink/55">{t('سجّل الحالة "تم التحويل" فقط بعد تنفيذ التحويل فعلياً من البنك؛ يُخصم المبلغ من رصيد المستفيد في السجل.', 'Mark as paid only after the bank transfer is done; it is deducted from the recipient balance.')}</p>}
            <button className="btn-primary w-full" disabled={(act.to === 'Paid' && !f.reference.trim()) || (['Failed', 'Cancelled'].includes(act.to) && !f.note.trim())} onClick={async () => {
              try { await api.post(`/api/admin/finance/transfers/${act.x.id}/status`, { status: act.to, ...f }); toast(t('تم التحديث', 'Updated')); setAct(null); st.reload() } catch (e) { toast(errorText(e, t), 'error') }
            }}>{t('تأكيد', 'Confirm')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}

function LedgerList() {
  const { t, money, date, time } = useLang()
  const [kind, setKind] = useState('')
  const [q, setQ] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/finance/ledger' + qs({ kind, q: dq, ...range, page, pageSize: 30 }), [kind, dq, range.from, range.to, page])
  return (
    <div>
      <div className="mb-4 grid gap-3 sm:grid-cols-4">
        <Select className="input" value={kind} onChange={(e) => { setKind(e.target.value); setPage(1) }}><option value="">{t('كل أنواع القيود', 'All entry types')}</option>{Object.entries(ledgerKind).map(([k, v]) => <option key={k} value={k}>{t(...v)}</option>)}</Select>
        <input className="input" placeholder={t('بحث في الوصف أو الاسم', 'Search description or name')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} />
        <input type="date" className="input" value={range.from} onChange={(e) => { setRange({ ...range, from: e.target.value }); setPage(1) }} />
        <input type="date" className="input" value={range.to} onChange={(e) => { setRange({ ...range, to: e.target.value }); setPage(1) }} />
      </div>
      <Loadable state={st} isEmpty={(d) => !d.items.length} empty={<EmptyRow text={t('لا توجد قيود', 'No entries')} />}>
        {(d) => (
          <>
            <Table cols={[t('التاريخ', 'Date'), t('النوع', 'Type'), t('الطرف', 'Party'), t('الحجز', 'Booking'), t('الوصف', 'Description'), t('المبلغ', 'Amount')]} empty="—"
              rows={d.items.map((l) => [
                `${date(l.createdAt)} ${time(l.createdAt)}`, t(...(ledgerKind[l.kind] || [l.kind])), l.user ? <Link className="text-brand-700" to={`/admin/users?id=${l.user.id}`}>{l.user.fullName}</Link> : t('المنصة', 'Platform'),
                l.booking ? <Link className="font-mono text-xs text-brand-700" to={`/admin/bookings?id=${l.bookingId}`}>{l.booking}</Link> : '—',
                <span className="line-clamp-1 max-w-64 whitespace-normal text-xs">{l.description}</span>, <b className={l.amount < 0 ? 'text-coral' : ''}>{money(l.amount)}</b>,
              ])} />
            <Pager page={d.page} total={d.total} pageSize={d.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
    </div>
  )
}

export function AdminFinance() {
  const { t, money } = useLang()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'summary'
  const [pay, setPay] = useState(null)
  const [busy, setBusy] = useState(false)
  return (
    <div>
      <DashHeader title={t('الحسابات والتحويلات المالية', 'Accounts & transfers')} subtitle={t('مدفوعات الضيوف، مستحقات الملاك، عمولة المنصة وسجل المعاملات الكامل', 'Guest payments, host earnings, platform commission and the full ledger')} />
      <div className="mb-5"><Tabs value={tab} onChange={(v) => setParams({ tab: v })} tabs={[['summary', t('الملخص', 'Summary')], ['hosts', t('حسابات الملاك', 'Host accounts')], ['guests', t('حسابات الضيوف', 'Guest accounts')], ['payouts', t('مستحقات الملاك', 'Owner payouts')], ['transfers', t('التحويلات', 'Transfers')], ['ledger', t('سجل المعاملات', 'Ledger')]]} /></div>
      {tab === 'summary' && <Summary />}
      {tab === 'hosts' && <Accounts role="Host" onPay={(a, kind, reload) => setPay({ a, kind, amount: a.payable, note: '', reload })} />}
      {tab === 'guests' && <Accounts role="Guest" onPay={(a, kind, reload) => setPay({ a, kind, amount: a.payable, note: '', reload })} />}
      {tab === 'payouts' && <DuePayouts onCreated={() => setParams({ tab: 'transfers' })} />}
      {tab === 'transfers' && <Transfers />}
      {tab === 'ledger' && <LedgerList />}
      <Modal open={!!pay} onClose={() => setPay(null)} title={t('إنشاء تحويل', 'Create transfer')}>
        {pay && (
          <div className="space-y-3">
            <p className="text-sm">{pay.a.fullName} · {t('قابل للتحويل', 'Payable')}: <b>{money(pay.a.payable)}</b></p>
            {pay.kind === 'HostPayout' && (pay.a.bank
              ? <p className="rounded-xl bg-sand p-3 text-xs">{pay.a.bank.payoutBankName} · {pay.a.bank.payoutAccountName}<span className="block font-mono" dir="ltr">{pay.a.bank.payoutIban}</span>{pay.a.bankChangedRecently && <b className="mt-1 block text-coral">{t('انتبه: المالك غيّر حسابه البنكي مؤخرًا، تأكد منه قبل التحويل.', 'Careful: the owner changed their bank account recently. Confirm it before paying.')}</b>}</p>
              : <p className="rounded-xl bg-coral/10 p-3 text-xs text-coral">{t('المالك ما أضاف حساب بنكي، فما تقدر تنشئ له حوالة.', 'The owner has no bank account, so a payout cannot be created.')}</p>)}
            <div><label className="label">{t('المبلغ', 'Amount')}</label><input type="number" className="input" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} /></div>
            <div><label className="label">{t('ملاحظة', 'Note')}</label><input className="input" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} /></div>
            <p className="text-xs text-ink/55">{t('يُنشأ التحويل بحالة "معلق". غيّر حالته إلى "تم التحويل" مع مرجع البنك بعد التنفيذ.', 'The transfer starts as Pending. Mark it Paid with the bank reference once done.')}</p>
            <button className="btn-primary w-full" disabled={busy || !(+pay.amount > 0)} onClick={async () => {
              setBusy(true)
              try { await api.post('/api/admin/finance/transfers', { recipientId: pay.a.id, kind: pay.kind, amount: +pay.amount, note: pay.note }); toast(t('تم إنشاء التحويل', 'Transfer created')); pay.reload(); setPay(null) }
              catch (e) { toast(payoutErrors[e.code] ? t(...payoutErrors[e.code]) : errorText(e, t), 'error') } finally { setBusy(false) }
            }}>{busy && <Spinner className="size-4" />}{t('إنشاء', 'Create')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}
