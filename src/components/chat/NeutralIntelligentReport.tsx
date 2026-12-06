'use client'

export type AuditReport={
 classification:{recommendation:string;analyst_responsibility:string;primary_cause:string;secondary_factors:string};
 context:string;timeline_analysis:string;timeline:Array<{time:string;actor:string;event:string;elapsed:string}>;
 evidence:Array<{author:string;time:string;quote:string;interpretation:string}>;competencies:string;
 responsibilities:Record<string,string>;actions:Array<{owner:string;action:string}>;final_opinion:string;manager_reason:string;
}
const recommendations:Record<string,string>={retain:'Manter no CSAT',exclude_system:'Desconsiderar por fator do sistema',exclude_external:'Desconsiderar por fator externo',exclude_mixed:'Desconsiderar por fator misto'}
const responsibilities:Record<string,string>={yes:'Sim',partial:'Parcial',not_identified:'Não identificada nas evidências disponíveis'}
export default function NeutralIntelligentReport({report,model,version,onUseReason}:{report:AuditReport;model?:string|null;version?:string|null;onUseReason:()=>void}){
 return <section className="space-y-4 rounded-xl border border-cyan-300/30 bg-slate-950/60 p-4 text-sm leading-6 text-slate-200">
  <div><h4 className="font-semibold text-cyan-100">Auditoria inteligente · parecer concluído</h4><p className="text-xs text-slate-400">Recomendação da IA; a decisão do CSAT pertence à gestão. {model||''} · {version||''}</p></div>
  <div className="rounded-lg border border-white/15 p-3"><strong>Classificação executiva</strong><p>Recomendação: {recommendations[report.classification.recommendation]||report.classification.recommendation}</p><p>Responsabilidade individual: {responsibilities[report.classification.analyst_responsibility]||report.classification.analyst_responsibility}</p><p>Causa predominante: {report.classification.primary_cause}</p><p>Fatores secundários: {report.classification.secondary_factors}</p></div>
  <div><strong>Resumo contextualizado</strong><p>{report.context}</p></div>
  <div><strong>Cronologia e tempos</strong><p>{report.timeline_analysis}</p><div className="overflow-x-auto"><table className="mt-2 w-full text-left text-xs"><thead><tr><th className="p-2">Horário</th><th className="p-2">Participante</th><th className="p-2">Acontecimento</th><th className="p-2">Intervalo</th></tr></thead><tbody>{report.timeline.map((row,i)=><tr key={i} className="border-t border-white/10"><td className="p-2">{row.time}</td><td className="p-2">{row.actor}</td><td className="p-2">{row.event}</td><td className="p-2">{row.elapsed}</td></tr>)}</tbody></table></div></div>
  <div><strong>Evidências textuais</strong>{report.evidence.map((row,i)=><blockquote key={i} className="mt-2 border-l-2 border-cyan-300/40 pl-3"><span className="text-xs text-slate-400">{row.author} · {row.time}</span><p>“{row.quote}”</p><p className="text-xs text-slate-400">{row.interpretation}</p></blockquote>)}</div>
  <div><strong>Competências observáveis</strong><p>{report.competencies}</p></div>
  <div><strong>Distribuição das responsabilidades</strong>{Object.entries(report.responsibilities).map(([who,value])=><p key={who}><span className="capitalize">{who}:</span> {value}</p>)}</div>
  <div><strong>Ações práticas</strong><ul className="list-disc pl-5">{report.actions.map((row,i)=><li key={i}>{row.owner}: {row.action}</li>)}</ul></div>
  <div><strong>Parecer final fundamentado</strong><p>{report.final_opinion}</p></div>
  <div className="rounded-lg border border-teal-300/25 p-3"><strong>Justificativa sugerida para registro gerencial</strong><p>{report.manager_reason}</p><button type="button" className="small-button mt-2" onClick={onUseReason}>Usar como rascunho da justificativa</button></div>
 </section>
}

