import type { Board } from './api'
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  CheckCircle2,
  HeartHandshake,
  Route,
  Warehouse,
} from 'lucide-react'
import { planPickups, totals, type Drive, type Suggestion } from './planner'
import './overview.css'

const plural = (n: number) => (n === 1 ? 'blanket' : 'blankets')
export function DriveOverview({
  board,
  plan,
  disabled,
}: {
  board: Drive
  plan: () => void
  disabled: boolean
}) {
  const { requested, delivered, assigned, gap, stock, limit, shortage } = totals(board)
  const percent = (n: number) => (requested ? (100 * n) / requested : 0)
  return (
    <section className="panel overview" aria-label="Drive progress">
      <div className="summary-main">
        <div className="summary-title">
          <h2>
            <ChartNoAxesCombined />
            Drive progress
          </h2>
          <span>
            {delivered} of {requested} delivered
          </span>
        </div>
        <div className="supply-meter" aria-hidden="true">
          <span style={{ width: percent(delivered) + '%' }} />
          <span style={{ width: percent(assigned) + '%' }} />
        </div>
        <div className="legend">
          <span>
            <i />
            {delivered} delivered
          </span>
          <span>
            <i />
            {assigned} assigned
          </span>
          <span>
            <i />
            {gap} unassigned
          </span>
        </div>
      </div>
      <div className="summary-action">
        <div>
          <strong>
            {!requested
              ? 'Start a shelter request'
              : shortage
                ? shortage + ' more ' + plural(shortage) + ' needed'
                : limit
                  ? limit + ' ' + plural(limit) + ' ready to assign'
                  : assigned
                    ? 'All needs assigned'
                    : 'All requests fulfilled'}
          </strong>
          <small>
            {!requested
              ? 'Add a shelter to plan the first pickup.'
              : shortage
                ? stock + ' available for ' + gap + ' unassigned.'
                : limit
                  ? 'Enough stock to cover every request.'
                  : assigned
                    ? 'Waiting for delivery confirmations.'
                    : 'Every requested blanket has arrived.'}
          </small>
        </div>
        {limit > 0 && (
          <button className="outline" onClick={plan} disabled={disabled}>
            <Route />
            Plan pickups
          </button>
        )}
        {!limit && requested > 0 && !gap && <CheckCircle2 />}
      </div>
    </section>
  )
}

export function Planner({
  board,
  review,
  amount,
  setAmount,
}: {
  board: Drive
  review: (s: Suggestion) => void
  amount?: number
  setAmount: (n: number) => void
}) {
  const { limit, gap, stock } = totals(board)
  const budget = Math.min(amount ?? limit, limit)
  const trips = planPickups(board, budget)
  if (!limit) return <p>No more pickups can be assigned from the available stock.</p>
  const additions = new Map<string, number>()
  for (const t of trips) additions.set(t.request.id, (additions.get(t.request.id) ?? 0) + t.quantity)
  const requests = board.requests.filter((r) => r.available > 0)
  return (
    <div className="plan-content">
      <p>
        Prioritize shelters with the lowest share of their request covered. Delivered and assigned
        blankets both count.
      </p>
      <div className="budget">
        <label htmlFor="budget">
          Blankets to allocate <strong>{budget}</strong>
        </label>
        <input
          id="budget"
          type="range"
          min={1}
          max={limit}
          step={1}
          value={budget}
          onChange={(e) => setAmount(+e.target.value)}
        />
        <div>
          <span>
            <Warehouse />
            {stock} available
          </span>
          <span>{gap - budget} still unassigned</span>
        </div>
      </div>
      <div className="plan-heading">
        <h3>Shelter coverage</h3>
        <span>Now → Planned</span>
      </div>
      {requests.map((r) => {
        const current = r.delivered + r.reserved
        const add = additions.get(r.id) ?? 0
        return (
          <div className="coverage" key={r.id}>
            <strong>{r.name}</strong>
            <span>
              {current} → <b>{current + add}</b> of {r.requested}
            </span>
            <div className="supply-meter" aria-hidden="true">
              <span style={{ width: (current / r.requested) * 100 + '%' }} />
              <span style={{ width: (add / r.requested) * 100 + '%' }} />
            </div>
          </div>
        )
      })}
      <div className="plan-heading">
        <h3>Suggested pickups</h3>
        <span>
          {trips.length} {trips.length === 1 ? 'trip' : 'trips'}
        </span>
      </div>
      <small>Review one trip at a time. Stock is reserved only when you create a pickup.</small>
      <div className="recommendations">
        {trips.map((t) => (
          <button key={t.point.id + '#' + t.request.id} onClick={() => review(t)}>
            <span className="bundle">{t.quantity}</span>
            <span>
              {t.point.name} <ArrowRight /> {t.request.name}
              <small>
                {t.quantity} {plural(t.quantity)}
              </small>
            </span>
            <span className="review">
              Review <ArrowUpRight />
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function VolunteerImpact({ board }: { board: Extract<Board, { role: 'volunteer' }> }) {
  const delivered = board.pickups.filter((t) => t.status === 'DELIVERED')
  const n = delivered.reduce((total, t) => total + t.quantity, 0)
  const shelters = new Set(delivered.map((t) => t.requestId)).size
  if (!n) return null
  return (
    <div className="personal">
      <HeartHandshake />
      <strong>
        {n} {plural(n)} delivered
      </strong>
      <span>
        to {shelters} {shelters === 1 ? 'shelter' : 'shelters'} across {delivered.length}{' '}
        {delivered.length === 1 ? 'trip' : 'trips'}
      </span>
    </div>
  )
}
