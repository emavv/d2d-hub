import {active} from './domain.js';
import {agentKinds,agentState,agentStale} from './agent-domain.js';
import {demoSystem} from './local-query-adapter.js';
import {esc,icon,stamp,button,badge} from './ui.js';
export function agentLink(d){
  return active(d)?'<div class="agent-link">'+button('agent-jump','Agent 协作 · 本地模拟',{icon:'bolt'})+'</div>':'';
}
export function agentPanel(db,d,selectedRun,industry=true){
  const state=agentState(d);
  if(!active(d)&&!state.runs.length) return '';
  return '<section id="agent-panel" class="section agent-panel" tabindex="-1"><div class="section-title"><h3>Agent 协作</h3><span class="mono">本地模拟</span></div>'+
    '<p class="muted">人工选择输入、审核建议。采纳只生成本单草稿。</p>'+
    (active(d)&&!d.delivery?'<div class="actions">'+Object.entries(agentKinds).filter(([kind])=>industry||kind==='organize').map(([kind,meta])=>button('agent-request',meta.label,{arg:kind,icon:'plus'})).join('')+'</div>':'')+
    Object.entries(state.drafts).map(([kind,draft])=>'<div class="agent-draft"><div class="section-title"><h3>'+esc(agentKinds[kind].label)+' · 已采纳草稿</h3>'+
      '<time class="mono">'+stamp(draft.updatedAt)+'</time></div><span class="mono">'+esc(draft.runId)+'</span><p class="raw">'+esc(draft.text)+'</p><div class="actions">'+
      (active(d)&&!d.delivery?button('agent-edit','编辑草稿',{arg:kind}):'')+button('agent-copy','复制草稿',{arg:kind})+'</div></div>').join('')+
    state.runs.map((run,i)=>agentRunCard(db,d,run,selectedRun?selectedRun===run.request.requestId:i===0)).join('')+
    '</section>';
}
function agentRunCard(db,d,run,expanded){
  const q=run.request;
  const result=run.result;
  const stale=agentStale(db,d,run);
  const pending=['待运行','模拟失败','待补充'].includes(run.state);
  const actionable=pending||run.state==='建议返回';
  const refLinks=q.sourceRefs.map(ref=>button('open-source',ref.sourceId+(ref.externalId?' / '+ref.externalId:''),{arg:ref.sourceId,icon:'link'})).join('');
  const payload=q.payload.confirmation||[
    q.payload.title,...(q.payload.excerpts??[]).map(x=>'['+x.sourceId+'] '+x.text),
    ...(q.payload.specs??[]).map(x=>Array.isArray(x)?x.join(' · '):x),...(q.payload.checks??[])
  ].join('\n');
  const relatedEvents=d.events.filter(e=>e.object===q.requestId);
  return '<details class="agent-run" data-agent-run="'+esc(q.requestId)+'"'+(expanded?' open':'')+'><summary><span><b>'+esc(agentKinds[q.kind].label)+'</b> <span class="mono">'+esc(q.requestId)+'</span></span>'+badge(run.state)+'</summary>'+
    '<div class="agent-run-body"><div class="agent-meta"><span>'+esc(q.role)+'</span><span class="mono">'+esc(q.taskId??q.demandId)+(q.planned?' · 拟关联，待人工分发':'')+'</span>'+
    '<span class="mono">'+run.attempts+' 次</span></div>'+
    '<details class="agent-input"'+(run.state==='待运行'?' open':'')+'><summary>最小输入预览与来源</summary><p>权限范围 · '+esc(q.scope)+'</p><p class="mono">输入版本 '+esc(q.inputVersion)+' · 有效至 '+stamp(q.expiresAt)+'</p>'+
    '<p class="raw">'+esc(payload)+'</p><div class="actions">'+refLinks+'</div></details>'+
    (run.note?'<p class="raw">本请求人工补充 · '+esc(run.note)+'</p>':'')+
    (result?.error?'<p class="wait"><span class="mono">'+esc(result.error.code)+'</span> · '+esc(result.error.message)+'</p>':'')+
    (result?.suggestion?'<div class="agent-suggestion"><h3>模拟建议</h3><p class="raw">'+esc(result.suggestion)+'</p></div>':'')+
    (result?.basis.length?'<p class="mono">依据来源 '+esc(result.basis.join(' / '))+'</p>':'')+
    (result?.gaps.length?'<p>缺项 · '+esc(result.gaps.join(' / '))+'</p>':'')+
    (run.reason?'<p>驳回原因 · '+esc(run.reason)+'</p>':'')+
    (stale&&actionable?'<p class="wait">输入已变更或请求已过期，请重新发起。</p>':'')+
    '<div class="actions">'+(active(d)&&!d.delivery&&!stale&&pending?button('agent-run',run.state==='待运行'?'运行本地模拟':'重试本地模拟',{arg:q.requestId,primary:true}):'')+
    (active(d)&&!d.delivery&&!stale&&run.state==='建议返回'?button('agent-accept','采纳到草稿',{arg:q.requestId,primary:true}):'')+
    (active(d)&&!d.delivery&&actionable?button('agent-reject','驳回请求',{arg:q.requestId}):'')+(result?.suggestion?button('agent-copy-result','复制建议',{arg:q.requestId}):'')+'</div>'+
    '<ol class="agent-events">'+relatedEvents.map(e=>'<li><time class="mono">'+stamp(e.time)+'</time><span>'+esc(e.name.replace('Agent · ',''))+' · '+esc(e.detail)+'</span></li>').join('')+'</ol></div></details>';
}