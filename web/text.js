const topics={
  通胀:/inflation|price stability|price pressures/i,
  就业:/employment|labor market|unemployment|job gains/i,
  政策:/policy rate|monetary policy|federal funds rate|target range|restrictive/i,
  增长:/economic (?:activity|growth)|real gdp|consumer spending/i,
  流动性:/balance sheet|reserves|money markets|liquidity/i
};
const quant=/\b(all|almost all|nearly all|most|many|several|some|a few|a couple of|two|one) (participants|members)\b/i;
const rules=[
  [1,/\b(?:would|should|need to|appropriate to|expect to|prefer(?:red)? to) (?:further )?(?:raise|increase|tighten)\b|\bhigher for longer\b/i],
  [-1,/\b(?:would|should|need to|appropriate to|expect to|prefer(?:red)? to) (?:further )?(?:cut|lower|ease|reduce)\b/i]
];
function sentences(paragraphs){return paragraphs.flatMap(p=>p.split(/(?<=[.!?])\s+(?=[A-Z])/))}
export function analyze(doc,minutes=false){
  const result=[];
  for(const quote of sentences(doc.paragraphs??[])){
    const matched=Object.entries(topics).filter(([,pattern])=>pattern.test(quote)).map(([name])=>name);
    const q=minutes?quote.match(quant):null;
    if(!matched.length||(minutes&&!q))continue;
    const scores=rules.filter(([,pattern])=>pattern.test(quote)).map(([score])=>score);
    const score=scores.length===1&&matched.includes('政策')?scores[0]:null;
    if(minutes||score!==null||result.length<4)result.push({quote,topics:matched,quantifier:q?.[0]??null,score});
  }
  return result;
}
export function diff(left,right){
  const a=left.join('\n\n').split(/\s+/),b=right.join('\n\n').split(/\s+/);
  const A=a.length,B=b.length;
  if(A*B>1800000)return [['del',a.join(' ')],['ins',b.join(' ')]];
  const rows=Array.from({length:A+1},()=>new Uint32Array(B+1));
  for(let i=A-1;i>=0;i--)for(let j=B-1;j>=0;j--)rows[i][j]=a[i]===b[j]?rows[i+1][j+1]+1:Math.max(rows[i+1][j],rows[i][j+1]);
  const out=[];let i=0,j=0,kind='',words=[];
  const flush=()=>{if(words.length)out.push([kind,words.join(' ')]);words=[]};
  while(i<A||j<B){
    let next,value;
    if(i<A&&j<B&&a[i]===b[j]){next='equal';value=a[i];i++;j++}
    else if(i<A&&(j===B||rows[i+1][j]>=rows[i][j+1])){next='del';value=a[i++]}
    else{next='ins';value=b[j++]}
    if(next!==kind){flush();kind=next}words.push(value);
  }
  flush();return out;
}

export function index(speeches,members){
  const roster=new Map(members.map(m=>[m.id,m.years??[]]));
  const events=speeches.flatMap(s=>{
    const scores=s.evidence.filter(x=>x.score!==null).map(x=>x.score);
    return scores.length&&roster.has(s.member)?[{day:s.date.slice(0,10),member:s.member,score:scores.reduce((a,b)=>a+b,0)/scores.length}]:[];
  });
  if(!events.length)return [];
  const start=new Date(events.reduce((a,e)=>e.day<a?e.day:a,events[0].day)+'T00:00:00Z');
  const finish=new Date(events.reduce((a,e)=>e.day>a?e.day:a,events[0].day)+'T00:00:00Z');
  const first=Math.max(start.getTime(),finish.getTime()-730*86400000);
  const output=[];
  for(let ms=first;ms<=finish.getTime();ms+=86400000){
    const d=new Date(ms).toISOString().slice(0,10),daily=new Map();
    for(const e of events){const age=(ms-Date.parse(e.day+'T00:00:00Z'))/86400000;if(age>=0&&age<90){
      const list=daily.get(e.member)??[];list.push([e.score,Math.pow(.5,age/30)]);daily.set(e.member,list);
    }}
    const vals=[...daily].map(([member,x])=>[x.reduce((a,y)=>a+y[0]*y[1],0)/x.reduce((a,y)=>a+y[1],0),member]);
    const avg=x=>x.length?x.reduce((a,y)=>a+y[0],0)/x.length:null;
    const dispersion=x=>{const m=avg(x);return m===null?null:Math.sqrt(x.reduce((a,y)=>a+(y[0]-m)**2,0)/x.length)};
    const voters=vals.filter(([,member])=>(roster.get(member)??[]).includes(Number(d.slice(0,4))));
    output.push({date:d,all:avg(vals),voter:avg(voters),n:vals.length,voter_n:voters.length,dispersion:dispersion(vals)});
  }
  return output;
}
