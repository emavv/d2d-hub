import {channels,devices,duplicateSource} from './domain.js';
import {desktopStorage} from './desktop-client.js';
import {usableAgentDraft} from './agent-domain.js';
import {inboxCommand,inboxData,departmentDraft,customerDraft} from './inbox-domain.js';
import {compressImage,readImageUrl,writeInboxImage,deleteInboxImage} from './inbox-images.js';
import {field,button,select,esc,stamp} from './ui.js';
function inboxLocalTime(offset=0){return new Date(Date.now()+offset+8*3600000).toISOString().slice(0,16);}
const inboxTimeField=(name,label,offset=0)=>'<label><span>'+label+'（北京时间）</span><input type="datetime-local" name="'+name+'" value="'+inboxLocalTime(offset)+'" required></label>';
function inboxTime(value){
  const n=Date.parse(value+'+08:00');
  if(!Number.isFinite(n))throw Error('时间格式无效');
  return new Date(n).toISOString();
}
const captureDrafts=new Map();
export const hasCaptureRisk=()=>[...captureDrafts.values()].some(d=>d.dirty||d.picture&&!d.retainedImage);
export function openInboxCapture(ctx,append=false,pasted){
  const {ask,modal,repo,saveInbox,create,id}=ctx;
  const key=ctx.dbChoice+'::'+(append?id:'new');
  const desktop=desktopStorage();
  const persistentKey='d2d-desktop-draft-'+ctx.dbChoice+'-'+(append?id.toLowerCase():'new');
  let persisted;
  if(desktop){try{persisted=JSON.parse(desktop.getItem(persistentKey)||'null');}catch(error){ctx.announce(error.message);}}
  const saved=captureDrafts.get(key)||persisted||{};
  let retainedImage=saved.retainedImage||null;
  let picture=saved.picture||null,url='',busy=false,sequence=0,committed=false;
  const device=matchMedia('(max-width:760px)').matches?'手机':matchMedia('(max-width:1050px)').matches?'平板':'电脑';
  const source=select('channel','来源渠道',channels,'待补渠道')+select('device','接收设备',devices,device)+inboxTimeField('received','来源时间')+field('externalId','来源编号（选填）',{optional:true});
  const details=append?source:'<details><summary>补充客户、渠道、参数与待核事项</summary>'+field('client','客户标识',{optional:true})+source+
    field('summary','需求摘要',{optional:true})+field('specs','参数（每行一项）',{optional:true,multi:true})+
    field('checks','待核事项（每行一项）',{optional:true,multi:true})+select('priority','优先级',['普通','高'],'普通')+'</details>';
  const closePreview=()=>{sequence++;if(url)URL.revokeObjectURL(url);};
  ask(append?'追加客户来源':'手工录入 · 本地收件箱',
    (append?'':field('title','标题（可改）',{optional:true}))+
    field('text','客户原话（可直接粘贴）',{multi:true,optional:true,value:''})+
    '<label><span>选择截图（也可直接粘贴 PNG、JPEG 或 WebP）</span><input type="file" name="imageFile" accept="image/png,image/jpeg,image/webp"></label>'+
    '<div data-inbox-preview aria-live="polite"></div>'+details,async data=>{
      if(busy)throw Error('图片正在处理，请稍后提交');
      if(!data.text.trim()&&!picture)throw Error('请添加一张截图或一段原话');
      const duplicate=duplicateSource(repo.value,data.channel,data.externalId);
      if(duplicate)throw Error('来源与消息号已记录在 '+duplicate.id);
      const image=picture?(retainedImage||await writeInboxImage(picture,repo.value)):undefined;
      try{
        const parsed={...data,image,time:inboxTime(data.received),received:inboxTime(data.received)};
        if(append)saveInbox('append',parsed);
        else{
          parsed.specs=data.specs.split('\n').map(s=>s.trim()).filter(Boolean).map(s=>{
            const at=s.search(/[:：]/);return at<0?['其他',s]:[s.slice(0,at).trim(),s.slice(at+1).trim()];
          });
          parsed.checks=data.checks.split('\n').map(s=>s.trim()).filter(Boolean);
          create(parsed);
        }
        committed=true;captureDrafts.delete(key);
        try{desktop?.removeItem(persistentKey);}catch(error){ctx.announce(error.message);}
      }catch(error){if(image)await deleteInboxImage(image.id).catch(()=>{});throw error;}
    },append?'追加到本单':'建待确认单');
  const form=modal.querySelector('form'),preview=form.querySelector('[data-inbox-preview]'),title=form.elements.title;
  for(const [name,value] of Object.entries(saved.fields||{}))if(form.elements[name]&&name!=='imageFile')form.elements[name].value=value;
  if(pasted?.text)form.elements.text.value=(form.elements.text.value?form.elements.text.value+'\n':'').concat(pasted.text).slice(0,4000);
  const remember=()=>{
    if(committed)return;
    const fields=Object.fromEntries([...new FormData(form)].filter(([name])=>name!=='imageFile'));
    const draft={dirty:true,fields,picture,retainedImage};
    if(desktop){try{desktop.setItem(persistentKey,JSON.stringify({fields,retainedImage}));draft.dirty=false;}catch(error){ctx.announce(error.message);}}
    captureDrafts.set(key,draft);
  };
  form.addEventListener('input',remember);
  form.addEventListener('change',remember);
  let generated=title?.value||'';
  const autoTitle=()=>{
    if(!title||title.value!==generated)return;
    generated=form.elements.text.value.trim().split('\n')[0].slice(0,45)||(picture?'截图询盘':'');
    title.value=generated;
  };
  const showPicture=()=>{
    url=URL.createObjectURL(picture);
    preview.innerHTML='<img src="'+esc(url)+'" alt="截图预览"><div class="actions"><button type="button" data-enlarge>放大／缩小</button><button type="button" data-remove>取消截图</button></div>';
    preview.querySelector('[data-enlarge]').onclick=()=>preview.classList.toggle('enlarged');
    preview.querySelector('[data-remove]').onclick=()=>{picture=null;retainedImage=null;closePreview();preview.replaceChildren();form.elements.imageFile.value='';autoTitle();remember();};
  };
  const setPicture=async file=>{
    const turn=++sequence;
    busy=true;picture=null;if(url)URL.revokeObjectURL(url);url='';
    preview.textContent='正在本地压缩截图…';
    try{
      const blob=await compressImage(file);
      if(turn!==sequence||!form.isConnected)return;
      picture=blob;retainedImage=null;showPicture();
      if(desktop){const ref=await writeInboxImage(blob,repo.value);if(turn!==sequence||!form.isConnected)return;retainedImage=ref;}
      remember();
    }catch(error){if(turn===sequence)preview.textContent=error.message;}
    finally{if(turn===sequence){busy=false;autoTitle();}}
  };
  form.elements.imageFile.onchange=()=>{const file=form.elements.imageFile.files[0];if(file)setPicture(file);};
  form.elements.text.addEventListener('input',autoTitle);
  form.addEventListener('paste',event=>{
    const image=pasteInboxImage(event);
    if(image){event.preventDefault();setPicture(image);}
    else if(event.target!==form.elements.text&&event.clipboardData?.getData('text/plain')&&event.target.tagName!=='INPUT'){
      event.preventDefault();form.elements.text.value=event.clipboardData.getData('text/plain').slice(0,4000);autoTitle();
    }
  });
  modal.addEventListener('close',closePreview,{once:true});
  if(picture)showPicture();
  else if(desktop&&retainedImage){
    const reference=retainedImage;busy=true;
    desktop.image('GET',reference.id).then(blob=>{
      if(sequence===0&&form.isConnected&&blob){picture=blob;showPicture();}
    }).catch(error=>{preview.textContent=error.message;}).finally(()=>{if(sequence===0)busy=false;});
  }
  if(pasted?.image)setPicture(pasted.image);
  if(pasted?.text)remember();
  autoTitle();
}
export const pasteInboxImage=e=>[...(e.clipboardData?.items||[])].find(item=>item.kind==='file')?.getAsFile();
export async function handleInbox(action,arg,ctx){
  if(!action.startsWith('inbox-'))return false;
  const {ask,modal,repo,d,id,route,saveInbox,announce,copyAgent}=ctx;
  const thread=()=>Object.hasOwn(inboxData(d).threads,arg)?inboxData(d).threads[arg]:null;
  const task=d?.tasks.find(t=>t.id===arg);
  const write=(key,extra)=>saveInbox(key,{taskId:arg,...extra});
  const copyDraft=(title,text)=>ask(title,field('draft','可编辑短稿',{multi:true,value:text}),async data=>{try{await navigator.clipboard.writeText(data.draft);announce('已复制，发送由使用者自行操作');}catch{modal.querySelector('textarea').select();throw Error('剪贴板不可写，请手动复制所选文字');}},'复制');
  switch(action){
    case 'inbox-append':openInboxCapture(ctx,true);break;
    case 'inbox-image':{
      const s=repo.value.demands.flatMap(demand=>demand.sources).find(source=>source.id===arg);
      if(!s?.image)throw Error('没有可预览的截图');
      const url=await readImageUrl(s.image.id);
      ask('截图 · '+esc(arg),'<img class="inbox-full-image" src="'+esc(url)+'" alt="客户来源截图">',()=>{},'关闭预览');
      modal.addEventListener('close',()=>URL.revokeObjectURL(url),{once:true});break;
    }
    case 'inbox-metadata':
      ask('补充客户与渠道',field('client','客户标识',{optional:true,value:d.client==='待补客户'?'':d.client})+
        select('channel','来源渠道',channels,d.sources[0].channel),data=>write('metadata',{...data,sourceId:d.sources[0].id}));break;
    case 'inbox-review':ask('人工复核客户变更',field('text','复核结论与处理措施',{multi:true}),data=>write('review',data));break;
    case 'inbox-bring':{
      const kind=arg==='product'?'product':'factory', draft=usableAgentDraft(repo.value,d,kind);
      const selector='[name="description'+(kind==='product'?0:1)+'"]';
      const target=document.querySelector('#dispatch '+selector);
      if(!draft||!target)throw Error('该 Agent 草稿已过期、已分发或不适用于本单');
      const previous=target.value;
      ask('预览带入分工','<p>将明确替换此角色的当前编辑文字。确认前可核对原文。</p><details><summary>当前分工</summary><blockquote>'+esc(previous)+'</blockquote></details>'+
        field('text','拟用分工（可修改）',{multi:true,value:draft.text}),data=>{
          const current=repo.value.demands.find(x=>x.id===id);
          if(!target.isConnected||target.value!==previous||usableAgentDraft(repo.value,current,kind)!==draft)throw Error('草稿或分工已变化，请重新打开');
          target.value=data.text;announce('已带入编辑区，仍需人工确认分发');
        },'确认替换分工');break;
    }
    case 'inbox-thread':
      ask(task?'建立部门回复事项':'新增采购协查',(!task?field('owner','采购负责人')+select('requirement','交付要求',['可选','必需'],'可选'):'')+
        inboxTimeField('due','回复截止',24*3600000)+field('text','确认事项',{multi:true,value:task?.description||''}),
        data=>write('thread',{...data,due:inboxTime(data.due),required:data.requirement==='必需'}));break;
    case 'inbox-short':if(!thread())throw Error('事项不存在');copyDraft('协作短稿 · 企微或邮件',departmentDraft(d,thread()));break;
    case 'inbox-sent':ask('人工登记发出',inboxTimeField('time','实际发出'),data=>write('sent',{time:inboxTime(data.time)}));break;
    case 'inbox-reply':ask('粘贴同事回复',field('source','回复来源',{value:'企微 · '+(thread()?.owner||'')})+
      inboxTimeField('time','实际收到')+field('text','同事回复原话',{multi:true}),data=>write('reply',{...data,time:inboxTime(data.time)}));break;
    case 'inbox-more':ask('标记待补充',field('text','待补充事项',{multi:true}),data=>write('more',data));break;
    case 'inbox-confirm':ask('人工确认部门结论',field('text','内部确认结论',{multi:true})+
      field('publicText','人工确认允许对外的内容（留空则仅内部使用）',{multi:true,optional:true}),data=>write('confirm',data));break;
    case 'inbox-public':ask('人工核准对外内容',field('publicText','核准文本（留空撤回）',{multi:true,optional:true,value:thread()?.publicRevision===d.sources.length&&(thread()?.publicPlanRevision||0)===(d.plan?.revision||0)?thread().publicText||'':''}),data=>write('public',data));break;
    case 'inbox-customer':{
      const text=customerDraft(d);
      if(!text)throw Error('当前没有可对外内容，或仍有必需事项待确认');
      copyDraft('客户回复 · 人工审阅后复制',text);break;
    }
    case 'inbox-locate':{
      const [demand,target]=arg.split('|');
      route('collab',{id:demand,detail:true});
      const node=target&&document.getElementById(target);
      if(node){node.focus({preventScroll:true});node.scrollIntoView({block:'center'});}
      break;
    }
    default:return false;
  }
  return true;
}