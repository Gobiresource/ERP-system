// Whose system this is: the person's main ХХК with its logo, at the head of the side menu and, on tablets and phones, of
// the toolbar. Nothing to press: there is no ХХК to switch to, every page shows what the person has in all of theirs.
import { useApp } from '../lib/store'
import { here } from '../lib/company'
import { CompanyMark } from '../ui/Company'

export function Brand({ variant }: { variant: 'brand' | 'pill' }) {
  const s = useApp()
  const main = s.companies.find(c => c.id === s.company)!
  const mine = here(s).map(id => s.companies.find(c => c.id === id)?.name)
  return (
    <div className={variant === 'brand' ? 'brand' : 'company-pill glass'} title={mine.join(', ')}>
      <CompanyMark company={main} />
      {variant === 'brand' ? (
        <span className="brand__text">
          <span className="brand__name">{main.name}</span>
          {mine.length > 1 && <span className="brand__hint">болон {mine.length - 1} компани</span>}
        </span>
      ) : (
        <span>{main.name}</span>
      )}
    </div>
  )
}
