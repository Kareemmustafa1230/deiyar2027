import { useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { Banknote, ChevronLeft, ClipboardList, FileText, Landmark, Printer, Search, Wallet } from 'lucide-react'
import { DashHeader } from '../../components/DashLayout'
import { Confirm, Modal, Spinner } from '../../components/ui'
import { Drawer, EmptyRow, Loadable, Pill, errorText, useDebounced, Pager } from '../../components/kit'
import Select from '../../components/Select'
import { api, qs } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const SECTIONS = [
  ['transfers', Wallet, ['الحوالات المالية', 'Payouts'], ['تفاصيل الحوالات اللي وصلتك واللي جاية', 'Payouts sent to you and the next one']],
  ['invoices', FileText, ['الفواتير', 'Invoices'], ['الفواتير الضريبية لعمولة منصة ديار', 'Tax invoices for Diyar commission']],
  ['statements', ClipboardList, ['كشوف الحسابات', 'Statements'], ['كل العمليات على حسابك شهريًا', 'Every account movement, month by month']],
  ['payout', Banknote, ['طريقة ومدة استلامك للمبالغ', 'How and when you get paid'], ['حسابك البنكي ومتى توصلك المبالغ', 'Your bank account and payout schedule']],
]
const SCHEDULES = {
  AfterCheckout: ['التحويل المباشر (بعد 48 ساعة من مغادرة الضيف)', 'Direct (48 hours after the guest leaves)'],
  Threshold: ['التحويل عند وصول رصيدك لمبلغ محدد', 'When your balance reaches an amount'],
  Weekly: ['التحويل الأسبوعي', 'Weekly'],
}
const transferStatus = {
  Pending: ['قيد التنفيذ', 'Processing', 'amber'], Processing: ['قيد التنفيذ', 'Processing', 'amber'], Approved: ['قيد التنفيذ', 'Processing', 'amber'],
  Paid: ['تم التحويل', 'Sent', 'green'], Failed: ['تعذّر التحويل', 'Failed', 'red'], Cancelled: ['ملغاة', 'Cancelled', 'gray'], Rejected: ['ملغاة', 'Cancelled', 'gray'],
}
const monthLabel = (ym, ar) => new Date(`${ym}-01T12:00:00Z`).toLocaleDateString(ar ? 'ar-SA-u-ca-gregory-nu-latn' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })

function Row({ label, children, strong }) {
  return <div className="flex items-center justify-between gap-4 py-2 text-sm"><span className="text-ink/55">{label}</span><span className={strong ? 'text-lg font-bold' : 'font-medium'}>{children}</span></div>
}

/** Shell for the four finance pages: section links beside the content, tabs on phones. */
export function HostFinanceLayout() {
  const { t } = useLang()
  return (
    <div>
      <nav className="mb-6 flex gap-2 overflow-x-auto border-b border-black/5 pb-3 print:hidden" aria-label={t('المعاملات المالية', 'Finance')}>
        <NavLink to="/host/finance" end className="shrink-0 rounded-2xl px-3 py-2.5 text-sm font-semibold text-ink/55 hover:bg-brand-50">{t('المعاملات المالية', 'Finance')}</NavLink>
        {SECTIONS.map(([key, Icon, label]) => (
          <NavLink key={key} to={`/host/finance/${key}`}
            className={({ isActive }) => `flex shrink-0 items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold transition ${isActive ? 'bg-brand-600 text-white shadow-sm' : 'text-brand-800 hover:bg-brand-50'}`}><Icon className="size-4" />{t(...label)}</NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  )
}

export function HostFinanceHome() {
  const { t, money } = useLang()
  const st = useFetch('/api/host/finance/overview')
  return (
    <div>
      <DashHeader title={t('المعاملات المالية', 'Finance')} subtitle={st.data ? t(`رصيدك الحالي ${money(st.data.balance)}`, `Current balance ${money(st.data.balance)}`) : ''} />
      {st.data && !st.data.hasBank && (
        <Link to="/host/finance/payout" className="mb-5 flex items-center gap-2 rounded-2xl bg-gold/15 p-4 text-sm font-semibold text-amber-800"><Landmark className="size-5" />{t('أضف حسابك البنكي عشان نقدر نحوّل لك مبالغك', 'Add your bank account so we can send your payouts')}</Link>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {SECTIONS.map(([key, Icon, label, hint]) => (
          <Link key={key} to={`/host/finance/${key}`} className="card group flex items-center gap-4 p-6 transition hover:-translate-y-0.5 hover:shadow-float">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Icon className="size-6" /></span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2 font-bold text-brand-800">{t(...label)}{key === 'payout' && st.data?.hasBank && <Pill tone="green">{t('مفعّل', 'Active')}</Pill>}</span>
              <span className="mt-1 block text-sm text-ink/55">{t(...hint)}</span>
            </span>
            <ChevronLeft className="size-5 text-ink/40 transition group-hover:-translate-x-1 ltr:rotate-180" />
          </Link>
        ))}
      </div>
    </div>
  )
}

function TransferBookings({ id, onClose }) {
  const { t, money, date } = useLang()
  const st = useFetch(id ? `/api/host/finance/transfers/${id}/bookings` : null, [id])
  return (
    <Drawer open={!!id} onClose={onClose} title={t('الحجوزات في الحوالة', 'Bookings in this payout')}>
      <Loadable state={st} empty={<EmptyRow text={t('ما فيه حجوزات', 'No bookings')} />}>
        {(list) => (
          <div className="divide-y divide-black/5">
            {list.map((b) => (
              <div key={b.id} className="py-3 text-sm">
                <div className="flex justify-between gap-3"><b>{b.code}</b><b className="text-mint">{money(b.net)}</b></div>
                <div className="text-ink/60">{b.property}</div>
                <div className="text-xs text-ink/45">{date(b.checkIn)} ← {date(b.checkOut)} · {t('العمولة', 'Commission')} {money(b.hostCommission)}</div>
              </div>
            ))}
          </div>
        )}
      </Loadable>
    </Drawer>
  )
}

export function HostTransfers() {
  const { t, money, date, num } = useLang()
  const [f, setF] = useState({ from: '', to: '', q: '', upcoming: false, done: false })
  const q = useDebounced(f.q)
  const status = f.upcoming === f.done ? undefined : f.upcoming ? 'upcoming' : 'done'
  const filters = qs({ from: f.from, to: f.to, q, status })
  const [at, setAt] = useState({ filters, page: 1 })
  const page = at.filters === filters ? at.page : 1
  const st = useFetch('/api/host/finance/transfers' + filters + (filters ? '&' : '?') + `page=${page}&pageSize=10`, [filters, page])
  const [open, setOpen] = useState(null)
  const bookingsLink = (id, count) => <button type="button" className="font-medium text-brand-700 underline" onClick={() => setOpen(id)}>{count === 1 ? t('حجز واحد', '1 booking') : t(`${num(count)} حجوزات`, `${count} bookings`)}</button>
  return (
    <div>
      <DashHeader title={t('الحوالات المالية', 'Payouts')} />
      <div className="grid gap-6 xl:grid-cols-[1fr_260px]">
        <Loadable state={st} isEmpty={(d) => !d.upcoming && d.items.length === 0} empty={<EmptyRow text={t('ما فيه حوالات للحين', 'No payouts yet')} />}>
          {(d) => (
            <div className="space-y-4">
              {d.upcoming && (
                <div className="card overflow-hidden">
                  <div className="bg-brand-50 py-2 text-center text-sm font-bold text-brand-700">{t('قادمة', 'Upcoming')}</div>
                  <div className="grid gap-x-8 p-5 md:grid-cols-2">
                    <div>
                      <Row label={t('تاريخ التحويل المتوقع', 'Expected date')}>{d.upcoming.expected ? date(d.upcoming.expected) : t(`لما يوصل رصيدك ${money(d.upcoming.threshold)}`, `When you reach ${money(d.upcoming.threshold)}`)}</Row>
                      <Row label={t('طريقة التحويل', 'Method')}>{t('تحويل بنكي', 'Bank transfer')}</Row>
                      <Row label={t('رقم الآيبان', 'IBAN')}><span dir="ltr">{d.iban || <Link to="/host/finance/payout" className="text-coral underline">{t('أضف حسابك', 'Add account')}</Link>}</span></Row>
                    </div>
                    <div>
                      <Row label={t('الحجوزات', 'Bookings')}>{bookingsLink('upcoming', d.upcoming.bookings)}</Row>
                      <Row label={t('صافي المبلغ', 'Net amount')} strong>{money(d.upcoming.amount)}</Row>
                    </div>
                  </div>
                </div>
              )}
              {d.items.map((x) => {
                const [ar, en, tone] = transferStatus[x.status]
                return (
                  <div key={x.id} className="card overflow-hidden">
                    <div className={`py-2 text-center text-sm font-bold ${tone === 'green' ? 'bg-mint/10 text-mint' : tone === 'red' ? 'bg-coral/10 text-coral' : tone === 'amber' ? 'bg-gold/15 text-amber-700' : 'bg-black/5 text-ink/60'}`}>{t(ar, en)}</div>
                    <div className="grid gap-x-8 p-5 md:grid-cols-2">
                      <div>
                        <Row label={t('رقم الحوالة', 'Payout no.')}><span dir="ltr" className="font-bold">{x.code}</span></Row>
                        <Row label={t('تاريخ التحويل', 'Sent on')}>{date(x.createdAt)}</Row>
                        {x.paidAt && <Row label={t('تاريخ الوصول', 'Arrived on')}>{date(x.paidAt)}</Row>}
                        <Row label={t('طريقة التحويل', 'Method')}>{t('تحويل بنكي', 'Bank transfer')}</Row>
                      </div>
                      <div>
                        {d.iban && <Row label={t('رقم الآيبان', 'IBAN')}><span dir="ltr">{d.iban}</span></Row>}
                        {x.reference && <Row label={t('الرقم المرجعي للمعاملة', 'Bank reference')}><span dir="ltr">{x.reference}</span></Row>}
                        <Row label={t('الحجوزات', 'Bookings')}>{x.bookings ? bookingsLink(x.id, x.bookings) : '—'}</Row>
                        <Row label={x.status === 'Paid' ? t('صافي المبلغ المحوّل', 'Net amount sent') : t('صافي المبلغ', 'Net amount')} strong>{money(x.amount)}</Row>
                      </div>
                    </div>
                  </div>
                )
              })}
              <Pager page={page} total={d.total} pageSize={10} onChange={(p) => setAt({ filters, page: p })} />
            </div>
          )}
        </Loadable>
        <aside className="card h-fit space-y-5 p-5 xl:sticky xl:top-24">
          <div>
            <div className="mb-2 font-bold">{t('تحديد فترة', 'Date range')}</div>
            <label className="text-xs text-ink/55">{t('بداية الفترة', 'From')}<input type="date" className="input mt-1" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
            <label className="mt-2 block text-xs text-ink/55">{t('نهاية الفترة', 'To')}<input type="date" className="input mt-1" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
          </div>
          <div>
            <div className="mb-2 font-bold">{t('البحث', 'Search')}</div>
            <div className="relative"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('ابحث برقم الحجز', 'Booking number')} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} /></div>
          </div>
          <div>
            <div className="mb-2 font-bold">{t('حالة الحوالة', 'Status')}</div>
            <label className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="accent-brand-600" checked={f.upcoming} onChange={(e) => setF({ ...f, upcoming: e.target.checked })} />{t('قادمة', 'Upcoming')}</label>
            <label className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" className="accent-brand-600" checked={f.done} onChange={(e) => setF({ ...f, done: e.target.checked })} />{t('منفّذة', 'Sent')}</label>
          </div>
        </aside>
      </div>
      <TransferBookings id={open} onClose={() => setOpen(null)} />
    </div>
  )
}

function Invoice({ month, base = '/api/host/finance' }) {
  const { t, money, date } = useLang()
  const st = useFetch(`${base}/invoices/${month}`, [base, month])
  return (
    <Loadable state={st}>
      {(inv) => (
        <div className="card p-6 print:shadow-none">
          <div className="flex items-start justify-between gap-4">
            <div>
              <div className="text-lg font-bold">{t('فاتورة ضريبية', 'Tax invoice')} <span dir="ltr">#{inv.number}</span></div>
              <div className="mt-1 font-semibold">{inv.seller.name}</div>
              {inv.seller.address && <div className="text-sm text-ink/60">{inv.seller.address}</div>}
            </div>
            <button type="button" className="btn-ghost btn-sm print:hidden" onClick={() => window.print()}><Printer className="size-4" />{t('طباعة', 'Print')}</button>
          </div>
          <div className="mt-4 grid gap-1 text-sm text-ink/70 sm:grid-cols-2">
            <div>{t('التاريخ', 'Date')}: {date(inv.issuedAt)}</div>
            {inv.seller.vatNumber && <div>{t('الرقم الضريبي', 'VAT no.')}: <span dir="ltr">{inv.seller.vatNumber}</span></div>}
            <div>{t('العميل', 'Customer')}: {inv.buyer.fullName}</div>
          </div>
          <table className="mt-5 w-full text-sm">
            <thead><tr className="border-y border-dashed border-black/20 text-ink/55"><th className="py-2 text-start font-semibold">{t('البيان', 'Description')}</th><th className="py-2 text-end font-semibold">{t('المبلغ', 'Amount')}</th></tr></thead>
            <tbody className="divide-y divide-black/5">{inv.lines.map((l, i) => <tr key={i}><td className="py-3 pe-4">{l.description}</td><td className="py-3 text-end tabular-nums">{money(l.amount)}</td></tr>)}</tbody>
          </table>
          <div className="mt-4 space-y-1 border-t border-dashed border-black/20 pt-4 text-sm">
            <Row label={t('المبلغ قبل الضريبة', 'Before VAT')}>{money(inv.subtotal)}</Row>
            <Row label={t(`ضريبة القيمة المضافة (${inv.vatPercent}%)`, `VAT (${inv.vatPercent}%)`)}>{money(inv.vat)}</Row>
            <Row label={t('المجموع شامل الضريبة', 'Total incl. VAT')} strong>{money(inv.total)}</Row>
          </div>
          {inv.qrSvg && <div className="mt-5 flex justify-center" dangerouslySetInnerHTML={{ __html: inv.qrSvg }} />}
        </div>
      )}
    </Loadable>
  )
}

export function HostInvoices() {
  const { t, money, date } = useLang()
  const st = useFetch('/api/host/finance/invoices')
  const [month, setMonth] = useState(null)
  return (
    <div>
      <DashHeader title={t('الفواتير', 'Invoices')} subtitle={t('فاتورة شهرية بعمولة المنصة على حجوزاتك', 'A monthly invoice for the platform commission on your bookings')} />
      <Loadable state={st} empty={<EmptyRow text={t('ما فيه فواتير للحين', 'No invoices yet')} />}>
        {(list) => {
          const current = month || list[0].month
          return (
            <div className="grid gap-6 xl:grid-cols-[1fr_260px]">
              <Invoice month={current} />
              <div className="space-y-2 print:hidden xl:max-h-[70vh] xl:overflow-y-auto">
                {list.map((inv) => (
                  <button key={inv.month} type="button" onClick={() => setMonth(inv.month)} className={`w-full rounded-2xl border p-4 text-start text-sm transition ${inv.month === current ? 'border-brand-500 bg-brand-50' : 'border-black/10 bg-white hover:border-brand-300'}`}>
                    <div className="flex justify-between"><span className="text-ink/55">{t('الرقم', 'No.')}</span><b dir="ltr">{inv.number}</b></div>
                    <div className="flex justify-between"><span className="text-ink/55">{t('التاريخ', 'Date')}</span><span>{date(inv.issuedAt)}</span></div>
                    <div className="flex justify-between"><span className="text-ink/55">{t('المبلغ', 'Amount')}</span><b>{money(inv.total)}</b></div>
                  </button>
                ))}
              </div>
            </div>
          )
        }}
      </Loadable>
    </div>
  )
}

function Statement({ month, base = '/api/host/finance' }) {
  const { t, money, date } = useLang()
  const st = useFetch(`${base}/statements/${month}`, [base, month])
  return (
    <Loadable state={st}>
      {(s) => (
        <div className="card overflow-hidden">
          <div className="border-b border-black/5 p-5">
            <h2 className="text-xl font-bold">{t(`كشف حساب ${monthLabel(s.month, true)}`, `Statement for ${monthLabel(s.month, false)}`)}</h2>
            <p className="mt-1 text-sm text-ink/55">{t('من', 'From')} {date(s.from)} {t('إلى', 'to')} {date(s.to)}</p>
            <div className="mt-2 flex flex-wrap gap-x-6 text-sm"><span>{t('رصيد أول المدة', 'Opening balance')} <b>{money(s.opening)}</b></span><span>{t('رصيد آخر المدة', 'Closing balance')} <b>{money(s.closing)}</b></span></div>
          </div>
          {s.lines.length === 0 ? <div className="p-6"><EmptyRow text={t('ما فيه عمليات في هالشهر', 'No movements this month')} /></div> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-sand text-ink/55"><tr><th className="px-4 py-3 text-start font-semibold">{t('التاريخ', 'Date')}</th><th className="px-4 py-3 text-start font-semibold">{t('البيان', 'Description')}</th><th className="px-4 py-3 text-end font-semibold">{t('الرصيد', 'Balance')}</th><th className="px-4 py-3 text-end font-semibold">{t('المبلغ', 'Amount')}</th></tr></thead>
                <tbody className="divide-y divide-black/5">
                  {s.lines.map((l, i) => (
                    <tr key={i}>
                      <td className="whitespace-nowrap px-4 py-3 align-top">{date(l.at)}</td>
                      <td className="min-w-64 px-4 py-3">{l.text}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-end font-semibold tabular-nums">{money(l.balance)}</td>
                      <td className={`whitespace-nowrap px-4 py-3 text-end font-semibold tabular-nums ${l.amount < 0 ? 'text-coral' : 'text-mint'}`} dir="ltr">{l.amount > 0 ? '+' : ''}{money(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-black/5 bg-sand/60 p-5"><b>{t('إجمالي كشف الحساب', 'Statement total')}</b><b className="text-xl text-brand-700">{money(s.closing)}</b></div>
          <p className="px-5 pb-4 text-xs text-ink/45">{t('العمولة شاملة ضريبة القيمة المضافة، ومفصولة هنا عشان توضح لك قيمة الضريبة.', 'The commission includes VAT; it is split here to show the VAT amount.')}</p>
        </div>
      )}
    </Loadable>
  )
}

export function HostStatements() {
  const { t, ar } = useLang()
  const st = useFetch('/api/host/finance/statements')
  const [month, setMonth] = useState(null)
  return (
    <div>
      <DashHeader title={t('كشوف الحسابات', 'Statements')} action={<Link to="/host/statement" className="btn-ghost btn-sm">{t('تقرير الحجوزات (Excel)', 'Bookings report (Excel)')}</Link>} />
      <Loadable state={st}>
        {(months) => {
          const current = month || months[0]
          return (
            <div className="grid gap-6 xl:grid-cols-[1fr_240px]">
              <Statement month={current} />
              <div className="space-y-2 xl:max-h-[70vh] xl:overflow-y-auto">
                <div className="font-bold">{t('آخر كشوفات الحساب', 'Recent statements')}</div>
                {months.map((m) => (
                  <button key={m} type="button" onClick={() => setMonth(m)} className={`flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-sm transition ${m === current ? 'border-brand-500 bg-brand-50 font-semibold' : 'border-black/10 bg-white hover:border-brand-300'}`}>
                    {t(`شهر ${monthLabel(m, ar)}`, monthLabel(m, ar))}<ChevronLeft className="size-4 text-ink/40 ltr:rotate-180" />
                  </button>
                ))}
              </div>
            </div>
          )
        }}
      </Loadable>
    </div>
  )
}

export function HostPayoutMethod() {
  const { t, money } = useLang()
  const toast = useToast()
  const st = useFetch('/api/host/finance/payout')
  const [bank, setBank] = useState(null)
  const [schedule, setSchedule] = useState(null)
  const [del, setDel] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (fn, ok) => {
    setBusy(true)
    try { await fn(); toast(ok); setBank(null); setSchedule(null); st.reload() } catch (e) { toast(t(...({ invalid_iban: ['رقم الآيبان غير صحيح، تأكد إنه يبدأ بـ SA ومكوّن من 24 خانة', 'Invalid IBAN: it must start with SA and have 24 characters'], invalid_threshold: ['المبلغ لازم يكون بين 100 و100,000 ر.س', 'Amount must be between 100 and 100,000 SAR'], transfer_in_progress: ['فيه حوالة قيد التنفيذ، ما تقدر تحذف الحساب الحين', 'A payout is in progress, so the account cannot be removed now'] }[e.code] || [errorText(e, t), errorText(e, t)])), 'error') } finally { setBusy(false) }
  }
  return (
    <div>
      <DashHeader title={t('طريقة ومدة استلام المبالغ', 'How and when you get paid')} />
      <Loadable state={st}>
        {(d) => (
          <div className="max-w-3xl space-y-5">
            <section className="card p-6">
              <h2 className="text-lg font-bold">{t('طريقة استلام المبالغ', 'Payout method')}</h2>
              {d.bank ? (
                <>
                  <div className="mt-3 divide-y divide-black/5">
                    <Row label={t('طريقة الاستلام', 'Method')}>{t('تحويل بنكي', 'Bank transfer')}</Row>
                    <Row label={t('اسم البنك', 'Bank')}>{d.bank.bankName}</Row>
                    <Row label={t('اسم صاحب الحساب', 'Account holder')}>{d.bank.accountName}</Row>
                    <Row label={t('رقم الآيبان', 'IBAN')}><span dir="ltr">{d.bank.iban}</span></Row>
                  </div>
                  <div className="mt-4 flex justify-end gap-2 border-t border-black/5 pt-4">
                    <button type="button" className="btn-ghost btn-sm text-coral" onClick={() => setDel(true)}>{t('حذف', 'Remove')}</button>
                    <button type="button" className="btn-soft btn-sm" onClick={() => setBank({ ...d.bank })}>{t('تعديل', 'Edit')}</button>
                  </div>
                </>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-gold/15 p-4 text-sm text-amber-800">
                  {t('ما أضفت حساب بنكي للحين، وبدونه ما نقدر نحوّل لك مبالغك.', 'No bank account yet. We need one to send your payouts.')}
                  <button type="button" className="btn-primary btn-sm" onClick={() => setBank({ bankName: d.banks[0], accountName: '', iban: '' })}>{t('أضف حساب بنكي', 'Add bank account')}</button>
                </div>
              )}
            </section>
            <section className="card p-6">
              <div className="flex items-center justify-between"><h2 className="text-lg font-bold">{t('مدة تحويل المبالغ', 'Payout schedule')}</h2><button type="button" className="btn-soft btn-sm" onClick={() => setSchedule({ schedule: d.schedule, threshold: d.threshold || 5000 })}>{t('تعديل', 'Edit')}</button></div>
              <div className="mt-3 divide-y divide-black/5">
                <Row label={t('مدة التحويل', 'Schedule')}>{t(...SCHEDULES[d.schedule])}</Row>
                {d.schedule === 'Threshold' && <Row label={t('المبلغ', 'Amount')}>{money(d.threshold)}</Row>}
              </div>
            </section>
            <Modal open={!!bank} onClose={() => setBank(null)} title={t('حسابك البنكي', 'Your bank account')}>
              {bank && (
                <div className="space-y-3">
                  <label className="block text-sm font-semibold">{t('اسم البنك', 'Bank')}
                    <Select className="input mt-1" value={bank.bankName} onChange={(e) => setBank({ ...bank, bankName: e.target.value })}>{d.banks.map((b) => <option key={b} value={b}>{b}</option>)}</Select></label>
                  <label className="block text-sm font-semibold">{t('اسم صاحب الحساب (مثل ما هو في البنك)', 'Account holder (as registered at the bank)')}
                    <input className="input mt-1" value={bank.accountName} onChange={(e) => setBank({ ...bank, accountName: e.target.value })} /></label>
                  <label className="block text-sm font-semibold">{t('رقم الآيبان', 'IBAN')}
                    <input className="input mt-1 tracking-wider" dir="ltr" placeholder="SA00 0000 0000 0000 0000 0000" maxLength={34} value={bank.iban} onChange={(e) => setBank({ ...bank, iban: e.target.value.toUpperCase() })} /></label>
                  <p className="text-xs text-ink/50">{t('لو غيّرت الحساب بنرسل لك إشعار للتأكيد.', 'If you change the account we will notify you to confirm.')}</p>
                  <button type="button" className="btn-primary w-full" disabled={busy || !bank.accountName.trim() || bank.iban.replace(/\s/g, '').length < 24}
                    onClick={() => run(() => api.put('/api/host/finance/payout/bank', bank), t('انحفظ حسابك البنكي', 'Bank account saved'))}>{busy && <Spinner className="size-4" />}{t('حفظ', 'Save')}</button>
                </div>
              )}
            </Modal>
            <Drawer open={!!schedule} onClose={() => setSchedule(null)} title={t('مدة تحويل المبالغ لحسابك', 'When to send your money')}>
              {schedule && (
                <div className="space-y-4">
                  <p className="text-sm font-semibold">{t('اختر المدة اللي تفضّل تحويل المبالغ خلالها', 'Choose how often you want to be paid')}</p>
                  {Object.entries(SCHEDULES).map(([k, label]) => (
                    <div key={k}>
                      <label className="flex items-start gap-3 text-sm">
                        <input type="radio" name="schedule" className="mt-1 accent-brand-600" checked={schedule.schedule === k} onChange={() => setSchedule({ ...schedule, schedule: k })} />
                        <span>{t(...label)}{k === 'AfterCheckout' && <span className="text-ink/45"> · {t('افتراضي', 'default')}</span>}</span>
                      </label>
                      {k === 'Threshold' && schedule.schedule === k && (
                        <label className="ms-7 mt-2 flex items-center gap-2 text-sm">{t('المبلغ', 'Amount')}<input type="number" min={d.minThreshold} max={d.maxThreshold} className="input !w-36" value={schedule.threshold} onChange={(e) => setSchedule({ ...schedule, threshold: e.target.value })} />{t('ر.س', 'SAR')}</label>
                      )}
                    </div>
                  ))}
                  <button type="button" className="btn-primary w-full" disabled={busy}
                    onClick={() => run(() => api.put('/api/host/finance/payout/schedule', { schedule: schedule.schedule, threshold: schedule.schedule === 'Threshold' ? +schedule.threshold : null }), t('انحفظت مدة التحويل', 'Schedule saved'))}>{busy && <Spinner className="size-4" />}{t('حفظ', 'Save')}</button>
                </div>
              )}
            </Drawer>
            <Confirm open={del} onClose={() => setDel(false)} danger title={t('تحذف حسابك البنكي؟', 'Remove your bank account?')} text={t('ما نقدر نحوّل لك أي مبلغ لين تضيف حساب جديد.', 'We cannot send payouts until you add a new account.')}
              onConfirm={() => run(() => api.del('/api/host/finance/payout/bank'), t('انحذف الحساب', 'Account removed'))} />
          </div>
        )}
      </Loadable>
    </div>
  )
}

/** Finance team view of one owner's monthly statements and commission invoices. */
export function OwnerFinancePanel({ hostId }) {
  const { t, ar, money } = useLang()
  const base = `/api/admin/finance/hosts/${hostId}`
  const [tab, setTab] = useState('statements')
  const months = useFetch(`${base}/statements`, [base])
  const invoices = useFetch(`${base}/invoices`, [base])
  const [month, setMonth] = useState(null)
  const [invoice, setInvoice] = useState(null)
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {[['statements', t('كشوف الحسابات', 'Statements')], ['invoices', t('الفواتير', 'Invoices')]].map(([k, label]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`rounded-xl px-4 py-2 text-sm font-semibold ${tab === k ? 'bg-brand-600 text-white' : 'bg-brand-50 text-brand-800'}`}>{label}</button>
        ))}
      </div>
      {tab === 'statements' && (
        <Loadable state={months}>
          {(list) => (
            <>
              <Select className="input" value={month || list[0]} onChange={(e) => setMonth(e.target.value)}>{list.map((m) => <option key={m} value={m}>{monthLabel(m, ar)}</option>)}</Select>
              <Statement month={month || list[0]} base={base} />
            </>
          )}
        </Loadable>
      )}
      {tab === 'invoices' && (
        <Loadable state={invoices} empty={<EmptyRow text={t('ما فيه فواتير لهالمالك', 'No invoices for this owner')} />}>
          {(list) => (
            <>
              <Select className="input" value={invoice || list[0].month} onChange={(e) => setInvoice(e.target.value)}>{list.map((i) => <option key={i.month} value={i.month}>{i.number} · {money(i.total)}</option>)}</Select>
              <Invoice month={invoice || list[0].month} base={base} />
            </>
          )}
        </Loadable>
      )}
    </div>
  )
}
