import { useEffect, useRef, type ComponentType } from 'react'
import { useApp } from './lib/store'
import { useUi } from './lib/ui'
import { joining, link } from './lib/sync'
import { useRoute, type Page } from './lib/router'
import { applyAppearance } from './lib/theme'
import { Wallpaper } from './shell/Wallpaper'
import { Sidebar } from './shell/Sidebar'
import { Toolbar } from './shell/Toolbar'
import { Island } from './shell/Island'
import { TabBar } from './shell/TabBar'
import { Finder } from './shell/Finder'
import { Dialogs } from './dialogs/Dialogs'
import { Tour } from './shell/Tour'
import { Saving } from './shell/Saving'
import { navFor, pageLabel } from './shell/nav'
import Home from './screens/Home'
import Tasks from './screens/Tasks'
import Chat from './screens/Chat'
import Calendar from './screens/Calendar'
import Projects from './screens/Projects'
import Draft from './screens/Draft'
import Insights from './screens/Insights'
import Team from './screens/Team'
import Hr from './screens/Hr'
import Docs from './screens/Docs'
import Requests from './screens/Requests'
import Training from './screens/Training'
import Settings from './screens/Settings'
import Admin from './screens/Admin'
import Login from './screens/Login'
import Setup from './screens/Setup'
import Join from './screens/Join'
import Arrive from './screens/Arrive'
import { NoAccess } from './ui/bits'

// All screens ship in one file: a page change never waits for the network (about 100 KB more on first load)
const SCREENS: Record<Page, ComponentType<{ id?: string }>> = {
  home: Home, tasks: Tasks, requests: Requests, chat: Chat, calendar: Calendar, projects: Projects, draft: Draft, insights: Insights, team: Team, hr: Hr, docs: Docs, training: Training, admin: Admin, preferences: Settings,
}

export function App() {
  const s = useApp()
  const { session, arriving } = useUi()
  const route = useRoute()
  const main = useRef<HTMLElement>(null)
  const first = useRef(true)

  // Somebody can sign in: the system has been set up. With a server it says so; signed out, no people are here.
  const started = link.on ? link.started : s.people.some(p => p.account)
  // Opened with a sign-in link: its page, whoever may be signed in here (re-read at each change of the address)
  const join = joining()

  useEffect(() => applyAppearance(s.settings), [s.settings])

  useEffect(() => {
    const company = s.companies.find(c => c.id === s.company)?.name
    document.title = join ? 'Нууц үг үүсгэх' : session ? `${pageLabel(route.page)} · ${company}` : started ? 'Нэвтрэх' : 'Системийг эхлүүлэх'
  }, [route.page, s.company, s.companies, session, started, join])

  // After the first page, a page change scrolls up and focuses the new title (see usePageEnter)
  useEffect(() => {
    if (first.current) { first.current = false; return }
    document.body.dataset.navigated = '1'
    window.scrollTo(0, 0)
  }, [route.page, route.id])

  if (join) return <Join token={join} />
  if (arriving) return <Arrive proof={arriving.proof} />
  if (!session) return started ? <Login /> : <Setup />
  // A page outside the person's rights says so instead of showing anything
  const Screen = navFor(s).some(n => n.page === route.page) ? SCREENS[route.page] : NoAccess
  return (
    <div className="app">
      <a className="skip" href="#main" onClick={e => { e.preventDefault(); main.current?.focus() }}>Агуулга руу шилжих</a>
      <Wallpaper />
      <Sidebar />
      <Toolbar />
      <Island />
      <main id="main" className="main" ref={main} tabIndex={-1}>
        {/* A page starts afresh for each record. Зурвас stays: changing chats keeps the list where it was. */}
        <Screen key={route.page === 'chat' ? 'chat' : `${route.page}-${route.id ?? ''}`} id={route.id} />
      </main>
      <TabBar />
      <Dialogs />
      <Finder />
      <Tour />
      <Saving />
    </div>
  )
}
