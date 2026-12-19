// A row without a timeline belongs to the main calendar. Calendar definitions
// are ordinary story records, so existing backups and sync preserve empty ones.
export const isCalendar=row=>row?.type==='timeline';
export const isHoliday=row=>row?.type==='holiday';
// Numeric day keys avoid a Date and several substring allocations per row.
function dateNumber(date){
  if(typeof date!=='string'||!/^\d{4}-\d\d-\d\d$/.test(date))return 0;
  const pair=i=>(date.charCodeAt(i)-48)*10+date.charCodeAt(i+1)-48;
  const y=pair(0)*100+pair(2),m=pair(5),d=pair(8);
  if(!y||!m||m>12||!d)return 0;
  const limit=m===2?(y%4===0&&(y%100!==0||y%400===0)?29:28):(m===4||m===6||m===9||m===11)?30:31;
  return d<=limit?y*10000+m*100+d:0;
}
export const validDate=date=>dateNumber(date)!==0;
export function time(row){
  return typeof row.time==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(row.time)?row.time:'';
}
const compare=(a,b)=>a<b?-1:a>b?1:0;
const byTime=(a,b)=>compare(time(a),time(b))||Number(isHoliday(b))-Number(isHoliday(a))||compare(a.date,b.date);
const group=()=>({days:new Map(),annual:new Map(),undated:[],entries:[],years:new Set(),ordered:null,year:null});
function append(map,key,row){
  let list=map.get(key);
  if(!list){list=[];map.set(key,list);}
  list.push(row);
}
export const recurring=row=>isHoliday(row)&&row.yearly===true&&validDate(row.date);
export function occurs(row,date){
  return validDate(date)&&date>=row.date && date.slice(5)===row.date.slice(5) &&
    !(Array.isArray(row.excluded)&&row.excluded.includes(date.slice(0,4)));
}
export function displayDate(row,year){
  if(!validDate(row.date))return '';
  if(!isHoliday(row)||row.yearly!==true)return row.date;
  if(year)return year+row.date.slice(4);
  if(!Array.isArray(row.excluded)||!row.excluded.length)return row.date;
  // The first occurrence may itself have become an independent one-off.
  const skips=new Set(row.excluded);
  for(let y=+row.date.slice(0,4);y<=9999;y++){
    const key=String(y).padStart(4,'0');
    if(!skips.has(key)&&validDate(key+row.date.slice(4)))return key+row.date.slice(4);
  }
  return '';
}
export function singleOccurrence(row,date,id){
  if(!recurring(row)||!occurs(row,date))throw Error('日期无效');
  const copy=structuredClone(row);
  delete copy.yearly;
  delete copy.excluded;
  return {...copy,id,date};
}
export function excludeOccurrence(row,date){
  if(!recurring(row)||!occurs(row,date))return false;
  row.excluded=[...(Array.isArray(row.excluded)?row.excluded:[]),date.slice(0,4)];
  return true;
}

export class StoryIndex {
  constructor(rows){
    this.source=rows;
    this.size=rows.length;
    this.lookup=null;
    this.calendars=new Map([['',group()]]);
    for(const row of rows){
      if(isCalendar(row)){
        if(row.primary===true&&!this.primary)this.primary=row;
        else {const line=group();line.definition=row;this.calendars.set(row.id,line);}
      }
    }
    for(const row of rows)if(!isCalendar(row))this.addEntry(row);
    for(const line of this.calendars.values()){
      for(const bucket of line.days.values())if(Array.isArray(bucket))bucket.sort(byTime);
    }
  }
  get byId(){
    if(!this.lookup){
      this.lookup=new Map();
      for(const row of this.source)this.lookup.set(row.id,row);
    }
    return this.lookup;
  }
  addEntry(row){
    const line=this.get(row.timeline);
    const day=dateNumber(row.date);
    if(!day){line.undated.push(row);return;}
    line.entries.push(row);
    const year=Math.trunc(day/10000);
    if(year!==line.latestYear){
      line.years.add(row.date.slice(0,4));
      line.latestYear=year;
    }
    if(isHoliday(row)&&row.yearly===true){
      append(line.annual,row.date.slice(5),row);
      if(row.excluded?.length)line.hasExceptions=true;
      return;
    }
    // Most dates have just one item. Only allocate a bucket on collision.
    const prior=line.days.get(day);
    if(!prior)line.days.set(day,row);
    else if(Array.isArray(prior))prior.push(row);
    else line.days.set(day,[prior,row]);
  }
  appendEntry(row){
    if(isCalendar(row)||this.lookup?.has(row.id)||this.source.length!==this.size+1||this.source[this.size]!==row)return false;
    this.size++;
    this.lookup?.set(row.id,row);
    this.addEntry(row);
    const line=this.get(row.timeline);
    const bucket=line.days.get(dateNumber(row.date));
    if(Array.isArray(bucket))bucket.sort(byTime);
    line.ordered=line.year=line.all=null;
    return true;
  }
  lineId(row){return this.calendars.has(row?.timeline)?row.timeline:'';}
  get(id){return this.calendars.get(id)||this.calendars.get('');}
  day(id,date){
    const line=this.get(id),bucket=line.days.get(dateNumber(date));
    const fixed=!bucket?[]:Array.isArray(bucket)?bucket:[bucket];
    const rules=line.annual.get(date.slice(5));
    if(!rules)return fixed;
    const extra=rules.filter(row=>occurs(row,date));
    return extra.length?[...extra,...fixed].sort(byTime):fixed;
  }
  // The all-years list shows each rule once. Year view expands occurrences
  // for that year only, including leap days only in years that contain them.
  ordered(id,year=''){
    const line=this.get(id);
    if(!line.ordered)line.ordered=line.entries.slice().sort((a,b)=>compare(a.date,b.date)||byTime(a,b));
    if(!year){
      if(!line.hasExceptions)return line.ordered;
      if(!line.all){
        const shifted=new Map();
        for(const row of line.ordered)if(row.excluded?.length)shifted.set(row,displayDate(row));
        line.all=line.ordered.filter(r=>shifted.get(r)!=='')
          .sort((a,b)=>compare(shifted.get(a)||a.date,shifted.get(b)||b.date)||byTime(a,b));
      }
      return line.all;
    }
    if(line.year?.key===year)return line.year.rows;
    const list=line.ordered;
    function lower(bound){
      let a=0,b=list.length;
      while(a<b){const k=(a+b)>>>1;if(list[k].date<bound)a=k+1;else b=k;}
      return a;
    }
    const rows=list.slice(lower(year+'-01-01'),lower(year+'-13-01')).filter(row=>!row.yearly||!isHoliday(row)||occurs(row,row.date));
    for(const [md,rules] of line.annual){
      const date=year+'-'+md;
      for(const row of rules)if(row.date<year && occurs(row,date))rows.push(row);
    }
    if(line.annual.size)rows.sort((a,b)=>compare(a.date.slice(5),b.date.slice(5))||byTime(a,b));
    line.year={key:year,rows};
    return rows;
  }
}
