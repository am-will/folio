import { useState, useRef, useEffect, type Dispatch, type SetStateAction } from 'react'
import {
  ArrowUp,
  ChartColumn,
  ArrowRight,
  ArrowUpRight,
  Lightbulb,
  Repeat2,
  Square,
  X,
  SlidersHorizontal,
  Trash2,
  Settings2,
  ChevronRight,
  ListFilter,
} from 'lucide-react'
import { useApp } from './context'
import { IconButton, Star, cx } from './ui'
import { CustomGraph } from './charts'
import { monthName } from '../shared/math'
import { remoteModel } from './network'
import type { Message } from '../shared/types'
const prompts = [
  ['What changed since last month?', Lightbulb],
  ['Graph my spending over six months', ChartColumn],
  ['Which subscriptions and bills recur?', Repeat2],
  ['Where could I save money?', SlidersHorizontal],
  ['Check for duplicate charges', ListFilter],
] as const
type Props = {
  initial: { q: string; send: boolean }
  messages: Message[]
  setMessages: Dispatch<SetStateAction<Message[]>>
  hide: () => void
}
function RichText({ content }: { content: string }) {
  return (
    <div className="chat-text">
      {content
        .split(/(\*\*[^*]+\*\*)/)
        .map((s, i) => (s.startsWith('**') ? <strong key={i}>{s.slice(2, -2)}</strong> : s))}
    </div>
  )
}
export function Chat({ initial, messages, setMessages, hide }: Props) {
  const { open, s, month, rows, run, toast } = useApp()
  const [input, set] = useState(''),
    [loading, wait] = useState(false)
  const container = useRef<HTMLDivElement>(null),
    control = useRef<AbortController | null>(null),
    inputBox = useRef<HTMLTextAreaElement>(null)
  const remote = remoteModel(s.model)
  async function ask(q: string) {
    const text = q.trim()
    if (!text || loading) return
    const controller = new AbortController()
    control.current = controller
    wait(true)
    set('')
    setMessages((old) => [...old, { role: 'user', text }])
    try {
      const reply = await run('chat', { text, history: messages, month, signal: controller.signal })
      if (!controller.signal.aborted)
        setMessages((old) => [...old, { ...reply, month: reply.month || month }])
    } catch (e: any) {
      if (!controller.signal.aborted) toast(e.message, true)
    } finally {
      wait(false)
      control.current = null
      inputBox.current?.focus()
    }
  }
  useEffect(
    () => () => {
      control.current?.abort()
    },
    [],
  )
  useEffect(() => {
    if (initial.send && initial.q && !remote) ask(initial.q)
    else set(initial.q)
    inputBox.current?.focus()
  }, [initial])
  useEffect(() => {
    if (container.current) container.current.scrollTop = container.current.scrollHeight
  }, [messages, loading])
  return (
    <aside className="chat" aria-label="Ask Folio">
      <div className="sheet-header">
        <Star size={19} />
        <h2>Ask Folio</h2>
        {messages.length > 0 && (
          <IconButton
            icon={Trash2}
            label="Clear conversation"
            disabled={loading}
            onClick={() => setMessages([])}
          />
        )}
        <IconButton icon={Settings2} label="Model settings" onClick={() => open({ type: 'model' })} />
        <IconButton icon={X} label="Close chat" className="circle" onClick={hide} />
      </div>
      <div className="chat-status">
        <button onClick={() => open({ type: 'model' })}>
          <i className={cx(remote && 'remote')} />
          <span className="truncate">
            {s.model.chat ? (remote ? 'Remote · ' : '') + s.model.chat : 'Offline analysis'}
          </span>
          <ChevronRight size={12} />
        </button>
        <small>{monthName(month, true)}</small>
      </div>
      <div className="conversation" ref={container} aria-live="polite">
        {!messages.length && (
          <div className="starter">
            <span className="orb">
              <Star size={32} />
            </span>
            <h2>What would you like to know?</h2>
            <p>
              {s.model.chat
                ? 'Ask about any period, category or merchant.'
                : 'Explore your records with built-in calculations, or connect a model for open-ended questions.'}
            </p>
            {prompts.map(([q, Icon]) => (
              <button className="prompt" key={q} onClick={() => (remote ? set(q) : ask(q))}>
                <Icon size={17} />
                <span>{q}</span>
                <ArrowUpRight size={15} />
              </button>
            ))}
          </div>
        )}
        {messages.map((msg, i) => {
          const ids = new Set(msg.ids)
          return (
            <div className={cx('bubble', msg.role)} key={i}>
              {msg.role === 'assistant' && (
                <div className="source">
                  <Star size={15} />
                  {msg.source}
                </div>
              )}
              {msg.warning && <small className="block red">{msg.warning}</small>}
              <RichText content={msg.text} />
              {msg.calculation && (
                <details>
                  <summary>Check calculations</summary>
                  <RichText content={msg.calculation} />
                </details>
              )}
              {msg.chart && (
                <div className="chat-chart">
                  <h3>{msg.chart.title}</h3>
                  <CustomGraph spec={msg.chart} periodMonth={msg.month} />
                  <button className="link" onClick={() => open({ type: 'chart', chart: msg.chart })}>
                    Customize chart <ArrowRight size={14} />
                  </button>
                </div>
              )}
              {ids.size > 0 && (
                <button
                  className="link"
                  onClick={() =>
                    open({
                      type: 'transactions',
                      title: 'Supporting transactions',
                      rows: rows.filter((r) => ids.has(r.id)),
                    })
                  }
                >
                  See {ids.size} transactions <ChevronRight size={14} />
                </button>
              )}
            </div>
          )
        })}
        {loading && (
          <div className="thinking">
            <Star size={16} /> Reviewing records <i />
            <i />
            <i />
          </div>
        )}
      </div>
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault()
          ask(input)
        }}
      >
        {remote && (
          <small className="red">
            This sends your question and selected records to {new URL(s.model.url).host}.
          </small>
        )}
        <div>
          <textarea
            aria-label="Ask about your money"
            ref={inputBox}
            rows={2}
            maxLength={3000}
            placeholder="Ask about your money…"
            value={input}
            onChange={(e) => set(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                ask(input)
              }
            }}
          />
          {loading ? (
            <IconButton icon={Square} label="Stop response" onClick={() => control.current?.abort()} />
          ) : (
            <button aria-label="Send" disabled={!input.trim()}>
              <ArrowUp size={18} />
            </button>
          )}
        </div>
        <small>
          {s.model.chat
            ? 'Verify AI answers against the supporting records.'
            : 'Built-in reports · No model connected'}
        </small>
      </form>
    </aside>
  )
}
