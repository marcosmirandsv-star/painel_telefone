export type DailyVolumeDay = {date:string;covered:boolean;attendances:number}

export function describeDailyVolume(day:DailyVolumeDay):string {
  if (!day.covered) return 'Sem cobertura diária confirmada'
  return `${day.attendances} atendimento${day.attendances===1?'':'s'}`
}
