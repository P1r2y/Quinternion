'use strict';
window.Store = (()=>{
  let db,server=false,revision=0;
  const kinds=['chapters','people','queue','story','boards','maps','trash','versions'],cached=new Map(),metaCache=new Map();
  // Large immutable sources can be compared without re-encoding them on every pin edit.
  function signature(kind,item){
    if(kind==='maps'){const {src,...rest}=item;return [src,JSON.stringify(rest)];}
    if(kind==='chapters'||kind==='versions'){const {text,...rest}=item;return [text,JSON.stringify(rest)];}
    return [JSON.stringify(item)];
  }
  const same=(a,b)=>a&&a.length===b.length&&a.every((value,i)=>value===b[i]);
  function seed(state,chapterPositions){
    cached.clear();metaCache.clear();if(!state)return;
    for(const kind of kinds){
      const records=new Map();
      state[kind].forEach((item,position)=>records.set(item.id,{
        position,rank:kind==='chapters'?chapterPositions?.[position]??position:position,
        signature:signature(kind,item)
      }));
      cached.set(kind,records);
    }
    for(const [key,value] of Object.entries(state))if(!kinds.includes(key))
      metaCache.set(key,(key==='team'||key==='cloud')?value:JSON.stringify(value));
  }
  // Logical indexes still address the chapter array. The existing integer
  // position on disk only has to sort correctly, so leave gaps for moves.
  // A nondecreasing subsequence of rank-index leaves at least one slot per
  // intervening row. Dense legacy books and exhausted gaps need no migration.
  function chapterRanks(rows,old){
    const n=rows.length,step=1048576;
    const ranks=new Array(n),prev=new Int32Array(n),ends=[];
    for(let i=0;i<n;i++){
      const rank=old.get(rows[i].id)?.rank;
      if(!Number.isSafeInteger(rank)||Math.abs(rank)>Number.MAX_SAFE_INTEGER-n*step)continue;
      let lo=0,hi=ends.length;
      while(lo<hi){
        const mid=(lo+hi)>>>1,at=ends[mid];
        if(ranks[at]-at<=rank-i)lo=mid+1;else hi=mid;
      }
      prev[i]=lo?ends[lo-1]:-1;
      ranks[i]=rank;ends[lo]=i;
    }
    let right=n;
    for(let left=ends.at(-1)??-1;;left=prev[left]){
      const gap=right-left;
      if(gap>1){
        const stride=left<0||right===n?step:Math.min(step,Math.floor((ranks[right]-ranks[left])/gap));
        const start=left>=0?ranks[left]:right===n?-step:ranks[right]-gap*step;
        for(let i=left+1;i<right;i++)ranks[i]=start+(i-left)*stride;
      }
      if(left<0)break;
      right=left;
    }
    return ranks;
  }
  async function saveNative(state,scopes){
    const all=!scopes||scopes.has('all'),patch={revision,meta:{},upserts:[],deletes:[]},next=new Map(),metaNext=new Map();
    for(const [key,value] of Object.entries(state)){
      if(kinds.includes(key))continue;
      const previous=metaCache.get(key);
      if(key==='team'||key==='cloud'){
        if(previous===value)continue;
        if(key==='cloud'&&value){
          const {base,...connection}=value;
          patch.meta.cloud=connection;
          if(previous?.base!==base){
            const old=previous?.base||{};
            patch.shadow={};
            for(const id of new Set([...Object.keys(base),...Object.keys(old)])){
              if(old[id]!==base[id])patch.shadow[id]=base[id]??null;
            }
          }
        }else patch.meta[key]=value;
        metaNext.set(key,value);
        continue;
      }
      const json=JSON.stringify(value);
      if(previous!==json){patch.meta[key]=JSON.parse(json);metaNext.set(key,json);}
    }
    const storyIds=new Set();
    if(!all&&!scopes.has('story'))for(const key of scopes)if(key.startsWith('story/'))storyIds.add(key.slice(6));
    const textIds=new Set();
    if(!all&&!scopes.has('chapters'))for(const key of scopes)if(key.startsWith('text/'))textIds.add(key.split('/')[1]);
    let one,storyOnly;
    for(const kind of kinds){
      const textOnly=kind==='chapters'&&textIds.size>0;
      const eventOnly=kind==='story'&&storyIds.size>0;
      if(!all&&!textOnly&&!eventOnly&&!scopes.has(kind)&&!(kind==='maps'&&scopes.has('pins')))continue;
      const old=cached.get(kind)||new Map(),records=new Map();
      let ranks;
      const visit=(item,position)=>{
        const sig=signature(kind,item),previous=old.get(item.id);
        const rank=ranks?ranks[position]:kind==='chapters'?previous?.rank??position:position;
        records.set(item.id,{position,rank,signature:sig});
        if(previous?.rank===rank && same(previous.signature,sig))return;
        const longText=kind==='chapters'||kind==='versions';
        const value=JSON.parse(sig[longText||kind==='maps'?1:0]);
        if(kind==='maps')value.src=sig[0];
        if(longText)value.text=sig[0];
        if(kind==='chapters' && previous && sig[0]?.length>=16384 && typeof previous.signature[0]==='string'){
          const edit=Writer.textEdit(previous.signature[0],sig[0]);
          if(edit.insert.length<sig[0].length/2 && item.id!=='__proto__'){
            (patch.chapterEdits??={})[item.id]=edit;
            delete value.text;
          }
        }
        patch.upserts.push({kind,id:item.id,position:rank,value});
      };
      const appended=eventOnly && state.story.length===old.size+1 && storyIds.has(state.story.at(-1).id) && !old.has(state.story.at(-1).id);
      if(eventOnly&&(appended||old.size===state.story.length)&&[...storyIds].every(id=>state.story[old.get(id)?.position??old.size]?.id===id)){
        for(const id of storyIds){const pos=old.get(id)?.position??old.size;visit(state.story[pos],pos);}
        storyOnly=records;
        continue;
      }
      if(textOnly&&[...textIds].every(id=>state.chapters[old.get(id)?.position]?.id===id)){
        for(const id of textIds){const index=old.get(id).position;visit(state.chapters[index],index);}
        one=records;
        continue;
      }
      if(kind==='chapters'&&(state.chapters.length!==old.size||state.chapters.some((c,i)=>old.get(c.id)?.position!==i)))
        ranks=chapterRanks(state.chapters,old);
      state[kind].forEach(visit);
      for(const id of old.keys())if(!records.has(id))patch.deletes.push({kind,id});next.set(kind,records);
    }
    // Copy only byte-equivalent rows. A locally linked map or an edit made
    // during the request must stay out of the acknowledged cloud baseline.
    for(const [key,row] of Object.entries(patch.shadow||{})){
      const [kind,id]=key.split('/');
      if(!row || !['chapters','versions'].includes(kind)||id==='@')continue;
      const local=(kind==='chapters'&&one?.get(id))||(next.get(kind)||cached.get(kind))?.get(id);
      if(local&&same(local.signature,signature(kind,row))){
        (patch.copyShadow??=[]).push(key);
        delete patch.shadow[key];
      }
    }
    const result=await desktop.save(patch);revision=result.revision;
    if(storyOnly)for(const [id,record] of storyOnly)cached.get('story').set(id,record);
    if(one)for(const [id,record] of one)cached.get('chapters').set(id,record);
    for(const [kind,records] of next)cached.set(kind,records);for(const [key,json] of metaNext)metaCache.set(key,json);
  }
  const fresh=()=>({version:1,id:N.uid(),title:'',updatedAt:Date.now(),chapters:[{id:N.uid(),title:'',text:'',summary:'',parentId:null,links:[]}],people:[],queue:[],story:[],boards:[{id:N.uid(),name:'',nodes:[],edges:[],view:{x:70,y:80,k:1}}],maps:[],stats:{},trash:[],versions:[],prefs:{theme:'light',fontSize:17,lineHeight:1.85}});
  const validate=window.validateWork;
  const open=()=>new Promise((resolve,reject)=>{const req=indexedDB.open('novel-local-v1',1);req.onupgradeneeded=()=>{req.result.createObjectStore('data')};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  const get=key=>new Promise((resolve,reject)=>{const req=db.transaction('data').objectStore('data').get(key);req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
  const put=(key,value)=>new Promise((resolve,reject)=>{const tx=db.transaction('data','readwrite');tx.objectStore('data').put(value,key);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)});
  const load=async()=>{
    if(window.desktop?.rust||window.desktop?.incremental){const obj=await desktop.load();server=true;revision=obj.revision||0;if(obj.state){validate(obj.state);seed(obj.state,obj.chapterPositions);return obj.state}seed(null);return fresh();}
    try{db=await open()}catch(e){console.warn('IndexedDB',e)}
    if(window.desktop){const obj=await desktop.load();server=true;revision=obj.revision||0;if(obj.state){validate(obj.state);if(db)await put('work',obj.state);return obj.state}return fresh()}
    const data=db&&await get('work');if(!db)throw Error('本地存储不可用');return data?validate(data):fresh();
  };
  const save=async (s,scopes)=>{
    if(window.desktop?.rust||window.desktop?.incremental)return saveNative(s,scopes);
    if(server)revision=(await desktop.save({revision,state:s})).revision;
    if(db)await put('work',s);if(!server&&!db)throw Error('保存失败');
  };
  const recover=async s=>{if(window.desktop)await desktop.recovery(s);if(db)await put('recovery',s)};
  return {fresh,validate,load,save,recover,recovery:()=>db&&get('recovery'),get disk(){return server}};
})();
