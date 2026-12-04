// Diagnostic scope only. This module does not expose an endpoint or invoke ClickDesk.
export const RECONCILE_AUDIT_GROUPS = {
  human_answer_unproven: ['1081635','1081995','1082091'],
  owner_outside_eligible_registry: ['1081984','1082682','1082779'],
  history_read_failure: ['1082761','1084696','1085121'],
  inventory_candidate_without_final_ledger: ['1098594','1098604','1098639'],
  absent_from_inventory_after_capture_cutoff: ['1127570','1127770','1127907'],
} as const
// Production pilot: the wider diagnostic cohort remains documented, but the
// executor may admit exactly one ID.
export const RECONCILE_AUDIT_IDS: readonly string[] = Object.freeze(['1081635'])
export function isReconcileAuditTicket(value: unknown): value is string {
  return typeof value === 'string' && RECONCILE_AUDIT_IDS.includes(value)
}
