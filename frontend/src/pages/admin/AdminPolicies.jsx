import { useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { DashHeader } from '../../components/DashLayout'
import { Confirm, Modal, Spinner } from '../../components/ui'
import { EmptyRow, Loadable, Pill, Section, errorText } from '../../components/kit'
import { api } from '../../lib/api'
import { useFetch, useToast } from '../../lib/store'
import { useLang } from '../../lib/i18n'
import Select from '../../components/Select'

const emptyRule = (by) => ({ cancelledBy: by, minHoursBeforeCheckIn: 0, refundPercent: 0, penaltyPercent: 0, compensationPercent: 0 })
const emptyPolicy = { nameAr: '', nameEn: '', description: '', isActive: true, isDefault: false, refundServiceFee: false, deadlineHour: 12, guestCanCancel: true, recommendation: 0, sortOrder: 0, rules: [] }

function RulesTable({ rules, by, onChange }) {
  const { t } = useLang()
  const list = rules.map((r, i) => [r, i]).filter(([r]) => r.cancelledBy === by)
  const set = (i, patch) => onChange(rules.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const num = (r, i, k, max = 100) => <input type="number" min={0} max={max} className="input !py-1.5" value={r[k]} onChange={(e) => set(i, { [k]: e.target.value === '' ? '' : Number(e.target.value) })} />
  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <b>{by === 'Guest' ? t('إلغاء بواسطة الضيف', 'Cancelled by the guest') : t('إلغاء بواسطة المالك', 'Cancelled by the host')}</b>
        <button className="btn-ghost btn-sm" onClick={() => onChange([...rules, emptyRule(by)])}><Plus className="size-4" />{t('قاعدة', 'Rule')}</button>
      </div>
      {by === 'Guest' && <p className="mb-2 text-xs text-ink/50">{t('الجزء غير المسترد من الإيجار يبقى مستحقاً للمالك (بعد العمولة).', 'The part of the stay that is not refunded stays with the host (after commission).')}</p>}
      {list.length === 0 ? <p className="text-sm text-ink/45">{by === 'Guest' ? t('بدون قواعد: لا يُسترد مبلغ الإقامة عند إلغاء الضيف (يُسترد التأمين فقط).', 'No rules: the stay is not refunded when the guest cancels (deposit only).') : t('بدون قواعد: استرداد كامل للضيف بلا غرامة على المالك.', 'No rules: full refund to the guest, no host penalty.')}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-ink/50"><tr>
              <th className="p-1 text-start">{t('قبل الوصول بـ (ساعة) ≥', 'Hours before check-in ≥')}</th><th className="p-1 text-start">{t('استرداد الإيجار %', 'Refund %')}</th>
              {by === 'Host' && <th className="p-1 text-start">{t('غرامة على المالك %', 'Host penalty %')}</th>}
              {by === 'Host' && <th className="p-1 text-start">{t('تعويض للضيف %', 'Guest compensation %')}</th>}<th />
            </tr></thead>
            <tbody>
              {list.map(([r, i]) => (
                <tr key={i}>
                  <td className="p-1">{num(r, i, 'minHoursBeforeCheckIn', 100000)}</td><td className="p-1">{num(r, i, 'refundPercent')}</td>
                  {by === 'Host' && <td className="p-1">{num(r, i, 'penaltyPercent')}</td>}
                  {by === 'Host' && <td className="p-1">{num(r, i, 'compensationPercent')}</td>}
                  <td className="p-1"><button className="text-coral" onClick={() => onChange(rules.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Simulator({ policyId }) {
  const { t, money } = useLang()
  const [f, setF] = useState({ by: 'Guest', hoursBefore: 48, subtotal: 1000, serviceFee: 50, vat: 157.5, deposit: 0 })
  const [r, setR] = useState(null)
  const [err, setErr] = useState('')
  return (
    <div className="rounded-2xl bg-sand p-3">
      <div className="mb-2 text-sm font-semibold">{t('جرّب السياسة', 'Try the policy')}</div>
      <div className="grid gap-2 sm:grid-cols-3">
        <Select className="input !py-1.5" value={f.by} onChange={(e) => setF({ ...f, by: e.target.value })}><option value="Guest">{t('الضيف يلغي', 'Guest cancels')}</option><option value="Host">{t('المالك يلغي', 'Host cancels')}</option></Select>
        {[['hoursBefore', t('ساعات قبل الوصول', 'Hours before')], ['subtotal', t('الإيجار', 'Stay')], ['serviceFee', t('رسوم الخدمة', 'Fee')], ['vat', t('الضريبة', 'VAT')], ['deposit', t('التأمين', 'Deposit')]].map(([k, l]) => (
          <label key={k} className="text-xs text-ink/55">{l}<input type="number" className="input !py-1.5" value={f[k]} onChange={(e) => setF({ ...f, [k]: Number(e.target.value) })} /></label>
        ))}
      </div>
      <button className="btn-ghost btn-sm mt-2" onClick={async () => { setErr(''); try { setR(await api.post('/api/admin/policies/simulate', { ...f, policyId })) } catch (e) { setErr(errorText(e, t)) } }}>{t('احسب', 'Calculate')}</button>
      {err && <p className="text-xs text-coral">{err}</p>}
      {r && <div className="mt-2 text-sm"><div>{r.ruleText}</div><b>{t('المسترد:', 'Refund:')} {money(r.refund)}</b>{r.penalty > 0 && ` · ${t('غرامة', 'Penalty')} ${money(r.penalty)}`}{r.compensation > 0 && ` · ${t('تعويض', 'Compensation')} ${money(r.compensation)}`}</div>}
    </div>
  )
}

export function AdminPolicies() {
  const { t } = useLang()
  const toast = useToast()
  const st = useFetch('/api/admin/policies')
  const [edit, setEdit] = useState(null)
  const [del, setDel] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const save = async () => {
    setBusy(true); setErr('')
    try {
      const body = { ...edit, rules: edit.rules.map((r) => ({ ...r, minHoursBeforeCheckIn: +r.minHoursBeforeCheckIn || 0, refundPercent: +r.refundPercent || 0, penaltyPercent: +r.penaltyPercent || 0, compensationPercent: +r.compensationPercent || 0 })) }
      if (edit.id) await api.put(`/api/admin/policies/${edit.id}`, body); else await api.post('/api/admin/policies', body)
      toast(t('تم حفظ السياسة', 'Policy saved')); setEdit(null); st.reload()
    } catch (e) { setErr(errorText(e, t)) } finally { setBusy(false) }
  }
  return (
    <div className="max-w-5xl">
      <DashHeader title={t('سياسات الإلغاء', 'Cancellation policies')} subtitle={t('تحدد الإدارة نسب الاسترداد والغرامات والتعويضات؛ تُطبق تلقائياً عند الإلغاء وتُسجل في الحسابات', 'Refunds, penalties and compensation set by the admin; applied automatically and recorded in the ledger')}
        action={<button className="btn-primary" onClick={() => { setErr(''); setEdit({ ...emptyPolicy, rules: [] }) }}><Plus className="size-4" />{t('سياسة جديدة', 'New policy')}</button>} />
      <Section className="mb-4">
        <p className="text-sm leading-7 text-ink/65">
          {t('كيف تعمل: عند الإلغاء تُختار القاعدة ذات أكبر عدد ساعات لا يتجاوز الوقت المتبقي على الوصول. النسب من مبلغ الإيجار. التأمين يُسترد كاملاً عند الإلغاء، والضريبة تُرد بنسبة ما رُد من المبلغ الخاضع لها. إلغاء المنصة = استرداد كامل.',
            'How it works: the rule with the largest hours threshold not exceeding the time left before check-in applies. Percentages are of the stay amount. The deposit is always refunded on cancellation; VAT is refunded proportionally. Platform cancellation = full refund.')}
        </p>
      </Section>
      <Loadable state={st} empty={<EmptyRow text={t('لا توجد سياسات بعد. أنشئ سياسة واجعلها الافتراضية.', 'No policies yet. Create one and make it the default.')} />}>
        {(list) => (
          <div className="grid gap-4 md:grid-cols-2">
            {list.map((p) => (
              <div key={p.id} className="card p-5">
                <div className="flex items-start justify-between gap-2">
                  <div><b>{p.nameAr}</b> <span className="text-sm text-ink/50">{p.nameEn}</span>
                    <div className="mt-1 flex flex-wrap gap-1">{p.isDefault && <Pill tone="blue">{t('الافتراضية', 'Default')}</Pill>}{p.isActive ? <Pill tone="green">{t('مفعلة', 'Active')}</Pill> : <Pill>{t('موقوفة', 'Inactive')}</Pill>}<Pill>{t(`${p.properties} وحدة`, `${p.properties} units`)}</Pill>{p.refundServiceFee && <Pill>{t('ترد رسوم الخدمة', 'Refunds fee')}</Pill>}{p.recommendation > 0 && <Pill tone="green">{t('موصى به', 'Recommended')}</Pill>}{p.recommendation < 0 && <Pill tone="red">{t('غير موصى به', 'Not recommended')}</Pill>}{!p.guestCanCancel && <Pill tone="red">{t('الضيف لا يلغي', 'No guest cancel')}</Pill>}<Pill>{p.deadlineHour != null ? t(`المهلة من ${p.deadlineHour}:00 يوم الدخول`, `Deadline from ${p.deadlineHour}:00 on check-in day`) : t('المهلة من وقت الدخول', 'Deadline from check-in time')}</Pill></div></div>
                  <div className="flex gap-1">
                    <button className="btn-ghost btn-sm" onClick={() => { setErr(''); setEdit(structuredClone(p)) }}><Pencil className="size-4" /></button>
                    <button className="btn-ghost btn-sm text-coral" onClick={() => setDel(p)}><Trash2 className="size-4" /></button>
                  </div>
                </div>
                {p.description && <p className="mt-2 text-sm text-ink/60">{p.description}</p>}
                <ul className="mt-3 space-y-1 text-sm">
                  {p.rules.map((r) => <li key={r.id}>• {r.cancelledBy === 'Guest' ? t('الضيف', 'Guest') : t('المالك', 'Host')} ≥ {r.minHoursBeforeCheckIn}{t('س', 'h')}: {t('استرداد', 'refund')} {r.refundPercent}%{r.penaltyPercent > 0 && `، ${t('غرامة', 'penalty')} ${r.penaltyPercent}%`}{r.compensationPercent > 0 && `، ${t('تعويض', 'comp.')} ${r.compensationPercent}%`}</li>)}
                  {p.rules.length === 0 && <li className="text-ink/45">{t('بدون قواعد', 'No rules')}</li>}
                </ul>
                <div className="mt-3"><Simulator policyId={p.id} /></div>
              </div>
            ))}
          </div>
        )}
      </Loadable>
      <Modal open={!!edit} onClose={() => setEdit(null)} wide title={edit?.id ? t('تعديل السياسة', 'Edit policy') : t('سياسة جديدة', 'New policy')}>
        {edit && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <input className="input" placeholder={t('الاسم بالعربية', 'Arabic name')} value={edit.nameAr} onChange={(e) => setEdit({ ...edit, nameAr: e.target.value })} />
              <input className="input" placeholder={t('الاسم بالإنجليزية', 'English name')} value={edit.nameEn} onChange={(e) => setEdit({ ...edit, nameEn: e.target.value })} />
              <textarea className="input sm:col-span-2" placeholder={t('وصف يظهر للمالك والضيف', 'Description shown to hosts and guests')} value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
            </div>
            <div className="flex flex-wrap gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.target.checked })} />{t('مفعلة', 'Active')}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.isDefault} onChange={(e) => setEdit({ ...edit, isDefault: e.target.checked })} />{t('الافتراضية للوحدات بدون سياسة', 'Default for units without a policy')}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={edit.refundServiceFee} onChange={(e) => setEdit({ ...edit, refundServiceFee: e.target.checked })} />{t('رد رسوم الخدمة بنفس نسبة الاسترداد', 'Refund the service fee at the same rate')}</label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="text-xs text-ink/55">{t('تُحسب المهلة من', 'Deadlines count from')}
                <Select className="input" value={edit.deadlineHour ?? ''} onChange={(e) => setEdit({ ...edit, deadlineHour: e.target.value === '' ? null : +e.target.value })}>
                  <option value="">{t('وقت الدخول للوحدة', 'The unit check-in time')}</option>
                  <option value="12">{t('الساعة 12 ظهرًا يوم الدخول', '12:00 noon on check-in day')}</option>
                </Select>
              </label>
              <label className="text-xs text-ink/55">{t('التوصية للمالك', 'Shown to hosts as')}
                <Select className="input" value={edit.recommendation} onChange={(e) => setEdit({ ...edit, recommendation: +e.target.value })}>
                  <option value="0">{t('بدون', 'Neutral')}</option><option value="1">{t('موصى به', 'Recommended')}</option><option value="-1">{t('غير موصى به', 'Not recommended')}</option>
                </Select>
              </label>
              <label className="text-xs text-ink/55">{t('الترتيب', 'Order')}<input type="number" className="input" value={edit.sortOrder} onChange={(e) => setEdit({ ...edit, sortOrder: +e.target.value || 0 })} /></label>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!edit.guestCanCancel} onChange={(e) => setEdit({ ...edit, guestCanCancel: !e.target.checked })} />{t('صارمة: الضيف لا يستطيع الإلغاء أو تغيير الموعد', 'Strict: the guest can’t cancel or change dates')}</label>
            <RulesTable rules={edit.rules} by="Guest" onChange={(rules) => setEdit({ ...edit, rules })} />
            <RulesTable rules={edit.rules} by="Host" onChange={(rules) => setEdit({ ...edit, rules })} />
            {err && <p className="text-sm text-coral">{err}</p>}
            <button className="btn-primary w-full" disabled={busy || !edit.nameAr.trim()} onClick={save}>{busy && <Spinner className="size-4" />}{t('حفظ', 'Save')}</button>
          </div>
        )}
      </Modal>
      <Confirm open={!!del} onClose={() => setDel(null)} danger title={t('حذف السياسة؟', 'Delete policy?')} text={del?.nameAr}
        onConfirm={async () => { try { await api.del(`/api/admin/policies/${del.id}`); st.reload() } catch (e) { toast(errorText(e, t), 'error') } }} />
    </div>
  )
}
