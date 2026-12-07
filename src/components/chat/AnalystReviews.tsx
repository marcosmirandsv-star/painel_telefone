'use client'

import {useEffect,useState,type ReactNode} from 'react'
import {supabase} from '@/lib/supabase'
import RatingStars,{scoreFromOriginalLabel} from './RatingStars'

type Item={ticket_id:string;ticket_number:string;rated_at:string;sentiment:string;original_label:string;can_analyze:boolean;analysis_available?:boolean;analysis_status?:string}
type Data={items:Item[];totals:{total:number;positive:number;negative:number}}

type NeutralFeedback={available:boolean;excluded?:boolean;analysis?:{context:string;primary_cause:string;analyst_responsibility:string;competencies:string;actions:string[];evidence:Array<{quote:string;interpretation:string}>;final_opinion:string}|null;management?:{decision:string;reason:string;decided_at:string}}
function NeutralFeedbackPanel({start,end,ticketId}:{start:string;end:string;ticketId:string}){
  const [opened,setOpened]=useState(false)
  const [feedback,setFeedback]=useState<NeutralFeedback|null>(null)
  const [failure,setFailure]=useState('')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    if(!opened)return
    let active=true
    const controller=new AbortController()
    setFeedback(null);setFailure('')
    void(async()=>{
      try{
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw Error('Sua sessão expirou. Entre novamente.')
        const query=new URLSearchParams({start,end,ticket_id:ticketId})
        const response=await fetch('/api/clickdesk/my-neutral-feedback?'+query,{headers:{Authorization:'Bearer '+session.access_token},signal:controller.signal,cache:'no-store'})
        const result=await response.json()
        if(!response.ok)throw Error(result.erro||result.error||'Orientação indisponível.')
        if(active)setFeedback(result)
      }catch(error){if(active)setFailure(error instanceof Error?error.message:'Orientação indisponível.')}
    })()
    return()=>{active=false;controller.abort()}
  },[opened,start,end,ticketId,retry])
  return <div className="mt-3">
    <button type="button" className="small-button" aria-expanded={opened} onClick={()=>{setFeedback(null);setFailure('');setOpened(value=>!value)}}>{opened?'Recolher parecer do neutro':'Ver parecer do neutro'}</button>
    {opened&&<div className="mt-2 space-y-3 rounded-lg border border-white/10 p-3 text-sm leading-6">
      {failure?<p role="status">{failure} <button className="small-button" type="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></p>:!feedback?<p role="status">Consultando parecer registrado...</p>:!feedback.available?<p>Ainda não há orientação disponível para este neutro após a decisão da gestão.</p>:<>
        <section className="space-y-3" aria-label="Análise da IA">
          <h4 className="font-semibold text-cyan-100">Análise da IA</h4>
          {feedback.analysis?<>{feedback.analysis.context&&<div><strong>Contexto</strong><p>{feedback.analysis.context}</p></div>}
          {feedback.analysis.primary_cause&&<div><strong>Causa identificada na análise</strong><p>{feedback.analysis.primary_cause}</p></div>}
          {feedback.analysis.analyst_responsibility&&<div><strong>Participação do analista</strong><p>{feedback.analysis.analyst_responsibility}</p></div>}
          {feedback.analysis.competencies&&<div><strong>Competências observadas</strong><p>{feedback.analysis.competencies}</p></div>}
          {feedback.analysis.actions.length>0&&<div><strong>Orientações práticas</strong><ul className="list-disc pl-5">{feedback.analysis.actions.map((action,i)=><li key={i}>{action}</li>)}</ul></div>}
          {feedback.analysis.final_opinion&&<div><strong>Conclusão da IA</strong><p>{feedback.analysis.final_opinion}</p></div>}
          {feedback.analysis.evidence.length>0&&<details className="text-slate-300"><summary className="cursor-pointer">Evidências da conversa</summary>{feedback.analysis.evidence.map((item,i)=><blockquote key={i} className="mt-2 border-l border-cyan-300/30 pl-3"><p>“{item.quote}”</p>{item.interpretation&&<p className="text-xs text-slate-400">{item.interpretation}</p>}</blockquote>)}</details>}</>:<p>Não há análise inteligente associada à decisão registrada.</p>}
        </section>
        {feedback.management&&<section className="space-y-2 border-t border-white/10 pt-3" aria-label="Parecer do gestor"><h4 className="font-semibold text-slate-100">Parecer do gestor</h4>
          <p>{feedback.management.reason||'Justificativa não disponível.'}</p>
          <p><strong>CSAT ajustado:</strong> {feedback.excluded?'Avaliação desconsiderada.':'Avaliação mantida.'} A nota original permanece.</p>
          <p className="text-xs text-slate-400">Decisão registrada em {new Date(feedback.management.decided_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}.</p>
        </section>}
      </>}
    </div>}
  </div>
}

export default function AnalystReviews({start,end,analystId,onAnalyze,loadingTicketId,renderAnalysis}:{
  start:string;end:string;analystId:string;onAnalyze:(id:string)=>void;loadingTicketId:string;renderAnalysis:(id:string,category:'positive'|'negative')=>ReactNode
}) {
  const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[filter,setFilter]=useState('all')
  const [page,setPage]=useState(0),[open,setOpen]=useState<string|null>(null),[conversation,setConversation]=useState(''),[opening,setOpening]=useState(false)
  const [retry,setRetry]=useState(0)
  const [pendingCapture,setPendingCapture]=useState(false)
  const [expanded,setExpanded]=useState(false)
  const contentId='analyst-reviewed-tickets-'+analystId
  useEffect(()=>{
    let cancelled=false
    let timer:ReturnType<typeof setTimeout>|undefined
    // Never display a previous interval's reviews under the newly selected dates.
    setData(null)
    setError('')
    setPendingCapture(false)
    setPage(0)
    setOpen(null)
    setConversation('')
    async function load(attempt=0){
      try {
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw new Error('Sua sessão expirou. Entre novamente.')
        const params=new URLSearchParams({start,end,analyst_id:analystId})
        const response=await fetch('/api/clickdesk/my-reviews?'+params,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'})
        const result=await response.json()
        if(cancelled)return
        if(!response.ok){
          const reason=String(result.erro||result.error||'Não foi possível carregar suas avaliações.')
          if(response.status===503&&/avaliações deste intervalo ainda estão em preparação/i.test(reason)&&attempt<12){
            setPendingCapture(true)
            timer=setTimeout(()=>{if(!cancelled)void load(attempt+1)},15000)
            return
          }
          throw new Error(reason)
        }
        setPendingCapture(false)
        setError('')
        setData(result)
      }catch(error){
        if(!cancelled){setPendingCapture(false);setError(error instanceof Error?error.message:'Consulta indisponível.')}
      }
    }
    void load()
    return()=>{cancelled=true;if(timer)clearTimeout(timer)}
  },[start,end,analystId,retry])

  // An obsolete conversation request cannot display text under a new period or ticket.
  useEffect(()=>{
    if(!open)return
    let cancelled=false
    void(async()=>{
      try {
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw new Error('Sua sessão expirou.')
        const params=new URLSearchParams({start,end,analyst_id:analystId,ticket_id:open})
        const response=await fetch('/api/clickdesk/my-reviews?'+params,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'})
        const result=await response.json()
        if(!response.ok)throw new Error(result.erro||result.error||'Conversa indisponível.')
        if(!cancelled)setConversation(result.transcript)
      }catch(error){if(!cancelled)setConversation(error instanceof Error?error.message:'Conversa indisponível.')}
      finally{if(!cancelled)setOpening(false)}
    })()
    return()=>{cancelled=true}
  },[open,start,end,analystId])

  const category=(item:Item):'positive'|'negative'|'neutral'|'unknown'=>{const score=scoreFromOriginalLabel(item.original_label);return score===null?'unknown':score===3?'neutral':score>=4?'positive':'negative'}
  const items=data?.items??[]
  const categories=[{key:'positive',label:'Positivas',tone:'text-emerald-200'},{key:'neutral',label:'Neutras',tone:'text-amber-200'},{key:'negative',label:'Negativas',tone:'text-rose-200'}]
  const unknown=items.filter(item=>category(item)==='unknown').length
  const filtered=items.filter(item=>filter==='all'||category(item)===filter)
  function selectFilter(value:string){setFilter(value);setPage(0);setOpen(null);setExpanded(true)}
  return <section className="panel" aria-label="Minhas avaliações">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-xl font-bold">Minhas avaliações</h3>
      <button type="button" className="small-button" onClick={()=>setRetry(value=>value+1)}>Atualizar avaliações</button>
    </div>
    <p className="mt-1 text-sm text-slate-400">Selecione um indicador para consultar seus tickets e as orientações disponíveis.</p>
    {pendingCapture&&<p className="mt-2 text-sm text-amber-200" role="status">O ClickDesk está preparando as avaliações do período selecionado. A lista será atualizada automaticamente.</p>}
    {error&&<div role="status" className="mt-3 text-sm text-amber-100">{error} <button type="button" className="small-button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></div>}
    {!data&&!error&&!pendingCapture&&<p role="status" className="mt-3 text-sm text-slate-400">Carregando avaliações...</p>}
    <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label="Distribuição das avaliações originais">
      {categories.map(item=><button key={item.key} type="button" disabled={!data} aria-pressed={expanded&&filter===item.key} aria-controls={contentId} onClick={()=>selectFilter(item.key)} className={`rounded-lg border p-4 text-left ${expanded&&filter===item.key?'border-cyan-300/50 bg-cyan-300/10':'border-white/10 bg-slate-950/35'}`}><strong className={`block text-2xl ${item.tone}`}>{data?items.filter(row=>category(row)===item.key).length:'—'}</strong><span className="text-sm text-slate-300">{item.label}</span></button>)}
      <div className="rounded-lg border border-white/10 bg-slate-950/35 p-4"><strong className="block text-2xl text-slate-400">—</strong><span className="text-sm text-slate-300">Não avaliados</span><p className="mt-1 text-xs text-slate-400">Lista de resolvidos ainda em conferência.</p></div>
    </div>
    {data&&<div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" className="small-button" onClick={()=>selectFilter('all')}>Todas as avaliações ({items.length})</button>{unknown>0&&<button type="button" className="small-button" onClick={()=>selectFilter('unknown')}>Nota original indisponível ({unknown})</button>}{expanded&&<button type="button" className="small-button" onClick={()=>{setExpanded(false);setOpen(null)}}>Recolher tickets</button>}</div>}
    <p className="mt-2 text-xs text-slate-400">Neutros são notas 3. Para o CSAT original, permanecem no grupo de avaliações não positivas. A nota original não muda com a decisão da gestão.</p>
    <div id={contentId} hidden={!expanded}>
    {data&&<>
      {!filtered.length?<p className="mt-4 text-sm text-slate-400">Nenhuma avaliação neste filtro.</p>:<div className="mt-4 space-y-3">{filtered.slice(page*20,page*20+20).map(item=><div key={item.ticket_id} className="rounded-lg border border-white/10 bg-slate-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><strong>#{item.ticket_number}</strong><span className="ml-3">{scoreFromOriginalLabel(item.original_label)!==null?<RatingStars label={item.original_label}/>:<span className="text-xs text-slate-400">{item.original_label||'Nota original indisponível'}</span>}</span><p className="mt-1 text-xs text-slate-500">{new Date(item.rated_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</p></div>
        <div className="flex flex-wrap gap-2"><button type="button" className="small-button" aria-expanded={open===item.ticket_id} onClick={()=>{setConversation('');setOpening(true);setOpen(value=>value===item.ticket_id?null:item.ticket_id)}}>{open===item.ticket_id?'Fechar conversa':'Abrir ticket'}</button>{(category(item)==='positive'||category(item)==='negative')&&<button type="button" className="small-button" disabled={!item.can_analyze||!item.analysis_available||Boolean(loadingTicketId)} onClick={()=>onAnalyze(item.ticket_id)}>{loadingTicketId===item.ticket_id?'Carregando leitura...':category(item)==='positive'?'O que devo manter?':'Entender avaliação'}</button>}</div></div>
        {category(item)!=='neutral'&&!item.can_analyze&&<p className="mt-2 text-xs text-slate-500">Orientação indisponível: autoria ainda em conferência.</p>}
        {category(item)!=='neutral'&&item.can_analyze&&!item.analysis_available&&<p className="mt-2 text-xs text-slate-500">Ainda não há orientação disponível para este ticket.</p>}
        {category(item)!=='neutral'&&item.analysis_available&&<p className="mt-2 text-xs text-slate-400">{item.analysis_status==='approved'?'Selecionada pela gestão para feedback.':'Orientação preliminar, ainda não selecionada pela gestão para feedback.'}</p>}
        {open===item.ticket_id&&<div className="mt-3 max-h-96 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950/60 p-3 text-sm text-slate-300" role="region" aria-label={'Conversa do ticket '+item.ticket_number}>{opening?'Carregando conversa...':conversation}</div>}
        {category(item)==='neutral'&&<NeutralFeedbackPanel key={start+':'+end+':'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id}/>}
        {(category(item)==='positive'||category(item)==='negative') && renderAnalysis(item.ticket_id,category(item)==='positive'?'positive':'negative') && <div className="mt-3"><button type="button" className="small-button" onClick={()=>onAnalyze(item.ticket_id)}>Fechar análise</button>{renderAnalysis(item.ticket_id,category(item)==='positive'?'positive':'negative')}</div>}
      </div>)}</div>}
      {filtered.length>20&&<div className="mt-4 flex items-center gap-3 text-sm"><button type="button" className="small-button" disabled={page===0} onClick={()=>setPage(value=>value-1)}>Anterior</button><span>Página {page+1} de {Math.ceil(filtered.length/20)}</span><button type="button" className="small-button" disabled={(page+1)*20>=filtered.length} onClick={()=>setPage(value=>value+1)}>Próxima</button></div>}
    </>}
    </div>
  </section>
}
