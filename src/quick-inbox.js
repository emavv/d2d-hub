import {esc,icon,button} from './ui.js';
import {compressImage,writeInboxImage,deleteInboxImage} from './inbox-images.js';
import {d2dStorage,isDesktop,desktopStorage} from './desktop-client.js';
const quickDrafts=new Map();
let quickUrl='';
const quickImageKey=id=>'d2d-desktop-draft-quick-'+id;
const quickKey=id=>'d2d-quick-draft-'+id;
function quickState(id){
  if(!quickDrafts.has(id)){
    let text='';
    try{text=d2dStorage().getItem(quickKey(id))||'';}catch{}
    quickDrafts.set(id,{text,blob:null,loading:false,saving:false,error:'',revision:0});
  }
  return quickDrafts.get(id);
}
function keepQuickText(id,draft){
  try{
    if(draft.text)d2dStorage().setItem(quickKey(id),draft.text);
    else d2dStorage().removeItem(quickKey(id));
    draft.retained=true;
  }catch{draft.retained=false;}
}
export function hasQuickRisk(){
  return [...quickDrafts.values()].some(d=>d.blob&&!d.ref||d.loading||d.saving||d.text&&!d.retained);
}
export function quickInboxMarkup(empty,id){
  const form='<form id="quick-inbox" aria-label="快速收件箱"><label class="sr" for="quick-text">需求原话</label>'+
    '<textarea id="quick-text" name="quickText" maxlength="4000" rows="3" placeholder="写下一句话，或把截图粘贴到这里…">'+esc(quickState(id).text)+'</textarea>'+
    '<div class="quick-drop" data-quick-drop>'+icon('box')+'<span>拖放 PNG、JPEG 或 WebP</span>'+
    '<label class="quick-file"><span>选择截图</span><input type="file" name="quickFile" accept="image/png,image/jpeg,image/webp"></label></div>'+
    '<div class="quick-preview" data-quick-preview></div><p class="quick-status" role="status"></p>'+
    '<div class="quick-footer"><span>一句话或一张图即可收下</span><button class="primary" type="submit">'+icon('inbox')+'收下</button></div></form>';
  if(!empty)return '<details class="quick-inline" id="quick-inline"><summary>快速录入 <span>一句话或一张图</span></summary>'+form+'</details>';
  return '<section class="quick-empty" aria-labelledby="quick-heading"><div class="quick-intro"><span class="mono">'+icon('inbox')+' 01 需求收集</span>'+
    '<h1 id="quick-heading">统一收件箱</h1><p>先收下一句话或一张截图，详细信息可以随时补齐。</p></div>'+form+
    '<div class="quick-secondary actions">'+button('local-import','导入表格')+button('local-sample-file','下载样例')+button('quick-examples','打开独立示例')+'</div>'+
    '<ol class="quick-steps"><li><b>收下</b><span>保留来源</span></li><li><b>办理</b><span>自己做或分工</span></li><li><b>验收</b><span>按凭据确认</span></li></ol>'+
    '<p class="quick-privacy">'+icon('check')+' '+(isDesktop()?'内容与截图保存在本机 D2D 数据库。':'内容与截图保存在当前浏览器。')+' 无静默上传。</p></section>';
}
export function bindQuickInbox(root,id,repo,save){
  if(quickUrl){URL.revokeObjectURL(quickUrl);quickUrl='';}
  const form=root.querySelector('#quick-inbox');
  if(!form)return;
  const draft=quickState(id);
  const text=form.elements.quickText;
  const file=form.elements.quickFile;
  const preview=form.querySelector('[data-quick-preview]'), status=form.querySelector('.quick-status');
  const paint=()=>{
    if(!form.isConnected)return;
    if(quickUrl){URL.revokeObjectURL(quickUrl);quickUrl='';}
    preview.replaceChildren();
    if(draft.blob){
      quickUrl=URL.createObjectURL(draft.blob);
      preview.innerHTML='<img src="'+esc(quickUrl)+'" alt="本地截图预览"><div class="actions">'+
        '<button type="button" data-zoom>放大／缩小</button><button type="button" data-discard>取消截图</button></div>';
      preview.querySelector('[data-discard]').onclick=()=>{
        draft.revision++;draft.blob=null;draft.ref=null;draft.error='';file.value='';
        try{if(desktopStorage())desktopStorage().removeItem(quickImageKey(id));}catch(error){draft.error=error.message;}
        paint();
      };
      preview.querySelector('[data-zoom]').onclick=()=>preview.classList.toggle('enlarged');
    }
    status.textContent=draft.error||(draft.loading?'正在本地压缩图片…':draft.text&&draft.retained?'文字草稿保留在本工作区':'');
    form.querySelector('[type=submit]').disabled=draft.loading||draft.saving;
  };
  const take=async blob=>{
    if(draft.saving)return;
    const seq=++draft.revision;
    draft.loading=true;draft.error='';paint();
    try{
      const data=await compressImage(blob);
      if(seq!==draft.revision)return;
      draft.blob=data;draft.ref=null;
      const desktop=desktopStorage();
      if(desktop){
        const ref=await writeInboxImage(data,repo.value);
        if(seq!==draft.revision)return;
        desktop.setItem(quickImageKey(id),JSON.stringify(ref));draft.ref=ref;
      }
    }catch(error){if(seq===draft.revision)draft.error=error.message;}
    finally{if(seq===draft.revision){draft.loading=false;paint();}}
  };
  file.onchange=()=>{if(file.files[0])take(file.files[0]);};
  text.oninput=()=>{draft.text=text.value;draft.error='';keepQuickText(id,draft);status.textContent=draft.retained?'文字草稿保留在本工作区':'草稿仅在当前页面保留';};
  form.addEventListener('paste',event=>{
    const blob=[...(event.clipboardData?.items||[])].find(x=>x.kind==='file')?.getAsFile();
    if(blob){event.preventDefault();take(blob);}
  });
  form.addEventListener('quick-paste',event=>{
    const {image,value}=event.detail;
    if(image)take(image);
    else if(value){text.value=(text.value?text.value+'\n':'')+value;text.value=text.value.slice(0,4000);text.oninput();}
  });
  const drop=form.querySelector('[data-quick-drop]');
  for(const target of [form]){
    target.ondragover=event=>{event.preventDefault();drop.classList.add('drag-over');};
    target.ondragleave=event=>{if(!form.contains(event.relatedTarget))drop.classList.remove('drag-over');};
    target.ondrop=event=>{
      event.preventDefault();drop.classList.remove('drag-over');
      const blob=event.dataTransfer.files[0];
      if(blob)take(blob);
      else form.dispatchEvent(new CustomEvent('quick-paste',{detail:{value:event.dataTransfer.getData('text/plain')}}));
    };
  }
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(draft.saving||draft.loading)return;
    if(!draft.text.trim()&&!draft.blob){draft.error='写一句话或选择一张截图即可收下';paint();return;}
    draft.saving=true;draft.error='';paint();
    let image;
    try{
      if(draft.blob)image=draft.ref||await writeInboxImage(draft.blob,repo.value);
      const device=matchMedia('(max-width:760px)').matches?'手机':matchMedia('(max-width:1050px)').matches?'平板':'电脑';
      save({text:draft.text,image,title:draft.text.trim()?'':'截图需求',channel:'待补渠道',device},()=>{
        draft.text='';draft.blob=null;draft.ref=null;keepQuickText(id,draft);
        try{if(desktopStorage())desktopStorage().removeItem(quickImageKey(id));}catch(error){draft.error=error.message;}
      });
    }catch(error){
      if(image)await deleteInboxImage(image.id).catch(()=>{});
      draft.error=error.message;
    }finally{draft.saving=false;paint();}
  });
  const desktop=desktopStorage();
  if(desktop&&!draft.blob&&!draft.loading){
    try{
      const saved=desktop.getItem(quickImageKey(id));
      if(saved){
        const ref=JSON.parse(saved), rev=draft.revision;
        desktop.image('GET',ref.id).then(blob=>{if(draft.revision===rev&&blob){draft.blob=blob;draft.ref=ref;paint();}}).catch(error=>{draft.error=error.message;paint();});
      }
    }catch(error){draft.error=error.message;}
  }
  paint();
}