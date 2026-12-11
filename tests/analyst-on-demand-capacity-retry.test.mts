import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {retryableProviderError,runAnalystOnDemand,type OnDemandDependencies} from '../src/lib/analyst-on-demand.ts'

const migration=readFileSync(new URL('../supabase/migrations/20261210213000_analyst_on_demand.sql',import.meta.url),'utf8')

test('reserva duas vagas no limite compartilhado e contabiliza cada tentativa',()=>{
 assert.match(migration,/greatest\(0,.*old_cap.*-2\)/)
 assert.match(migration,/clickdesk_analyst_reading_attempts a where \(a\.started_at at time zone/)
 assert.match(migration,/insert into public\.clickdesk_analyst_reading_attempts\(lease_token,ticket_id,source_hash\)/)
 assert.match(migration,/pg_advisory_xact_lock\(hashtext\('vision360-batch20-20261126'\)\)/)
 // With a 20-attempt shared cap the queue stops at 18; the remaining two
 // are usable by the analyst without increasing the total cap.
 const cap=20,automaticLimit=Math.max(0,cap-2)
 assert.equal(automaticLimit,18);assert.ok(automaticLimit+1<cap);assert.equal(automaticLimit+2,cap)
})

test('somente erros HTTP temporários autorizam uma nova tentativa',()=>{
 for(const code of ['provider_http_429','provider_http_500','provider_http_502','provider_http_503','provider_http_504','professional_provider_http_503'])assert.equal(retryableProviderError(Error(code)),code)
 for(const code of ['provider_timeout','provider_unavailable','professional_timeout','provider_http_401','source_changed'])assert.equal(retryableProviderError(Error(code)),null)
 assert.match(migration,/x\.attempt_count>=3/)
 assert.match(migration,/x\.retry_after>now\(\)/)
 assert.match(migration,/x\.transcript_hash<>p_transcript_hash/)
 assert.match(migration,/x\.status='processing' and x\.lease_until>now\(\)/)
 assert.match(migration,/x\.lease_token is distinct from p_token/)
})

test('falha temporária é registrada com seu código; execução concorrente não chama o modelo',async()=>{
 let state:'free'|'processing'|'failed'='free',code:string|null=null,calls=0
 const deps:OnDemandDependencies<string,string>={
  resolve:async()=>({rating:'negative',evidence:'verified'}),
  claim:async()=>{if(state==='processing')return {status:'processing'};state='processing';return {status:'claimed',token:'unique'}},
  generate:async()=>{calls++;await new Promise(r=>setTimeout(r,5));throw Error('professional_provider_http_503')},
  finish:async()=>true,
  fail:async(_token,errorCode)=>{state='failed';code=errorCode},
 }
 const [first,second]=await Promise.allSettled([runAnalystOnDemand(deps),runAnalystOnDemand(deps)])
 assert.equal(first.status,'rejected');assert.equal(second.status,'fulfilled')
 if(second.status==='fulfilled')assert.equal(second.value.status,'processing')
 assert.equal(calls,1);assert.equal(state,'failed');assert.equal(code,'professional_provider_http_503')
})

test('nova tentativa ocorre somente depois da espera e é limitada a três reservas',async()=>{
 let now=0,retryAt=0,attempts=0,active=false,calls=0
 const deps:OnDemandDependencies<string,string>={
  resolve:async()=>({rating:'positive',evidence:'verified'}),
  claim:async()=>{if(active)return {status:'processing'};if(attempts>=3)return {status:'blocked'};if(now<retryAt)return {status:'retry_wait'};active=true;attempts++;return {status:'claimed',token:String(attempts)}},
  generate:async()=>{calls++;throw Error('provider_http_503')},finish:async()=>true,
  fail:async()=>{active=false;retryAt=now+300000},
 }
 await assert.rejects(runAnalystOnDemand(deps));assert.equal((await runAnalystOnDemand(deps)).status,'retry_wait')
 now=300000;await assert.rejects(runAnalystOnDemand(deps));now=600000;await assert.rejects(runAnalystOnDemand(deps))
 now=900000;assert.equal((await runAnalystOnDemand(deps)).status,'blocked');assert.equal(calls,3)
})
