import {test} from 'node:test'
import assert from 'node:assert/strict'
import {onDemandRating,runAnalystOnDemand,type OnDemandDependencies} from '../src/lib/analyst-on-demand.ts'

test('separa as cinco notas e não presume classificação desconhecida',()=>{
 assert.deepEqual(['Péssimo','Ruim','Neutro','Bom','Ótimo',''].map(onDemandRating),['negative','negative','neutral','positive','positive',null])
})

test('reutiliza leitura existente sem chamar o modelo',async()=>{
 let calls=0
 const deps:OnDemandDependencies<string,string>={resolve:async()=>({rating:'positive',evidence:'conversa'}),claim:async()=>({status:'available',analysis:'salva'}),generate:async()=>{calls++;return 'nova'},finish:async()=>true,fail:async()=>{}}
 assert.deepEqual(await runAnalystOnDemand(deps),{status:'available',analysis:'salva'})
 assert.equal(calls,0)
})

test('reserva única, entrega imediata e gravação protegida',async()=>{
 let reserved=false,generated=0,saved=''
 const deps:OnDemandDependencies<string,string>={resolve:async()=>({rating:'negative',evidence:'conversa'}),claim:async()=>{if(reserved)return {status:'processing'};reserved=true;return {status:'claimed',token:'lease'}},generate:async()=>{generated++;await new Promise(r=>setTimeout(r,5));return 'parecer'},finish:async(token,value)=>{assert.equal(token,'lease');saved=value;return true},fail:async()=>{}}
 const [a,b]=await Promise.all([runAnalystOnDemand(deps),runAnalystOnDemand(deps)])
 assert.deepEqual([a.status,b.status].sort(),['available','processing'])
 assert.equal(generated,1);assert.equal(saved,'parecer')
})

test('não gera com autoria não comprovada nem exibe resultado com fonte alterada',async()=>{
 let calls=0,failed=''
 const deps:OnDemandDependencies<string,string>={resolve:async()=>null,claim:async()=>{calls++;return {status:'claimed',token:'lease'}},generate:async()=>{calls++;return 'parecer'},finish:async()=>false,fail:async token=>{failed=token}}
 assert.equal((await runAnalystOnDemand(deps)).status,'unverified');assert.equal(calls,0)
 deps.resolve=async()=>({rating:'positive',evidence:'conversa'})
 assert.deepEqual(await runAnalystOnDemand(deps),{status:'changed'})
 assert.equal(failed,'lease')
})

test('libera reserva quando o modelo falha',async()=>{
 let failed=''
 const deps:OnDemandDependencies<string,string>={resolve:async()=>({rating:'negative',evidence:'conversa'}),claim:async()=>({status:'claimed',token:'lease'}),generate:async()=>{throw Error('provider')},finish:async()=>true,fail:async(token)=>{failed=token}}
 await assert.rejects(runAnalystOnDemand(deps),/provider/);assert.equal(failed,'lease')
})
