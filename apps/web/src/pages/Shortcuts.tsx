import { Moon, Sun, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

export default function Shortcuts({ studio, manage }: { studio?: boolean; manage?: boolean }) {
  const [dark, setDark] = useState(() => localStorage.getItem('eigen-theme') === 'dark')
  const [term, setTerm] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const navigate = useNavigate()
  useEffect(() => {
    document.documentElement.classList.toggle('night', dark)
    localStorage.setItem('eigen-theme', dark ? 'dark' : 'light')
    return () => document.documentElement.classList.remove('night')
  }, [dark])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setTerm('')
        dialog.current?.showModal()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  const links = [
    ['Discover', '/'],
    ['Colleges', '/campuses'],
    ['My events', '/my-events'],
    ['Saved', '/saved'],
    ['Profile', '/profile'],
    ['Invitations', '/invites'],
  ]
  if (studio) links.push(['Studio', '/studio'])
  if (manage) links.push(['Manage', '/manage'])
  const go = (path: string) => {
    dialog.current?.close()
    navigate(path)
  }
  return (
    <>
      <button aria-label={dark ? 'Light mode' : 'Dark mode'} onClick={() => setDark(!dark)}>
        {dark ? <Sun size={19} /> : <Moon size={19} />}
      </button>
      <dialog ref={dialog} className="palette" aria-label="Quick navigation">
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            go('/?q=' + encodeURIComponent(term.trim()))
          }}
        >
          <input
            ref={input}
            className="flex-1 p-3 min-w-0"
            placeholder="Search events or jump to a page"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            maxLength={100}
          />
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </form>
        {term && (
          <button onClick={() => go('/?q=' + encodeURIComponent(term.trim()))}>
            Search events for “{term}”
          </button>
        )}
        {links
          .filter(([name]) => name?.toLowerCase().includes(term.toLowerCase()))
          .map(([name, path]) => (
            <button key={path} onClick={() => go(path!)}>
              {name}
            </button>
          ))}
      </dialog>
    </>
  )
}
