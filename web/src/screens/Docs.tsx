// Бичиг хэрэг: a folder for each ХХК with its documents by category (an employee's own, rules, forms, templates), contracts
// and their approval (a contract's Word file at #docs-word-<contract>), and the PDF tool (docs/decisions.md, 2026-10-29).
// Requests to the office for a document moved to «Хүсэлт» (screens/Requests.tsx, 2026-11-01).
import type { ReactNode } from 'react'
import { BookOpenText, Check, ClipboardList, FileCheck, FilePen, FileText, Inbox, Mail, PackageCheck, ScrollText, Send, Stamp, X } from 'lucide-react'
import '../styles/screens/docs.css'
import type { DocKind, DocRequest, ReqStatus } from '../lib/types'
import { DOC_HUE, REQ_STATUS, stepsOf } from '../lib/docs'
import { SubNav } from '../ui/SubNav'
import Folders from './docs/Folders'
import FolderPage from './docs/Folder'
import Contracts, { useContractTodo } from './docs/Contracts'
import ContractPage from './docs/Contract'
import WordPage from './docs/Word'
import Pdf from './docs/Pdf'
import Scans from './docs/Scans'
import { useApp } from '../lib/store'
import { here } from '../lib/company'
import { docView } from '../lib/access'
import { NoAccess } from '../ui/bits'

export default function Docs({ id }: { id?: string }) {
  const s = useApp()
  if (id === 'contracts') return <Contracts />
  if (id === 'scan') return here(s).some(docView(s).edit) ? <Scans /> : <NoAccess />
  if (id?.startsWith('contract-')) return <ContractPage key={id} id={id.slice(9)} />
  if (id?.startsWith('word-')) return <WordPage key={id} id={id.slice(5)} />
  // #docs-pdf, or #docs-pdf-<board>-<card> to edit a PDF that sits on a board
  if (id === 'pdf' || id?.startsWith('pdf-')) return <Pdf from={id.slice(4) || undefined} />
  if (id?.startsWith('folder-')) return <FolderPage key={id} id={id.slice(7)} />
  return <Folders />
}

const TABS = [['', 'Бичиг баримт'], ['contracts', 'Гэрээ'], ['scan', 'Скан оруулах'], ['pdf', 'PDF засах']] as const

/** The section's tabs; Гэрээ counts the contracts waiting for the person, Скан оруулах (the office's) the papers not filed yet */
export function DocsNav({ at }: { at: (typeof TABS)[number][0] }) {
  const s = useApp()
  const n = useContractTodo()
  const scans = s.scans.length
  const keeps = here(s).some(docView(s).edit)
  const tabs = TABS.filter(([key]) => key !== 'scan' || keeps).map(([key, text]) => [key,
    key === 'contracts' && n ? <>{text}<span className="seg__count">{n}<span className="sr-only"> хийх</span></span></>
      : key === 'scan' && scans ? <>{text}<span className="seg__count">{scans}<span className="sr-only"> хавтаслах</span></span></> : text] as const)
  return <SubNav label="Бичиг хэрэг" base="docs" tabs={tabs} at={at} />
}

export const KIND_ICON: Record<DocKind, typeof Stamp> = {
  contract: FilePen, order: Stamp, certificate: FileCheck, rule: BookOpenText, decision: ScrollText, letter: Mail, form: ClipboardList, template: FileText,
}

/** The kind of a document as a coloured tile */
export function DocTile({ kind }: { kind: DocKind }) {
  const Icon = KIND_ICON[kind]
  return <span className={`dtile hue--${DOC_HUE[kind]}`} aria-hidden="true"><Icon className="ico" /></span>
}

const REQ_ICON: Record<ReqStatus, typeof Stamp> = { sent: Send, working: Inbox, ready: PackageCheck, done: Check, declined: X }
/** Where a request to the office stands */
export function ReqPill({ r }: { r: DocRequest }) {
  const Icon = REQ_ICON[r.status]
  return <span className={`rpill rpill--${r.status}`}><Icon className="ico" />{REQ_STATUS[r.status]}</span>
}

/** The way a request goes, in words: what is behind it is ticked, where it is now is its pill, what is ahead is grey */
export function Way({ past, now, next }: { past: string[]; now: ReactNode; next: string[] }) {
  return (
    <ol className="rway">
      {past.map(x => <li key={x}><Check className="ico" />{x}</li>)}
      <li aria-current="step">{now}</li>
      {next.map(x => <li key={x} className="is-next">{x}</li>)}
    </ol>
  )
}
export function DocWay({ r }: { r: DocRequest }) {
  const all = stepsOf(r).map(st => REQ_STATUS[st])
  const at = stepsOf(r).indexOf(r.status)
  return <Way past={all.slice(0, at)} now={<ReqPill r={r} />} next={all.slice(at + 1)} />
}
