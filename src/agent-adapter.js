// 本地规则模拟器。调用方传入经过裁剪的请求，适配器没有业务写入能力。
export function simulateAgent(request,{scenario='return',attempt,note=''}){
  const {requestId,demandId,kind,role,taskId,inputVersion,sourceRefs,payload}=request;
  const reply={schema:1,mode:'local-simulation',requestId,demandId,kind,role,taskId,inputVersion,attempt,
    status:'建议返回',suggestion:'',basis:sourceRefs.map(ref=>ref.sourceId),gaps:[],error:null};
  if(scenario==='error'){
    return {...reply,status:'模拟失败',error:{code:'SIM_AGENT_UNAVAILABLE',message:'本地模拟适配器暂不可用，可用同一请求号重试',retryable:true}};
  }
  if(scenario==='missing'){
    return {...reply,status:'待补充',gaps:[kind==='product'?'补充适用工况或拟核对的合规文件版本':
      kind==='factory'?'补充样件数量或期望到货窗口':'补充目标市场或本次询价目的']};
  }
  if(scenario!=='return') throw new Error('未知的本地模拟场景');
  const extra=note?'\n\n人工补充（待核）\n'+note:'';
  if(kind==='organize'){
    reply.suggestion=['建议整理稿 · '+payload.title,'请核对来源后拆分已知要求与待确认项。',
      ...payload.excerpts.map(x=>'['+x.sourceId+'] '+x.text),
      ...payload.specs.map(([label,value])=>label+'：'+value),
      ...payload.checks.map(x=>'待核 · '+x)].join('\n').slice(0,3300)+extra;
    reply.gaps=['确认原话摘录是否完整，报价与交付承诺由人工审核'];
  } else {
    const guidance=kind==='product'?'回填时标记适用／待核，并附文件编号、版本和覆盖范围。':'回填时分开记录样件、量产可供量、配件清单及预计交期。';
    reply.suggestion='建议确认稿 · '+role+'\n'+payload.confirmation.slice(0,3290)+'\n\n'+guidance+extra;
    reply.gaps=[kind==='product'?'文件版本、测试证据和适用边界待人工核验':'可供量、两档价格及样件交期待工厂或采购确认'];
  }
  return reply;
}