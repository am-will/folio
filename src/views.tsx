import { useState, type FormEvent } from 'react'
import {
  BrainCircuit,
  ChevronRight,
  Database,
  Download,
  LockKeyhole,
  Monitor,
  Moon,
  Plug,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import { type Overlay, type Page, useApp } from './context'
import { EntrySheet } from './manual'
import { SimpleSheet } from './simple-ui'
import { Accounts, Connect, Setup, Presets, PasskeyPanel, ModelSheet, Count } from './setup'
import {
  Transactions,
  TransactionPanel,
  TransactionList,
  Categories,
  Rules,
  NewCategory,
  SearchPanel,
  CsvImport,
} from './ledger'
import { Budgets, Recurring, Goals, BudgetPanel, GoalPanel } from './planning'
import { Insights, ChartStudio, Reports, Automations, ReportPanel, ChartPanel, InsightPanel } from './studio'
import { Field, Sheet, Section, Switch, Submit, Segmented, download, Dollars } from './ui'
import { lock } from './engine'
import { pairAgent, endSession, linked } from './agent'
import { remoteModel } from './network'
import { iso } from '../shared/finance'
import { prefsSchema } from '../shared/validate'
export function View({ page }: { page: Page }) {
  switch (page) {
    case 'Transactions':
      return <Transactions />
    case 'Categories':
      return <Categories />
    case 'Budgets':
      return <Budgets />
    case 'Recurring':
      return <Recurring />
    case 'Accounts':
      return <Accounts />
    case 'Goals':
      return <Goals />
    case 'Insights':
      return <Insights />
    case 'Chart studio':
      return <ChartStudio />
    case 'Reports':
      return <Reports />
    case 'Automations':
      return <Automations />
    case 'Settings':
      return <Settings />
  }
}
export function Panel({ overlay: o }: { overlay: Overlay }) {
  switch (o.type) {
    case 'setup':
      return <Setup />
    case 'simplefin':
      return <SimpleSheet />
    case 'connect':
      return <Connect initial={o.link} />
    case 'model':
      return <ModelSheet />
    case 'compare':
      return <CsvImport compareAccount={o.account} />
    case 'csv':
      return <CsvImport />
    case 'transactions':
      return <TransactionList rows={o.rows} title={o.title} />
    case 'entry':
      return <EntrySheet id={o.id} repeat={o.repeat} day={o.day} />
    case 'row':
      return <TransactionPanel id={o.id} />
    case 'category':
      return <NewCategory />
    case 'rules':
      return <Rules />
    case 'search':
      return <SearchPanel />
    case 'budget':
      return <BudgetPanel />
    case 'goal':
      return <GoalPanel />
    case 'insight':
      return <InsightPanel item={o.insight} />
    case 'chart':
      return <ChartPanel chart={o.chart} />
    case 'report':
      return <ReportPanel />
    case 'schedule':
      return <ReportPanel schedule />
    case 'permissions':
      return <AgentSettings />
  }
}
function AgentSettings() {
  const { p, save, toast } = useApp()
  const [token, enter] = useState(''),
    [status, set] = useState(linked() ? 'Connected' : 'Disconnected')
  const [input, edit] = useState('')
  const grant = async (key: keyof typeof p.agent, v: boolean) => {
    if (key === 'read' && !v) {
      endSession()
      set('Disconnected')
    }
    await save({
      agent: key === 'read' && !v ? { read: false, configure: false, sync: false } : { ...p.agent, [key]: v },
    })
  }
  const connect = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await pairAgent(token.trim(), set)
      enter('')
      toast('Agent paired for this session')
    } catch (e: any) {
      toast(e.message, true)
    }
  }
  const apply = async () => {
    try {
      const patch = prefsSchema
        .omit({ agent: true, currency: true, syncHours: true, autoLock: true })
        .partial()
        .parse(JSON.parse(input))
      if (await save(patch, 'Configuration saved')) edit('')
    } catch {
      toast('Invalid JSON or unsupported configuration. Review the fields and try again.', true)
    }
  }
  return (
    <Sheet title="Agent access">
      <div className="stack">
        <div className="callout">
          <ShieldCheck size={19} />
          Only pair an agent you trust. Its provider can see everything you allow it to read. These controls
          do not affect the built-in chat.
        </div>
        <div>
          <Switch
            label="Read financial data"
            hint="Share settings, accounts and transactions with the paired agent."
            checked={p.agent.read}
            onChange={(v) => grant('read', v)}
          />
          <Switch
            label="Edit local settings"
            hint="Allow local budgets, categories, reports and preferences, including models and instructions on your chosen AI server."
            disabled={!p.agent.read}
            checked={p.agent.configure}
            onChange={(v) => grant('configure', v)}
          />
          <Switch
            label="Request a sync"
            hint="Pull transaction updates from existing connections."
            disabled={!p.agent.read}
            checked={p.agent.sync}
            onChange={(v) => grant('sync', v)}
          />
        </div>
        <div className="inset stack-sm">
          <div className="between">
            <b>Local agent bridge</b>
            <small>{linked() ? 'Connected' : status === 'Connected' ? 'Disconnected' : status}</small>
          </div>
          <small>
            Optional MCP and CLI access via 127.0.0.1:47832. Start the bridge from the source package. Pairing
            ends when the tab closes.
          </small>
          {linked() ? (
            <button
              className="btn"
              onClick={() => {
                endSession()
                set('Disconnected')
              }}
            >
              End session
            </button>
          ) : (
            <form onSubmit={connect} className="stack-sm">
              <Field label="Session key">
                <input
                  type="password"
                  autoComplete="off"
                  value={token}
                  onChange={(e) => enter(e.target.value)}
                  placeholder="Paste the bridge key"
                  disabled={!p.agent.read}
                />
              </Field>
              <Submit disabled={!p.agent.read || !token}>Pair agent</Submit>
            </form>
          )}
        </div>
        <details>
          <summary>Configuration JSON</summary>
          <div className="stack-sm spaced">
            <p>
              Review patches before applying. Submitted lists and budget maps replace their full values.
              Amounts use cents. Access permissions, automatic lock, currency and sync frequency are excluded.
            </p>
            <textarea
              aria-label="Configuration JSON"
              rows={10}
              value={input}
              placeholder={'{"monthlySavings": 50000}'}
              onChange={(e) => edit(e.target.value)}
            />
            <div className="actions">
              <button
                className="btn"
                onClick={() => {
                  const { currency, agent, syncHours, autoLock, ...data } = p
                  edit(JSON.stringify(data, null, 2))
                }}
              >
                Load current
              </button>
              <button className="btn primary" onClick={apply} disabled={!input}>
                Apply settings
              </button>
            </div>
          </div>
        </details>
      </div>
    </Sheet>
  )
}
function Settings() {
  const { s, p, save, run, open, toast, go } = useApp()
  const [threshold, limit] = useState(p.largeCharge),
    [percentage, change] = useState(p.overspend),
    [name, setName] = useState(p.name)
  const [goals, pick] = useState(p.goals)
  const backup = async () => {
    try {
      const { content } = await run('backup')
      download('Folio-' + iso() + '.folio', content, 'application/octet-stream')
    } catch (e: any) {
      toast(e.message, true)
    }
  }
  return (
    <div className="two-col settings">
      <div className="stack">
        <Section
          title="Workspace"
          action={
            s.demo ? (
              <button className="btn primary" onClick={() => open({ type: 'setup' })}>
                Set up Folio
              </button>
            ) : (
              <button className="btn" onClick={lock}>
                <LockKeyhole size={15} />
                Lock
              </button>
            )
          }
        >
          {s.demo ? (
            <p className="callout">
              You’re exploring fictional records. Demo changes reset when you close this tab.
            </p>
          ) : (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault()
                save({ name }, 'Name saved')
              }}
            >
              <input
                aria-label="Name"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
              <button className="btn">Save</button>
            </form>
          )}
          <Switch
            label="Streamer mode"
            checked={!!p.streamer}
            onChange={(streamer) =>
              void save(
                { streamer },
                streamer ? 'Showing fictional account numbers' : 'Showing original account labels',
              )
            }
            hint="Replace account numbers on screen. Names, amounts, notes and exports remain real."
          />
          <div className="setting-line wrap">
            <div>
              <b>Appearance</b>
            </div>
            <Segmented
              value={p.theme}
              onChange={(v) => save({ theme: v as typeof p.theme })}
              options={[
                ['light', <Sun size={16} />],
                ['dark', <Moon size={16} />],
                ['system', <Monitor size={16} />],
              ]}
            />
          </div>
          <div className="setting-line">
            <div>
              <b>Institution target</b>
              <small>Up to 25 with SimpleFIN · 10 with Plaid</small>
            </div>
            <Count value={p.institutionCount} set={(institutionCount) => save({ institutionCount })} />
          </div>
          <div className="setting-line">
            <div>
              <b>Bank sync</b>
              <small>While open and unlocked</small>
            </div>
            <select
              aria-label="Sync frequency"
              value={p.syncHours}
              onChange={(e) => save({ syncHours: +e.target.value }, 'Sync preference saved')}
            >
              {[...new Set([0, 4, 12, 24, 168, p.syncHours])].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'Manual' : n === 168 ? 'Weekly' : n === 24 ? 'Daily' : 'Every ' + n + ' hours'}
                </option>
              ))}
            </select>
          </div>
          <button className="foot-link" onClick={() => go('Accounts')}>
            Manage accounts
            <ChevronRight size={15} />
          </button>
        </Section>
        <Section title="Intelligence">
          <div className="setting-line">
            <BrainCircuit />
            <div>
              <b>{s.model.chat || 'On-device calculations'}</b>
              <small>
                {s.model.chat
                  ? remoteModel(s.model)
                    ? 'Remote inference enabled'
                    : 'Local inference'
                  : 'No language model connected'}
              </small>
            </div>
            <button className="btn" onClick={() => open({ type: 'model' })}>
              AI models
            </button>
          </div>
          <div className="setting-line">
            <Plug />
            <div>
              <b>Agent access</b>
              <small>{linked() ? 'Paired' : p.agent.read ? 'Ready to pair' : 'Off by default'}</small>
            </div>
            <button className="btn" onClick={() => open({ type: 'permissions' })}>
              Permissions
            </button>
          </div>
        </Section>
        <Section title="Security & backups">
          <PasskeyPanel />
          <div className="setting-line">
            <LockKeyhole />
            <div>
              <b>Auto-lock</b>
              <small>Lock this tab when you’re inactive.</small>
            </div>
            <select
              disabled={s.demo}
              aria-label="Auto-lock"
              value={p.autoLock}
              onChange={(e) => save({ autoLock: +e.target.value })}
            >
              {[5, 15, 30, 60, 0].map((n) => (
                <option key={n} value={n}>
                  {n ? n + ' min' : 'Off'}
                </option>
              ))}
            </select>
          </div>
          <div className="setting-line">
            <Database />
            <div>
              <b>Encrypted backup</b>
              <small>
                Restore with your passphrase in a fresh profile. Passkeys, API keys and connector keys are
                excluded.
              </small>
            </div>
            <button className="btn" onClick={backup} disabled={s.demo}>
              <Download size={15} />
              Backup
            </button>
          </div>
          <small>
            Closing or reloading the tab locks your personal workspace. Data stays in this browser profile. No
            Chrome Sync.
          </small>
        </Section>
      </div>
      <div className="stack">
        <Section title="Personalized insights">
          <div className="stack">
            <Presets selected={goals} set={pick} />
            <div className="form-grid">
              <Dollars
                hint="Leave blank to turn off."
                label={'Large charge (' + p.currency + ')'}
                value={threshold}
                set={limit}
              />
              <Field label="Budget alert (%)">
                <input
                  type="number"
                  value={percentage || ''}
                  min="1"
                  max="1000"
                  onChange={(e) => change(+e.target.value)}
                />
              </Field>
            </div>
            <button
              className="btn primary"
              onClick={() =>
                save({ largeCharge: threshold, overspend: percentage, goals }, 'Insight preferences saved')
              }
              disabled={!goals.length || percentage < 1}
            >
              Save preferences
            </button>
          </div>
        </Section>
        <Section title="Keyboard shortcuts">
          <div className="setting-line">
            <div>Search</div>
            <kbd>⌘ / Ctrl + K</kbd>
          </div>
          <div className="setting-line">
            <div>Ask Folio</div>
            <kbd>⌘ / Ctrl + J</kbd>
          </div>
          <div className="setting-line">
            <div>Close panel</div>
            <kbd>Esc</kbd>
          </div>
        </Section>
        <small>
          Folio 1.2.3 ·{' '}
          <a href="start.html" target="_blank" rel="noreferrer">
            Get started
          </a>{' '}
          ·{' '}
          <a href="privacy.html" target="_blank" rel="noreferrer">
            Privacy
          </a>{' '}
          ·{' '}
          <a href="NOTICES.txt" target="_blank" rel="noreferrer">
            Open source notices
          </a>
        </small>
      </div>
    </div>
  )
}
