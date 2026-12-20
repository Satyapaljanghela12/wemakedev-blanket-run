import { useState, useEffect, useRef } from 'react'
import type { FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  ArrowDown,
  Check,
  ChevronDown,
  CircleAlert,
  CircleCheck,
  Clock3,
  HouseHeart,
  LoaderCircle,
  LogOut,
  MapPin,
  PackageOpen,
  Plus,
  RefreshCw,
  Snowflake,
  Truck,
  Warehouse,
  X,
} from 'lucide-react'
import { api, Failure, local, signIn, signOut, start, switchAccount } from './api'
import type { Board, PickupResponse, PointView, RequestView } from './api'
import '@fontsource-variable/dm-sans/index.css'
import '@fontsource-variable/manrope/index.css'
import './style.css'
import { ActiveTrips, TripTracker, assignee } from './Tracking'
import { DriveOverview, Planner, VolunteerImpact } from './DriveOverview'
import type { Suggestion } from './planner'

const labels = { OPEN: 'Open', CLAIMED: 'Claimed', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' }
const titles = {
  points: 'Add collection point',
  requests: 'Add shelter request',
  pickups: 'Create pickup',
}
type FormKind = keyof typeof titles
type Modal = FormKind | 'plan' | PickupResponse
type Submit = (path: string, data: object, message: string) => Promise<boolean>
const names: Record<string, string> = { coordinator: 'Coordinator', maya: 'Maya', arjun: 'Arjun' }
const quantity = (n: number) => n + (n === 1 ? ' blanket' : ' blankets')

function Inventory({
  sites,
  shelter,
  open,
}: {
  sites: (PointView | RequestView)[]
  shelter?: boolean
  open: () => void
}) {
  return (
    <section className={'panel inventory ' + (shelter ? 'shelters' : '')}>
      <div className="sectionHead">
        <h2>
          <span className="symbol">{shelter ? <HouseHeart /> : <Warehouse />}</span>
          {shelter ? 'Shelter requests' : 'Collection points'}
        </h2>
        <button className="add" onClick={open} aria-label={shelter ? titles.requests : titles.points}>
          <Plus />
          Add
        </button>
      </div>
      {sites.length ? (
        <table>
          <thead>
            <tr>
              <th>{shelter ? 'Shelter' : 'Location'}</th>
              <th>{shelter ? 'Still needed' : 'On hand'}</th>
              <th>{shelter ? 'Assigned' : 'Available'}</th>
            </tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id}>
                <td title={s.directions}>
                  {s.name}
                  {'needed' in s && (
                    <small className={'gap-label' + (s.available ? '' : ' covered')}>
                      {s.available
                        ? s.available + ' unassigned'
                        : s.needed
                          ? 'Fully assigned'
                          : s.requested
                            ? 'Fulfilled'
                            : 'No demand'}
                    </small>
                  )}
                </td>
                <td>{'needed' in s ? s.needed : s.onHand}</td>
                <td>
                  <span className="number">{shelter ? s.reserved : s.available}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">Add your first {shelter ? 'shelter request' : 'collection point'}.</p>
      )}
    </section>
  )
}

function Editor({
  kind,
  suggested,
  board,
  submit,
  busy,
}: {
  kind: FormKind
  suggested?: Suggestion
  board: Extract<Board, { role: 'coordinator' }>
  submit: Submit
  busy: boolean
}) {
  const [pointId, setPoint] = useState(suggested?.point.id ?? '')
  const [requestId, setRequest] = useState(suggested?.request.id ?? '')
  const [count, setCount] = useState(suggested ? String(suggested.quantity) : '')
  const [name, setName] = useState('')
  const [directions, setDirections] = useState('')
  const attempt = useRef({ key: '', id: '' })
  const pickup = kind === 'pickups',
    point = kind === 'points'
  const points = board.points!,
    requests = board.requests!
  const max = pickup
    ? Math.min(
        points.find((s) => s.id === pointId)?.available || 0,
        requests.find((s) => s.id === requestId)?.available || 0,
      )
    : 10000
  const hasCapacity = points.some((p) => p.available) && requests.some((r) => r.available)
  function save(event: FormEvent) {
    event.preventDefault()
    if (pickup) {
      const data = { pointId, requestId, quantity: Number(count) }
      const key = JSON.stringify(data)
      if (attempt.current.key !== key) attempt.current = { key, id: crypto.randomUUID() }
      void submit(
        '/pickups',
        { ...data, pickupId: attempt.current.id },
        'Pickup created for ' + quantity(Number(count)) + '.',
      )
    } else {
      submit(
        '/' + kind,
        { name, directions, [point ? 'onHand' : 'requested']: Number(count) },
        point ? 'Collection point added.' : 'Shelter request added.',
      )
    }
  }
  function select(
    label: string,
    sites: (PointView | RequestView)[],
    value: string,
    set: (v: string) => void,
  ) {
    return (
      <label>
        {label}
        <select required value={value} onChange={(e) => set(e.target.value)}>
          <option value="">Select a {label.toLowerCase()}</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id} disabled={!s.available}>
              {s.name} · {s.available} {label === 'Shelter' ? 'unassigned' : 'available'}
            </option>
          ))}
        </select>
      </label>
    )
  }
  return (
    <form onSubmit={save}>
      {pickup ? (
        <>
          {!hasCapacity && (
            <p className="hint">Add stock and unassigned shelter demand before creating a pickup.</p>
          )}
          {select('Collection point', points, pointId, setPoint)}
          {select('Shelter', requests, requestId, setRequest)}
        </>
      ) : (
        <>
          <label>
            {point ? 'Collection point' : 'Shelter'} name
            <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label>
            Directions (optional)
            <textarea
              rows={2}
              maxLength={240}
              value={directions}
              onChange={(e) => setDirections(e.target.value)}
            />
          </label>
        </>
      )}
      <label>
        {pickup ? 'Blankets to assign' : point ? 'Blankets on hand' : 'Blankets requested'}
        <input
          type="number"
          required
          inputMode="numeric"
          step={1}
          min={pickup ? 1 : 0}
          max={max}
          value={count}
          onChange={(e) => setCount(e.target.value)}
        />
      </label>
      {pickup && (
        <p className="hint">
          {pointId && requestId
            ? 'Maximum assignable: ' + quantity(max)
            : 'Choose both locations to see the maximum.'}
        </p>
      )}
      <button className="primary wide" disabled={busy || (pickup ? !max : !name.trim())}>
        {busy ? <LoaderCircle className="spin" /> : <Plus />}
        {titles[kind]}
      </button>
    </form>
  )
}

function RunList({
  board,
  open,
  submit,
  disabled,
}: {
  board: Board
  open: (p: PickupResponse) => void
  submit: Submit
  disabled: boolean
}) {
  const admin = board.role === 'coordinator'
  const filters = ['All', ...Object.values(labels).filter((f) => admin || f !== 'Cancelled')]
  const [filter, setFilter] = useState(filters[0])
  const [capacity, setCapacity] = useState('')
  const capacityFilter = !admin && (filter === 'All' || filter === 'Open')
  const matching = board.pickups.filter((t) => filter === 'All' || labels[t.status] === filter)
  const tasks = matching.filter(
    (t) => !capacityFilter || !capacity || t.status !== 'OPEN' || t.quantity <= Number(capacity),
  )
  const limited = tasks.length !== matching.length
  const act = async (p: PickupResponse, action: string) => {
    const success = await submit(
      '/pickups/' + p.id + '/' + action,
      { version: p.version },
      action === 'deliver'
        ? 'Delivered ' + quantity(p.quantity) + ' to ' + p.requestName + '.'
        : action === 'claim'
          ? 'Pickup claimed. You can now record delivery.'
          : 'Pickup released. It’s open again.',
    )
    if (!admin && success)
      setFilter(action === 'claim' ? 'Claimed' : action === 'deliver' ? 'Delivered' : 'Open')
  }
  return (
    <section className="panel runs">
      <div className="sectionHead">
        <h2>
          <span className="symbol">
            <Truck />
          </span>
          Pickups
        </h2>
        <div className="filters" aria-label="Filter pickups">
          {filters.map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f}
              {f === 'All' && <span>{board.pickups.length}</span>}
            </button>
          ))}
        </div>
      </div>
      {capacityFilter && (
        <div className="capacity">
          <label>
            {' '}
            I can carry
            <select value={capacity} onChange={(e) => setCapacity(e.target.value)}>
              <option value="">Any quantity</option>
              {[5, 10, 15, 20, 30, 50].map((n) => (
                <option key={n} value={n}>
                  Up to {n} blankets
                </option>
              ))}
            </select>
          </label>
          {limited && <button onClick={() => setCapacity('')}>Show all sizes</button>}
        </div>
      )}
      {!tasks.length && (
        <div className="empty">
          <PackageOpen />
          <strong>
            {limited
              ? 'No pickups fit this load'
              : filter === 'All'
                ? 'No pickups yet'
                : 'No ' + filter.toLowerCase() + ' pickups'}
          </strong>
          {limited
            ? 'Try a larger carrying capacity.'
            : filter === 'Open'
              ? 'New pickups will appear here.'
              : filter === 'All'
                ? 'Create a pickup to get started.'
                : 'Choose another filter to see more pickups.'}
        </div>
      )}
      <div className={admin ? 'rows' : 'cards'}>
        {tasks.map((p) => (
          <article key={p.id}>
            <div className="route">
              <div>
                <MapPin />
                <span>
                  {p.pointName}
                  {!admin && p.pointDirections && <small>{p.pointDirections}</small>}
                </span>
              </div>
              {admin ? <ArrowRight className="arrow" /> : <ArrowDown className="arrow" />}
              <div>
                <HouseHeart />
                <span>
                  {p.requestName}
                  {!admin && p.requestDirections && <small>{p.requestDirections}</small>}
                </span>
              </div>
            </div>
            <strong className="qty">{quantity(p.quantity)}</strong>
            <span className={'badge ' + p.status}>
              {p.status === 'DELIVERED' ? <CircleCheck /> : p.status === 'CLAIMED' ? <Clock3 /> : <i />}
              {labels[p.status]}
            </span>
            {admin && (
              <span className="assignment">
                <small>{p.status === 'DELIVERED' ? 'Delivered by' : 'Assigned to'}</small>
                {assignee(p) || (p.status === 'CANCELLED' ? '—' : 'Unassigned')}
              </span>
            )}
            {!admin && p.status === 'CLAIMED' && <TripTracker key={p.version} trip={p} />}
            <div className="actions">
              {admin && p.status === 'OPEN' && (
                <button className="cancel" disabled={disabled} onClick={() => open(p)}>
                  Cancel
                </button>
              )}
              {!admin && p.status === 'OPEN' && (
                <button className="primary" disabled={disabled} onClick={() => act(p, 'claim')}>
                  Claim pickup
                </button>
              )}
              {!admin && p.status === 'CLAIMED' && (
                <>
                  <button className="outline" disabled={disabled} onClick={() => act(p, 'release')}>
                    Release
                  </button>
                  <button className="primary" disabled={disabled} onClick={() => act(p, 'deliver')}>
                    <Check />
                    Mark delivered
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}

function App() {
  const [board, setBoard] = useState<Board>()
  const [loading, setLoading] = useState(true)
  const [signedOut, setSignedOut] = useState(false)
  const [busy, setBusy] = useState(false)
  const [modal, setModal] = useState<Modal>()
  const [suggested, setSuggested] = useState<Suggestion>()
  const [budget, setBudget] = useState<number>()
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [note, setNote] = useState('')
  const [menu, setMenu] = useState(false)
  const request = useRef(0)
  const saving = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const admin = board?.role === 'coordinator'
  const name = board && (names[board.username] || board.username)
  const close = () => {
    if (!saving.current) {
      setModal(undefined)
      if (!stale) setError('')
    }
  }
  const fail = (e: unknown) => {
    if (e instanceof Failure && e.status === 401) {
      setBoard(undefined)
      setModal(undefined)
      setSignedOut(!local)
    }
    setError(
      e instanceof Failure
        ? e.message
        : 'Unable to reach the board. Check your connection and try again.',
    )
  }
  async function refresh(keepMessage = false, background = false) {
    const id = ++request.current
    if (!background) setLoading(true)
    try {
      const result = await api<Board>('/board')
      if (request.current === id) {
        setBoard(result)
        setStale(false)
        if (!keepMessage) setError('')
      }
      return result
    } catch (e) {
      if (request.current === id) {
        fail(e)
        setStale(true)
      }
    } finally {
      if (request.current === id) setLoading(false)
    }
  }
  async function init() {
    setLoading(true)
    try {
      if (await start()) await refresh()
      else setSignedOut(true)
    } catch (e) {
      setError(
        e instanceof Error && !(e instanceof TypeError)
          ? e.message
          : 'Cannot connect to the demo server.',
      )
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void init()
  }, [])
  useEffect(() => {
    function focus() {
      if (board && !saving.current) void refresh(true)
    }
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [board])
  useEffect(() => {
    if (
      !board ||
      loading ||
      busy ||
      stale ||
      modal ||
      (!admin && !board.pickups.some((p) => p.status === 'CLAIMED'))
    )
      return
    let polling = false
    const timer = window.setInterval(async () => {
      if (document.hidden || saving.current || polling) return
      polling = true
      await refresh(true, true)
      polling = false
    }, 5000)
    return () => clearInterval(timer)
  }, [board, loading, busy, stale, modal, admin])
  useEffect(() => {
    if (modal) {
      dialog.current?.showModal()
      dialog.current?.scrollTo(0, 0)
    } else {
      dialog.current?.close()
      setSuggested(undefined)
      setBudget(undefined)
    }
  }, [modal])
  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => setNote(''), 6000)
    return () => clearTimeout(timer)
  }, [note])
  async function change(account: string) {
    setMenu(false)
    setBoard(undefined)
    setLoading(true)
    setNote('')
    setError('')
    request.current++
    try {
      await switchAccount(account)
      await refresh()
    } catch (e) {
      fail(e)
      setLoading(false)
    }
  }
  const submit: Submit = async (path, data, message) => {
    if (saving.current || stale) return false
    saving.current = true
    request.current++
    setBusy(true)
    setNote('')
    setError('')
    try {
      await api(path, data)
      setModal(undefined)
      setNote(message)
      await refresh()
      return true
    } catch (e) {
      fail(e)
      if (e instanceof Failure && e.code === 'ID_IN_USE') setModal(undefined)
      if (typeof modal === 'object') setModal(undefined)
      if (!(e instanceof Failure && e.status === 401)) {
        const result = await refresh(true)
        if (
          result &&
          'pickupId' in data &&
          result.pickups.some((p) => p.id === data.pickupId) &&
          !(e instanceof Failure && e.status === 409)
        ) {
          setModal(undefined)
          setError('')
          setNote(message)
        }
      }
      return false
    } finally {
      saving.current = false
      setBusy(false)
      setLoading(false)
    }
  }
  const alert = error && (
    <div className="alert" role="alert">
      <CircleAlert />
      {error}
      {(stale || !board) && !signedOut && (
        <button disabled={loading} onClick={() => (board ? refresh() : init())}>
          Retry
        </button>
      )}
      {board && !stale && (
        <button aria-label="Dismiss" onClick={() => setError('')}>
          <X />
        </button>
      )}
    </div>
  )
  return (
    <>
      <header>
        <div className="wrap top">
          <div className="brand">
            <img src="/logo.svg" alt="" />
            Blanket Run
          </div>
          {board && (
            <div className="account">
              <button
                className="refresh"
                title="Refresh board"
                aria-label="Refresh board"
                disabled={busy || loading}
                onClick={() => refresh()}
              >
                <RefreshCw className={loading ? 'spin' : ''} />
                <span>Refresh</span>
              </button>
              <button
                className="profile"
                aria-expanded={menu}
                disabled={busy}
                onClick={() => setMenu(!menu)}
              >
                <span className="avatar">{name?.[0]?.toUpperCase()}</span>
                <span>
                  {name}
                  {!admin && <small>Volunteer</small>}
                </span>
                <ChevronDown />
              </button>
              {menu && (
                <>
                  <button className="backdrop" aria-label="Close menu" onClick={() => setMenu(false)} />
                  <div
                    className="menu"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setMenu(false)
                    }}
                  >
                    {local ? (
                      <>
                        <small>Local demo accounts</small>
                        {Object.entries(names).map(([k, n]) => (
                          <button key={k} onClick={() => change(k)}>
                            {n}
                            {k !== 'coordinator' && ' · Volunteer'}
                            {k === board.username && <Check />}
                          </button>
                        ))}
                      </>
                    ) : (
                      <button onClick={signOut}>
                        <LogOut />
                        Sign out
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </header>
      <main className="wrap">
        <div className="hero">
          <div className="eyebrow">
            <Snowflake />
            Winter drive 2026
          </div>
          <h1>{board && !admin ? 'Volunteer board' : 'Pickup board'}</h1>
          {admin && (
            <button className="primary" onClick={() => setModal('pickups')}>
              <Plus />
              Create pickup
            </button>
          )}
          {board && !admin && <p>Claim a pickup and bring blankets to a shelter.</p>}
          {signedOut && (
            <button className="primary" onClick={signIn}>
              Sign in <ArrowRight />
            </button>
          )}
        </div>
        {!modal && alert}
        {board?.role === 'coordinator' && (
          <DriveOverview board={board} disabled={busy || stale} plan={() => setModal('plan')} />
        )}
        {board?.role === 'volunteer' && <VolunteerImpact board={board} />}
        {admin && board && <ActiveTrips pickups={board.pickups} />}
        {!board && loading && (
          <p className="empty" role="status">
            <LoaderCircle className="spin" />
            Loading board…
          </p>
        )}
        {board && (
          <>
            {admin && (
              <div className="columns">
                <Inventory sites={board.points!} open={() => setModal('points')} />
                <Inventory sites={board.requests!} shelter open={() => setModal('requests')} />
              </div>
            )}
            <RunList
              key={board.username}
              board={board}
              open={setModal}
              submit={submit}
              disabled={busy || stale}
            />
          </>
        )}
        <footer>
          <Snowflake /> Blanket Run · Innov8ors {local && '· Local demo'}
        </footer>
      </main>
      {note && (
        <div className="toast" role="status">
          <CircleCheck />
          {note}
          <button aria-label="Dismiss confirmation" onClick={() => setNote('')}>
            <X />
          </button>
        </div>
      )}
      <dialog
        className={modal === 'plan' ? 'planner' : ''}
        ref={dialog}
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
        aria-labelledby="dialogTitle"
      >
        {modal && board?.role === 'coordinator' && (
          <>
            <div className="sectionHead">
              <h2 id="dialogTitle">
                {modal === 'plan'
                  ? 'Pickup planner'
                  : typeof modal === 'string'
                    ? titles[modal]
                    : 'Cancel pickup?'}
              </h2>
              <button aria-label="Close" disabled={busy} onClick={close}>
                <X />
              </button>
            </div>
            {alert}
            {modal === 'plan' ? (
              <Planner
                board={board}
                amount={budget}
                setAmount={setBudget}
                review={(s) => {
                  setSuggested(s)
                  setModal('pickups')
                }}
              />
            ) : typeof modal === 'string' ? (
              <>
                {suggested && (
                  <button
                    className="back-plan"
                    disabled={busy}
                    onClick={() => {
                      setModal('plan')
                      setError('')
                    }}
                  >
                    ← Back to plan
                  </button>
                )}
                <Editor
                  kind={modal}
                  suggested={suggested}
                  board={board}
                  submit={submit}
                  busy={busy || stale}
                />
              </>
            ) : (
              <>
                <p>
                  This returns {quantity(modal.quantity)} at {modal.pointName} to the available pool and
                  unassigns them from {modal.requestName}.
                </p>
                <button
                  className="primary danger wide"
                  disabled={busy || stale}
                  onClick={() =>
                    submit(
                      '/pickups/' + modal.id + '/cancel',
                      { version: modal.version },
                      'Pickup cancelled. Reservations removed.',
                    )
                  }
                >
                  Cancel pickup
                </button>
              </>
            )}
          </>
        )}
      </dialog>
    </>
  )
}

const root = createRoot(document.getElementById('root')!)
root.render(<App />)
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount())
