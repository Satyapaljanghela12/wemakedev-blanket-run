import { LIMITS } from './contract.js'
import { Problem } from './problem.js'
function invalid(message: string): never {
  throw new Problem(400, 'INVALID_INPUT', message)
}
const pattern = new RegExp(LIMITS.idPattern)
export function id(v: unknown): string {
  return typeof v === 'string' && pattern.test(v) ? v : invalid('Choose a valid record ID.')
}
export function count(v: unknown, min: 0 | 1): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= LIMITS.maxCount
    ? v
    : invalid('Enter a whole number from ' + min + ' to 10,000.')
}
export function version(v: unknown): number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1
    ? v
    : invalid('Enter a valid pickup version.')
}
export function name(v: unknown): string {
  return typeof v === 'string' && v.trim().length > 0 && v.trim().length <= LIMITS.nameMax
    ? v.trim()
    : invalid('Enter a name from 1 to 80 characters.')
}
export function directions(v: unknown = ''): string {
  return typeof v === 'string' && v.trim().length <= LIMITS.directionsMax
    ? v.trim()
    : invalid('Enter directions up to 240 characters.')
}
