import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import ts from 'typescript'
import {conversationFromDetail,conversationFromTranscript} from '../src/lib/analyst-conversation.ts'
import {qualitativeDisplayStatus} from '../src/lib/qualitative-display.ts'

const own='97f0071d-ae22-4d90-8c4d-1545e00b4a7d',other='24e897bb-80c4-4710-be3f-b5a71efabe41'
const source=readFileSync(new URL('../src/app/api/clickdesk/my-reviews/route.ts',import.meta.url),'utf8')
const compiled=ts.transpileModule(source.replace(/^import[^\r\n]*\r?\n/gm,'').replace(/export /g,''),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText
function harness({environment='producao',capture=true,management=false,emptyTranscript=false,emptyDetail=false,pendingReason='',pendingTicket='100',withoutLedger=false}={}) {
  let fetches=0,queries=0,priorities=0
  const rows=[{ticket_id:'100',ticket_number:'111',rated_at:'2026-11-04T15:00:00Z',sentiment:'positive',original_label:'Ótimo',analyst_id:own},{ticket_id:'101',ticket_number:'112',rated_at:'2026-11-05T15:00:00Z',sentiment:'negative',original_label:'Neutro',analyst_id:own},{ticket_id:'102',ticket_number:'113',rated_at:'2026-11-06T15:00:00Z',sentiment:'negative',original_label:'Ruim',analyst_id:other}]
  const db={rpc:async()=>({data:capture?[{}]:[],error:null}),from:(name:string)=>{
    queries++;const filters:Record<string,unknown>={}
    const chain={select(){return chain},eq(key:string,value:unknown){filters[key]=value;return chain},in(){return chain},order(){return chain},range(){return chain},async maybeSingle(){const row=rows.find(row=>row.analyst_id===filters.analyst_id&&row.ticket_id===filters.ticket_id);return {data:row?{...row,source_hash:'a'.repeat(64)}:null,error:null}},then(resolve:(r:unknown)=>unknown){
      const data=name==='clickdesk_official_period_votes'?rows.filter(row=>row.analyst_id===filters.analyst_id):name==='clickdesk_final_ticket_ledger'?(withoutLedger?[]:[{ticket_id:'100'}]):name==='clickdesk_final_ticket_pending'&&pendingReason?[{ticket_id:pendingTicket,reason:pendingReason}]:[]
      return Promise.resolve({data,error:null}).then(resolve)
    }};return chain
  }}
  class ApiError extends Error{constructor(public status:number,message:string){super(message)}}
  const runtime=runInNewContext(compiled+'\n({GET,POST})',{ApiError,URL,Date,Set,AbortSignal,Response,isChatProductionEnabled:()=>environment==='producao',
    getServerSupabaseConfig:()=>({environment,url:'https://qmetbydkepfdgfqkdkai.supabase.co'}),authorizeClickDeskSessionClient:async()=>({isManagement:management,chatAnalystId:own,admin:db}),
    handle:async(fn:()=>Promise<Response>)=>{try{return await fn()}catch(error){return Response.json({erro:(error as Error).message},{status:(error as ApiError).status||503})}},json:Response.json,
    productionReadAdmin:()=>({rpc:async(name:string,args:Record<string,unknown>)=>{assert.equal(name,'prioritize_own_vision360_ticket');assert.equal(args.p_analyst,own);priorities++;return {data:'prioritized',error:null}}}),conversationFromDetail,conversationFromTranscript,readFinalLedger:async()=>[],qualitativeDisplayStatus,
    process:{env:{CLICKDESK_API_KEY:'fixture',CLICKDESK_ACCOUNT_ID:'fixture',VERCEL_ENV:'production'}},fetch:async(url:string)=>{fetches++;return Response.json(url.endsWith('/transcript')?(emptyTranscript?null:{transcript:'[04/11/2026 12:00] Analista: Conversa de teste'}):(emptyDetail?null:{id:100,messages:[{id:1,author:'Analista',author_type:'agent',visibility:'public',body:'Conversa de teste',created_at:'2026-11-04T15:00:00Z',attachments:[]}]}))},
  }) as {GET:(r:Request)=>Promise<Response>;POST:(r:Request)=>Promise<Response>}
  const {GET,POST}=runtime
  return {post:(body:unknown)=>POST(new Request('https://example.test/api',{method:'POST',body:JSON.stringify(body)})),runOctober:()=>GET(new Request('https://example.test/api?start=2026-10-01&end=2026-10-31')),run:(query='')=>GET(new Request('https://example.test/api?start=2026-11-01&end=2026-11-11'+query)),stats:()=>({fetches,queries,priorities})}
}

test('avaliações próprias sem ledger permitem solicitar verificação antes da análise',async()=>{
  const h=harness(),response=await h.run(),data=await response.json()
  assert.equal(response.status,200);assert.deepEqual(data.totals,{total:2,positive:1,negative:1})
  assert.deepEqual(data.items.map((item:{ticket_id:string})=>item.ticket_id),['100','101'])
  assert.equal(data.items[0].can_analyze,true);assert.equal(data.items[1].can_analyze,true)
  assert.equal(h.stats().fetches,0)
})
test('permite somente pedir verificação para pendência específica sem ledger e fora dos neutros',async()=>{
 const get=async(options:Parameters<typeof harness>[0])=>(await (await harness(options).run()).json()).items
 assert.equal((await get({pendingReason:'rated_attribution_unverified',withoutLedger:true}))[0].can_analyze,true)
 assert.equal((await get({pendingReason:'history_incomplete',withoutLedger:true}))[0].can_analyze,false)
 assert.equal((await get({pendingReason:'rated_attribution_unverified'}))[0].can_analyze,false)
 assert.equal((await get({pendingReason:'rated_attribution_unverified',pendingTicket:'101',withoutLedger:true}))[1].can_analyze,false)
})
test('outro analista e ambiente de homologação são recusados antes de consultar tickets',async()=>{
  const h=harness();assert.equal((await h.run('&analyst_id='+other)).status,403);assert.equal(h.stats().queries,0)
  const production=harness({environment:'homologacao'});assert.equal((await production.run()).status,404);assert.equal(production.stats().queries,0)
})
test('conversa de ticket alheio não é enviada à API; própria abre sem disparar IA',async()=>{
  const h=harness();assert.equal((await h.run('&ticket_id=102')).status,404);assert.equal(h.stats().fetches,0)
  const response=await h.run('&ticket_id=100');assert.equal(response.status,200);assert.equal((await response.json()).messages[0].text,'Conversa de teste');assert.equal(h.stats().fetches,1)
})
test('captura ausente e datas inválidas não aparecem como zero avaliações',async()=>{
  assert.equal((await harness({capture:false}).run()).status,503)
  assert.equal((await harness().run('&start=2026-11-02')).status,400)
})


test('detalhe sem conteúdo consulta a transcrição própria após comprovar autoria',async()=>{
  const h=harness({emptyDetail:true}),response=await h.run('&ticket_id=100')
  assert.equal(response.status,200)
  assert.match((await response.json()).notice,/Anexos não são exibidos/)
  assert.equal(h.stats().fetches,2)
})

test('duas fontes vazias são indisponibilidade, não prova de conversa inexistente',async()=>{
  const h=harness({emptyTranscript:true,emptyDetail:true}),response=await h.run('&ticket_id=100')
  assert.equal(response.status,503)
  assert.match((await response.json()).erro,/não disponibilizou texto/)
  assert.equal(h.stats().fetches,2)
})


test('Outubro usa notas originais da captura oficial e não o ledger legado',async()=>{
  const response=await harness().runOctober(),data=await response.json()
  assert.equal(response.status,200)
  assert.deepEqual(data.totals,{total:2,positive:1,negative:1})
  assert.equal((await harness({capture:false}).runOctober()).status,503)
})


test('opening may prioritize only own non-neutral official ticket; never calls source or model',async()=>{
 const h=harness(),body={start:'2026-11-01',end:'2026-11-11',ticket_id:'100'}
 const r=await h.post(body);assert.equal(r.status,200);assert.equal((await r.json()).status,'prioritized')
 for(const ticket_id of ['101','102'])assert.equal((await h.post({...body,ticket_id})).status,404)
 assert.equal((await h.post({...body,force:true})).status,400)
 assert.equal((await harness({management:true}).post(body)).status,403)
 assert.equal((await harness({environment:'homologacao'}).post(body)).status,404)
 assert.equal(h.stats().priorities,1);assert.equal(h.stats().fetches,0)
})
