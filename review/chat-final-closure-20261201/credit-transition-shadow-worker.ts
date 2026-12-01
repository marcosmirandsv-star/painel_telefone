import { createClient } from 'npm:@supabase/supabase-js@2'
import { decodeMcp, validEvents } from './mcp-event-fallback.js'

// Produção. Reuse the canonical public-human-last-author rule and
// historical message/event pagination. No production token, no transcripts stored.
const HOMO = 'qmetbydkepfdgfqkdkai.supabase.co'
const BASE = 'https://api.desk.click.app/api/v1'
const MAX_BATCH = 128
export type Person = { id: string; name: string; team_id: string; csat_goal?: number; clickdesk_ids?: string[] }
export type RecordValue = Record<string, unknown>
export const object = (x: unknown): RecordValue => x && typeof x === 'object' && !Array.isArray(x) ? x as RecordValue : {}
export const text = (x: unknown): string => typeof x === 'string' || typeof x === 'number' ? String(x) : ''
export const normalize = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ')
export const apprentice = (x: string) => /^(ana julia|david)( |$)/.test(normalize(x))
export const businessDate = (x: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(x))

export type FinalTicket = {
  ticket_id: string; analyst_id: string | null; analyst_name: string | null; team_id: string | null
  occurred_at: string | null; occurred_date: string | null; area: string | null
  message_id: string | null; satisfaction_label: 'positive' | 'negative' | null
  confirmed: boolean; reason: string | null; rating_timestamp_warning: boolean
}

/** Never infer final authorship from an owner, a first response, or a rating. */
function closureStillValid(current, statuses, closureTime){
 const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
 const closed=v=>["resolvido","fechado","solved","resolved","closed"].includes(norm(v));
 if(!closed(current))return false;
 return !statuses.some(e=>Date.parse(String(e.created_at||e.timestamp))>closureTime&&!closed(e.new??e.to));
}

export function finalHumanTicket(id: string, messages: unknown[], events: unknown[], ticket: RecordValue, people: Person[], complete: boolean): FinalTicket {
  const base: FinalTicket = { ticket_id: id, analyst_id: null, analyst_name: null, team_id: null, occurred_at: null, occurred_date: null, area: null, message_id: null, satisfaction_label: null, confirmed: false, reason: null, rating_timestamp_warning: false }
  const pending = (reason: string) => ({ ...base, reason })
  if (!complete) return pending('history_incomplete')
  const identities = new Map<string, string>()
  for (const item of messages.map(object)) {
    const key = text(item.id)
    const signature = JSON.stringify([item.author,item.author_user_id,item.author_type,item.created_at,item.timestamp,item.visibility])
    if (key && identities.has(key) && identities.get(key) !== signature) return pending('message_id_conflict')
    if (key) identities.set(key, signature)
  }
  const human = messages.map(object).filter(m => {
    const visibility = text(m.visibility).toLowerCase()
    const publicMessage = visibility === 'public' || m.public === true || m.is_public === true
    return publicMessage && m.public !== false && m.is_public !== false && !['private', 'internal'].includes(visibility)
      && text(m.author_type || object(m.author).type).toLowerCase() === 'agent'
  })
  if (!human.length) return pending('no_public_human_answer')
  const timestamp = (m: RecordValue) => text(m.created_at || m.timestamp)
  if (human.some(m => !Number.isFinite(Date.parse(timestamp(m))))) return pending('human_timestamp_missing')
  const closed = (value: unknown) => ['resolvido','fechado','solved','resolved','closed'].includes(normalize(text(value)))
  const statuses = events.map(object).filter(e => text(e.field) === 'status')
  const eventTime = (e: RecordValue) => Date.parse(text(e.created_at || e.timestamp))
  if (statuses.some(e => !Number.isFinite(eventTime(e)))) return pending('status_timestamp_missing')
  statuses.sort((a,b) => eventTime(a) - eventTime(b))
  const closure = statuses.filter(e => closed(e.new ?? e.to) && !closed(e.old ?? e.from)).at(-1)
  if (!closure) return pending('closure_missing')
  const end = eventTime(closure)
  if (!closureStillValid(ticket.status, statuses, end)) return pending('open_or_reopened_after_closure')
  if (statuses.some(e => e !== closure && eventTime(e) === end && !closed(e.new ?? e.to))) return pending('ambiguous_closure')
  const reopening = (e: RecordValue) => closed(e.old ?? e.from) && !closed(e.new ?? e.to)
  const start = Math.max(-Infinity,...statuses.filter(e => eventTime(e) < end && reopening(e)).map(eventTime))
  const actor = normalize(text(object(closure.actor).name || closure.actor))
  const actorType = normalize(text(closure.actor_type))
  if (!actor || ['ia','ai','bot','system','sistema'].includes(actor) || ['ai','bot','system'].includes(actorType)) return pending('nonhuman_or_unknown_closure')
  const cycleHuman = human.filter(m => Date.parse(timestamp(m)) >= start && Date.parse(timestamp(m)) <= end)
  if (!cycleHuman.length) return pending('closure_without_public_answer')
  const latestAt = Math.max(...cycleHuman.map(m => Date.parse(timestamp(m))))
  const latest = cycleHuman.filter(m => Date.parse(timestamp(m)) === latestAt)
  const author = (m: RecordValue) => text(object(m.author).name || m.author_name || (typeof m.author === 'string' ? m.author : ''))
  const names = [...new Set(latest.map(m => normalize(author(m))))]
  if (names.length !== 1 || !names[0]) return pending('final_author_ambiguous')
  const ids = [...new Set(latest.map(m=>text(m.author_user_id)).filter(Boolean))]
  if(ids.length>1)return pending('final_author_ambiguous')
  const byName=people.filter(p=>normalize(p.name)===names[0])
  const byId=ids.length?people.filter(p=>p.clickdesk_ids?.includes(ids[0])):[]
  if(byId.length && byName.some(p=>p.id!==byId[0].id))return pending('final_author_identity_conflict')
  if(ids.length && !byId.length && byName.some(p=>p.clickdesk_ids?.length))return pending('final_author_identity_conflict')
  const found=byId.length?byId:byName
  if (found.length !== 1) return pending('final_author_not_in_eligible_registry')
  const person = found[0]
  if (apprentice(person.name)) return pending('final_author_apprentice')
  if (actor !== names[0] && actor !== normalize(person.name)) return pending('closer_differs_from_last_agent')
  const last = latest[0]
  if (!text(last.id)) return pending('final_message_id_missing')
  const at = new Date(latestAt).toISOString()
  const departmentEvents = events.map(object).filter(e => text(e.field) === 'department' && Number.isFinite(Date.parse(text(e.created_at || e.timestamp))))
  const before = departmentEvents.filter(e => Date.parse(text(e.created_at || e.timestamp)) <= latestAt).sort((a,b) => Date.parse(text(b.created_at || b.timestamp)) - Date.parse(text(a.created_at || a.timestamp)))
  const after = departmentEvents.filter(e => Date.parse(text(e.created_at || e.timestamp)) > latestAt).sort((a,b) => Date.parse(text(a.created_at || a.timestamp)) - Date.parse(text(b.created_at || b.timestamp)))
  const area = before.length ? text(before[0].to || before[0].new) : after.length ? text(after[0].from || after[0].old) : ''
  const satisfaction = object(ticket.satisfaction)
  const sentiment = text(satisfaction.sentiment).toLowerCase()
  const score = ['positive','negative'].includes(sentiment) ? sentiment as 'positive'|'negative' : null
  const ratedAt = text(satisfaction.rated_at || satisfaction.created_at)
  const ratingTimeKnown = Number.isFinite(Date.parse(ratedAt))
  // Official rule: the ticket's explicit evaluation follows its proven final human.
  // Keep chronology warnings visible; never introduce a new rating eligibility rule.
  const ratingPending = score !== null && (!ratingTimeKnown || Date.parse(ratedAt) < end || statuses.some(e => reopening(e) && eventTime(e) >= end && eventTime(e) <= Date.parse(ratedAt)))
  return { ...base, analyst_id: person.id, analyst_name: person.name, team_id: person.team_id, occurred_at: at, occurred_date: businessDate(at), area: area || null,
    message_id: text(last.id), confirmed: true, satisfaction_label: ratingPending ? null : score, rating_timestamp_warning: ratingPending }
}

export function aggregateFinal(rows: FinalTicket[]) {
  const attendances = new Set(rows.map(r => r.ticket_id)).size
  const positive_reviews = rows.filter(r => r.satisfaction_label === 'positive').length
  const negative_reviews = rows.filter(r => r.satisfaction_label === 'negative').length
  const reviews = positive_reviews + negative_reviews
  return { attendances, positive_reviews, negative_reviews, reviews,
    csat: reviews ? Math.round(positive_reviews / reviews * 10000) / 100 : null,
    review_percentage: attendances ? Math.round(reviews / attendances * 10000) / 100 : null }
}

/** Matches the existing self-podium SQL thresholds, ordering and team-average denominator. */
export function finalPodium(rows: FinalTicket[], people: Person[], id: string) {
  const person = people.find(p => p.id === id)
  const team = people.filter(p => p.team_id === person?.team_id && !apprentice(p.name)).map(p => ({ id: p.id, ...aggregateFinal(rows.filter(r => r.analyst_id === p.id)) })).filter(p => p.attendances > 0)
  const average = team.length ? Math.round(team.reduce((s,p) => s + p.attendances, 0) / team.length * 100) / 100 : 0
  const eligible = (p: typeof team[number]) => (p.csat ?? 0) >= 90 && (p.review_percentage ?? 0) >= 25 && p.attendances >= average
  team.sort((a,b) => Number(eligible(b))-Number(eligible(a)) || (b.csat??0)-(a.csat??0) || (b.review_percentage??0)-(a.review_percentage??0) || b.attendances-a.attendances || a.id.localeCompare(b.id))
  const own = team.find(p => p.id === id)
  const csat_met = (own?.csat ?? 0) >= 90, review_met = (own?.review_percentage ?? 0) >= 25, volume_met = (own?.attendances ?? 0) >= average
  return { team_average_attendances: average, team_analysts_with_data: team.length, total_ranked: team.length,
    position: own ? team.findIndex(p => p.id === id)+1 : null, eligible: own ? eligible(own) : false,
    criteria: { csat_min:90, review_min:25, volume_min:average, csat_met, review_met, volume_met, completed:Number(csat_met)+Number(review_met)+Number(volume_met) } }
}


// Exact payload-unwrapping dependency of the canonical history reader.
const unwrap = (payload: unknown) => {
  const p = object(payload)
  return object(p.ticket || p.data || p)
}

export async function readTicketHistory(id: string, get: (path:string)=>Promise<unknown>) {
  const ticketRequest = get('/tickets/'+encodeURIComponent(id))
  async function collection(kind:'messages'|'events') {
    const result: unknown[] = [], seen = new Set<string>()
    for (let page=1;page<=50;page++) {
      const raw=await get('/tickets/'+encodeURIComponent(id)+'/'+kind+'?page='+page+'&per_page=200')
      const payload=object(raw)
      const inner=object(payload.data)
      const values=Array.isArray(raw)?raw:payload[kind] ?? inner[kind] ?? payload.data
      if (!Array.isArray(values)) return { records:result, complete:false }
      const signature=JSON.stringify(values.map(v=>text(object(v).id)))
      if (values.length && seen.has(signature)) return { records:result, complete:false }
      seen.add(signature);result.push(...values)
      const lastPage=Number(payload.last_page || object(payload.meta).last_page || inner.last_page)
      if (Number.isFinite(lastPage) && lastPage>=page) {
        if(page===lastPage)return {records:result,complete:true}
      } else if(values.length<200)return {records:result,complete:true}
    }
    return {records:result,complete:false}
  }
  const [ticketPayload,messages,events]=await Promise.all([ticketRequest,collection('messages'),collection('events')])
  const ticket=unwrap(ticketPayload)
  if(text(ticket.id)!==id)return {ticket,messages:[],events:[],complete:false}
  const embedded=Array.isArray(ticket.messages)?ticket.messages:[]
  const fetched=new Set(messages.records.map(m=>text(object(m).id)))
  // Detail can expose later records omitted by /messages. Never credit a truncated history.
  const detailMatches=Array.isArray(ticket.messages) && embedded.every(m=>fetched.has(text(object(m).id)))
  if(events.complete && embedded.length>messages.records.length && messages.records.length>=200) {
    // The messages endpoint can ignore page and cap results at 200. Accept
    // the full detail only when a separately generated transcript corroborates
    // every message timestamp, human author and visibility, in the same order.
    const ids=embedded.map(value=>text(object(value).id))
    const unique=ids.every(Boolean)&&new Set(ids).size===ids.length
    const byId=new Map(embedded.map(value=>[text(object(value).id),object(value)]))
    const author=(m:Record<string,unknown>)=>text(object(m.author).name||m.author_name||(typeof m.author==='string'?m.author:'')).normalize('NFKC').trim().toLowerCase()
    const consistent=messages.records.every(value=>{
      const m=object(value),d=byId.get(text(m.id))
      return d&&text(d.created_at||d.timestamp)===text(m.created_at||m.timestamp)&&author(d)===author(m)&&text(d.visibility)===text(m.visibility)&&text(d.author_type)===text(m.author_type)
    })
    if(unique&&consistent) {
      const raw=await get('/tickets/'+encodeURIComponent(id)+'/transcript')
      const transcript=typeof raw==='string'?raw:text(object(raw).transcript||object(raw).text)
      const headers=Array.from(transcript.matchAll(/^\[(\d{2}\/\d{2}\/\d{4} \d{2}:\d{2})\] ([^\r\n]+):\s*$/gm))
      const corroborated=headers.length===embedded.length&&embedded.every((value,index)=>{
        const m=object(value),header=headers[index],at=new Date(text(m.created_at||m.timestamp))
        if(!Number.isFinite(at.getTime()))return false
        const iso=at.toISOString(),stamp=iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4)+' '+iso.slice(11,16)
        const internal=['private','internal'].includes(text(m.visibility).toLowerCase())||m.public===false||m.is_public===false
        if(header[1]!==stamp||internal!==/ \[nota interna\]$/i.test(header[2]))return false
        return text(m.author_type||object(m.author).type).toLowerCase()!=='agent'||Boolean(author(m)&&author(m)===header[2].replace(/ \[nota interna\]$/i,'').normalize('NFKC').trim().toLowerCase())
      })
      if(corroborated)return {ticket,messages:embedded,events:events.records,complete:true,history_source:'detail_and_transcript'}
    }
  }
  return { ticket, messages:messages.records, events:events.records,
    complete:messages.complete && events.complete && detailMatches }
}


export function provenOutsidePeriodAt(messages:unknown[],complete:boolean,startDate:string):string|null {
 if(!complete)return null
 const human=messages.map(object).filter(m=>{
  const visibility=text(m.visibility).toLowerCase()
  return (visibility==='public'||m.public===true||m.is_public===true)&&m.public!==false&&m.is_public!==false&&!['private','internal'].includes(visibility)
   &&text(m.author_type||object(m.author).type).toLowerCase()==='agent'
 })
 if(!human.length)return null
 const times=human.map(m=>Date.parse(text(m.created_at||m.timestamp)))
 if(times.some(t=>!Number.isFinite(t)))return null
 const at=new Date(Math.max(...times)).toISOString()
 return businessDate(at)<startDate?at:null
}

type Candidate = { id:string; version:string; sourceDay:string; origin:string }
const str=(x:unknown)=>typeof x==='string'?x:''
async function clickdeskRest(path:string,key:string,account:string) {
  const ctl=new AbortController()
  const timer=setTimeout(()=>ctl.abort(),12000)
  try {
    const r=await fetch(BASE+path,{headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json'},signal:ctl.signal})
    if(!r.ok)throw Error('clickdesk_http_'+r.status)
    const raw=await r.text()
    try{return JSON.parse(raw)}catch{return raw}
  } finally {clearTimeout(timer)}
}
export async function readEventsWithFallback(path:string, rest:()=>Promise<unknown>, mcp:()=>Promise<unknown>) {
  if(!/^\/tickets\/\d+\/events\?page=1&per_page=200$/.test(path))return rest()
  let original:unknown
  try {
    const raw=await rest()
    const data=object(raw)
    const values=Array.isArray(raw)?raw:data.events??object(data.data).events??data.data
    if(validEvents(values))return raw
    original=Error('invalid_rest_events')
  } catch(error) {
    if(error instanceof Error && /^clickdesk_http_(401|403|429)$/.test(error.message))throw error
    original=error
  }
  try {
    const events=decodeMcp(await mcp())
    if(!events.length||events.length>=200)throw Error('mcp_event_coverage_unproven')
    return events
  } catch(error) {
    if(error instanceof Error && /^clickdesk_http_(401|403|429)$/.test(error.message))throw error
    throw original
  }
}
async function clickdeskGet(path:string,key:string,account:string) {
  return readEventsWithFallback(path,()=>clickdeskRest(path,key,account),async()=>{
    const response=await fetch('https://api.desk.click.app/api/mcp',{
      method:'POST',signal:AbortSignal.timeout(8000),
      headers:{Authorization:'Bearer '+key,'X-Account-Id':account,Accept:'application/json, text/event-stream','Content-Type':'application/json','MCP-Protocol-Version':'2025-06-18'},
      body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'call_api',arguments:{method:'GET',path:'api/v1'+path.split('?')[0]}}})
    })
    if(!response.ok)throw Error('clickdesk_http_'+response.status)
    return response.json()
  })
}

// Isolated candidate for review. Note 3 retains the existing negative CSAT bucket; neutral audit remains separate.
function normalizeRating(ticket){
 const norm=v=>typeof v==="string"||typeof v==="number"?String(v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim():"";
 const labels={"1":"negative","2":"negative","3":"negative","4":"positive","5":"positive","pessimo":"negative","ruim":"negative","neutro":"negative","regular":"negative","bom":"positive","boa":"positive","otimo":"positive","otima":"positive","positive":"positive","positiva":"positive","negative":"negative","negativa":"negative","neutral":"negative","good":"positive","bad":"negative","excellent":"positive","terrible":"negative"};
 for(const v of [ticket.satisfaction,ticket.rating,ticket.csat]){
  const raw=v&&typeof v==="object"?[v.rating,v.label,v.sentiment]:[v];
  const known=[...new Set(raw.map(x=>labels[norm(x)]).filter(Boolean))];
  if(known.length>1)return null;
  if(known.length===1)return known[0];
 }
 return null;
}


// Shadow integration: read only, no apply RPC, no operational schedule.
const ids=['1098798','1119093','1114817','1109905','1112042','1103297','1109506','1108510','1097555'];
export function classifyDecision(row:FinalTicket,complete:boolean,status:string,latestStatus:string,actorType:string,actor:string):{decision:'invalid'|'valid'|'review',reason:string}{
 if(!complete)return {decision:'review',reason:'history_incomplete'};
 const open=(s:string)=>['open','aberto','pending','pendente','waiting','aguardando','in progress','em atendimento'].includes(normalize(s));
 const closed=(s:string)=>['closed','resolved','solved','fechado','resolvido'].includes(normalize(s));
 if(row.confirmed)return {decision:'valid',reason:'human_closure_verified'};
 if(row.reason==='open_or_reopened_after_closure'&&open(status)&&open(latestStatus))return {decision:'invalid',reason:'open_or_reopened'};
 if(row.reason==='nonhuman_or_unknown_closure'&&closed(status)&&closed(latestStatus)){
  if(['ai','ia','bot'].includes(normalize(actorType))||['ai','ia','bot'].includes(normalize(actor)))return {decision:'invalid',reason:'closed_by_ai'};
  if(normalize(actorType)==='system'||['system','sistema'].includes(normalize(actor)))return {decision:'invalid',reason:'closed_by_system'};
 }
 return {decision:'review',reason:row.reason??'unproven_closure'};
}
async function hashEvidence(value:unknown){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value))))).map(x=>x.toString(16).padStart(2,'0')).join('');}

Deno.serve(async(req:Request)=>{
 if(req.method!=='POST')return Response.json({error:'method_not_allowed'},{status:405});
 const url=Deno.env.get('SUPABASE_URL')??'';
 if(!url || new URL(url).hostname!==HOMO)return Response.json({error:'wrong_project'},{status:403});
 const token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'').trim()??'';
 if(!token)return Response.json({error:'unauthorized'},{status:401});
 const raw=Deno.env.get('SUPABASE_SECRET_KEYS');
 const secret=raw?JSON.parse(raw).default:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!secret)return Response.json({error:'admin_config_unavailable'},{status:503});
 const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
 const creds=await admin.rpc('get_clickdesk_cron_credentials',{p_token:token});
 if(creds.error||!creds.data)return Response.json({error:'unauthorized'},{status:401});
 let body:RecordValue;try{body=object(await req.json())}catch{return Response.json({error:'invalid_body'},{status:400})}
 if(Object.keys(body).length!==1||body.dry_run!==true)return Response.json({error:'dry_run_only'},{status:400});
 const key=str(creds.data.api_key),account=str(creds.data.account_id);
 if(!key||!account)return Response.json({error:'clickdesk_config_unavailable'},{status:503});
 const [roster,registry]=await Promise.all([admin.from('chat_analysts').select('id,name,team_id,csat_goal').eq('active',true),admin.from('clickdesk_official_owner_registry').select('clickdesk_owner_id,source_owner_name').eq('source_scope','suporte_erp_fiscal').eq('active',true)]);
 if(roster.error||registry.error)return Response.json({error:'registry_unavailable'},{status:503});
 const excluded=new Set(['1','12','21','26','57','59','61','77']);
 const people:Person[]=(roster.data??[]).map((a:any)=>({...a,clickdesk_ids:(registry.data??[]).filter((r:any)=>normalize(r.source_owner_name)===normalize(a.name)&&!excluded.has(String(r.clickdesk_owner_id))).map((r:any)=>String(r.clickdesk_owner_id))})).filter((a:Person)=>a.clickdesk_ids?.length&&!apprentice(a.name));
 const [credits,inventory]=await Promise.all([
 admin.from('clickdesk_final_ticket_ledger').select('ticket_id,analyst_id,team_id,updated_at,evidence_version').in('ticket_id',ids),
 admin.from('clickdesk_period_inventory_candidates').select('ticket_id,source_updated_at').in('ticket_id',ids)
 ]);
 if(credits.error||inventory.error)return Response.json({error:'credit_snapshot_unavailable'},{status:503});
 const results=[];
 for(const id of ids){
  try{
   const h=await readTicketHistory(id,path=>clickdeskGet(path,key,account));
   const row=finalHumanTicket(id,h.messages,h.events,h.ticket,people,h.complete);
   const status=text(h.ticket.status);
   const sts=h.events.map(object).filter(e=>text(e.field)==='status');
   const time=(e:RecordValue)=>Date.parse(text(e.created_at||e.timestamp));
   const closed=(v:unknown)=>['resolvido','fechado','solved','resolved','closed'].includes(normalize(text(v)));
   const closure=sts.filter(e=>closed(e.new??e.to)&&!closed(e.old??e.from)&&Number.isFinite(time(e))).sort((a,b)=>time(a)-time(b)).at(-1);
   const latest=sts.filter(e=>Number.isFinite(time(e))).sort((a,b)=>time(a)-time(b)).at(-1);
   const actor=closure?text(object(closure.actor).name||closure.actor):null;
   const actorType=closure?text(closure.actor_type):null;
   const satisfaction=object(h.ticket.satisfaction);
   const rating=normalizeRating(h.ticket);
   const previous=(credits.data??[]).find((x:any)=>x.ticket_id===id);
   const versions=(inventory.data??[]).filter((x:any)=>x.ticket_id===id).map((x:any)=>Date.parse(x.source_updated_at)).filter(Number.isFinite);
   const sourceVersion=text(h.ticket.updated_at||h.ticket.updatedAt);
   const observedAt=new Date().toISOString();
   const latestStatus=latest?text(latest.new??latest.to):'';
   const decision=classifyDecision(row,h.complete,status,latestStatus,actorType??'',actor??'');
   const fresh=Boolean(sourceVersion&&Number.isFinite(Date.parse(sourceVersion))&&versions.length&&Date.parse(sourceVersion)>=Math.max(...versions)&&Date.parse(sourceVersion)<=Date.parse(observedAt));
   // Do not silently substitute the inventory timestamp for source evidence.
   const evidenceHash=await hashEvidence({id,sourceVersion,status,latestStatus,actor,actorType,closureAt:closure?time(closure):null,messageCount:h.messages.length,eventCount:h.events.length,reason:decision.reason,rating,ratedAt:text(satisfaction.rated_at),lastMessage:row.message_id});
   const transition=previous&&fresh&&decision.decision==='invalid'?{
    p_ticket_id:id,p_expected_ledger_updated_at:previous.updated_at,p_source_version:sourceVersion,p_observed_at:observedAt,p_decision:'invalid',p_reason:decision.reason,p_evidence_hash:evidenceHash,p_history_complete:h.complete
   }:null;
   results.push({ticket_id:id,status,history_complete:h.complete,decision,source_version:sourceVersion,inventory_fresh:fresh,prior_credit:Boolean(previous),transition,confirmed:row.confirmed,analyst_name:row.analyst_name,rating:row.satisfaction_label});

  }catch(e){results.push({ticket_id:id,error:e instanceof Error&&/^clickdesk_http_\d+$/.test(e.message)?e.message:'history_read_failed'})}
 }
 return Response.json({ok:true,dry_run:true,rows_written:0,results});
});
