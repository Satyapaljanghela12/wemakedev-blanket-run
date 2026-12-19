import { STATUS_OF, type ErrorCode } from './contract.js'
export class Problem extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode,
    message: string,
  ) {
    super(message)
    if (status !== STATUS_OF[code]) throw new Error('Inconsistent HTTP status')
  }
}
