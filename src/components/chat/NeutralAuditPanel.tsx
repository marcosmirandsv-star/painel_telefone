'use client'

import {useEffect,useMemo,useRef,useState} from 'react'
import {supabase} from '@/lib/supabase'
import NeutralIntelligentReport,{type AuditReport} from './NeutralIntelligentReport'
import RatingStars from './RatingStars'

type Case = {
 ticket_id:string; ticket_number:string; analyst_id:string; analyst_name:string; team_name?:string; date:string;
 cause:string; status:string; excluded:boolean; explanation:string;
 evidence:string[]; reviewed_at?:string|null; source_hash:string;can_decide:boolean;can_exclude:boolean;management_decision?:string|null;
 management_reason?:string|null;management_reviewed_at?:string|null;management_reviewer?:string|null;management_history_count?:number;
 gaps?:string[];cx_observations?:Record<string,{status:string;quote?:string|null}>|null;
}
type ResponseData = {
 items:Case[];
 summary:{total:number;human:number;external:number;pending:number;excluded:number};
 alerts:Array<{kind:string;message:string;tickets:string[]}>;
}
const causeLabels:Record<string,string>={
 human:'Condução humana comprovada',
 mixed:'Causa mista',
 system:'Falha de sistema comprovada',
 other_external:'Outro fator externo comprovado',
 inconclusive:'Não comprovada',
}
const day=(value:string)=>value.slice(0,10).split('-').reverse().join('/')
const decision=(item:Case)=>item.status==='verified'
 ? (item.excluded?'Excluído somente do CSAT ajustado':'Mantido no CSAT')
 : 'Mantido no CSAT · análise pendente'

export default function NeutralAuditPanel({
 start,end,teamId,
}:{start:string;end:string;teamId?:string|null}) {
 const [data,setData]=useState<ResponseData|null>(null)
 const [error,setError]=useState('')
 const [loading,setLoading]=useState(true)
 const [refresh,setRefresh]=useState(0)
 const periodKey=`${start}|${end}|${teamId||''}`
 const lastPeriod=useRef(periodKey)
 const [search,setSearch]=useState('')
 const [filter,setFilter]=useState<'all'|'pending'|'verified'>('pending')
 const [page,setPage]=useState(0)
 const [openTranscript,setOpenTranscript]=useState<string|null>(null)
 const [transcript,setTranscript]=useState('')
 const [transcriptError,setTranscriptError]=useState('')
 const [transcriptLoading,setTranscriptLoading]=useState(false)
 const [decisionError,setDecisionError]=useState('')
 const [decisionSuccess,setDecisionSuccess]=useState('')
 const [decisionBusy,setDecisionBusy]=useState<string|null>(null)
 const [reason,setReason]=useState<Record<string,string>>({})
 const [choices,setChoices]=useState<Record<string,string>>({})
 const [confirmed,setConfirmed]=useState<Record<string,boolean>>({})
 const [readTickets,setReadTickets]=useState<Record<string,boolean>>({})
 const [manualMode,setManualMode]=useState<Record<string,boolean>>({})
 const [auditBusy,setAuditBusy]=useState<string|null>(null)
 const activeAudit=useRef(new Set<string>())
 const [auditPhase,setAuditPhase]=useState('')
 const [auditError,setAuditError]=useState('')
 const [auditReport,setAuditReport]=useState<{report:AuditReport;model?:string;prompt_version?:string}|null>(null)
 const [manualObservation,setManualObservation]=useState('')
 const [manualEvidence,setManualEvidence]=useState('')
 const [manualNotes,setManualNotes]=useState<Array<{id:number;observation:string;evidence:string;created_at:string;author_id:string}>>([])
 const [reportHistory,setReportHistory]=useState<Array<{id:number;status:string;started_at:string;model?:string;prompt_version?:string;report?:AuditReport}>>([])
 const [manualStatus,setManualStatus]=useState('')
 const phaseLabels:Record<string,string>={transcript_retrieved:'Conversa recuperada',participants_identified:'Participantes identificados',analyzing_evidence:'Analisando evidências e responsabilidades',validating_report:'Validando as citações e armazenando o relatório',completed:'Auditoria concluída',failed:'Falha técnica',expired:'Execução interrompida'}
 async function decide(item:Case){
  const choice=choices[item.ticket_id]||''
  const explanation=reason[item.ticket_id]?.trim()||''
  if(explanation.length<30||!['exclude_system','exclude_external','exclude_mixed','retain'].includes(choice)){setDecisionError('Escolha uma decisão e escreva pelo menos 30 caracteres explicando a evidência conferida.');return}
  const manual=choice.startsWith('exclude_')&&!item.can_exclude
  if(manual&&(!readTickets[item.ticket_id]||!confirmed[item.ticket_id])){setDecisionError('Abra a conversa completa e confirme a leitura antes de registrar a exclusão manual.');return}
  setDecisionBusy(item.ticket_id);setDecisionError('');setDecisionSuccess('')
  try{
   const {data:{session}}=await supabase.auth.getSession()
   if(!session)throw Error('Sessão expirada.')
   const response=await fetch('/api/clickdesk/neutral-decision',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({ticket_id:item.ticket_id,source_hash:item.source_hash,decision:choice,reason:explanation,manual_review_confirmed:manual})})
   const body=await response.json()
   if(!response.ok||body.saved!==true||body.ticket_id!==item.ticket_id||body.decision!==choice)throw Error(body.erro||body.error||'O servidor não confirmou a gravação da decisão.')
   setDecisionSuccess(`Decisão do ticket #${item.ticket_number} registrada: ${choice==='retain'?'nota mantida no CSAT':'nota retirada somente do CSAT ajustado'}.`)
   setChoices(values=>({...values,[item.ticket_id]:''}))
   setReason(values=>({...values,[item.ticket_id]:''}))
   setConfirmed(values=>({...values,[item.ticket_id]:false}))
   setOpenTranscript(null)
   setTranscript('');setAuditReport(null);setAuditPhase('');setAuditError('');setTranscriptError('')
   setManualMode(values=>({...values,[item.ticket_id]:false}))
   setFilter('pending');setPage(0)
   setRefresh(value=>value+1)
  }catch(cause){setDecisionError(cause instanceof Error?cause.message:'Decisão não registrada.')}
  finally{setDecisionBusy(null)}
 }
 async function toggleTranscript(item:Case) {
  if(openTranscript===item.ticket_id){setOpenTranscript(null);return}
  setOpenTranscript(item.ticket_id)
  setTranscript('')
  setAuditReport(null);setReportHistory([]);setManualNotes([]);setManualStatus('')
  setTranscriptError('')
  setTranscriptLoading(true)
  try {
   const {data:{session}}=await supabase.auth.getSession()
   if(!session)throw Error('Sua sessão expirou. Entre novamente.')
   const query=new URLSearchParams({ticket_id:item.ticket_id,source_hash:item.source_hash})
   const response=await fetch((item.date<'2026-12-01'?'/api/clickdesk/neutral-decision?':'/api/clickdesk/neutral-intelligent?')+query.toString(),{
    cache:'no-store',headers:{Authorization:'Bearer '+session.access_token}
   })
   const body=await response.json()
   if(!response.ok)throw Error(body.erro||body.error||'Conversa indisponível.')
   const content=String(body.transcript||'')
   setTranscript(content||'Conversa não disponível na fonte.')
   if(content.length>=100)setReadTickets(values=>({...values,[item.ticket_id]:true}))
   setManualNotes(body.notes||[])
   setReportHistory(body.history||[])
  }catch(cause){
   setTranscriptError(cause instanceof Error?cause.message:'Não foi possível abrir a conversa.')
  }finally{setTranscriptLoading(false)}
 }
 async function saveManualNote(item:Case){
  setManualStatus('Salvando observação...')
  try{
   const {data:{session}}=await supabase.auth.getSession()
   if(!session)throw Error('Sessão expirada.')
   const response=await fetch('/api/clickdesk/neutral-intelligent',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({mode:'manual_note',ticket_id:item.ticket_id,source_hash:item.source_hash,observation:manualObservation,evidence:manualEvidence})})
   const body=await response.json()
   if(!response.ok||!body.saved)throw Error(body.erro||'Não foi possível salvar.')
   setManualNotes(values=>[{...body.note,observation:manualObservation,evidence:manualEvidence,author_id:'Você'},...values]);setManualObservation('');setManualEvidence('');setManualStatus('Observação registrada no histórico.')
  }catch(error){setManualStatus(error instanceof Error?error.message:'Falha ao salvar observação.')}
 }
 async function intelligentAudit(item:Case,force=false){
  if(activeAudit.current.has(item.ticket_id))return
  activeAudit.current.add(item.ticket_id)
  setOpenTranscript(item.ticket_id);setTranscript('');setTranscriptError('');setAuditError('');setAuditReport(null);setAuditBusy(item.ticket_id);setAuditPhase('Recuperando a conversa')
  try{
   const {data:{session}}=await supabase.auth.getSession()
   if(!session)throw Error('Sessão expirada.')
   const query=new URLSearchParams({ticket_id:item.ticket_id,source_hash:item.source_hash})
   const headers={Authorization:'Bearer '+session.access_token}
   const get=await fetch('/api/clickdesk/neutral-intelligent?'+query,{headers,cache:'no-store'})
   const initial=await get.json()
   if(!get.ok)throw Error(initial.erro||'Conversa indisponível.')
   setTranscript(initial.transcript)
   setManualNotes(initial.notes||[])
   setReportHistory(initial.history||[])
   setReadTickets(values=>({...values,[item.ticket_id]:true}))
   if(initial.report&&!force){setAuditReport(initial.report);setAuditPhase('Auditoria concluída · relatório armazenado');return}
   const post=fetch('/api/clickdesk/neutral-intelligent',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({ticket_id:item.ticket_id,source_hash:item.source_hash,reprocess:force})})
   let settled=false
   void post.finally(()=>{settled=true}).catch(()=>{})
   for(let attempt=0;attempt<85&&!settled;attempt++){
    await new Promise(resolve=>setTimeout(resolve,2000))
    if(settled)break
    const progress=await fetch('/api/clickdesk/neutral-intelligent?'+query+'&status_only=1',{headers,cache:'no-store'}).catch(()=>null)
    if(progress?.ok){const state=await progress.json();const phase=state.processing?.phase||state.latest?.phase;if(phase)setAuditPhase(phaseLabels[phase]||phase)}
   }
   const response=await post
   const body=await response.json()
   if(!response.ok)throw Error(body.erro||'Auditoria não concluída.')
   if(body.state==='processing'){
    for(let attempt=0;attempt<60;attempt++){
     await new Promise(resolve=>setTimeout(resolve,2000))
     const stateResponse=await fetch('/api/clickdesk/neutral-intelligent?'+query+'&status_only=1',{headers,cache:'no-store'})
     if(!stateResponse.ok)break
     const state=await stateResponse.json()
     if(state.latest?.phase)setAuditPhase(phaseLabels[state.latest.phase]||state.latest.phase)
     if(state.latest?.status==='completed'&&state.latest?.report){setAuditReport(state.latest);setAuditPhase('Auditoria concluída');return}
     if(state.latest?.status==='failed')throw Error('A análise da IA falhou. Você pode realizar a auditoria manual.')
    }
    throw Error('A auditoria ainda está em processamento. Consulte o ticket novamente em instantes.')
   }
   if(body.state==='cached'){
    const cached=await fetch('/api/clickdesk/neutral-intelligent?'+query,{headers,cache:'no-store'}).then(response=>response.json())
    if(cached.report){setAuditReport(cached.report);setAuditPhase('Auditoria concluída · relatório armazenado');return}
   }
   if(body.report){setAuditReport({report:body.report});setAuditPhase('Auditoria concluída');return}
   throw Error('Relatório não encontrado; atualize o ticket.')
  }catch(cause){setAuditError(cause instanceof Error?cause.message:'Auditoria indisponível.');setAuditPhase('Falha técnica · auditoria manual disponível')}
  finally{activeAudit.current.delete(item.ticket_id);setAuditBusy(null)}
 }
 useEffect(()=>{
  let active=true
  const controller=new AbortController()
  if(lastPeriod.current!==periodKey){
   lastPeriod.current=periodKey;setData(null);setPage(0);setOpenTranscript(null);setTranscript('');setTranscriptError('');setDecisionSuccess('');setReadTickets({});setConfirmed({});setAuditReport(null);setAuditPhase('')
  }
  setError('');setLoading(true)
  void(async()=>{
   try {
    const {data:{session}}=await supabase.auth.getSession()
    if(!session)throw Error('Sessão expirada. Entre novamente.')
    const query=new URLSearchParams({start,end})
    if(teamId)query.set('team_id',teamId)
    const response=await fetch('/api/clickdesk/neutral-reviews?'+query.toString(),{
     headers:{Authorization:'Bearer '+session.access_token},
     signal:controller.signal,cache:'no-store'
    })
    const body=await response.json()
    if(!response.ok)throw Error(body.erro||body.error||'Consulta indisponível.')
    if(active)setData(body as ResponseData)
   }catch(cause) {
    if(active)setError(cause instanceof Error?cause.message:'Erro ao consultar os tickets.')
   }finally {
    if(active)setLoading(false)
   }
  })()
  return()=>{active=false;controller.abort()}
 },[start,end,teamId,refresh,periodKey])
 const items=useMemo(()=>(data?.items??[]).filter(item=>{
  if(filter==='pending'&&item.status==='verified')return false
  if(filter==='verified'&&item.status!=='verified')return false
  const term=search.trim().toLocaleLowerCase('pt-BR')
  return !term||[item.ticket_id,item.ticket_number,item.analyst_name]
   .some(value=>value.toLocaleLowerCase('pt-BR').includes(term))
 }),[data,search,filter])
 const reviewed=data?data.summary.total-data.summary.pending:0
 return <div className="space-y-5">
  <section className="rounded-2xl border border-cyan-300/20 bg-slate-950/35 p-5">
   <div className="flex flex-wrap items-start justify-between gap-4">
    <div>
     <p className="text-xs font-bold uppercase tracking-[0.14em] text-teal-200">Auditoria da qualidade · ClickDesk</p>
     <h2 className="mt-2 text-xl font-bold text-slate-100">Análise de avaliações neutras</h2>
     <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-300">
      Identifique os tickets nota 3 de {day(start)} até {day(end)}, confira
      a autoria, o estado da análise e as evidências. Uma nota neutra não prova falha
      humana nem autoriza exclusão automática do CSAT.
     </p>
    </div>
    <button type="button" className="small-button" disabled={loading}
     onClick={()=>setRefresh(value=>value+1)}>{loading?'Consultando...':'Atualizar auditoria'}</button>
   </div>
   <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
    {[
     {label:'Tickets nota 3',value:data?.summary.total,desc:'Origem oficial do ClickDesk'},
     {label:'Pareceres verificados',value:data?reviewed:null,desc:'Com conclusão registrada'},
     {label:'Aguardando revisão',value:data?.summary.pending,desc:'Sem exclusão autorizada'},
     {label:'Exclusões comprovadas',value:data?.summary.excluded,desc:'Somente no CSAT ajustado'},
    ].map(card=><div key={card.label} className="rounded-xl border border-white/10 bg-slate-900/60 p-4">
     <span className="text-xs text-slate-400">{card.label}</span>
     <strong className="mt-2 block text-2xl font-bold tabular-nums text-slate-100">{card.value==null?'—':card.value.toLocaleString('pt-BR')}</strong>
     <span className="mt-1 block text-xs text-slate-500">{card.desc}</span>
    </div>)}
   </div>
   {data&&data.summary.pending>0&&<p role="status"
    className="mt-4 rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-sm leading-6 text-amber-100">
    {data.summary.pending} ticket(s) identificado(s), mas ainda sem parecer verificado.
    Não é possível atribuir causa ou retirar avaliações do CSAT com base apenas na nota.
   </p>}
  </section>
  <details open className="rounded-xl border border-white/10 bg-slate-950/25 p-4">
   <summary className="cursor-pointer font-semibold text-cyan-100">Critérios da análise e regras de decisão</summary>
   <div className="mt-4 grid gap-3 md:grid-cols-2">
    {[
     ['1. Autoria e histórico','Confirmar o último atendente humano, data, transferências e etapas anteriores com a IA.'],
    ['2. Qualidade de CX','Avaliar empatia, educação, clareza e condução do atendimento com trechos atribuídos ao analista.'],
     ['3. Desfecho e responsabilidade','Identificar o resultado comprovado e separar falhas humanas, problemas de sistema, causas mistas e fatores externos.'],
     ['4. Evidência e orientação','Citar o que a conversa realmente mostra, declarar os limites e propor uma melhoria prática para o analista e a gestão.'],
    ].map(([title,description])=><div key={title} className="rounded-lg border border-white/10 bg-slate-900/50 p-3">
     <strong className="text-sm text-slate-100">{title}</strong>
     <p className="mt-2 text-xs leading-6 text-slate-400">{description}</p>
    </div>)}
   </div>
   <p className="mt-4 text-sm leading-6 text-slate-300">
    <strong>Regra do CSAT:</strong> falha humana ou causa mista mantém a nota no cálculo.
    Fator externo comprovado, sem falha humana atribuível, pode sair apenas do CSAT
    ajustado após decisão registrada pela gestão. Inconclusivo permanece até a confirmação. A nota original continua registrada
    e conta na quantidade de avaliações recebidas.
   </p>
   <p className="mt-2 text-xs leading-6 text-amber-100">
    A falta de prova de erro do analista não comprova uma causa externa.
    A gestão deve conferir a conversa e justificar toda exclusão; a nota original não é apagada.
   </p>
  </details>
  {data?.alerts.map((alert,index)=><div role="status" key={index}
   className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-sm text-amber-100">
   {alert.message}
  </div>)}
  {error&&<div role="alert" className="rounded-lg border border-rose-300/20 bg-rose-300/5 p-4 text-sm text-rose-100">
   {error} <button type="button" className="small-button ml-2" onClick={()=>setRefresh(value=>value+1)}>Tentar novamente</button>
  </div>}
  {decisionError&&<p role="alert" className="rounded-lg border border-rose-300/20 p-3 text-sm text-rose-100">{decisionError}</p>}
  {decisionSuccess&&<p role="status" className="rounded-lg border border-teal-300/25 bg-teal-300/10 p-3 text-sm text-teal-100">{decisionSuccess}</p>}
  {loading&&!data&&<p role="status" className="rounded-lg border border-white/10 p-4 text-sm text-slate-400">Consultando a lista de tickets...</p>}
  {data&&<section className="rounded-xl border border-white/10 bg-slate-950/25 p-4">
   <div className="flex flex-wrap items-center justify-between gap-3">
    <div><h3 className="text-lg font-bold">Tickets e pareceres</h3>
     <p className="mt-1 text-xs text-slate-400">Abra um ticket para conferir a classificação, o motivo e as evidências disponíveis.</p>
    </div>
    <span className="text-sm font-semibold text-cyan-100">{items.length} de {data.items.length}</span>
   </div>
   <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_220px]">
    <label className="text-xs font-semibold text-slate-300">Buscar ticket ou responsável
     <input type="search" className="form-input mt-1 w-full" placeholder="Número ou nome"
      value={search} onChange={event=>{setSearch(event.target.value);setPage(0)}}/>
    </label>
    <label className="text-xs font-semibold text-slate-300">Situação
     <select className="form-input mt-1 w-full" value={filter}
      onChange={event=>{setFilter(event.target.value as 'all'|'pending'|'verified');setPage(0)}}>
      <option value="all">Todas</option>
      <option value="pending">Pendentes</option>
      <option value="verified">Verificadas</option>
     </select>
    </label>
   </div>
   <div className="mt-4 space-y-2">
    {items.slice(page*15,page*15+15).map(item=><details key={item.ticket_id}
     className="rounded-lg border border-white/10 bg-slate-900/40">
     <summary className="cursor-pointer p-3 text-sm">
      <span className="flex flex-wrap items-center justify-between gap-3">
       <span><strong className="text-slate-100">#{item.ticket_number}</strong><span className="ml-2"><RatingStars score={3}/></span>
        <span className="ml-2 text-slate-400">{day(item.date)} · {item.analyst_name}</span>
        {item.team_name&&<span className="ml-2 text-xs text-slate-500">· {item.team_name}</span>}</span>
       <span className={'rounded-full border px-2 py-1 text-xs '+
        (item.status==='verified'?'border-teal-300/25 text-teal-100':'border-amber-300/25 text-amber-100')}>
        {item.status==='verified'?(item.management_decision?'Decisão registrada':'Parecer verificado'):'Análise pendente'}
       </span>
      </span>
     </summary>
     <div className="space-y-3 border-t border-white/10 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
       <div><span className="text-xs text-slate-500">Identificador de origem</span>
        <p className="font-mono text-slate-200">{item.ticket_id}</p></div>
       <div className="flex flex-wrap gap-2">{item.date<'2026-12-01'?<><span className="text-xs text-slate-400">Histórico · somente leitura</span><button type="button" className="small-button" onClick={()=>void toggleTranscript(item)}>Consultar conversa histórica</button></>:<><button type="button" className="small-button" disabled={auditBusy!==null} onClick={()=>void intelligentAudit(item)}>
        {auditBusy===item.ticket_id?'Auditando...':'Consultar conversa'}</button>
        <button type="button" className="small-button" onClick={()=>{setManualMode(values=>({...values,[item.ticket_id]:true}));if(openTranscript!==item.ticket_id)void toggleTranscript(item)}}>Auditoria manual · sem IA</button></>}
       </div>
      </div>
      {auditBusy===item.ticket_id&&<p role="status" className="rounded-lg border border-cyan-300/25 p-3 text-xs text-cyan-100">{auditPhase}</p>}
      {auditError&&openTranscript===item.ticket_id&&<p role="alert" className="text-xs text-amber-100">{auditError} <button type="button" className="small-button ml-2" onClick={()=>void intelligentAudit(item)}>Tentar novamente</button></p>}
      {openTranscript===item.ticket_id&&<div className="rounded-lg border border-white/10 bg-slate-950/60 p-3">
       <p className="mb-2 text-xs text-slate-400">Leitura textual sob permissão da gestão. Anexos não são exibidos aqui.</p>
       {transcriptLoading?<p role="status" className="text-sm text-slate-400">Carregando a conversa...</p>:
        transcriptError?<p role="alert" className="text-sm text-amber-100">{transcriptError}</p>:
        <pre className="max-h-[460px] overflow-auto whitespace-pre-wrap break-words font-sans text-xs leading-6 text-slate-300">{transcript}</pre>}
      </div>}
      {item.date>='2026-12-01'&&openTranscript===item.ticket_id&&auditReport&&<><NeutralIntelligentReport report={auditReport.report} model={auditReport.model} version={auditReport.prompt_version} onUseReason={()=>setReason(values=>({...values,[item.ticket_id]:auditReport.report.manager_reason}))}/><button type="button" className="small-button" disabled={auditBusy===item.ticket_id} onClick={()=>void intelligentAudit(item,true)}>Reprocessar auditoria da IA</button></>}
      {openTranscript===item.ticket_id&&reportHistory.some(entry=>entry.status==='completed')&&<details className="rounded-lg border border-white/10 p-3"><summary className="cursor-pointer">Versões anteriores da auditoria</summary>{reportHistory.filter(entry=>entry.status==='completed'&&entry.report).map(entry=><button type="button" className="small-button m-1" key={entry.id} onClick={()=>setAuditReport({report:entry.report!,model:entry.model,prompt_version:entry.prompt_version})}>#{entry.id} · {new Date(entry.started_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</button>)}</details>}
      {item.date>='2026-12-01'&&manualMode[item.ticket_id]&&openTranscript===item.ticket_id&&<div className="space-y-2 rounded-lg border border-teal-300/25 p-3 text-xs text-teal-100"><strong>Auditoria manual · sem IA</strong><p>Registre suas observações e evidências. Você pode salvá-las antes de decidir o CSAT.</p><textarea className="form-input w-full" rows={4} maxLength={5000} aria-label="Observações manuais" value={manualObservation} onChange={event=>setManualObservation(event.target.value)} placeholder="Análise da jornada e da atuação do analista"/><textarea className="form-input w-full" rows={2} maxLength={3000} aria-label="Evidências manuais" value={manualEvidence} onChange={event=>setManualEvidence(event.target.value)} placeholder="Trechos, participantes e horários conferidos"/><button type="button" className="small-button" onClick={()=>void saveManualNote(item)}>Salvar observações manuais</button>{manualStatus&&<p role="status">{manualStatus}</p>}</div>}
      {openTranscript===item.ticket_id&&manualNotes.length>0&&<details className="rounded-lg border border-white/10 p-3"><summary className="cursor-pointer">Histórico de observações manuais ({manualNotes.length})</summary>{manualNotes.map(note=><div key={note.id} className="mt-2 border-t border-white/10 pt-2 text-xs"><strong>{new Date(note.created_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})} · {note.author_id}</strong><p>{note.observation}</p>{note.evidence&&<p>Evidências: {note.evidence}</p>}</div>)}</details>}
      <div><span className="text-xs text-slate-500">Causa identificada</span>
       <p className="text-slate-200">{item.management_decision==='exclude_mixed'?'Fatores mistos sem falha humana relevante':item.status==='verified'
        ?causeLabels[item.cause]||'Causa verificada':'Ainda não existe causa comprovada'}</p></div>
      <div><span className="text-xs text-slate-500">Tratamento no CSAT</span>
       <p className="text-slate-200">{decision(item)}</p></div>
      {item.management_decision&&<div className="rounded-lg border border-teal-300/30 bg-teal-300/10 p-3" role="status">
       <strong className="text-teal-100">Decisão da gestão registrada</strong>
       <p className="mt-1 text-slate-100">{item.management_decision==='retain'?'Mantido no CSAT':'Desconsiderado somente no CSAT ajustado'}</p>
       <p className="mt-1 text-xs text-slate-300">{item.management_reviewer||'Gestão'}{item.management_reviewed_at?' · '+new Date(item.management_reviewed_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}):''}{item.management_history_count&&item.management_history_count>1?' · '+item.management_history_count+' decisões no histórico':''}</p>
       {item.management_reason&&<p className="mt-2 text-sm leading-6 text-slate-200">Justificativa: {item.management_reason}</p>}
      </div>}
      {decisionSuccess&&decisionSuccess.includes(`#${item.ticket_number} `)&&<p role="status" className="rounded-lg border border-teal-300/25 bg-teal-300/10 p-3 text-sm text-teal-100">{decisionSuccess}</p>}
      <div className="rounded-lg border border-cyan-300/20 bg-cyan-300/5 p-3">
       <strong className="text-slate-100">Resumo para a decisão</strong>
       <p className="mt-1 leading-6 text-slate-300">{item.explanation}</p>
       {Boolean(item.gaps?.length)&&<p className="mt-2 text-xs text-amber-100">Trechos ou contexto não confirmados: {item.gaps?.join(', ')}</p>}
       <p className="mt-2 text-xs text-slate-400">Leia a conversa completa, inclusive a etapa com a IA e os intervalos entre respostas, antes de decidir. O parecer pode não identificar uma demora humana.</p>
      </div>
      {(item.status==='verified'||item.status==='needs_review')?<>
       <div><strong className="text-slate-100">Parecer anterior registrado</strong>
        <p className="mt-1 leading-6 text-slate-300">{item.explanation}</p></div>
       <div><strong className="text-slate-100">Evidências</strong>
        {item.evidence.length?item.evidence.map((quote,index)=>
         <blockquote key={index} className="mt-2 border-l border-cyan-300/30 pl-3 text-xs leading-6 text-slate-300">{quote}</blockquote>):
         <p className="mt-1 text-amber-100">Não há trechos anexados ao parecer. A gestão deve conferir antes de utilizá-lo.</p>}
       </div>
       {item.cx_observations&&<div><strong className="text-slate-100">Quatro critérios de CX</strong>
        {Object.entries(item.cx_observations).map(([key,value])=><p key={key} className="mt-1 text-xs text-slate-300">{({empathy:'Empatia',courtesy:'Educação',clarity:'Clareza',service:'Condução'} as Record<string,string>)[key]||key}: {value.status==='concern'?'Preocupação com evidência':value.status==='adequate'?'Adequado':'Não conclusivo'}{value.quote?' · “'+value.quote+'”':''}</p>)}
       </div>}
       {Boolean(item.gaps?.length)&&<p className="text-xs text-amber-100">Limites da fonte: {item.gaps?.join(', ')}</p>}
      </>:<p className="rounded-lg border border-amber-300/15 bg-amber-300/5 p-3 text-xs leading-6 text-amber-100">
       Ticket identificado na avaliação oficial, mas ainda sem análise de CX concluída.
       Não há justificativa para exclusão automática do CSAT.
      </p>}
      {item.date>='2026-12-01'&&item.can_decide&&<div className="space-y-2 rounded-lg border border-cyan-300/20 p-3">
       <strong className="text-sm text-cyan-100">{item.management_decision?'Corrigir decisão registrada':'Decisão da gestão após conferir a conversa'}</strong>
       <p className="text-xs text-slate-300">Uma demora de resposta humana mantém a nota no CSAT. É possível corrigir uma decisão anterior; a justificativa e o histórico ficam registrados.</p>
       <select aria-label={'Decisão do ticket '+item.ticket_number} className="form-input w-full" value={choices[item.ticket_id]||''} onChange={event=>setChoices(values=>({...values,[item.ticket_id]:event.target.value}))}>
        <option value="">Selecione</option><option value="retain">Manter a nota no CSAT</option><option value="exclude_system">Retirar do CSAT ajustado: sistema</option><option value="exclude_external">Retirar do CSAT ajustado: fator externo</option><option value="exclude_mixed">Retirar do CSAT ajustado: fatores mistos sem falha humana relevante</option>
       </select>
       {!item.can_exclude&&choices[item.ticket_id]?.startsWith('exclude_')&&<div className="space-y-2 rounded-lg border border-amber-300/25 p-3 text-xs text-amber-100">
        <p>Abra a conversa completa e leia a etapa com a IA, o atendimento humano e os horários. A justificativa será registrada como decisão manual da gestão.</p>
        <label className="flex items-start gap-2"><input type="checkbox" checked={confirmed[item.ticket_id]||false} onChange={event=>setConfirmed(values=>({...values,[item.ticket_id]:event.target.checked}))}/><span>Conferi a conversa completa e a causa externa está comprovada, sem demora ou falha humana atribuível.</span></label>
       </div>}
       <textarea aria-label={'Justificativa do ticket '+item.ticket_number} className="form-input w-full" rows={3} maxLength={2000} value={reason[item.ticket_id]||''} onChange={event=>setReason(values=>({...values,[item.ticket_id]:event.target.value}))} placeholder="Descreva o que conferiu na conversa e por que a contribuição humana foi ou não comprovada."/>
       <button type="button" className="small-button" disabled={decisionBusy!==null} onClick={()=>void decide(item)}>{decisionBusy===item.ticket_id?'Registrando...':choices[item.ticket_id]==='retain'?'Manter / devolver ao CSAT':choices[item.ticket_id]?.startsWith('exclude_')?'Desconsiderar no CSAT ajustado':'Registrar decisão'}</button>
       {decisionError&&<p role="alert" className="text-xs text-rose-200">{decisionError}</p>}
      </div>}
     </div>
    </details>)}
    {!items.length&&<p className="p-3 text-sm text-slate-400">Nenhum ticket encontrado neste filtro.</p>}
   </div>
   {items.length>15&&<div className="mt-4 flex items-center gap-3 text-sm">
    <button type="button" className="small-button" disabled={page===0}
     onClick={()=>setPage(v=>v-1)}>Anterior</button>
    <span>Página {page+1} de {Math.ceil(items.length/15)}</span>
    <button type="button" className="small-button" disabled={(page+1)*15>=items.length}
     onClick={()=>setPage(v=>v+1)}>Próxima</button>
   </div>}
  </section>}
 </div>
}

