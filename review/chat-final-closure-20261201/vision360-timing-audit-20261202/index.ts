import {createClient} from 'npm:@supabase/supabase-js@2.110.5'
import {readTicketHistory} from './history.ts'
const HOST='qmetbydkepfdgfqkdkai.supabase.co'
const IDS=new Set(['1088556','1095970','1096509','1096736','1097741','1098046','1098478','1098557','1125517'])
const EXPIRY=Date.parse('2026-12-03T00:00:00Z')
const rec=(v:unknown):Record<string,any>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,any>:{}
const txt=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v):''
const norm=(v:unknown)=>txt(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/\s+/g,' ')
const timestamp=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:?\d{2})?$/.test(v)?v:null
const stamp=(v:unknown)=>{const t=timestamp(v);return t&&/(Z|[+-]\d{2}:?\d{2})$/.test(t)&&Number.isFinite(Date.parse(t))?Date.parse(t):null}
const score=(v:unknown)=>{const x=typeof v==='number'?v:typeof v==='string'&&/^[1-5]$/.test(v)?Number(v):0;return Number.isInteger(x)&&x>=1&&x<=5?x:null}
const states=new Set(['closed','resolved','solved','fechado','resolvido','open','opened','aberto','pending','pendente','waiting','aguardando','new','novo','in_progress','em atendimento'])
const state=(v:unknown)=>states.has(norm(v))?norm(v):'other'
const closed=(v:unknown)=>['closed','resolved','solved','fechado','resolvido'].includes(norm(v))
Deno.serve(async req=>{
 if(req.method!=='POST'||Date.now()>EXPIRY||new URL(Deno.env.get('SUPABASE_URL')||'https://invalid.invalid').hostname!==HOST)return Response.json({error:'closed'},{status:403})
 const token=req.headers.get('authorization')?.replace(/^Bearer\s+/i,'').trim()
 if(!token)return Response.json({error:'unauthorized'},{status:401})
 const raw=Deno.env.get('SUPABASE_SECRET_KEYS'),key=raw?JSON.parse(raw).default:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
 if(!key)return Response.json({error:'configuration_unavailable'},{status:503})
 const db=createClient('https://'+HOST,key,{auth:{persistSession:false,autoRefreshToken:false}})
 const auth=await db.rpc('get_clickdesk_cron_credentials',{p_token:token})
 if(auth.error||!auth.data?.api_key||!auth.data?.account_id)return Response.json({error:'unauthorized'},{status:401})
 const body=await req.json().catch(()=>null),id=body?.ticket_id
 if(!IDS.has(id)||body?.dry_run!==true||Object.keys(body).length!==2)return Response.json({error:'scope'},{status:400})
 let calls=0
 const get=async(path:string)=>{
  if(++calls>12)throw Error('source_call_cap')
  const allowed=new RegExp('^/tickets/'+id+'(?:/(?:messages|events)\\?page=[0-9]+&per_page=200|/transcript)?$')
  if(!allowed.test(path))throw Error('source_path_rejected')
  const r=await fetch('https://api.desk.click.app/api/v1'+path,{headers:{Authorization:'Bearer '+auth.data.api_key,'X-Account-Id':String(auth.data.account_id),Accept:'application/json'},signal:AbortSignal.timeout(15000)})
  if(!r.ok)throw Error('source_http_'+r.status)
  const data=await r.text();try{return JSON.parse(data)}catch{return data}
 }
 try{
  const [h,v,l]=await Promise.all([readTicketHistory(id,get),db.from('clickdesk_official_period_votes').select('analyst_id,original_label,sentiment,rated_at').eq('period_start','2026-11-01').eq('period_end','2026-11-30').eq('ticket_id',id),db.from('clickdesk_final_ticket_ledger').select('analyst_id,last_public_message_id,last_public_at').eq('ticket_id',id).maybeSingle()])
  if(v.error||l.error||v.data?.length!==1)throw Error('official_evidence_unavailable')
  const official=v.data[0],ledger=l.data
  const person=await db.from('chat_analysts').select('name').eq('id',official.analyst_id).single()
  if(person.error)throw Error('official_analyst_unavailable')
  const rating=rec(h.ticket.satisfaction),rated=stamp(rating.rated_at),officialAt=stamp(official.rated_at)
  const transitions=h.events.map(rec).filter(e=>e.field==='status').map(e=>({at:timestamp(e.created_at||e.timestamp),from:state(e.old??e.from),to:state(e.new??e.to),is_closure:closed(e.new??e.to)&&!closed(e.old??e.from),actor_matches_official:norm(rec(e.actor).name||e.actor)===norm(person.data.name),actor_type:['agent','human','system','bot','ai','customer','user'].includes(norm(e.actor_type))?norm(e.actor_type):'unknown'}))
  const closure=transitions.filter(e=>e.is_closure&&stamp(e.at)!==null).sort((a,b)=>stamp(a.at)!-stamp(b.at)!).at(-1)
  const sameMinute=rated!==null&&officialAt!==null&&Math.floor(rated/60000)===Math.floor(officialAt/60000)
  const labelMatches=norm(rating.label)===norm(official.original_label)&&norm(rating.sentiment)===norm(official.sentiment)
  const message=h.messages.map(rec).filter(m=>txt(m.id)===txt(ledger?.last_public_message_id))
  const history=Array.isArray(rating.history)?rating.history.slice(0,20).map((v:any)=>{const x=rec(v);return {at:timestamp(x.rated_at||x.created_at||x.timestamp),rating:score(x.rating),sentiment:['positive','negative'].includes(norm(x.sentiment))?norm(x.sentiment):null}}):null
  return Response.json({ok:true,ticket_id:id,dry_run:true,rows_written:0,ai_calls:0,source_calls:calls,history_complete:h.complete,messages:h.messages.length,events:h.events.length,status:state(h.ticket.status),closed_at:timestamp(h.ticket.closed_at),rated_at:timestamp(rating.rated_at),score:score(rating.rating),label_matches_official:labelMatches,official_rated_at:official.rated_at,same_official_minute:sameMinute,rating_history:history,transitions,ledger_message_found:message.length===1,ledger_message_timestamp:message.length===1?timestamp(message[0].created_at||message[0].timestamp):null,ledger_owner_matches:ledger?.analyst_id===official.analyst_id,closure_actor_matches:closure?.actor_matches_official??null,closure_before_rating:closure&&rated!==null?stamp(closure.at)!<rated:null})
 }catch(e){const code=e instanceof Error&&/^(source_http_\d{3}|source_call_cap|source_path_rejected|official_evidence_unavailable|official_analyst_unavailable)$/.test(e.message)?e.message:'diagnostic_failed';return Response.json({ok:false,ticket_id:id,error:code,rows_written:0,ai_calls:0},{status:503})}
})
