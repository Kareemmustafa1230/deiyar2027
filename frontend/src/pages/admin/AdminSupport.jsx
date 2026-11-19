import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Lock, Search, Send } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Spinner, Tabs } from '../../components/ui'
import {
  Drawer, EmptyRow, FileGrid, FileUpload, KV, Loadable, Pager, Pill, Section, StatusPill, Timeline, errorText, ticketCategory, ticketPriority, ticketStatus, useDebounced,
} from '../../components/kit'
import { api, qs } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

export const roleText = { Guest: ['ضيف', 'Guest'], Host: ['مالك', 'Host'], Provider: ['مقدم خدمة', 'Provider'], Admin: ['مدير', 'Admin'] }

function TicketPanel({ id, onChanged }) {
  const { t, date, time, money } = useLang()
  const toast = useToast()
  const st = useFetch(`/api/admin/tickets/${id}`, [id])
  const staff = useFetch('/api/admin/tickets/staff')
  const [body, setBody] = useState('')
  const [internal, setInternal] = useState(false)
  const [next, setNext] = useState('Answered')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const update = async (patch) => {
    try { await api.put(`/api/admin/tickets/${id}`, patch); st.reload(); onChanged() } catch (e) { toast(errorText(e, t), 'error') }
  }
  return (
    <Loadable state={st}>
      {(x) => (
        <div className="space-y-4">
          <Section>
            <div className="mb-3 flex flex-wrap items-center gap-2"><b className="text-lg">{x.subject}</b><StatusPill map={ticketStatus} value={x.status} /><StatusPill map={ticketPriority} value={x.priority} /></div>
            <KV items={[
              [t('مقدم الطلب', 'Requester'), <Link className="text-brand-700" to={`/admin/users?id=${x.user.id}`}>{x.user.fullName}</Link>],
              [t('النوع', 'Type'), t(...roleText[x.user.role])],
              [t('الجوال', 'Phone'), <span dir="ltr">{x.user.phone}</span>],
              [t('تاريخ الإنشاء', 'Created'), `${date(x.createdAt)} ${time(x.createdAt)}`],
              x.booking && [t('الحجز', 'Booking'), <Link className="text-brand-700" to={`/admin/bookings?id=${x.booking.id}`}>{x.booking.code} · {money(x.booking.total)}</Link>],
            ]} />
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              <div><label className="label">{t('الحالة', 'Status')}</label>
                <Select className="input" value={x.status} onChange={(e) => update({ status: e.target.value })}>{Object.entries(ticketStatus).map(([k, v]) => <option key={k} value={k}>{t(v[0], v[1])}</option>)}</Select></div>
              <div><label className="label">{t('الأولوية', 'Priority')}</label>
                <Select className="input" value={x.priority} onChange={(e) => update({ priority: e.target.value })}>{Object.entries(ticketPriority).map(([k, v]) => <option key={k} value={k}>{t(v[0], v[1])}</option>)}</Select></div>
              <div><label className="label">{t('التصنيف', 'Category')}</label>
                <Select className="input" value={x.category} onChange={(e) => update({ category: e.target.value })}>{Object.entries(ticketCategory).map(([k, v]) => <option key={k} value={k}>{t(...v)}</option>)}</Select></div>
              <div><label className="label">{t('المسؤول', 'Assignee')}</label>
                <Select className="input" value={x.assignedTo?.id || ''} onChange={(e) => update(e.target.value ? { assignedToId: e.target.value } : { unassign: true })}>
                  <option value="">{t('غير معيّن', 'Unassigned')}</option>{staff.data?.map((s) => <option key={s.id} value={s.id}>{s.fullName}</option>)}
                </Select></div>
            </div>
          </Section>
          <Section title={t('المحادثة', 'Conversation')}>
            <div className="space-y-3">
              {x.messages.map((m) => (
                <div key={m.id} className={`rounded-2xl p-3 text-sm ${m.isInternal ? 'border border-dashed border-gold bg-gold/10' : m.isStaff ? 'ms-8 bg-brand-50' : 'me-8 bg-sand'}`}>
                  <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-ink/55">{m.isInternal && <Lock className="size-3" />}{m.sender.fullName} · {date(m.createdAt)} {time(m.createdAt)}{m.isInternal && ` · ${t('ملاحظة داخلية', 'Internal note')}`}</div>
                  <p className="whitespace-pre-wrap">{m.body}</p>
                  {m.files.length > 0 && <div className="mt-2"><FileGrid files={m.files} small /></div>}
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-2 border-t border-black/5 pt-4">
              <textarea className="input min-h-24" placeholder={internal ? t('ملاحظة لا يراها المستخدم…', 'Note the user will not see…') : t('اكتب الرد للمستخدم…', 'Reply to the user…')} value={body} onChange={(e) => setBody(e.target.value)} />
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />{t('ملاحظة داخلية', 'Internal note')}</label>
                {!internal && (
                  <Select className="input !w-auto !py-1.5 text-sm" value={next} onChange={(e) => setNext(e.target.value)}>
                    {['Answered', 'InProgress', 'Resolved'].map((k) => <option key={k} value={k}>{t('الحالة بعد الرد: ', 'Then: ')}{t(ticketStatus[k][0], ticketStatus[k][1])}</option>)}
                  </Select>
                )}
                <div className="ms-auto"><button className="btn-primary btn-sm" disabled={!body.trim() || busy} onClick={async () => {
                  setBusy(true)
                  try { await api.post(`/api/admin/tickets/${id}/messages`, { body, internal, status: internal ? null : next, fileIds: files.map((f) => f.id) }); setBody(''); setFiles([]); st.reload(); onChanged() }
                  catch (e) { toast(errorText(e, t), 'error') } finally { setBusy(false) }
                }}>{busy ? <Spinner className="size-4" /> : <Send className="size-4" />}{internal ? t('حفظ الملاحظة', 'Save note') : t('إرسال الرد', 'Send reply')}</button></div>
              </div>
              <FileUpload purpose="support" value={files} onChange={setFiles} small />
            </div>
          </Section>
          <Section title={t('سجل الإجراءات', 'Activity')}><Timeline items={x.history} /></Section>
        </div>
      )}
    </Loadable>
  )
}

export function AdminTickets() {
  const { t, date } = useLang()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('')
  const [category, setCategory] = useState('')
  const [priority, setPriority] = useState(params.get('priority') || '')
  const [role, setRole] = useState('')
  const [mine, setMine] = useState(false)
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const dq = useDebounced(q)
  const st = useFetch('/api/admin/tickets' + qs({ status, category, priority, role, mine, q: dq, page }), [status, category, priority, role, mine, dq, page])
  const open = params.get('id')
  const setOpen = (id) => setParams(id ? { id } : {})
  const count = (s) => st.data?.counts.find((c) => c.status === s)?.count || 0
  const reset = (fn) => (v) => { fn(v); setPage(1) }
  return (
    <div>
      <DashHeader title={t('الدعم الفني', 'Support')} subtitle={t('طلبات الدعم والشكاوى من الضيوف والملاك', 'Requests and complaints from guests and hosts')} />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs value={status} onChange={reset(setStatus)} tabs={[['', t('الكل', 'All')], ...['Open', 'InProgress', 'Answered', 'Resolved', 'Closed'].map((k) => [k, `${t(ticketStatus[k][0], ticketStatus[k][1])} (${count(k)})`])]} />
      </div>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-ink/40" /><input className="input ps-10" placeholder={t('رقم الطلب، الموضوع، الاسم، الجوال', 'ID, subject, name, phone')} value={q} onChange={(e) => reset(setQ)(e.target.value)} /></div>
        <Select className="input" value={role} onChange={(e) => reset(setRole)(e.target.value)}><option value="">{t('كل المستخدمين', 'All users')}</option><option value="Guest">{t('الضيوف', 'Guests')}</option><option value="Host">{t('الملاك', 'Hosts')}</option><option value="Provider">{t('مقدمو الخدمات', 'Providers')}</option></Select>
        <Select className="input" value={category} onChange={(e) => reset(setCategory)(e.target.value)}><option value="">{t('كل التصنيفات', 'All categories')}</option>{Object.entries(ticketCategory).map(([k, v]) => <option key={k} value={k}>{t(...v)}</option>)}</Select>
        <Select className="input" value={priority} onChange={(e) => reset(setPriority)(e.target.value)}><option value="">{t('كل الأولويات', 'All priorities')}</option>{Object.entries(ticketPriority).map(([k, v]) => <option key={k} value={k}>{t(v[0], v[1])}</option>)}</Select>
      </div>
      <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={mine} onChange={(e) => reset(setMine)(e.target.checked)} />{t('المعيّنة لي فقط', 'Assigned to me')}</label>
      <Loadable state={st} isEmpty={(d) => !d.result.items.length} empty={<EmptyRow text={t('لا توجد طلبات مطابقة', 'No matching requests')} />}>
        {(d) => (
          <>
            <Table cols={['#', t('الموضوع', 'Subject'), t('مقدم الطلب', 'Requester'), t('التصنيف', 'Category'), t('الأولوية', 'Priority'), t('المسؤول', 'Assignee'), t('آخر تحديث', 'Updated'), t('الحالة', 'Status')]} empty="—"
              rows={d.result.items.map((x) => [
                <button className="font-semibold text-brand-700" onClick={() => setOpen(x.id)}>#{x.id}</button>,
                <button className="line-clamp-1 max-w-64 whitespace-normal text-start" onClick={() => setOpen(x.id)}>{x.subject}{x.waitingOnStaff && !['Closed', 'Resolved'].includes(x.status) && <span className="ms-2 inline-block size-2 rounded-full bg-coral" title={t('بانتظار رد الفريق', 'Waiting on team')} />}</button>,
                <span>{x.user.fullName}<div className="text-xs text-ink/45">{t(...roleText[x.user.role])}</div></span>,
                t(...(ticketCategory[x.category] || [x.category])), <StatusPill map={ticketPriority} value={x.priority} />,
                x.assignedTo?.fullName || <Pill>{t('غير معيّن', 'Unassigned')}</Pill>, date(x.updatedAt), <StatusPill map={ticketStatus} value={x.status} />,
              ])} />
            <Pager page={d.result.page} total={d.result.total} pageSize={d.result.pageSize} onChange={setPage} />
          </>
        )}
      </Loadable>
      <Drawer open={!!open} onClose={() => setOpen(null)} wide title={t('طلب الدعم', 'Support request') + (open ? ` #${open}` : '')}>
        {open && <TicketPanel id={open} onChanged={st.reload} />}
      </Drawer>
    </div>
  )
}
