export type DailyVolumeDay = {date:string;covered:boolean;attendances:number}

export function periodDates(start:string,end:string):string[] {
  if(!/^\d{4}-\d\d-\d\d$/.test(start)||!/^\d{4}-\d\d-\d\d$/.test(end)||start>end)return []
  const first=new Date(start+'T00:00:00Z'),last=new Date(end+'T00:00:00Z')
  if(Number.isNaN(first.getTime())||Number.isNaN(last.getTime())||first.toISOString().slice(0,10)!==start||last.toISOString().slice(0,10)!==end)return []
  const days:string[]=[]
  for(let date=first;date<=last&&days.length<93;date=new Date(date.getTime()+86400000))days.push(date.toISOString().slice(0,10))
  return days
}

export function describeDailyVolume(day:DailyVolumeDay):string {
  if (!day.covered) return 'Sem cobertura diária confirmada'
  return `${day.attendances} atendimento${day.attendances===1?'':'s'}`
}

export function nextDailyIndex(index:number,key:string,total:number):number|null {
  const next=key==='ArrowRight'?index+1:key==='ArrowLeft'?index-1:null
  return next!==null&&next>=0&&next<total?next:null
}
