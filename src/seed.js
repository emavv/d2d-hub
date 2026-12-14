import {apply,roles} from './domain.js';
const cases=[
  ['DEMO-A 展示模块','待确认','Alibaba','请提供展台模块的接口图纸，并分批准备样件。','核对接口兼容条件','向工厂确认两批样件、套装清单与交期'],
  ['DEMO-A 展台补充','已归集','Email','台架预留两个孔位，请补交接口图纸。','接口图纸'],
  ['演练展示架','已分发','Facebook','需要能够单独搬运的展示架。','核对配件可供日期'],
  ['演练灯箱','待拆解','X','请提供两种照明布置。','核对电源适用条件'],
  ['演练通行牌','已挂起','手工','通行牌尺寸等待补充。','核对位置'],
  ['演练标签换版','已分发','Email','请核对两种标签的可读性。','核对文件版次'],
  ['演练说明页','待确认','Alibaba','需要便于打印的说明页。','核对排版'],
  ['演练工具整理','已归集','Facebook','需要两层工具收纳。','核对尺寸'],
  ['演练台账交接','已分发','Alibaba','请同时交接登记表和说明。','核对登记表'],
  ['演练包装交接','已分发','手工','按清单接收演练包装。','核对清单'],
  ['演练空间布置','待确认','X','库位需另留通道。','核对平面图'],
  ['演练多语导览','已归集','Email','展示区导览需要两种语言。','核对术语'],
  ['演练测试计划','待拆解','手工','请梳理验证顺序。','核对记录格式'],
  ['演练展签更换','待确认','Facebook','展签需支持频繁更换。','核对固定方式'],
  ['演练无关消息','噪声','X','这是一条模拟的无关推广。','']
];
const fixtures=cases.map(([title,state,channel,text,...checks],i)=>[
  i===1?'虚构布展组':'虚构演练组 '+(i+1),title,state,channel,['电脑','手机','平板'][i%3],
  new Date(Date.UTC(2030,3,10-i%7,8+i%9,i*3)).toISOString(),
  channel==='手工'?'':'DEMO-'+(i===1?'MAIL':channel.toUpperCase())+'-'+String(i+1).padStart(2,'0'),
  text,title,[i===0?['配件接口','演示支架']:['记录','演练']],checks.filter(Boolean)
]);
export function seed() {
  const db={version:1,next:121,demands:[],relations:[]};
  fixtures.forEach(([client,title,state,channel,device,received,externalId,text,summary,specs,checks],i)=>{
    const started=Date.parse(received);
    let elapsed=0;
    const time=()=>new Date(started+elapsed*60000).toISOString();
    const id=apply(db,'create',{client,title,channel,device,externalId,text,summary,specs,checks,priority:i===0?'高':'普通'},time());
    const edit=(minutes,action,data={})=>{elapsed+=minutes;apply(db,action,{id,...data},time());};
    if(i===0) for(const tag of ['展示','样件','演练']) edit(8,'tag',{tag});
    if(['已归集','待拆解','已分发'].includes(state)) edit(42+i*6,'collect');
    if(state==='待拆解') edit(96-i,'prepare');
    if(state==='已挂起') edit(95,'hold',{reason:'等待演练尺寸确认'});
    if(state==='噪声') edit(22,'noise',{reason:'与设备采购无关'});
    if(state==='已分发'){
      edit(150,'dispatch',{owner0:'演练成员甲',owner1:'演练成员乙',description0:'复核 '+specs[0].join(' · ')+'，'+checks[0],description1:'按客户数量核对样件、供期和出厂资料。'});
      for(const role of roles) edit(38,'start',{role});
      if(i===2) edit(375,'block',{role:'工厂',wait:'采购协查',reason:'演练配件尚未核实预计可用日'});
      if(i===5) edit(132,'sync',{system:'ERP',ok:false});
      if(i===8||i===9){
        for(const role of roles) edit(390,'complete',{role,conclusion:role==='工厂'?'样品与出库资料已复核':'配置、图纸和适用条件已复核'});
      }
      if(i===9) edit(1490,'deliver',{evidence:'模拟交付凭证 DEMO-HANDOFF-01 · 演练组已核对交接清单'});
    }
  });
  db.demands.reverse();
  return db;
}