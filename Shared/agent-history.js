// One source of truth for both the chat view and model history. Only the
// visible text of sent messages is eligible. Drafts, proposals, credentials,
// file contents and internal activity are never enumerated here.
const recentLimit=32000,maxRows=24;
const eligible=(r,provider)=>r&&r.provider===provider&&typeof r.message==='string'&&r.message.length>0;
const preview=(value,n)=>value.length<=n?value:value.slice(0,n-5)+' […] ';
function replyText(r){
  const reply=typeof r.reply==='string'?r.reply:'';
  if(r.state==='done')return reply;
  const label=r.state==='steered'?'Superseded by a correction':'Interrupted';
  return reply?'['+label+'; incomplete reply]\n'+reply:'';
}

export function recentMessages(records,provider,before=records.length,root=-1){
  let room=recentLimit;
  const rows=[];
  const first=root>=0&&root<before&&eligible(records[root],provider)?records[root]:null;
  let included=false;
  if(first)room-=first.message.length;
  for(let i=before-1;i>=0&&rows.length<maxRows;i--){
    const r=records[i];
    if(!eligible(r,provider))continue;
    const original=first&&i===root;
    const cost=original?0:r.message.length;
    if(cost>room)break;
    room-=cost;
    const block=[{role:'user',content:r.message}];
    const reply=replyText(r);
    const outcome=typeof r.outcome==='string'?r.outcome:'';
    const available=Math.min(room,4500);
    if((reply||outcome)&&available>=128){
      const status=preview(outcome,Math.min(1000,Math.floor(available/2)));
      const content=[preview(reply,available-status.length-1),status].filter(Boolean).join('\n');
      block.push({role:'assistant',content});room-=content.length;
    }
    rows.unshift(...block);
    if(original)included=true;
  }
  // Keep the original request of a long steering chain even when older
  // intermediate messages have moved out of the automatic context window.
  if(first&&!included)rows.unshift({role:'user',content:first.message});
  return rows;
}

export function messageLookup(text){
  if(text.length>640)return null;
  const match=/^<qi>(\{[^\r\n]*\})<\/qi>$/.exec(text.trim());
  if(!match)return null;
  let op;
  try{op=JSON.parse(match[1]);}catch{return null;}
  if(op?.op!=='find_message')return null;
  const {query='',role='either',turn=0,before=0,offset=0,across=false}=op;
  if(typeof query!=='string'||query.length>160||!['user','assistant','either'].includes(role)||
     ![turn,before,offset].every(x=>Number.isSafeInteger(x)&&x>=0)||typeof across!=='boolean'||
     offset>48000||across&&!query.trim())throw Error('agent.scope');
  return {query:query.trim(),role,turn,before,offset,across};
}

export function searchMessages(records,provider,request,end=records.length,limit=6){
  const {query='',role='either',turn=0,before=0,offset=0}=request;
  const needle=query.toLowerCase(),rows=[];
  // A turn is the stable, one-based position in the local conversation.
  // Asking for a specific turn can retrieve a long message in pages.
  const stop=Math.min(records.length,end,before?before-1:end);
  for(let i=turn?turn-1:stop-1;i>=0&&i<stop;i--){
    const r=records[i];
    if(eligible(r,provider)){
      for(const who of ['user','assistant']){
        if(role!=='either'&&role!==who)continue;
        const value=who==='user'?r.message:r.reply;
        if(!value||typeof value!=='string'||offset>=value.length)continue;
        const at=needle?value.toLowerCase().indexOf(needle,offset):offset;
        if(at<0)continue;
        const start=Math.max(offset,at-400);
        const content=value.slice(start,start+(turn?6000:1600));
        rows.push({turn:i+1,role:who,content,offset:start,length:value.length,
          status:who==='user'?'sent':r.state==='done'?'complete':'partial'});
        if(rows.length>=limit)return rows;
      }
    }
    if(turn)break;
  }
  return rows;
}

export function steeringPolicy(t,previous,retry=false){
  const mode=previous&&previous.mode==='ask'?'ask':
    t.mode==='auto'&&(retry||previous&&previous.mode!=='auto')?'review':t.mode;
  const rights={...t.rights};
  if(previous)for(const key of Object.keys(rights))rights[key]=!!rights[key]&&!!previous.policy.rights[key];
  return {mode,scope:previous?.policy.scope||t.scope,rights};
}
