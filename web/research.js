import {esc,link,fmt,pct,day,pill,empty,metric,panel,table,select,chart,range,median,actionLabel} from './ui.js';

function seriesCard(c, s) {
  const last=s.points?.at(-1);
  return `<article class="metric"><label>${esc(c.en?s.en||s.name:s.name)}</label><strong>${fmt(last?.[1],2)} <small>${esc(s.unit)}</small></strong>
  <small>${esc(last?.[0])} · ${link(s.url,s.provider||c.t('来源','Source'))}</small>
  ${chart('series-'+s.id,[{name:s.name,points:(s.points??[]).slice(-48)}],true)}</article>`;
}
const series = (c,rows) => rows.length?`<div class="series-grid">${rows.map(x=>seriesCard(c,x)).join('')}</div>`:empty(c.t('等待数据源更新','Awaiting data'));

export function macro(c) {
  const {s,t}=c;
  const vintage=s.macro.find(m=>m.id.startsWith('vintage_'));
  const live=s.macro.find(m=>m.id==='wisburg_payroll');
  const rows=s.macro.filter(m=>!m.id.startsWith('vintage_'));
  const releases=s.release.slice().sort((a,b)=>a.id.localeCompare(b.id));
  return c.head(t('决策数据','Decision data'),t('通胀、就业和下一批经济数据发布','Inflation, employment and upcoming economic releases'),'MACRO DATA')
    +series(c,rows.length?rows:s.macro)
    + (vintage&&live?panel(t('非农就业修订对照','Payroll revisions'),table([t('所属期','Period'),vintage.label,t('最新导入版本','Latest imported vintage')],
       vintage.points.map(([d,v])=>[esc(d),fmt(v),fmt(live.points.find(p=>p[0]===d)?.[1])])),t('单位为千人。通过智堡历史时点查询取得。','Thousands of jobs. Retrieved from Wisburg at the selected vintage.')):'')
    +panel(t('美国经济数据日历','US economic calendar'),`<div class="scroll tall">${table([t('日期','Date'),t('发布','Release'),t('实际 / 前值 / 修订前值','Actual / Prior / Revised prior')],releases.map(r=>[
       `${esc(r.date)}<br><small>${esc(r.time)}</small>`,esc(r.title),r.rows.map(v=>`<div>${esc(v[0])} · ${esc(v.slice(3,6).join(' / '))}</div>`).join('')
    ]))}</div>`,t('按美国发布事件排列，明确时刻显示北京时间','Timed events are shown in Beijing time'),pill('Wisburg'));
}

export function forecast(c) {
  const {s,t}=c;
  const grouped=s.forecast.slice().sort((a,b)=>b.date.localeCompare(a.date));
  return c.head(t('投行预期','Institutional outlook'),t('记录机构会前预测和会后调整，保留原始发布时间','Track institutional calls and revisions with release times'),'EXPECTATIONS')
    +panel(t('机构预测记录','Institutional forecasts'),grouped.length?table([t('机构','Institution'),t('发布','Published'),t('预测期限','Horizon'),t('观点','Call'),t('利率中点','Midpoint'),t('出处','Evidence')],
     grouped.map(r=>[esc(r.firm),esc(r.date.slice(0,16).replace('T',' ')),esc(r.horizon),esc(r.call),pct(r.value),link(r.url,r.source||t('原文','Source'))])):
       empty(t('可从智堡研究摘要提取并在管理页录入有明确定义的预测','Add forecasts with defined horizons in Settings')),t('机构基准预测和市场隐含利率分别展示','Institutional calls and market-implied rates have independent views'))
    +panel(t('智堡研究摘要','Wisburg research notes'),s.research.slice().sort((a,b)=>b.date.localeCompare(a.date)).map(r=>`<article class="row"><div>
      <h3>${esc(r.title)}</h3><div class="news-body">${esc(r.summary)}</div><small>Wisburg · #${esc(r.id)} · ${esc(r.date.slice(0,16).replace('T',' '))}</small></div>
      ${link(r.url,'智堡')}</article>`).join('')||empty(t('暂无研究内容','No research notes')));
}

export function market(c) {
  const {s,t}=c;
  const rates=s.market.filter(x=>x.points);
  const probs=s.market.filter(x=>x.meeting).sort((a,b)=>a.meeting.localeCompare(b.meeting));
  return c.head(t('市场定价','Market pricing'),t('短端利率与会议概率','Treasury yields and meeting probabilities'),'MARKET PRICING')
    +series(c,rates)
    +panel(t('议息概率','Meeting probabilities'),probs.length?table([t('会议','Meeting'),t('加息','Hike'),t('维持','Hold'),t('降息','Cut'),t('隐含中点','Implied midpoint'),t('来源','Source')],probs.map(r=>[
      esc(r.meeting),pct(r.hike),pct(r.hold),pct(r.cut),pct(r.midpoint),link(r.url)
    ])):empty(t('可在管理页导入有来源的概率快照。','Import a sourced probability snapshot in Settings.')),
    t('CME FedWatch 来源暂使用链接与手工输入','CME FedWatch is available as a source link for manual snapshots'),
    link('https://www.cmegroup.com/markets/interest-rates/cme-fedwatch-tool','CME FedWatch'))
    +panel(t('年底政策路径','Year-end policy path'),table([t('期限','Horizon'),t('SEP 中位数','SEP median'),t('投行预测中位数','Institutional median'),t('样本数','Firms')],Object.entries(s.sep[0]?.distribution??{}).map(([year,dots])=>{
      const unique=new Map();for(const r of [...s.forecast].sort((a,b)=>a.date.localeCompare(b.date)))if(r.horizon===year&&Number.isFinite(r.value))unique.set(r.firm,r);
      const values=[...unique.values()].map(r=>({rate:r.value,count:1}));
      return [esc(year),pct(median(dots)),pct(median(values)),values.length];
    })));
}

export function replay(c) {
  const {s,t,view}=c, current=s.statement.find(x=>x.id===view.replay)||s.statement[0];
  const ix=s.statement.indexOf(current), prior=s.statement[ix+1];
  const m=s.meeting.find(x=>x.id===current?.id), sep=s.sep.find(x=>x.id===current?.id);
  const decision=Date.parse(current?.published_at??'');
  const previous=Date.parse(prior?.published_at??'');
  const before=s.forecast.filter(x=>Date.parse(x.date)<decision&&
    (x.meeting===current?.date||(!x.meeting&&Date.parse(x.date)>previous)));
  const notes=s.research.filter(x=>Date.parse(x.date)>=decision&&Date.parse(x.date)<=decision+3*86400000);
  const rates=s.market.filter(r=>r.points).map(r=>{
    const before=r.points.findLast(p=>p[0]<current?.date);
    const after=r.points.find(p=>p[0]>=current?.date && (Date.parse(p[0])-Date.parse(current.date))/86400000<=4);
    return [esc(r.name),before?esc(before[0])+' · '+pct(before[1]):'—',
      after?esc(after[0])+' · '+pct(after[1]):'—',
      before&&after?fmt((after[1]-before[1])*100,1)+' bp':'—',link(r.url)];
  });
  return c.head(t('议息复盘','Meeting review'),t('选取一次会议，看到决议、会前预期和会后研究','Review decisions, prior forecasts and follow-up research'),'MEETING REVIEW')
    +panel(t('会议','Meeting'),select('replay',s.statement.map(r=>[r.id,r.date]),current?.id,'Meeting'))
    +`<div class="metrics">${metric(t('实际决议','Decision'),actionLabel(current?.action,c.en),range(current?.range))}
    ${metric(t('上次利率区间','Prior range'),range(prior?.range),prior?.date)}
    ${metric(t('票数','Vote'),current?.votes?.join(' : ')??'—',current?.date)}
    ${metric(t('同日 SEP','Same-day SEP'),sep?t('已公布','Published'):'—',sep?.date)}</div>`
    +`<div class="split equal">${panel(t('会前机构预测','Pre-meeting calls'),before.length?table([t('机构','Firm'),t('观点','Call'),t('日期','Date')],before.map(r=>[esc(r.firm),esc(r.call),esc(day(r.date))])):empty(t('尚未录入会前预测','No prior forecasts recorded')))}
    ${panel(t('公开材料','Official materials'),[current?.url&&['声明',current.url],m?.conference&&['发布会',m.conference],m?.minutes&&['纪要',m.minutes],sep?.url&&['SEP',sep.url]].filter(Boolean).map(([label,url])=>`<div class="row">${link(url,label)}</div>`).join(''))}</div>`
    +panel(t('美债日度反应','Daily Treasury reaction'),rates.length?table([t('指标','Series'),t('会议前','Before'),t('会议日或随后首个观测','First observation after'),t('变动','Change'),t('来源','Source')],rates):empty(t('暂无日度行情','No daily prices available')),
    t('与会议日期对齐的日度观测。日内按决议与发布会拆分需补分钟行情。','Daily observations by calendar date. Intraday attribution requires minute prices.'))
    +panel(t('会后研究','Post-meeting research'),notes.length?notes.map(r=>`<div class="row"><div><strong>${esc(r.title)}</strong><small>${esc(r.summary)}</small></div><time>${day(r.date)}</time></div>`).join(''):empty(t('暂无匹配研究','No linked research')));
}

export function liquidity(c) {
  const {s,t}=c;
  const last=code=>s.liquidity.find(x=>x.id===code)?.points?.at(-1);
  const spread=(a,b)=>a&&b&&a[0]===b[0]?fmt((a[1]-b[1])*100,1)+' bp':'—';
  const a=last('SOFR'),b=last('IORB'),d=last('EFFR');
  return c.head(t('美元流动性','Dollar liquidity'),t('货币市场利率、美联储资产与准备金','Money market rates, Federal Reserve assets and reserves'),'FUNDING')
    +`<div class="metrics">${metric('SOFR − IORB',spread(a,b),t('同日观测','Matched date'))}${metric('EFFR − IORB',spread(d,b),t('同日观测','Matched date'))}
    ${metric('SOFR',pct(a?.[1]),a?.[0])}${metric('IORB',pct(b?.[1]),b?.[0])}</div>`+series(c,s.liquidity);
}

export function settings(c) {
  const {s,t}=c;
  if(s.public_mode) return c.head(t('数据来源','Data sources'),t('公开部署的数据快照及其更新状态','Published data snapshot and update status'),'PUBLIC DATA')
    +panel(t('数据更新','Data updates'),t('看板每六小时自动更新美联储及 FRED 数据。最近一次快照时间为 ','The dashboard refreshes Federal Reserve and FRED data every six hours. The latest snapshot was ')
      +String(s.generated_at??'').slice(0,19).replace('T',' '),t('公开部署仅含官方与 FRED 数据。编辑和个人推演保存在本机版。','The public deployment contains official and FRED data. Local edits stay in the local application.'));
  const field=(name,label,type='text',extra='')=>`<label>${label}<input name="${name}" type="${type}" ${extra}></label>`;
  const save=`<button class="primary" ${s.as_of?'disabled':''}>${t('保存到本地','Save locally')}</button>`;
  const form=(name,body)=>`<form id="${name}" class="form">${body}${save}</form>`;
  const number=(name,label,value='')=>field(name,label,'number',`step="any" value="${esc(value)}" required`);
  const url=field('url',t('HTTPS 来源','HTTPS source'),'url','required placeholder="https://"');
  return c.head(t('数据管理','Data settings'),t('配置评分、导入参考点和维护研究记录','Configure scoring and maintain research data'),'LOCAL ADMIN')
    +panel(t('来源状态','Source status'),table([t('来源','Source'),t('状态','Status'),t('最近检查','Last check'),t('详情','Details')],s.sync.map(r=>[
      esc(r.source),pill(r.status==='ok'?t('正常','OK'):t('需核对','Review'),r.status==='ok'?'teal':'warn'),esc(r.checked_at.slice(0,16).replace('T',' ')+' UTC'),esc(r.detail)
    ])))
    +(s.public_mode?`<div class="callout">${t('公开看板为只读视图。编辑与数据维护请使用本机版。','The public dashboard is read-only. Use the local app for edits and data maintenance.')}</div>`:'')
    +`<div class="split equal">${panel(t('鹰鸽指数参数','Index settings'),form('index-settings',
      number('window',t('回看窗口（天）','Lookback days'),s.config_index.window??90)+number('half_life',t('半衰期（天）','Half-life days'),s.config_index.half_life??30)
      +`<label class="inline"><input type="checkbox" name="weighted" ${s.config_index.weighted!==false?'checked':''}>${t('近期发言权重较高','Weight recent speakers')}</label>`))}
    ${panel(t('原站参考指数','Reference index'),form('reference',field('date',t('参考日期','Observation date'),'date','required')+number('value',t('参考值','Value'))+url))}
    ${panel(t('补录机构预期','Add an institutional call'),form('forecast',field('firm',t('机构','Institution'),'text','required')+field('date',t('发布时间（北京时间）','Published time (Beijing)'),'datetime-local','required')
      +field('horizon',t('目标期限（例 2027）','Horizon (e.g. 2027)'),'text','required')+field('call',t('预测内容','Call'),'text','required')+field('value',t('目标利率中点 %（可留空）','Target midpoint % (optional)'),'number','step="any"')+url))}
    ${panel(t('市场概率快照','Add a pricing snapshot'),form('market',field('meeting',t('会议日期','Meeting date'),'date','required')+
      field('date',t('观测日期','Observation date'),'date','required')+number('hike',t('加息概率 %','Hike probability %'))+number('hold',t('维持概率 %','Hold probability %'))+number('cut',t('降息概率 %','Cut probability %'))+
      field('midpoint',t('隐含利率中点 %（可留空）','Implied midpoint % (optional)'),'number','step="any"')+url))}
    ${panel(t('补录公开讲话','Add public remarks'),form('manual-speech',
      `<label>${t('官员','Member')}<select name="member" required>${s.member.map(m=>`<option value="${esc(m.id)}">${esc(c.name(m))}</option>`).join('')}</select></label>`
      +field('date',t('发布时间（北京时间）','Published time (Beijing)'),'datetime-local','required')
      +field('title',t('标题','Title'),'text','required')+url
      +`<label>${t('可引用的正文或摘录','Body or excerpts')}<textarea name="body" required></textarea></label>`))}
    </div>`
    +panel(t('编辑和版本记录','Edit history'),table([t('类型','Type'),t('记录','Record'),t('写入时间','Recorded UTC'),t('恢复','Restore')],(s.edits??[]).map(r=>[
      esc(r.kind),esc(r.key),esc(r.observed_at.slice(0,16).replace('T',' ')),
      `<button data-restore="${r.id}">${t('恢复此版本','Restore version')}</button>`
    ])),t('恢复操作会追加一个新版本，保留此前历史。','Restoring a version creates a new revision.'));
}
