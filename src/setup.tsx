import { useState, useEffect, type FormEvent } from 'react'
import {
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Check,
  ChevronRight,
  Activity,
  SlidersHorizontal,
  FileSpreadsheet,
  CalendarDays,
  Clock3,
  X,
  Target,
  ChartPie,
  HandCoins,
  Repeat2,
  Landmark,
  Plus,
  Minus,
  Fingerprint,
  FileUp,
  RefreshCw,
  ExternalLink,
  LoaderCircle,
  Trash2,
  BrainCircuit,
  Scan,
  Eye,
  EyeOff,
} from 'lucide-react'
import { allGoals, type Goals, type State, type ModelConfig, baseModel } from '../shared/types.ts'

import { isCardAccount, fmt } from '../shared/math'
import { BankSources } from './simple-ui'
import { providers } from './ai.ts'
import { remoteModel, grant } from './network.ts'
import { hasPasskey, hasVault, newRecoveryKey } from './vault.ts'
import { supportsPasskey, type PasskeyHint } from './passkey.ts'
import { openPersonal, state } from './engine.ts'
import { IconButton, Sheet, Field, Switch, Section, Submit, Star, Brand, Merchant, cx } from './ui'
import { useApp } from './context.tsx'

const options = [
  ['overview', 'Understand spending', Activity],
  ['reduce', 'Find ways to cut back', SlidersHorizontal],
  ['subscriptions', 'Track subscriptions', Repeat2],
  ['budget', 'Stay on budget', ChartPie],
  ['alerts', 'Check unusual charges', ShieldCheck],
  ['save', 'Grow savings', HandCoins],
  ['forecast', 'See upcoming bills', CalendarDays],
  ['goal', 'Save for a goal', Target],
  ['debt', 'Review debt costs', Landmark],
] as const
export function Presets({ selected, set }: { selected: Goals[]; set: (g: Goals[]) => void }) {
  return (
    <div className="stack-sm">
      <button
        type="button"
        className={cx('choice all', selected.length === allGoals.length && 'chosen')}
        onClick={() => set(selected.length === allGoals.length ? [] : [...allGoals])}
      >
        <Star />
        Analyze everything {selected.length === allGoals.length && <Check size={16} />}
      </button>
      <div className="choices">
        {options.map(([id, name, Icon]) => (
          <button
            key={id}
            type="button"
            className={cx('choice', selected.includes(id) && 'chosen')}
            aria-pressed={selected.includes(id)}
            onClick={() => set(selected.includes(id) ? selected.filter((s) => s !== id) : [...selected, id])}
          >
            <Icon size={17} />
            {name}
            {selected.includes(id) && <Check size={14} />}
          </button>
        ))}
      </div>
    </div>
  )
}
export function Count({
  value,
  set,
  limit = 25,
}: {
  value: number
  set: (n: number) => void
  limit?: number
}) {
  return (
    <div className="count">
      <IconButton
        icon={Minus}
        disabled={value <= 1}
        label="One fewer institution"
        onClick={() => set(value - 1)}
      />
      <b>{value}</b>
      <IconButton
        icon={Plus}
        label="One more institution"
        disabled={value >= limit}
        onClick={() => set(value + 1)}
      />
    </div>
  )
}
function PassFields({
  value,
  onChange,
  label = 'Passphrase',
  newKey = false,
}: {
  value: string
  onChange: (s: string) => void
  label?: string
  newKey?: boolean
}) {
  const [show, set] = useState(false)
  return (
    <Field label={label}>
      <div className="secret">
        <input
          required
          aria-label={label}
          type={show ? 'text' : 'password'}
          value={value}
          placeholder={newKey ? 'At least 12 characters' : 'Passphrase or recovery key'}
          autoComplete={newKey ? 'new-password' : 'current-password'}
          onChange={(e) => onChange(e.target.value)}
        />
        <IconButton
          icon={show ? EyeOff : Eye}
          label={show ? 'Hide passphrase' : 'Show passphrase'}
          onClick={() => set(!show)}
        />
      </div>
    </Field>
  )
}
export function Unlock({ enter }: { enter: (s: State) => void }) {
  const [pass, set] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [enabled, enable] = useState(false)
  useEffect(() => {
    hasPasskey().then(enable)
  }, [])
  async function submit(useKey = false) {
    wait(true)
    fail('')
    try {
      enter(await openPersonal(pass, undefined, useKey))
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="lock-screen">
      <form
        className="lock-card card stack"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Brand />
        <div>
          <h1>Welcome back</h1>
          <p>Unlock your private workspace on this device.</p>
        </div>
        {enabled && (
          <>
            <button type="button" className="btn primary" disabled={busy} onClick={() => submit(true)}>
              <Fingerprint size={19} />
              Unlock with passkey
            </button>
            <small className="center">or use your passphrase or recovery key</small>
          </>
        )}
        <PassFields value={pass} onChange={set} />
        {error && (
          <p className="red" role="alert">
            {error}
          </p>
        )}
        <button className={cx('btn', !enabled && 'primary')} disabled={busy || !pass}>
          {busy ? 'Unlocking…' : enabled ? 'Use passphrase' : 'Unlock Folio'} <ArrowRight size={16} />
        </button>
        <button type="button" className="link center" disabled={busy} onClick={() => enter(state())}>
          Explore sample data
        </button>
      </form>
    </div>
  )
}
function PasskeyChoice({
  value,
  onChange,
  disabled,
}: {
  value: PasskeyHint
  onChange: (v: PasskeyHint) => void
  disabled: boolean
}) {
  return (
    <Field
      label="Preferred passkey method"
      hint="Chrome may offer other options. Choose the same provider for both prompts."
    >
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as PasskeyHint)}>
        <option value="">Let Chrome ask</option>
        <option value="client-device">This device</option>
        <option value="security-key">Hardware security key</option>
        <option value="hybrid">Phone or tablet</option>
      </select>
    </Field>
  )
}
export function PasskeyPanel() {
  const [hint, prefer] = useState<PasskeyHint>('')
  const [error, fail] = useState('')
  const { s, open, toast, run } = useApp()
  const [enabled, set] = useState(false),
    [pass, update] = useState(''),
    [editing, edit] = useState(false),
    [waiting, wait] = useState(false)
  useEffect(() => {
    hasPasskey().then(set)
  }, [s.demo])
  async function submit(e: FormEvent) {
    e.preventDefault()
    wait(true)
    fail('')
    try {
      const reuse = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'reuse'
      await run('passkey', { password: pass, remove: enabled, passkeyHint: hint, reuse })
      update('')
      edit(false)
      set(!enabled)
      toast(enabled ? 'Passkey removed from this workspace' : 'Passkey verified and ready')
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack-sm">
      <div className="setting-line">
        <Fingerprint />
        <div>
          <b>Passkey unlock</b>
          <small>
            {s.demo
              ? 'Available in your personal workspace.'
              : enabled
                ? 'Enabled for this Chrome profile.'
                : 'Use a fingerprint, face or device PIN with a compatible passkey provider.'}
          </small>
        </div>
        {!editing && (
          <button
            className="btn"
            onClick={() => (s.demo ? open({ type: 'setup' }) : edit(true))}
            disabled={!supportsPasskey()}
          >
            {s.demo ? 'Set up Folio' : enabled ? 'Remove' : 'Add passkey'}
          </button>
        )}
      </div>
      {editing && (
        <form className="stack-sm inset" onSubmit={submit}>
          <p>
            {enabled
              ? 'Remove passkey access on this profile. Delete the old entry in your passkey manager separately.'
              : 'Confirm your passphrase or recovery key. Folio will check that the passkey can unlock your encrypted records.'}
          </p>
          {!enabled && (
            <>
              <PasskeyChoice value={hint} onChange={prefer} disabled={waiting} />
              <small>
                If your password manager already saved a Folio passkey, use it below. In Chrome, look for
                Google Password Manager. The Chrome profile option may lack encryption support.
              </small>
            </>
          )}
          <PassFields label="Confirm passphrase" value={pass} onChange={update} />
          {error && (
            <div role="alert" className="callout warning">
              <div className="stack-sm">
                <b>{error}</b>
                {!enabled && (
                  <span>
                    Passkey unlock is still off. Your passphrase still works. If a password manager can’t save
                    this passkey, try another option in the browser prompt.
                  </span>
                )}
              </div>
            </div>
          )}
          <div className="actions">
            <button
              type="button"
              className="btn"
              disabled={waiting}
              onClick={() => {
                update('')
                fail('')
                edit(false)
              }}
            >
              Cancel
            </button>
            <button className="btn primary" disabled={!pass || waiting}>
              {waiting ? 'Waiting for your device…' : enabled ? 'Confirm removal' : 'Create passkey'}
            </button>
          </div>
          {!enabled && (
            <button type="submit" value="reuse" className="btn" disabled={!pass || waiting}>
              Use saved passkey
            </button>
          )}
        </form>
      )}
    </div>
  )
}
export function Setup() {
  const { close, act, open, toast, busy, go } = useApp()
  const [step, stepTo] = useState(0),
    [existing, exists] = useState<boolean | null>(null),
    [hasKey, enable] = useState(false)
  const [name, setName] = useState(''),
    [currency, setCurrency] = useState('USD'),
    [count, setCount] = useState(1)
  const [goals, select] = useState<Goals[]>([...allGoals]),
    [pass, set] = useState(''),
    [confirmation, confirm] = useState(''),
    [backup, restore] = useState('')
  const [hint, prefer] = useState<PasskeyHint>('')
  const [enroll, enableKey] = useState(false)
  const [recovery, generate] = useState('')
  const [recorded, record] = useState(false)
  const generated = enroll && !!recovery && !existing && !backup
  const [intent, choose] = useState<'simplefin' | 'csv' | 'later'>('simplefin')
  useEffect(() => {
    hasVault().then(exists)
    hasPasskey().then(enable)
  }, [])
  const finish = async (useKey = false) => {
    if (generated && !recorded) return toast('Save your recovery key before continuing.', true)
    if (!existing && !backup && !generated && pass !== confirmation)
      return toast('The two passphrases do not match.', true)
    const res = await act('switch', {
      target: 'personal',
      existing: existing || !!backup,
      password: generated ? recovery : pass,
      requirePasskey: generated,
      passkeyHint: hint,
      viaPasskey: useKey,
      backup,
      enroll,
      patch: { name, currency, institutionCount: count, goals },
    })
    if (res && !existing && !backup) {
      go('Accounts')
      if (intent !== 'later') open({ type: intent })
      toast(
        res.warning
          ? 'Workspace created. ' + res.warning
          : enroll
            ? 'Workspace created and passkey verified'
            : 'Your encrypted workspace is ready.',
        !!res.warning,
      )
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (step === 2 || existing || backup) finish()
    else stepTo(step + 1)
  }
  const unlock = existing || !!backup
  return (
    <div className="onboarding" role="dialog" aria-label="Set up Folio" aria-modal="true">
      <div className="setup-image">
        <Brand />
        <div>
          <h1>A clearer view of your money.</h1>
          <p>Keep your records on this device. Connect an AI model whenever you’re ready.</p>
        </div>
      </div>
      <form className="setup-body" onSubmit={submit}>
        <div className="between">
          <span className="eyebrow">{unlock ? 'Personal workspace' : 'Step ' + (step + 1) + ' of 3'}</span>
          <IconButton icon={X} label="Close" className="circle" onClick={close} />
        </div>
        <div className="stack" key={step}>
          {unlock ? (
            <>
              <div>
                <h1>{backup ? 'Restore backup' : 'Welcome back'}</h1>
                <p>
                  {backup
                    ? 'Enter the passphrase or recovery key from your backup. Add a new passkey and reconnect any services after restoring.'
                    : 'Your encrypted records are already here.'}
                </p>
              </div>
              {hasKey && (
                <button type="button" className="btn primary" onClick={() => finish(true)}>
                  <Fingerprint size={18} />
                  Unlock with passkey
                </button>
              )}
              <PassFields value={pass} onChange={set} />
            </>
          ) : step === 0 ? (
            <>
              <div>
                <h1>Make it yours</h1>
                <p>Choose how you want to bring in transactions.</p>
              </div>
              <div className="form-grid">
                <Field label="Name (optional)">
                  <input
                    maxLength={60}
                    value={name}
                    placeholder="First name"
                    onChange={(e) => setName(e.target.value)}
                  />
                </Field>
                <Field label="Currency">
                  <select
                    value={currency}
                    onChange={(e) => {
                      setCurrency(e.target.value)
                      if (!['USD', 'CAD'].includes(e.target.value)) choose('csv')
                    }}
                  >
                    {['USD', 'CAD', 'EUR', 'GBP', 'AUD', 'NZD', 'CHF', 'INR', 'BRL', 'MXN'].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <div className="stack-sm">
                <button
                  className={cx('choice', intent === 'simplefin' && 'chosen')}
                  type="button"
                  onClick={() => choose('simplefin')}
                  disabled={!['USD', 'CAD'].includes(currency)}
                >
                  <Landmark size={18} />
                  SimpleFIN bank sync <small>$15/year + tax</small>
                </button>
                <button
                  className={cx('choice', intent === 'csv' && 'chosen')}
                  type="button"
                  onClick={() => choose('csv')}
                >
                  <FileSpreadsheet size={18} />
                  Import a CSV <small>Free · Offline</small>
                </button>
                <button
                  className={cx('choice', intent === 'later' && 'chosen')}
                  type="button"
                  onClick={() => choose('later')}
                >
                  <Clock3 size={18} />
                  I’ll add accounts later
                </button>
              </div>
              <div className="between">
                <b>How many institutions?</b>
                <Count value={count} set={setCount} />
              </div>
              <small>
                {intent === 'simplefin'
                  ? 'Link up to 25 institutions with SimpleFIN Bridge. Choose your accounts after setup.'
                  : 'You can adjust your target anytime. CSV imports are unlimited.'}
              </small>
            </>
          ) : step === 1 ? (
            <>
              <div>
                <h1>What matters to you?</h1>
                <p>Pick the insights you’d like to see. Change them anytime.</p>
              </div>
              <Presets selected={goals} set={select} />
            </>
          ) : (
            <>
              <div>
                <h1>Protect your records</h1>
                <p>
                  {generated
                    ? 'Keep this key in your password manager. You’ll need it to restore a backup or if you lose your passkey.'
                    : 'Choose a recovery passphrase to encrypt this workspace. Folio can’t reset it.'}
                </p>
              </div>
              <div className="inset stack-sm">
                <Switch
                  label="Set up a passkey"
                  hint={
                    supportsPasskey()
                      ? 'Use your face, fingerprint or device PIN for everyday unlocks.'
                      : 'This browser doesn’t support passkey unlock.'
                  }
                  checked={enroll}
                  disabled={!supportsPasskey() || busy}
                  onChange={(v) => {
                    enableKey(v)
                    generate('')
                    record(false)
                  }}
                />
                {enroll && <PasskeyChoice value={hint} onChange={prefer} disabled={busy} />}
                {enroll && (
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() => {
                      generate(generated ? '' : newRecoveryKey())
                      record(false)
                    }}
                  >
                    {generated ? 'Use my own passphrase' : 'Generate a recovery key instead'}
                  </button>
                )}
              </div>
              {generated ? (
                <div className="stack-sm">
                  <Field label="Recovery key">
                    <textarea
                      readOnly
                      rows={2}
                      wrap="soft"
                      className="recovery-code"
                      value={recovery}
                      autoComplete="off"
                      spellCheck={false}
                      onFocus={(e) => e.target.select()}
                    />
                  </Field>
                  <Switch
                    label="I saved my recovery key"
                    hint="It’s shown only once. Keep it separate from your backups."
                    checked={recorded}
                    disabled={busy}
                    onChange={record}
                  />
                </div>
              ) : (
                <>
                  <PassFields value={pass} onChange={set} newKey />
                  <PassFields value={confirmation} onChange={confirm} newKey label="Repeat passphrase" />
                </>
              )}
              {enroll && (
                <small>
                  Approve both prompts to create and verify your passkey.{' '}
                  {generated
                    ? 'A provider with WebAuthn PRF support is required.'
                    : 'If your provider lacks WebAuthn PRF, you can still use your passphrase.'}
                </small>
              )}
            </>
          )}
        </div>
        <div className="between setup-footer">
          {backup ? (
            <button type="button" className="link" onClick={() => restore('')}>
              Cancel restore
            </button>
          ) : !existing && step === 0 ? (
            <label className="link file-label">
              <FileUp size={15} />
              Restore backup
              <input
                type="file"
                accept=".folio,.json"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (file) restore(await file.text())
                }}
              />
            </label>
          ) : (
            <button type="button" className="link" onClick={() => (existing ? close() : stepTo(step - 1))}>
              <ArrowLeft size={15} />
              Back
            </button>
          )}
          <Submit
            disabled={
              existing === null ||
              !!(!unlock && step === 2 && (generated ? !recorded : pass.length < 12)) ||
              (!goals.length && step === 1)
            }
          >
            {backup
              ? 'Restore'
              : existing
                ? 'Unlock'
                : step === 2
                  ? busy && enroll
                    ? 'Check your device…'
                    : 'Create workspace'
                  : 'Continue'}
            <ArrowRight size={16} />
          </Submit>
        </div>
      </form>
    </div>
  )
}

export function ModelSheet() {
  const { close, s, run, act } = useApp()
  const [m, set] = useState<ModelConfig>(s.model),
    [provider, choose] = useState<string>(
      providers.find((x) => x.url === s.model.url && x.provider === s.model.provider)?.name ||
        'OpenAI-compatible',
    )
  const [key, enter] = useState(''),
    [clear, clearKey] = useState(false)
  const [names, list] = useState<string[]>([]),
    [checking, wait] = useState(''),
    [result, show] = useState(''),
    [err, error] = useState(false)
  const remote = remoteModel(m)
  const patch = (change: Partial<ModelConfig>) => {
    set((v) => ({ ...v, ...change }))
    show('')
  }
  const select = (label: string) => {
    choose(label)
    list([])
    enter('')
    show('')
    const entry = providers.find((p) => p.name === label)!
    set({
      ...m,
      url: entry.url,
      provider: entry.provider,
      consent: false,
      chat: '',
      reasoning: '',
      categorization: '',
    })
  }
  async function check(type: 'models' | 'test' | 'discover') {
    wait(type)
    error(false)
    show('')
    try {
      if (type === 'discover') {
        await grant(providers[0].url)
        const tries = await Promise.all(
          providers.slice(0, 5).map(async (p) => {
            try {
              const data = await run('models', {
                model: { ...baseModel(), url: p.url, provider: p.provider },
                clearKey: true,
              })
              return data.names.length ? { p, names: data.names } : null
            } catch {
              return null
            }
          }),
        )
        const found = tries.find(Boolean)
        if (!found)
          throw Error('No local model detected. Start your model server or enter its details below.')
        select(found.p.name)
        patch({ url: found.p.url, provider: found.p.provider, chat: found.names[0] })
        list(found.names)
        show('Found ' + found.names.length + ' models at ' + found.p.url)
      } else {
        const result = await run(type, { model: m, key, clearKey: clear })
        if (type === 'models') {
          list(result.names)
          if (!m.chat && result.names.length) patch({ chat: result.names[0] })
          show(
            result.names.length
              ? result.names.length + ' models available.'
              : 'No models listed. Enter a model ID manually.',
          )
        } else show('Connected. Your chat model responded.')
      }
    } catch (e: any) {
      error(true)
      show(e.message)
    } finally {
      wait('')
    }
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (
      await act(
        'model',
        { model: m, key, clearKey: clear },
        s.demo ? 'Model set for this demo session' : 'Model settings saved',
      )
    )
      close()
  }
  return (
    <Sheet title="AI models">
      <form className="stack" onSubmit={submit}>
        <div className="between">
          <p>Choose an inference server. There’s no automatic cloud fallback.</p>
          <button className="btn" type="button" disabled={!!checking} onClick={() => check('discover')}>
            <Scan size={15} />
            Detect local
          </button>
        </div>
        <Field label="Provider">
          <select value={provider} onChange={(e) => select(e.target.value)}>
            {providers.map((x) => (
              <option key={x.name}>{x.name}</option>
            ))}
          </select>
        </Field>
        <Field
          label="Base URL"
          hint="Localhost, a trusted LAN address or an HTTPS endpoint. Include /v1 for OpenAI-compatible servers."
        >
          <input
            required
            type="url"
            disabled={m.provider === 'openai'}
            value={m.url}
            onChange={(e) => {
              patch({ url: e.target.value, consent: false })
              enter('')
              list([])
            }}
          />
        </Field>
        {remote && (
          <div className="callout warning">
            <Switch
              label="Allow remote inference"
              hint="Your questions and selected financial data will go to this endpoint. HTTP on a LAN is unencrypted."
              checked={m.consent}
              onChange={(consent) => patch({ consent })}
            />
          </div>
        )}
        <Field label="API key (if required)">
          <input
            autoComplete="off"
            type="password"
            value={key}
            onChange={(e) => {
              enter(e.target.value)
              clearKey(false)
            }}
            placeholder={
              s.hasKey && m.url === s.model.url && !clear
                ? 'Stored · leave blank to keep'
                : 'Optional for local servers'
            }
          />
        </Field>
        {s.hasKey && m.url === s.model.url && (
          <Switch
            label="Remove stored API key"
            checked={clear}
            onChange={(v) => {
              clearKey(v)
              enter('')
            }}
          />
        )}
        <div className="row wrap">
          <button
            className="btn"
            type="button"
            disabled={!!checking || (remote && !m.consent)}
            onClick={() => check('models')}
          >
            List models
          </button>
          <button
            type="button"
            className="btn"
            disabled={!!checking || (remote && !m.consent) || !m.chat}
            onClick={() => check('test')}
          >
            Test connection
          </button>
          {checking && <LoaderCircle size={17} className="spin" />}
        </div>
        {result && (
          <div className={cx('callout', err && 'warning')} role="status">
            {result}
          </div>
        )}
        <datalist id="model-list">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {(
          [
            ['chat', 'Conversation'],
            ['reasoning', 'Analysis & query planning'],
            ['categorization', 'Categorization'],
          ] as const
        ).map(([key, label]) => (
          <Field key={key} label={label}>
            <input
              required={key === 'chat'}
              list="model-list"
              value={m[key]}
              placeholder={key === 'chat' ? 'Select or type a model ID' : 'Use conversation model'}
              onChange={(e) => patch({ [key]: e.target.value })}
            />
          </Field>
        ))}
        <Field label="Analysis mode">
          <select value={m.mode} onChange={(e) => patch({ mode: e.target.value as ModelConfig['mode'] })}>
            <option value="auto">Automatic · tools when available</option>
            <option value="basic">Basic · plain text without tools</option>
          </select>
        </Field>
        <div className="form-grid">
          <Field label="Context length">
            <input
              type="number"
              min={2048}
              max={1048576}
              value={m.context}
              onChange={(e) => patch({ context: Number(e.target.value) })}
            />
          </Field>
          <Field label="Temperature">
            <input
              type="number"
              step=".05"
              min="0"
              max="2"
              value={m.temperature}
              onChange={(e) => patch({ temperature: Number(e.target.value) })}
            />
          </Field>
        </div>
        <small>
          Context limits guide the amount of data sent. Ollama also receives the context setting directly.
        </small>
        <Field label="System instructions">
          <textarea
            rows={3}
            placeholder="Keep answers brief and focus on reducing recurring costs."
            value={m.system}
            maxLength={5000}
            onChange={(e) => patch({ system: e.target.value })}
          />
        </Field>
        {s.demo && <small>Settings in demo mode last for this session only.</small>}
        <div className="actions">
          {s.model.chat && (
            <button
              type="button"
              className="btn"
              onClick={async () => {
                if (await act('disableModel', {}, 'Offline mode enabled')) close()
              }}
            >
              Use offline mode
            </button>
          )}
          <Submit disabled={!!checking || !m.chat || (remote && !m.consent)}>Save models</Submit>
        </div>
      </form>
    </Sheet>
  )
}

export function Accounts() {
  const { s, p, open, act, save, busy, toast } = useApp()
  const [del, confirm] = useState('')
  const connected = s.links.filter((l) => l.connected)
  const banks = Array.from(new Set(s.accounts.map((a) => a.bank)))
  const sync = async (id = '') => {
    const res = await act('sync', { id })
    if (res)
      toast(
        res.failed ? 'Some accounts need attention. Check the connection details.' : 'Sync complete',
        !!res.failed,
      )
  }
  if (s.demo)
    return (
      <>
        <section className="card between wrap">
          <div>
            <h2>Explore with sample data</h2>
            <p>Create a private workspace to connect a bank or import a file.</p>
          </div>
          <button className="btn primary" onClick={() => open({ type: 'setup' })}>
            Set up Folio
            <ArrowRight size={16} />
          </button>
        </section>
        {banks.map((bank) => (
          <Section title={bank} key={bank}>
            {s.accounts
              .filter((a) => a.bank === bank)
              .map((a) => (
                <AccountRow key={a.id} id={a.id} />
              ))}
          </Section>
        ))}
      </>
    )
  return (
    <>
      <BankSources />
      {Array.from(new Set(s.accounts.filter((a) => a.source === 'SimpleFIN').map((a) => a.bank))).map(
        (bank) => (
          <Section title={bank} key={'sf-' + bank} action={<small>SimpleFIN</small>}>
            {s.accounts
              .filter((a) => a.source === 'SimpleFIN' && a.bank === bank)
              .map((a) => (
                <AccountRow
                  key={a.id}
                  id={a.id}
                  remove={
                    !s.simplefin.connected || !s.simplefin.selected.includes(a.id)
                      ? () => confirm(a.id)
                      : undefined
                  }
                />
              ))}
          </Section>
        ),
      )}
      <details className="sf-advanced" open={s.plaid.configured || s.plaid.pending || !!s.links.length}>
        <summary>Advanced · Plaid</summary>
        <div className="stack-sm">
          <p>
            {s.plaid.configured
              ? s.plaid.env === 'sandbox'
                ? 'Plaid sandbox · test records only'
                : s.plaid.used + ' of 10 trial slots created by this connector.'
              : 'For people who run a private Plaid connector. SimpleFIN works without one.'}
          </p>
          <div className="between wrap">
            <small>
              {connected.length} of {Math.min(10, p.institutionCount)} planned Plaid connections
            </small>
            <Count
              limit={10}
              value={Math.min(10, p.institutionCount)}
              set={(institutionCount) => save({ institutionCount })}
            />
          </div>
          <div className="row wrap">
            <button className="btn" onClick={() => open({ type: 'connect' })}>
              <Landmark size={16} />
              {s.plaid.pending
                ? 'Resume connection'
                : s.plaid.configured
                  ? 'Add institution'
                  : 'Connect with Plaid'}
            </button>
            {connected.length > 0 && s.plaid.configured && (
              <button disabled={busy} className="btn" onClick={() => sync()}>
                <RefreshCw size={15} className={cx(busy && 'spin')} />
                Sync all
              </button>
            )}
          </div>
        </div>
      </details>
      {!s.plaid.configured && !!s.links.length && (
        <p>Pair your private connector again to resume syncing these accounts.</p>
      )}
      {s.links.map((l) => (
        <Section
          title={l.name}
          key={l.id}
          action={
            l.connected ? (
              s.plaid.configured ? (
                <button className="btn" disabled={busy} onClick={() => sync(l.id)}>
                  <RefreshCw size={15} />
                  Sync
                </button>
              ) : (
                <small>Pair connector</small>
              )
            ) : (
              <small>Disconnected</small>
            )
          }
        >
          <p className={l.error ? 'red' : ''}>
            {l.error || l.status}
            {l.synced && ' · Last sync ' + new Date(l.synced).toLocaleString()}
          </p>
          {s.accounts
            .filter((a) => a.item === l.id)
            .map((a) => (
              <AccountRow key={a.id} id={a.id} remove={!l.connected ? () => confirm(a.id) : undefined} />
            ))}
          {l.connected && s.plaid.configured && (
            <div className="row spaced">
              <button
                className="link"
                onClick={async () => {
                  const r = await act('start', { id: l.id })
                  if (r) open({ type: 'connect', link: r.url })
                }}
              >
                Reconnect
              </button>
              <button className="link red" onClick={() => confirm('bank:' + l.id)}>
                Disconnect
              </button>
            </div>
          )}
        </Section>
      ))}
      {s.accounts
        .filter((a) => a.source === 'Manual')
        .map((a) => (
          <Section
            key={a.id}
            title="Local account"
            action={
              <button className="btn" onClick={() => open({ type: 'entry' })}>
                Add transaction
              </button>
            }
          >
            <AccountRow id={a.id} />
          </Section>
        ))}
      {s.accounts.some((a) => a.source === 'CSV') && (
        <Section title="Imported files">
          {s.accounts
            .filter((a) => a.source === 'CSV')
            .map((a) => (
              <AccountRow key={a.id} id={a.id} remove={() => confirm(a.id)} />
            ))}
        </Section>
      )}
      {!s.model.chat && (
        <Section title="Optional setup">
          <div className="setting-line">
            <BrainCircuit />
            <div>
              <b>Use your own model</b>
              <small>Analysis and chat run offline until you connect one.</small>
            </div>
            <button className="btn" onClick={() => open({ type: 'model' })}>
              Choose model
            </button>
          </div>
          <PasskeyPanel />
        </Section>
      )}
      {del && (
        <div className="backdrop">
          <Sheet
            title={del.startsWith('bank:') ? 'Disconnect this bank?' : 'Delete local account?'}
            onClose={() => confirm('')}
          >
            <p>
              {del.startsWith('bank:')
                ? 'This revokes access. Your existing transactions stay here. A trial slot is not restored.'
                : 'This removes the local account, its transactions, related charts and all saved reports. It cannot be undone.'}
            </p>
            <div className="actions spaced">
              <button className="btn" onClick={() => confirm('')}>
                Cancel
              </button>
              <button
                className="btn danger"
                disabled={busy}
                onClick={async () => {
                  const bank = del.startsWith('bank:')
                  if (await act(bank ? 'disconnect' : 'deleteAccount', { id: bank ? del.slice(5) : del }))
                    confirm('')
                }}
              >
                {del.startsWith('bank:') ? 'Disconnect' : 'Delete account'}
              </button>
            </div>
          </Sheet>
        </div>
      )}
    </>
  )
}
function AccountRow({ id, remove }: { id: string; remove?: () => void }) {
  const { s, rows, open, act, busy } = useApp(),
    a = s.accounts.find((a) => a.id === id)!
  const list = rows.filter((r) => r.account === id)
  return (
    <div className="setting-line">
      <Merchant name={a.bank} />
      <button className="labeled" onClick={() => open({ type: 'transactions', rows: list, title: a.name })}>
        <b>
          {a.name} {a.mask && '•• ' + a.mask}
        </b>
        <small>
          {list.length} transactions · {a.currency}
          {list.length > 0 &&
            a.source === 'SimpleFIN' &&
            ' · Earliest saved ' +
              fmt(list.at(-1)!.date, { month: 'short', day: 'numeric', year: 'numeric' })}
          {a.source === 'SimpleFIN' &&
            (!s.simplefin.connected || !s.simplefin.selected.includes(id)) &&
            ' · Sync off'}
        </small>
      </button>
      {!s.demo && a.source !== 'Manual' && (
        <select
          disabled={busy}
          aria-label={'Account type for ' + a.name}
          value={a.creditCard === undefined ? 'auto' : a.creditCard ? 'card' : 'bank'}
          onChange={(e) =>
            act(
              'cardType',
              { id, creditCard: e.target.value === 'auto' ? undefined : e.target.value === 'card' },
              'Account type updated',
            )
          }
        >
          <option value="auto">
            Auto · {isCardAccount({ ...a, creditCard: undefined }) ? 'Credit card' : 'Bank'}
          </option>
          <option value="card">Credit card</option>
          <option value="bank">Bank / other</option>
        </select>
      )}
      {remove && <IconButton icon={Trash2} label={'Remove ' + a.name} onClick={remove} />}
      <IconButton
        icon={ChevronRight}
        label={'View ' + a.name}
        onClick={() => open({ type: 'transactions', rows: list, title: a.name })}
      />
    </div>
  )
}

export function Connect({ initial = '' }: { initial?: string }) {
  const { s, p, act, close, busy, toast } = useApp()
  const [url, set] = useState(s.plaid.url || ''),
    [key, enter] = useState(''),
    [consent, trust] = useState(false)
  const [editing, edit] = useState(false)
  const [country, choose] = useState(s.plaid.url ? s.plaid.country : p.currency === 'CAD' ? 'CA' : 'US'),
    [link, setLink] = useState(initial),
    [duplicate, confirm] = useState('')
  const [count, change] = useState(Math.min(10, p.institutionCount)),
    [message, note] = useState('')
  const n = s.links.filter((l) => l.connected).length
  async function finish(allowDuplicate = false) {
    const result = await act('finish', { allowDuplicate })
    if (!result) return
    if (result.waiting) note('Waiting for Plaid. Finish signing in, then check again.')
    if (result.expired) {
      setLink('')
      note('The session ended. Start a new connection.')
    }
    if (result.duplicate) confirm(result.duplicate)
    if (result.linked) {
      const r = await act('sync', { id: result.linked, rev: result.state.rev })
      toast(
        r?.failed
          ? 'Connected. Review the sync status in Accounts.'
          : 'Connected. Plaid may take a few minutes to return history.',
      )
      close()
    }
  }
  const start = async () => {
    let rev = s.rev
    if (count !== Math.min(p.institutionCount, 10)) {
      const res = await act('preferences', { patch: { institutionCount: count } })
      if (!res) return
      rev = res.state.rev
    }
    const res = await act('start', { rev })
    if (res) setLink(res.url)
  }
  return (
    <Sheet title="Connect with Plaid">
      <div className="stack">
        <div className="callout">
          <ShieldCheck size={20} />
          Only transaction access is requested. Bank sign-in happens on Plaid’s site. Never enter a bank
          password or Plaid developer secret here.
        </div>
        {!s.plaid.configured || editing ? (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              if (await act('pair', { url, key, country, consent }, 'Connector paired')) {
                enter('')
                edit(false)
              }
            }}
          >
            <div>
              <h2>Pair your connector</h2>
              <p>
                Use your private Folio connector to keep Plaid keys outside Chrome. It receives transaction
                data when you sync.
              </p>
            </div>
            <details>
              <summary>How do I get a connector?</summary>
              <p>
                Use the connector guide included with Folio to run your own instance. Add your developer
                credentials there and use its address and pairing key below. Eligible US and Canadian trial
                projects get up to ten connections across the project.
              </p>
              <div className="row wrap">
                <a target="_blank" rel="noreferrer" href="connector.html">
                  Setup guide ↗
                </a>
                <a target="_blank" rel="noreferrer" href="https://dashboard.plaid.com/">
                  Plaid Dashboard ↗
                </a>
              </div>
            </details>
            <Field label="Connector URL">
              <input
                placeholder="https://your-connector.workers.dev"
                type="url"
                value={url}
                required
                onChange={(e) => {
                  set(e.target.value)
                  trust(false)
                }}
              />
            </Field>
            <Field label="Pairing key">
              <input
                required
                minLength={32}
                type="password"
                placeholder="Your connector’s private key"
                autoComplete="off"
                value={key}
                onChange={(e) => enter(e.target.value)}
              />
            </Field>
            <Field label="Institution country">
              <select value={country} onChange={(e) => choose(e.target.value as 'US' | 'CA')}>
                <option value="US">United States</option>
                <option value="CA">Canada</option>
              </select>
            </Field>
            <Switch
              label="I trust this connector"
              hint="Use only your own deployment. It can read your bank feed."
              checked={consent}
              onChange={trust}
            />
            <Submit disabled={!consent}>Pair connector</Submit>
            {editing && (
              <button
                type="button"
                className="link"
                onClick={() => {
                  enter('')
                  edit(false)
                }}
              >
                Cancel
              </button>
            )}
          </form>
        ) : (
          <>
            <div className="between">
              <h2>{s.plaid.env === 'sandbox' ? 'Sandbox · test data' : 'Live connections'}</h2>
              <b>{n} linked</b>
            </div>
            <div className="between">
              Institution target
              <Count value={count} set={change} limit={10} />
            </div>
            <p>
              {s.plaid.env === 'production'
                ? s.plaid.used +
                  ' trial slots used here. Removing or duplicating a link does not restore a slot. Check your full count in Plaid.'
                : 'Use a Plaid sandbox institution for testing. Use a separate connector for production.'}
            </p>
            {duplicate ? (
              <>
                <div className="callout warning">
                  {duplicate} is already linked. Continue only if this is another login. This can use another
                  trial slot.
                </div>
                <button className="btn" onClick={() => finish(true)}>
                  Link a different login
                </button>
              </>
            ) : link ? (
              <a className="btn primary" href={link} target="_blank" rel="noopener noreferrer">
                Open Plaid sign-in <ExternalLink size={16} />
              </a>
            ) : (
              !s.plaid.pending && (
                <button
                  className="btn primary"
                  disabled={busy || count <= n || (s.plaid.env === 'production' && s.plaid.used >= 10)}
                  onClick={start}
                >
                  Start secure connection
                </button>
              )
            )}
            {s.plaid.pending && !link && !duplicate && (
              <button
                className="btn primary"
                disabled={busy}
                onClick={async () => {
                  const res = await act('resume')
                  if (res?.url) setLink(res.url)
                  else if (res?.expired) note('The session expired. Start a new connection.')
                }}
              >
                Resume Plaid sign-in
              </button>
            )}
            {s.plaid.pending && (
              <>
                {!duplicate && (
                  <button className="btn" disabled={busy} onClick={() => finish()}>
                    I’ve finished · Check status
                  </button>
                )}
                <button
                  className="link"
                  disabled={busy}
                  onClick={async () => {
                    if (await act('cancel')) {
                      setLink('')
                      confirm('')
                      note('')
                    }
                  }}
                >
                  Cancel connection
                </button>
              </>
            )}
            {message && <p role="status">{message}</p>}
            {!s.plaid.pending && (
              <button
                className="link"
                onClick={() => {
                  edit(true)
                  trust(false)
                }}
              >
                Update connector address or pairing key
              </button>
            )}
            {!n && !s.plaid.pending && (
              <button className="link" onClick={() => act('unlinkConnector')}>
                Forget connector
              </button>
            )}
          </>
        )}
      </div>
    </Sheet>
  )
}
