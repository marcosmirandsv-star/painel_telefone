import { isReconcileAuditTicket } from './clickdesk-reconcile-audit-scope.ts'

export type AuditAdmission = { ticketId: string; expiresAt: string; enabled: boolean }
export function validateAuditAdmission(input: AuditAdmission, now: number): boolean {
  const expiry = Date.parse(input.expiresAt)
  return input.enabled === true && isReconcileAuditTicket(input.ticketId)
    && Number.isFinite(now) && Number.isFinite(expiry) && now < expiry
}

export function auditReadPath(ticketId: string, path: string): boolean {
  if (!isReconcileAuditTicket(ticketId)) return false
  const base = '/tickets/' + ticketId
  if (path === base || path === base + '/transcript') return true
  if (!path.startsWith(base + '/')) return false
  return /^(messages|events)\?page=([1-9]|[1-4][0-9]|50)&per_page=200$/.test(path.slice(base.length + 1))
}

export function createBoundedAuditReader(ticketId: string, get: (path: string) => Promise<unknown>, maxRequests = 24) {
  if (!isReconcileAuditTicket(ticketId) || !Number.isInteger(maxRequests) || maxRequests < 3 || maxRequests > 24) throw new Error('audit_scope_invalid')
  let requests = 0
  let stopped = false
  return async (path: string): Promise<unknown> => {
    if (stopped || !auditReadPath(ticketId, path) || requests >= maxRequests) {
      stopped = true
      throw new Error('audit_read_blocked')
    }
    requests++
    try { return await get(path) }
    catch(error) { stopped = true; throw new Error(error instanceof Error && error.message==='source_rate_limited'?'source_rate_limited':'audit_source_failed') }
  }
}
