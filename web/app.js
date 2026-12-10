import {$,esc,link,fmt,day,pill,empty,drawCharts} from './ui.js';
import {committee,statements,people,speeches,indexView,minutesView} from './core.js';
import {macro,forecast,market,replay,liquidity,settings} from './research.js';
import {publicState,publicDiff,publicMinutes} from './public.js';

const pages = {
  committee:['委员会','Committee','▦',committee], speeches:['官员讲话','Remarks','≋',speeches],
  statements:['FOMC 声明','Statements','▤',statements], people:['官员档案','Members','◉',people],
  index:['鹰鸽指数','Stance index','∿',indexView], minutes:['纪要拆解','Minutes','≡',minutesView],
  forecast:['投行预期','Institutional outlook','⊞',forecast], macro:['决策数据','Decision data','◫',macro],
  market:['市场定价','Market pricing','⌁',market], replay:['议息复盘','Meeting review','◷',replay],
  liquidity:['美元流动性','Dollar liquidity','◇',liquidity], settings:['数据管理','Data settings','⚙',settings]
};
const groups = [
  ['核心追踪','FED TRACKING',['committee','speeches','statements','people','index','minutes']],
  ['预期与研究','EXPECTATIONS',['forecast','macro','market','replay','liquidity']],
  ['设置','SETTINGS',['settings']]
];
const view = {};
let state, generation=0, selectedPerson, toastTimer;
let en=localStorage.getItem('fed-language')==='en';
const publicMode=location.hostname.endsWith('github.io');
const t=(zh,english)=>en?english:zh;
const route=()=>Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'committee';
const name=m=>en?m.name:m.zh||m.name;
const topic=x=>en?({通胀:'Inflation',就业:'Employment',政策:'Policy',增长:'Growth',流动性:'Liquidity'}[x]??x):x;
const content=$('#content'),dialog=$('#detail');
const replayTime = () => $('#asof').value?$('#asof').value+':00+08:00':'';
const apiQuery = () => replayTime()?'&as_of='+encodeURIComponent(replayTime()):'';
const head=(title,sub,kicker,side='')=>`<div class="heading"><div><div class="eyebrow">${esc(kicker)}</div>
  <h1>${esc(title)}</h1><p>${esc(sub)}</p></div>${side}</div>`;
function person(m,year) {
  const voter=m.years.includes(year);
  const initials=en?m.name.split(' ').filter(x=>!x.includes('.')).map(x=>x[0]).slice(0,2).join(''):name(m).slice(0,2);
  return `<button class="person" data-person="${esc(m.id)}"><span class="avatar ${voter?'':'other'}">${esc(initials)}</span>
    <span class="who"><strong>${esc(name(m))}</strong><small>${esc(m.region==='Board of Governors'?t('理事会','Board'):m.region)}${voter?' · '+t('票委','Voter'):''}</small></span></button>`;
}
function speechRow(r) {
  const member=state.member.find(m=>m.id===r.member);
  return `<div class="row"><div><button data-speech="${esc(r.id)}">${esc(member?name(member):r.speaker)}</button>
    <strong> ${link(r.url,r.title)}</strong><small>${esc(r.type)} ${r.evidence?.length?' · '+[...new Set(r.evidence.flatMap(e=>e.topics))].map(topic).map(esc).join(' / '):''}
    ${r.override!==undefined?' · '+t('人工评分','Manual score')+' '+fmt(r.override):''}</small></div><time>${esc(day(r.date))}</time></div>`;
}
function toast(message) {
  const node=$('#toast');node.textContent=message;node.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{node.hidden=true},3800);
}
async function request(path,options={}) {
  const r=await fetch(path,{cache:'no-store',...options});
  if(!r.ok) {
    const err=await r.json().catch(()=>({}));
    throw new Error(err.error||('HTTP '+r.status));
  }
  return r.json();
}
async function post(path,data={}) {
  return request(path,{method:'POST',headers:{'Content-Type':'application/json','X-Fed-Token':state.token},body:JSON.stringify(data)});
}
const edit=(kind,key,payload)=>post('/api/edit',{kind,key,payload});
function navigation() {
  document.documentElement.lang=en?'en':'zh-CN';
  $('#language').textContent=en?'中文':'EN';
  $('.brand span:nth-child(2)').innerHTML=t('政策观察','Policy Monitor')+'<small>FEDERAL RESERVE</small>';
  $('.breadcrumbs').innerHTML=`<span>${t('宏观研究','Macro research')}</span><span> / </span><strong>${t('美国货币政策','US monetary policy')}</strong>`;
  $('.replay-label').firstChild.nodeValue=t('历史时点','As of (Beijing)');
  $('#latest').textContent=t('回到现在','Latest');
  $('#sidebar-state').textContent=publicMode?t('公开只读看板','Public dashboard'):t('本地研究版','Local research');
  $('#nav').innerHTML=groups.map(([zh,eng,ids])=>`<div class="label">${t(zh,eng)}</div>`+
    ids.map(k=>`<a href="#${k}" ${route()===k?'aria-current="page"':''}><span class="nav-icon">${pages[k][2]}</span>${t(...pages[k])}</a>`).join('')).join('');
}
async function load() {
  const g=++generation;
  try {
    const response=publicMode?await publicState(replayTime()||null):await request('/api/state?view=all'+apiQuery());
    if(g!==generation)return;
    state=response; render();
  } catch (err) {
    if(g===generation)content.innerHTML=empty(t('本地数据读取失败','Local data unavailable')+' · '+err.message);
  }
}
function render() {
  navigation();
  if(!state)return;
  const key=route();
  $('#refresh').textContent=state.refreshing?t('更新中…','Updating…'):t('更新数据','Sync data');
  $('#refresh').hidden=publicMode;
  $('#refresh').disabled=state.refreshing;
  $('#latest').hidden=!state.as_of;
  $('#foot-date').textContent=state.as_of?t('回放 · ','Replay · ')+$('#asof').value.replace('T',' '):
    t('最新决议 · ','Latest meeting · ')+(state.statement[0]?.date??'—');
  content.innerHTML=(state.as_of?`<div class="callout">${t('历史时点','Historical view')} · ${esc($('#asof').value.replace('T',' '))} (UTC+8) · ${t('仅展示该时点已公开或已保存的记录','Records available by this time')}</div>`:'')
    +pages[key][3]({s:state,en,t,view,head,name,person,topic,speechRow});
  requestAnimationFrame(drawCharts);
  if(key==='statements') renderDiff();
  if(key==='minutes')renderMinutes();
}
async function renderDiff() {
  const a=$('#baseline')?.value,b=$('#compare')?.value, target=$('#diff');
  if(!a||!b){target.innerHTML=empty(t('暂无可比较声明','No statements available'));return;}
  if(a===b){target.innerHTML=empty(t('请选择两个不同的会议','Select two different meetings'));return;}
  try {
    const output=publicMode?await publicDiff(a,b,replayTime()||null):await request('/api/diff?a='+encodeURIComponent(a)+'&b='+encodeURIComponent(b)+apiQuery());
    const rows=output.filter(([kind])=>!view.diffOnly||kind!=='equal');
    const sources=[a,b].map(id=>state.statement.find(x=>x.id===id));
    target.innerHTML=(rows.length?rows.map(([kind,text])=>kind==='equal'?esc(text):`<${kind}>${esc(text)}</${kind}>`).join(' '):
      empty(t('这两份声明没有文字差异','No wording differences')))
      +`<div class="legend">${pill(t('删除','Removed'),'warn')}${pill(t('新增','Added'),'teal')}${sources.map(r=>link(r?.url,r?.date)).join('')}</div>`;
  } catch(err) {target.innerHTML=empty(err.message);}
}
async function renderMinutes() {
  const id=$('#minutes')?.value,target=$('#minutes-results');
  if(!id){target.innerHTML=empty(t('暂无纪要','No minutes available'));return;}
  try {
    const rows=publicMode?await publicMinutes(id,replayTime()||null):await request('/api/minutes?id='+encodeURIComponent(id)+apiQuery());
    const filtered=rows.filter(r=>!view.minutesTopic||view.minutesTopic==='all'||r.topics.includes(view.minutesTopic));
    const counts={};
    for(const x of filtered)counts[x.quantifier]=(counts[x.quantifier]??0)+1;
    target.innerHTML=`<div class="callout">${t('数字表示该措辞的出现次数。模糊量词保留原意。','Counts represent occurrences of the phrase. Qualitative descriptions remain qualitative.')}</div>
      <div class="badge-list">${Object.entries(counts).map(([q,n])=>pill(q+' × '+n)).join('')}</div>`
      +(filtered.length?`<div class="article tall scroll">${filtered.map(r=>`<div class="evidence">
      ${r.topics.map(q=>pill(topic(q))).join(' ')} ${pill(r.quantifier,'gray')}
      ${r.score!==null?pill(r.score>0?t('偏鹰','Hawkish'):t('偏鸽','Dovish'),'warn'):''}<p>${esc(r.quote)}</p></div>`).join('')}</div>`:
      empty(t('未找到与该议题同时出现的人数措辞','No matching quantified phrases')));
  }catch(err){target.innerHTML=empty(err.message);}
}
function openPerson(id) {
  const m=state.member.find(x=>x.id===id);
  if(!m)return;
  selectedPerson=id;
  const releases=state.speech.filter(x=>x.member===id).sort((a,b)=>b.date.localeCompare(a.date));
  const dissents=state.statement.filter(x=>x.dissent.some(p=>new RegExp('\\b'+m.id+'\\b','i').test(p))).slice(0,8);
  $('#detail-content').innerHTML=`<div class="eyebrow">FOMC PARTICIPANT</div><h2>${esc(name(m))}</h2>
    <p>${esc(m.name)} · ${esc(m.region)} ${esc(m.role)} · ${link(m.url,t('官员资料','Official profile'))}</p>
    <div class="legend">${m.years.map(y=>pill(y+' '+t('票委','voter'))).join('')}</div>
    <div class="controls"><button data-step="-1" aria-label="Previous">‹</button><button data-step="1" aria-label="Next">›</button></div>
    <h3>${t('公开讲话','Public remarks')}</h3>${releases.slice(0,6).map(speechRow).join('')||empty(t('本地库暂无近期讲话','No recent remarks in local data'))}
    <h3>${t('明确异议记录','Recorded dissents')}</h3>${dissents.map(r=>`<div class="row">${link(r.url,r.date)}</div>`).join('')||empty(t('当前记录未显示异议','No listed dissents in the current data'))}`;
  if(!dialog.open)dialog.showModal();
}
function openSpeech(id) {
  const r=state.speech.find(x=>x.id===id);if(!r)return;
  selectedPerson=null;
  $('#detail-content').innerHTML=`<div class="eyebrow">${esc(day(r.date))} · ${esc(r.type)}</div><h2>${esc(r.title)}</h2>
    <p>${link(r.url,t('官方原文','Original source'))}</p><div class="article">${r.evidence.map(e=>`<div class="evidence">
    ${e.topics.map(x=>pill(topic(x))).join(' ')}<p>${esc(e.quote)}</p></div>`).join('')||empty(t('尚无规则命中的段落','No matched excerpts'))}</div>
    ${state.as_of?'':`<form id="override" class="form"><input type="hidden" name="target" value="${esc(id)}">
    <label>${t('人工评分（−1 至 +1）','Manual rating (−1 to +1)')}<input name="score" type="number" min="-1" max="1" step=".1" value="${esc(r.override??'')}" required></label>
    <label>${t('评分依据','Evidence note')}<textarea name="notes" required></textarea></label>
    <button class="primary">${t('保存评分','Save score')}</button></form>`}`;
  if(!dialog.open)dialog.showModal();
}
document.addEventListener('click',event=>{
  const button=event.target.closest('button');
  if(!button||!state)return;
  const data=button.dataset;
  if(data.person)openPerson(data.person);
  if(data.speech)openSpeech(data.speech);
  if(data.step&&selectedPerson){
    const list=state.member;
    openPerson(list[(list.findIndex(r=>r.id===selectedPerson)+Number(data.step)+list.length)%list.length].id);
  }
  if(data.restore){
    if (window.confirm(t('恢复所选版本并保留现有版本？','Restore this version and retain existing history?'))) {
      post('/api/restore',{id:Number(data.restore)}).then(()=>{toast(t('已恢复','Restored'));return load();})
        .catch(err=>toast(err.message));
    }
  }
  if(data.compare){
    const ix=state.statement.findIndex(s=>s.id===data.compare);
    view.compare=data.compare;view.baseline=state.statement[ix+1]?.id??state.statement[ix-1]?.id;
    render(); $('#diff')?.scrollIntoView({block:'nearest',behavior:'smooth'});
  }
});
document.addEventListener('change',event=>{
  const input=event.target;
  if(input.id==='asof'){load();return;}
  if(input.closest('#content')&&input.id){view[input.id]=input.type==='checkbox'?input.checked:input.value;render();}
});
document.addEventListener('submit',async event=>{
  const f=event.target;if(!f.id)return;
  event.preventDefault();
  const form=new FormData(f), values=Object.fromEntries(form), id=f.id;
  try{
    if(id==='scenario'){
      const rates=Object.fromEntries([...form.entries()].filter(([k,v])=>k.startsWith('rate:')&&v!=='').map(([k,v])=>[k.slice(5),Number(v)]));
      await edit('scenario',values.key,{rates,notes:values.notes});
    }
    if(id==='index-settings')await edit('config','index',{window:Number(values.window),half_life:Number(values.half_life),weighted:form.has('weighted')});
    if(id==='reference')await edit('reference',values.date,{...values,value:Number(values.value)});
    if(id==='manual-speech'){
      const member=state.member.find(m=>m.id===values.member);
      await edit('speech','manual:'+values.url,{url:values.url,title:values.title,date:values.date+':00+08:00',
        speaker:member.name,member:member.id,type:t('人工补录','Manual entry'),paragraphs:values.body.split(/\n+/).map(x=>x.trim()).filter(Boolean)});
    }
    if(id==='forecast')await edit('forecast',values.firm+'|'+values.horizon+'|'+values.date,{...values,date:values.date+':00+08:00',value:values.value===''?null:Number(values.value)});
    if(id==='market'){
      const [hike,hold,cut]=['hike','hold','cut'].map(k=>Number(values[k]));
      if([hike,hold,cut].some(n=>n<0||n>100)||Math.abs(hike+hold+cut-100)>.11)throw new Error(t('三项概率应为 0–100，合计 100%','Probabilities must be 0–100 and sum to 100%'));
      await edit('market',values.meeting+'|'+values.date,{...values,hike,hold,cut,midpoint:values.midpoint===''?null:Number(values.midpoint)});
    }
    if(id==='override'){
      await edit('config','score:'+values.target,{...values,score:Number(values.score)});
      dialog.close();
    }
    toast(t('已保存','Saved'));await load();
  }catch(err){toast(err.message);}
});
$('#close').onclick=()=>dialog.close();
$('#latest').onclick=()=>{$('#asof').value='';load();};
$('#language').onclick=()=>{en=!en;localStorage.setItem('fed-language',en?'en':'zh');render();};
$('#refresh').onclick=async()=>{
  if(publicMode)return;
  try {
    await post('/api/refresh'); state.refreshing=true;render();
    toast(t('已启动后台更新','Update started'));
    let runs=0;
    const timer=setInterval(async()=>{await load();if(!state?.refreshing||++runs>90)clearInterval(timer);},2000);
  }catch(e){toast(e.message);}
};
window.addEventListener('hashchange',()=>{render();window.scrollTo(0,0);});
window.addEventListener('resize',()=>requestAnimationFrame(drawCharts));
setInterval(()=>{if(!document.hidden&&!dialog.open&&!document.activeElement.closest('form, input, select'))load();},120000);
load();
