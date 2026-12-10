import { useState } from 'react'
import { CheckCircle2, CircleDashed, X } from 'lucide-react'
import { DashHeader, Table } from '../../components/DashLayout'
import { Confirm } from '../../components/ui'
import { Loadable, Pager, Pill, ReasonModal, errorText } from '../../components/kit'
import { api } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'

const statuses = {
  Pending: ['بانتظار الدفع', 'Pending', 'amber'], Paid: ['مدفوع', 'Paid', 'green'], Failed: ['فشل', 'Failed', 'red'],
  Expired: ['انتهت المهلة', 'Expired', 'gray'], Refunded: ['مسترد', 'Refunded', 'blue'],
}

function GatewayCard({ gateway: g }) {
  const { t } = useLang()
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-3">
        <div><b className="text-lg">{g.name}</b><div className="text-xs text-ink/55">{g.methods}</div></div>
        {g.linked ? <Pill tone="green"><CheckCircle2 className="me-1 size-3.5" />{t('مربوطة', 'Linked')}</Pill> : <Pill tone="amber"><CircleDashed className="me-1 size-3.5" />{t('بانتظار الربط', 'Awaiting link')}</Pill>}
      </div>
      <div className="mt-4 text-xs font-semibold text-ink/55">{t('الإعدادات المطلوبة على السيرفر', 'Required server settings')}</div>
      <ul className="mt-1.5 space-y-1" dir="ltr">{g.settings.map((s) => <li key={s}><code className="break-all rounded bg-sand px-1.5 py-0.5 text-[11px]">{s}</code></li>)}</ul>
      {g.webhookUrl && (
        <>
          <div className="mt-4 text-xs font-semibold text-ink/55">{t('رابط الإشعارات (Webhook) في لوحة البوابة', 'Webhook link for the gateway dashboard')}</div>
          <code className="mt-1.5 block break-all rounded-lg bg-sand p-2 text-[11px]" dir="ltr">{g.webhookUrl}</code>
        </>
      )}
    </div>
  )
}

/** Gateway link status, recent payments, and the bank transfers waiting for a decision. */
export function AdminPayments() {
  const { t, money, date, time } = useLang()
  const toast = useToast()
  const [page, setPage] = useState(1)
  const st = useFetch(`/api/admin/payments?page=${page}&pageSize=20`, [page])
  const [approve, setApprove] = useState(null)
  const [reject, setReject] = useState(null)
  const decide = async (id, approved, reason) => {
    try { await api.post(`/api/admin/payments/${id}/bank-decision`, { approved, reason }); toast(approved ? t('تم تأكيد الحجز', 'Booking confirmed') : t('تم رفض التحويل', 'Transfer rejected')); st.reload() }
    catch (e) { toast(errorText(e, t), 'error') }
  }
  return (
    <div>
      <DashHeader title={t('بوابات الدفع', 'Payment gateways')} subtitle={t('حالة ربط البوابات وعمليات الدفع', 'Gateway status and payments')} />
      <Loadable state={st}>
        {(d) => (
          <div className="space-y-6">
            {d.demo && <p className="rounded-2xl bg-gold/15 p-3 text-sm text-amber-800">{t('وضع التجربة مفعّل على هذا الجهاز: تتم محاكاة البوابات غير المربوطة دون خصم حقيقي.', 'Demo mode is on for this machine: unlinked gateways are simulated with no real charge.')}</p>}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">{d.gateways.map((g) => <GatewayCard key={g.key} gateway={g} />)}</div>
            <Table
              cols={[t('الحجز', 'Booking'), t('الضيف', 'Guest'), t('الطريقة', 'Method'), t('المبلغ', 'Amount'), t('الحالة', 'Status'), t('التاريخ', 'Date'), '']}
              empty={t('لا توجد عمليات دفع حتى الآن', 'No payments yet')}
              rows={d.items.map((p) => [
                <b key="code">{p.booking.code}</b>,
                p.guest.fullName,
                <span key="method">{p.method}{p.transferReference && <span className="block text-xs text-ink/55" dir="ltr">{p.transferReference}</span>}</span>,
                money(p.amount),
                <span key="status" className="flex flex-wrap gap-1"><Pill tone={statuses[p.status][2]}>{t(statuses[p.status][0], statuses[p.status][1])}</Pill>{p.refundError && <Pill tone="red">{t('الاسترداد يحتاج متابعة', 'Refund needs attention')}</Pill>}</span>,
                `${date(p.createdAt, { day: 'numeric', month: 'short' })} ${time(p.createdAt)}`,
                p.provider === 'bank' && p.status === 'Pending' ? (
                  <span key="actions" className="flex gap-1.5">
                    <button type="button" className="btn-soft btn-sm" onClick={() => setApprove(p)}><CheckCircle2 className="size-4" />{t('وصل', 'Received')}</button>
                    <button type="button" className="btn-ghost btn-sm text-coral" onClick={() => setReject(p)}><X className="size-4" />{t('رفض', 'Reject')}</button>
                  </span>
                ) : null,
              ])} />
            <Pager page={page} total={d.total} pageSize={20} onChange={setPage} />
          </div>
        )}
      </Loadable>
      <Confirm open={!!approve} onClose={() => setApprove(null)} title={t('وصل التحويل للحساب؟', 'Did the transfer arrive?')} text={approve && `${approve.booking.code} · ${money(approve.amount)}`} onConfirm={() => decide(approve.id, true)} />
      <ReasonModal open={!!reject} onClose={() => setReject(null)} title={t('رفض التحويل', 'Reject transfer')} text={t('سيُلغى الحجز وتعود التواريخ متاحة.', 'The booking is cancelled and the dates are released.')} danger onSubmit={(reason) => decide(reject.id, false, reason)} />
    </div>
  )
}
