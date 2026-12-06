'use client'

export function scoreFromOriginalLabel(label:string|null|undefined):number|null{
 const value=label?.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase()
 return ({pessimo:1,ruim:2,neutro:3,bom:4,otimo:5} as Record<string,number>)[value||'']??null
}

export default function RatingStars({label,score,className=''}:{label?:string|null;score?:number|null;className?:string}){
 const rating=score??scoreFromOriginalLabel(label)
 if(!rating||rating<1||rating>5)return <span className={className}>Sem avaliação</span>
 const tone=rating<=2?'rating-stars-red':rating===3?'rating-stars-amber':'rating-stars-green'
 return <span role="img" aria-label={`Nota ${rating} de 5${label?' · '+label:''}`} className={`rating-stars inline-flex items-center gap-0.5 ${tone} ${className}`}>
  {Array.from({length:5},(_,index)=><span aria-hidden="true" key={index} className={index<rating?'rating-star-filled':'rating-star-empty'}>{index<rating?'★':'☆'}</span>)}
  <span aria-hidden="true" className="ml-1 text-xs">{rating}/5</span>
 </span>
}

