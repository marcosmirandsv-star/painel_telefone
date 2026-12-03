export function passwordLinkKind(href: string): 'recovery' | 'invite' | null {
  const url = new URL(href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const type = hash.get('type') ?? url.searchParams.get('type')
  if (type === 'recovery' || type === 'invite') return type
  return url.searchParams.get('convite') === '1' ? 'invite' : null
}
