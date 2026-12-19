// backend/src/contract.ts. No imports, safe for `import type` from web.
export const LIMITS = {
  maxCount: 10_000, // documented safe demo range for onHand / requested / quantity
  nameMax: 80,
  directionsMax: 240,
  idPattern: '^[A-Za-z0-9_-]{1,64}$',
} as const

export type Role = 'coordinator' | 'volunteer'
export type PickupStatus = 'OPEN' | 'CLAIMED' | 'DELIVERED' | 'CANCELLED'
export type Action = 'claim' | 'release' | 'deliver' | 'cancel'

export interface Point {
  id: string
  name: string
  directions: string
  onHand: number
  reserved: number
  version: number
  createdAt: string
}
export interface ShelterRequest {
  id: string
  name: string
  directions: string
  requested: number
  delivered: number
  reserved: number
  version: number
  createdAt: string
}
export interface Pickup {
  id: string
  pointId: string
  requestId: string
  quantity: number
  status: PickupStatus
  claimedBy: string | null // Cognito sub; set on claim, kept on delivery, cleared on release
  volunteerName?: string // Verified username for the coordinator's assignment history
  version: number
  createdAt: string
  updatedAt: string
  deliveredAt?: string
}

export type PointView = Point & { available: number } // onHand - reserved
export type RequestView = ShelterRequest & { needed: number; available: number } // requested - delivered, needed - reserved

export interface PickupLabels {
  pointName: string
  pointDirections: string
  requestName: string
  requestDirections: string
}
export type CoordinatorPickup = Pickup & PickupLabels
// Volunteers only receive OPEN pickups and their own; non-OPEN therefore implies "mine".
export type VolunteerPickup = Omit<Pickup, 'claimedBy' | 'volunteerName'> & PickupLabels

export type Board =
  | {
      role: 'coordinator'
      username: string
      points: PointView[]
      requests: RequestView[]
      pickups: CoordinatorPickup[]
    }
  | { role: 'volunteer'; username: string; pickups: VolunteerPickup[] }

export interface NewPointBody {
  name: string
  directions?: string
  onHand: number
}
export interface NewRequestBody {
  name: string
  directions?: string
  requested: number
}
export interface NewPickupBody {
  pickupId: string
  pointId: string
  requestId: string
  quantity: number
}
export interface VersionBody {
  version: number
}

export type ErrorCode =
  | 'INVALID_INPUT'
  | 'INVALID_JSON' // 400
  | 'SIGN_IN' // 401
  | 'FORBIDDEN'
  | 'NOT_OWNER' // 403
  | 'NOT_FOUND' // 404
  | 'TAKEN'
  | 'STALE'
  | 'MUST_RELEASE'
  | 'ID_IN_USE'
  | 'INSUFFICIENT_STOCK'
  | 'INSUFFICIENT_DEMAND' // 409
  | 'RETRY' // 503 (retryable)
  | 'ERROR' // 500
export interface ApiError {
  code: ErrorCode
  message: string
  requestId?: string
}

/** Mutation responses: pickup actions return the role-filtered pickup. */
export type PickupResponse = CoordinatorPickup | VolunteerPickup

export const STATUS_OF: Record<ErrorCode, number> = {
  INVALID_INPUT: 400,
  INVALID_JSON: 400,
  SIGN_IN: 401,
  FORBIDDEN: 403,
  NOT_OWNER: 403,
  NOT_FOUND: 404,
  TAKEN: 409,
  STALE: 409,
  MUST_RELEASE: 409,
  ID_IN_USE: 409,
  INSUFFICIENT_STOCK: 409,
  INSUFFICIENT_DEMAND: 409,
  RETRY: 503,
  ERROR: 500,
}
