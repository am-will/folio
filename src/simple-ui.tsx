import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  Check,
  ExternalLink,
  FileSpreadsheet,
  Landmark,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  History,
  LoaderCircle,
} from 'lucide-react'
import { streamerAccount } from './streamer'
import { bridgeWaitMinutes, claimAddress } from './simplefin'
import type { Account } from '../shared/types'
import { useApp } from './context'
import { Sheet, Field, Submit, cx } from './ui'

const website = 'https://beta-bridge.simplefin.org'
function BridgeLink({ path = '', text }: { path?: string; text: string }) {
  return (
    <a href={website + path} target="_blank" rel="noreferrer" className="link sf-out">
      {text} <ExternalLink size={13} />
    </a>
  )
}
function BridgeProgress() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 40_000)
    return () => window.clearTimeout(timer)
  }, [])
  return (
    <div className="callout" role="status">
      <span>
        <b>{slow ? 'Still waiting for SimpleFIN. ' : 'Contacting SimpleFIN. '}</b>
        Keep this tab open. Each request can take up to {bridgeWaitMinutes} minutes.
      </span>
    </div>
  )
}
export function FeedWarning() {
  const { s } = useApp()
  return s.simplefin.error ? (
    <div role="alert" className="callout warning">
      {s.simplefin.connected &&
      s.simplefin.error === 'Couldn’t reach SimpleFIN. Check your connection and try again.'
        ? 'The last request didn’t finish. Your SimpleFIN connection is saved. Try again when you’re ready.'
        : s.simplefin.error}
    </div>
  ) : null
}
export function SimpleSheet() {
  const { s, p, busy, act, close, go, toast, setMonth } = useApp()
  const feed = s.simplefin
  const [token, enter] = useState('')
  const [choices, list] = useState<Account[] | null>(null)
  const [ids, select] = useState<string[]>([])
  const [disconnect, confirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [saving, setSaving] = useState(false)
  const [setupError, fail] = useState('')
  const connect = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || submitting || saving) return
    if (!feed.connected) {
      try {
        claimAddress(token)
      } catch (e) {
        fail((e as Error).message)
        return
      }
    }
    setSubmitting(true)
    fail('')
    const res = await act(feed.connected ? 'simpleList' : 'simpleSetup', { token: token.trim() })
    setSubmitting(false)
    if (!res) return
    enter('')
    if (res.failed) {
      list(null)
      return
    }
    const available: Account[] = p.streamer ? res.choices.map(streamerAccount) : res.choices
    list(available)
    select(
      available.map((a) => a.id).filter((id) => (feed.selected.length ? feed.selected.includes(id) : true)),
    )
  }
  const save = async () => {
    setSaving(true)
    const result = await act('simpleSelect', { selected: ids })
    setSaving(false)
    if (!result || result.failed) {
      if (result && !result.state.simplefin.connected) list(null)
      return
    }
    const rows = result.state.rows.filter((r: { account: string }) => ids.includes(r.account))
    const latest = rows.reduce((max: string, r: { date: string }) => (r.date > max ? r.date : max), '')
    if (latest) setMonth(latest.slice(0, 7))
    go(result.warning || !rows.length ? 'Accounts' : 'Overview')
    toast(
      result.warning
        ? 'Synced with warnings. Review Accounts.'
        : result.added
          ? result.added + ' new transactions · SimpleFIN'
          : 'Accounts saved · No new transactions',
      !!result.warning,
    )
  }
  const picked = new Set(choices?.filter((a) => ids.includes(a.id)).map((a) => a.bank))
  return (
    <Sheet
      title={
        disconnect
          ? 'Disconnect SimpleFIN?'
          : feed.connected
            ? 'SimpleFIN accounts'
            : 'Connect with SimpleFIN'
      }
    >
      {disconnect ? (
        <div className="stack">
          <p>Folio will forget its access key and stop syncing. Your imported transactions stay here.</p>
          <div className="inset stack-sm">
            <b>To revoke access completely</b>
            <p>
              Remove Folio from your SimpleFIN apps too. Disconnecting here doesn’t cancel your subscription.
            </p>
            <BridgeLink text="Manage access at SimpleFIN" />
          </div>
          <div className="actions">
            <button className="btn" onClick={() => confirm(false)}>
              Cancel
            </button>
            <button
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                if (await act('simpleForget', {}, 'SimpleFIN disconnected')) close()
              }}
            >
              Disconnect locally
            </button>
          </div>
        </div>
      ) : (
        <form className="stack" onSubmit={connect}>
          {!feed.connected ? (
            <>
              <div className="callout">
                <ShieldCheck size={20} />
                <span>Read-only bank sync. Folio imports posted transactions and can’t move money.</span>
              </div>
              <div className="sf-step">
                <span>1</span>
                <div className="stack-sm">
                  <b>Link your banks on SimpleFIN</b>
                  <p>
                    SimpleFIN Bridge costs $1.50/month or $15/year plus tax for up to 25 institutions.{' '}
                    <BridgeLink text="Check your bank" path="/search-institutions" />
                  </p>
                  <a
                    href="https://bridge.simplefin.org/simplefin/create"
                    target="_blank"
                    rel="noreferrer"
                    className="btn sf-open"
                  >
                    Open SimpleFIN <ExternalLink size={15} />
                  </a>
                </div>
              </div>
              <div className="sf-step">
                <span>2</span>
                <div className="stack-sm">
                  <b>Copy your one-time code</b>
                  <p>
                    In SimpleFIN, add an app and copy its <strong>Setup Token</strong>. Paste it here to
                    choose which accounts to import.
                  </p>
                  <Field label="Setup Token">
                    <input
                      type="password"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={token}
                      onChange={(e) => {
                        enter(e.target.value)
                        fail('')
                      }}
                      disabled={busy}
                      maxLength={4096}
                      placeholder="Paste your SimpleFIN code"
                      required
                    />
                  </Field>
                </div>
              </div>
              <small>
                Chrome will ask for access to SimpleFIN Bridge. Folio encrypts your access key and discards
                balances. Never paste bank login details here.
              </small>
            </>
          ) : (
            <>
              {choices !== null && choices.length > 0 ? (
                <>
                  <div>
                    <div className="between">
                      <b>Choose what to sync</b>
                      <button
                        className="link"
                        type="button"
                        disabled={busy}
                        onClick={() => select(ids.length === choices.length ? [] : choices.map((a) => a.id))}
                      >
                        {ids.length === choices.length ? 'Clear all' : 'Select all'}
                      </button>
                    </div>
                    <p>
                      Import up to 44 days of posted transactions in {p.currency}. You can load older
                      purchases later.
                    </p>
                  </div>
                  <div className="sf-list">
                    {choices.map((a) => (
                      <label className="sf-option" key={a.id}>
                        <input
                          type="checkbox"
                          disabled={busy}
                          checked={ids.includes(a.id)}
                          onChange={(e) =>
                            select(e.target.checked ? [...ids, a.id] : ids.filter((id) => id !== a.id))
                          }
                        />
                        <span>
                          <b>{a.name}</b>
                          <small>
                            {a.bank} · {a.currency}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                  <small>
                    {picked.size} {picked.size === 1 ? 'institution' : 'institutions'} selected ·{' '}
                    {p.institutionCount} planned. The feed can include all linked accounts. Folio saves only
                    your selection. Previously imported transactions stay in Folio.
                  </small>
                </>
              ) : (
                <div className="inset stack-sm">
                  <b>
                    {choices
                      ? 'No compatible accounts yet'
                      : feed.selected.length
                        ? feed.selected.length +
                          ' account' +
                          (feed.selected.length === 1 ? '' : 's') +
                          ' selected'
                        : 'SimpleFIN connection saved'}
                  </b>
                  <p>
                    {choices || feed.selected.length
                      ? 'Add or reconnect banks at SimpleFIN, then refresh the list.'
                      : 'Refresh the list to choose your accounts. You don’t need a new Setup Token.'}{' '}
                    This workspace uses {p.currency}.
                  </p>
                  <BridgeLink text="Manage banks on SimpleFIN" />
                </div>
              )}
            </>
          )}
          {submitting || saving ? <BridgeProgress /> : <FeedWarning />}
          {setupError && (
            <div className="callout warning" role="alert">
              {setupError}
            </div>
          )}
          {feed.connected && choices?.length ? (
            <button type="button" className="btn primary" onClick={save} disabled={busy || !ids.length}>
              {busy ? <LoaderCircle size={16} className="spin" /> : <Check size={16} />}Sync {ids.length}{' '}
              {ids.length === 1 ? 'account' : 'accounts'}
            </button>
          ) : (
            <Submit disabled={(!feed.connected && !token.trim()) || submitting}>
              {submitting
                ? 'Checking accounts…'
                : feed.connected
                  ? 'Refresh account list'
                  : 'Choose accounts'}
              <ArrowRight size={15} />
            </Submit>
          )}
          {feed.connected && (
            <div className="between wrap">
              {choices?.length ? <BridgeLink text="Manage banks" /> : <span />}
              <button className="link red" type="button" disabled={busy} onClick={() => confirm(true)}>
                Disconnect SimpleFIN
              </button>
            </div>
          )}
        </form>
      )}
    </Sheet>
  )
}

export function BankSources() {
  const { s, p, busy, act, open, toast } = useApp()
  const feed = s.simplefin,
    active = feed.connected && !!feed.selected.length
  const [job, setJob] = useState('')
  const run = async (name: string) => {
    setJob(name)
    const r = await act(name)
    setJob('')
    if (r)
      toast(
        r.failed
          ? 'Sync paused. See SimpleFIN details.'
          : r.warning
            ? 'Synced with warnings'
            : r.added
              ? r.added + ' new transactions'
              : 'No new transactions',
        !!r.failed || !!r.warning,
      )
  }
  const total = new Set(s.accounts.filter((a) => feed.selected.includes(a.id)).map((a) => a.bank)).size
  return (
    <section className="card stack sf-sources">
      <div className="between wrap">
        <div className="row">
          <span className="sf-icon">
            <Landmark size={22} />
          </span>
          <div>
            <h2>{active ? 'SimpleFIN Bridge' : 'Bring your accounts together'}</h2>
            <p>
              {active
                ? total +
                  ' of ' +
                  p.institutionCount +
                  ' planned institution' +
                  (p.institutionCount === 1 ? '' : 's') +
                  ' · ' +
                  feed.selected.length +
                  ' selected account' +
                  (feed.selected.length === 1 ? '' : 's')
                : 'Sync posted transactions automatically or import a bank file.'}
            </p>
          </div>
        </div>
        <span className="sf-read">
          <ShieldCheck size={15} /> Read-only
        </span>
      </div>
      {feed.synced > 0 && (
        <small>
          Last synced {new Date(feed.synced).toLocaleString()} ·{' '}
          {p.syncHours ? 'Automatic sync while unlocked' : 'Manual sync'}
          {feed.earliest
            ? ' · History requested from ' + new Date(feed.earliest * 1000).toLocaleDateString()
            : ''}
        </small>
      )}
      {job ? <BridgeProgress /> : <FeedWarning />}
      <div className="row wrap">
        {active && (
          <button className="btn primary" disabled={busy} onClick={() => run('simpleSync')}>
            <RefreshCw size={15} className={cx(job === 'simpleSync' && 'spin')} />
            Sync now
          </button>
        )}
        <button
          className={cx('btn', !active && 'primary')}
          disabled={busy}
          onClick={() => open({ type: 'simplefin' })}
        >
          {active ? <SlidersHorizontal size={16} /> : <Landmark size={16} />}
          {feed.connected
            ? active
              ? 'Manage accounts'
              : 'Choose accounts'
            : feed.error
              ? 'Reconnect SimpleFIN'
              : 'Connect with SimpleFIN'}
        </button>
        <button className="btn" onClick={() => open({ type: 'csv' })}>
          <FileSpreadsheet size={16} />
          Import CSV
        </button>
        {active && feed.earliest > 0 && (
          <button className="btn" disabled={busy} onClick={() => run('simpleOlder')}>
            <History size={15} className={cx(job === 'simpleOlder' && 'spin')} />
            Load older transactions
          </button>
        )}
      </div>
      <small>
        {active
          ? 'Each history request covers the previous 44 days. Availability varies by bank.'
          : 'SimpleFIN is an optional paid service. CSV imports are free and work offline.'}{' '}
        Avoid importing the same account from two sources.
      </small>
    </section>
  )
}
