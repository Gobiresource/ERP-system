// A ХХК wherever it is shown or chosen: its logo or coloured mark, whose a row is, one of them to look at, one to put
// something new in. People who work in one ХХК see none of the last three: there is nothing to tell apart.
import { ChevronDown } from 'lucide-react'
import type { Company, Id } from '../lib/types'
import { useApp } from '../lib/store'
import { companiesOf, here } from '../lib/company'
import { companyMark } from '../lib/format'
import { useFileUrl } from '../lib/files'
import { Field, fieldAria } from './FormSheet'
import { Menu, MenuItem, usePopover } from './Popover'

/** The logo, whole and on white in both modes; the ХХК's letters on its colour until it has one, or while it comes */
export function CompanyMark({ company }: { company: Pick<Company, 'name' | 'hue' | 'logo'> }) {
  const logo = useFileUrl(company.logo ?? '')
  return logo
    ? <span className="brand__mark brand__mark--logo" aria-hidden="true"><img src={logo} alt="" draggable={false} /></span>
    : <span className={`brand__mark hue--${company.hue}`} aria-hidden="true">{companyMark(company.name)}</span>
}

/** Whose this row or card is */
export function CompanyTag({ id }: { id: Id }) {
  const s = useApp()
  const c = s.companies.find(x => x.id === id)
  if (!c || here(s).length < 2) return null
  return (
    <span className={`cotag hue--${c.hue}`} title={c.name}>
      <i aria-hidden="true" />
      <span>{c.name}</span>
    </span>
  )
}

/** One ХХК to look at above a list, or all of them (''). `among` leaves out those with nothing for the person here. */
export function CompanyPick({ value, onChange, among, all = true }: { value: Id; onChange: (id: Id) => void; among?: Id[]; all?: boolean }) {
  const s = useApp()
  const pop = usePopover()
  const list = companiesOf(s, among)
  const current = list.find(c => c.id === value)
  if (list.length < 2) return null
  const pick = (id: Id) => { pop.close(); onChange(id) }
  return (
    <>
      <button ref={pop.anchor} type="button" className={`tk-chip cochip${current && all ? ' is-on' : ''}`} aria-haspopup="menu" aria-expanded={pop.open} onClick={pop.toggle}>
        <span className={`tk-hue${current ? ` hue--${current.hue}` : ' tk-hue--all'}`} aria-hidden="true" />
        <span className="tk-chip__label">{current?.name ?? 'Бүх компани'}</span>
        <ChevronDown className="ico caret" />
      </button>
      <Menu state={pop} label="Компаниар шүүх" placement="bottom-start">
        {all && <MenuItem checked={!current} onSelect={() => pick('')}>Бүх компани</MenuItem>}
        {list.map(c => (
          <MenuItem key={c.id} checked={c.id === value} onSelect={() => pick(c.id)}>
            <span className="row"><CompanyMark company={c} />{c.name}</span>
          </MenuItem>
        ))}
      </Menu>
    </>
  )
}

/** «Компани» in a form: the ХХК something new goes into, one of `among` */
export function CompanyField({ id, value, among, onChange, error, wide }: { id: string; value: Id; among: Id[]; onChange: (id: Id) => void; error?: string; wide?: boolean }) {
  const s = useApp()
  if (here(s).length < 2) return null
  return (
    <Field id={id} label="Компани" error={error} wide={wide}>
      <select {...fieldAria(id, error)} value={value} onChange={e => onChange(e.target.value)}>
        {s.companies.filter(c => among.includes(c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </Field>
  )
}
