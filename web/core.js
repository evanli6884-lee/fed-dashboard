import {$,esc,link,fmt,pct,range,day,pill,empty,metric,panel,table,select,chart,median,actionLabel} from './ui.js';

export function committee(c) {
  const {s,t,view}=c, latest=s.statement[0], base=s.statement[1];
  const today=(s.as_of?new Date(s.as_of):new Date()).toLocaleDateString('sv-SE',{timeZone:'America/New_York'});
  const next=[...s.meeting].reverse().find(x=>x.end>today&&!x.strategy);
  const inc=latest?.range&&base?.range?Math.round((latest.range[1]-base.range[1])*100):null;
  const score=s.index.at(-1);
  const periods=s.sep.slice(0,12), picked=periods.find(x=>x.id===view.sep)||periods[0];
  const prior=periods[periods.indexOf(picked)+1];
  const years=Object.keys(picked?.distribution??{}), year=years.includes(view.year)?view.year:years[1]??years[0];
  const official=picked?.distribution[year]??[];
  const recent=prior?.distribution?.[year]??[];
  const compare=view.dotMode==='compare', scenario=view.dotMode==='scenario';
  const voterYear=Number(view.voterYear||today.slice(0,4));
  const saved=s.scenario.find(x=>x.id===picked?.id+'-'+year);
  const activeRates=[...new Set([...official.map(x=>x.rate),...(compare?recent.map(x=>x.rate):[])])].sort((a,b)=>a-b);
  const levels=activeRates.map(x=>Math.round(x*1000));
  const gap=levels.length>1?[250,125,100,50,25].find(g=>levels.every(x=>(x-levels[0])%g===0)):0;
  const slots=gap && levels.every(x=>(x-levels[0])%gap===0)? 1+(levels.at(-1)-levels[0])/gap:0;
  const systems=slots>0&&slots<=18?Array.from({length:slots},(_,i)=>(levels[0]+i*gap)/1000):activeRates;
  const projections=systems.map(rate=>[rate,official.find(x=>x.rate===rate)?.count??0,recent.find(x=>x.rate===rate)?.count??0]);
  const dots=projections.length?`<div style="--cols:${projections.length}" class="dot-chart">${projections.map(([rate,count,old])=>
    `<div class="dot-col" title="${rate}% · ${count} ${t('点','dots')}${compare?' / '+old:''}"><div class="dot-stack">${'<i class="dot"></i>'.repeat(count)}${compare?'<i class="dot alt"></i>'.repeat(old):''}</div></div>`).join('')}</div>
    <div style="--cols:${projections.length}" class="axis-labels">${projections.map(([v])=>`<span>${pct(v)}</span>`).join('')}</div>
    <div class="legend"><span><i class="dot"></i>${esc(picked?.date)} · ${t('中位数','Median')} ${pct(median(official))}</span>${compare?`<span><i class="dot alt"></i>${esc(prior?.date)} · ${t('中位数','Median')} ${pct(median(recent))}</span>`:''}</div>`:empty(t('暂无官方点阵数据','No official dots available'));
  const members=[...s.member].sort((a,b)=>Number(b.years.includes(voterYear))-Number(a.years.includes(voterYear))||a.name.localeCompare(b.name));
  const scenarioForm=`<div class="callout">${t('为官员填写有证据支撑的推演利率，空白可保留。保存的情景会显示填报人数及票委中位数。','Enter supported member estimates. Blank cells are allowed.')}</div>
    <form id="scenario" class="form"><input type="hidden" name="key" value="${esc(picked?.id+'-'+year)}">
    <div class="scroll tall">${table([t('成员','Participant'),t('票权','Vote'),t('推演利率中点 %','Estimated midpoint %')],members.map(m=>[
      esc(c.name(m)),m.years.includes(voterYear)?pill(t('票委','Voter')):'—',`<input aria-label="${esc(c.name(m))}" name="rate:${esc(m.id)}" type="number" step=".001" min="-10" max="25" value="${esc(saved?.rates?.[m.id]??'')}" placeholder="—">`
    ]))}</div><label>${t('依据和说明','Evidence and notes')}<textarea name="notes">${esc(saved?.notes??'')}</textarea></label>
    <div class="badge-list">${pill(t('已填','Filled')+' '+Object.keys(saved?.rates??{}).length+' / '+members.length)}${pill(t('票委中位数','Voter median')+' '+pct(median(members.filter(m=>m.years.includes(voterYear)&&Number.isFinite(saved?.rates?.[m.id])).map(m=>({rate:saved.rates[m.id],count:1})))),'teal')}</div>
    <button class="primary" ${s.as_of?'disabled':''}>${t('保存个人推演','Save scenario')}</button></form>`;
  const sel=`<div class="controls">
    ${select('sep',periods.map(p=>[p.id,p.date]),picked?.id,t('SEP 期数','SEP release'))}
    ${select('year',years.map(y=>[y,y]),year,t('预测期限','Horizon'))}
    ${select('dotMode',[['official',t('官方分布','Official dots')],['compare',t('两期对照','Compare releases')],['scenario',t('个人推演','Member scenarios')]],view.dotMode??'official',t('显示方式','View'))}</div>`;
  const speechRows=s.speech.slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,5);
  return c.head(t('委员会概览','Committee overview'),t('决议、点阵分布与委员动态','Decisions, projections and member activity'),'FOMC MONITOR',next?pill(t('下一次','Next')+' · '+next.end):'')
    +`<div class="metrics">${metric(t('联邦基金目标区间','Target range'),range(latest?.range),`${day(latest?.date)} · ${actionLabel(latest?.action,c.en)} ${inc?Math.abs(inc)+' bp':''}`)}
    ${metric(t('最近一次公开投票','Latest recorded vote'),latest?.votes?.join(' : ')??'—',t('赞成 / 反对','For / against'))}
    ${metric(t('下次议息会议','Next meeting'),next?.end.slice(5).replace('-',' / ')??'—',next?t('预计静默期起点','Expected blackout')+' '+next.blackout:'')}
    ${metric(t('自建鹰鸽指数','House stance index'),fmt(score?.all),score?t('发言覆盖','Speakers')+' '+score.n+'/'+s.member.length+' · '+score.date:t('等待可评分样本','Awaiting evidence'))}</div>`
    +`<div class="split">${panel(t('SEP 利率点阵','SEP rate projections'),sel+(scenario?scenarioForm:dots),t('每个点对应一名与会者的年底目标利率中点','Each dot is one participant’s projected year-end midpoint'),link(picked?.url,t('官方表格','Official table')))}
    ${panel(t('议息速览','Meeting brief'),
       latest?`<div class="row"><div><strong>${t('最新声明','Latest statement')}</strong><small>${esc(latest.date)} · ${actionLabel(latest.action,c.en)} · ${range(latest.range)}</small></div><a href="#statements">${t('对比声明','Compare')}</a></div>
       <div class="row"><div><strong>${t('异议','Dissent')}</strong><small>${latest.votes?esc(latest.votes[1]===0?t('全票通过','Unanimous'):latest.votes[1]+t(' 票反对',' against')):t('打开声明核对','See statement')}</small></div>${link(latest.url,t('原文','Source'))}</div>
       <div class="row"><div><strong>${t('会前经济日历','Economic calendar')}</strong><small>${esc(s.release.filter(x=>x.date>today||(x.date===today&&!x.title.includes('FOMC'))).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time))[0]?.title??t('等待更新','Awaiting update'))}</small></div><a href="#macro">${t('查看','Open')}</a></div>`:empty(t('暂无决议','No decisions')),
       t('以美联储公开材料为准','Based on Board releases'))}</div>`
    +`<div class="split equal">${panel(t('委员与轮值','Members and rotation'),`<div class="person-grid">${members.map(m=>c.person(m,voterYear)).join('')}</div>`,'',select('voterYear',[...new Set(members.flatMap(m=>m.years))].sort().map(x=>[x,x+' '+t('票委','voters')]),voterYear,t('轮值年份','Voting year')))}
    ${panel(t('最近公开讲话','Latest remarks'),speechRows.map(c.speechRow).join('')||empty(t('暂无讲话','No remarks')),t('理事会公开材料','Board public sources'),`<a href="#speeches">${t('全部讲话','All remarks')}</a>`)}</div>`;
}

export function statements(c) {
  const {s,t,view}=c;
  const options=s.statement.map(x=>[x.id,x.date]);
  const a=view.baseline||options[1]?.[0], b=view.compare||options[0]?.[0];
  return c.head(t('FOMC 声明','FOMC statements'),t('比较两期措辞，查看利率决议与公开投票','Compare wording across meetings and inspect policy votes'),'DECISIONS')
    +panel(t('声明对照','Statement comparison'),`<div class="controls"><label for="baseline">${t('基准','Baseline')}</label>${select('baseline',options,a,'Baseline')}
    <label for="compare">${t('对照','Compare')}</label>${select('compare',options,b,'Compare')}
    <label><input type="checkbox" id="diffOnly" ${view.diffOnly?'checked':''}> ${t('只看变化','Changes only')}</label></div><div id="diff" class="article">${empty(t('正在加载声明','Loading statements'))}</div>`)
    +panel(t('历史决议与投票','Decision and voting history'),`<div class="tall scroll">${table([t('会议','Meeting'),t('决议','Action'),t('目标区间','Target range'),t('赞成 / 反对','For / against'),t('来源','Source')],s.statement.map(x=>[
      `<button data-compare="${esc(x.id)}">${esc(x.date)}</button>`,actionLabel(x.action,c.en),range(x.range),x.votes?.join(' / ')??'—',link(x.url)
    ]))}</div>`,'',pill(s.statement.length+' '+t('份声明','statements')));
}

export function people(c) {
  const {s,t,view}=c;
  const maxYear=Math.max(...s.member.map(m=>m.roster_year),new Date().getFullYear());
  const filtered=s.member.filter(m=>
    (!view.filter||view.filter==='all'||(view.filter==='voter'&&m.years.includes(maxYear))||
    (view.filter==='board'&&m.region==='Board of Governors')||(view.filter==='regional'&&m.region!=='Board of Governors'))
    && `${m.name} ${m.zh} ${m.region}`.toLowerCase().includes((view.peopleQuery||'').toLowerCase()));
  const past=s.statement.slice(0,16);
  const recent=m=>s.speech.filter(x=>x.member===m.id).sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(view.sort==='speech')filtered.sort((a,b)=>(recent(b)?.date??'').localeCompare(recent(a)?.date??''));
  else filtered.sort((a,b)=>a.name.localeCompare(b.name));
  return c.head(t('官员档案','Member directory'),t('按票权、机构与最近发言追踪委员','Review voting rotation, districts and recent remarks'),'MEMBERS')
    +panel(t('委员会名册','Committee roster'),`<div class="controls"><input id="peopleQuery" type="search" placeholder="${t('搜索姓名或联储','Find a member')}" value="${esc(view.peopleQuery??'')}">
    ${select('filter',[['all',t('全部','All')],['voter',t('本年票委','Voters')],['board',t('理事会','Board')],['regional',t('地区联储','Banks')]],view.filter??'all','Role')}
    ${select('sort',[['name',t('按姓名','By name')],['speech',t('最近发言','By latest remarks')]],view.sort??'name','Sort')}</div>`
    +table([t('官员','Member'),t('联储 / 职位','District / Role'),t('票权年份','Voting years'),t('明确异议','Dissents listed'),t('最新讲话','Latest remarks')],
      filtered.map(m=>[c.person(m,maxYear),esc(m.region)+(m.role?' · '+esc(m.role):''),m.years.map(y=>pill(y)).join(' '),
        past.filter(r=>r.dissent.some(p=>new RegExp('\\b'+m.id+'\\b','i').test(p))).length, recent(m)?link(recent(m).url,day(recent(m).date)):'—'])),'',pill(filtered.length+' '+t('人','members')));
}

export function speeches(c) {
  const {s,t,view}=c;
  const sorted=s.speech.slice().sort((a,b)=>b.date.localeCompare(a.date));
  const list=sorted.filter(x=>(!view.speaker||view.speaker==='all'||x.member===view.speaker)&&
    (!view.topic||view.topic==='all'||x.evidence.some(e=>e.topics.includes(view.topic)))&&
    (!view.speechCycle||view.speechCycle==='all'||(day(x.date)>view.speechCycle&&day(x.date)<=(s.statement[s.statement.findIndex(a=>a.date===view.speechCycle)-1]?.date??'9999'))));
  return c.head(t('官员讲话','Official remarks'),t('会间发言时间线、逐人筛选与议题证据','Intermeeting timeline with speaker and topic evidence'),'COMMUNICATIONS')
    +panel(t('讲话时间线','Remarks timeline'),`<div class="controls">
    ${select('speaker',[['all',t('所有官员','All speakers')],...s.member.map(m=>[m.id,c.name(m)])],view.speaker??'all','Speaker')}
    ${select('topic',[['all',t('所有议题','All topics')],...['通胀','就业','政策','增长','流动性'].map(x=>[x,c.topic(x)])],view.topic??'all','Topic')}
    ${select('speechCycle',[['all',t('所有会间周期','All meeting cycles')],...s.statement.slice(0,8).map(x=>[x.date,x.date+' '+t('会后','since')])],view.speechCycle??'all','Cycle')}</div>
    ${list.length?list.slice(0,80).map(c.speechRow).join(''):empty(t('这一组筛选没有找到讲话','No remarks match the filters'))}`,'',pill(list.length+' '+t('条','items')))
    +panel(t('官员观点对照','Compare member views'),table([t('成员','Member'),t('最新可用证据','Latest evidence'),t('此前可用证据','Previous evidence')],s.member.map(m=>{
      const hits=list.filter(r=>r.member===m.id&&r.evidence.some(e=>!view.topic||view.topic==='all'||e.topics.includes(view.topic))).slice(0,2);
      const cell=r=>r?`<small>${link(r.url,day(r.date))}</small><div class="quote">${esc(r.evidence.find(e=>!view.topic||view.topic==='all'||e.topics.includes(view.topic))?.quote??'')}</div>`:'—';
      return [esc(c.name(m)),cell(hits[0]),cell(hits[1])];
    })));
}

export function indexView(c) {
  const {s,t}=c, last=s.index.at(-1), ref=s.reference.slice().sort((a,b)=>a.date.localeCompare(b.date));
  const h=[{name:t('全体官员','All members'),points:s.index.map(x=>[x.date,x.all])},
    {name:t('票委','Voters'),color:'#19877a',points:s.index.map(x=>[x.date,x.voter])}];
  return c.head(t('鹰鸽指数','Hawk–dove index'),t('按有记录的政策表述评分，附覆盖率与分歧度','Scores based on policy language, with coverage and dispersion'),'STANCE')
    +`<div class="metrics">${metric(t('全体成员','All members'),fmt(last?.all),last?.date)}
    ${metric(t('票委','Voters'),fmt(last?.voter),t('纳入票委','Scored voters')+' '+(last?.voter_n??0))}
    ${metric(t('分歧度','Dispersion'),fmt(last?.dispersion),t('委员分值标准差','Member score dispersion'))}
    ${metric(t('样本覆盖','Speaker coverage'),(last?.n??0)+' / '+s.member.length,t('仅已评分成员','Scored speakers'))}</div>`
    +`<div class="split equal">${panel(t('自建序列','House series'),last?chart('index-chart',h)+`<div class="legend">${pill(h[0].name)}${pill(h[1].name,'teal')}</div>`:empty(t('等待评分样本','Awaiting scored remarks')),t('区间 −1 到 +1。正值偏鹰，负值偏鸽。','Range −1 to +1. Positive is hawkish.'))}
    ${panel(t('原站参考序列','External reference'),ref.length?chart('reference-chart',[{name:'Macro Margin',color:'#997020',points:ref.map(r=>[r.date,r.value])}])+
       ref.slice(-5).reverse().map(r=>`<div class="row">${esc(r.date)} · ${fmt(r.value)} ${link(r.url)}</div>`).join(''):empty(t('有可持续获取的参考数据后可在管理页导入','Import reference data in Settings when available')),t('参考序列沿用来源的单位和尺度','Source units and scale are preserved'))}</div>`
    +panel(t('通胀与就业风险措辞','Inflation and employment risk language'),
      s.risks?.length?chart('risk-chart',[
        {name:t('通胀上行','Inflation upside'),color:'#997020',points:s.risks.map(r=>[r.month,r.inflation])},
        {name:t('就业下行','Employment downside'),color:'#14776a',points:s.risks.map(r=>[r.month,r.employment])}])
        +`<div class="legend">${pill(t('通胀上行','Inflation upside'),'warn')}${pill(t('就业下行','Employment downside'),'teal')}</div>`
        +table([t('月份','Month'),t('有讲话记录','Speakers observed'),t('通胀上行','Inflation upside'),t('就业下行','Employment downside')],
          s.risks.slice(-6).reverse().map(r=>[esc(r.month),r.observed,r.inflation,r.employment]))
        :empty(t('等待可分组的讲话样本','Awaiting speaker samples')),
      t('按原文中明确的风险措辞计数。同一官员在同月同类风险只计一次。','Explicit risk phrases, counted once per speaker, month and topic.'))
    +panel(t('计分依据','Scoring evidence'),s.speech.filter(x=>x.override!==undefined||x.evidence.some(e=>e.score!==null)).sort((a,b)=>b.date.localeCompare(a.date)).map(c.speechRow).join('')
    ||empty(t('暂无明确政策方向的表述','No directional policy statements yet')),
    t('规则匹配仅作为初版。可在管理页修订分值和时间参数。','Initial rules can be reviewed and adjusted in Settings.'));
}

export function minutesView(c) {
  const {s,t,view}=c, current=s.minutes.find(x=>x.id===view.minutes)||s.minutes[0];
  return c.head(t('会议纪要拆解','Minutes analysis'),t('按议题筛选带人数措辞的原文','Explore the original language by topic and quantifier'),'MEETING MINUTES')
    +panel(t('选取会议','Select meeting'),`<div class="controls">${select('minutes',s.minutes.map(x=>[x.id,x.date]),current?.id,'Meeting')}
    ${select('minutesTopic',[['all',t('所有议题','All topics')],...['通胀','就业','政策','增长','流动性'].map(x=>[x,c.topic(x)])],view.minutesTopic??'all','Topic')}</div>
    <div id="minutes-results">${empty(t('正在读取纪要','Loading minutes'))}</div>`,
    current?.published?t('公布日期','Released')+' '+current.published:'',link(current?.url,t('官方纪要','Official minutes')));
}
