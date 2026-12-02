'use client'
import Link from 'next/link'
import {useEffect,useState} from 'react'
import {supabase} from '@/lib/supabase'

type Ticket={ticket_id:string;status:string;attempts:number;error_code:string|null;completed_at:string|null;outcome?:string;manual:{status:string;worker_http_status:number|null}|null}
const autoIds=['1095970','1096736','1097741','1098478','1098557','1098046'] as const
const completed=(t:Ticket|undefined)=>t?.outcome==='convergent_review'||t?.outcome==='inconclusive_review'
const names:Record<string,string>={'1088556':'Thiago Reis — Neutro','1096509':'Karolyne Moreira — Bom','1096736':'Karolyne Moreira — Ótimo · retomada isolada','1095970':'Karolyne Moreira — Ótimo','1097741':'Karolyne Moreira — Bom','1098478':'Thiago Reis — Ótimo','1098557':'Thiago Reis — Ótimo','1098046':'Thiago Reis — Ótimo'}
const labels:Record<string,string>={pending:'Pendente',processing:'Processando',done:'Concluído',failed:'Falhou',running:'Em andamento',not_pending:'Não admitido pelo executor',not_admitted:'Não admitido pela proteção',stopped:'Interrompido',expired:'Janela encerrada',unconfirmed:'Resultado não confirmado'}
async function call(method:'GET'|'POST',id?:string,slot?:number){
 const {data:{session}}=await supabase.auth.getSession()
 if(!session?.access_token)throw Error('Entre no painel com seu perfil Master.')
 const r=await fetch(slot?'/api/clickdesk/vision360-auto/'+slot:'/api/clickdesk/vision360-manual-pilot',{method,cache:'no-store',headers:{Authorization:'Bearer '+session.access_token,...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:JSON.stringify({ticket_id:id})}:{})})
 const body=await r.json()
 if(!r.ok)throw Error(body.erro??body.message??'Resultado não confirmado. Atualize o estado; não repita o acionamento.')
 return body
}
async function readTickets():Promise<Ticket[]>{
 const results=await Promise.all([call('GET'),...autoIds.map((_,i)=>call('GET',undefined,i+1))])
 return results.flatMap(r=>r.tickets)
}
export default function Vision360PilotPage(){
 const [tickets,setTickets]=useState<Ticket[]>([])
 const [busy,setBusy]=useState(false)
 const [notice,setNotice]=useState('')
 async function refresh(){
  setBusy(true)
  try{setTickets(await readTickets());setNotice('')}
  catch(e){setTickets([]);setNotice(e instanceof Error?e.message:'Não foi possível consultar o piloto.')}
  finally{setBusy(false)}
 }
 useEffect(()=>{void refresh()},[])
 function canExecute(ticket:Ticket){
  const index=autoIds.findIndex(id=>id===ticket.ticket_id)
  return !busy&&!ticket.manual&&ticket.status==='pending'&&ticket.attempts===0&&!tickets.some(x=>x.manual?.status==='running'||x.status==='processing')&&(index===-1||index>=2&&autoIds.slice(0,index).every(id=>completed(tickets.find(t=>t.ticket_id===id))))
 }
 async function execute(ticket:Ticket){
  if(!canExecute(ticket))return
  if(!window.confirm('Autoriza uma execução qualitativa individual do ticket '+ticket.ticket_id+'? O acionamento não pode ser repetido automaticamente.'))return
  setBusy(true);setNotice('Processamento em andamento. Não repita o acionamento.')
  let message=''
  try{const index=autoIds.findIndex(id=>id===ticket.ticket_id);const r=await call('POST',ticket.ticket_id,index>=0?index+1:undefined);message='Resultado: '+(r.outcome==='inconclusive_review'?'Processado · revisão humana inconclusiva':r.outcome==='convergent_review'?'Processado · leituras convergentes; revisão humana pendente':labels[r.status]??'Não confirmado')+'.'}
  catch(e){message=e instanceof Error?e.message:'Resultado não confirmado.'}
  try{setTickets(await readTickets())}catch{setTickets([])}
  setNotice(message);setBusy(false)
 }
 return <main className="mx-auto w-full max-w-3xl space-y-5 p-6">
  <Link href="/chat" className="text-sm underline">Voltar ao Chat</Link>
  <header><p className="text-sm opacity-70">Gestão · Visão 360º</p><h1 className="text-2xl font-semibold">Processamento individual — piloto</h1><p className="mt-2 text-sm opacity-80">Acesso Master. Pilotos de novembro de 2026. A retomada dos quatro tickets restantes segue a ordem do lote; divergência qualitativa válida não é falha técnica. Um acionamento por ticket, sem alteração do CSAT ou dos indicadores.</p></header>
  <button className="rounded-md border px-4 py-2 text-sm disabled:opacity-50" disabled={busy} onClick={()=>void refresh()}>Atualizar estado</button>
  {notice&&<p role="status" className="rounded-md border p-3 text-sm">{notice}</p>}
  {tickets.map(t=><article key={t.ticket_id} className="space-y-3 rounded-xl border p-4">
   <h2 className="font-semibold">#{t.ticket_id} · {names[t.ticket_id]}</h2>
   <p className="text-sm">Fila: {labels[t.status]??t.status} · Tentativas: {t.attempts}</p>
   {t.manual&&<p className="text-sm">Acionamento: {labels[t.manual.status]??t.manual.status}{t.manual.worker_http_status!==null?' · HTTP '+t.manual.worker_http_status:''}</p>}
   {completed(t)&&<p className="text-sm text-amber-200">{t.outcome==='inconclusive_review'?'Processado · inconclusivo, requer revisão humana':'Processado · leituras convergentes, requer revisão humana'}.</p>}
   {t.error_code&&<p className="text-sm">Código: {t.error_code}</p>}
   <button className="rounded-md border px-4 py-2 font-medium disabled:opacity-50" disabled={!canExecute(t)} onClick={()=>void execute(t)}>Processar este ticket</button>
  </article>)}
  <p className="text-sm opacity-70">A análise precisa ser verificada pela gestão. Se o resultado ficar incerto, consulte a fila; não há repetição automática.</p>
 </main>
}
