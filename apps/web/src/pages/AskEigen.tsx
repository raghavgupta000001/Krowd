import { useRef, useState } from 'react'
import { ArrowUpRight, ChevronDown, Send, Sparkles } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Answer } from '@eigen/contracts'
import { api, message } from '@/lib/api'
import { when } from '@/lib/catalog'

type Scope = { eventId?: string; campus?: string; category?: string; from?: string; until?: string }
const suggestions = ['Tech events for pairs', 'What’s open now?', 'Find a concert']

export default function AskEigen({ scope, initial = '' }: { scope: Scope; initial?: string }) {
  const questions = scope.eventId
    ? ['Where is it?', 'Can I join alone?', 'How many seats are left?', 'When does it start?']
    : suggestions
  const [preference, prefer] = useState('')
  const [question, setQuestion] = useState(initial)
  const [result, setResult] = useState<Answer>()
  const [state, setState] = useState<'search' | 'model'>()
  const [error, fail] = useState('')
  const [fallback, showFallback] = useState(false)
  const sequence = useRef(0)
  function change(text: string) {
    sequence.current++
    setQuestion(text)
    prefer('')
    setResult(undefined)
    setState(undefined)
    fail('')
    showFallback(false)
  }
  async function ask(text: string, useModel = false) {
    if (!useModel) change(text)
    const id = ++sequence.current
    fail('')
    showFallback(false)
    setState(useModel ? 'model' : 'search')
    try {
      const next = await api<Answer>('/assistant', 'POST', {
        ...scope,
        question: text.trim(),
        offset: -new Date().getTimezoneOffset(),
        useModel,
        preference: useModel ? preference.trim() || undefined : undefined,
      })
      if (id !== sequence.current) return
      setResult(next)
      showFallback(useModel && next.mode === 'catalog' && next.sources.length > 0)
    } catch (err) {
      if (id === sequence.current) fail(message(err))
    } finally {
      if (id === sequence.current) setState(undefined)
    }
  }
  return (
    <details className="ask-eigen">
      <summary>
        <span className="ask-symbol">
          <Sparkles size={18} />
        </span>
        <strong>Ask Eigen</strong>
        <span className="ask-hint">
          {scope.eventId ? 'Ask about this event' : 'Find events by interest, date or team size'}
        </span>
        <ChevronDown size={18} className="ml-auto shrink-0" />
      </summary>
      <div className="stack px-4 pb-5 sm:px-5">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (question.trim().length >= 2) void ask(question)
          }}
        >
          <input
            type="text"
            value={question}
            onChange={(e) => change(e.target.value)}
            aria-label="Ask about public events"
            placeholder={
              scope.eventId ? 'When does registration close?' : 'What can I join this weekend?'
            }
            required
            minLength={2}
            maxLength={240}
            autoComplete="off"
          />
          <button
            type="submit"
            disabled={question.trim().length < 2 || !!state}
            aria-label="Send question"
          >
            <Send size={17} />
          </button>
        </form>
        <div className="flex flex-wrap gap-2">
          {questions.map((text) => (
            <button className="ask-chip" key={text} onClick={() => void ask(text)}>
              {text}
            </button>
          ))}
        </div>
        {!scope.eventId && !!Object.keys(scope).length && (
          <p className="text-sm">Using your selected catalog filters.</p>
        )}
        {error && <p role="alert">{error}</p>}
        <div aria-live="polite" className="grid gap-3">
          {state && (
            <p role="status">
              {state === 'search'
                ? 'Checking public events…'
                : 'Choosing a match with local AI. This can take up to a minute…'}
            </p>
          )}
          {result && (
            <>
              <div className="flex items-center gap-3 flex-wrap justify-between">
                <strong>{result.message}</strong>
                <span className="eyebrow">
                  {result.mode === 'local' ? 'Local AI · Qwen' : 'Public catalog'}
                </span>
              </div>
              <ol className="grid gap-2">
                {result.sources.map((source, i) => (
                  <li key={source.id}>
                    <Link className="ask-source" to={'/events/' + source.id}>
                      <span className="ask-index">{i + 1}</span>
                      <div className="grid gap-1 min-w-0">
                        <strong>{source.title}</strong>
                        <span className="ask-meta">
                          {when(source.startsAt)} · {source.campus}
                        </span>
                        {source.facts.map((fact) => (
                          <span key={fact}>{fact}</span>
                        ))}
                      </div>
                      <ArrowUpRight size={18} className="shrink-0" />
                    </Link>
                  </li>
                ))}
              </ol>
              {fallback && (
                <p>Local AI is busy or unavailable. Showing the latest catalog matches.</p>
              )}
              {!scope.eventId && result.canRefine && result.mode === 'catalog' && (
                <div className="flex flex-wrap gap-3 items-center">
                  <input
                    className="ask-preference"
                    type="text"
                    maxLength={100}
                    value={preference}
                    onChange={(e) => prefer(e.target.value)}
                    disabled={!!state}
                    aria-label="Preference for local AI"
                    placeholder="Optional preference, e.g. I like building apps"
                  />
                  <button
                    className="ask-chip inline-flex items-center gap-2"
                    disabled={!!state}
                    onClick={() => void ask(question, true)}
                  >
                    <Sparkles size={15} /> Get a local AI pick
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        <p className="ask-meta">
          Answers use public listings. Keep personal details out of questions. Availability can
          change.
        </p>
      </div>
    </details>
  )
}
