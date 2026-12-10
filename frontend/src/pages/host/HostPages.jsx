import { useState } from 'react'
import { errorText, Pager } from '../../components/kit'
import { Link } from 'react-router-dom'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CalendarDays, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, ExternalLink } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Confirm, Empty, Img, PageLoader, RatingPill, StatCard, StatusBadge } from '../../components/ui'
import { api } from '../../lib/api'
import { useAuth, useFetch, useToast, usePagedTable } from '../../lib/store'
import { useLang } from '../../lib/i18n'

export function ChartTip({ active, payload, label, money }) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-2xl bg-brand-900 px-3 py-2 text-xs text-white shadow-float">
      <div className="mb-1 text-white/60">{label}</div>
      {payload.map((p) => <div key={p.dataKey} className="font-semibold">{money ? money(p.value) : p.value}</div>)}
    </div>
  )
}

export function RevenueChart({ data, dataKey = 'revenue', height = 280 }) {
  const { money, lang } = useLang()
  const fmt = (m) => new Date(m + '-01').toLocaleDateString(lang === 'ar' ? 'ar' : 'en', { month: 'short' })
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ left: 0, right: 0, top: 10 }}>
        <defs>
          <linearGradient id="rev" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4190b5" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#4190b5" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#0000000d" />
        <XAxis dataKey="month" tickFormatter={fmt} tick={{ fontSize: 12, fill: '#0f1f2a80' }} axisLine={false} tickLine={false} reversed={lang === 'ar'} />
        <YAxis tick={{ fontSize: 11, fill: '#0f1f2a60' }} axisLine={false} tickLine={false} width={50} orientation={lang === 'ar' ? 'right' : 'left'} tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
        <Tooltip content={<ChartTip money={money} />} />
        <Area type="monotone" dataKey={dataKey} stroke="#357a9c" strokeWidth={3} fill="url(#rev)" />
      </AreaChart>
    </ResponsiveContainer>
  )
}

export function HostHome() {
  const { data: d, loading } = useFetch('/api/host/dashboard')
  const { user } = useAuth()
  const { t, money, num, date } = useLang()
  if (loading || !d) return <PageLoader />
  return (
    <div>
      <DashHeader title={t(`أهلًا ${user.fullName.split(' ')[0]} 👋`, `Hi ${user.fullName.split(' ')[0]} 👋`)} subtitle={t('نظرة سريعة على أداء أماكنك', 'Here is how your listings are doing')}
        action={<Link to="/host/properties/new" className="btn-primary"><Plus className="size-4" />{t('إضافة مكان', 'Add property')}</Link>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon="wallet" label={t('دخلك هذا الشهر', 'This month')} value={money(d.monthRevenue)} hint={t(`السنة: ${money(d.yearRevenue)}`, `Year: ${money(d.yearRevenue)}`)} />
        <StatCard icon="calendar-check" tone="mint" label={t('الحجوزات الحالية', 'Current stays')} value={num(d.current)} hint={t(`${d.upcoming} قادمة`, `${d.upcoming} upcoming`)} />
        <StatCard icon="building-2" tone="gold" label={t('أماكني', 'My listings')} value={num(d.properties)} hint={d.pending ? t(`${d.pending} تحت المراجعة`, `${d.pending} pending review`) : ''} />
        <StatCard icon="star" tone="coral" label={t('متوسط التقييم', 'Avg rating')} value={d.rating ? d.rating.toFixed(1) : '—'} hint={t(`${num(d.reviews)} تقييم`, `${num(d.reviews)} reviews`)} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="card p-6 xl:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-semibold">{t('دخلك الشهري', 'Monthly revenue')}</h2>
            <Link to="/host/reports" className="text-sm text-brand-700">{t('التقارير', 'Reports')}</Link>
          </div>
          <RevenueChart data={d.monthly} />
        </div>
        <div className="card p-6">
          <h2 className="mb-4 font-semibold">{t('التنبيهات', 'Alerts')}</h2>
          <div className="space-y-3">
            {d.notifications.length === 0 && <p className="text-sm text-ink/40">{t('لا يوجد جديد', 'All caught up')}</p>}
            {d.notifications.map((n) => (
              <div key={n.id} className="rounded-2xl bg-sand p-3">
                <div className="text-sm font-semibold">{n.title}</div>
                <div className="text-xs text-ink/60">{n.body}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-6">
        <h2 className="mb-3 font-semibold">{t('الحجوزات القادمة', 'Upcoming bookings')}</h2>
        <Table
          cols={[t('الضيف', 'Guest'), t('المكان', 'Property'), t('الدخول', 'Check-in'), t('الليالي', 'Nights'), t('المبلغ', 'Amount'), t('الحالة', 'Status')]}
          empty={t('لا توجد حجوزات قادمة', 'No upcoming bookings')}
          rows={d.next.map((b) => [
            <span className="flex items-center gap-2"><Img src={b.guest?.avatarUrl} className="size-8 rounded-full" />{b.guest?.fullName}</span>,
            b.property.title, date(b.checkIn), b.nights, money(b.subtotal), <StatusBadge status={b.status} />,
          ])}
        />
      </div>
    </div>
  )
}

export function HostProperties() {
  const propsSt = usePagedTable('/api/host/properties', 12)
  const { data, loading, reload } = propsSt
  const review = useFetch('/api/host/properties/review-status')
  const { t, n, money } = useLang()
  const toast = useToast()
  const [del, setDel] = useState(null)
  const [hide, setHide] = useState(null)
  if (loading && !data) return <PageLoader />
  return (
    <div>
      <DashHeader title={t('أماكني', 'My properties')} subtitle={t('أضف أماكنك وعدّلها أو أخفِها', 'Add, edit and hide your listings')}
        action={<Link to="/host/properties/new" className="btn-primary"><Plus className="size-4" />{t('إضافة مكان', 'Add property')}</Link>} />
      {!data?.length ? (
        <Empty icon="home" title={t('لم تضف أي مكان حتى الآن', 'No listings yet')} action={<Link to="/host/properties/new" className="btn-primary">{t('أضف أول مكان لك', 'Add your first property')}</Link>} />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {data.map((p) => (
            <div key={p.id} className="card overflow-hidden">
              <div className="relative h-44">
                <Img src={p.images[0]} className="h-full w-full" />
                <div className="absolute start-3 top-3"><StatusBadge status={p.status} /></div>
                <div className="absolute bottom-3 start-3"><RatingPill value={p.rating} count={p.reviews} /></div>
              </div>
              <div className="p-4">
                <div className="text-xs text-ink/50">{p.code} · {n(p.type)} · {n(p.city)}</div>
                <div className="mt-1 line-clamp-1 font-semibold">{p.title}</div>
                <div className="mt-1 text-sm">{money(p.price)} <span className="text-ink/50">/ {t('ليلة', 'night')}</span></div>
                {p.status === 'Pending' && <div className="mt-2 rounded-xl bg-gold/15 p-2 text-xs text-amber-800">{t('بانتظار موافقة الإدارة — لا تظهر للضيوف حتى تُعتمد', 'Awaiting admin approval — hidden from guests until approved')}</div>}
                {(() => { const r = review.data?.find((x) => x.id === p.id); return r?.reviewReason && ['Rejected', 'Hidden'].includes(p.status) ? <div className="mt-2 rounded-xl bg-coral/10 p-2 text-xs text-coral">{t('سبب الإدارة:', 'Reason:')} {r.reviewReason}</div> : null })()}
                <div className="mt-4 grid grid-cols-5 gap-2">
                  <Link to={`/host/properties/${p.id}`} className="btn-soft btn-sm" title={t('عدّل', 'Edit')}><Pencil className="size-4" /></Link>
                  <Link to={`/host/calendar?property=${p.id}`} className="btn-ghost btn-sm" title={t('التقويم والأسعار', 'Calendar & pricing')}><CalendarDays className="size-4" /></Link>
                  <Link to={`/host/properties/${p.id}/extras`} className="btn-ghost btn-sm" title={t('الترخيص، دليل الوصول، مزامنة التقويم', 'Licence, arrival guide, calendar sync')}><KeyRound className="size-4" /></Link>
                  <Link to={`/property/${p.id}`} className="btn-ghost btn-sm" title={t('عرض', 'View')}><ExternalLink className="size-4" /></Link>
                  {(() => { const r = review.data?.find((x) => x.id === p.id); const adminHidden = p.status === 'Hidden' && r && !r.hiddenByHost; return (
                  <button className="btn-ghost btn-sm" disabled={!['Approved', 'Hidden'].includes(p.status) || adminHidden} onClick={() => setHide(p)}
                    title={adminHidden ? t('أخفتها الإدارة — لا تظهر إلا بموافقتها', 'Hidden by the admin — only the admin can show it') : p.status === 'Pending' ? t('بانتظار موافقة الإدارة', 'Awaiting admin approval') : t('إخفاء/إظهار', 'Hide/show')}>
                    {p.status === 'Hidden' ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
                  </button>) })()}
                  <button className="btn-danger btn-sm" onClick={() => setDel(p)} title={t('احذف', 'Delete')}><Trash2 className="size-4" /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <Pager page={propsSt.page} total={propsSt.total} pageSize={propsSt.pageSize} onChange={propsSt.setPage} />
      <Confirm open={!!del} onClose={() => setDel(null)} danger title={t('هل تريد حذف المكان؟', 'Delete property?')} text={t(`سيُحذف "${del?.title}" نهائيًا.`, `"${del?.title}" will be permanently deleted.`)}
        confirmText={t('احذف', 'Delete')}
        onConfirm={async () => {
          try { await api.del(`/api/host/properties/${del.id}`); toast(t('تم الحذف', 'Deleted')); reload() }
          catch { toast(t('لا يمكن حذف مكان عليه حجوزات قائمة', 'Cannot delete a property with active bookings'), 'error') }
        }} />
      <Confirm open={!!hide} onClose={() => setHide(null)} title={hide?.status === 'Hidden' ? t('هل تريد إظهار المكان؟', 'Show property?') : t('هل تريد إخفاء المكان؟', 'Hide property?')}
        text={hide?.status === 'Hidden' ? t('سيظهر للزوار مرة أخرى.', 'It will be visible to guests again.') : t('لن يظهر في البحث حتى تعيد إظهاره.', 'It will be hidden from search until you show it again.')}
        onConfirm={async () => { try { await api.post(`/api/host/properties/${hide.id}/toggle-hidden`); reload(); review.reload?.() } catch (e) { toast(errorText(e, t), 'error') } }} />
    </div>
  )
}
