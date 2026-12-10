export const $ = (q, root=document) => root.querySelector(q);
export const esc = (v='') => String(v??'').replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const safe = (v='') => /^https:\/\//i.test(v) ? esc(v) : '#';
export const link = (u,label='来源') => u && /^https:\/\//i.test(u) ? `<a href="${safe(u)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>` : '';
export const fmt = (x,n=3) => typeof x === 'number' ? Number(x.toFixed(n)).toLocaleString('en-US',{maximumFractionDigits:n}) : '—';
export const pct = x => typeof x==='number' ? fmt(x)+'%' : '—';
export const range = v => v ? `${fmt(v[0])}–${fmt(v[1])}%` : '—';
export const day = d => d?.slice(0,10) ?? '—';
export const pill = (v,cls='') => `<span class="pill ${cls}">${esc(v)}</span>`;
export const empty = v => `<div class="empty">${esc(v)}</div>`;
export const metric = (label,value,note='') => `<article class="metric"><label>${esc(label)}</label><strong>${esc(value)}</strong><small>${esc(note)}</small></article>`;
export const panel = (title,body,sub='',side='') => `<section class="panel"><div class="panel-head"><div><h2>${esc(title)}</h2>${sub?`<p>${esc(sub)}</p>`:''}</div>${side}</div>${body}</section>`;
export const opt = (v,label,selected) => `<option value="${esc(v)}"${String(v)===String(selected)?' selected':''}>${esc(label)}</option>`;
export const table = (heads,rows) => `<div class="scroll"><table class="table"><thead><tr>${heads.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??'—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
export const select = (id,items,current,aria) => `<select id="${id}" aria-label="${esc(aria)}">${items.map(([v,label])=>opt(v,label,current)).join('')}</select>`;
export const median = dots => {
  const values=dots.flatMap(x=>Array(x.count).fill(x.rate)).sort((a,b)=>a-b);
  return values.length ? (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2 : null;
};

const chartData = new Map();
export function chart(id,lines,small=false) {
  chartData.set(id,lines);
  return `<canvas id="${esc(id)}" class="chart${small?' small':''}" aria-label="${esc(lines.map(x=>x.name).join('、'))}" role="img"></canvas>`;
}
export function drawCharts() {
  for (const canvas of document.querySelectorAll('canvas.chart')) {
    const data=chartData.get(canvas.id)??[];
    const size=canvas.getBoundingClientRect(), scale=window.devicePixelRatio||1;
    canvas.width=size.width*scale; canvas.height=size.height*scale;
    const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
    const w=size.width,h=size.height,l=45,r=10,t=12,b=27;
    const all=data.flatMap(s=>s.points).filter(p=>Number.isFinite(p[1]));
    if (!all.length) continue;
    const dates=[...new Set(all.map(p=>p[0]))].sort(), map=new Map(dates.map((d,i)=>[d,i]));
    const vals=all.map(p=>p[1]), max=Math.max(...vals),min=Math.min(...vals),pad=(max-min||.5)*.12;
    const x=d=>l+(map.get(d)/Math.max(1,dates.length-1))*(w-l-r);
    const y=v=>t+(max+pad-v)/(max-min+2*pad)*(h-t-b);
    ctx.font='11px system-ui';ctx.fillStyle='#59677b';ctx.strokeStyle='#dce5f0';
    for(let i=0;i<4;i++){
      const v=min-pad+(max-min+2*pad)*i/3,py=y(v);
      ctx.beginPath();ctx.moveTo(l,py);ctx.lineTo(w-r,py);ctx.stroke();ctx.fillText(fmt(v,2),2,py+4);
    }
    for (const i of new Set([0,Math.floor((dates.length-1)/2),dates.length-1])) {
      ctx.fillText(dates[i].slice(2,10),Math.max(l,Math.min(w-57,x(dates[i])-20)),h-6);
    }
    for (const s of data) {
      ctx.lineWidth=2;ctx.strokeStyle=s.color||'#255ab5';ctx.fillStyle=ctx.strokeStyle;
      let open=false;
      ctx.beginPath();
      for (const [d,v] of s.points) {
        if(!Number.isFinite(v)) {open=false;continue;}
        if(open)ctx.lineTo(x(d),y(v)); else ctx.moveTo(x(d),y(v));
        open=true;
      }
      ctx.stroke();
      for (const [d,v] of s.points) if (Number.isFinite(v)&&s.points.length<18) {
        ctx.beginPath();ctx.arc(x(d),y(v),3,0,2*Math.PI);ctx.fill();
      }
    }
  }
}
export const actionLabel = (a,en=false) => (en?{raise:'Hike',increase:'Hike',lower:'Cut',reduce:'Cut',maintain:'Hold',keep:'Hold'}:
  {raise:'加息',increase:'加息',lower:'降息',reduce:'降息',maintain:'维持',keep:'维持'})[a]??'—';
