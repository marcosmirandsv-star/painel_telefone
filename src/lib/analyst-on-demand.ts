/** Orchestrates one explicitly requested reading. Dependencies enforce ownership,
 * evidence validation and an atomic, per-ticket claim in persistent storage. */
export type OnDemandRating = 'negative' | 'neutral' | 'positive'

export function onDemandRating(label: string): OnDemandRating | null {
  const value = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
  if (value === 'pessimo' || value === 'ruim') return 'negative'
  if (value === 'neutro') return 'neutral'
  if (value === 'bom' || value === 'otimo') return 'positive'
  return null
}

export type OnDemandClaim<T> =
  | { status: 'available'; analysis: T }
  | { status: 'claimed'; token: string }
  | { status: 'processing' | 'blocked' | 'retry_wait' }

export type OnDemandDependencies<T, E> = {
  // The resolver must prove the session owner, current original rating and
  // source version; unverified or conflicting ratings must not be returned.
  resolve: () => Promise<{ rating: OnDemandRating; evidence: E } | null>
  // Claim checks existing analyses and obtains a single atomic reservation.
  claim: () => Promise<OnDemandClaim<T>>
  generate: (evidence: E, rating: OnDemandRating) => Promise<T>
  // Compare source and lease again; save without overwriting any existing row.
  finish: (token: string, analysis: T) => Promise<boolean>
  fail: (token: string, errorCode: string | null) => Promise<void>
}

/** Only explicit transient HTTP responses are retryable; timeouts are ambiguous. */
export function retryableProviderError(error: unknown): string | null {
  const code=error instanceof Error?error.message:''
  return /^(?:professional_)?provider_http_(?:429|500|502|503|504)$/.test(code)?code:null
}

export async function runAnalystOnDemand<T, E>(deps: OnDemandDependencies<T, E>) {
  const source = await deps.resolve()
  if (!source) return { status: 'unverified' as const }
  const claim = await deps.claim()
  if (claim.status !== 'claimed') return claim
  try {
    const analysis = await deps.generate(source.evidence, source.rating)
    if (!await deps.finish(claim.token, analysis)) {
      await deps.fail(claim.token, null)
      return { status: 'changed' as const }
    }
    return { status: 'available' as const, analysis }
  } catch (error) {
    await deps.fail(claim.token, retryableProviderError(error))
    throw error
  }
}
