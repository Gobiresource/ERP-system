// Small HR windows: a department, and a position with its headcount
import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { actions, useApp } from '../lib/store'
import { coName, here } from '../lib/company'
import { close, toast } from '../lib/ui'
import { current } from '../lib/hr'
import { accessOf, hrView } from '../lib/access'
import { collator, short } from '../lib/format'
import { Field, FormSheet, fieldAria, type Errors } from '../ui/FormSheet'
import { CompanyField } from '../ui/Company'

export function DeptForm({ id, company }: { id?: string; company?: string }) {
  const s = useApp()
  const hr = hrView(s)
  const d = id ? hr.dept(id) : undefined
  // A new one goes into one of the ХХК whose records the person keeps
  const kept = here(s).filter(c => accessOf(s, s.me, c).hrEdit)
  const [co, setCo] = useState(d?.company ?? company ?? kept[0] ?? s.company)
  const others = hr.departments.filter(x => x.id !== id && x.company === co)
  const [f, setF] = useState({ name: d?.name ?? '', code: d?.code ?? '', head: d?.head ?? '' })
  const staff = d ? hr.employees.filter(e => e.dept === d.id && current(e)).sort((a, b) => collator.compare(a.given, b.given)) : []
  const [errors, setErrors] = useState<Errors>({})
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF({ ...f, [k]: e.target.value })
    if (errors[`df-${k}`]) setErrors(({ [`df-${k}`]: _, ...rest }) => rest)
  }

  const submit = () => {
    const e: Errors = {}
    const name = f.name.trim()
    const code = f.code.trim().toUpperCase()
    if (!name) e['df-name'] = 'Хэлтсийн нэрийг бичнэ үү.'
    else if (others.some(x => x.name === name)) e['df-name'] = 'Ийм нэртэй хэлтэс бүртгэлтэй байна.'
    if (!code) e['df-code'] = 'Товч кодыг бичнэ үү.'
    else if (others.some(x => x.code === code)) e['df-code'] = 'Ийм кодтой хэлтэс бүртгэлтэй байна.'
    setErrors(e)
    if (Object.keys(e).length) return false
    if (d) actions.updateDept(d.id, { name, code, head: f.head || undefined })
    else actions.addDept({ name, code, company: co })
    toast(d ? 'Өөрчлөлт хадгалагдлаа.' : 'Хэлтэс нэмэгдлээ.')
    return true
  }

  return (
    <FormSheet title={d ? 'Хэлтэс засах' : 'Хэлтэс нэмэх'} submit={d ? 'Хадгалах' : 'Нэмэх'} onSubmit={submit} onClose={close} errors={errors}>
      {!d && <CompanyField id="df-company" value={co} among={kept} onChange={id => { setCo(id); setErrors({}) }} wide />}
      <Field id="df-name" label="Нэр" error={errors['df-name']} wide>
        <input {...fieldAria('df-name', errors['df-name'])} value={f.name} onChange={set('name')} data-autofocus />
      </Field>
      <Field id="df-code" label="Товч код" hint="Жагсаалт, тайланд харагдана. Жишээ нь: САН" error={errors['df-code']}>
        <input {...fieldAria('df-code', errors['df-code'], true)} value={f.code} onChange={set('code')} spellCheck={false} style={{ maxWidth: '10ch' }} />
      </Field>
      {staff.length > 0 && (
        <Field id="df-head" label="Хэлтсийн дарга" hint="Ажилтнуудын сарын тайланг хүлээн авч үнэлнэ." optional wide>
          <select id="df-head" aria-describedby="df-head-hint" value={f.head} onChange={set('head')}>
            <option value="">Сонгоогүй</option>
            {staff.map(e => <option key={e.id} value={e.id}>{short(e)}, {hr.position(e.position)?.name}</option>)}
          </select>
        </Field>
      )}
    </FormSheet>
  )
}

export function PositionForm({ id, dept }: { id?: string; dept?: string }) {
  const s = useApp()
  const hr = hrView(s)
  const p = id ? hr.position(id) : undefined
  // A position stays in its ХХК, as the people who hold it do
  const home = p?.company ?? hr.dept(dept ?? '')?.company
  const departments = hr.departments.filter(d => (home ? d.company === home : accessOf(s, s.me, d.company).hrEdit))
  const taken = p ? hr.filled.get(p.id) ?? 0 : 0
  // Someone who left keeps it on their record, so it stays
  const held = !!p && hr.all.some(e => e.position === p.id)
  const [f, setF] = useState({ name: p?.name ?? '', quota: String(p?.quota ?? 1), dept: p?.dept ?? dept ?? departments[0]?.id ?? '' })
  const [errors, setErrors] = useState<Errors>({})
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setF({ ...f, [k]: e.target.value })
    if (errors[`pf-${k}`]) setErrors(({ [`pf-${k}`]: _, ...rest }) => rest)
  }

  const submit = () => {
    const e: Errors = {}
    const name = f.name.trim()
    const quota = f.quota.trim()
    if (!name) e['pf-name'] = 'Албан тушаалын нэрийг бичнэ үү.'
    if (!quota) e['pf-quota'] = 'Орон тоог бичнэ үү.'
    else if (!/^\d{1,3}$/.test(quota)) e['pf-quota'] = 'Орон тоог бүхэл тоогоор бичнэ үү, жишээ нь 2.'
    setErrors(e)
    if (Object.keys(e).length) return false
    if (p) actions.updatePosition(p.id, { name, quota: Number(quota), dept: f.dept })
    else actions.addPosition({ name, quota: Number(quota), dept: f.dept })
    toast(p ? 'Өөрчлөлт хадгалагдлаа.' : 'Албан тушаал нэмэгдлээ.')
    return true
  }

  const remove = () => {
    close()
    toast(`${p!.name} албан тушаал устгагдлаа.`, { undo: actions.removePosition(p!.id) })
  }

  return (
    <FormSheet title={p ? 'Албан тушаал засах' : 'Албан тушаал нэмэх'} submit={p ? 'Хадгалах' : 'Нэмэх'} onSubmit={submit} onClose={close} errors={errors}>
      <Field id="pf-name" label="Нэр" error={errors['pf-name']} wide>
        <input {...fieldAria('pf-name', errors['pf-name'])} value={f.name} onChange={set('name')} data-autofocus />
      </Field>
      <Field id="pf-dept" label="Хэлтэс">
        <select id="pf-dept" value={f.dept} onChange={set('dept')}>
          {departments.map(d => <option key={d.id} value={d.id}>{[d.name, !home && coName(s, d.company)].filter(Boolean).join(', ')}</option>)}
        </select>
      </Field>
      <Field id="pf-quota" label="Орон тоо" error={errors['pf-quota']} hint={p ? `Одоо ${taken} хүн ажиллаж байна` : undefined}>
        <input {...fieldAria('pf-quota', errors['pf-quota'], !!p)} inputMode="numeric" value={f.quota} onChange={set('quota')} style={{ maxWidth: '8ch' }} />
      </Field>
      {p && (
        <div className="field field--wide">
          {!held
            ? <button type="button" className="btn btn--glass btn--sm hf-del" onClick={remove}><Trash2 className="ico" />Албан тушаал устгах</button>
            : <p className="field__hint">{taken ? 'Энэ албан тушаалд ажилтан байгаа тул устгах боломжгүй.' : 'Энэ албан тушаалд ажиллаж байсан ажилтны бүртгэл байгаа тул устгах боломжгүй.'}</p>}
        </div>
      )}
    </FormSheet>
  )
}
