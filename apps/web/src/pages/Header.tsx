import Shortcuts from './Shortcuts'
import { Asterisk, Bookmark, Building2, Compass, Ticket, ArrowUpRight } from 'lucide-react'
import { Link, NavLink } from 'react-router-dom'
import type { Change, Profile } from '@/lib/api'

export default function Header({
  profile,
  manage,
  studio,
  checkIn,
  count,
  change,
}: {
  profile?: Profile
  manage?: boolean
  studio?: boolean
  checkIn?: boolean
  count: number
  change: Change
}) {
  return (
    <header className="topbar">
      <div className="shell">
        <Link to="/" className="brand">
          <Asterisk strokeWidth={3.5} />
          Krowd
        </Link>
        <nav aria-label="Primary">
          <NavLink to="/">
            <Compass size={17} />
            Discover
          </NavLink>
          <NavLink to="/campuses">
            <Building2 size={17} />
            Colleges
          </NavLink>
          <NavLink to="/saved">
            <Bookmark size={17} />
            Saved
          </NavLink>
          <NavLink to="/my-events">
            <Ticket size={17} />
            My events
          </NavLink>
          {checkIn && !studio && <NavLink to="/attendance">Check-in</NavLink>}
          {studio && <NavLink to="/studio">Studio</NavLink>}
        </nav>
        <div className="nav-action">
          <Shortcuts studio={studio} manage={manage} />
          {profile ? (
            <details>
              <summary>{profile.name.slice(0, 16)} ▾</summary>
              <div
                className="menu"
                onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}
              >
                {checkIn && <Link to="/attendance">Check-in</Link>}
                <Link to="/profile">Profile</Link>
                <Link to="/invites">Invitations ({count})</Link>
                {manage && <Link to="/manage">Manage</Link>}
                {profile.superAdmin && <Link to="/operations">Operations</Link>}
                <button onClick={() => change('/auth/logout')}>Sign out</button>
              </div>
            </details>
          ) : (
            <Link className="flex items-center gap-2" to="/login">
              Sign in <ArrowUpRight size={16} />
            </Link>
          )}
        </div>
      </div>
    </header>
  )
}
