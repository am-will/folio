import {
  useEffect,
  useState,
  useId,
  isValidElement,
  cloneElement,
  type ReactNode,
  type CSSProperties,
} from 'react'
import {
  ArrowLeftRight,
  Banknote,
  Bolt,
  CalendarDays,
  Repeat2,
  CarFront,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CirclePlay,
  CreditCard,
  HeartPulse,
  House,
  Landmark,
  Layers3,
  LoaderCircle,
  Plane,
  Search,
  ShoppingBag,
  ShoppingBasket,
  Tag,
  Utensils,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react'
import {
  siSpotify,
  siNetflix,
  siApple,
  siStarbucks,
  siNike,
  siAirbnb,
  siTarget,
  siDoordash,
  siFigma,
  siUber,
  siShell,
  siChase,
  siAmericanexpress,
  siLyft,
  siNotion,
  siVerizon,
  siUbereats,
} from 'simple-icons'
import { fmt, monthName, pad, clean, plus } from '../shared/finance'
import type { Row } from '../shared/types'
import { useApp, useDropdown } from './context'

export const cx = (...names: any[]) => names.filter(Boolean).join(' ')
export function Star({ size = 19 }: { size?: number }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill="currentColor">
      <path d="M10.1 3.8q.5-1.25 1 0c1.2 5.9 2.9 7.4 8 8.6q1.4.4 0 1c-5.1 1.1-6.8 2.7-8 8.3q-.5 1.3-1 0c-1.2-5.6-2.9-7.2-8.1-8.3q-1.45-.55 0-1c5.2-1.2 6.9-2.7 8.1-8.6Z" />
      <path d="M18.8.6c.8 3.2 1.3 3.9 4.2 4.5q.6.25 0 .55c-2.9.7-3.4 1.3-4.2 4.4q-.25.5-.5 0c-.8-3.1-1.3-3.7-4.1-4.4q-.7-.3 0-.55C17 4.5 17.5 3.8 18.3.6q.25-.6.5 0Z" />
    </svg>
  )
}
export function Brand() {
  return (
    <span className="brand">
      <img src="/folio.svg" alt="" />
      Folio
    </span>
  )
}
export function IconButton({
  icon: Icon,
  label,
  onClick,
  className,
  disabled = false,
  size = 18,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  className?: string
  disabled?: boolean
  size?: number
}) {
  return (
    <button
      type="button"
      className={cx('icon', className)}
      disabled={disabled}
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon size={size} />
    </button>
  )
}
export const categoryIcons: Record<string, LucideIcon> = {
  house: House,
  basket: ShoppingBasket,
  fork: Utensils,
  bag: ShoppingBag,
  car: CarFront,
  play: CirclePlay,
  bolt: Bolt,
  heart: HeartPulse,
  plane: Plane,
  tag: Tag,
  wallet: Wallet,
  transfer: ArrowLeftRight,
  card: CreditCard,
  bank: Landmark,
  money: Banknote,
  repeat: Repeat2,
}
export function CategoryBadge({
  name,
  big = false,
  chip = false,
}: {
  name: string
  big?: boolean
  chip?: boolean
}) {
  const { p } = useApp()
  const cat = p.categories.find((c) => c.name === name)
  const Icon = categoryIcons[cat?.icon || 'tag'] || Tag
  return (
    <span
      className={cx('cat', big && 'big', chip && 'chip')}
      style={{ '--cat': cat?.color || '#8396ae' } as CSSProperties}
    >
      <Icon size={chip ? 13 : big ? 20 : 16} />
      {chip && name}
    </span>
  )
}
const marks: Record<string, [typeof siSpotify, string, string?, number?]> = {
  spotify: [siSpotify, '#121413', '#20dc6c', 23],
  netflix: [siNetflix, '#131314', '#e50914', 20],
  apple: [siApple, '#191919'],
  starbucks: [siStarbucks, '#00754a', 'white', 26],
  nike: [siNike, '#111', 'white', 24],
  airbnb: [siAirbnb, '#fc5465'],
  target: [siTarget, '#e20c22', 'white', 22],
  doordash: [siDoordash, '#fb421e'],
  figma: [siFigma, '#191919'],
  uber: [siUber, '#101010', 'white', 27],
  shell: [siShell, '#ffda39', '#d32d18', 24],
  chase: [siChase, '#146cca'],
  'american express': [siAmericanexpress, '#0676d8', 'white', 24],
  lyft: [siLyft, '#ed1a9d'],
  notion: [siNotion, '#111'],
  verizon: [siVerizon, '#e00'],
  'uber eats': [siUbereats, '#111', '#20cc7d', 24],
}
export function Merchant({ name, category }: { name: string; category?: string }) {
  const key = clean(name)
  const logo = Object.hasOwn(marks, key) ? marks[key] : key.startsWith('apple ') ? marks.apple : null
  if (logo) {
    const [icon, bg, color = 'white', size = 19] = logo
    return (
      <span className="merchant" style={{ background: bg, color }}>
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
          <path d={icon.path} />
        </svg>
      </span>
    )
  }
  if (key === 'whole foods')
    return (
      <span className="merchant whole">
        WHOLE
        <br />
        FOODS
      </span>
    )
  if (key === 'amazon') return <span className="merchant amazon">a</span>
  if (category) return <CategoryBadge name={category} big />
  return (
    <span className="merchant">
      <Landmark size={18} />
    </span>
  )
}
export function MonthPicker() {
  const { s, month, setMonth } = useApp(),
    menu = useDropdown()
  const [year, setYear] = useState(+month.slice(0, 4))
  const latest = s.today.slice(0, 7)
  useEffect(() => setYear(+month.slice(0, 4)), [month, menu.show])
  return (
    <div className="relative" ref={menu.ref}>
      <button className="btn date" aria-expanded={menu.show} onClick={menu.toggle}>
        <CalendarDays size={16} />
        {monthName(month)}
        <ChevronDown size={14} />
      </button>
      {menu.show && (
        <div className="menu months">
          <div className="between">
            <IconButton icon={ChevronLeft} label="Previous year" onClick={() => setYear(year - 1)} />
            <b>{year}</b>
            <IconButton
              icon={ChevronRight}
              label="Next year"
              disabled={year >= +latest.slice(0, 4)}
              onClick={() => setYear(year + 1)}
            />
          </div>
          <div className="month-grid">
            {Array.from({ length: 12 }, (_, i) => {
              const value = year + '-' + pad(i + 1)
              return (
                <button
                  key={i}
                  disabled={value > latest}
                  className={cx(month === value && 'picked')}
                  onClick={() => {
                    setMonth(value)
                    menu.set(false)
                  }}
                >
                  {fmt(value, { month: 'short' })}
                </button>
              )
            })}
          </div>
          <button
            className="menuitem center"
            onClick={() => {
              setMonth(latest)
              menu.set(false)
            }}
          >
            This month
          </button>
        </div>
      )}
    </div>
  )
}
export function Empty({
  icon: Icon = Layers3,
  title,
  body,
  children,
}: {
  icon?: LucideIcon
  title: string
  body?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <span>
        <Icon size={23} />
      </span>
      <h3>{title}</h3>
      {body && <p>{body}</p>}
      {children}
    </div>
  )
}
export function Section({
  title,
  children,
  action,
  className,
}: {
  title: ReactNode
  children: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <section className={cx('card', className)}>
      <div className="between section-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
export function LinkBtn({ onClick, children = 'View all' }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button className="link" onClick={onClick}>
      {children}
      <ChevronRight size={14} />
    </button>
  )
}
export function Table({
  rows,
  compact = false,
  limit = 50,
  select,
}: {
  rows: Row[]
  compact?: boolean
  limit?: number
  select?: (r: Row) => void
}) {
  const { money, s, open } = useApp()
  const [count, setCount] = useState(limit)
  if (!rows.length)
    return <Empty icon={Search} title="No transactions" body="Try another date range or filter." />
  return (
    <div className={cx('transactions', compact ? 'compact' : 'full')}>
      {!compact && (
        <div className="tr table-labels">
          <span>Merchant</span>
          <span>Category</span>
          <span>Account</span>
          <span>Date</span>
          <span>Amount</span>
        </div>
      )}
      {rows.slice(0, count).map((r) => {
        const account = s.accounts.find((a) => a.id === r.account)
        const date =
          r.date === s.today
            ? 'Today'
            : r.date === plus(s.today, -1)
              ? 'Yesterday'
              : fmt(r.date, {
                  month: 'short',
                  day: 'numeric',
                  year: r.date.slice(0, 4) !== s.today.slice(0, 4) ? '2-digit' : undefined,
                })
        return (
          <button
            key={r.id}
            className="tr"
            onClick={() => (select ? select(r) : open({ type: 'row', id: r.id }))}
          >
            <span className="merchant-cell">
              <Merchant name={r.name} category={r.category} />
              <span className="truncate">
                <b>{r.name}</b>
                {r.pending && <small>Pending</small>}
                {r.pairedId && <small>Matched transfer</small>}
                {r.kind === 'refund' && (
                  <small>{r.classification === 'credit' ? 'Card credit' : 'Refund'}</small>
                )}
                <span className="mobile-only">
                  {r.category} · {date}
                </span>
              </span>
            </span>
            <span className="category-cell">
              <CategoryBadge chip name={r.category} />
            </span>
            {!compact && (
              <span className="account-cell truncate">
                {account?.name} {account?.mask && '•• ' + account.mask}
              </span>
            )}
            <span className="date-cell">{date}</span>
            <strong
              className={cx('amount', r.kind === 'transfer' ? 'muted' : r.kind === 'income' && 'green')}
            >
              {r.amount > 0 ? '+' : ''}
              {money(r.amount)}
            </strong>
          </button>
        )
      })}
      {rows.length > count && (
        <button className="link center more" onClick={() => setCount(count + limit)}>
          Show more · {rows.length - count} remaining <ChevronDown size={14} />
        </button>
      )}
    </div>
  )
}
export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: [T, ReactNode][]
  value: T
  onChange: (val: T) => void
}) {
  return (
    <div className="segmented">
      {options.map(([v, label]) => (
        <button
          type="button"
          key={v}
          title={typeof label === 'string' ? label : v}
          aria-label={typeof label === 'string' ? label : v}
          aria-pressed={v === value}
          className={cx(v === value && 'selected')}
          onClick={() => onChange(v)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
export function Switch({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (val: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="switch">
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  )
}
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  const id = useId()
  const control =
    isValidElement<Record<string, unknown>>(children) &&
    ['input', 'textarea', 'select'].includes(String(children.type))
  return (
    <div className="field">
      {control ? (
        <>
          <label htmlFor={id}>{label}</label>
          {cloneElement(children, { id, 'aria-describedby': hint ? id + '-hint' : undefined })}
        </>
      ) : (
        <>
          <span>{label}</span>
          {children}
        </>
      )}
      {hint && <small id={id + '-hint'}>{hint}</small>}
    </div>
  )
}
export function Dollars({
  label,
  value,
  set,
  hint,
}: {
  label: string
  value: number
  set: (n: number) => void
  hint?: string
}) {
  return (
    <Field label={label} hint={hint}>
      <input
        type="number"
        min="0"
        step="0.01"
        placeholder="0.00"
        value={value ? value / 100 : ''}
        onChange={(e) => set(Math.round(Number(e.target.value) * 100))}
      />
    </Field>
  )
}
export function Submit({ children, disabled = false }: { children: ReactNode; disabled?: boolean }) {
  const { busy } = useApp()
  return (
    <button className="btn primary" type="submit" disabled={busy || disabled}>
      {busy && <LoaderCircle className="spin" size={16} />}
      {children}
    </button>
  )
}
export function Sheet({
  title,
  children,
  back,
  onClose,
  wide = false,
  footer,
}: {
  title: string
  children: ReactNode
  back?: () => void
  onClose?: () => void
  wide?: boolean
  footer?: ReactNode
}) {
  const { close } = useApp()
  return (
    <div className={cx('sheet', wide && 'wide')} role="dialog" aria-modal="true" aria-label={title}>
      <div className="sheet-header">
        {back && <IconButton icon={ChevronLeft} label="Back" onClick={back} />}
        <h2>{title}</h2>
        <IconButton icon={X} label="Close" className="circle" onClick={onClose || close} />
      </div>
      <div className="sheet-body">{children}</div>
      {footer && <div className="sheet-footer">{footer}</div>}
    </div>
  )
}
export function download(name: string, content: string | Blob, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
