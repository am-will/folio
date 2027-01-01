import { createContext, useContext, useEffect, useRef, useState } from 'react'
import type { Row, Preferences, State, Insight, ChartSpec } from '../shared/types'
import { periods, moneys, discoveries } from '../shared/finance'
export type Page =
  | 'Overview'
  | 'Transactions'
  | 'Categories'
  | 'Budgets'
  | 'Recurring'
  | 'Accounts'
  | 'Insights'
  | 'Reports'
  | 'Chart studio'
  | 'Settings'
  | 'Goals'
  | 'Automations'
export type Overlay =
  | { type: 'compare'; account: string }
  | { type: 'transactions'; rows: Row[]; title: string }
  | { type: 'row'; id: string }
  | { type: 'entry'; id?: string; repeat?: boolean; day?: string }
  | { type: 'insight'; insight: Insight }
  | { type: 'chart'; chart?: ChartSpec }
  | { type: 'connect'; link?: string }
  | {
      type:
        | 'setup'
        | 'csv'
        | 'simplefin'
        | 'search'
        | 'category'
        | 'budget'
        | 'report'
        | 'schedule'
        | 'goal'
        | 'rules'
        | 'model'
        | 'permissions'
    }
export type UI = {
  exportData: (rows: Row[]) => string
  scanStatus: string
  s: State
  p: Preferences
  rows: Row[]
  period: ReturnType<typeof periods>
  insights: ReturnType<typeof discoveries>
  page: Page
  month: string
  setMonth: (value: string) => void
  go: (value: Page) => void
  open: (panel: Overlay) => void
  close: () => void
  ask: (text?: string, send?: boolean) => void
  toast: (text: string, bad?: boolean) => void
  money: ReturnType<typeof moneys>
  save: (changes: Partial<Preferences>, success?: string) => Promise<boolean>
  act: (name: string, data?: any, success?: string) => Promise<any>
  run: (name: string, data?: any) => Promise<any>
  busy: boolean
  authorized: boolean
}
export const AppContext = createContext<UI>(null!)
export const useApp = () => useContext(AppContext)
export function useEscape(onClose: () => void, active = true) {
  const ref = useRef(onClose)
  ref.current = onClose
  useEffect(() => {
    if (!active) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault()
        ref.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active])
}
export function useDropdown() {
  const [show, set] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!show) return
    const fn = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) set(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        set(false)
        e.preventDefault()
      }
    }
    document.addEventListener('pointerdown', fn)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', fn)
      document.removeEventListener('keydown', key)
    }
  }, [show])
  return { ref, show, set, toggle: () => set(!show) }
}
