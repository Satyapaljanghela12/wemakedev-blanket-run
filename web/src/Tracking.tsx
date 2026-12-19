import { useId, useRef, useEffect, useState } from 'react'
import { ArrowRight, Navigation, MapPinned } from 'lucide-react'
import type { PickupResponse } from './api'
import './tracking.css'

// Synthetic street geometry. No device coordinates or routing services.
// All routes cross the same bridge. The seed IDs choose distinct access roads.
const origins = [
  { pin: [90, 288], path: 'M90 288 H184 Q198 288 198 274 V208 Q198 194 212 194', km: 1.4 },
  { pin: [198, 288], path: 'M198 288 H296 Q310 288 310 274', km: 1 },
  { pin: [90, 194], path: 'M90 194', km: 1.1 },
  { pin: [198, 105], path: 'M198 105 V180 Q198 194 212 194', km: 1 },
]
const destinations = [
  {
    pin: [670, 91],
    path: 'H462 Q476 128 476 142 V202 Q476 216 490 216 H548 Q562 216 562 202 V105 Q562 91 576 91 H670',
    km: 1.7,
  },
  { pin: [670, 216], path: 'H462 Q476 128 476 142 V202 Q476 216 490 216 H670', km: 1.2 },
  { pin: [562, 288], path: 'H548 Q562 128 562 142 V288', km: 1.1 },
  { pin: [670, 288], path: 'H462 Q476 128 476 142 V274 Q476 288 490 288 H670', km: 1.5 },
]
function demoRoute(trip: PickupResponse) {
  const index = (id: string | undefined) => (id ? id.charCodeAt(id.length - 1) % 4 : 0)
  const start = origins[index(trip.pointId)]
  const end = destinations[index(trip.requestId)]
  const turn = start === origins[1] ? '' : ' H296 Q310 194 310 180'
  return {
    street: start.path + turn + ' V142 Q310 128 324 128 ' + end.path,
    pins: [start.pin, end.pin],
    distance: start.km + 0.5 + end.km,
  }
}

function TripMap({ progress, street, pins }: { progress: number } & ReturnType<typeof demoRoute>) {
  const id = useId()
  const path = useRef<SVGPathElement>(null)
  const van = useRef<SVGGElement>(null)
  useEffect(() => {
    const route = path.current!
    const point = route.getPointAtLength(route.getTotalLength() * progress)
    van.current!.setAttribute('transform', 'translate(' + point.x + ' ' + point.y + ')')
  }, [progress, street])
  return (
    <svg
      className="trip-map"
      viewBox="0 0 760 370"
      role="img"
      aria-label="Simulated trip from collection point A to shelter B"
    >
      <defs>
        <pattern id={id + '-block'} width="112" height="88" patternUnits="userSpaceOnUse" x="30" y="24">
          <rect width="112" height="88" fill="#ebeeeb" />
          <path d="M0 0H112M0 0V88" stroke="white" strokeWidth="10" />
          <g fill="#dfe4e3">
            <rect x="12" y="11" width="43" height="23" rx="3" />
            <rect x="62" y="11" width="36" height="23" rx="3" />
            <rect x="12" y="42" width="26" height="34" rx="3" />
            <rect x="45" y="42" width="53" height="34" rx="3" />
          </g>
        </pattern>
        <pattern id={id + '-grove'} width="43" height="36" patternUnits="userSpaceOnUse">
          <rect width="43" height="36" fill="#c9e8d0" />
          <circle cx="12" cy="10" r="5" fill="#aed9ba" />
          <circle cx="31" cy="26" r="7" fill="#b5dfbf" />
        </pattern>
        <path id={id + '-river'} d="M339 -35C335 28 435 72 393 164S380 298 443 405" />
        <path
          id={id + '-streets'}
          d="M-10 288H332 M415 288H770 M90 171V390 M198 -10V390 M-10 194H333 M310 -10V390 M282 128H780 M476 -10V390 M448 216H770 M562 -10V390 M448 91H770 M670 -10V390 M-10 133L280 -10 M513 390L770 182 M-10 335H338"
        />
        <filter id={id + '-lift'} x="-50%" y="-50%" width="200%" height="200%">
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#16394f" floodOpacity=".24" />
        </filter>
      </defs>
      <rect width="760" height="370" fill={'url(#' + id + '-block)'} />
      <path
        d="M0 0H259L0 133Z M0 150L185 55V179H0Z M570 140H657V206H570Z M675 229L760 161V370H675Z M208 304H299V370H208Z"
        fill={'url(#' + id + '-grove)'}
      />
      <path
        d="M-4 182Q170 151 178 46 M26 33Q74 37 101 102 M222 370L289 302M609 136V210"
        stroke="#f6fff3"
        strokeWidth="4"
        fill="none"
      />
      <g fill="none">
        <use href={'#' + id + '-river'} stroke="#f9fcf7" strokeWidth="72" />
        <use href={'#' + id + '-river'} stroke="#a6d7f1" strokeWidth="60" />
        <use href={'#' + id + '-river'} stroke="#b8e2f7" strokeWidth="44" />
        <use href={'#' + id + '-streets'} stroke="#d1d9da" strokeWidth="17" />
        <use href={'#' + id + '-streets'} stroke="#fff" strokeWidth="14" />
        <path
          d="M-10 288H330M448 91H770M513 390L770 182M-10 133L280 -10"
          stroke="#f8de9b"
          strokeWidth="7"
        />
      </g>
      <g className="place-names" textAnchor="middle">
        <text x="87" y="147" fill="#4a815e">
          Cedar Park
        </text>
        <text x="253" y="70">
          North Hill
        </text>
        <text x="667" y="329">
          East End
        </text>
        <text x="272" y="253">
          Market
        </text>
        <text x="399" y="330" transform="rotate(64 399 330)" fill="#397595">
          Blue River
        </text>
      </g>
      <g fill="none" strokeLinecap="round">
        <path d={street} stroke="#fff" strokeWidth="16" />
        <path ref={path} d={street} stroke="#08736c" strokeWidth="9" />
        <path
          d={street}
          pathLength="1"
          stroke="#8dbab8"
          strokeWidth="9"
          strokeDasharray={progress + ' 1'}
        />
      </g>
      {pins.map(([x, y], i) => (
        <g
          key={i}
          transform={'translate(' + x + ' ' + y + ')'}
          fill={i ? '#d45131' : '#2667a4'}
          filter={'url(#' + id + '-lift)'}
        >
          <circle r="8" stroke="white" strokeWidth="4" />
          <path
            d="M0 -8C-5 -14 -22 -30 -22 -41A22 22 0 1 1 22 -41C22 -30 5 -14 0 -8"
            stroke="white"
            strokeWidth="3"
          />
          <text textAnchor="middle" y="-34" fontWeight="800" fontSize="22" fill="white">
            {i ? 'B' : 'A'}
          </text>
        </g>
      ))}
      <g ref={van} className="volunteer-marker">
        <circle r="40" fill="#08736c" opacity=".16" />
        <circle r="27" stroke="#fff" strokeWidth="4" fill="#10465a" filter={'url(#' + id + '-lift)'} />
        <g transform="translate(-18 -12)">
          <path fill="#ff7756" d="M20 5h8l6 9h2v7H19Z" />
          <path fill="#fff" d="M24 8h3l4 6h-7Z" />
          <rect width="22" height="20" fill="#ff6044" rx="3" />
          <path fill="white" d="M11 7C6 1 1 9 11 15 21 9 16 1 11 7" />
          <g fill="#173c51" stroke="#fff" strokeWidth="2">
            <circle cx="7" cy="21" r="3.7" />
            <circle cx="28" cy="21" r="3.7" />
          </g>
        </g>
      </g>
    </svg>
  )
}

export function assignee(p: PickupResponse) {
  if (!('claimedBy' in p) || !p.claimedBy) return ''
  // Older local records only stored the fictional account ID.
  const username =
    p.volunteerName || (['maya', 'arjun'].includes(p.claimedBy) ? p.claimedBy : 'Volunteer')
  return username.charAt(0).toUpperCase() + username.slice(1)
}

export function TripTracker({ trip }: { trip: PickupResponse }) {
  const route = demoRoute(trip)
  // updatedAt is the committed claim time for this version. Opening a board
  // or switching accounts must never restart an active route.
  const started = Date.parse(trip.updatedAt)
  const duration = Math.round(route.distance * 45000)
  const [now, setNow] = useState(Date.now)
  const progress = Math.max(0, Math.min(1, (now - started) / duration))
  const arrived = progress >= 1
  useEffect(() => {
    if (arrived) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const timer = window.setInterval(
      () => {
        if (!document.hidden) setNow(Date.now())
      },
      reduced ? 5000 : 400,
    )
    return () => clearInterval(timer)
  }, [arrived])
  const seconds = Math.ceil(((1 - progress) * duration) / 1000)
  const distance = (1 - progress) * route.distance
  const name = assignee(trip)
  return (
    <div className="tracker">
      <div className="track-head">
        {name ? (
          <div className="assigned">
            <span className="avatar">{name.charAt(0)}</span>
            <div>
              <small>Assigned volunteer</small>
              <strong>{name}</strong>
            </div>
          </div>
        ) : (
          <strong>Your route</strong>
        )}
        <span className="track-state">
          <Navigation />
          {arrived ? 'At shelter' : progress < 0.025 ? 'At pickup' : 'On the way'}
        </span>
      </div>
      <div className="street-map">
        <TripMap progress={progress} {...route} />
        <span className="sim-tag">Simulated</span>
      </div>
      {name && (
        <div className="track-stops">
          <span>
            <b>A</b>
            {trip.pointName}
          </span>
          <ArrowRight />
          <span>
            <b>B</b>
            {trip.requestName}
          </span>
        </div>
      )}
      <div className="track-data">
        <div>
          <small>ETA</small>
          <strong>
            {arrived
              ? 'Arrived'
              : Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's'}
          </strong>
        </div>
        <div>
          <small>Distance left</small>
          <strong>
            {distance >= 1 ? distance.toFixed(2) + ' km' : Math.ceil(distance * 1000) + ' m'}
          </strong>
        </div>
        <div>
          <small>Blankets</small>
          <strong>{trip.quantity}</strong>
        </div>
      </div>
      {arrived && <p className="awaiting">Awaiting delivery confirmation from {name || 'you'}.</p>}
    </div>
  )
}

export function ActiveTrips({ pickups }: { pickups: PickupResponse[] }) {
  const active = pickups.filter((p) => p.status === 'CLAIMED')
  if (!active.length) return null
  return (
    <section className="panel active-trips" aria-label="Volunteer tracking">
      <div className="sectionHead">
        <h2>
          <span className="symbol">
            <MapPinned />
          </span>
          Active deliveries <span className="trip-count">{active.length}</span>
        </h2>
        <small>Simulated movement · No GPS</small>
      </div>
      <div className="trip-grid">
        {active.map((p) => (
          <TripTracker key={p.id + ':' + p.version} trip={p} />
        ))}
      </div>
    </section>
  )
}
