'use client'

import {useRef, useState} from 'react'
import {describeDailyVolume,type DailyVolumeDay} from '@/lib/daily-volume'

export default function DailyVolumeRuler({days,today,peak}:{days:DailyVolumeDay[];today:string|null;peak:string|null}) {
  const [selected,setSelected]=useState<string|null>(null)
  const buttons=useRef<Array<HTMLButtonElement|null>>([])
  const active=days.find(day=>day.date===selected)??days.at(-1)
  const covered=days.filter(day=>day.covered)
  const max=Math.max(1,...covered.map(day=>day.attendances))
  const first=covered.at(0),last=covered.at(-1)
  const change=first&&last&&first!==last?last.attendances-first.attendances:null
  const label=(date:string)=>new Intl.DateTimeFormat('pt-BR',{timeZone:'UTC',day:'2-digit',month:'short',weekday:'short'}).format(new Date(date+'T12:00:00Z'))
  return <section aria-label="Régua diária de atendimentos" className="mt-5 rounded-xl border border-white/10 bg-slate-900/45 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h3 className="text-sm font-semibold text-slate-100">Evolução diária do período</h3><p className="mt-1 text-xs text-slate-400">Selecione um dia; use as setas para navegar. Sem cobertura não significa zero atendimento.</p></div>
      <p className="text-xs text-slate-400">{change===null?'Sem dois dias cobertos para comparar':`Do primeiro ao último dia coberto: ${change>0?'+':''}${change} atendimento(s)`}</p>
    </div>
    <div className="mt-4 flex gap-2 overflow-x-auto pb-3" role="group" aria-label="Todos os dias do período">
      {days.map((day,index)=>{
        const current=day.date===today,top=day.date===peak,chosen=day.date===active?.date
        return <button key={day.date} ref={element=>{buttons.current[index]=element}} type="button" aria-pressed={chosen}
          aria-label={`${label(day.date)}: ${describeDailyVolume(day)}${current?', hoje':''}${top?', pico':''}`}
          onClick={()=>setSelected(day.date)} onKeyDown={event=>{const next=event.key==='ArrowRight'?index+1:event.key==='ArrowLeft'?index-1:null;if(next!==null&&next>=0&&next<days.length){event.preventDefault();setSelected(days[next].date);buttons.current[next]?.focus()}}}
          className={`min-w-20 rounded-lg border px-2 py-3 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 ${chosen?'border-cyan-300 bg-cyan-300/10':day.covered?'border-white/15 bg-slate-950/40':'border-white/5 bg-slate-950/20'} ${day.covered?'text-slate-100':'text-slate-500'}`}>
          <span className="block text-xs">{label(day.date)}</span>
          <span aria-hidden="true" className={`mx-auto mt-2 block w-8 rounded-t ${day.covered?'bg-cyan-300':'bg-slate-700'}`} style={{height:day.covered?`${Math.max(4,Math.round(day.attendances/max*48))}px`:'4px'}}/>
          <strong className="mt-2 block tabular-nums">{day.covered?day.attendances:'—'}</strong>
          <span className="block text-[10px]">{!day.covered?'sem cobertura':current?'hoje':top?'pico':day.attendances===0?'zero confirmado':' '}</span>
        </button>
      })}
    </div>
    {active&&<p role="status" className="mt-2 text-sm text-slate-300"><strong>{label(active.date)}</strong> · {describeDailyVolume(active)}{active.date===today?' · dia corrente':''}{active.date===peak?' · pico do período':''}</p>}
    <p className="mt-1 text-xs text-slate-500">Férias, folgas e feriados só serão identificados quando houver calendário confiável associado ao dia.</p>
  </section>
}
