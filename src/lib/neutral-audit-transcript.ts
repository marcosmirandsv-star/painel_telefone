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
  const author=evidence.author.trim().toLocaleLowerCase('pt-BR')
  const time=evidence.time.trim()
  if(!author||!time||!evidence.quote.trim())return false
  const matches=messages.filter(m=>m.author.toLocaleLowerCase('pt-BR')===author
    && (m.time===time || /^\d{2}:\d{2}(?::\d{2})?$/.test(time) && (m.time.split(' ').at(-1)===time || m.time.split(' ').at(-1)?.slice(0,5)===time))
    && m.text.includes(evidence.quote))
  return matches.length===1
}

export type StructuredAuditMessage = AuditMessage & {authorType:string;visibility:string;createdAt:string;attachmentCount:number}

export function readStructuredAuditMessages(payload:unknown,ticket:string):StructuredAuditMessage[]{
 if(!payload||typeof payload!=='object')throw Error('transcript_shape_unverified')
 const record=payload as Record<string,unknown>
 if(String(record.id)!==ticket||!Array.isArray(record.messages)||!record.messages.length)throw Error('transcript_shape_unverified')
 const ids=new Set<string>()
 const formatter=new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'})
 return record.messages.map((value:unknown)=>{
  if(!value||typeof value!=='object')throw Error('transcript_shape_unverified')
  const m=value as Record<string,unknown>
  if(typeof m.id!=='number'||!Number.isSafeInteger(m.id)||ids.has(String(m.id))||typeof m.author!=='string'||!m.author.trim()||typeof m.author_type!=='string'||typeof m.visibility!=='string'||typeof m.body!=='string'||typeof m.created_at!=='string'||!/(Z|[+-]\d{2}:\d{2})$/.test(m.created_at)||!Number.isFinite(Date.parse(m.created_at))||!Array.isArray(m.attachments))throw Error('transcript_shape_unverified')
  ids.add(String(m.id))
  const parts=formatter.formatToParts(new Date(m.created_at))
  const part=(type:string)=>parts.find(p=>p.type===type)?.value
  return {id:String(m.id),author:m.author,authorType:m.author_type,visibility:m.visibility,createdAt:m.created_at,time:part('day')+'/'+part('month')+'/'+part('year')+' '+part('hour')+':'+part('minute')+':'+part('second'),text:m.body,attachmentCount:m.attachments.length}
 }).sort((a,b)=>Date.parse(a.createdAt)-Date.parse(b.createdAt))
}

export function buildStructuredAuditSource(payload:unknown,reference:unknown,ticket:string){
 const messages=readStructuredAuditMessages(payload,ticket)
 if(typeof reference!=='string'||parseAuditMessages(reference).length!==messages.length)throw Error('transcript_count_mismatch')
 const mask=(text:string)=>text
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]')
  .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,'[cpf]')
  .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/g,'[cnpj]')
  .replace(/\b(?:\+?55[ \t]*)?(?:\(?\d{2}\)?[ \t]*)?(?:9[ \t]*)?\d{4}[- \t]?\d{4}\b/g,'[telefone]')
  .replace(/\b\d{8,}\b/g,'[identificador]')
 const evidenceMessages=messages.map(m=>({...m,author:mask(m.author),text:mask(m.text)}))
 const rendered=evidenceMessages.map(m=>{
  if(/[:\r\n]/.test(m.author)||m.author.length>160)throw Error('transcript_shape_unverified')
  return '['+m.time+'] '+m.author+': '+m.text+'\n[Metadados: id='+m.id+'; tipo='+mask(m.authorType.replace(/[\r\n]/g,' '))+'; visibilidade='+mask(m.visibility.replace(/[\r\n]/g,' '))+'; anexos='+m.attachmentCount+']'
 }).join('\n')
 if(parseAuditMessages(rendered).length!==messages.length)throw Error('transcript_shape_unverified')
 return {transcript:rendered,messages:evidenceMessages}
}

export function reconcileStructuredAuditTranscript(payload:unknown,reference:unknown,ticket:string):string{
 return buildStructuredAuditSource(payload,reference,ticket).transcript
}
