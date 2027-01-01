// All ledger amounts use integer minor units. Positive is money in.
// Plaid secrets and access tokens never enter this ledger.
export type Kind = 'expense' | 'income' | 'transfer' | 'refund'
export type Entry = {
  id: string
  kind: 'income' | 'expense'
  name: string
  category: string
  amount: number
  start: string
  end: string
  frequency: 'once' | 'weekly' | 'biweekly' | 'semimonthly' | 'monthly' | 'quarterly' | 'yearly'
  note: string
  skipped: string[]
}
export type Row = {
  // Match information is derived on read, never a change to the bank amount.
  pairedId?: string
  classification?: 'credit' | 'card' | 'pair' | 'rule' | 'model' | 'deposit' | 'mortgage'
  bankHint?: 'card' | 'deposit' | 'mortgage'
  subscriptionCheck?: 'yes' | 'once' | 'repeat'
  entryId?: string
  id: string
  date: string
  name: string
  amount: number
  account: string
  category: string
  kind: Kind
  pending?: boolean
  note?: string
  reviewed?: boolean
  manual?: boolean
}
export type Account = {
  creditCard?: boolean
  id: string
  name: string
  bank: string
  mask: string
  currency: string
  source: 'Plaid' | 'SimpleFIN' | 'CSV' | 'Demo' | 'Manual'
  item?: string
}
export type Category = { name: string; color: string; icon: string }
export type ChartSpec = {
  id: string
  title: string
  type: 'bar' | 'line' | 'donut'
  group: 'month' | 'category' | 'merchant' | 'day'
  metric: 'spending' | 'income' | 'net'
  months: number
  category: string
  account: string
  merchant?: string
  start?: string
  end?: string
}
export type Rule = { merchant: string; category: string; kind: Kind }
export type Schedule = {
  id: string
  title: string
  report: 'summary' | 'recurring' | 'spending' | 'alerts'
  cadence: 'weekly' | 'monthly' | 'daily'
  day: number
  hour: number
  enabled: boolean
}
export type Report = {
  id: string
  title: string
  start: string
  end: string
  created: string
  lines: string[]
  ids: string[]
}
export type ModelConfig = {
  provider: 'ollama' | 'compatible' | 'openai'
  url: string
  chat: string
  reasoning: string
  categorization: string
  context: number
  temperature: number
  system: string
  mode: 'auto' | 'basic'
  consent: boolean
}
export type Goals =
  | 'overview'
  | 'reduce'
  | 'subscriptions'
  | 'budget'
  | 'alerts'
  | 'save'
  | 'forecast'
  | 'goal'
  | 'debt'
export type Preferences = {
  name: string
  streamer?: boolean
  theme: 'light' | 'dark' | 'system'
  currency: string
  institutionCount: number
  goals: Goals[]
  budgetMethod: string
  budgets: Record<string, number>
  categories: Category[]
  rules: Rule[]
  dismissed: string[]
  recurring: Record<string, 'include' | 'exclude'>
  monthlySavings: number
  savingsGoal: number
  goalName: string
  savedAlready: number
  charts: ChartSpec[]
  schedules: Schedule[]
  syncHours: number
  autoLock: number
  largeCharge: number
  overspend: number
  agent: { read: boolean; configure: boolean; sync: boolean }
}
export type Connection = {
  id: string
  name: string
  synced: string
  error: string
  connected: boolean
  status: string
}
export type MonthCheck = {
  month: string
  at: number
  added: number
  failed: boolean
  warning: string
  accounts: {
    id: string
    first: string
    last: string
    debits: number
    credits: number
    pending: number
    outside: number
    total: number
  }[]
}
export const emptyFeed = () => ({
  connected: false,
  selected: [] as string[],
  synced: 0,
  earliest: 0,
  attempt: 0,
  error: '',
})
export type State = {
  localSubscriptions?: boolean
  entries?: Entry[]
  simplefin: ReturnType<typeof emptyFeed> & { lastCheck?: MonthCheck }
  demo: boolean
  rev: number
  today: string
  preferences: Preferences
  rows: Row[]
  accounts: Account[]
  model: ModelConfig
  hasKey: boolean
  reports: Report[]
  links: Connection[]
  plaid: {
    configured: boolean
    env: 'sandbox' | 'production'
    used: number
    country: 'US' | 'CA'
    pending: boolean
    url?: string
  }
}
export type Ledger = Pick<State, 'entries' | 'preferences' | 'rows' | 'accounts' | 'reports'>
export type Insight = {
  id: string
  type: string
  title: string
  detail: string
  ids: string[]
  action: string
  goal: Goals
}
export type Message = {
  role: 'user' | 'assistant'
  text: string
  ids?: string[]
  month?: string
  source?: string
  calculation?: string
  warning?: string
  chart?: ChartSpec
  action?: { name: string; data: any }
}
export const colors = [
  '#18ae87',
  '#7293fa',
  '#ffa35e',
  '#ad8aee',
  '#f47e98',
  '#32b9ce',
  '#e7b13b',
  '#8396ae',
  '#98bf52',
  '#ca8861',
  '#7389af',
  '#a1a8b1',
]
export const categories: Category[] = [
  ['Housing', 'house'],
  ['Groceries', 'basket'],
  ['Dining', 'fork'],
  ['Shopping', 'bag'],
  ['Transport', 'car'],
  ['Subscriptions', 'repeat'],
  ['Bills & utilities', 'bolt'],
  ['Health', 'heart'],
  ['Travel', 'plane'],
  ['Other', 'tag'],
  ['Income', 'wallet'],
  ['Transfers', 'transfer'],
].map(([name, icon], i) => ({ name, icon, color: colors[i] }))
export const allGoals: Goals[] = [
  'overview',
  'reduce',
  'subscriptions',
  'budget',
  'alerts',
  'save',
  'forecast',
  'goal',
  'debt',
]
export const defaults = (): Preferences => ({
  name: '',
  theme: 'light',
  currency: 'USD',
  institutionCount: 1,
  goals: [...allGoals],
  budgetMethod: 'Automatic',
  budgets: {},
  categories: structuredClone(categories),
  rules: [],
  dismissed: [],
  monthlySavings: 0,
  savingsGoal: 0,
  goalName: 'Emergency fund',
  savedAlready: 0,
  recurring: {},
  charts: [],
  schedules: [],
  syncHours: 24,
  autoLock: 15,
  largeCharge: 50000,
  overspend: 100,
  agent: { read: false, configure: false, sync: false },
})
export const baseModel = (): ModelConfig => ({
  provider: 'ollama',
  url: 'http://127.0.0.1:11434',
  chat: '',
  reasoning: '',
  categorization: '',
  context: 8192,
  temperature: 0.3,
  system: '',
  mode: 'auto',
  consent: false,
})
export const defaultChart = (): ChartSpec => ({
  id: '',
  title: 'Monthly spending',
  type: 'bar',
  group: 'month',
  metric: 'spending',
  months: 6,
  category: '',
  account: '',
})
