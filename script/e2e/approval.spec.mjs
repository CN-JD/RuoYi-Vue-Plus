import { submitWithReason } from './submission.mjs';
import { execFileSync } from 'node:child_process';
import { switchSQL } from '../definition/release-switch.mjs';
import { test, expect, button, login, dialog, request, row, visit } from './browser.mjs';

const api = '/erp/requisition';
const save = async (page, method, path) => request(page,'GET',api+'/list',() =>
  request(page,method,path,() => button(dialog(page),'保存草稿').click()));
async function select(page, name) {
  const input = dialog(page).locator('.el-select').last().getByRole('combobox');
  await dialog(page).locator('.el-select').last().click();
  await expect(input).toHaveAttribute('aria-expanded','true');
  const panel = await input.getAttribute('aria-controls');
  await page.locator('#' + panel).getByRole('option',{name:new RegExp(name)}).click();
  await expect(input).toHaveAttribute('aria-expanded','false');
}
async function action(page, code, id, label, command) {
  await button(row(page,code),label).click();
  const box = page.locator('.el-message-box:visible');
  if (command === 'reject') {
    await box.locator('input').fill('   ');
    await box.locator('.el-button--primary').click();
    await expect(box).toContainText('请输入驳回原因');
    await box.locator('input').fill('请补充');
  }
  if (command === 'approve') await box.locator('input').fill('用途已核对');
  await request(page,'GET',api+'/list',() => request(page,'POST',api+'/'+id+'/'+command,() =>
    box.locator('.el-button--primary').click()));
}
async function enter(page, user) {
  await login(page,'pilot_'+user,['requisition']);
  await visit(page,'requisition');
}

const sql = input => execFileSync(process.env.PILOT_FIXTURE_MYSQL,
  ['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'-N','-B','pilot'],{input,encoding:'utf8'}).trim();

test('统一任务 · 两版流程、跨模块回滚、退回重提、并发与已办', async ({page,context},info) => {
  test.setTimeout(180000);
  const reviewer = await context.browser().newPage({baseURL:info.project.use.baseURL});
  const change = (from,to) => {
    const revision = Number(sql("SELECT revision FROM erp_document_release WHERE document_type='requisition'"));
    expect(sql(switchSQL(from,to,revision,[1,2,3,4,5,6],'requisition'))).toBe('1');
  };
  let sequence=0;
  const draft = async version => {
    const reason = '流程'+version+'-'+(++sequence)+'-'+info.project.name;
    await button(page,'新增申请').click();
    await dialog(page).getByPlaceholder('填写领用事由').fill(reason);
    await select(page,'打印纸');
    const doc = (await save(page,'POST',api)).rows.find(d=>d.reason===reason);
    expect(doc.definitionVersion).toBe(version);
    return doc;
  };
  const submit = d=> action(page,d.documentNo,d.id,'提交','submit');
  const state = d=>sql("SELECT CONCAT(i.definition_id,':',i.flow_status) FROM flow_instance i JOIN erp_approval_instance a ON i.id=a.instance_id WHERE a.document_id="+d.id);
  const open = async (d,history=false)=>{
    const list=await request(reviewer,'GET','/workflow/task/pageByTask'+(history?'Finish':'Wait'),
      ()=>reviewer.goto('/task/'+(history?'taskFinish':'taskWaiting')));
    const item=list.rows.find(t=>t.businessCode===d.documentNo || t.businessTitle===d.documentNo);
    expect(item,JSON.stringify(list.rows).slice(0,600)).toBeTruthy();
    await request(reviewer,'GET',api+'/task/'+item.id+'/'+(history?'view':'approval'),
      ()=>button(row(reviewer,d.documentNo).first(),history?'查看':'办理').click());
    await expect(dialog(reviewer)).toContainText(d.documentNo);
    await expect(button(dialog(reviewer),'新增行')).toHaveCount(0);
    await expect(dialog(reviewer).locator('textarea:enabled,input:enabled')).toHaveCount(0);
    return item.id;
  };
  const decide = async (d,label,command)=>{
    await button(dialog(reviewer),label).click();
    const box=reviewer.locator('.el-message-box:visible');
    await box.locator('.el-button--primary').click();
    await expect(box).toContainText(command==='reject'?'请输入驳回原因':'请输入审批意见');
    await box.locator('input').fill(command==='reject'?'请补充':'已核对');
    await request(reviewer,'GET',api+'/list',()=>request(reviewer,'POST',api+'/'+d.id+'/'+command,
      ()=>box.locator('.el-button--primary').click()));
  };
  change(1,3);
  try {
    await enter(page,'applicant');
    const old=await draft(3);
    change(3,4);
    let rolled=false;
    const snapshot = d=>sql("SELECT CONCAT(status,':',version,':',(SELECT COUNT(*) FROM erp_document_history WHERE document_id=r.id),':',(SELECT COUNT(*) FROM erp_idempotency WHERE document_id=r.id)) FROM erp_requisition r WHERE id="+d.id);
    const inject = async (route,table)=>{
      sql("CREATE TRIGGER fail_audit BEFORE INSERT ON "+table+" FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='injected'");
      try {
        expect((await (await route.fetch()).json()).code).not.toBe(200);
      } finally {sql('DROP TRIGGER fail_audit')}
    };
    await page.route('**/dev-api'+api+'/'+old.id+'/submit',async route=>{
      const before=snapshot(old);
      for(const table of ['erp_approval_instance','erp_document_history']){
        await inject(route,table);
        expect(sql("SELECT COUNT(*) FROM flow_instance WHERE business_id='doc:requisition:"+old.id+"'")).toBe('0');
        expect(state(old)).toBe('');
        expect(snapshot(old)).toBe(before);
      }
      const accepted=await route.fetch();
      const replay=await route.fetch();
      expect(await replay.json()).toEqual(await accepted.json());
      rolled=true;
      await route.fulfill({response:replay});
    },{times:1});
    await submit(old);
    expect(rolled).toBe(true);
    expect(state(old)).toBe('8301300:waiting');
    const next=await draft(4);
    await submit(next);
    change(4,5);
    const light=await draft(5);
    await submit(light);
    expect(sql("SELECT CONCAT(release_id,':',definition_id) FROM erp_approval_instance WHERE document_type='requisition' AND document_id="+light.id)).toBe('5:8301400');
    change(5,1);
    await enter(reviewer,'approver');
    await open(light);
    await decide(light,'确认领用','approve');
    expect(state(light)).toBe('8301400:finish');
    await open(light,true);
    await expect(dialog(reviewer)).toContainText('确认领用');
    await open(old);
    await decide(old,'驳回','reject');
    expect(state(old)).toBe('8301300:back');
    const returned=await request(page,'GET','/workflow/task/pageByTaskWait',()=>page.goto('/task/taskWaiting'));
    const applicantTask=returned.rows.find(t=>t.businessCode===old.documentNo);
    expect(applicantTask).toBeTruthy();
    await request(page,'GET',api+'/task/'+applicantTask.id+'/approval',
      ()=>button(row(page,old.documentNo),'办理').click());
    await button(dialog(page),'编辑').click();
    await expect(button(dialog(page),'新增行')).toBeVisible();
    await dialog(page).getByPlaceholder('填写领用事由').fill(old.reason+'补充');
    await save(page,'PUT',api+'/'+old.id);
    await submit(old);
    await open(old);
    await decide(old,'批准领用','approve');
    expect(state(old)).toBe('8301300:finish');
    const taskId=await open(next);
    let contested=false;
    await reviewer.route('**/dev-api'+api+'/'+next.id+'/approve',async route=>{
      const body=route.request().postDataJSON();
      const generic=await route.fetch({url:new URL('/dev-api/workflow/task/completeTask',route.request().url()).href,postData:{taskId,message:'确认'}});
      expect((await generic.json()).msg).toContain('绑定的业务单据');
      for (const data of [{...body,opinion:'  '},{...body,reason:'修改'},{...body,items:[]}]){
        expect((await (await route.fetch({postData:data})).json()).code).not.toBe(200);
      }
      for(const [simulate,restore] of [
        ["DELETE FROM sys_user_group_member WHERE group_code='ERP_APPROVER' AND user_id=9402",
          "INSERT INTO sys_user_group_member VALUES ('ERP_APPROVER',9402)"],
        ["UPDATE flow_skip SET next_node_code='intermediate' WHERE id=8301407",
          "UPDATE flow_skip SET next_node_code='end' WHERE id=8301407"],
        ["UPDATE flow_instance SET flow_status='termination' WHERE business_id='doc:requisition:"+next.id+"'",
          "UPDATE flow_instance SET flow_status='waiting' WHERE business_id='doc:requisition:"+next.id+"'"]
      ]) {
        sql(simulate);
        try { expect((await (await route.fetch()).json()).code).not.toBe(200) }
        finally { sql(restore) }
      }
      const before=snapshot(next);
      await inject(route,'erp_document_history');
      expect(snapshot(next)).toBe(before);
      expect(state(next)).toBe('8301400:waiting');
      expect(sql("SELECT COUNT(*) FROM flow_task WHERE id="+taskId+" AND del_flag='0'")).toBe('1');
      expect(sql("SELECT COUNT(*) FROM flow_his_task WHERE task_id="+taskId)).toBe('0');
      const headers=route.request().headers();
      const send=(node,key)=>route.fetch({headers:{...headers,'x-test-node':node,'idempotency-key':key}});
      const keys=[headers['idempotency-key'],'other_'+headers['idempotency-key']];
      const responses=await Promise.all([send('A',keys[0]),send('B',keys[1])]);
      if(process.env.PILOT_SECOND_PORT) expect(responses.map(r=>r.headers()['x-pilot-node'])).toEqual(['A','B']);
      const results=await Promise.all(responses.map(r=>r.json()));
      const winner=results.findIndex(r=>r.code===200);
      expect(winner,JSON.stringify(results)).toBeGreaterThanOrEqual(0);
      expect(results[1-winner].code).not.toBe(200);
      const replay=await send('B',keys[winner]);
      expect(await replay.json()).toEqual(results[winner]);
      contested=true;
      await route.fulfill({response:replay});
    },{times:1});
    await decide(next,'核准领用','approve');
    expect(contested).toBe(true);
    expect(state(next)).toBe('8301400:finish');
    expect(sql("SELECT COUNT(*) FROM flow_his_task WHERE task_id="+taskId)).toBe('1');
    expect(snapshot(next)).toBe('APPROVED:3:3:3');
    await open(next,true);
    await expect(dialog(reviewer)).toContainText('仅供查看');
    await expect(dialog(reviewer)).toContainText('已核对');
    await expect(button(dialog(reviewer),'核准领用')).toHaveCount(0);
    expect(sql("SELECT COUNT(*) FROM erp_approval_instance WHERE document_type='loan' AND document_id="+next.id)).toBe('0');

    await visit(page,'requisition');
    change(1,6);
    const signed=await draft(6);
    await submitWithReason(page,signed,api,sql,'opinion',['reason-one']);
    expect(state(signed)).toBe('8301600:waiting');
    change(6,1);
    await open(signed);
    await decide(signed,'确认领用','approve');
    expect(state(signed)).toBe('8301600:finish');
    await open(signed,true);
    await expect(dialog(reviewer).getByLabel('审批进度')).toContainText('审批人 ·');
    await expect(dialog(reviewer)).toContainText('reason-one');
    change(1,3);
    await visit(page,'requisition');
    const race=await draft(3);
    await submit(race);
    await open(race);
    await button(dialog(reviewer),'批准领用').click();
    await reviewer.locator('.el-message-box:visible input').fill('核对无误');
    await button(row(page,race.documentNo),'撤回').click();
    await page.route('**/dev-api'+api+'/'+race.id+'/withdraw',route=>route.continue({
      headers:{...route.request().headers(),'x-test-node':'A'}
    }),{times:1});
    const commit = async (p,op)=>{
      const response=p.waitForResponse(r=>r.url().endsWith(api+'/'+race.id+'/'+op));
      await p.locator('.el-message-box:visible .el-button--primary').click();
      return (await response).json();
    };
    const results=await Promise.all([commit(page,'withdraw'),commit(reviewer,'approve')]);
    expect(results.filter(r=>r.code===200)).toHaveLength(1);
    const recalled=results[0].code===200;
    expect(state(race)).toBe(recalled?'8301300:cancel':'8301300:finish');
    expect(snapshot(race)).toBe((recalled?'DRAFT':'APPROVED')+':3:3:3');
    await expect(button(row(page,race.documentNo),'撤回')).toHaveCount(0);
    if(recalled) await action(page,race.documentNo,race.id,'作废','void');
    const withdrawn=await draft(3);
    await submit(withdrawn);
    await action(page,withdrawn.documentNo,withdrawn.id,'撤回','withdraw');
    expect(state(withdrawn)).toBe('8301300:cancel');
    await action(page,withdrawn.documentNo,withdrawn.id,'作废','void');
    expect(sql("SELECT COUNT(*) FROM flow_task t JOIN erp_approval_instance a ON t.instance_id=a.instance_id WHERE t.del_flag='0' AND a.document_id="+withdrawn.id)).toBe('0');
  } finally {
    const active=Number(sql("SELECT active_version FROM erp_document_release WHERE document_type='requisition'"));
    if(active!==1) change(active,1);
    await reviewer.close();
  }
});
