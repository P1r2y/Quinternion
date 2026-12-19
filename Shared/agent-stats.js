// The provider owns token counts. Cached and reasoning tokens are subsets,
// not additional charges to add to the total.
const valid=n=>Number.isSafeInteger(n)&&n>=0;
export function readUsage(usage){
  if(!usage||typeof usage!=='object')return null;
  const input=usage.input_tokens??usage.prompt_tokens;
  const output=usage.output_tokens??usage.completion_tokens;
  const total=usage.total_tokens??(valid(input)&&valid(output)?input+output:null);
  const cache=(usage.input_tokens_details??usage.prompt_tokens_details)?.cached_tokens;
  const reasoning=(usage.output_tokens_details??usage.completion_tokens_details)?.reasoning_tokens;
  const result={};
  for(const [k,v] of Object.entries({input,output,total,cache,reasoning}))if(valid(v))result[k]=v;
  return Object.keys(result).length?result:null;
}
export function addUsage(a,b){
  const result={};
  for(const key of ['input','output','total','cache','reasoning']){
    if(valid(a?.[key])||valid(b?.[key]))result[key]=(a?.[key]||0)+(b?.[key]||0);
  }
  return result;
}
const storageKey='quinternion-agent.metrics.v1';
const counters=['sent','done','failed','cancelled','steered','web','calls','changes','undo','added','removed','received','duration','first','samples','rateTokens','rateMs'];
const blank=()=>({sum:{},models:[]});
const day=()=>{const d=new Date();return [d.getFullYear(),d.getMonth()+1,d.getDate()].join('-');};
let session=blank(),memory;
function checked(bucket){
  if(!Array.isArray(bucket?.models)||typeof bucket?.sum!=='object'||!bucket.sum)return blank();
  return {sum:bucket.sum,models:bucket.models.filter(x=>x&&typeof x.model==='string'&&x.model.length<=150).slice(0,48)};
}
function stored(){
  if(!memory){
    let data;
    try{data=JSON.parse(localStorage.getItem(storageKey));}catch{}
    memory={all:checked(data?.all),today:checked(data?.today),day:data?.day};
  }
  const date=day();
  if(memory.day!==date){memory.day=date;memory.today=blank();}
  return memory;
}
function append(row,delta){
  for(const k of counters)if(valid(delta[k]))row[k]=(valid(row[k])?row[k]:0)+delta[k];
  if(delta.usage)row.usage=addUsage(row.usage,delta.usage);
  if(delta.lastModel){row.lastModel=delta.lastModel;row.context=delta.context??null;}
}
export function record(model,delta){
  const state=stored();
  for(const bucket of [state.all,state.today,session]){
    append(bucket.sum,delta);
    const idx=bucket.models.findIndex(x=>x.model===model);
    const row=idx<0?{model}:bucket.models.splice(idx,1)[0];
    append(row,delta);
    bucket.models.unshift(row);
    if(bucket.models.length>48)bucket.models.length=48;
  }
  try{localStorage.setItem(storageKey,JSON.stringify(state));globalThis.UserSettings?.changed(true);}catch{}
  if(typeof document!=='undefined')document.getElementById('agent-stats')?.dispatchEvent(new Event('agent-update'));
}
export function report(period='all',model=''){
  const bucket=period==='session'?session:period==='today'?stored().today:stored().all;
  const row=model?bucket.models.find(x=>x.model===model)||{}:bucket.sum;
  return {models:bucket.models.map(x=>x.model),row};
}
export function resetStats(){
  localStorage.removeItem(storageKey);globalThis.UserSettings?.changed(true,true);session=blank();memory=null;
}
export function throughput(usage,duration,first){
  const visible=Math.max(0,(usage?.output||0)-(usage?.reasoning||0));
  if(!visible||!valid(duration)||!duration)return {tokens:0,ms:0};
  const streaming=first>0&&duration-first>=100;
  return {tokens:visible,ms:streaming?duration-first:duration,streaming};
}
export function completion(job,state){
  const now=performance.now();
  const done=state==='done';
  const duration=Math.max(1,Math.round(now-job.started));
  const first=job.first?Math.max(1,Math.round(job.first-job.started)):0;
  const usage=job.usage;
  const last=job.lastUsage;
  const elapsed=job.lastStarted?Math.max(1,Math.round(now-job.lastStarted)):duration;
  const lead=job.lastFirst?Math.max(1,Math.round(job.lastFirst-job.lastStarted)):0;
  const rate=throughput(last,elapsed,lead);
  record(job.model,{sent:1,[state]:1,web:job.web?1:0,calls:job.calls,received:usage?1:0,usage,
    ...(done?{lastModel:job.model,context:last?.total,duration,first,samples:first?1:0,rateMs:rate.ms,rateTokens:rate.tokens}:{})});
  return {model:job.model,usage,duration,first,rate,context:last?.total,fast:job.fast,effort:job.effort,web:job.web};
}
