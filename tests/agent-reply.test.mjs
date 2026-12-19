import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {extract,preview} from '../Shared/agent-worker.js';

let result;
globalThis.self={postMessage:data=>{result=data;}};
await import('../Shared/render-worker.js');
test.after(()=>{delete globalThis.self;});

function render(source,agentSources=[]){
  result=null;
  self.onmessage({data:{id:42,source,agentSources}});
  assert.equal(result?.id,42);
  assert.equal(result.error,undefined);
  return result.html;
}

test('replies use the editor Markdown and math syntax without modifying the original message',()=>{
  const text=[
    '## 星图','', '**距离** $d=vt$，时间 \\(t=\\frac{d}{v}\\)。','',
    '1. *加速*','2. 匀速','', '> 观测记录','',
    '| 量 | 读数 |','| --- | ---: |','| 位置 | $x$ |','',
    '$$','x^2+y^2=1','$$','','\\[a^2+b^2=c^2\\]','',
    '~~~latex','\\sum_{i=1}^n i','~~~'
  ].join('\n');
  const reply=extract(text,'ask').reply;
  const html=render(reply);
  for(const tag of ['h2','strong','ol','em','blockquote','table','thead','tbody','math'])assert.ok(html.includes('<'+tag),tag);
  assert.equal(html.match(/class="katex"/g)?.length,6);
  assert.equal(html.match(/class="katex-display"/g)?.length,3);
  assert.equal(reply,text);
  assert.doesNotMatch(html,/math-error|block-edit|md-block/);
});

test('partial formulas can finish and invalid TeX and literal code stay readable',()=>{
  const prefix='推导 **速度** \\(v=\\frac{s}{t}';
  assert.doesNotMatch(render(preview(prefix,'review').reply),/class="katex"/);
  const full=prefix+'\\)';
  assert.match(render(preview(full,'review').reply),/class="katex"/);
  assert.match(render('$\\unknowncommand{<script>}$'),/math-error[^>]*>[^<]*&lt;script&gt;/);
  const example=render('\x60$raw$\x60\n\n~~~js\nconst y = "$x$";\n~~~');
  assert.match(example,/<code>\$raw\$<\/code>/);
  assert.match(example,/<pre><code class="language-js">/);
  assert.doesNotMatch(example,/katex/);
  const edit=extract(full+'\n<qi>{"op":"append","text":"**未渲染** $x$"}</qi>','review');
  assert.equal(edit.reply,full);
  assert.equal(edit.actions[0].text,'**未渲染** $x$');
});

test('only provider citations are actionable and reply rendering cannot mount tools or pictures',()=>{
  const source=[
    '[**来源**](https://example.org)','[别处](https://other.test/)',
    '[本地](file:///tmp/test)','[伪装](https://writer:secret@example.org/)',
    '<button data-cite="0" onclick="alert(1)">test</button>',
    '![来自图床](quinternion-image:'+'a'.repeat(64)+')',
    '![追踪像素](https://other.test/t.png)','<widget>slider</widget>',
    '~~~html\n<script>bad()</script>\n~~~',
    '~~~widget\nfoo\n~~~',
    '$\\href{https://other.test/}{x}$'
  ].join('\n\n');
  const html=render(source,['https://example.org/','https://writer:secret@example.org/']);
  assert.match(html,/<span data-cite="0"><strong>来源<\/strong><\/span>/);
  assert.equal(html.match(/<span data-cite=/g)?.length,1);
  assert.doesNotMatch(html,/<(?:script|img|a|button|widget)\b|class="html-tool"|data-picture=/);
  assert.match(html,/&lt;widget&gt;/);
  assert.match(html,/&lt;script&gt;bad\(\)&lt;\/script&gt;/);
  assert.match(html,/language-widget/);
  assert.doesNotMatch(render('[来源](https://example.org)'),/data-cite=/);
  assert.match(render('<widget>slider</widget>',null),/class="html-tool"/);
  assert.match(render('![图](quinternion-image:'+'a'.repeat(64)+')',null),/<img data-picture=/);
});

test('dense formula output is bounded per reply without changing the next request',()=>{
  const html=render('$x$ '.repeat(2500)+'最后一行');
  assert.ok(html.length<620000);
  assert.match(html,/<code>x<\/code>/);
  assert.match(html,/最后一行/);
  assert.match(render('$y$'),/class="katex"/);
});

test('panel button helper keeps icon-button modifiers free of visible label text',()=>{
  const source=readFileSync(new URL('../Shared/agent-panel.js',import.meta.url),'utf8');
  const helper=source.match(/function b\(label,icon,run,cls='icon-button'\)\{[\s\S]*?\n\}/)?.[0];
  assert.ok(helper,'expected button helper in agent-panel.js');
  const make=new Function('el','N','document',helper+'\nreturn b;')((tag,cls)=>({
    tag,className:cls,children:[],attrs:{},
    setAttribute(k,v){this.attrs[k]=v;},
    append(...nodes){this.children.push(...nodes);}
  }),{icon:name=>`<svg data-icon="${name}"></svg>`},{createTextNode:text=>text});
  const copy=make('复制回复','copy',()=>{},'icon-button agent-copy');
  assert.equal(copy.title,'复制回复');
  assert.equal(copy.attrs['aria-label'],'复制回复');
  assert.equal(copy.innerHTML,'<svg data-icon="copy"></svg>');
  assert.deepEqual(copy.children,[]);
  assert.deepEqual(make('插入正文','pen',()=>{},'button agent-insert').children,['插入正文']);
  assert.deepEqual(make('应用','check',()=>{},'button primary').children,['应用']);
  assert.deepEqual(make('重试保存','check',()=>{},'button').children,['重试保存']);
  assert.deepEqual(make('放弃',null,()=>{},'button').children,['放弃']);
  assert.deepEqual(make('额度',null,()=>{},'agent-quota').children,['额度']);
});
