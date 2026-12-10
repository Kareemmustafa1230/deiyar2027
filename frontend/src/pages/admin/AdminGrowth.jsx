import { useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { DashHeader } from '../../components/DashLayout'
import { Empty, Modal, PageLoader, Spinner, Tabs } from '../../components/ui'
import { Pill, Pager } from '../../components/kit'
import Select from '../../components/Select'
import { api } from '../../lib/api'
import { useFetch, useToast, usePagedTable } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const errorText = { code_taken: ['هذا الكود مستخدم', 'Code already exists'], invalid: ['تحقق من القيم', 'Check the values'], last_super_admin: ['يجب أن يبقى مدير عام واحد على الأقل', 'At least one super admin must remain'] }

/* ---------------- Coupons ---------------- */
export function AdminCoupons() {
  const st = usePagedTable('/api/admin/coupons?campaigns=true')
  const { data, loading, reload } = st
  const { data: personalStats } = useFetch('/api/admin/coupons/personal-stats')
  const { t, money, date } = useLang()
  const toast = useToast()
  const [edit, setEdit] = useState(null)
  const blank = { code: '', kind: 'Percent', value: 10, maxDiscount: '', minSubtotal: 0, fundedBy: 'Platform', propertyId: '', startsAt: '', endsAt: '', maxUses: '', maxUsesPerUser: 1, isActive: true, note: '' }
  const save = async () => {
    const b = { ...edit, value: +edit.value, maxDiscount: edit.maxDiscount === '' ? null : +edit.maxDiscount, minSubtotal: +edit.minSubtotal || 0, maxUses: edit.maxUses === '' ? null : +edit.maxUses,
      maxUsesPerUser: +edit.maxUsesPerUser || 1, propertyId: edit.propertyId || null, startsAt: edit.startsAt || null, endsAt: edit.endsAt || null }
    try { if (edit.id) await api.put(`/api/admin/coupons/${edit.id}`, b); else await api.post('/api/admin/coupons', b); setEdit(null); reload(); toast(t('تم الحفظ', 'Saved')) }
    catch (e) { toast(t(...(errorText[e.code] || ['تعذّر الحفظ', 'Could not save'])), 'error') }
  }
  if (loading && !data) return <PageLoader />
  const campaigns = data || []
  return (
    <div>
      <DashHeader title={t('أكواد الخصم والحملات', 'Promo codes & campaigns')} subtitle={t('أكواد عامة للحملات التسويقية، وأكواد شخصية تُنشأ تلقائيًا من برنامج الدعوات', 'Campaign codes, plus personal codes created by the referral program')}
        action={<button className="btn-primary" onClick={() => setEdit(blank)}><Plus className="size-4" />{t('كود جديد', 'New code')}</button>} />
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-sand text-ink/55"><tr>{[t('الكود', 'Code'), t('الخصم', 'Discount'), t('على حساب', 'Funded by'), t('الاستخدام', 'Used'), t('الصلاحية', 'Valid'), t('الحالة', 'Status')].map((h) => <th key={h} className="p-3 text-start font-medium">{h}</th>)}</tr></thead>
          <tbody className="divide-y divide-black/5">
            {!campaigns.length && <tr><td colSpan={6} className="p-8 text-center text-ink/50">{t('لا توجد أكواد بعد', 'No codes yet')}</td></tr>}
            {campaigns.map((c) => (
              <tr key={c.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setEdit({ ...blank, ...c, maxDiscount: c.maxDiscount ?? '', maxUses: c.maxUses ?? '', propertyId: c.propertyId || '', startsAt: c.startsAt?.slice(0, 10) || '', endsAt: c.endsAt?.slice(0, 10) || '', note: c.note || '' })}>
                <td className="p-3 font-semibold" dir="ltr">{c.code}</td>
                <td className="p-3">{c.kind === 'Percent' ? `${c.value}%` : money(c.value)}{c.maxDiscount && <span className="text-ink/45"> ({t('حد', 'max')} {money(c.maxDiscount)})</span>}</td>
                <td className="p-3">{c.fundedBy === 'Host' ? t('المالك', 'Owner') : t('المنصة', 'Platform')}</td>
                <td className="p-3">{c.usedCount}{c.maxUses ? ` / ${c.maxUses}` : ''}</td>
                <td className="p-3 text-xs">{c.startsAt ? date(c.startsAt) : '—'} → {c.endsAt ? date(c.endsAt) : '∞'}</td>
                <td className="p-3"><Pill tone={c.isActive ? 'green' : 'gray'}>{c.isActive ? t('مفعّل', 'Active') : t('موقوف', 'Off')}</Pill></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
<Pager page={st.page} total={st.total} pageSize={st.pageSize} onChange={st.setPage} />
      {personalStats?.count > 0 && <p className="mt-4 text-sm text-ink/55">{t(`أكواد شخصية من الدعوات: ${personalStats.count} (مستخدم منها ${personalStats.used})`, `Referral codes: ${personalStats.count} (${personalStats.used} used)`)}</p>}

      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? edit.code : t('كود جديد', 'New code')}>
        {edit && (
          <div className="grid gap-3 md:grid-cols-2">
            <div><label className="label">{t('الكود', 'Code')}</label><input className="input uppercase" dir="ltr" disabled={!!edit.id} value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} /></div>
            <div><label className="label">{t('النوع', 'Type')}</label><Select className="input" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value })}><option value="Percent">{t('نسبة %', 'Percent')}</option><option value="Fixed">{t('مبلغ ثابت', 'Fixed amount')}</option></Select></div>
            <div><label className="label">{t('القيمة', 'Value')}</label><input className="input" type="number" value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} /></div>
            <div><label className="label">{t('أقصى خصم (ر.س)', 'Max discount (SAR)')}</label><input className="input" type="number" value={edit.maxDiscount} onChange={(e) => setEdit({ ...edit, maxDiscount: e.target.value })} /></div>
            <div><label className="label">{t('الحد الأدنى لقيمة الإقامة', 'Minimum stay value')}</label><input className="input" type="number" value={edit.minSubtotal} onChange={(e) => setEdit({ ...edit, minSubtotal: e.target.value })} /></div>
            <div><label className="label">{t('على حساب', 'Funded by')}</label><Select className="input" value={edit.fundedBy} onChange={(e) => setEdit({ ...edit, fundedBy: e.target.value })}><option value="Platform">{t('المنصة (لا يتأثر مستحق المالك)', 'Platform (owner earns full price)')}</option><option value="Host">{t('المالك (يُخصم من مستحقه)', 'Owner (deducted from earnings)')}</option></Select></div>
            <div><label className="label">{t('يبدأ', 'Starts')}</label><input className="input" type="date" value={edit.startsAt} onChange={(e) => setEdit({ ...edit, startsAt: e.target.value })} /></div>
            <div><label className="label">{t('ينتهي', 'Ends')}</label><input className="input" type="date" value={edit.endsAt} onChange={(e) => setEdit({ ...edit, endsAt: e.target.value })} /></div>
            <div><label className="label">{t('عدد الاستخدامات الكلي', 'Total uses')}</label><input className="input" type="number" placeholder="∞" value={edit.maxUses} onChange={(e) => setEdit({ ...edit, maxUses: e.target.value })} /></div>
            <div><label className="label">{t('لكل عميل', 'Per customer')}</label><input className="input" type="number" value={edit.maxUsesPerUser} onChange={(e) => setEdit({ ...edit, maxUsesPerUser: e.target.value })} /></div>
            <div className="md:col-span-2"><label className="label">{t('ملاحظة داخلية', 'Internal note')}</label><input className="input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} />{t('مفعّل', 'Active')}</label>
            <button className="btn-primary md:col-span-2" onClick={save}>{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}

/* ---------------- Analytics ---------------- */
export function AdminAnalytics() {
  const [days, setDays] = useState(30)
  const { data, loading } = useFetch(`/api/admin/analytics?days=${days}`, [days])
  const dup = usePagedTable('/api/admin/duplicates', 20)
  const { t, num } = useLang()
  const [tab, setTab] = useState('funnel')
  return (
    <div>
      <DashHeader title={t('التحليلات', 'Analytics')} subtitle={t('ماذا يبحث الناس، أين لا نملك عرضًا، وأين يتوقفون قبل الدفع', 'What people search, where we have no supply, and where they drop off')}
        action={<Select className="input !w-auto" value={days} onChange={(e) => setDays(+e.target.value)}><option value={7}>{t('7 أيام', '7 days')}</option><option value={30}>{t('30 يومًا', '30 days')}</option><option value={90}>{t('90 يومًا', '90 days')}</option></Select>} />
      <Tabs value={tab} onChange={setTab} tabs={[['funnel', t('مسار الحجز', 'Funnel')], ['search', t('البحث', 'Search')], ['fraud', t('حسابات مكررة', 'Duplicate accounts')]]} />
      <div className="mt-6">
        {tab !== 'fraud' && (loading || !data) ? <PageLoader /> : tab === 'funnel' ? (
          <div className="card space-y-4 p-6">
            {data.funnel.map((s, i) => {
              const max = Math.max(...data.funnel.map((x) => x.count), 1)
              const prev = i > 0 ? data.funnel[i - 1].count : null
              return (
                <div key={s.step}>
                  <div className="mb-1 flex items-center justify-between text-sm">
                    <span className="font-medium">{s.step}</span>
                    <span><b>{num(s.count)}</b>{prev ? <span className="ms-2 text-xs text-ink/50">{Math.round((s.count / prev) * 100)}% {t('من الخطوة السابقة', 'of previous step')}</span> : null}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-sand"><div className="h-full rounded-full bg-gradient-to-l from-brand-500 to-brand-700" style={{ width: `${(s.count / max) * 100}%` }} /></div>
                </div>
              )
            })}
          </div>
        ) : tab === 'search' ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="card p-6">
              <h2 className="font-semibold">{t('بحث بلا نتائج (فرص لإضافة وحدات)', 'Searches with no results (supply gaps)')}</h2>
              <div className="mt-3 divide-y divide-black/5 text-sm">
                {!data.zero.length && <p className="py-4 text-ink/50">{t('لا يوجد', 'None')}</p>}
                {data.zero.map((z, i) => <div key={i} className="flex justify-between py-2"><span>{[z.city, z.type, z.text && `"${z.text}"`].filter(Boolean).join(' · ') || t('بدون معايير', 'No criteria')}</span><b>{num(z.count)}</b></div>)}
              </div>
            </div>
            <div className="card p-6">
              <h2 className="font-semibold">{t('أكثر الكلمات بحثًا', 'Top search terms')}</h2>
              <div className="mt-3 divide-y divide-black/5 text-sm">
                {!data.topText.length && <p className="py-4 text-ink/50">{t('لا يوجد', 'None')}</p>}
                {data.topText.map((x) => <div key={x.text} className="flex justify-between py-2"><span>{x.text}</span><span><b>{num(x.count)}</b>{x.zero > 0 && <span className="text-coral"> · {num(x.zero)} {t('بلا نتائج', 'empty')}</span>}</span></div>)}
              </div>
            </div>
            <div className="card p-6 lg:col-span-2">
              <h2 className="font-semibold">{t('البحث حسب المدينة', 'Searches by city')}</h2>
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={data.byCity}><CartesianGrid strokeDasharray="3 3" vertical={false} /><XAxis dataKey="city" /><YAxis allowDecimals={false} /><Tooltip />
                  <Bar dataKey="count" name={t('عمليات بحث', 'Searches')} fill="#4190b5" radius={[6, 6, 0, 0]} /><Bar dataKey="zero" name={t('بلا نتائج', 'No results')} fill="#f08a6c" radius={[6, 6, 0, 0]} /></BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : dup.loading && !dup.data ? <PageLoader /> : !dup.data?.length ? <Empty icon="shield-check" title={t('لا توجد حسابات مشتبه بها', 'No suspicious accounts')} text={t('نعرض هنا الحسابات التي سجّلت الدخول من نفس الجهاز أو نفس الشبكة خلال 90 يومًا.', 'Accounts that signed in from the same device or network in the last 90 days show here.')} /> : (
          <div className="space-y-4">
            {dup.data.map((g, i) => (
              <div key={i} className="card p-5">
                <div className="mb-3 flex items-center gap-2 text-sm"><Pill tone={g.kind === 'device' ? 'red' : 'amber'}>{g.kind === 'device' ? t('نفس الجهاز', 'Same device') : t('نفس الشبكة', 'Same network')}</Pill><span className="text-ink/50" dir="ltr">{g.key}</span></div>
                <div className="grid gap-2 md:grid-cols-2">
                  {g.users.map((u) => <a key={u.id} href={`/admin/users?q=${u.phone}`} className="flex justify-between rounded-xl bg-sand p-3 text-sm hover:bg-brand-50"><span>{u.fullName} <span className="text-ink/45">· {u.role}</span></span><span dir="ltr">{u.phone}</span></a>)}
                </div>
              </div>
            ))}
            <Pager page={dup.page} total={dup.total} pageSize={dup.pageSize} onChange={dup.setPage} />
          </div>
        )}
      </div>
    </div>
  )
}

/* ---------------- Site content & FAQ ---------------- */
export function AdminContent() {
  const pages = useFetch('/api/admin/content')
  const faq = useFetch('/api/admin/faq')
  const { t } = useLang()
  const toast = useToast()
  const [tab, setTab] = useState('pages')
  const [page, setPage] = useState(null)
  const [q, setQ] = useState(null)
  if (pages.loading || faq.loading) return <PageLoader />
  const saveFaq = async () => {
    if (q.id) await api.put(`/api/admin/faq/${q.id}`, q); else await api.post('/api/admin/faq', q)
    setQ(null); faq.reload(); toast(t('تم الحفظ', 'Saved'))
  }
  return (
    <div>
      <DashHeader title={t('المحتوى', 'Content')} subtitle={t('صفحات الموقع والأسئلة الشائعة', 'Site pages and FAQ')} />
      <Tabs value={tab} onChange={setTab} tabs={[['pages', t('الصفحات', 'Pages')], ['faq', t('الأسئلة الشائعة', 'FAQ')]]} />
      <div className="mt-6">
        {tab === 'pages' ? (
          <div className="grid gap-4 md:grid-cols-2">
            {pages.data.map((p) => (
              <button key={p.key} className="card p-5 text-start hover:shadow-float" onClick={() => setPage(p)}>
                <div className="font-semibold">{p.titleAr} <span className="text-xs text-ink/40" dir="ltr">/{p.key}</span></div>
                <p className="mt-1 line-clamp-2 text-sm text-ink/55">{p.bodyAr || t('فارغة — اضغط للكتابة', 'Empty — click to write')}</p>
              </button>
            ))}
          </div>
        ) : (
          <div>
            <button className="btn-primary mb-4" onClick={() => setQ({ questionAr: '', questionEn: '', answerAr: '', answerEn: '', audience: 'guest', order: (faq.data?.length || 0) + 1 })}><Plus className="size-4" />{t('سؤال جديد', 'New question')}</button>
            <div className="card divide-y divide-black/5">
              {faq.data.map((f) => (
                <div key={f.id} className="flex items-center gap-3 p-4">
                  <Pill tone="blue">{f.audience}</Pill>
                  <button className="flex-1 text-start font-medium hover:text-brand-700" onClick={() => setQ(f)}>{f.questionAr}</button>
                  <button className="rounded-full p-2 text-coral hover:bg-coral/10" onClick={async () => { await api.del(`/api/admin/faq/${f.id}`); faq.reload() }}><Trash2 className="size-4" /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <Modal open={!!page} onClose={() => setPage(null)} wide title={page?.titleAr}>
        {page && (
          <div className="grid gap-3 md:grid-cols-2">
            <div><label className="label">العنوان</label><input className="input" value={page.titleAr} onChange={(e) => setPage({ ...page, titleAr: e.target.value })} /></div>
            <div><label className="label">Title</label><input className="input" dir="ltr" value={page.titleEn} onChange={(e) => setPage({ ...page, titleEn: e.target.value })} /></div>
            <div><label className="label">المحتوى</label><textarea className="input min-h-64" value={page.bodyAr} onChange={(e) => setPage({ ...page, bodyAr: e.target.value })} /></div>
            <div><label className="label">Content</label><textarea className="input min-h-64" dir="ltr" value={page.bodyEn} onChange={(e) => setPage({ ...page, bodyEn: e.target.value })} /></div>
            <button className="btn-primary md:col-span-2" onClick={async () => { await api.put(`/api/admin/content/${page.key}`, page); setPage(null); pages.reload(); toast(t('تم الحفظ', 'Saved')) }}>{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
      <Modal open={!!q} onClose={() => setQ(null)} wide title={t('سؤال', 'Question')}>
        {q && (
          <div className="grid gap-3 md:grid-cols-2">
            <div><label className="label">السؤال</label><input className="input" value={q.questionAr} onChange={(e) => setQ({ ...q, questionAr: e.target.value })} /></div>
            <div><label className="label">Question</label><input className="input" dir="ltr" value={q.questionEn} onChange={(e) => setQ({ ...q, questionEn: e.target.value })} /></div>
            <div><label className="label">الإجابة</label><textarea className="input min-h-28" value={q.answerAr} onChange={(e) => setQ({ ...q, answerAr: e.target.value })} /></div>
            <div><label className="label">Answer</label><textarea className="input min-h-28" dir="ltr" value={q.answerEn} onChange={(e) => setQ({ ...q, answerEn: e.target.value })} /></div>
            <div><label className="label">{t('لمن', 'Audience')}</label><Select className="input" value={q.audience} onChange={(e) => setQ({ ...q, audience: e.target.value })}><option value="guest">{t('الضيوف', 'Guests')}</option><option value="host">{t('المضيفون', 'Hosts')}</option><option value="provider">{t('مقدمو الخدمات', 'Providers')}</option></Select></div>
            <div><label className="label">{t('الترتيب', 'Order')}</label><input className="input" type="number" value={q.order} onChange={(e) => setQ({ ...q, order: +e.target.value })} /></div>
            <button className="btn-primary md:col-span-2" onClick={saveFaq}>{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}

/* ---------------- Staff permissions ---------------- */
const sectionNames = {
  users: ['الحسابات', 'Accounts'], verifications: ['توثيق الهوية', 'ID verification'], properties: ['مراجعة الوحدات', 'Listings'], bookings: ['الحجوزات', 'Bookings'],
  finance: ['المالية', 'Finance'], payments: ['بوابات الدفع', 'Payments'], claims: ['التعويضات', 'Claims'], chatSafety: ['أمان المحادثات', 'Chat safety'], reviews: ['التقييمات', 'Reviews'],
  policies: ['سياسات الإلغاء', 'Policies'], audit: ['سجل العمليات', 'Audit log'], services: ['الخدمات', 'Services'], offers: ['العروض', 'Offers'], notifications: ['الإشعارات', 'Notifications'],
  tickets: ['الدعم', 'Support'], catalog: ['القوائم', 'Catalog'], settings: ['الإعدادات', 'Settings'], coupons: ['أكواد الخصم', 'Coupons'], analytics: ['التحليلات', 'Analytics'],
  content: ['المحتوى', 'Content'], staff: ['الصلاحيات', 'Permissions'],
}

export function AdminStaff() {
  const { data, loading, reload } = useFetch('/api/admin/staff')
  const { t } = useLang()
  const toast = useToast()
  const [edit, setEdit] = useState(null)
  const [busy, setBusy] = useState(false)
  if (loading || !data) return <PageLoader />
  const save = async () => {
    setBusy(true)
    try { await api.put(`/api/admin/users/${edit.id}/permissions`, { sections: edit.full ? null : edit.list }); setEdit(null); reload(); toast(t('تم الحفظ', 'Saved')) }
    catch (e) { toast(t(...(errorText[e.code] || ['تعذّر الحفظ', 'Could not save'])), 'error') }
    finally { setBusy(false) }
  }
  return (
    <div className="max-w-4xl">
      <DashHeader title={t('صلاحيات فريق الإدارة', 'Staff permissions')} subtitle={t('حدد الأقسام التي يراها كل موظف. لإضافة موظف: غيّر دور حسابه إلى "مدير" من صفحة الحسابات.', 'Choose which sections each staff member can open. To add staff, set their account role to Admin on the Accounts page.')} />
      <div className="card divide-y divide-black/5">
        {data.staff.map((s) => (
          <div key={s.id} className="flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-0 flex-1"><div className="font-medium">{s.fullName}</div><div className="text-xs text-ink/50" dir="ltr">{s.phone}</div></div>
            {s.permissions == null ? <Pill tone="green"><ShieldCheck className="me-1 inline size-3.5" />{t('مدير عام', 'Super admin')}</Pill>
              : <span className="text-xs text-ink/55">{s.permissions.split(',').filter(Boolean).map((k) => t(...(sectionNames[k] || [k, k]))).join('، ') || t('بدون صلاحيات', 'No access')}</span>}
            <button className="btn-ghost btn-sm" onClick={() => setEdit({ id: s.id, name: s.fullName, full: s.permissions == null, list: s.permissions ? s.permissions.split(',').filter(Boolean) : [] })}>{t('تعديل', 'Edit')}</button>
          </div>
        ))}
      </div>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.name}>
        {edit && (
          <div>
            <label className="flex items-center gap-2 rounded-xl bg-sand p-3 font-medium"><input type="checkbox" className="accent-brand-600" checked={edit.full} onChange={(e) => setEdit({ ...edit, full: e.target.checked })} />{t('مدير عام (كل الصلاحيات)', 'Super admin (everything)')}</label>
            {!edit.full && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                {data.sections.map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-600" checked={edit.list.includes(k)}
                    onChange={(e) => setEdit({ ...edit, list: e.target.checked ? [...edit.list, k] : edit.list.filter((x) => x !== k) })} />{t(...(sectionNames[k] || [k, k]))}</label>
                ))}
              </div>
            )}
            <button className="btn-primary mt-5 w-full" disabled={busy} onClick={save}>{busy && <Spinner />}{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}
