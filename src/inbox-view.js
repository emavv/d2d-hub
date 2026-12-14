import {inboxData,inboxBlockers,customerDraft,todayRows} from './inbox-domain.js';
import {esc,button,badge,stamp,section} from './ui.js';
export function inboxImageLink(s){
  return s.image?'<div class="inbox-attachment">'+button('inbox-image','预览截图',{arg:s.id,icon:'box'})+' <span class="mono">'+Math.ceil(s.image.size/1024)+' KB · 本地附件</span></div>':'';
}
export function departmentPanel(d,industry=true){
  const box=inboxData(d),procurement=d.id+'-P1';
  if(!d.tasks.length)return '';
  const review=box.review?'<div class="wait">客户变更待复核 · '+stamp(box.review.time)+'<div class="actions">'+button('open-source','查看变更来源',{arg:box.review.sourceId})+button('inbox-review','登记人工复核')+'</div></div>':'';
  const slots=[...d.tasks.map(t=>({id:t.id,role:t.role,owner:t.owner})),...(industry&&(box.threads[procurement]||!d.tasks.some(t=>t.role==='采购'))?[{id:procurement,role:'采购'}]:[])];
  const details=slots.map(slot=>{
    const t=box.threads[slot.id];
    return '<div class="department" tabindex="-1" id="'+esc(slot.id)+'"><div class="section-title"><h3>'+esc(slot.role)+'</h3><span class="mono">'+esc(slot.id)+'</span></div>'+
      (!t?(d.delivery?'':button('inbox-thread',slot.role==='采购'?'新增采购协查':'建立回复事项',{arg:slot.id})):
        '<p>'+badge(t.state)+' · '+esc(t.owner)+' · '+(t.required?'必需':'可选')+' · 截止 <time>'+stamp(t.due)+'</time></p>'+
        '<p class="raw">'+esc(t.text)+'</p>'+
        (t.sent.length?'<p>上次人工发出 · <time>'+stamp(t.sent.at(-1))+'</time></p>':'')+
        t.replies.map(r=>'<blockquote><span class="mono">'+stamp(r.time)+'</span> · '+esc(r.source)+'<br>'+esc(r.text)+'</blockquote>').join('')+
        (t.more?'<p>待补充 · '+esc(t.more)+'</p>':'')+(t.conclusion?'<p>确认结论 · '+esc(t.conclusion)+'</p>':'')+
        (t.publicText?'<p>'+(t.publicRevision===d.sources.length&&(t.publicPlanRevision||0)===(d.plan?.revision||0)?'人工许可对外 · ':'旧版对外许可待复核 · ')+esc(t.publicText)+'</p>':'')+
        '<div class="actions">'+button('inbox-short','编辑审阅短稿',{arg:t.id})+button('local-nudge','催办短稿',{arg:t.id})+(t.state==='已确认'&&!d.delivery?button('inbox-public','确认对外内容',{arg:t.id}):d.delivery?'':[
          t.state!=='回复待确认'?button('inbox-sent','登记已发出',{arg:t.id}):'',
          button('inbox-reply','粘贴同事回复',{arg:t.id}),
          t.state==='回复待确认'?button('inbox-more','标记待补充',{arg:t.id})+button('inbox-confirm','确认结论',{arg:t.id,primary:true}):''
        ].join(''))+'</div>')+'</div>';
  }).join('');
  return section('部门收件与回填',review+details+customerPanel(d));
}
export function customerPanel(d){
  const blockers=inboxBlockers(d);
  return '<div id="inbox-customer" tabindex="-1" class="department"><div class="section-title"><h3>客户回复</h3></div>'+
    (customerDraft(d)?button('inbox-customer','编辑客户回复草稿'):'<p class="muted">内部提示 · '+esc(blockers.join('、')||'等待人工确认允许对外的内容')+'</p>')+'</div>';
}
export function inboxToday(db){
  const rows=todayRows(db);
  return '<section class="blocked-overview"><div class="section-title"><h2>今日待办</h2><span class="mono">'+rows.length+' 条主需求</span></div>'+
    (rows.length?rows.map(({d,entries})=>'<article><div class="blocked-heading"><div><span class="mono">'+esc(d.id)+'</span><h3>'+esc(d.title)+'</h3></div></div><ul class="inbox-today">'+
      entries.map(x=>'<li>'+badge(x.label)+'<span>'+esc((x.who?x.who+' · ':'')+x.next)+' <time>'+stamp(x.time)+'</time></span>'+
        button('inbox-locate','打开',{arg:d.id+'|'+(x.customer?'inbox-customer':x.task||''),icon:'arrow'})+'</li>').join('')+'</ul></article>').join(''):'<p>没有待处理事项。</p>')+'</section>';
}