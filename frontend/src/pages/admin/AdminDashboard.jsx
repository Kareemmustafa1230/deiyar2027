import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AlertTriangle, BellRing, ChevronLeft, Info } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { RevenueChart } from '../host/HostPages'
import { StatCard, StatusBadge } from '../../components/ui'
import { Loadable } from '../../components/kit'
import { useFetch } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const PIE = ['#4190b5', '#ffb547', '#19c39c', '#ff6b57', '#27526a', '#86bad6', '#0f1f2a', '#b5d6e7', '#2d6580']

function Queue({ to, label, value, tone }) {
  const { num } = useLang()
  const c = { red: 'text-coral', amber: 'text-amber-700', blue: 'text-brand-700', gray: 'text-ink/60' }[tone]
  return (
    <Link to={to} className="card flex items-center justify-between gap-3 p-4 transition hover:shadow-float">
      <span className="text-sm text-ink/60">{label}</span>
      <span className="flex items-center gap-1"><b className={`text-2xl ${value ? c : 'text-ink/30'}`}>{num(value)}</b><ChevronLeft className="size-4 text-ink/30 ltr:rotate-180" /></span>
    </Link>
  )
}

export function AdminHome() {
  const st = useFetch('/api/admin/dashboard')
  const { t, money, num, date } = useLang()
  return (
    <Loadable state={st}>
      {(d) => {
        const props = (s) => d.properties.find((x) => x.status === s)?.count || 0
        return (
          <div>
            <DashHeader title={t('لوحة تحكم الإدارة', 'Admin dashboard')} subtitle={t('نظرة شاملة وما يحتاج إلى إجراء', 'Overview and what needs action')} />
            {d.alerts.length > 0 && (
              <div className="mb-6 card p-5">
                <h2 className="mb-3 flex items-center gap-2 font-semibold"><BellRing className="size-5 text-brand-600" />{t('تنبيهات تحتاج إجراء', 'Needs attention')}</h2>
                <div className="grid gap-2 md:grid-cols-2">
                  {d.alerts.map((a, i) => (
                    <Link key={i} to={a.link} className={`flex items-center gap-3 rounded-2xl p-3 text-sm transition hover:opacity-80 ${a.level === 'danger' ? 'bg-coral/10 text-coral' : a.level === 'warning' ? 'bg-gold/15 text-amber-800' : 'bg-brand-50 text-brand-800'}`}>
                      {a.level === 'info' ? <Info className="size-5 shrink-0" /> : <AlertTriangle className="size-5 shrink-0" />}
                      <span className="flex-1">{t(a.ar, a.en)}</span>{a.count > 0 && <b className="text-lg">{num(a.count)}</b>}
                    </Link>
                  ))}
                </div>
              </div>
            )}
            <h2 className="mb-3 font-semibold">{t('طوابير العمل', 'Work queues')}</h2>
            <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Queue to="/admin/properties" label={t('وحدات تنتظر الموافقة', 'Listings awaiting approval')} value={d.queues.pendingProps} tone="amber" />
              <Queue to="/admin/verifications" label={t('توثيق هوية', 'ID verifications')} value={d.queues.pendingVer} tone="amber" />
              <Queue to="/admin/tickets" label={t('طلبات دعم مفتوحة', 'Open support requests')} value={d.queues.openTickets} tone={d.queues.urgentTickets ? 'red' : 'blue'} />
              <Queue to="/admin/claims" label={t('طلبات تعويض', 'Compensation claims')} value={d.queues.openClaims} tone="red" />
            </div>

            <h2 className="mb-3 font-semibold">{t('الضيوف والملاك', 'Guests & hosts')}</h2>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard icon="users" label={t('الضيوف', 'Guests')} value={num(d.users.guests)} hint={t(`${num(d.users.verified)} حساب موثق`, `${num(d.users.verified)} verified`)} />
              <StatCard icon="building-2" tone="gold" label={t('الملاك', 'Hosts')} value={num(d.users.hosts)} hint={t(`${num(d.users.activeHosts)} لديهم وحدات منشورة`, `${num(d.users.activeHosts)} with live units`)} />
              <StatCard icon="user-plus" tone="mint" label={t('تسجيلات هذا الشهر', 'Sign-ups this month')} value={num(d.users.newThisMonth)} />
              <StatCard icon="ban" tone="coral" label={t('حسابات معطلة', 'Disabled accounts')} value={num(d.users.disabled)} />
            </div>

            <h2 className="mb-3 font-semibold">{t('الحسابات المالية', 'Finance')}</h2>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard icon="wallet" label={t('مدفوعات الضيوف', 'Guest payments')} value={money(d.finance.collected)} />
              <StatCard icon="trending-up" tone="mint" label={t('إيراد المنصة', 'Platform revenue')} value={money(d.finance.platformRevenue)} />
              <StatCard icon="send" tone="gold" label={t('تحويلات معلقة', 'Pending transfers')} value={money(d.finance.pendingTransfers)} hint={t(`${num(d.finance.pendingTransfersCount)} تحويل`, `${num(d.finance.pendingTransfersCount)} transfers`)} />
              <StatCard icon="check-circle-2" tone="mint" label={t('تم تحويله', 'Paid out')} value={money(d.finance.paidOut)} />
            </div>

            <h2 className="mb-3 font-semibold">{t('الحجوزات', 'Bookings')}</h2>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard icon="calendar-check" label={t('نشطة الآن', 'Active now')} value={num(d.bookings.active)} hint={t(`${num(d.bookings.upcoming)} قادمة`, `${num(d.bookings.upcoming)} upcoming`)} />
              <StatCard icon="check-check" tone="mint" label={t('مكتملة', 'Completed')} value={num(d.bookings.completed)} />
              <StatCard icon="calendar-x" tone="coral" label={t('ملغاة', 'Cancelled')} value={num(d.bookings.cancelled)} hint={t(`هذا الشهر ${num(d.bookings.cancelledThisMonth)} · ضيف ${num(d.bookings.cancelledByGuest)} · مالك ${num(d.bookings.cancelledByHost)}`, `This month ${num(d.bookings.cancelledThisMonth)} · guest ${num(d.bookings.cancelledByGuest)} · host ${num(d.bookings.cancelledByHost)}`)} />
              <StatCard icon="building" tone="gold" label={t('الوحدات المنشورة', 'Live listings')} value={num(props('Approved'))} hint={t(`${num(props('Pending'))} بانتظار · ${num(props('Rejected'))} مرفوضة`, `${num(props('Pending'))} pending · ${num(props('Rejected'))} rejected`)} />
            </div>

            <div className="mb-6 grid gap-6 xl:grid-cols-3">
              <div className="card p-6 xl:col-span-2">
                <h2 className="mb-4 font-semibold">{t('قيمة الحجوزات الشهرية', 'Monthly booking value')}</h2>
                <RevenueChart data={d.monthly} dataKey="gmv" />
              </div>
              <div className="card p-6">
                <h2 className="mb-2 font-semibold">{t('الحجوزات حسب المدينة', 'Bookings by city')}</h2>
                <ResponsiveContainer width="100%" height={200}>
                  <PieChart><Pie data={d.byCity} dataKey="count" nameKey="name" innerRadius={55} outerRadius={85} paddingAngle={3}>{d.byCity.map((_, i) => <Cell key={i} fill={PIE[i % PIE.length]} />)}</Pie><Tooltip /></PieChart>
                </ResponsiveContainer>
                <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">{d.byCity.map((c, i) => <span key={c.name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: PIE[i % PIE.length] }} />{t(c.name, c.nameEn)} · {num(c.count)}</span>)}</div>
              </div>
            </div>
            <div className="mb-6 card p-6">
              <h2 className="mb-4 font-semibold">{t('الحجوزات المؤكدة والملغاة شهرياً', 'Confirmed vs cancelled per month')}</h2>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={d.monthly}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#0000000d" /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={32} /><Tooltip /><Legend />
                  <Bar dataKey="count" name={t('مؤكدة', 'Confirmed')} fill="#4190b5" radius={[6, 6, 0, 0]} /><Bar dataKey="cancelled" name={t('ملغاة', 'Cancelled')} fill="#ff6b57" radius={[6, 6, 0, 0]} /></BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mb-6 grid gap-3 sm:grid-cols-2">
              <Queue to="/admin/reviews?maxScore=4" label={t('تقييمات منخفضة (30 يوماً)', 'Low ratings (30 days)')} value={d.queues.lowReviews} tone="amber" />
              <Queue to="/admin/reviews" label={t('تقييمات مخفية', 'Hidden reviews')} value={d.queues.hiddenReviews} tone="gray" />
            </div>
            <h2 className="mb-3 font-semibold">{t('أحدث الحجوزات', 'Latest bookings')}</h2>
            <Table cols={[t('الرمز', 'Code'), t('الضيف', 'Guest'), t('الوحدة', 'Unit'), t('الوصول', 'Check-in'), t('الإجمالي', 'Total'), t('الحالة', 'Status')]} empty="—"
              rows={d.latest.map((b) => [<Link className="font-mono text-xs text-brand-700" to={`/admin/bookings?id=${b.id}`}>{b.code}</Link>, b.guest?.fullName, b.property.title, date(b.checkIn), money(b.total), <StatusBadge status={b.status} />])} />
          </div>
        )
      }}
    </Loadable>
  )
}
