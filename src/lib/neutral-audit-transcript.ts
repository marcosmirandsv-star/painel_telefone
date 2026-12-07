// Dedicated neutral-audit parser. Never silently clip or deduplicate messages.
export type AuditMessage = { id: string; time: string; author: string; text: string }

export function parseAuditMessages(text: string): AuditMessage[] {
  const marker = /^\[(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}(?::\d{2})?)\][ \t]+([^\r\n:]{1,160}):[ \t]*/gm
  const matches = Array.from(text.matchAll(marker))
  return matches.map((m, i) => ({
    id: 'm' + (i + 1),
    time: m[1],
    author: m[2].trim(),
    text: text.slice(m.index! + m[0].length, matches[i + 1]?.index ?? text.length).trim(),
  }))
}

// Only accept an unambiguous formatted transcript. Unknown API shapes must
// be inspected before adding support; never concatenate unrelated metadata.
export function extractNeutralAuditTranscript(payload: unknown): string {
  const candidates = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      if (parseAuditMessages(value).length) candidates.add(value)
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item)
    } else if (value && typeof value === 'object') {
      for (const item of Object.values(value)) visit(item)
    }
  }
  visit(payload)
  if (candidates.size !== 1) throw Error('transcript_shape_unverified')
  const source = [...candidates][0]
  // Preserve line breaks and message boundaries while retaining privacy masking.
  return source
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[cpf]')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/g, '[cnpj]')
    .replace(/\b(?:\+?55[ \t]*)?(?:\(?\d{2}\)?[ \t]*)?(?:9[ \t]*)?\d{4}[- \t]?\d{4}\b/g, '[telefone]')
    .replace(/\b\d{8,}\b/g, '[identificador]')
}

export function hasMessageEvidence(messages: AuditMessage[], evidence: {author:string;time:string;quote:string}): boolean {
  return messages.some(m => m.author.toLocaleLowerCase('pt-BR') === evidence.author.trim().toLocaleLowerCase('pt-BR')
    && (m.time === evidence.time.trim() || /^\d{2}:\d{2}(?::\d{2})?$/.test(evidence.time.trim()) && m.time.split(' ').at(-1)?.startsWith(evidence.time.trim()) === true)
    && m.text.includes(evidence.quote))
}
