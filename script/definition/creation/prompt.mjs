import { readExample } from '../view.mjs'
export const scenarios={
  requisition:'创建办公物品领用申请。填写申请日期、领用事由，选择物品并填写数量。同部门另一位有权限的审批人办理。希望调整详情摘要和批准操作，意见规则还没定。',
  'equipment-loan':'创建设备借用归还单，批准后由保管员借出，一单多台，可能分多次归还。同一行两人同时归还，怎么判断已归清？'
}
const string={type:'string'}
const list=items=>({type:'array',items})
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
export const askSchema=obj({questions:list(string),risks:list(string)})
export function ask(name,requirement) {
  const focus=name==='requisition'?'必须分别问详情摘要字段顺序、批准按钮文字、批准意见是否必填。其他沿用模板，不询问日期格式。':
    '必须问借出时点、累计按行归还与结清条件、并发超还处理。列出事务和幂等风险。'
  return '你是业务分析师。只澄清尚未确定的需求，列出2到4个具体中文问题和风险。不要替用户决策。'+focus+
    '返回 {"questions":["问题"],"risks":["风险"]}。业务类型：'+readExample(name).application.label+'。需求：'+requirement
}
// Only fixed targets can be proposed. Native outcome mappings remain immutable.
export function routePrompt(ctx){
  const {states,actions}=readExample(ctx.name).lifecycle
  const candidates=Object.entries(actions).filter(([,a])=>typeof a.to==='string'&&a.to!=='$same')
  const schema=obj(Object.fromEntries(candidates.map(([k])=>[k,{enum:Object.keys(states)}])))
  const prompt='根据需求为每个动作选择一个成功后目标状态。输出 JSON 对象，键是下列动作英文键，值是状态英文键。'+
    '新建为草稿，提交后待审批。撤回回到草稿。批准与借出是两个不同的操作。'+
    JSON.stringify({需求:ctx.requirement,答复:ctx.answers,状态:states,动作:Object.fromEntries(candidates.map(([k,a])=>[k,a.label]))})
  return {schema,prompt}
}

export function draftPrompt(name,requirement,answers) {
  const d=readExample(name), form=d.views.form
  const table=Object.values(form.tables)[0]
  const actions=Object.keys(d.lifecycle.actions)
  const fields=form.fields,columns=table.columns,summary=form.summary
  const schema=obj({fields:list({enum:fields}),columns:list({enum:columns}),summary:list({enum:summary}),
    approveLabel:string,opinion:{enum:['required','optional']},
    workflow:list({enum:actions}),tests:list(obj({action:{enum:actions},scenario:string,expected:string}))})
  const flow=Object.fromEntries(Object.entries(d.lifecycle.actions).map(([k,a])=>[k,[a.label,a.from,a.to]]))
  const labels=Object.fromEntries(Object.entries(d.entities[d.application.root].fields).map(([k,f])=>[k,f.label??k]))
  return {schema,prompt:'你是表单设计师。根据需求和澄清答复，生成完整表单布局、动作清单及业务测试草稿。'+
    '每个数组保留各自目录里的全部英文键各一次。fields、columns默认沿用原顺序，summary按答复排序。'+
    'workflow包含所有动作英文键。approveLabel填中文批准按钮名，opinion表示批准意见必填required或选填optional。'+
    'tests写3个具体中文场景，覆盖批准正常、异常和关键业务边界。'+
    '格式 {"fields":[],"columns":[],"summary":[],"approveLabel":"","opinion":"","workflow":[],"tests":[{"action":"","scenario":"","expected":""}]}。'+
    JSON.stringify({目录:{fields,columns,summary,labels,workflow:actions,flow},需求:requirement,答复:answers})}
}
