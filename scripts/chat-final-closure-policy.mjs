// Isolated candidate for review. Note 3 retains the existing negative CSAT bucket; neutral audit remains separate.
export function normalizeRating(ticket){
 const norm=v=>typeof v==="string"||typeof v==="number"?String(v).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim():"";
 const labels={"1":"negative","2":"negative","3":"negative","4":"positive","5":"positive","pessimo":"negative","ruim":"negative","neutro":"negative","regular":"negative","bom":"positive","boa":"positive","otimo":"positive","otima":"positive","positive":"positive","positiva":"positive","negative":"negative","negativa":"negative","neutral":"negative","good":"positive","bad":"negative","excellent":"positive","terrible":"negative"};
 for(const v of [ticket.satisfaction,ticket.rating,ticket.csat]){
  const raw=v&&typeof v==="object"?[v.rating,v.label,v.sentiment]:[v];
  const known=[...new Set(raw.map(x=>labels[norm(x)]).filter(Boolean))];
  if(known.length>1)return null;
  if(known.length===1)return known[0];
 }
 return null;
}

export function closureStillValid(current, statuses, closureTime){
 const norm=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").trim().toLowerCase();
 const closed=v=>["resolvido","fechado","solved","resolved","closed"].includes(norm(v));
 if(!closed(current))return false;
 return !statuses.some(e=>Date.parse(String(e.created_at||e.timestamp))>closureTime&&!closed(e.new??e.to));
}
