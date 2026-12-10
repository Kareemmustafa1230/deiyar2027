import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { DashHeader } from '../../components/DashLayout'
import { Confirm, Img } from '../../components/ui'
import { EmptyRow, Loadable, Pager, Pill, errorText } from '../../components/kit'
import { api } from '../../lib/api'
import { usePagedTable, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const kinds = { phone: ['رقم جوال', 'Phone number'], link: ['رابط', 'Link'], email: ['بريد إلكتروني', 'E-mail'], social: ['حساب تواصل اجتماعي', 'Social account'] }
const actions = {
  warning: ['تحذير أول', 'First warning', 'amber'],
  final_warning: ['آخر تحذير', 'Final warning', 'amber'],
  muted: ['إيقاف مؤقت', 'Paused', 'red'],
  restricted: ['تقييد', 'Restricted', 'red'],
}

export function AdminChatSafety() {
  const { t, date, time, num } = useLang()
  const toast = useToast()
  const st = usePagedTable('/api/admin/chat-safety', 20)
  const [lift, setLift] = useState(null)
  const when = (d) => `${date(d, { day: 'numeric', month: 'short' })} ${time(d)}`
  return (
    <div>
      <DashHeader title={t('أمان المحادثات', 'Chat safety')} subtitle={t('محاولات إرسال بيانات التواصل والعقوبات المطبقة عليها', 'Attempts to share contact details and the penalties applied')} />
      <Loadable state={st} empty={<EmptyRow text={t('لا توجد محاولات مسجلة', 'No attempts recorded')} />}>
        {(rows) => (
          <div className="space-y-3">
            {rows.map((r) => (
              <div key={r.user.id} className="card p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Img src={r.user.avatarUrl} className="size-11 rounded-full" />
                  <div className="min-w-0 flex-1">
                    <Link to={`/admin/users?id=${r.user.id}`} className="font-semibold text-brand-700">{r.user.fullName}</Link>
                    <div className="text-xs text-ink/50" dir="ltr">{r.user.phone}</div>
                  </div>
                  {r.restricted ? <Pill tone="red">{t('مقيّد لحين المراجعة', 'Restricted')}</Pill>
                    : r.mutedUntil ? <Pill tone="amber">{t(`موقوف حتى ${when(r.mutedUntil)}`, `Paused until ${when(r.mutedUntil)}`)}</Pill>
                      : <Pill tone="green">{t('المحادثة مفعّلة', 'Chat on')}</Pill>}
                  <Pill tone="gray">{t(`${num(r.strikes)} مخالفات خلال 30 يوم`, `${r.strikes} strikes in 30 days`)}</Pill>
                  {(r.restricted || r.mutedUntil || r.strikes > 0) && (
                    <button className="btn-soft btn-sm" onClick={() => setLift(r)}><ShieldCheck className="size-4" />{t('رفع التقييد', 'Lift')}</button>
                  )}
                </div>
                <div className="mt-3 divide-y divide-black/5 rounded-2xl bg-sand px-3">
                  {r.items.map((v) => (
                    <div key={v.id} className={`flex flex-wrap items-center gap-2 py-2 text-xs ${v.cleared ? 'opacity-50' : ''}`}>
                      <span className="text-ink/50">{when(v.createdAt)}</span>
                      <b>{t(...kinds[v.kind])}</b>
                      {v.split && <Pill tone="blue">{t('رقم مقسّم', 'Split number')}</Pill>}
                      <Pill tone={actions[v.action][2]}>{t(actions[v.action][0], actions[v.action][1])}</Pill>
                      {v.sample && <span className="min-w-0 truncate text-ink/60">{v.sample}</span>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Loadable>
      <Pager page={st.page} total={st.total} pageSize={st.pageSize} onChange={st.setPage} />
      <Confirm open={!!lift} onClose={() => setLift(null)} title={t('هل تريد رفع تقييد المحادثة؟', 'Lift the chat restriction?')}
        text={t(`يمكن لـ ${lift?.user.fullName} الإرسال من جديد، ولن تُحتسب عليه المخالفات السابقة.`, `${lift?.user.fullName} can send messages again and earlier strikes stop counting.`)}
        onConfirm={async () => {
          try { await api.post(`/api/admin/chat-safety/${lift.user.id}/lift`); toast(t('تم رفع التقييد', 'Restriction lifted')); st.reload() } catch (e) { toast(errorText(e, t), 'error') }
        }} />
    </div>
  )
}
