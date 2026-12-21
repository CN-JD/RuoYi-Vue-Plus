import {appendFileSync} from 'node:fs';

export const checks={
  required:'首次预览仅两项必填',name:'试跑拒绝空姓名',trial:'试跑指派 pilot_signer',
  draft:'申请人不可见草稿',publish:'申请人发布返回403，当前版本0且无申请',
  date:'V1拒绝空日期',self:'本人审批被拒，仍为待办修订1',opinion:'退回必须填意见',
  returned:'退回意见可见，修改重提',reason:'V2拒绝空事由',rollback:'切回V1',
  history:'已办显示修订姓名和批准结果',versions:'发布顺序1,2,1，仅事由改为必填',
  audit:'四单按1,1,2,1批准，十条动作及操作者一致'
};
for(const v of [1,2]){
  checks['missing'+v]='缺确认拒绝';
  checks['changed'+v]='确认后改稿拒绝';
  checks['stale'+v]='发布后旧凭据拒绝';
}
for(const [i,v] of [1,1,2,1].entries()){
  checks['submit'+i]='第'+(i+1)+'单V'+v+'指派 pilot_signer';
  checks['approve'+i]='第'+(i+1)+'单按V'+v+'办结';
}
export const special={prompt:'未选人时澄清且无草稿建议',proposal:'申请人生成建议返回403',offline:'本地模型已停止'};

export function recorder(ai){
  const base={sample:'visitor',variant:process.env.M81_VARIANT,operator:'automation',path:ai?'ai':'direct',round:Number(process.env.M80_ROUND||0),
    build:process.env.M80_BUILD||'untracked',attempt:process.env.M80_ATTEMPT||'standalone'};
  const file=process.env.PILOT_VISITOR+'/events.jsonl';
  const start=performance.now();
  let active='setup';
  function mark(action,result='pass',expected){
    active=action;
    appendFileSync(file,JSON.stringify({...base,ms:Math.round(performance.now()-start),at:new Date().toISOString(),action,result,expected})+'\n');
  }
  async function check(id,fn){
    const expected=checks[id]??special[id];
    if(!expected) throw Error('Unknown check '+id);
    mark(id,'start',expected);
    await fn();
    mark(id,'pass',expected);
  }
  function fail(error){
    // Never persist response bodies, headers or browser call logs.
    mark(active,'fail',error?.name==='TimeoutError'?'timeout':error?.matcherResult?'assertion':'execution');
  }
  return {mark,check,fail};
}
