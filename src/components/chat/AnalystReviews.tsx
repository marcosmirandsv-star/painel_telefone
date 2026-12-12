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
    <ol className="max-h-[560px] space-y-3 overflow-y-auto pr-2" aria-label="Mensagens em ordem cronológica">
      {messages.map(m=><li key={m.id} className={m.internal?'mx-auto w-full max-w-3xl':m.kind==='analyst'||m.kind==='assistant'?'ml-auto max-w-[92%] sm:max-w-[85%]':'mr-auto max-w-[92%] sm:max-w-[85%]'}>
        <div className={'rounded-xl border px-3 py-2 '+tones[m.kind]}><div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-slate-400"><strong className="text-slate-200">{m.author}{roles[m.kind]?' · '+roles[m.kind]:''}{m.internal?' · Nota interna':''}</strong><time>{m.time}</time></div>
          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-slate-200">{m.text||'Mensagem sem conteúdo textual.'}</p>
          {m.attachmentCount!==null&&m.attachmentCount>0&&<p className="mt-1 text-xs text-slate-400">{m.attachmentCount} anexo(s) não exibido(s).</p>}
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
        if(!session)throw Error('Sua sessão expirou. Entre novamente.')
        const query=new URLSearchParams({start,end,ticket_id:ticketId})
        const response=await fetch('/api/clickdesk/my-neutral-feedback?'+query,{headers:{Authorization:'Bearer '+session.access_token},signal:controller.signal,cache:'no-store'})
        const result=await response.json()
        if(!response.ok)throw Error(result.erro||result.error||'Orientação indisponível.')
        if(active){setFeedback(result);onExisting?.(Boolean(result.available&&result.analysis))}
      }catch(error){if(active)setFailure(error instanceof Error?error.message:'Orientação indisponível.')}
    })()
    return()=>{active=false;controller.abort()}
  },[start,end,ticketId,retry])
  return <div className="mt-3">
    <div className="mt-2 space-y-3 rounded-lg border border-white/10 p-3 text-sm leading-6">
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
    </div>
  </div>
}

type ReadingEvidence={message_id:string;quote:string}
type ReadingPractice={observation:string;recommendation:string;evidence?:ReadingEvidence[]}
type ReadingContext={text:string;evidence?:ReadingEvidence[]}
type RequestedReading={category:string;context?:string;cause?:string;responsibility?:string;actions?:string[];opinion?:string;feedback?:{context?:ReadingContext;maintain?:ReadingPractice[];improve?:ReadingPractice[];next_steps?:ReadingPractice[];factors?:ReadingContext[];example_phrase?:string;limitation?:string}}
function ReadingEvidenceDetails({items}:{items?:ReadingEvidence[]}){
 const visible=Array.isArray(items)?items.filter(item=>typeof item?.quote==='string'&&item.quote.trim()):[]
 if(!visible.length)return null
 return <details className="mt-1 text-xs text-slate-400"><summary className="cursor-pointer">Evidências da conversa</summary>{visible.map((item,i)=><blockquote key={i} className="mt-2 whitespace-pre-wrap break-words border-l border-cyan-300/30 pl-3 text-slate-300">{item.quote}</blockquote>)}</details>
}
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
   if(!session)throw Error('Sua sessão expirou. Entre novamente.')
   const response=await fetch('/api/clickdesk/analyst-reading',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({start,end,ticket_id:ticketId})})
   const result=await response.json()
   if(!response.ok)throw Error(result.erro||result.error||'Análise indisponível.')
   if(result.status==='available')setReading(result.analysis)
   else setMessage(result.status==='processing'?'A análise já está em andamento.':result.status==='retry_wait'?'O serviço está temporariamente indisponível. Tente novamente em alguns minutos.':result.status==='changed'?'A conversa mudou durante a análise; ela não foi salva.':'Análise indisponível enquanto as evidências são verificadas.')
  }catch(error){setMessage(error instanceof Error?error.message:'Análise indisponível.')}
  finally{setLoading(false)}
 }
 const feedback=reading?.feedback
 return <div className="mt-3 text-sm leading-6">
  {!reading&&<button type="button" className="small-button" disabled={loading} onClick={()=>void analyze()}>{loading?'Analisando atendimento...':'Analisar com IA'}</button>}
  {message&&<p role="status" className="mt-2 text-amber-100">{message}</p>}
  {reading&&<div className="space-y-3 rounded-lg border border-white/10 p-3">
   {(reading.context||feedback?.context?.text)&&<section className="space-y-1"><h5 className="font-semibold text-slate-100">Contexto</h5><p>{reading.context||feedback?.context?.text}</p>{reading.category!=='neutral'&&<ReadingEvidenceDetails items={feedback?.context?.evidence}/>}</section>}
   {reading.cause&&<p><strong>Causa identificada: </strong>{reading.cause}</p>}
   {reading.responsibility&&<p><strong>Participação do analista: </strong>{reading.responsibility}</p>}
   {reading.opinion&&<p>{reading.opinion}</p>}
   {reading.actions?.map((action,i)=><p key={i}>{action}</p>)}
   {([['Práticas a manter',feedback?.maintain],['Oportunidades de melhoria',feedback?.improve],['Próximos passos',feedback?.next_steps]] as const).map(([title,items])=>items?.length?<section key={title} className="space-y-2 border-t border-white/10 pt-3"><h5 className="font-semibold text-slate-100">{title}</h5>{items.map((item,i)=><div key={i} className="space-y-1"><p>{item.observation}</p><p className="text-slate-300"><strong>Orientação: </strong>{item.recommendation}</p>{reading.category!=='neutral'&&<ReadingEvidenceDetails items={item.evidence}/>}</div>)}</section>:null)}
   {reading.category!=='neutral'&&feedback?.example_phrase?.trim()&&<section className="space-y-1 rounded-lg border border-cyan-300/20 bg-cyan-950/20 p-3"><h5 className="font-semibold text-cyan-100">Exemplo de comunicação</h5><p className="whitespace-pre-wrap break-words">{feedback.example_phrase}</p><p className="text-xs text-slate-400">Sugestão de fala para adaptar ao contexto, não uma mensagem enviada.</p></section>}
   {reading.category!=='neutral'&&Boolean(feedback?.factors?.length)&&<details className="border-t border-white/10 pt-3"><summary className="cursor-pointer font-semibold text-slate-100">Possíveis fatores da experiência</summary><p className="mt-2 text-xs text-slate-400">Hipóteses contextualizadas, não causas comprovadas da nota.</p>{feedback?.factors?.map((factor,i)=><div key={i} className="mt-2"><p>{factor.text}</p><ReadingEvidenceDetails items={factor.evidence}/></div>)}</details>}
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

  // Keep requests scoped to the mounted ticket and selected period.
  useEffect(()=>{
    if(!open)return
    let cancelled=false
    const controller=new AbortController()
    setOpening(true);setConversation([]);setConversationError('');setNotice('')
    void(async()=>{
      try {
        const {data:{session}}=await supabase.auth.getSession()
        if(!session)throw new Error('Sua sessão expirou.')
        const params=new URLSearchParams({start,end,analyst_id:analystId,ticket_id:open})
        const response=await fetch('/api/clickdesk/my-reviews?'+params,{headers:{Authorization:'Bearer '+session.access_token},cache:'no-store',signal:controller.signal})
        const result=await response.json()
        if(!response.ok)throw new Error(result.erro||result.error||'Conversa indisponível.')
        if(!cancelled){setConversation(result.messages??[]);setNotice(result.notice??'')}
      }catch(error){if(!cancelled)setConversationError(error instanceof Error?error.message:'Conversa indisponível.')}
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
        <button type="button" className="small-button" aria-expanded={open===item.ticket_id} onClick={()=>{const next=open===item.ticket_id?null:item.ticket_id;setConversation([]);setConversationError('');setNeutralExisting(false);setOpening(Boolean(next));setOpen(next);if(next&&item.can_analyze&&item.analysis_available&&['positive','negative'].includes(category(item)))onAnalyze(next)}}>{open===item.ticket_id?'Fechar ticket':'Abrir ticket'}</button></div>
        {open===item.ticket_id&&<div className="mt-4 space-y-4">
          <section aria-label="Parecer do atendimento">
            <h4 className="text-base font-semibold text-slate-100">Parecer do atendimento</h4>
            {category(item)==='neutral'?<><NeutralFeedbackPanel key={start+':'+end+':'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id} onExisting={setNeutralExisting}/>{item.can_analyze&&!neutralExisting&&<RequestedReadingPanel key={'request:'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id}/>}</>:category(item)==='unknown'?<p className="mt-2 text-sm text-slate-400">Nota original indisponível.</p>:!item.can_analyze?<p className="mt-2 text-sm text-slate-400">Orientação indisponível: autoria ainda em conferência.</p>:item.analysis_available?(renderAnalysis(item.ticket_id,category(item)==='positive'?'positive':'negative')||<p role="status" className="mt-2 text-sm text-slate-400">{loadingTicketId===item.ticket_id?'Carregando parecer registrado...':'Parecer ainda não carregado.'} {loadingTicketId!==item.ticket_id&&<button className="small-button" type="button" onClick={()=>onAnalyze(item.ticket_id)}>Consultar parecer</button>}</p>):<RequestedReadingPanel key={'request:'+item.ticket_id} start={start} end={end} ticketId={item.ticket_id}/>}
          </section>
          <section className="rounded-xl border border-white/10 bg-slate-950/40 p-3" role="region" aria-label={'Conversa do ticket '+item.ticket_number}>
            <h4 className="mb-3 font-semibold text-slate-100">Conversa do atendimento</h4>
            {opening?<p role="status">Carregando conversa...</p>:conversationError?<p role="alert" className="text-sm text-amber-100">{conversationError} <button className="small-button" type="button" onClick={()=>setConversationRetry(n=>n+1)}>Tentar novamente</button></p>:<ConversationView messages={conversation} notice={notice}/>}
          </section>
        </div>}
      </div>)}</div>}
      {filtered.length>20&&<div className="mt-4 flex items-center gap-3 text-sm"><button type="button" className="small-button" disabled={page===0} onClick={()=>setPage(value=>value-1)}>Anterior</button><span>Página {page+1} de {Math.ceil(filtered.length/20)}</span><button type="button" className="small-button" disabled={(page+1)*20>=filtered.length} onClick={()=>setPage(value=>value+1)}>Próxima</button></div>}
    </>}
    </div>
  </section>
}
