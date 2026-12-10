import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, EyeOff, ExternalLink, Search, ShieldCheck, Sparkles, Trash2, X, XCircle } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Confirm, Img, StatusBadge, Tabs } from '../../components/ui'
import { Drawer, EmptyRow, FileGrid, KV, Loadable, Pill, ReasonModal, Section, StatusPill, Timeline, errorText, useDebounced, verificationStatus, Pager } from '../../components/kit'
import { api, qs } from '../../lib/api'
import { useFetch, useToast, usePagedTable } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const docKind = { Permit: ['تصريح', 'Permit'], Ownership: ['ملكية', 'Ownership'], Other: ['أخرى', 'Other'] }
const propStatus = { Pending: ['قيد المراجعة', 'Pending', 'amber'], Approved: ['مقبولة', 'Approved', 'green'], Rejected: ['مرفوضة', 'Rejected', 'red'], Hidden: ['مخفية', 'Hidden', 'gray'] }

function Check({ ok, label }) {
  return <div className={`flex items-center gap-2 text-sm ${ok ? 'text-mint' : 'text-coral'}`}>{ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}{label}</div>
}

function ReviewPanel({ id, onChanged }) {
  const { t, money, date } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/admin/properties/${id}/review`, [id])
  const [modal, setModal] = useState(null)
  const decide = async (status, reason) => {
    await api.post(`/api/admin/properties/${id}/status`, { status, reason })
    toast(t('تم حفظ القرار', 'Decision saved')); st.reload(); onChanged()
  }
  return (
    <Loadable state={st}>
      {(p) => (
        <div className="space-y-4">
          <Section>
            <div className="flex flex-wrap items-center gap-2"><b className="text-lg">{p.title}</b><StatusPill map={propStatus} value={p.status} /><span className="text-xs text-ink/50">{p.code}</span>
              <Link to={`/property/${p.id}`} target="_blank" className="ms-auto text-sm text-brand-700"><ExternalLink className="inline size-4" /> {t('معاينة', 'Preview')}</Link></div>
            {p.reviewReason && <div className="mt-2 rounded-xl bg-black/5 p-2 text-sm">{t('آخر سبب:', 'Last reason:')} {p.reviewReason}</div>}
            <div className="mt-3"><KV items={[
              [t('النوع', 'Type'), p.type], [t('المدينة / الحي', 'City / district'), `${p.city} · ${p.district}`], [t('العنوان', 'Address'), p.address],
              [t('السعر', 'Price'), money(p.pricePerNight)], [t('التأمين', 'Deposit'), p.deposit ? money(p.deposit) : '—'], [t('السعة', 'Capacity'), p.capacity],
              [t('المساحة', 'Area'), `${p.area} م²`], [t('الغرف / الحمامات', 'Rooms / baths'), `${p.rooms} / ${p.bathrooms}`],
              [t('سياسة الإلغاء', 'Cancellation policy'), p.policy?.nameAr || t('الافتراضية للمنصة', 'Platform default')],
              [t('رقم التصريح', 'Permit number'), p.permitNumber && <span dir="ltr">{p.permitNumber}</span>],
              [t('تاريخ الإرسال', 'Submitted'), date(p.submittedAt || p.createdAt)], p.reviewedAt && [t('آخر مراجعة', 'Last review'), date(p.reviewedAt)],
            ]} /></div>
          </Section>
          <Section title={t('قائمة التحقق', 'Checklist')}>
            <div className="grid gap-2 sm:grid-cols-2">
              <Check ok={p.checks.imagesOk} label={t(`الصور: ${p.checks.images} (الحد الأدنى ${p.checks.minImages})`, `Photos: ${p.checks.images} (min ${p.checks.minImages})`)} />
              <Check ok={p.checks.permitOk} label={p.checks.permitRequired ? t('تصريح الوحدة مرفوع', 'Permit uploaded') : t('التصريح غير إلزامي', 'Permit optional')} />
              <Check ok={p.checks.permitNumber} label={t('رقم التصريح مُدخل', 'Permit number entered')} />
              <Check ok={p.host.verificationStatus === 'Verified'} label={<>{t('هوية المالك:', 'Host ID:')} <StatusPill map={verificationStatus} value={p.host.verificationStatus} /></>} />
            </div>
          </Section>
          <Section title={t('المستندات', 'Documents')}>
            {p.documents.length ? (
              <div className="space-y-3">{p.documents.map((d) => <div key={d.id}><div className="mb-1 text-xs font-semibold text-ink/50">{t(...docKind[d.kind])} · {date(d.createdAt)}</div><FileGrid files={[d.file]} /></div>)}</div>
            ) : <p className="text-sm text-coral">{t('لم يرفع المالك أي مستند', 'No documents uploaded')}</p>}
          </Section>
          <Section title={t(`الصور (${p.images.length})`, `Photos (${p.images.length})`)}>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{p.images.map((src, i) => <a key={i} href={src} target="_blank" rel="noreferrer"><Img src={src} className="aspect-square w-full rounded-xl" /></a>)}</div>
            {p.videoUrl && <a className="mt-2 block text-sm text-brand-700" href={p.videoUrl} target="_blank" rel="noreferrer" dir="ltr">{p.videoUrl}</a>}
          </Section>
          <Section title={t('الوصف والمزايا', 'Description & amenities')}>
            <p className="whitespace-pre-wrap text-sm text-ink/70">{p.description}</p>
            <div className="mt-2 flex flex-wrap gap-1">{p.lookups.map((l) => <Pill key={l}>{l}</Pill>)}</div>
          </Section>
          <Section title={t('المالك', 'Host')}>
            <KV items={[[t('الاسم', 'Name'), <Link className="text-brand-700" to={`/admin/users?id=${p.host.id}`}>{p.host.fullName}</Link>], [t('الجوال', 'Phone'), <span dir="ltr">{p.host.phone}</span>], [t('وحداته', 'Units'), `${p.host.approved} / ${p.host.properties}`], [t('عضو منذ', 'Since'), date(p.host.createdAt)]]} />
          </Section>
          <Section title={t('سجل المراجعة', 'Review history')}><Timeline items={p.history} /></Section>
          <div className="sticky bottom-0 flex flex-wrap gap-2 rounded-2xl bg-white p-3 shadow-float">
            {p.status !== 'Approved' && <button className="btn-primary flex-1" disabled={!p.checks.imagesOk || !p.checks.permitOk} title={!p.checks.permitOk ? t('التصريح مطلوب', 'Permit required') : ''}
              onClick={async () => { try { await decide('Approved') } catch (e) { toast(errorText(e, t), 'error') } }}><CheckCircle2 className="size-4" />{t('موافقة ونشر', 'Approve & publish')}</button>}
            {p.status !== 'Rejected' && <button className="btn flex-1 bg-coral text-white" onClick={() => setModal('Rejected')}><X className="size-4" />{t('رفض', 'Reject')}</button>}
            {p.status === 'Approved' && <button className="btn-ghost flex-1" onClick={() => setModal('Hidden')}><EyeOff className="size-4" />{t('إخفاء', 'Hide')}</button>}
          </div>
          <ReasonModal open={!!modal} onClose={() => setModal(null)} danger title={modal === 'Rejected' ? t('رفض الوحدة', 'Reject unit') : t('إخفاء الوحدة', 'Hide unit')}
            text={t('سيصل السبب للمالك ليعدّل الوحدة ويعيد إرسالها.', 'The host sees the reason and can fix and resubmit.')} onSubmit={(reason) => decide(modal, reason)} />
        </div>
      )}
    </Loadable>
  )
}

export function AdminProperties() {
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState(params.get('id') ? '' : 'Pending')
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const st = usePagedTable('/api/admin/properties' + qs({ status, q: dq }))
  const { t, money, date } = useLang()
  const toast = useToast()
  const [del, setDel] = useState(null)
  const open = params.get('id')
  const setOpen = (id) => setParams(id ? { id } : {})
  const flag = async (id, f) => { try { await api.post(`/api/admin/properties/${id}/${f}`); st.reload() } catch (e) { toast(errorText(e, t), 'error') } }
  return (
    <div>
      <DashHeader title={t('مراجعة الوحدات', 'Listing review')} subtitle={t('لا تُنشر الوحدة قبل مراجعة المستندات والصور والموافقة عليها', 'Units go live only after documents and photos are approved')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={setStatus} tabs={[['Pending', t('قيد المراجعة', 'Pending')], ['Approved', t('مقبولة', 'Approved')], ['Rejected', t('مرفوضة', 'Rejected')], ['Hidden', t('مخفية', 'Hidden')], ['', t('الكل', 'All')]]} />
        <div className="relative ms-auto w-full sm:w-72"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('الاسم أو الرمز', 'Name or code')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Loadable state={st} empty={<EmptyRow text={t('لا توجد وحدات', 'No listings')} />}>
        {(list) => (
          <Table cols={[t('الوحدة', 'Unit'), t('المالك', 'Host'), t('المدينة', 'City'), t('السعر', 'Price'), t('الصور / المستندات', 'Photos / docs'), t('أُرسلت', 'Submitted'), t('الحالة', 'Status'), t('الإجراءات', 'Actions')]} empty="—"
            rows={list.map(({ card: p, host, city, type }) => [
              <button className="flex items-center gap-3 text-start" onClick={() => setOpen(p.id)}><Img src={p.image} className="size-12 rounded-xl" /><span><b className="line-clamp-1 max-w-52 whitespace-normal">{p.title}</b><span className="text-xs text-ink/50">{p.code} · {type}</span></span></button>,
              <span>{host.fullName}<div className="text-xs text-ink/50" dir="ltr">{host.phone}</div></span>, city, money(p.pricePerNight),
              <span>{p.images} · {p.docs ? <Pill tone="green">{t(`${p.docs} مستند`, `${p.docs} docs`)}</Pill> : <Pill tone="red">{t('بلا مستندات', 'No docs')}</Pill>}</span>,
              date(p.submittedAt || p.createdAt), <StatusBadge status={p.status} />,
              <div className="flex gap-1">
                <button className="btn-soft btn-sm" onClick={() => setOpen(p.id)}>{t('مراجعة', 'Review')}</button>
                <button title={t('مميز', 'Featured')} className={`btn-sm btn ${p.isFeatured ? 'bg-gold text-ink' : 'bg-black/5'}`} onClick={() => flag(p.id, 'featured')}><Sparkles className="size-4" /></button>
                <button title={t('ضمان الموقع', 'Location guarantee')} className={`btn-sm btn ${p.locationGuaranteed ? 'bg-mint text-white' : 'bg-black/5'}`} onClick={() => flag(p.id, 'guarantee')}><ShieldCheck className="size-4" /></button>
                <button className="btn-danger btn-sm" onClick={() => setDel(p)}><Trash2 className="size-4" /></button>
              </div>,
            ])} />
        )}
      </Loadable>
      <Pager page={st.page} total={st.total} pageSize={st.pageSize} onChange={st.setPage} />
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={t('مراجعة الوحدة', 'Review unit')}>{open && <ReviewPanel id={open} onChanged={st.reload} />}</Drawer>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title={t('حذف الوحدة نهائياً؟', 'Delete permanently?')} text={del?.title}
        onConfirm={async () => { try { await api.del(`/api/admin/properties/${del.id}`); st.reload() } catch (e) { toast(errorText(e, t), 'error') } }} />
    </div>
  )
}
