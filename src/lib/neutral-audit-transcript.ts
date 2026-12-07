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
    && (m.time===time || m.time.length===19&&time.length===16&&m.time.slice(0,16)===time || /^\d{2}:\d{2}(?::\d{2})?$/.test(time) && (m.time.split(' ').at(-1)===time || m.time.split(' ').at(-1)?.slice(0,5)===time))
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

export const maskAuditText=(text:string)=>text
  .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi,'[email]')
  .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g,'[cpf]')
  .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/\d{4}-?\d{2}\b/g,'[cnpj]')
  .replace(/\b(?:\+?55[ \t]*)?(?:\(?\d{2}\)?[ \t]*)?(?:9[ \t]*)?\d{4}[- \t]?\d{4}\b/g,'[telefone]')
  .replace(/\b\d{8,}\b/g,'[identificador]')

export function buildStructuredAuditSource(payload:unknown,reference:unknown,ticket:string){
 const messages=readStructuredAuditMessages(payload,ticket)
 if(typeof reference!=='string'||parseAuditMessages(reference).length!==messages.length)throw Error('transcript_count_mismatch')
 const evidenceMessages=messages.map(m=>({...m,author:maskAuditText(m.author),text:maskAuditText(m.text)}))
 return renderAuditMessages(evidenceMessages)
}

function renderAuditMessages(evidenceMessages:StructuredAuditMessage[]){
 const rendered=evidenceMessages.map(m=>{
  if(/[:\r\n]/.test(m.author)||m.author.length>160)throw Error('transcript_shape_unverified')
  return '['+m.time+'] '+m.author+': '+m.text+'\n[Metadados: id='+m.id+'; tipo='+maskAuditText(m.authorType.replace(/[\r\n]/g,' '))+'; visibilidade='+maskAuditText(m.visibility.replace(/[\r\n]/g,' '))+'; anexos='+m.attachmentCount+']'
 }).join('\n')
 const parsed=parseAuditMessages(rendered)
 // Validate every rendered body, author, timestamp and metadata against the
 // structured response, not merely the count. Whitespace at message edges
 // is normalized only for comparison; the actual sent body is untouched.
 const matches=parsed.length===evidenceMessages.length&&parsed.every((p,i)=>{
  const m=evidenceMessages[i]
  const suffix='\n[Metadados: id='+m.id+'; tipo='+maskAuditText(m.authorType.replace(/[\r\n]/g,' '))+'; visibilidade='+maskAuditText(m.visibility.replace(/[\r\n]/g,' '))+'; anexos='+m.attachmentCount+']'
  const expected=(m.text+suffix).trim()
  return p.author===m.author.trim()&&p.time===m.time&&p.text===expected
 })
 if(!matches)throw Error('transcript_render_mismatch')
 return {transcript:rendered,messages:evidenceMessages}
}

export function reconcileStructuredAuditTranscript(payload:unknown,reference:unknown,ticket:string):string{
 return buildStructuredAuditSource(payload,reference,ticket).transcript
}


// Independent /transcript comparison is diagnostic until the provider's
// presentation differences are understood. No raw messages leave the server.
// Compare presentation only: recognize plain paragraph and line-break
// tags and the observed Quill monospace span from the structured API. Never remove arbitrary tags, attributes,
// words, digits or punctuation. Keep the original outbound body unchanged.
function normalizeReferencePresentation(text:string,structured:boolean){
 let visible=text
 if(structured){
  // Only recognize the observed Quill presentation span and existing paragraph
  // and line-break tags. Preserve unknown markup and all visible content.
  const hasKnownHtml=/<\/?p>|<br\s*\/?>|<span class="ql-font-monospace">[^<>]*<\/span>/i.test(text)
  if(hasKnownHtml){
   visible=text.replace(/<span class="ql-font-monospace">([^<>]*)<\/span>/gi,'$1')
    .replace(/<\/?p>/gi,' ').replace(/<br\s*\/?>/gi,' ')
    // Decode one HTML entity layer only, in the structured HTML body.
    .replace(/&(amp|lt|gt|quot|apos|nbsp|#39|#160|#62|#60|#38|#34);/gi,entity=>{
     const decoded:Record<string,string>={'&amp;':'&','&lt;':'<','&gt;':'>','&quot;':'"','&apos;':"'",'&nbsp;':' ','&#39;':"'",'&#160;':' ','&#62;':'>','&#60;':'<','&#38;':'&','&#34;':'"'}
     return decoded[entity.toLowerCase()]??entity
    })
  }
 }
 return visible.replace(/\s+/g,' ').trim()
}
export function compareAuditReference(payload:unknown,reference:unknown,ticket:string){
 const source=readStructuredAuditMessages(payload,ticket)
 if(typeof reference!=='string')throw Error('transcript_shape_unverified')
 const parsed=parseAuditMessages(reference)
 const normalize=(s:string)=>s.replace(/\r\n/g,'\n').trim()
 const utcStamp=(m:StructuredAuditMessage)=>{const iso=new Date(m.createdAt).toISOString();return iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4)+' '+iso.slice(11,19)}
 const mismatches:{index:number;id:string;source_chars:number;reference_chars:number;author_match:boolean;timestamp_match:boolean;body_match:boolean;body_match_after_whitespace:boolean;body_match_after_presentation:boolean;paragraph_tags:number;line_break_tags:number}[]=[]
 let bodyMatches=0,authorMatches=0,timeMatches=0,whitespaceMatches=0,presentationMatches=0
 for(let i=0;i<source.length;i++){
  const m=source[i],r=parsed[i]
  const a=!!r&&r.author.replace(/ \[nota interna\]$/i,'').trim()===m.author.trim()
  const t=!!r&&[utcStamp(m),utcStamp(m).slice(0,16),m.time,m.time.slice(0,16)].includes(r.time)
  const body=!!r&&normalize(r.text)===normalize(m.text)
  const ws=!!r&&r.text.replace(/\s+/g,' ').trim()===m.text.replace(/\s+/g,' ').trim()
  const presentation=!!r&&normalizeReferencePresentation(r.text,false)===normalizeReferencePresentation(m.text,true)
  if(a)authorMatches++;if(t)timeMatches++;if(body)bodyMatches++;if(ws)whitespaceMatches++;if(presentation)presentationMatches++
  if(!a||!t||!body)mismatches.push({index:i+1,id:m.id,source_chars:m.text.length,reference_chars:r?.text.length??0,author_match:a,timestamp_match:t,body_match:body,body_match_after_whitespace:ws,body_match_after_presentation:presentation,paragraph_tags:(m.text.match(/<\/?p>/gi)??[]).length,line_break_tags:(m.text.match(/<br\s*\/?>/gi)??[]).length})
 }
 return {structured_messages:source.length,reference_messages:parsed.length,author_matches:authorMatches,timestamp_matches:timeMatches,body_matches:bodyMatches,body_matches_after_whitespace:whitespaceMatches,body_matches_after_presentation:presentationMatches,all_reference_messages_match:parsed.length===source.length&&mismatches.length===0,all_reference_messages_equivalent:parsed.length===source.length&&authorMatches===source.length&&timeMatches===source.length&&presentationMatches===source.length,mismatches}
}


// Use the provider's own plain-text presentation after independent equivalence
// has been proved. Original IDs, authors, exact timestamps and attachment
// metadata are retained. No changes to the institutional prompt or validator.
export function buildVerifiedPlainAuditSource(payload:unknown,reference:unknown,ticket:string){
 const raw=buildStructuredAuditSource(payload,reference,ticket)
 const comparison=compareAuditReference(payload,reference,ticket)
 if(!comparison.all_reference_messages_equivalent)return {...raw,referenceComparison:comparison,rawTranscript:raw.transcript,presentation:'structured' as const}
 const ref=parseAuditMessages(reference as string)
 const visible=raw.messages.map((m,i)=>({...m,text:maskAuditText(ref[i].text)}))
 return {...renderAuditMessages(visible),referenceComparison:comparison,rawTranscript:raw.transcript,presentation:'verified_plain_text' as const}
}
