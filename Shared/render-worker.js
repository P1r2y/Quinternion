import MarkdownIt from 'markdown-it';
import katex from 'katex';

const md = new MarkdownIt({ html: false, linkify: false, breaks: true, typographer: false });
md.renderer.rules.image = (tokens, index) => {
  const token=tokens[index], alt=md.utils.escapeHtml(token.content||'图片');
  const match=/^(?:quinternion)-image:([a-f0-9]{64})$/.exec(token.attrGet('src'));
  return match ? '<img data-picture="'+match[1]+'" alt="'+alt+'" decoding="async">' : alt;
};
const tool = source => '<span class="html-tool">'+md.utils.escapeHtml(source)+'</span>';
md.inline.ruler.before('html_inline','widget',(state,silent)=>{
  const start=state.pos;
  if(!state.src.startsWith('<widget>',start))return false;
  const end=state.src.indexOf('</widget>',start+8);
  if(end<0||end+9>state.posMax)return false;
  if(!silent)state.push('widget','',0).content=state.src.slice(start+8,end);
  state.pos=end+9;
  return true;
});
md.renderer.rules.widget=(tokens,index)=>tool(tokens[index].content);
// A standalone wrapper may contain blank lines. Keep it one mapped block
// so editing the source also covers the opening and closing tags.
md.block.ruler.before('fence','quinternion_widget',(state,start,end,silent)=>{
  const at=state.bMarks[start]+state.tShift[start];
  if(!state.src.startsWith('<widget>',at))return false;
  const last=state.src.indexOf('</widget>',at+8);
  if(last<0||last+9>state.eMarks[end-1]||last-at>32776)return false;
  let line=start;
  while(line<end&&state.eMarks[line]<last+9)line++;
  if(line>=end||state.src.slice(last+9,state.eMarks[line]).trim())return false;
  if(silent)return true;
  const token=state.push('widget','',0);
  token.map=[start,line+1];token.block=true;
  token.content=state.src.slice(at+8,last);state.line=line+1;
  return true;
});
md.renderer.rules.link_open = () => '<span class="md-link">';
md.renderer.rules.link_close = () => '</span>';
function math(source, displayMode) {
  if (source.length > 16384) return '<code>' + md.utils.escapeHtml(source) + '</code>';
  try {
    return katex.renderToString(source, {
      displayMode,
      throwOnError: true,
      strict: 'ignore',
      trust: false,
      maxExpand: 500,
      maxSize: 20,
      output: 'htmlAndMathml',
    });
  } catch {
    return '<code class="math-error">' + md.utils.escapeHtml(source) + '</code>';
  }
}
md.inline.ruler.before('escape', 'formula', (state, silent) => {
  const start = state.pos,
    source = state.src;
  const left = ['$$', '\\(', '\\[', '$'].find((mark) => source.startsWith(mark, start));
  if (!left) return false;
  const right = left === '\\(' ? '\\)' : left === '\\[' ? '\\]' : left;
  const from = start + left.length;
  if (left === '$' && /\s/.test(source[from] || '')) return false;
  let to = source.indexOf(right, from);
  while (to !== -1 && source[to - 1] === '\\') to = source.indexOf(right, to + right.length);
  if (to <= from || to >= state.posMax || to - from > 16384) return false;
  if (left === '$' && (/\s/.test(source[to - 1]) || source.slice(from, to).includes('\n'))) return false;
  if (!silent) {
    const token = state.push('formula', 'math', 0);
    token.content = source.slice(from, to);
    token.block = left === '$$' || left === '\\[';
  }
  state.pos = to + right.length;
  return true;
});
md.renderer.rules.formula = (tokens, i) => math(tokens[i].content, tokens[i].block);
md.block.ruler.before(
  'fence',
  'display_math',
  (state, line, end, silent) => {
    const first = state.bMarks[line] + state.tShift[line];
    const left = state.src.slice(first, first + 2);
    if (left !== '$$' && left !== '\\[') return false;
    const right = left === '$$' ? '$$' : '\\]';
    const closing = state.src.indexOf(right, first + 2);
    if (closing < 0 || closing - first > 16384) return false;
    let last = line;
    while (last + 1 < end && state.eMarks[last] < closing + 2) last++;
    if (closing + 2 > state.eMarks[last] || state.src.slice(closing + 2, state.eMarks[last]).trim())
      return false;
    if (silent) return true;
    const token = state.push('display_math', 'math', 0);
    token.content = state.src.slice(first + 2, closing);
    token.map = [line, last + 1];
    state.line = last + 1;
    return true;
  },
  { alt: ['paragraph', 'blockquote', 'list'] }
);
md.renderer.rules.display_math = (tokens, i) => math(tokens[i].content, true);
const fence = md.renderer.rules.fence;
md.renderer.rules.fence = (tokens, i, ...rest) => {
  const {info,content}=tokens[i];
  if(/^(math|latex|tex)$/i.test(info.trim()))return math(content,true);
  if(/^(html|widget|quinternion)$/i.test(info.trim()))return tool(content);
  return fence(tokens,i,...rest);
};

// Attach offsets to top-level blocks, keeping lists, tables and fences intact.
function mapped(source,offset) {
  const env={}, tokens=md.parse(source,env), starts=[0];
  for(let i=0;i<source.length;i++)if(source[i]==='\n')starts.push(i+1);
  let html='',start=-1,range;
  function append(end) {
    if(start<0)return;
    const from=starts[range[0]], limit=starts[range[1]]??source.length;
    const to=source[limit-1]==='\n'?limit-1:limit;
    html+='<section class="md-block" data-from="'+(offset+from)+'" data-to="'+(offset+to)+'">'+
      md.renderer.render(tokens.slice(start,end),md.options,env)+
      '<button class="block-edit" type="button" aria-label="局部原文" title="局部原文">原文</button></section>';
  }
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(t.level===0 && t.map && !t.hidden && t.nesting!==-1){
      append(i);
      start=i;range=t.map;
    }
  }
  append(tokens.length);
  return start<0?md.renderer.render(tokens,md.options,env):html;
}

// Ordinary chapters are parsed as one Markdown document. For very long
// manuscripts, stream sections at paragraph boundaries outside fences.
function* sections(source) {
  if (source.length <= 128000) {
    yield source;
    return;
  }
  let start = 0,
    offset = 0,
    block = '';
  while (offset < source.length) {
    const end = source.indexOf('\n', offset);
    if (end < 0) break;
    const line = source.slice(offset, end).trim();
    if (block) {
      if (line === block || ((block==='$$'||block==='</widget>')&&line.endsWith(block))) block='';
    } else {
      const marker = /^(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker) block = marker;
      else if(line.startsWith('<widget>')&&!line.includes('</widget>'))block='</widget>';
      else if (line === '$$') block = '$$';
      else if (line === '\\[') block = '\\]';
    }
    if (!block && end - start > 6000 && (!line || end - start > 64000)) {
      yield source.slice(start, end + 1);
      start = end + 1;
    }
    offset = end + 1;
  }
  if (start < source.length) yield source.slice(start);
}
self.onmessage = ({ data }) => {
  if (typeof data === 'object' && data.id != null) {
    try {
      const html=data.inline?md.renderInline(data.source):md.render(data.source);
      self.postMessage({id:data.id,html});
    } catch { self.postMessage({id:data.id,error:true}); }
    return;
  }
  try {
    let offset=0;
    for (const source of sections(data)) {
      const html = mapped(source,offset);
      offset+=source.length;
      self.postMessage({ html, size: source.length, lines: source.split('\n').length });
    }
    self.postMessage({ done: true });
  } catch {
    self.postMessage({ error: true });
  }
};
