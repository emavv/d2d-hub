export function inbound(channel,device,version) {
  return {channel,device,externalId:'DEMO-IN-'+version,client:'虚构演练联系人',
    title:'工作坊资料交接演练',priority:'普通',summary:'核对文件版本与交接目录',
    text:'请准备讲义和签到清单，并注明每份文件的修订日期。'};
}
export function syncResult(system, choice) {
  return {system,ok:choice==='success'};
}
