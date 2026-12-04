import { createClient } from '@supabase/supabase-js'
import { passwordLinkKind } from './password-link'

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!
const supabasePublishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!

// Preserve the link intent before Auth consumes the URL fragment.
export function preservePasswordLink(kind?: 'recovery' | 'invite') {
  if (typeof window === 'undefined') return
  const url = new URL(window.location.href)
  if (url.pathname !== '/' && url.pathname !== '/chat') return
  const type = kind ?? passwordLinkKind(url.href)
  if (type !== 'recovery' && type !== 'invite') return
  url.searchParams.set('type', type)
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
}
preservePasswordLink()

export const supabase = createClient(supabaseUrl, supabasePublishableKey)
