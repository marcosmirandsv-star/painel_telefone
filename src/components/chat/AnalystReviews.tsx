'use client'

import {useEffect,useState,type ReactNode} from 'react'
import {supabase} from '@/lib/supabase'
import type {ConversationMessage} from '@/lib/analyst-conversation'
import RatingStars,{scoreFromOriginalLabel} from './RatingStars'
import {onDemandRating} from '@/lib/analyst-on-demand'

type Item={ticket_id:string;ticket_number:string;rated_at:string;sentiment:string;original_label:string;can_analyze:boolean;analysis_available?:boolean;analysis_status?:string}
type Data={items:Item[];totals:{total:number;positive:number;negative:number}}

type NeutralFeedback={available:boolean;excluded?:boolean;analysis?:{context:string;primary_cause:string;analyst_responsibility:string;competencies:string;actions:string[];evidence:Array<{quote:string;interpretation:string}>;final_opinion:string}|null;management?:{decision:string;reason:string;decided_at:string}}
function ConversationView({messages,notice}:{messages:ConversationMessage[];notice:string}){
  const tones={customer:'border-white/10 bg-slate-900/60',assistant:'border-cyan-400/25 bg-cyan-950/35',analyst:'border-emerald-400/25 bg-emerald-950/35',system:'border-slate-600/40 bg-slate-900/30',unknown:'border-white/10 bg-slate-900/40'}
  const roles={customer:'Cliente',assistant:'Assistente IA',analyst:'Analista',system:'Sistema',unknown:''}
  return <div className="space-y-3"><p className="text-xs text-slate-400">{notice}</p>
    <ol className="max-h-[560px] space-y-3 overflow-y-auto pr-2" aria-label="Mensagens em ordem cronol�gica">
      {messages.map(m=><li key={m.id} className={m.internal?'mx-auto w-full max-w-3xl':m.kind==='analyst'||m.kind==='assistant'?'ml-auto max-w-[92%] sm:max-w-[85%]':'mr-auto max-w-[92%] sm:max-w-[85%]'}>
        <div className={'rounded-xl border px-3 py-2 '+tones[m.kind]}><div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-slate-400"><strong className="text-slate-200">{m.author}{roles[m.kind]?' � '+roles[m.kind]:''}{m.internal?' � Nota interna':''}</strong><time>{m.time}</time></div>
          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-200">{m.text||'Mensagem sem conte�do textual.'}</p>
          {m.attachmentCount!==null&&m.attachmentCount>0&&<p className="mt-1 text-xs text-slate-400">{m.attachmentCount} anexo(s) n�o exibido(s).</p>}
        </div>
      </li>)}
    </ol>
  </div>
}

function NeutralFeedbackPanel({start,end,ticketId,onExisting}:{start:string;end:string;ticketId:string;onExisting?:(available:boolean)=>void}){
  const [feedback,setFeedback]=useState<NeutralFeedback|null>(null)
  const [failure,setFailure]=useState('')
  const [retry,setRetry]=useState(0)
  useEffect(()=>{
    let active=true
    const controller=new AbortController()
    setFeedback(null);setFailure('')
    void(async()=>{
      try{
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw Error('Sua sess�o expirou. Entre novamente.')
        const query=new URLSearchParams({start,end,ticket_id:ticketId})
        const response=await fetch('/api/clickdesk/my-neutral-feedback?'+query,{headers:{Authorization:'Bearer '+session.access_token},signal:controller.signal,cache:'no-store'})
        const result=await response.json()
        if(!response.ok)throw Error(result.erro||result.error||'Orienta��o indispon�vel.')
        if(active){setFeedback(result);onExisting?.(Boolean(result.available&&result.analysis))}
      }catch(error){if(active)setFailure(error instanceof Error?error.message:'Orienta��o indispon�vel.')}
    })()
    return()=>{active=false;controller.abort()}
  },[start,end,ticketId,retry])
  return <div className="mt-3">
    <div className="mt-2 space-y-3 rounded-lg border border-white/10 p-3 text-sm leading-6">
      {failure?<p role="status">{failure} <button className="small-button" type="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></p>:!feedback?<p role="status">Consultando parecer registrado...</p>:!feedback.available?<p>Ainda n�o h� orienta��o dispon�vel para este neutro ap�s a decis�o da gest�o.</p>:<>
        <section className="space-y-3" aria-label="An�lise da IA">
          <h4 className="font-semibold text-cyan-100">An�lise da IA</h4>
          {feedback.analysis?<>{feedback.analysis.context&&<div><strong>Contexto</strong><p>{feedback.analysis.context}</p></div>}
          {feedback.analysis.primary_cause&&<div><strong>Causa identificada na an�lise</strong><p>{feedback.analysis.primary_cause}</p></div>}
          {feedback.analysis.analyst_responsibility&&<div><strong>Participa��o do analista</strong><p>{feedback.analysis.analyst_responsibility}</p></div>}
          {feedback.analysis.competencies&&<div><strong>Compet�ncias observadas</strong><p>{feedback.analysis.competencies}</p></div>}
          {feedback.analysis.actions.length>0&&<div><strong>Orienta��es pr�ticas</strong><ul className="list-disc pl-5">{feedback.analysis.actions.map((action,i)=><li key={i}>{action}</li>)}</ul></div>}
          {feedback.analysis.final_opinion&&<div><strong>Conclus�o da IA</strong><p>{feedback.analysis.final_opinion}</p></div>}
          {feedback.analysis.evidence.length>0&&<details className="text-slate-300"><summary className="cursor-pointer">Evid�ncias da conversa</summary>{feedback.analysis.evidence.map((item,i)=><blockquote key={i} className="mt-2 border-l border-cyan-300/30 pl-3"><p>"{item.quote}"</p>{item.interpretation&&<p className="text-xs text-slate-400">{item.interpretation}</p>}</blockquote>)}</details>}</>:<p>N�o h� an�lise inteligente associada � decis�o registrada.</p>}
        </section>
        {feedback.management&&<section className="space-y-2 border-t border-white/10 pt-3" aria-label="Parecer do gestor"><h4 className="font-semibold text-slate-100">Parecer do gestor</h4>
          <p>{feedback.management.reason||'Justificativa n�o dispon�vel.'}</p>
          <p><strong>CSAT ajustado:</strong> {feedback.excluded?'Avalia��o desconsiderada.':'Avalia��o mantida.'} A nota original permanece.</p>
          <p className="text-xs text-slate-400">Decis�o registrada em {new Date(feedback.management.decided_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}.</p>
        </section>}
      </>}
    </div>
  </div>
}

type RequestedReading={category:string;context?:string;cause?:string;responsibility?:string;actions?:string[];opinion?:string;feedback?:{context?:{text:string};maintain?:Array<{observation:string;recommendation:string}>;improve?:Array<{observation:string;recommendation:string}>;next_steps?:Array<{observation:string;recommendation:string}>;factors?:Array<{text:string}>;example_phrase?:string;limitation?:string}}
function RequestedReadingPanel({start,end,ticketId}:{start:string;end:string;ticketId:string}){
 const [reading,setReading]=useState<RequestedReading|null>(null),[loading,setLoading]=useState(false),[message,setMessage]=useState('')
 useEffect(()=>{let active=true;const controller=new AbortController();void(async()=>{
  try{const {data:{session}}=await supabase.auth.getSession();if(!session)return
   const query=new URLSearchParams({start,end,ticket_id:ticketId})
   const response=await fetch('/api/clickdesk/analyst-reading?'+query,{headers:{Authorization:'Bearer '+session.access_token},signal:controller.signal,cache:'no-store'})
   if(!response.ok)return;const result=await response.json();if(active&&result.status==='available')setReading(result.analysis)
  }catch{/* The button retains its own explicit retry path. */}
 })();return()=>{active=false;controller.abort()}},[start,end,ticketId])
 async function analyze(){
  setLoading(true);setMessage('')
  try{
   const {data:{session}}=await supabase.auth.getSession()
   if(!session)throw Error('Sua sess�o expirou. Entre novamente.')
   const response=await fetch('/api/clickdesk/analyst-reading',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({start,end,ticket_id:ticketId})})
   const result=await response.json()
   if(!response.ok)throw Error(result.erro||result.error||'An�lise indispon�vel.')
   if(result.status==='available')setReading(result.analysis)
   else setMessage(result.status==='processing'?'A an�lise j� est� em andamento.':result.status==='retry_wait'?'O servi�o est� temporariamente indispon�vel. Tente novamente em alguns minutos.':result.status==='changed'?'A conversa mudou durante a an�lise; ela n�o foi salva.':'An�lise indispon�vel enquanto as evid�ncias s�o verificadas.')
  }catch(error){setMessage(error instanceof Error?error.message:'An�lise indispon�vel.')}
  finally{setLoading(false)}
 }
 const feedback=reading?.feedback
 return <div className="mt-3 text-sm leading-6">
  {!reading&&<button type="button" className="small-button" disabled={loading} onClick={()=>void analyze()}>{loading?'Analisando atendimento...':'Analisar com IA'}</button>}
  {message&&<p role="status" className="mt-2 text-amber-100">{message}</p>}
  {reading&&<div className="space-y-3 rounded-lg border border-white/10 p-3">
   {(reading.context||feedback?.context?.text)&&<p><strong>Contexto: </strong>{reading.context||feedback?.context?.text}</p>}
   {reading.cause&&<p><strong>Causa identificada: </strong>{reading.cause}</p>}
   {reading.responsibility&&<p><strong>Participa��o do analista: </strong>{reading.responsibility}</p>}
   {reading.opinion&&<p>{reading.opinion}</p>}
   {reading.actions?.map((action,i)=><p key={i}>{action}</p>)}
   {([['Pr�ticas a manter',feedback?.maintain],['Oportunidades de melhoria',feedback?.improve],['Orienta��o final',feedback?.next_steps]] as const).map(([title,items])=>items?.length?<section key={title}><strong>{title}</strong>{items.map((item,i)=><p key={i}>{item.observation} {item.recommendation}</p>)}</section>:null)}
   {Boolean(feedback?.factors?.length)&&<section><strong>Poss�veis fatores na experi�ncia</strong>{feedback?.factors?.map((item,i)=><p key={i}>{item.text}</p>)}</section>}
   {feedback?.example_phrase&&<section><strong>Exemplo para uma pr�xima conversa</strong><p>{feedback.example_phrase}</p></section>}
   {feedback?.limitation&&<p className="text-xs text-slate-400">{feedback.limitation}</p>}
  </div>}
 </div>
}

export default function AnalystReviews({start,end,analystId,onAnalyze,loadingTicketId,renderAnalysis}:{
  start:string;end:string;analystId:string;onAnalyze:(id:string)=>void;loadingTicketId:string;renderAnalysis:(id:string,category:'positive'|'negative')=>ReactNode
}) {
  const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[filter,setFilter]=useState('all')
  const [page,setPage]=useState(0),[open,setOpen]=useState<string|null>(null),[conversation,setConversation]=useState<ConversationMessage[]>([]),[opening,setOpening]=useState(false)
  const [conversationError,setConversationError]=useState(''),[notice,setNotice]=useState(''),[conversationRetry,setConversationRetry]=useState(0)
  const [neutralExisting,setNeutralExisting]=useState(false)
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
    setConversation([])
    async function load(attempt=0){
      try {
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw new Error('Sua sess�o expirou. Entre novamente.')
        const params=new URLSearchParams({start,end,analyst_id:analystId})
        const response=await fetch('/api/clickdesk/my-reviews?'+params,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'})
        const result=await response.json()
        if(cancelled)return
        if(!response.ok){
          const reason=String(result.erro||result.error||'N�o foi poss�vel carregar suas avalia��es.')
          if(response.status===503&&/avalia��es deste intervalo ainda est�o em prepara��o/i.test(reason)&&attempt<12){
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
        if(!cancelled){setPendingCapture(false);setError(error instanceof Error?error.message:'Consulta indispon�vel.')}
      }
    }
    void load()
    return()=>{cancelled=true;if(timer)clearTimeout(timer)}
  },[start,end,analystId,retry])

  // Keep requests scoped to the mounted ticket and selected period.
  useEffect(()=>{
    if(!open)return
    let cancelled=false
    const controller=new AbortController()
    setOpening(true);setConversation([]);setConversationError('');setNotice('')
    void(async()=>{
      try {
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw new Error('Sua sess�o expirou.')
        const params=new URLSearchParams({start,end,analyst_id:analystId,ticket_id:open})
        const response=await fetch('/api/clickdesk/my-reviews?'+params,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store',signal:controller.signal})
        const result=await response.json()
        if(!response.ok)throw new Error(result.erro||result.error||'Conversa indispon�vel.')
        if(!cancelled){setConversation(result.messages??[]);setNotice(result.notice??'')}
      }catch(error){if(!cancelled)setConversationError(error instanceof Error?error.message:'Conversa indispon�vel.')}
      finally{if(!cancelled)setOpening(false)}
    })()
    return()=>{cancelled=true;controller.abort()}
  },[open,start,end,analystId,conversationRetry])

  const category=(item:Item):'positive'|'negative'|'neutral'|'unknown'=>onDemandRating(item.original_label)??'unknown'
  const items=data?.items??[]
  const categories=[{key:'positive',label:'Positivas',tone:'text-emerald-200'},{key:'neutral',label:'Neutras',tone:'text-amber-200'},{key:'negative',label:'Negativas',tone:'text-rose-200'}]
  const unknown=items.filter(item=>category(item)==='unknown').length
  const filtered=items.filter(item=>filter==='all'||category(item)===filter)
  function selectFilter(value:string){setFilter(value);setPage(0);setOpen(null);setExpanded(true)}
  return <section className="panel" aria-label="Minhas avalia��es">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-xl font-bold">Minhas avalia��es</h3>
      <button type="button" className="small-button" onClick={()=>setRetry(value=>value+1)}>Atualizar avalia��es</button>
    </div>
    <p className="mt-1 text-sm text-slate-400">Selecione um indicador para consultar seus tickets e as orienta��es dispon�veis.</p>
    {pendingCapture&&<p className="mt-2 text-sm text-amber-200" role="status">O ClickDesk est� preparando as avalia��es do per�odo selecionado. A lista ser� atualizada automaticamente.</p>}
    {error&&<div role="status" className="mt-3 text-sm text-amber-100">{error} <button type="button" className="small-button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button></div>}
    {!data&&!error&&!pendingCapture&&<p role="status" className="mt-3 text-sm text-slate-400">Carregando avalia��es...</p>}
    <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" aria-label="Distribui��o das avalia��es originais">
      {categories.map(item=><button key={item.key} type="button" disabled={!data} aria-pressed={expanded&&filter===item.key} aria-controls={contentId} onClick={()=>selectFilter(item.key)} className={`rounded-lg border p-4 text-left ${expanded&&filter===item.key?'border-cyan-300/50 bg-cyan-300/10':'border-white/10 bg-slate-950/35'}`}><strong className={`block text-2xl ${item.tone}`}>{data?items.filter(row=>category(row)===item.key).length:'-'}</strong><span className="text-sm text-slate-300">{item.label}</span></button>)}
      <div className="rounded-lg border border-white/10 bg-slate-950/35 p-4"><strong className="block text-2xl text-slate-400">-</strong><span className="text-sm text-slate-300">N�o avaliados</span><p className="mt-1 text-xs text-slate-400">Lista de resolvidos ainda em confer�ncia.</p></div>
    </div>
    {data&&<div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" className="small-button" onClick={()=>selectFilter('all')}>Todas as avalia��es ({items.length})</button>{unknown>0&&<button type="button" className="small-button" onClick={()=>selectFilter('unknown')}>Nota original indispon�vel ({unknown})</button>}{expanded&&<button type="button" className="small-button" onClick={()=>{setExpanded(false);setOpen(null)}}>Recolher tickets</button>}</div>}
    <p className="mt-2 text-xs text-slate-400">Neutros s�o notas 3. Para o CSAT original, permanecem no grupo de avalia��es n�o positivas. A nota original n�o muda com a decis�o da gest�o.</p>
    <div id={contentId} hidden={!expanded}>
    {data&&<>
      {!filtered.length?<p className="mt-4 text-sm text-slate-400">Nenhuma avalia��o neste filtro.</p>:<div className="mt-4 space-y-3">{filtered.slice(page*20,page*20+20).map(item=><div key={item.ticket_id} className="rounded-lg border border-white/10 bg-slate-950/35 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><strong>#{item.ticket_number}</strong><span className="ml-3">{scoreFromOriginalLabel(item.original_label)!==null?<RatingStars label={item.original_label}/>:<span className="text-xs text-slate-400">{item.original_label||'Nota original indispon�vel'}</span>}</span><p className="mt-1 text-xs text-slate-500">{new Date(item.rated_at).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</p></div>
        <button type="button" className="small-button" aria-expanded={open===item.ticket_id} onClick={()=>{const next=open===item.ticket_id?null:item.ticket_id;setConversation([]);setConversationError('');setNeutralExisting(false);setOpening(Boolean(next));setOpen(next);if(next&&item.can_analyze&&item.analysis_available&&['positive','negative'].includes(category(item)))onAnalyze(next)}}>{open===item.ticket_id?'Fechar ticket':'Abrir ticket'}</button></div>
        {open===item.ticket_id&&<div className="mt-4 space-y-4">
          <section aria-label="Parecer do atendimento">
            <h4 className="text-base font-semibold text-slate-100">Parecer do atendimento</h4>
            {category(item)==='neutral'?<><NeutralFeedbackPanel key={start+':'+end+':'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id} onExisting={setNeutralExisting}/>{item.can_analyze&&!neutralExisting&&<RequestedReadingPanel key={'request:'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id}/>}</>:category(item)==='unknown'?<p className="mt-2 text-sm text-slate-400">Nota original indispon�vel.</p>:!item.can_analyze?<p className="mt-2 text-sm text-slate-400">Orienta��o indispon�vel: autoria ainda em confer�ncia.</p>:item.analysis_available?(renderAnalysis(item.ticket_id,category(item)==='positive'?'positive':'negative')||<p role="status" className="mt-2 text-sm text-slate-400">{loadingTicketId===item.ticket_id?'Carregando parecer registrado...':'Parecer ainda n�o carregado.'} {loadingTicketId!==item.ticket_id&&<button className="small-button" type="button" onClick={()=>onAnalyze(item.ticket_id)}>Consultar parecer</button>}</p>):<RequestedReadingPanel key={'request:'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id}/>}
          </section>
          <section className="rounded-xl border border-white/10 bg-slate-950/40 p-3" role="region" aria-label={'Conversa do ticket '+item.ticket_number}>
            <h4 className="mb-3 font-semibold text-slate-100">Conversa do atendimento</h4>
            {opening?<p role="status">Carregando conversa...</p>:conversationError?<p role="alert" className="text-sm text-amber-100">{conversationError} <button className="small-button" type="button" onClick={()=>setConversationRetry(n=>n+1)}>Tentar novamente</button></p>:<ConversationView messages={conversation} notice={notice}/>}
          </section>
        </div>}
      </div>)}</div>}
      {filtered.length>20&&<div className="mt-4 flex items-center gap-3 text-sm"><button type="button" className="small-button" disabled={page===0} onClick={()=>setPage(value=>value-1)}>Anterior</button><span>P�gina {page+1} de {Math.ceil(filtered.length/20)}</span><button type="button" className="small-button" disabled={(page+1)*20>=filtered.length} onClick={()=>setPage(value=>value+1)}>Pr�xima</button></div>}
    </>}
    </div>
  </section>
}

