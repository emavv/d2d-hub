import {active,channels,devices,status,command,duration} from './domain.js';
import {repository} from './repository.js';
import {seed} from './seed.js';
import {inbound,syncResult} from './adapters.js';
import {esc,icon,button,field,select,option} from './ui.js';
import {overview} from './overview.js';
import {collection} from './collection.js';
import {collaboration} from './collaboration.js';
import {tracking} from './tracking.js';
import {agentKinds,agentState,transactAgent} from './agent-domain.js';
import {simulateAgent} from './agent-adapter.js';
import {demoSystem,demoQueries,queryLocalDemo} from './local-query-adapter.js';
import {agentPanel} from './agent-view.js';
import {localWorkspaces} from './local-workspaces.js';
import {handleLocal} from './local-ui.js';
import {localPlan} from './local-domain.js';
import {bindQuickInbox,hasQuickRisk} from './quick-inbox.js';
import {localToday} from './local-view.js';
import {desktopStorage,isDesktop,confirmDeskPage} from './desktop-client.js';
let desktopStartupError='';
try{desktopStorage();}catch(error){desktopStartupError=error.message;}
const workspaces=desktopStartupError?null:localWorkspaces();
let repo=workspaces?.get();
const blankFilters=()=>({query:'',channel:'',device:'',state:''});
const view={page:'collect',id:undefined,filters:blankFilters(),mobile:false,pin:false,scope:'',trackQuery:''};
const main=document.querySelector('#main');
const modal=document.querySelector('#modal');
const notice=document.querySelector('#notice');
const names={overview:'总览',collect:'需求收集',collab:'拆解协同',track:'交付追踪'};
let modalAction, returnFocus;
function render(){
  view.workspace=workspaces.current;
  const top=document.querySelector('#top');
  if(!top.innerHTML) top.innerHTML='<div class="brand">'+icon('logo')+'<div><b>D2D HUB</b><span>需求流转与交付中枢</span></div></div><nav aria-label="主导航">'+Object.entries(names).map(([key,name],i)=>'<button type="button" data-action="nav" data-arg="'+key+'"><span class="mono">0'+i+'</span>'+name+'</button>').join('')+'</nav><span class="local"><i></i>本地演练</span>';
  top.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-current',b.dataset.arg===view.page?'page':'false'));
  if(view.page==='overview') main.innerHTML=overview(repo.value,view);
  else {
    const y=main.querySelector('.queue')?.scrollTop;
    const renderPage={collect:collection,collab:collaboration,track:tracking}[view.page];
    let result=renderPage(repo.value,view);
    if(view.mobile&&(!result.id||!view.pin&&result.id!==view.id)){
      view.mobile=false;
      result=renderPage(repo.value,view);
    }
    view.id=result.id;
    main.innerHTML=result.html;
    if(y&&main.querySelector('.queue'))main.querySelector('.queue').scrollTop=y;
  }
  if(repo.corrupt) main.insertAdjacentHTML('afterbegin','<div class="recovery-bar warning" role="alert">'+esc(repo.warning)+' <div class="actions">'+button('raw-backup','导出原始数据')+button('local-restore','从备份恢复')+button('local-space','切换工作区')+'</div></div>');
  const workspaceId=workspaces.current,captured=repo;
  const form=main.querySelector('#quick-inbox');
  bindQuickInbox(main,workspaceId,captured,(data,clear)=>{
    if(repo!==captured||view.page!=='collect'||!form.isConnected)throw Error('工作区或页面已切换，草稿仍留在原工作区');
    commit('create',data);
    if(repo.saveState!=='error')clear();
    view.pin=true;view.mobile=true;view.filters=blankFilters();render();window.scrollTo(0,0);
    announce(repo.warning||'已收下 · 下一步可以自己办理或分工');
  });
  renderPersistence();
  if(view.page==='collect')confirmDeskPage(main,workspaceId,repo);
}
function renderPersistence(){
  document.querySelector('#top .local').innerHTML=button('local-space',workspaces.choices().find(([id])=>id===workspaces.current)?.[1]||'工作区')+'<span class="save" data-save="'+repo.saveState+'"><i></i>'+esc(repo.saveState==='ready'?(['sample','event'].includes(workspaces.current)?'独立示例':'本地保存'):repo.saveLabel)+'</span>';
  document.querySelector('#foot').innerHTML='<div><span class="mono">D2D HUB / 1.0</span><span>'+(isDesktop()?'本机 D2D 数据库':'数据保存在当前浏览器')+' · 北京时间</span></div><div class="actions">'+button('backup','导出备份',{icon:'down'})+button('local-restore','恢复备份')+button('local-template','管理模板')+'</div>'+(repo.warning&&!repo.corrupt?'<div class="warning" role="alert">'+esc(repo.warning)+'</div>':'');
}
function announce(message){notice.textContent=message; notice.hidden=!message;}
function route(page,{id,scope='',detail=false,filter,exact=Boolean(id)}={}){
  view.page=page; view.id=id; view.scope=scope; view.mobile=detail; view.pin=exact; view.trackQuery='';
  if(filter) view.filters=filter;
  render();
  main.focus({preventScroll:true});
  window.scrollTo(0,0);
}
function commit(action,data){
  if(repo.corrupt) throw new Error('请先恢复数据或确认重置');
  const result=command(repo.value,action,data);
  repo.save(result.db);
  view.id=result.id;
}
function transition(action,data){
  commit(action,data);
  view.pin=true;
  if(action==='create'){view.filters=blankFilters();view.mobile=true;window.scrollTo(0,0);}
  render();
  if(action==='merge') {
    if(view.mobile) window.scrollTo(0,0);
    announce('已归并并打开主需求 '+view.id);
  } else announce(repo.saveState==='error'?'当前操作仅保存在此页面，请导出备份':'操作已记录');
  if(!modal.open) (main.querySelector('.detail-primary button')||main).focus({preventScroll:true});
}
function agentChange(action,data){
  if(repo.corrupt) throw new Error('请先恢复数据或确认重置');
  if(data.id!==view.id) throw new Error('当前需求已切换，请重新操作');
  const result=transactAgent(repo.value,action,data);
  repo.save(result.db);
  view.agentRun=result.runId;
  const demand=repo.value.demands.find(x=>x.id===data.id);
  const panel=document.querySelector('#agent-panel');
  if(panel) panel.outerHTML=agentPanel(repo.value,demand,result.runId);
  if(modal.open) returnFocus=main.querySelector('[data-agent-run="'+CSS.escape(result.runId)+'"] summary')||main.querySelector('#agent-panel');
  renderPersistence();
  announce(repo.saveState==='error'?'Agent 操作仅保存在此页面，请导出备份':'本地模拟记录已保存');
  return result.runId;
}
async function copyAgent(text){
  if(!text) throw new Error('没有可复制的内容');
  try {await navigator.clipboard.writeText(text);announce('已复制到剪贴板');}
  catch {ask('复制本地建议',field('copy','可复制文本',{multi:true,value:text}),()=>{},'关闭');modal.querySelector('textarea').select();}
}
function inboxContext(){
  const id=view.id;
  const captured=repo;
  return {dbChoice:workspaces.current,downloadData,restoreTo:(raw,name)=>{repo=workspaces.addRestored(raw,name||'恢复工作区');route('collect',{filter:blankFilters()});},
    saveLocal:(next,selected)=>{
      if(repo!==captured||repo.corrupt)throw Error('工作区已切换或需要恢复');
      repo.save(next);view.id=selected;view.pin=Boolean(selected);view.mobile=Boolean(selected);render();
      announce(repo.warning||'本地记录已保存');
    },id,d:repo.value.demands.find(x=>x.id===id),repo,ask,modal,route,announce,copyAgent,
    create:data=>{if(repo!==captured||view.id!==id)throw Error('当前单已切换');transition('create',data);},
    saveInbox:(action,data)=>{
      if(repo.corrupt)throw Error('请先恢复数据或确认重置');
      if(repo!==captured||view.id!==id)throw Error('当前单或工作区已切换，请重新操作');
      repo.save(inboxCommand(repo.value,action,{...data,id}));
      view.pin=true;render();
      if(data.taskId) returnFocus=document.getElementById(data.taskId)||returnFocus;
      announce('本地记录已保存');
    }};
}
document.addEventListener('paste',event=>{
  if(event.defaultPrevented||view.page!=='collect'||modal.open||event.target.closest?.('input,textarea,[contenteditable]'))return;
  const image=pasteInboxImage(event),text=event.clipboardData?.getData('text/plain')?.trim().slice(0,4000);
  if(image||text){
    event.preventDefault();
    const quick=main.querySelector('#quick-inbox');
    if(quick&&!main.querySelector('.workspace.show-detail .back button')?.checkVisibility()){
      const panel=quick.closest('details');if(panel)panel.open=true;
      quick.dispatchEvent(new CustomEvent('quick-paste',{detail:{image,value:text}}));
      quick.querySelector('textarea').focus();
    }else openInboxCapture(inboxContext(),false,{image,text});
  }
});
function ask(label,content,callback,submit='确认'){
  modalAction=callback;
  returnFocus=document.activeElement;
  modal.innerHTML='<form><div class="modal-head"><h2 id="modal-heading">'+label+'</h2>'+button('cancel','关闭',{icon:'close'})+'</div>'+content+'<p class="form-error" role="alert"></p><div class="actions modal-actions">'+button('cancel','取消')+'<button class="primary">'+submit+'</button></div></form>';
  modal.setAttribute('aria-labelledby','modal-heading');
  modal.showModal();
}
modal.addEventListener('cancel',e=>{if(modal.dataset.saving)e.preventDefault();});
modal.addEventListener('close',()=>{if(returnFocus?.isConnected) returnFocus.focus(); else main.focus({preventScroll:true});});
modal.addEventListener('submit',async e=>{
  e.preventDefault();
  const submit=e.target.querySelector('button.primary');
  submit.disabled=true;modal.dataset.saving='true';
  try { await modalAction(Object.fromEntries(new FormData(e.target))); modal.close(); }
  catch(error){modal.querySelector('.form-error').textContent=error.message;}
  finally {submit.disabled=false;delete modal.dataset.saving;}
});
main.addEventListener('submit',e=>{
  if(!e.target.dataset.command)return;
  e.preventDefault();
  try {transition(e.target.dataset.command,{...Object.fromEntries(new FormData(e.target)),id:view.id});main.focus();}
  catch(error){announce(error.message);}
});
function filterInput(e){
  const {name,value}=e.target;
  if(name==='localScope'){view.today=value;render();main.querySelector('[name=localScope]')?.focus();return;}
  if(!['query','trackQuery','channel','device','state','scope'].includes(name)) return;
  const start=e.target.selectionStart;
  view.pin=false;
  if(name==='scope'||name==='trackQuery') view[name]=value;
  else view.filters[name]=value;
  render();
  const replacement=main.querySelector('[name="'+name+'"]');
  replacement.focus();
  if(typeof start==='number') replacement.setSelectionRange(start,start);
}
main.addEventListener('input',e=>{if(!e.isComposing && e.target.matches('input[name="query"], input[name="trackQuery"]'))filterInput(e);});
main.addEventListener('compositionend',filterInput);
main.addEventListener('change',e=>{if(e.target.matches('select'))filterInput(e);});
document.addEventListener('click',async e=>{
  if(!repo)return;
  const control=e.target.closest('button[data-action]');
  if(!control) return;
  const {action,arg}=control.dataset;
  const id=view.id;
  const d=repo.value.demands.find(x=>x.id===id);
  const run=(name,data={})=>transition(name,{id,...data});
  const ctx=inboxContext();
  announce('');
  try {
    if(action==='local-space'||action==='quick-examples'){
      ask('切换本地工作区','<label>工作区<select name="workspace">'+workspaces.choices().map(([key,label])=>option(key,label,action==='quick-examples'?'sample':workspaces.current)).join('')+'</select></label>',data=>{
        repo=workspaces.switchTo(data.workspace);view.agentRun=undefined;route('collect',{filter:blankFilters()});
      },'切换工作区');return;
    }
    if(action==='local-bucket'){view.bucket=view.bucket===arg?'':arg;render();main.querySelector('[data-action="local-bucket"][data-arg="'+CSS.escape(arg)+'"]')?.focus();return;}
    if(action.startsWith('local-')&&await handleLocal(action,arg,ctx))return;
    if(action.startsWith('inbox-')&&await handleInbox(action,arg,ctx))return;
    switch(action){
      case 'agent-jump': {
        const panel=document.querySelector('#agent-panel');
        panel.scrollIntoView({block:'start'});
        panel.focus({preventScroll:true});
        break;
      }
      case 'agent-request': {
        const number=agentChange('request',{id,kind:arg});
        const card=main.querySelector('[data-agent-run="'+CSS.escape(number)+'"]');
        card?.querySelector('summary').focus({preventScroll:true});
        card?.scrollIntoView({block:'nearest'});
        break;
      }
      case 'agent-run': {
        const run=agentState(d).runs.find(x=>x.request.requestId===arg);
        if(!run) throw new Error('找不到该请求');
        const previous=run.note;
        const input=select('scenario','模拟返回',['return','missing','error'],'return')
          .replace('>return<','>建议返回<').replace('>missing<','>待补充<').replace('>error<','>模拟失败<');
        ask('运行 Agent 本地模拟',input+field('note','本请求补充说明（选填）',{multi:true,optional:true,value:previous}),data=>{
          const note=data.note.trim()||previous;
          if(note.length>500) throw new Error('补充说明不能超过 500 字');
          const result=simulateAgent(run.request,{scenario:data.scenario,note,attempt:run.attempts+1});
          agentChange('receipt',{id,runId:arg,note,result});
        },'运行本地模拟');
        break;
      }
      case 'agent-accept': {
        const state=agentState(d);
        const run=state.runs.find(x=>x.request.requestId===arg);
        if(!run) throw new Error('找不到该请求');
        const draft=state.drafts[run.request.kind];
        const info=draft?'<p>确认后替换本角色现有草稿。旧建议仍可在请求记录查看。</p><blockquote>'+esc(draft.text)+'</blockquote>':'<p>将建议写入该需求的独立草稿，可继续编辑或复制。</p>';
        ask('人工采纳建议',info,()=>agentChange('accept',{id,runId:arg,replaceRevision:draft?.revision}),'确认采纳');
        break;
      }
      case 'agent-reject':
        ask('人工驳回 Agent 请求',field('reason','驳回原因',{multi:true}),data=>agentChange('reject',{id,runId:arg,reason:data.reason}),'确认驳回');
        break;
      case 'agent-edit': {
        const draft=agentState(d).drafts[arg];
        if(!draft) throw new Error('找不到草稿');
        ask('编辑 '+esc(agentKinds[arg].label)+' 草稿',field('text','可编辑建议稿',{multi:true,value:draft.text}),
          data=>agentChange('save-draft',{id,kind:arg,runId:draft.runId,revision:draft.revision,text:data.text}),'保存草稿');
        break;
      }
      case 'agent-copy':await copyAgent(agentState(d).drafts[arg]?.text);break;
      case 'agent-copy-result':await copyAgent(agentState(d).runs.find(x=>x.request.requestId===arg)?.result?.suggestion);break;
      case 'demo-query': {
        const choices='<label><span>只读查询</span><select name="kind">'+Object.entries(demoQueries).map(([key,label])=>option(key,label)).join('')+'</select></label>';
        ask('业务系统只读查询 · 本地模拟','<p>'+demoSystem+'</p>'+choices+field('key','演示编号')+
          '<p class="muted">物料 DEMO-A-KIT · 交付单 DEMO-HANDOFF-01</p>',data=>{
          const result=queryLocalDemo(data);
          const target=document.querySelector('#demo-query-result');
          target.innerHTML='<p><strong>本地模拟回执</strong> <span class="mono">'+esc(result.key)+'</span></p>'+
            (result.error?'<p class="wait">'+esc(result.error.code)+' · '+esc(result.error.message)+'</p>':
              '<dl class="specs">'+Object.entries(result.fields).map(([key,value])=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd></div>').join('')+'</dl>');
          announce('只读演示结束，未访问 ERP');
        },'运行只读模拟');
        break;
      }
      case 'nav':route(arg,{id:view.id,detail:view.mobile,exact:false});break;
      case 'channel':case 'state-filter': {
        const key=action==='channel'?'channel':'state';
        const value=arg||'';
        view.filters[key]=view.filters[key]===value?'':value;
        view.pin=false; view.mobile=false; render();
        const selector='[data-action="'+action+'"]'+(arg?'[data-arg="'+CSS.escape(arg)+'"]':':not([data-arg])');
        main.querySelector(selector)?.focus();
        break;
      }
      case 'clear-filters':
        view.filters=blankFilters(); view.trackQuery=''; view.scope=''; view.pin=false; view.mobile=false;
        render();(main.querySelector('.selected')||main.querySelector('input,select')||main).focus();break;
      case 'jump': {const [page,scope]=arg.split(':');route(page,{scope,filter:page==='collect'?blankFilters():undefined});break;}
      case 'pick':view.id=arg;view.pin=true;view.mobile=true;render();if(matchMedia('(max-width: 760px)').matches){main.querySelector('.back button').focus();window.scrollTo(0,0);}else main.querySelector('.selected')?.focus();break;
      case 'back':view.mobile=false;view.pin=false;render();(main.querySelector('.selected')||main.querySelector('input,select')||main).focus();break;
      case 'cancel':if(!modal.dataset.saving)modal.close();break;
      case 'open-collection':{
        const item=repo.value.demands.find(x=>x.id===arg);
        route('collect',{id:arg,detail:true,filter:{...blankFilters(),state:!active(item)||item.tasks.length?status(item):''}});break;
      }
      case 'open-source':{
        const owner=repo.value.demands.find(item=>item.sources.some(s=>s.id===arg));
        if(!owner) break;
        route('collect',{id,detail:true});
        const source=document.getElementById(arg);
        if(source) source.focus();
        else route('collect',{id:owner.id,detail:true});
        document.getElementById(arg)?.scrollIntoView({block:'center'});
        break;
      }
      case 'open-collab':route('collab',{id:arg||id,detail:true});break;
      case 'open-track':route('track',{id:arg||id,detail:true});break;
      case 'create':openInboxCapture(ctx);break;
      case 'simulate':ask('模拟渠道流入',select('channel','来源渠道',channels.slice(0,4),'Alibaba')+select('device','接收设备',devices,'电脑'),data=>run('create',inbound(data.channel,data.device,repo.value.next)),'生成模拟询盘');break;
      case 'collect':case 'prepare':case 'resume':case 'restore':run(action);break;
      case 'hold':case 'noise':ask(action==='hold'?'挂起需求':'移入噪声',field('reason','原因',{multi:true}),data=>run(action,data));break;
      case 'untag':run('untag',{tag:arg});break;
      case 'tag':ask('添加标签',field('tag','标签'),data=>run('tag',data));break;
      case 'relate':case 'merge':{
        const merge=action==='merge';
        const targets=repo.value.demands.filter(x=>x.id!==id&&active(x)&&(!merge||!x.tasks.length));
        if(!targets.length){announce('没有可选需求');break;}
        ask(merge?'确认主从归并':'关联独立项目',
          '<p>'+ (merge?'从需求 ':'当前需求 ')+esc(id)+' · '+esc(d.title)+'</p>'+
          '<label><span>'+(merge?'选择保留的主需求':'选择关联需求')+'</span><select name="target" required>'+option('','请选择','')+targets.map(x=>option(x.id,x.id+' · '+x.title)).join('')+'</select></label>'+
          '<p class="muted">'+(merge?'确认后从需求退出有效队列，其原文、标签与历史仍可追溯。':'关联建立后，两条需求仍独立统计。')+'</p>',data=>run(action,data),merge?'确认归并':'建立关联');break;
      }
      case 'start':case 'unblock':run(action,{taskId:arg});break;
      case 'assign':ask('改派 '+esc(arg),field('owner','负责人',{value:d.tasks.find(t=>t.id===arg).owner}),data=>run(action,{...data,taskId:arg}));break;
      case 'block':ask('登记阻塞 · '+esc(arg),field('wait','等待对象')+field('reason','阻塞原因',{multi:true}),data=>run(action,{...data,taskId:arg}));break;
      case 'complete':ask('记录结论 · '+esc(arg),field('conclusion','实际结论',{multi:true}),data=>run(action,{...data,taskId:arg}),'完成任务');break;
      case 'sync':ask('模拟 '+esc(arg)+' 同步',(arg==='ERP'?'<p>'+demoSystem+'</p>':'')+select('choice','模拟返回',['success','failure'],'success').replace('>success<','>成功<').replace('>failure<','>失败<'),data=>run(action,syncResult(arg,data.choice)),'运行模拟');break;
      case 'deliver':ask('登记客户交付',field('evidence',({'信息答复':'答复摘要与人工确认依据','文件交接':'文件名称、版本与接收确认','实物签收':'签收凭据与验收备注'})[localPlan(d).kind],{multi:true}),data=>run(action,data),'确认交付');break;
      case 'copy':{
        const t=d.tasks.find(x=>x.role===arg);
        const content=[d.title,d.id+' · '+t.role,'负责人：'+t.owner,'请确认：',t.description].join('\n');
        try {await navigator.clipboard.writeText(content);announce('任务已复制');}
        catch {ask('复制任务',field('copy','内部任务内容',{multi:true,value:content}),()=>{},'关闭');modal.querySelector('textarea').select();}
        break;
      }
      case 'backup':downloadData('D2D-Hub-backup.json',await exportInboxBackup(repo.value));break;
      case 'raw-backup':downloadData('D2D-Hub-original.txt',repo.raw);break;
    }
  } catch(error){announce(error.message);}
});
function downloadData(name,content){
  const url=URL.createObjectURL(new Blob([content],{type:'application/octet-stream'}));
  const link=document.createElement('a');
  link.href=url; link.download=name; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
setInterval(()=>{
  for(const node of main.querySelectorAll('[data-since]')) node.textContent=duration(node.dataset.since);
},1000);
setInterval(()=>{
  const today=main.querySelector('.local-today');
  if(today&&!modal.open&&!today.contains(document.activeElement))today.outerHTML=localToday(repo.value,view.today,Date.now(),view.bucket);
},30000);
window.addEventListener('beforeunload',event=>{if(hasQuickRisk()||hasCaptureRisk()){event.preventDefault();event.returnValue='';}});
if(isDesktop())window.addEventListener('hashchange',()=>{
  if(location.hash.startsWith('#d2d='))location.reload();
});
if(desktopStartupError)main.innerHTML='<div class="warning" role="alert">'+esc(desktopStartupError)+'</div>';else render();
announce('');