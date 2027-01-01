// Top toolbar: search, create, light/dark, notifications (and the company + personal menu on small screens).
import { useEffect, useLayoutEffect, useRef } from 'react'
import { Bell, CalendarPlus, FolderPlus, MessageSquarePlus, Moon, Plus, Search, SquareCheck, Sun } from 'lucide-react'
import { actions, scoped, useApp } from '../lib/store'
import { focus, getUi, open, setFinder, setIslandOpen, useUi } from '../lib/ui'
import { useRoute } from '../lib/router'
import { useMode } from '../lib/theme'
import { ago } from '../lib/format'
import { Empty } from '../ui/bits'
import { Menu, MenuItem, Popover, usePopover } from '../ui/Popover'
import { NOTE_ICON, inFront, openNotice, subjectOf } from '../ui/notices'
import { Brand } from './Brand'
import { AccountMenu, setTheme } from './AccountMenu'

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl'

export function Toolbar() {
  const tools = useRef<HTMLDivElement>(null)

  // The wide layout keeps the page title clear of the toolbar (--tools-w in styles/shell.css)
  useLayoutEffect(() => {
    const el = tools.current!
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--tools-w', `${el.offsetWidth}px`))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  return (
    <div className="toolbar">
      <div className="toolbar__company">
        <Brand variant="pill" />
      </div>
      <div className="toolbar__tools glass" ref={tools}>
        <button type="button" className="search-pill" onClick={() => setFinder(true)} aria-label="Хайх" aria-keyshortcuts="Control+K Meta+K /">
          <Search className="ico" />
          <span>Хайх</span>
          <kbd>{modKey} K</kbd>
        </button>
        <CreateMenu />
        <ThemeButton />
        <Notifications />
        <AccountMenu variant="toolbar" />
      </div>
    </div>
  )
}

function CreateMenu() {
  const s = useApp()
  const pop = usePopover()
  const minutes = s.settings.focus.work
  const pick = (fn: () => void) => () => { pop.close(); fn() }
  // A running session opens instead of starting over, as F does (src/shell/hotkeys.ts)
  const startFocus = () => (getUi().focus.status === 'idle' ? focus.start(minutes) : setIslandOpen(true))

  // N opens this menu (src/shell/hotkeys.ts)
  useEffect(() => {
    const onOpen = () => pop.toggle()
    addEventListener('erp:create', onOpen)
    return () => removeEventListener('erp:create', onOpen)
  }, [pop.toggle])

  return (
    <>
      <button ref={pop.anchor} type="button" className="tbtn" aria-label="Үүсгэх" aria-haspopup="menu" aria-expanded={pop.open} aria-keyshortcuts="N" onClick={pop.toggle}>
        <Plus className="ico" />
      </button>
      <Menu state={pop} label="Үүсгэх">
        <MenuItem icon={<SquareCheck className="ico" />} onSelect={pick(() => open({ kind: 'newTask' }))}>Шинэ ажил</MenuItem>
        <MenuItem icon={<CalendarPlus className="ico" />} onSelect={pick(() => open({ kind: 'newEvent' }))}>Шинэ тов</MenuItem>
        <MenuItem icon={<FolderPlus className="ico" />} onSelect={pick(() => open({ kind: 'newProject' }))}>Шинэ төсөл</MenuItem>
        <MenuItem icon={<MessageSquarePlus className="ico" />} onSelect={pick(() => open({ kind: 'newChat' }))}>Шинэ зурвас</MenuItem>
        <hr />
        <MenuItem icon={<Moon className="ico" />} onSelect={pick(startFocus)}>{minutes} минут төвлөрөх</MenuItem>
      </Menu>
    </>
  )
}

function ThemeButton() {
  const mode = useMode()
  const next = mode === 'dark' ? 'light' : 'dark'
  return (
    <button type="button" className="tbtn tbtn--theme" aria-label={next === 'dark' ? 'Бараан горим' : 'Цайвар горим'} onClick={() => setTheme(next)}>
      {mode === 'dark' ? <Sun className="ico" /> : <Moon className="ico" />}
    </button>
  )
}

function Notifications() {
  const s = useApp()
  const { notices } = scoped(s)
  const { dialog, focus } = useUi()
  const front = inFront(dialog, useRoute())
  const pop = usePopover()
  const unread = notices.filter(n => !n.read)
  // The newest: nobody reads further down than this
  const list = [...notices].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50)
  // What is open on the screen, whichever way the person came to it, needs no telling any more
  const met = unread.filter(n => front.includes(subjectOf(n))).map(n => n.id).join(' ')
  useEffect(() => { if (met) actions.markRead(...met.split(' ')) }, [met])
  // While the focus timer runs the bell keeps quiet, as its start says (lib/ui.ts focus.start)
  const told = unread.length > 0 && focus.status !== 'running'

  return (
    <>
      <button ref={pop.anchor} type="button" className="tbtn" aria-haspopup="dialog" aria-expanded={pop.open} onClick={pop.toggle}
        aria-label={told ? `Мэдэгдэл, ${unread.length} уншаагүй` : 'Мэдэгдэл'}>
        <Bell className="ico" />
        {told && <span className="badge-dot" aria-hidden="true" />}
      </button>
      <Popover state={pop} label="Мэдэгдэл" role="dialog" className="pop--wide">
        <div className="pop__head">
          <h2 className="pop__title">Мэдэгдэл</h2>
          {unread.length > 0 && <button type="button" className="btn btn--ghost btn--sm" onClick={actions.markAllRead}>Бүгдийг уншсанд тооцох</button>}
        </div>
        {list.length === 0 && <Empty title="Мэдэгдэл алга" text="Шинэ зүйл гарахад энд харагдана." />}
        {list.map(n => {
          const Icon = NOTE_ICON[n.kind]
          return (
            <button key={n.id} type="button" className={`pop__row${n.read ? '' : ' is-unread'}`}
              onClick={() => { pop.close(); openNotice(n) }}>
              <span className="lead"><Icon className="ico" /></span>
              <span>
                <b>{n.text}</b>
                <small>{!n.read && <span className="sr-only">Уншаагүй. </span>}{ago(n.at)}</small>
              </span>
            </button>
          )
        })}
      </Popover>
    </>
  )
}
