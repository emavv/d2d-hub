import {esc} from './ui.js';
const emptyTask={role:'',owner:'',required:false,text:''};
const taskRow=r=>'<fieldset data-task-row><legend>协作任务</legend><div class="task-row-fields">'+
  '<label>角色<input data-role maxlength="80" required value="'+esc(r.role)+'"></label>'+
  '<label>负责人<input data-owner maxlength="80" placeholder="留空为我" value="'+esc(r.owner)+'"></label></div>'+
  '<label>任务说明<textarea data-description rows="3" maxlength="4000">'+esc(r.text)+'</textarea></label>'+
  '<div class="task-row-footer"><label class="task-require"><input type="checkbox" data-required'+(r.required?' checked':'')+'> 必需</label>'+
  '<button type="button" data-task-remove>移除</button></div></fieldset>';
export function taskRowsMarkup(){
  return '<div class="task-rows" data-task-rows></div><button type="button" data-task-add>＋ 添加协作者</button>'+
    '<p class="muted" data-template-warning aria-live="polite"></p>';
}
export const readTaskRows=form=>[...form.querySelectorAll('[data-task-row]')].map(row=>({
  role:row.querySelector('[data-role]').value.trim(),owner:row.querySelector('[data-owner]').value.trim(),
  required:row.querySelector('[data-required]').checked,text:row.querySelector('[data-description]').value
}));
function taskRowLabels(form){
  const rows=[...form.querySelectorAll('[data-task-row]')];
  rows.forEach((row,i)=>{
    row.querySelector('legend').textContent='协作任务 '+(i+1);
    const remove=row.querySelector('[data-task-remove]');
    remove.disabled=rows.length===1;
    remove.setAttribute('aria-label','移除第 '+(i+1)+' 项任务');
  });
  form.querySelector('[data-task-add]').disabled=rows.length>=24;
}
export function paintTaskRows(form,rows){
  form.querySelector('[data-task-rows]').innerHTML=rows.map(taskRow).join('');
  taskRowLabels(form);
}
export function attachTaskRows(form,rows){
  paintTaskRows(form,rows);
  const dirty=()=>{
    form.dataset.taskDirty='true';
    delete form.dataset.templatePending;
    form.querySelector('[data-template-warning]').textContent='';
  };
  form.addEventListener('input',e=>{if(e.target.name!=='template')dirty();});
  form.addEventListener('click',e=>{
    if(e.target.closest('[data-task-add]')){
      form.querySelector('[data-task-rows]').insertAdjacentHTML('beforeend',taskRow(emptyTask));
      taskRowLabels(form);dirty();
      form.querySelector('[data-task-row]:last-child [data-role]').focus();
    }
    const remove=e.target.closest('[data-task-remove]');
    if(remove&&!remove.disabled){remove.closest('[data-task-row]').remove();taskRowLabels(form);dirty();form.querySelector('[data-task-add]').focus();}
  });
}
export function fillTaskTemplate(form,id,fill){
  const warning=form.querySelector('[data-template-warning]');
  if(form.dataset.taskDirty&&form.dataset.templatePending!==id){
    form.dataset.templatePending=id;
    warning.textContent='有手动修改。再次点击才会替换当前表单。';
    return false;
  }
  fill();
  delete form.dataset.taskDirty;
  delete form.dataset.templatePending;
  warning.textContent='模板已填入，可以继续修改。';
  return true;
}