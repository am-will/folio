import { Suspense, lazy, useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { exportRows } from '../shared/csv'
import { streamerAccount, streamerRows } from './streamer'
import { createRoot } from 'react-dom/client'
import {
  LayoutGrid,
  ArrowLeftRight,
  Tags,
  ChartPie,
  Repeat2,
  Landmark,
  ChartColumn,
  Settings,
  PanelLeft,
  ChevronsUpDown,
  Lightbulb,
  ArrowUpRight,
  Search,
  Check,
  Plus,
  Clock3,
  Target,
  Menu,
  X,
  FileChartColumn,
  LockKeyhole,
  CircleAlert,
  UserRound,
  Sun,
  Moon,
} from 'lucide-react'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import './style.css'
import './views.css'
import { periods, discoveries, moneys, resolveRows } from '../shared/finance'
import { state, operate as call, lock } from './engine'
import { endSession } from './agent'
import { hasVault } from './vault'
import { Unlock } from './setup'
import { type State, type Preferences, type Message } from '../shared/types'
import { useEscape, useDropdown, AppContext, type UI, type Overlay, type Page } from './context'
import { MonthPicker, IconButton, Brand, Star, cx } from './ui'
import { Overview } from './overview'
import { View, Panel } from './views'
const Chat = lazy(() => import('./chat').then(({ Chat }) => ({ default: Chat })))

const nav = [
  {
    name: 'Workspace',
    items: [
      ['Overview', LayoutGrid],
      ['Transactions', ArrowLeftRight],
      ['Categories', Tags],
      ['Budgets', ChartPie],
      ['Recurring', Repeat2],
      ['Goals', Target],
      ['Accounts', Landmark],
    ],
  },
  {
    name: 'Intelligence',
    items: [
      ['Insights', Lightbulb],
      ['Chart studio', ChartColumn],
      ['Reports', FileChartColumn],
      ['Automations', Clock3],
    ],
  },
] as const
function latestMonth(s: State) {
  const last = s.rows.reduce((latest, r) => (r.date <= s.today && r.date > latest ? r.date : latest), '')
  return (last || s.today).slice(0, 7)
}
function App() {
  const [data, update] = useState<State | null>(null)
  const [locked, setLocked] = useState(false)
  const [failure, setFailure] = useState(false)
  useEffect(() => {
    hasVault()
      .then((found) => (found ? setLocked(true) : update(state())))
      .catch(() => setFailure(true))
  }, [])
  if (data) return <Workspace s={data} update={update} />
  if (locked) return <Unlock enter={update} />
  return (
    <div className="splash">
      <Brand />
      {failure && <p>Folio can’t access browser storage. Open it in a regular Chrome profile.</p>}
    </div>
  )
}
function Workspace({ s, update }: { s: State; update: (s: State) => void }) {
  const p = s.preferences
  const [page, setPage] = useState<Page>('Overview')
  const [month, setMonth] = useState(() => latestMonth(s))
  const [collapsed, collapse] = useState(false),
    [mobile, setMobile] = useState(false)
  const [busy, setBusy] = useState(false)
  const [overlays, setOverlays] = useState<Overlay[]>([])
  const [chat, setChat] = useState<{ q: string; send: boolean } | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [notice, setNotice] = useState({ text: '', bad: false })
  const profile = useDropdown()
  const main = useRef<HTMLDivElement>(null)
  const refresh = useRef(0)
  const actualRows = useMemo(() => resolveRows(s.rows, p, s.accounts), [s])
  const rows = useMemo(
    () => (p.streamer ? streamerRows(actualRows, s.accounts) : actualRows),
    [p.streamer, actualRows, s.accounts],
  )
  const period = useMemo(() => periods(rows, month, s.today), [rows, month, s.today])
  const insights = useMemo(() => discoveries({ ...s, rows }, month, s.today), [s, month, rows])
  const overlay = overlays.at(-1)
  const toast = useCallback((text: string, bad = false) => {
    setNotice({ text, bad })
    window.clearTimeout(refresh.current)
    refresh.current = window.setTimeout(() => setNotice({ text: '', bad: false }), bad ? 6500 : 3000)
  }, [])
  const open = useCallback((o: Overlay) => {
    setOverlays((current) => [...current, o])
    setMobile(false)
    profile.set(false)
  }, [])
  const close = useCallback(() => setOverlays((current) => current.slice(0, -1)), [])
  const go = (next: Page) => {
    setOverlays([])
    setPage(next)
    setMobile(false)
    profile.set(false)
    setChat(null)
    if (main.current) main.current.scrollTop = 0
  }
  const ask = (q = '', send = false) => {
    setOverlays([])
    setChat({ q, send })
    setMobile(false)
  }
  const run = async (name: string, data: any = {}) => {
    return await call(name, { demo: s.demo, rev: s.rev, ...data })
  }
  const act = async (name: string, data: any = {}, success?: string) => {
    if (busy) return null
    setBusy(true)
    try {
      const res = await run(name, data)
      if (res.state) update(res.state)
      if (name === 'switch') {
        endSession()
        setMessages([])
        setMonth(latestMonth(res.state))
        go('Overview')
      }
      if (name === 'disableModel' || name === 'model') setMessages([])
      if (success) toast(success)
      return res
    } catch (e: any) {
      toast(e.message, true)
      if (e.message.includes('refresh'))
        call('state')
          .then(update)
          .catch(() => {})
      return null
    } finally {
      setBusy(false)
    }
  }
  const [scanStatus, setScanStatus] = useState('')
  useEffect(() => {
    if (!s.localSubscriptions) {
      setScanStatus('')
      return
    }
    if (busy || s.demo || overlay) return
    const controller = new AbortController()
    let timer = window.setTimeout(scan, 900)
    async function scan() {
      try {
        const result = await call('scanSubscriptions', { rev: s.rev, signal: controller.signal })
        if (controller.signal.aborted) return
        setScanStatus(result.state ? 'Checking merchants…' : 'Up to date')
        if (result.state) update(result.state)
      } catch {
        if (controller.signal.aborted) return
        setScanStatus('Local model unavailable or returned an invalid result. Retrying later.')
        timer = window.setTimeout(scan, 300000)
      }
    }
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [s, busy, overlay])
  const save = async (patch: Partial<Preferences>, message?: string) =>
    !!(await act('preferences', { patch }, message))
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const change = () =>
      (document.documentElement.dataset.theme =
        p.theme === 'system' ? (mq.matches ? 'dark' : 'light') : p.theme)
    change()
    mq.addEventListener('change', change)
    document.title = page + ' · Folio'
    return () => mq.removeEventListener('change', change)
  }, [p.theme, page])
  useEffect(() => {
    if (busy) return
    let live = true
    const check = () =>
      call('version')
        .then((d) => {
          if (live && d.rev !== s.rev)
            call('state')
              .then((newState) => {
                if (live) update(newState)
              })
              .catch(() => {})
        })
        .catch(() => {})
    const timer = setInterval(check, 4000)
    const tick = () =>
      call('tick')
        .then((d) => {
          if (live && d.state) update(d.state)
        })
        .catch(() => {})
    const task = setInterval(tick, 60000)
    const first = setTimeout(tick, 2000)
    window.addEventListener('focus', check)
    return () => {
      live = false
      clearInterval(timer)
      clearInterval(task)
      clearTimeout(first)
      window.removeEventListener('focus', check)
    }
  }, [s.rev, busy])
  useEffect(() => {
    if (s.demo) return
    const peer = new BroadcastChannel('folio-session')
    peer.onmessage = () => {
      endSession()
      lock()
    }
    peer.postMessage('active')
    return () => peer.close()
  }, [s.demo])
  useEffect(() => {
    if (s.demo || !p.autoLock) return
    const timeout = p.autoLock * 60000
    let last = Date.now(),
      id: number
    const check = () => {
      const wait = timeout - (Date.now() - last)
      if (wait <= 0) {
        endSession()
        lock()
        return
      }
      window.clearTimeout(id)
      id = window.setTimeout(check, wait)
    }
    const active = (e: Event) => {
      if (!e.isTrusted) return
      if (Date.now() - last >= timeout) check()
      else last = Date.now()
    }
    const events = ['pointerdown', 'keydown', 'wheel', 'pointermove']
    for (const event of events) window.addEventListener(event, active, { passive: true })
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    check()
    return () => {
      window.clearTimeout(id)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      for (const event of events) window.removeEventListener(event, active)
    }
  }, [s.demo, p.autoLock])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        open({ type: 'search' })
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') {
        e.preventDefault()
        ask()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  useEscape(() => (overlay ? close() : chat ? setChat(null) : setMobile(false)))
  useEffect(() => {
    const panel = document.querySelector<HTMLElement>('.backdrop .sheet, .backdrop .onboarding')
    if (!panel) return
    const prev = document.activeElement as HTMLElement | null
    const nodes = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea, a[href], [tabindex="0"]',
        ),
      ).filter((el) => el.getClientRects().length)
    if (!panel.contains(document.activeElement)) {
      panel.tabIndex = -1
      panel.focus()
    }
    const fn = (e: KeyboardEvent) => {
      const list = nodes()
      if (e.key !== 'Tab' || !list.length) return
      if (e.shiftKey && (document.activeElement === list[0] || document.activeElement === panel)) {
        e.preventDefault()
        list.at(-1)?.focus()
      } else if (!e.shiftKey && document.activeElement === list.at(-1)) {
        e.preventDefault()
        list[0].focus()
      }
    }
    document.addEventListener('keydown', fn)
    return () => {
      document.removeEventListener('keydown', fn)
      prev?.focus({ preventScroll: true })
    }
  }, [overlay])
  const ctx: UI = {
    scanStatus,
    s: p.streamer ? { ...s, accounts: s.accounts.map(streamerAccount), rows } : s,
    exportData: (list) => {
      const records = new Map(actualRows.map((r) => [r.id, r]))
      return exportRows(
        list.map((r) => records.get(r.id) || r),
        s,
      )
    },
    p,
    rows,
    month,
    setMonth,
    page,
    go,
    period,
    insights,
    open,
    close,
    ask,
    toast,
    money: moneys(p.currency),
    save,
    act,
    run,
    busy,
    authorized: true,
  }
  const showDate = !['Settings', 'Accounts', 'Automations', 'Goals'].includes(page)
  return (
    <AppContext.Provider value={ctx}>
      <div className={cx('shell', collapsed && 'collapsed', mobile && 'mobile-open', chat && 'chat-open')}>
        {mobile && (
          <button className="mobile-screen" aria-label="Dismiss menu" onClick={() => setMobile(false)} />
        )}
        <aside className="sidebar" aria-label="Main navigation">
          <div className="logo-bar">
            <button onClick={() => go('Overview')} aria-label="Folio home">
              <Brand />
            </button>
            <IconButton
              icon={PanelLeft}
              label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              onClick={() => collapse(!collapsed)}
              className="collapse-btn"
            />
            <IconButton
              icon={X}
              label="Close menu"
              onClick={() => setMobile(false)}
              className="mobile-only"
            />
          </div>
          <div className="nav-scroll">
            {nav.map((group) => (
              <nav key={group.name} aria-label={group.name}>
                <span className="nav-heading">{group.name}</span>
                {group.items.map(([title, Icon]) => (
                  <button
                    key={title}
                    aria-label={title}
                    title={title}
                    aria-current={page === title ? 'page' : undefined}
                    className={cx('nav-item', page === title && 'active')}
                    onClick={() => go(title)}
                  >
                    <Icon size={18} />
                    <span>{title}</span>
                    {title === 'Insights' && insights.length > 0 && <em>{insights.length}</em>}
                  </button>
                ))}
              </nav>
            ))}
          </div>
          <div className="nav-foot">
            {s.demo && (
              <button className="setup-card" onClick={() => open({ type: 'setup' })}>
                <span className="setup-icon">
                  <Plus size={17} />
                </span>
                <span>Set up Folio</span>
                <ArrowUpRight size={15} />
              </button>
            )}
            <button
              aria-label="Settings"
              title="Settings"
              onClick={() => go('Settings')}
              className={cx('nav-item', page === 'Settings' && 'active')}
            >
              <Settings size={18} />
              <span>Settings</span>
            </button>
            <div className="relative" ref={profile.ref}>
              <button aria-label="Switch workspace" className="profile" onClick={profile.toggle}>
                <span className="avatar">
                  {s.demo ? '' : p.name ? p.name[0].toUpperCase() : <UserRound size={17} />}
                </span>
                <span>
                  <b>{s.demo ? 'Demo profile' : p.name || 'My workspace'}</b>
                  <small>{p.streamer ? 'Streamer mode' : s.demo ? 'Sample data' : 'Personal'}</small>
                </span>
                <ChevronsUpDown size={15} />
              </button>
              {profile.show && (
                <div className="menu profile-menu">
                  {!s.demo && (
                    <button className="menuitem" onClick={lock}>
                      Lock workspace <LockKeyhole size={16} />
                    </button>
                  )}
                  <button
                    className="menuitem"
                    onClick={() => {
                      profile.set(false)
                      if (!s.demo) act('switch', { target: 'demo' })
                    }}
                  >
                    Demo workspace {s.demo && <Check size={16} />}
                  </button>
                  <button
                    className="menuitem"
                    onClick={() => {
                      profile.set(false)
                      if (s.demo) open({ type: 'setup' })
                    }}
                  >
                    Personal workspace {!s.demo && <Check size={16} />}
                  </button>
                  <button
                    className="menuitem"
                    onClick={() => {
                      profile.set(false)
                      save({ theme: p.theme === 'dark' ? 'light' : 'dark' })
                    }}
                  >
                    {p.theme === 'dark' ? 'Light' : 'Dark'} appearance{' '}
                    {p.theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>
        <main ref={main}>
          <div className="content">
            <header className="toolbar">
              <div className="row">
                <IconButton
                  icon={Menu}
                  label="Menu"
                  className="mobile-only"
                  onClick={() => setMobile(true)}
                />
                <h1>{page}</h1>
              </div>
              <div className="toolbar-actions">
                <button
                  className="search-button"
                  title="Search (⌘K)"
                  aria-label="Search"
                  onClick={() => open({ type: 'search' })}
                >
                  <Search size={18} />
                  <kbd>⌘ K</kbd>
                </button>
                {showDate && <MonthPicker />}
                <button className="btn ask-btn" onClick={() => ask()} title="Ask Folio (⌘J)">
                  <Star size={17} />
                  Ask Folio
                </button>
              </div>
            </header>
            <div key={page} className="page">
              {page === 'Overview' ? <Overview /> : <View page={page} />}
            </div>
          </div>
        </main>
        {chat && (
          <Suspense fallback={<aside className="chat" aria-label="Opening chat" />}>
            <Chat
              key={s.model.url + s.model.chat}
              initial={chat}
              messages={messages}
              setMessages={setMessages}
              hide={() => setChat(null)}
            />
          </Suspense>
        )}
        {overlay && (
          <div
            className="backdrop"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) close()
            }}
          >
            <Panel key={overlays.length} overlay={overlay} />
          </div>
        )}
        {notice.text && (
          <div className={cx('toast', notice.bad && 'error')} role="status">
            {notice.bad ? <CircleAlert size={18} /> : <Check size={17} />}
            {notice.text}
            <IconButton
              icon={X}
              size={15}
              label="Dismiss"
              onClick={() => setNotice({ text: '', bad: false })}
            />
          </div>
        )}
      </div>
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
