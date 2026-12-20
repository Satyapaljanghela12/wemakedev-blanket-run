import type { Board, PointView, RequestView } from '../../backend/src/contract.js'
export type Drive = Extract<Board, { role: 'coordinator' }>
export type Suggestion = { point: PointView; request: RequestView; quantity: number }

export function totals(board: Drive) {
  const requested = board.requests.reduce((n, r) => n + r.requested, 0)
  const delivered = board.requests.reduce((n, r) => n + r.delivered, 0)
  const assigned = board.requests.reduce((n, r) => n + r.reserved, 0)
  const gap = requested - delivered - assigned
  const stock = board.points.reduce((n, p) => n + p.available, 0)
  return {
    requested,
    delivered,
    assigned,
    gap,
    stock,
    limit: Math.min(stock, gap),
    shortage: Math.max(gap - stock, 0),
  }
}

// Raise the lowest covered fractions to a common target. Existing deliveries
// and reservations count as coverage. Never take back an earlier allocation.
function splitBudget(requests: RequestView[], budget: number) {
  const needs = requests.filter((r) => r.requested > 0 && r.available > 0)
  const covered = (r: RequestView) => r.delivered + r.reserved
  const extra = (r: RequestView, level: number) => Math.max(0, level * r.requested - covered(r))
  let lo = 0,
    hi = 1
  for (let i = 0; i < 48; i++) {
    const mid = (hi + lo) / 2
    if (needs.reduce((n, r) => n + extra(r, mid), 0) <= budget) lo = mid
    else hi = mid
  }
  const shares = needs.map((request) => {
    const raw = extra(request, lo)
    return { request, quantity: Math.floor(raw), remainder: raw - Math.floor(raw) }
  })
  // Largest remainder rounding conserves whole blankets. Older requests win ties.
  const older = (a: RequestView, b: RequestView) =>
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  shares.sort((a, b) => b.remainder - a.remainder || older(a.request, b.request))
  let remaining = budget - shares.reduce((n, s) => n + s.quantity, 0)
  for (const s of shares) {
    if (remaining > 0 && s.quantity < s.request.available) {
      s.quantity++
      remaining--
    }
  }
  return shares
    .filter((s) => s.quantity > 0)
    .sort(
      (a, b) =>
        covered(a.request) / a.request.requested - covered(b.request) / b.request.requested ||
        b.quantity - a.quantity ||
        older(a.request, b.request),
    )
}

export function planPickups(board: Drive, amount: number): Suggestion[] {
  const budget = Math.min(totals(board).limit, Math.max(0, Math.floor(amount)))
  if (!budget) return []
  const supplies = board.points
    .filter((p) => p.available > 0)
    .map((point) => ({ point, left: point.available }))
  const trips: Suggestion[] = []
  for (const share of splitBudget(board.requests, budget)) {
    let remaining = share.quantity
    while (remaining > 0) {
      // Smallest point that can cover this trip, otherwise the biggest unused supply.
      const supply = supplies.reduce((best, s) => {
        if (best.left < remaining) return s.left > best.left ? s : best
        return s.left >= remaining && s.left < best.left ? s : best
      })
      const quantity = Math.min(supply.left, remaining)
      if (quantity <= 0) throw Error('Pickup plan exceeds available supply')
      trips.push({ point: supply.point, request: share.request, quantity })
      supply.left -= quantity
      remaining -= quantity
    }
  }
  return trips
}
