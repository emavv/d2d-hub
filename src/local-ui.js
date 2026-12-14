import {builtTemplates,localPlan,deliveryKinds,localCommand,genericDraft,localRevision} from './local-domain.js';
import {command,taskBrief} from './domain.js';
import {usableAgentDraft} from './agent-domain.js';
import {evDemand} from './local-view.js';
import {taskRowsMarkup,attachTaskRows,paintTaskRows,readTaskRows,fillTaskTemplate} from './task-rows.js';
import {redactContact} from './inbox-domain.js';
import {parseLocalTable,inspectLocalImport,importLocalRows,makeLocalCSV,tableFields,localExampleCSV} from './local-io.js';
import {restoreInboxBackup} from './inbox-images.js';
import {decode} from './repository.js';
import {button,esc,field,option,select,stamp} from './ui.js';
const localClock=(value,now)=>{
  const time=value?Date.parse(value):now;
  return new Date(time+8*3600000).toISOString().slice(0,16);
};
const localTime=(v)=>v?new Date(v+'+08:00').toISOString():'';
const dateControl=(name,label,value='')=>'<label><span>'+label+'（北京时间）</span><input type="datetime-local" name="'+name+'" value="'+esc(value)+'"></label>';
const templatesFor=db=>[...builtTemplates,...(db.templates||[])];
const templatePicker=(list,current)=>'<label><span>套用模板</span><select name="template">'+list.map(t=>option(t.id,t.name,current)).join('')+'</select></label>';
export async function handleLocal(action,arg,ctx){
  if(!action.startsWith('local-'))return false;
  const {ask,modal,repo,id,d,route,announce,saveLocal,downloadData,restoreTo,dbChoice}=ctx;
  const copyText=async value=>{
    try{await navigator.clipboard.writeText(value);announce('已复制，可由使用者审阅发送');}
    catch{modal.querySelector('textarea')?.select();throw Error('剪贴板不可写，请手动复制所选文字');}
  };
  const run=(key,fields)=>saveLocal(localCommand(repo.value,key,{...fields,id}),id);
  switch(action){
    case 'local-locate':{
      const [number,page,target]=arg.split('|');
      route(page,{id:number,detail:true});
      const node=target&&(document.getElementById(target)||document.getElementById('task-'+target));
      if(node){node.focus({preventScroll:true});node.scrollIntoView({block:'center'});}
      break;
    }
    case 'local-plan':{
      const p=localPlan(d);
      const templates=templatesFor(repo.value);
      ask('编辑统一口径',templatePicker(templates,'general')+button('local-template-fill','填入模板内容')+'<p class="muted" data-template-warning aria-live="polite"></p>'+
        field('title','需求标题',{value:d.title})+field('goal','目标',{optional:true,value:p.goal})+
        field('result','要求的结果',{optional:true,value:p.result})+field('criteria','验收口径',{optional:true,value:p.criteria})+
        dateControl('due','截止时间',p.due?localClock(p.due):'')+select('kind','验收类型',deliveryKinds,p.kind)+
        field('total','分批实物总量（不分批可留空）',{optional:true,value:p.total||''}),
        data=>run('plan',{...data,due:localTime(data.due)}),'保存口径');
      const form=modal.querySelector('form');
      form.addEventListener('input',e=>{if(e.target.name!=='template'){form.dataset.taskDirty='true';delete form.dataset.templatePending;}});
      break;
    }
    case 'local-template-fill':{
      const f=modal.querySelector('form').elements,t=templatesFor(repo.value).find(x=>x.id===f.template.value);
      fillTaskTemplate(modal.querySelector('form'),t.id,()=>{for(const key of ['goal','result','criteria','kind'])f[key].value=t[key];});break;
    }
    case 'local-self':{
      const value=localCommand(repo.value,'dispatch',{id,rows:[{role:'自办',owner:'我',required:true,text:localPlan(d).result||d.title}],templateId:'general'});
      const next=command(value,'start',{id,taskId:id+'-T1'}).db;
      saveLocal(next,id);route('collab',{id,detail:true});break;
    }
    case 'local-dispatch':{
      const templates=templatesFor(repo.value);
      const initial=templates.find(x=>x.id===(evDemand(d)||dbChoice==='sample'?'ev':dbChoice==='event'?'event':'general'));
      const rows=t=>t.rows.map(r=>{
        const slot=['产品经理','工厂'].indexOf(r.role);
        const detail=t.id==='ev'&&slot>=0?taskBrief(repo.value,d).drafts[slot]:r.text;
        return {...r,text:detail||localPlan(d).result||d.title};
      });
      ask('安排协作',templatePicker(templates,initial.id)+button('local-rows-fill','填入模板分工')+
        '<input type="hidden" name="loadedTemplate" value="'+esc(initial.id)+'">'+taskRowsMarkup(),
        data=>run('dispatch',{rows:readTaskRows(modal.querySelector('form')),templateId:data.loadedTemplate}),'确认分发');
      const form=modal.querySelector('form');
      attachTaskRows(form,rows(initial));
      form.addEventListener('fill-rows',()=>{
        const selected=templates.find(x=>x.id===form.elements.template.value);
        fillTaskTemplate(form,'dispatch/'+selected.id,()=>{
          paintTaskRows(form,rows(selected));form.elements.loadedTemplate.value=selected.id;
        });
      });
      if(evDemand(d)){
        const footer=form.querySelector('[data-task-add]');
        footer.insertAdjacentHTML('afterend',button('local-rows-agent','核对并带入可用 Agent 草稿'));
        form.addEventListener('fill-agent',()=>{
          const rows=readTaskRows(form);
          const eligible=rows.map(r=>{
            const kind=r.role==='产品经理'?'product':r.role==='工厂'?'factory':'';
            return kind?usableAgentDraft(repo.value,d,kind):null;
          });
          if(!eligible.some(Boolean)){
            form.querySelector('[data-template-warning]').textContent='本单没有可用且未过期的角色草稿。';return;
          }
          const refs=eligible.filter(Boolean).map(x=>x.runId).join('、');
          form.dataset.taskDirty='true';
          const replaced=fillTaskTemplate(form,'agent/'+refs,()=>paintTaskRows(form,rows.map((r,i)=>eligible[i]?{...r,text:eligible[i].text}:r)));
          form.querySelector('[data-template-warning]').textContent=replaced?'已填入草稿，可在分发表单逐项检查。':'可带入 '+refs+'。再次点击才替换对应任务说明。';
        });
      }
      break;
    }
    case 'local-rows-fill':modal.querySelector('form').dispatchEvent(new Event('fill-rows'));break;
    case 'local-rows-agent':modal.querySelector('form').dispatchEvent(new Event('fill-agent'));break;
    case 'local-template':{
      const own=repo.value.templates||[], list=[{id:'',name:'新建模板'},...own];
      let editing='';
      ask('保存与编辑我的模板',templatePicker(list,'')+button('local-template-load','加载选择的模板')+field('name','模板名称')+
        field('goal','目标',{optional:true})+field('result','交付物',{optional:true})+field('criteria','验收口径',{optional:true})+
        select('kind','验收类型',deliveryKinds,deliveryKinds[0])+taskRowsMarkup(),
        data=>{
          if(data.template!==editing)throw Error('请先加载选择的模板，再保存修改');
          run('template',{...data,templateId:editing,rows:readTaskRows(modal.querySelector('form'))});
        },'保存模板');
      const form=modal.querySelector('form');
      attachTaskRows(form,builtTemplates[0].rows);
      form.addEventListener('load-task-template',()=>{
        const target=form.elements.template.value;
        const t=own.find(x=>x.id===target)||{...builtTemplates[0],name:''};
        fillTaskTemplate(form,'edit/'+target,()=>{
          editing=target;
          for(const key of ['name','goal','result','criteria','kind'])form.elements[key].value=t[key];
          paintTaskRows(form,t.rows);
        });
      });
      break;
    }
    case 'local-template-load':modal.querySelector('form').dispatchEvent(new Event('load-task-template'));break;
    case 'local-sample-file':downloadData('D2D-导入样例.csv','\uFEFF'+localExampleCSV);break;
    case 'local-add-task':
      ask('追加协作者',field('role','角色')+field('owner','负责人',{optional:true})+select('requirement','验收要求',['必需','可选'],'可选')+
        field('text','要求的结果',{multi:true}),data=>run('add-task',{...data,required:data.requirement==='必需'}));break;
    case 'local-cancel':case 'local-reopen':case 'local-return':{
      const labels={'local-cancel':'取消需求','local-reopen':'重开验收','local-return':'退回任务补充'};
      ask(labels[action],field('reason','理由',{multi:true}),data=>run(action.slice(6),{...data,taskId:arg}));break;
    }
    case 'local-batch':case 'local-receipt':
      ask(action==='local-batch'?'登记一批发货':'登记实际签收',(action==='local-batch'?field('code','批次编号'):'<p>'+esc(arg)+'</p>')+
        field('quantity','实际数量')+dateControl('time','发生时间',localClock('',Date.now()))+field('evidence','凭据',{multi:true}),
        data=>run(action.slice(6),{...data,code:arg||data.code,time:localTime(data.time)}));break;
    case 'local-follow':
      ask('记录已回复／安排跟进',select('kind','动作',['已回复','延期'],'已回复')+dateControl('due','下次跟进')+
        field('reason','人工记录',{multi:true}),data=>run('follow',{...data,due:localTime(data.due)}));break;
    case 'local-share':{
      const t=d.tasks.find(x=>x.id===arg);
      if(!t)throw Error('任务不属于本单');
      const text=redactContact('【'+d.id+'｜'+t.role+'】\n'+d.title+'\n负责人：'+t.owner+'\n'+t.description);
      ask('审阅任务短稿 · 企微或邮件',field('text','可编辑草稿',{multi:true,value:text.slice(0,4000)}),data=>copyText(data.text),'复制');
      break;
    }
    case 'local-nudge':{
      const task=d.tasks.find(t=>t.id===arg)||d.inbox?.threads[arg];
      if(!task)throw Error('事项不属于本单');
      ask('审阅催办短稿',field('text','可编辑草稿',{multi:true,value:redactContact('【'+d.id+'】'+task.owner+'，请反馈「'+d.title+'」当前进展和预计回复时间，谢谢。')}),data=>copyText(data.text),'复制');break;
    }
    case 'local-draft':{
      const t=d.tasks.find(x=>x.id===arg);
      if(!t)throw Error('任务不属于本单');
      const previous=t.description,version=localRevision(d),expires=Date.now()+86400000;
      ask('按角色模拟分工稿','<p>本地模拟 · '+esc(t.role)+' · '+esc(t.id)+'</p><details><summary>原分工</summary><blockquote>'+esc(previous)+'</blockquote></details>'+
        field('text','可编辑分工稿',{multi:true,value:genericDraft(repo.value,d,t).slice(0,4000)}),data=>{
          if(Date.now()>=expires)throw Error('草稿已过期');
          run('task-draft',{taskId:t.id,previous,version,...data});
        },'人工采纳');break;
    }
    case 'local-import':{
      let table,source='';
      const mappingForm='<div id="local-mapping"></div><div id="local-import-preview" aria-live="polite"></div>';
      ask('批量导入本地表格',field('table','粘贴 CSV / TSV，首行为表头',{multi:true,optional:true})+
        '<label>或选择 CSV / TSV<input type="file" name="tableFile" accept=".csv,.tsv,text/csv,text/tab-separated-values"></label>'+
        button('local-preview','解析与预览')+mappingForm,data=>{
          if(!table||source!==data.table)throw Error('请先预览当前输入');
          const result=importLocalRows(repo.value,table,data);
          if(!result.count)throw Error('没有可导入的有效行');
          saveLocal(result.db,result.db.demands[0].id);
          announce('已导入 '+result.count+' 行');
        },'导入有效行');
      const form=modal.querySelector('form');
      form.elements.table.removeAttribute('maxlength');
      form.elements.tableFile.onchange=async()=>{
        const f=form.elements.tableFile.files[0];
        if(f&&f.size<=300000)form.elements.table.value=await f.text();
        else if(f)form.querySelector('.form-error').textContent='文件超过 300 KB';
      };
      form.addEventListener('local-preview',()=>{
        try{
          source=form.elements.table.value;table=parseLocalTable(source);
          const target=form.querySelector('#local-mapping');
          target.innerHTML=Object.entries(tableFields).map(([k,label])=>{
            const columns=table.header.map((name,i)=>option(String(i),name||'列 '+(i+1),[label,k].includes(name)?String(i):'')).join('');
            return '<label>'+label+'<select name="'+k+'"><option value="">不匹配</option>'+columns+'</select></label>';
          }).join('');
          const preview=()=>{
            const rows=inspectLocalImport(repo.value,table,Object.fromEntries(new FormData(form)));
            form.querySelector('#local-import-preview').innerHTML='<p>'+rows.filter(r=>!r.error).length+' 行有效 · '+rows.filter(r=>r.error).length+' 行跳过</p>'+
              '<ol class="import-rows">'+rows.map(r=>'<li>第 '+r.number+' 行 · '+esc(r.entry.title||r.entry.text.slice(0,55))+' · '+esc(r.error||(r.similar?'相似内容，仍独立导入':'可导入'))+'</li>').join('')+'</ol>';
          };
          target.onchange=preview;preview();form.querySelector('.form-error').textContent='';
        }catch(error){table=null;form.querySelector('.form-error').textContent=error.message;}
      });break;
    }
    case 'local-preview':modal.querySelector('form').dispatchEvent(new Event('local-preview'));break;
    case 'local-export':{
      const ids=new Set([...document.querySelectorAll('.queue .row')].map(node=>node.dataset.arg));
      downloadData('D2D-筛选结果.csv',makeLocalCSV(repo.value.demands.filter(demand=>ids.has(demand.id))));break;
    }
    case 'local-restore':{
      let checked,raw;
      ask('恢复到独立工作区','<p>预览后新建恢复工作区。当前数据和示例均保留。</p><label>本地备份<input type="file" name="backup" accept=".json,application/json" required></label>'+
        field('name','恢复工作区名称',{value:'恢复 '+localClock('',Date.now()).slice(0,10)})+'<p id="restore-preview" aria-live="polite"></p>',async data=>{
          if(!checked||!raw)throw Error('请先预览有效备份');
          await restoreInboxBackup(raw,decode,encoded=>restoreTo(encoded,data.name.trim()));
        },'确认恢复到新工作区');
      const form=modal.querySelector('form');
      form.elements.backup.onchange=async()=>{
        checked=null;raw='';
        const file=form.elements.backup.files[0],preview=form.querySelector('#restore-preview');
        try{
          if(!file||file.size>40*1024*1024)throw Error('请选择 40 MB 以内的备份');
          const content=await file.text(),data=JSON.parse(content);
          if(form.elements.backup.files[0]!==file)return;
          checked=decode(data.format==='d2d-inbox-1'?JSON.stringify(data.db):content);raw=content;
          preview.textContent=checked.demands.length+' 条需求 · 备份格式可读 · 确认时校验附件';
        }catch(error){preview.textContent='预览失败：'+error.message;}
      };break;
    }
    default:return false;
  }
  return true;
}