import {stats,duration} from './domain.js';
import {title,button,icon,esc} from './ui.js';
import {localToday} from './local-view.js';
export function overview(db,view={}) {
  const s=stats(db);
  const link=(label,n,route)=>button('jump',label+' '+n,{arg:route,icon:'arrow'});
  const steps=[
    ['汇集需求','inbox','补充消息散在多个收件处。','保留原话与来源，旧编号和渠道消息号均可查到主需求。',
      link('有效主需求',s.valid.length,'track:all')+link('收集待办',s.collecting.length,'collect:')],
    ['拆解协同','grid','反复转述同一规格，逐人追问进度。','自己处理或按需分工，记录等待对象、原因和执行结论。',
      link('受阻需求',s.blocked.length,'collab:blocked')],
    ['贯通交付','box','记录了处理结果，却不清楚是否完成验收。','核对必需事项和交接凭据，人工验收。',
      link('待交付',s.ready.length,'track:ready')+link('已交付',s.delivered.length,'track:delivered')]
  ];
  return title('总览','看当前要处理、在等待和需要确认的事项。')+'<div class="overview">'+
    localToday(db,view.today,Date.now(),view.bucket)+'<details class="overview-explainer"><summary>按需查看流程说明与阻塞概况</summary><section aria-label="业务过程与痛点对比"><ol class="process">'+steps.map(([name,glyph,pain,copy,links],i)=>'<li><div class="step-heading"><span class="step-icon">'+icon(glyph)+'</span><h2>'+name+'</h2>'+(i<2?'<span class="flow-arrow">'+icon('arrow')+'</span>':'')+'</div>'+
      '<p class="process-pain"><span>原有痛点</span>'+pain+'</p><p class="process-response"><span>中枢处理</span>'+copy+'</p><div class="actions">'+links+'</div></li>').join('')+'</ol></section>'+
    '<section class="blocked-overview"><div class="section-title"><h2>当前阻塞</h2><span class="mono">'+s.blocked.length+' 条受阻需求 · '+s.blockedTasks+' 项任务</span></div>'+
    (s.blocked.length?s.blocked.map(d=>'<article><div class="blocked-heading"><div><span class="mono">'+esc(d.id)+'</span><h3>'+esc(d.title)+'</h3></div>'+button('open-collab','打开协同',{arg:d.id,icon:'arrow'})+'</div><ul>'+
      d.tasks.filter(t=>t.state==='阻塞').map(t=>'<li><b>'+esc(t.role)+'</b><span>等待 '+esc(t.wait)+' · '+esc(t.reason)+'</span><time data-since="'+esc(t.since)+'">'+duration(t.since)+'</time></li>').join('')+'</ul></article>').join(''):'<p>当前没有阻塞任务。</p>')+'</section></details></div>';
}