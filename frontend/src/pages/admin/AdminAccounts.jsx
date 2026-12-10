import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Ban, Check, CheckCircle2, Plus, Search, Trash2, X, XCircle } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Img, Modal, StatusBadge, Tabs } from '../../components/ui'
import {
  Drawer, EmptyRow, FileGrid, KV, Loadable, Pager, Pill, ReasonModal, Section, StatusPill, Timeline, cancelledBy, docTypes, errorText, useDebounced, verificationStatus,
} from '../../components/kit'
import { roleText } from './AdminSupport'
import { api, qs } from '../../lib/api'
import { useFetch, useToast, usePagedTable } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

function UserPanel({ id, onChanged }) {
  const { t, money, date, num } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/admin/users/${id}`, [id])
  const [modal, setModal] = useState(null)
  const done = (msg) => { toast(msg); st.reload(); onChanged() }
  return (
    <Loadable state={st}>
      {(u) => (
        <div className="space-y-4">
          <Section>
            <div className="flex flex-wrap items-center gap-4">
              <Img src={u.avatarUrl} className="size-16 rounded-full" />
              <div className="min-w-0 flex-1">
                <div className="text-lg font-semibold">{u.fullName}</div>
                <div className="mt-1 flex flex-wrap gap-2">
                  <Pill tone="blue">{t(...roleText[u.role])}</Pill><StatusPill map={verificationStatus} value={u.verificationStatus} />
                  {u.deletedAt ? <Pill tone="red">{t('محذوف', 'Deleted')}</Pill> : u.isActive ? <Pill tone="green">{t('نشط', 'Active')}</Pill> : <Pill tone="red">{t('معطّل', 'Disabled')}</Pill>}
                </div>
              </div>
              {!u.deletedAt && u.role !== 'Admin' && (
                <div className="flex flex-wrap gap-2">
                  {u.isActive
                    ? <button className="btn-danger btn-sm" onClick={() => setModal('disable')}><Ban className="size-4" />{t('تعطيل', 'Disable')}</button>
                    : <button className="btn-soft btn-sm" onClick={async () => { try { await api.post(`/api/admin/users/${id}/status`, { active: true }); done(t('تم تفعيل الحساب', 'Account enabled')) } catch (e) { toast(errorText(e, t), 'error') } }}><Check className="size-4" />{t('تفعيل', 'Enable')}</button>}
                  <button className="btn-ghost btn-sm text-coral" onClick={() => setModal('delete')}><Trash2 className="size-4" />{t('حذف', 'Delete')}</button>
                </div>
              )}
            </div>
            {!u.isActive && u.disabledReason && <div className="mt-3 rounded-2xl bg-coral/10 p-3 text-sm text-coral">{t('سبب التعطيل:', 'Disabled because:')} {u.disabledReason}</div>}
            <div className="mt-4"><KV items={[
              [t('الجوال', 'Phone'), <span dir="ltr">{u.phone}</span>], [t('البريد', 'Email'), u.email && <span dir="ltr">{u.email}</span>],
              [t('تاريخ الميلاد', 'Birth date'), u.birthDate && date(u.birthDate)], [t('العنوان', 'Address'), u.address],
              [t('تاريخ التسجيل', 'Joined'), date(u.createdAt)], [t('الرصيد لدى المنصة', 'Balance with platform'), money(u.stats.balance)],
            ]} /></div>
          </Section>
          <div className="grid gap-3 sm:grid-cols-4">
            {[[t('الحجوزات', 'Bookings'), num(u.stats.bookings)], [t('الملغاة', 'Cancelled'), num(u.stats.cancelled)], [t('إجمالي المدفوع', 'Total spent'), money(u.stats.spent)],
              [t('تقييم الملاك له', 'Host rating'), u.stats.rating ? `${u.stats.rating.toFixed(1)} / 5` : '—'],
              [t('ألغاها بنفسه', 'Cancelled by them'), num(u.stats.cancelledByGuest)], [t('مطالبات قدّمها', 'Claims filed'), num(u.stats.claimsFiled)],
              [t('مطالبات ضده', 'Claims against'), num(u.stats.claimsAgainst)], [t('طلبات الدعم', 'Tickets'), num(u.stats.tickets)]].map(([k, v]) => (
              <div key={k} className="card p-3"><div className="text-xs text-ink/50">{k}</div><div className="font-semibold">{v}</div></div>
            ))}
          </div>
          <Section title={t('أحدث الحجوزات', 'Recent bookings')} action={<Link className="text-sm text-brand-700" to={`/admin/bookings?userId=${id}`}>{t('عرض الكل', 'View all')}</Link>}>
            {u.recentBookings.length ? (
              <div className="divide-y divide-black/5 text-sm">
                {u.recentBookings.map((b) => (
                  <Link key={b.id} to={`/admin/bookings?id=${b.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-brand-700">
                    <span>{b.code} · {b.property}</span>
                    <span className="flex items-center gap-2 text-xs">{date(b.checkIn)} · {money(b.total)} <StatusBadge status={b.status} />{b.cancelledBy && <Pill>{t(...cancelledBy[b.cancelledBy])}</Pill>}</span>
                  </Link>
                ))}
              </div>
            ) : <p className="text-sm text-ink/40">{t('لا توجد حجوزات', 'No bookings')}</p>}
          </Section>
          <Section title={t('طلبات التوثيق', 'Verification requests')}>
            {u.verifications.length ? u.verifications.map((v) => (
              <Link key={v.id} to={`/admin/verifications?id=${v.id}`} className="flex items-center justify-between border-b border-black/5 py-2 text-sm">
                <span>{t(...docTypes[v.documentType])} · {date(v.submittedAt)}{v.reason && <span className="text-ink/50"> — {v.reason}</span>}</span><StatusPill map={verificationStatus} value={v.status} />
              </Link>
            )) : <p className="text-sm text-ink/40">{t('لم يرفع مستند هوية', 'No ID submitted')}</p>}
          </Section>
          {u.hostRatings.length > 0 && (
            <Section title={t('تقييمات الملاك لهذا الضيف', 'Host ratings of this guest')}>
              {u.hostRatings.map((r) => <div key={r.id} className="border-b border-black/5 py-2 text-sm"><b>{r.score}/5</b> · {r.host} · {date(r.createdAt)} {r.isHidden && <Pill tone="red">{t('مخفي', 'Hidden')}</Pill>}<p className="text-ink/60">{r.comment}</p></div>)}
            </Section>
          )}
          <Section title={t('سجل الإجراءات الإدارية', 'Admin activity')}><Timeline items={u.history} /></Section>

          <ReasonModal open={modal === 'disable'} onClose={() => setModal(null)} danger title={t('تعطيل الحساب', 'Disable account')}
            text={t('سيتم تسجيل خروج المستخدم فوراً ولن يتمكن من الدخول.', 'The user is signed out at once and cannot sign in.')} confirmText={t('تعطيل', 'Disable')}
            onSubmit={async (reason) => { await api.post(`/api/admin/users/${id}/status`, { active: false, reason }); done(t('تم تعطيل الحساب', 'Account disabled')) }} />
          <ReasonModal open={modal === 'delete'} onClose={() => setModal(null)} danger title={t('حذف الحساب', 'Delete account')}
            text={t('تُمسح البيانات الشخصية ومستندات الهوية نهائياً، وتبقى الحجوزات والسجل المالي. لا يمكن التراجع.', 'Personal data and ID documents are erased for good; bookings and the financial record stay. This cannot be undone.')}
            confirmText={t('حذف نهائي', 'Delete permanently')}
            onSubmit={async (reason) => { await api.del(`/api/admin/users/${id}?reason=${encodeURIComponent(reason)}`); done(t('تم حذف الحساب', 'Account deleted')) }} />
        </div>
      )}
    </Loadable>
  )
}

export function AdminUsers() {
  const [params, setParams] = useSearchParams()
  const [role, setRole] = useState(params.get('role') || 'Guest')
  const [verification, setVerification] = useState('')
  const [deleted, setDeleted] = useState(false)
  const [q, setQ] = useState('')
  const dq = useDebounced(q)
  const st = usePagedTable('/api/admin/users' + qs({ role, q: dq, verification, deleted }))
  const { t, date } = useLang()
  const toast = useToast()
  const [create, setCreate] = useState(null)
  const open = params.get('id')
  const setOpen = (id) => setParams(id ? { id } : {})
  return (
    <div>
      <DashHeader title={t('الحسابات', 'Accounts')} subtitle={t('حسابات الضيوف والملاك ومقدمي الخدمات', 'Guest, host and provider accounts')}
        action={<button className="btn-primary" onClick={() => setCreate({ fullName: '', phone: '', email: '', role })}><Plus className="size-4" />{t('حساب جديد', 'New account')}</button>} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={role} onChange={setRole} tabs={['Guest', 'Host', 'Provider', 'Admin'].map((r) => [r, t(...roleText[r])])} />
        <Select className="input !w-auto" value={verification} onChange={(e) => setVerification(e.target.value)}>
          <option value="">{t('كل حالات التوثيق', 'Any verification')}</option>{['Verified', 'Pending', 'Rejected', 'Unverified'].map((k) => <option key={k} value={k}>{t(verificationStatus[k][0], verificationStatus[k][1])}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={deleted} onChange={(e) => setDeleted(e.target.checked)} />{t('المحذوفة', 'Deleted')}</label>
        <div className="relative ms-auto w-full sm:w-72"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('الاسم، الجوال، البريد', 'Name, phone, email')} value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      <Loadable state={st} empty={<EmptyRow text={t('لا توجد حسابات مطابقة', 'No matching accounts')} />}>
        {(list) => (
          <Table cols={[t('المستخدم', 'User'), t('الجوال', 'Phone'), t('التوثيق', 'Verification'), t('النشاط', 'Activity'), t('تاريخ التسجيل', 'Joined'), t('الحالة', 'Status'), '']} empty="—"
            rows={list.map((u) => [
              <button className="flex items-center gap-2" onClick={() => setOpen(u.id)}><Img src={u.avatarUrl} className="size-8 rounded-full" /><b>{u.fullName}</b></button>,
              <span dir="ltr">{u.phone}</span>, <StatusPill map={verificationStatus} value={u.verificationStatus} />,
              role === 'Guest' ? t(`${u.bookings} حجز`, `${u.bookings} bookings`) : role === 'Host' ? t(`${u.properties} وحدة`, `${u.properties} units`) : role === 'Provider' ? t(`${u.services} خدمة`, `${u.services} services`) : '—',
              date(u.createdAt),
              u.isActive ? <Pill tone="green">{t('نشط', 'Active')}</Pill> : <Pill tone="red">{deleted ? t('محذوف', 'Deleted') : t('معطّل', 'Disabled')}</Pill>,
              <div className="flex gap-1">
                <button className="btn-ghost btn-sm" onClick={() => setOpen(u.id)}>{t('التفاصيل', 'Details')}</button>
                {!deleted && (
                  <Select className="rounded-xl border border-black/10 bg-white px-2 text-xs" value={u.role} onChange={async (e) => {
                    try { await api.post(`/api/admin/users/${u.id}/role/${e.target.value}`); toast(t('تم تغيير الدور', 'Role changed')); st.reload() } catch (x) { toast(errorText(x, t), 'error') }
                  }}>{Object.keys(roleText).map((r) => <option key={r} value={r}>{t(...roleText[r])}</option>)}</Select>
                )}
              </div>,
            ])} />
        )}
      </Loadable>
      <Pager page={st.page} total={st.total} pageSize={st.pageSize} onChange={st.setPage} />
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={t('تفاصيل الحساب', 'Account details')}>{open && <UserPanel id={open} onChanged={st.reload} />}</Drawer>
      <Modal open={!!create} onClose={() => setCreate(null)} title={t('إنشاء حساب', 'Create account')}>
        {create && (
          <div className="space-y-3">
            <input className="input" placeholder={t('الاسم الكامل', 'Full name')} value={create.fullName} onChange={(e) => setCreate({ ...create, fullName: e.target.value })} />
            <input className="input" dir="ltr" placeholder="05XXXXXXXX" value={create.phone} onChange={(e) => setCreate({ ...create, phone: e.target.value })} />
            <input className="input" dir="ltr" placeholder="email@example.com" value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} />
            <Select className="input" value={create.role} onChange={(e) => setCreate({ ...create, role: e.target.value })}>{Object.keys(roleText).map((r) => <option key={r} value={r}>{t(...roleText[r])}</option>)}</Select>
            <button className="btn-primary w-full" disabled={!create.fullName || !create.phone} onClick={async () => {
              try { await api.post('/api/admin/users', create); toast(t('تم إنشاء الحساب', 'Account created')); setCreate(null); st.reload() }
              catch { toast(t('الرقم مسجل مسبقاً', 'Phone already registered'), 'error') }
            }}>{t('إنشاء', 'Create')}</button>
          </div>
        )}
      </Modal>
    </div>
  )
}

function Check2({ ok, label }) {
  return <div className={`flex items-center gap-2 text-sm ${ok === null ? 'text-ink/45' : ok ? 'text-mint' : 'text-coral'}`}>{ok === null ? <span className="size-4 text-center">–</span> : ok ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}{label}</div>
}

function VerificationPanel({ id, onChanged }) {
  const { t, date } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/admin/verifications/${id}`, [id])
  const [reject, setReject] = useState(false)
  return (
    <Loadable state={st}>
      {(v) => (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2"><StatusPill map={verificationStatus} value={v.status} /><span className="text-sm text-ink/50">{t('أُرسل في', 'Submitted')} {date(v.submittedAt)}</span></div>
          <Section title={t('صور المستند', 'Document images')}><FileGrid files={v.files} /></Section>
          <div className="grid gap-4 md:grid-cols-2">
            <Section title={t('بيانات الحساب', 'Account data')}>
              <KV items={[[t('الاسم', 'Name'), v.user.fullName], [t('الجوال', 'Phone'), <span dir="ltr">{v.user.phone}</span>], [t('البريد', 'Email'), v.user.email && <span dir="ltr">{v.user.email}</span>], [t('تاريخ الميلاد', 'Birth date'), v.user.birthDate && date(v.user.birthDate)], [t('تاريخ التسجيل', 'Joined'), date(v.user.createdAt)]]} />
              <Link className="mt-2 block text-sm text-brand-700" to={`/admin/users?id=${v.user.id}`}>{t('فتح الحساب', 'Open account')}</Link>
            </Section>
            <Section title={t('بيانات المستند', 'Document data')}>
              <KV items={[[t('النوع', 'Type'), t(...docTypes[v.documentType])], [t('الرقم', 'Number'), <span dir="ltr">{v.documentNumber}</span>], [t('الاسم', 'Name'), v.fullNameOnDocument], [t('تاريخ الميلاد', 'Birth date'), v.birthDate && date(v.birthDate)], [t('الانتهاء', 'Expiry'), v.expiryDate && date(v.expiryDate)], [t('الجنسية', 'Nationality'), v.nationality]]} />
            </Section>
          </div>
          <Section title={t('المطابقة', 'Matching')}>
            <div className="grid gap-2 sm:grid-cols-2">
              <Check2 ok={v.checks.nameExact || v.checks.nameCommonParts >= Math.min(2, v.checks.nameParts)} label={v.checks.nameExact ? t('الاسم مطابق تماماً', 'Name matches exactly') : t(`أجزاء الاسم المتطابقة: ${v.checks.nameCommonParts} من ${v.checks.nameParts}`, `Matching name parts: ${v.checks.nameCommonParts}/${v.checks.nameParts}`)} />
              <Check2 ok={v.checks.birthDate} label={v.checks.birthDate === null ? t('تاريخ الميلاد غير متوفر للمقارنة', 'Birth date not available') : v.checks.birthDate ? t('تاريخ الميلاد مطابق', 'Birth date matches') : t('تاريخ الميلاد مختلف', 'Birth date differs')} />
              <Check2 ok={!v.checks.expired} label={v.checks.expired ? t('المستند منتهي', 'Document expired') : t('المستند ساري', 'Document valid')} />
              <Check2 ok={v.duplicates.length === 0} label={v.duplicates.length ? t(`رقم المستند مستخدم في ${v.duplicates.length} حساب آخر`, `Number used on ${v.duplicates.length} other account(s)`) : t('رقم المستند غير مكرر', 'Number not used elsewhere')} />
            </div>
            {v.duplicates.map((d) => <Link key={d.id} to={`/admin/users?id=${d.id}`} className="mt-2 block text-sm text-coral">⚠ {d.fullName} · <span dir="ltr">{d.phone}</span></Link>)}
          </Section>
          {v.history.length > 0 && <Section title={t('طلبات سابقة', 'Previous requests')}>{v.history.map((h) => <div key={h.id} className="flex justify-between border-b border-black/5 py-1.5 text-sm"><span>{date(h.submittedAt)} {h.reason && `— ${h.reason}`}</span><StatusPill map={verificationStatus} value={h.status} /></div>)}</Section>}
          {v.status === 'Pending' ? (
            <div className="flex gap-2">
              <button className="btn-primary flex-1" onClick={async () => { try { await api.post(`/api/admin/verifications/${id}/decision`, { approve: true }); toast(t('تم توثيق الحساب', 'Account verified')); st.reload(); onChanged() } catch (e) { toast(errorText(e, t), 'error') } }}><CheckCircle2 className="size-4" />{t('قبول التوثيق', 'Approve')}</button>
              <button className="btn flex-1 bg-coral text-white" onClick={() => setReject(true)}><X className="size-4" />{t('رفض مع السبب', 'Reject with reason')}</button>
            </div>
          ) : v.reason && <div className="rounded-2xl bg-black/5 p-3 text-sm">{t('سبب القرار:', 'Reason:')} {v.reason}</div>}
          <ReasonModal open={reject} onClose={() => setReject(false)} danger title={t('رفض التوثيق', 'Reject verification')} text={t('سيظهر السبب للمستخدم ليعيد رفع المستند.', 'The user will see the reason and can resubmit.')}
            onSubmit={async (reason) => { await api.post(`/api/admin/verifications/${id}/decision`, { approve: false, reason }); toast(t('تم الرفض', 'Rejected')); st.reload(); onChanged() }} />
        </div>
      )}
    </Loadable>
  )
}

export function AdminVerifications() {
  const { t, date } = useLang()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('Pending')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/verifications' + qs({ status, q: dq, page }), [status, dq, page])
  const open = params.get('id')
  const setOpen = (id) => setParams(id ? { id } : {})
  const count = (s) => st.data?.counts.find((c) => c.status === s)?.count || 0
  return (
    <div>
      <DashHeader title={t('توثيق الهوية', 'Identity verification')} subtitle={t('مراجعة مستندات الهوية ومطابقتها مع بيانات الحساب', 'Review ID documents against account data')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={(v) => { setStatus(v); setPage(1) }} tabs={[['Pending', `${t('قيد المراجعة', 'Pending')} (${count('Pending')})`], ['Approved', `${t('موثق', 'Verified')} (${count('Approved')})`], ['Rejected', `${t('مرفوض', 'Rejected')} (${count('Rejected')})`], ['', t('الكل', 'All')]]} />
        <div className="relative ms-auto w-full sm:w-72"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('الاسم أو الجوال', 'Name or phone')} value={q} onChange={(e) => { setQ(e.target.value); setPage(1) }} /></div>
      </div>
      <Loadable state={st} isEmpty={(d) => !d.result.items.length} empty={<EmptyRow text={t('لا توجد طلبات', 'No requests')} />}>
        {(d) => (
          <>
            <Table cols={[t('المستخدم', 'User'), t('النوع', 'Type'), t('المستند', 'Document'), t('الاسم في المستند', 'Name on document'), t('تاريخ الإرسال', 'Submitted'), t('الحالة', 'Status'), '']} empty="—"
              rows={d.result.items.map((v) => [
                <b>{v.user.fullName}</b>, t(...roleText[v.user.role]), t(...docTypes[v.documentType]), v.fullNameOnDocument, date(v.submittedAt), <StatusPill map={verificationStatus} value={v.status} />,
                <button className="btn-soft btn-sm" onClick={() => setOpen(v.id)}>{t('مراجعة', 'Review')}</button>,
              ])} />
            <Pager page={d.result.page} total={d.result.total} pageSize={d.result.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={t('مراجعة التوثيق', 'Review verification')}>{open && <VerificationPanel id={open} onChanged={st.reload} />}</Drawer>
    </div>
  )
}
