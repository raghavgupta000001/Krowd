import { Link } from 'react-router-dom'

const events = [
  {
    name: 'Code Sprint',
    time: '10:00 AM',
    venue: 'Computer Lab',
    format: 'Individual',
    description: 'Solve as many programming challenges as you can in 90 minutes.',
  },
  {
    name: 'Campus Quiz',
    time: '2:00 PM',
    venue: 'Auditorium',
    format: 'Teams of two',
    description: 'Bring a teammate for three rounds of science, culture and campus trivia.',
  },
]

export default function DashboardPreview() {
  return (
    <main className="preview">
      <header>
        <strong>IIIT Kota</strong>
        <Link to="/">Back to Eigen</Link>
      </header>
      <p>Local preview · Sample events only</p>
      <h1>Event dashboard</h1>
      <h2>Today’s schedule</h2>
      {events.map((event) => (
        <details key={event.name}>
          <summary>
            <strong>{event.name}</strong> · {event.time}
          </summary>
          <p>
            {event.venue} · {event.format}
          </p>
          {event.description}
        </details>
      ))}
    </main>
  )
}
