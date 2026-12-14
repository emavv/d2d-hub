export const demoSystem='业务系统只读查询 · 未连接';
export const demoQueries={material:'按物料编码查物料',delivery:'按单号查交付进度'};
const demoFixtures={
  material:{'DEMO-A-KIT':{'物料名称':'DEMO-A 展示模块','演示规格':'展示用 / 台架','配置状态':'样件配置待复核'}},
  delivery:{'DEMO-HANDOFF-01':{'业务单号':'DEMO-HANDOFF-01','演示进度':'客户交接已登记','依据':'虚构项目的演示凭证'}}
};
// 本地服务可在将来实现相同的只读调用。此实现仅访问内置样例。
export function queryLocalDemo({kind,key}){
  if(!Object.hasOwn(demoQueries,kind)) throw new Error('请选择只读查询类型');
  const normalized=typeof key==='string'?key.trim().toUpperCase():'';
  if(!/^[A-Z0-9][A-Z0-9-]{0,47}$/.test(normalized)) throw new Error('请输入有效的演示编码或单号');
  const fields=Object.hasOwn(demoFixtures[kind],normalized)?demoFixtures[kind][normalized]:null;
  return {schema:1,system:'DemoInventory',mode:'local-simulation',connected:false,operation:kind,key:normalized,
    scope:'read-only',fields:fields?{...fields}:null,error:fields?null:{code:'SIM_QUERY_NOT_FOUND',message:'内置演示样例中没有该编号'}};
}