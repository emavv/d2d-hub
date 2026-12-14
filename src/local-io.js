import {command,channels} from './domain.js';
export const localExampleCSV="标题,原话,客户,渠道,消息号\n社区活动交接,请确认活动当天的签到和布置清单,虚构活动组,会议,DEMO-M-01\n交付归档文档,请回传核对过的文件目录,虚构资料组,企微,DEMO-W-02\n无障碍入口核对,请核实入口与指引标识,虚构场地组,电话,DEMO-P-03\n重复会议记录,请确认活动当天的签到和布置清单,虚构活动组,会议,DEMO-M-01";
export const tableFields={title:'标题',text:'原话',client:'客户',channel:'渠道',externalId:'消息号'};
export function parseLocalTable(input){
  const raw=input.replace(/^\uFEFF/,'');
  if(!raw.trim()||raw.length>300000)throw Error('请粘贴 300 KB 以内的表格');
  const separator=raw.split(/\r?\n/,1)[0].includes('\t')?'\t':',';
  const rows=[];
  let row=[],cell='',quoted=false;
  for(let i=0;i<raw.length;i++){
    const ch=raw[i];
    if(quoted){
      if(ch==='"'&&raw[i+1]==='"'){cell+='"';i++;}
      else if(ch==='"')quoted=false;
      else cell+=ch;
    }else if(ch==='"'&&!cell)quoted=true;
    else if(ch===separator){row.push(cell);cell='';}
    else if(ch==='\n'||ch==='\r'){
      if(ch==='\r'&&raw[i+1]==='\n')i++;
      row.push(cell);rows.push(row);row=[];cell='';
    }else cell+=ch;
  }
  if(quoted)throw Error('存在未闭合的带引号单元格');
  if(row.length||cell)rows.push([...row,cell]);
  const header=rows.shift()||[];
  if(header.length>32||rows.length>500||!rows.length)throw Error('需要表头和 1–500 行数据，最多 32 列');
  return {header:header.map(x=>x.trim()),rows};
}
export function inspectLocalImport(db,table,mapping){
  const keys=new Set(db.demands.flatMap(d=>d.sources.filter(s=>s.externalId).map(s=>s.channel+'\0'+s.externalId)));
  const normal=s=>s.toLowerCase().replace(/[\s\p{P}]/gu,'');
  const texts=new Set(db.demands.flatMap(d=>d.sources.map(s=>normal(s.text))).filter(Boolean));
  return table.rows.map((row,i)=>{
    const entry=Object.fromEntries(Object.keys(tableFields).map(k=>[k,mapping[k]===''?'':(row[Number(mapping[k])]??'').trim()]));
    entry.channel=entry.channel||'待补渠道';
    let error='';
    if(!entry.text&&entry.title)entry.text=entry.title;
    if(!entry.text)error='缺少标题和原话';
    else if(entry.text.length>4000||[entry.title,entry.client,entry.externalId].some(s=>s.length>160))error='字段超过长度';
    else if(!channels.includes(entry.channel))error='渠道不在当前列表';
    else if(entry.externalId&&keys.has(entry.channel+'\0'+entry.externalId))error='来源和消息号已存在';
    const comparable=normal(entry.text);
    const similar=Boolean(comparable&&[...texts].some(t=>t===comparable||Math.min(t.length,comparable.length)>=12&&(t.includes(comparable)||comparable.includes(t))));
    if(!error){if(entry.externalId)keys.add(entry.channel+'\0'+entry.externalId);texts.add(comparable);}
    return {number:i+2,entry,error,similar};
  });
}
export function importLocalRows(db,table,mapping){
  const rows=inspectLocalImport(db,table,mapping).filter(x=>!x.error);
  let value=db;
  for(const {entry} of rows)value=command(value,'create',{...entry,device:'电脑'}).db;
  return {db:value,count:rows.length};
}
export function makeLocalCSV(demands){
  const cell=value=>{
    const raw=String(value??'');
    const safe=/^[\s\u0000-\u0020\uFEFF]*[=+@-]|^[\t\r\n]/.test(raw)?"'"+raw:raw;
    return '"'+safe.replace(/"/g,'""')+'"';
  };
  return '\uFEFF'+[['需求号','标题','客户','渠道','状态','目标','期限','验收'],...demands.map(d=>[d.id,d.title,d.client,d.sources[0].channel,d.cancelled?'已取消':d.state,d.plan?.goal,d.plan?.due,d.plan?.criteria])]
    .map(row=>row.map(cell).join(',')).join('\r\n');
}