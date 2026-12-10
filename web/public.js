import {diff as textDiff, analyze, index} from './text.js';

let snapshotPromise;
const allowed=new Set(['meeting','statement','sep','member','speech','minutes','macro','market','liquidity']);
const fredOnly=new Set(['macro','market','liquidity']);

async function snapshot(){
  snapshotPromise ??=fetch('./dashboard-data.json',{cache:'no-store'}).then(r=>{
    if(!r.ok)throw new Error('Public data snapshot is not available');
    return r.json();
  });
  return snapshotPromise;
}
function materialize(data,asOf){
  const limit=asOf?Date.parse(asOf):Infinity, latest=new Map();
  for(const row of data.revisions){
    if(!allowed.has(row.kind)||Date.parse(row.available_at)>limit)continue;
    if(fredOnly.has(row.kind)&&row.payload.provider!=='FRED')continue;
    latest.set(row.kind+'\0'+row.key,row);
  }
  const state={};for(const kind of allowed)state[kind]=[];
  for(const row of latest.values()){
    state[row.kind].push({...row.payload,id:row.key,available_at:row.available_at,observed_at:row.observed_at});
  }
  for(const rows of Object.values(state))rows.sort((a,b)=>(b.date??b.end??b.id??'').localeCompare(a.date??a.end??a.id??''));
  state.statement=state.statement.map(r=>({...r,published_at:new Date(r.date+'T14:00:00-05:00').toISOString()}));
  state.sync=[{source:'Federal Reserve',status:'ok',checked_at:data.generated_at,detail:'Public FOMC sources'} ,
    {source:'FRED',status:'ok',checked_at:data.generated_at,detail:'Public FRED series'}];
  state.as_of=asOf;state.token='';state.refreshing=false;state.public_mode=true;state.generated_at=data.generated_at;
  state.scenario=[];state.forecast=[];state.release=[];state.research=[];state.reference=[];state.config=[];
  state.speech=state.speech.filter(r=>r.date?.slice(0,4)>='2000').map(r=>({...r,evidence:analyze(r)}));
  state.index=index(state.speech,state.member);
  state.config_index={window:90,half_life:30,weighted:true};
  state.risks=[];state.edits=[];
  return state;
}
export async function publicState(asOf){return materialize(await snapshot(),asOf)}
export async function publicDiff(a,b,asOf){
  const state=await publicState(asOf);
  const left=state.statement.find(x=>x.id===a),right=state.statement.find(x=>x.id===b);
  if(!left||!right)throw new Error('Statement is not in the public snapshot');
  return textDiff(left.paragraphs,right.paragraphs);
}
export async function publicMinutes(id,asOf){
  const state=await publicState(asOf);
  const row=state.minutes.find(x=>x.id===id);
  return row?analyze(row,true):[];
}
