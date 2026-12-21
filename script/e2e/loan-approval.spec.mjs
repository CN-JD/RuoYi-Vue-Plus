import { submitWithReason } from './submission.mjs';
import { execFileSync } from 'node:child_process';
import { switchSQL } from '../definition/release-switch.mjs';
import { test, expect, button, login, dialog, request, row, visit } from './browser.mjs';

const api = '/erp/loan';
const sql = input => execFileSync(process.env.PILOT_FIXTURE_MYSQL,
  ['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'-N','-B','pilot'],{input,encoding:'utf8'}).trim();

test('统一任务与交接分离 · 退回重提、在途回退、两行部分归还及结清', async ({page,context}, info) => {
  test.setTimeout(180000);
  const change=(a,b)=>{
    const revision=Number(sql("SELECT revision FROM erp_document_release WHERE document_type='loan'"));
    expect(sql(switchSQL(a,b,revision,[1,2,3,4,5,6],'loan'))).toBe('1');
  };
  const enter=async (p,user)=>{
    await login(p,'pilot_'+user,['loan']);
    await visit(p,'loan');
  };
  const newPage=()=>context.browser().newPage({baseURL:info.project.use.baseURL});
  const reviewer=await newPage(), keeper=await newPage();
  const commit=(p,d,command,text)=>request(p,'GET',api+'/list',()=>
    request(p,'POST',d?api+'/'+d.id+'/'+command:api,()=>button(dialog(p),text).click()));
  const draft=async version=>{
    const purpose='交接-'+version+'-'+info.project.name;
    await button(page,'申请借用').click();
    const form=dialog(page);
    await form.getByPlaceholder('填写借用用途').fill(purpose);
    await form.getByPlaceholder('填写设备代码').fill('PC');
    await form.getByRole('spinbutton').fill('5');
    await button(form,'新增行').click();
    await form.getByPlaceholder('填写设备代码').last().fill('CAM');
    await form.getByRole('spinbutton').last().fill('1');
    const list=await commit(page,null,null,'保存');
    const doc=list.rows.find(d=>d.purpose===purpose);
    expect(doc.definitionVersion).toBe(version);
    return doc;
  };
  const submit=async d=>{
    await button(row(page,d.purpose),'提交').click();
    await commit(page,d,'submit','确认提交');
  };
  const task=async (p,d,history=false)=>{
    const list=await request(p,'GET','/workflow/task/pageByTask'+(history?'Finish':'Wait'),
      ()=>p.goto('/task/'+(history?'taskFinish':'taskWaiting')));
    const item=list.rows.find(t=>t.businessCode===String(d.id));
    expect(item).toBeTruthy();
    const detail=await request(p,'GET',api+'/task/'+item.id+'/'+(history?'view':'approval'),
      ()=>button(row(p,String(d.id)).first(),history?'查看':'办理').click());
    expect(detail.document.id).toBe(d.id);
    expect(detail.document.definitionVersion).toBe(d.definitionVersion);
    if(history) expect(detail.document.allowedActions).toEqual([]);
    await expect(dialog(p)).toContainText(d.purpose);
    await expect(button(dialog(p),'新增行')).toHaveCount(0);
    return detail;
  };
  const decide=async(d,label,command,note)=>{
    await task(reviewer,d);
    await button(dialog(reviewer),label).click();
    await dialog(reviewer).getByPlaceholder('填写意见').fill(note);
    await commit(reviewer,d,command,'确认'+label);
  };
  const flow=d=>sql("SELECT CONCAT(i.definition_id,':',i.flow_status,':',i.id) FROM flow_instance i JOIN erp_approval_instance a ON a.instance_id=i.id WHERE a.document_type='loan' AND a.document_id="+d.id);
  const state=d=>sql("SELECT CONCAT(status,':',version,':',(SELECT COUNT(*) FROM erp_loan_movement WHERE loan_id=l.id),':',(SELECT COALESCE(SUM(delta),0) FROM erp_loan_movement WHERE loan_id=l.id)) FROM erp_loan l WHERE id="+d.id);
  change(1,3);
  try {
    await enter(page,'borrower');
    const old=await draft(3);
    change(3,4);
    await submit(old);
    const previous=flow(old);
    expect(previous).toMatch(/^8311300:waiting:/);
    const d=await draft(4);
    await submit(d);
    const initial=flow(d);
    expect(initial).toMatch(/^8311400:waiting:/);
    change(4,5);
    const light=await draft(5);
    await submit(light);
    expect(sql("SELECT CONCAT(release_id,':',definition_id) FROM erp_approval_instance WHERE document_type='loan' AND document_id="+light.id)).toBe('5:8311400');
    change(5,1);
    await enter(reviewer,'reviewer');
    await decide(light,'核准借用','approve','摘要调整后办理');
    expect(flow(light)).toMatch(/^8311400:finish:/);
    await task(reviewer,light,true);
    await expect(dialog(reviewer).locator('.summary > span').first()).toContainText('借用人');
    await decide(old,'批准借用','approve','通过旧版');
    expect(flow(old)).toBe(previous.replace('waiting','finish'));
    expect(state(old)).toBe('APPROVED:3:0:0');
    await decide(d,'退回草稿','reject','核实设备');
    expect(flow(d)).toBe(initial.replace('waiting','back'));
    const returned=await task(page,d);
    expect(returned.document.allowedActions).toContain('edit');
    await button(dialog(page),'提交').click();
    await commit(page,d,'submit','确认提交');
    expect(flow(d)).toBe(initial);
    await reviewer.route('**/dev-api'+api+'/'+d.id+'/approve',async route=>{
      sql("CREATE TRIGGER fail_loan BEFORE INSERT ON erp_document_history FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='injected'");
      try {
        expect((await (await route.fetch()).json()).code).not.toBe(200);
        expect(flow(d)).toBe(initial);
        expect(state(d)).toBe('PENDING:4:0:0');
      } finally { sql('DROP TRIGGER fail_loan') }
      await route.continue();
    },{times:1});
    await decide(d,'核准借用','approve','同意交接');
    const finished=initial.replace('waiting','finish');
    expect(flow(d)).toBe(finished);
    expect(state(d)).toBe('APPROVED:5:0:0');
    const instance=finished.split(':')[2];
    const history=()=>sql("SELECT COUNT(*) FROM flow_his_task WHERE instance_id="+instance);
    const count=history();
    expect(sql("SELECT COUNT(*) FROM flow_task WHERE del_flag='0' AND instance_id="+instance)).toBe('0');
    await task(reviewer,d,true);
    await expect(button(dialog(reviewer),'整单借出')).toHaveCount(0);
    await enter(keeper,'keeper');
    const open=label=>button(row(keeper,d.purpose),label).click();
    await open('整单借出');
    await dialog(keeper).getByPlaceholder('填写交接凭据').fill('OUT-33');
    await commit(keeper,d,'issue','确认整单借出');
    expect(state(d)).toBe('ISSUED:6:2:6');
    let contested=false;
    await keeper.route('**/dev-api'+api+'/'+d.id+'/receive',async route=>{
      const headers=route.request().headers();
      const body=route.request().postDataJSON();
      const send=(node,key)=>route.fetch({headers:{...headers,'x-test-node':node,'idempotency-key':key}});
      const keys=[headers['idempotency-key'],'other_'+headers['idempotency-key']];
      expect((await (await route.fetch({postData:{...body,amount:6}})).json()).code).not.toBe(200);
      const responses=await Promise.all([send('A',keys[0]),send('B',keys[1])]);
      if(process.env.PILOT_SECOND_PORT) expect(responses.map(r=>r.headers()['x-pilot-node'])).toEqual(['A','B']);
      const results=await Promise.all(responses.map(r=>r.json()));
      const winner=results.findIndex(r=>r.code===200);
      expect(winner).toBeGreaterThanOrEqual(0);
      expect(results[1-winner].msg).toContain('版本冲突');
      const replay=await send('B',keys[winner]);
      expect(await replay.json()).toEqual(results[winner]);
      contested=true;
      await route.fulfill({response:replay});
    },{times:1});
    for(const [code,amount,expected] of [['PC',2,'PARTIAL:7:3:4'],['PC',3,'PARTIAL:8:4:1'],['CAM',1,'CLOSED:9:5:0']]){
      await open('登记归还');
      await row(dialog(keeper),code).filter({hasText:'选择此行'}).locator('.el-radio').click();
      await dialog(keeper).getByRole('spinbutton').fill(String(amount));
      await commit(keeper,d,'receive','确认登记归还');
      expect(state(d)).toBe(expected);
      expect(flow(d)).toBe(finished);
      expect(history()).toBe(count);
    }
    expect(contested).toBe(true);
    const closed=await task(reviewer,d,true);
    expect(closed.devices.map(line=>[line.deviceCode,line.issued,line.returned,line.remaining]).sort())
      .toEqual([['CAM',1,1,0],['PC',5,5,0]]);
    await expect(dialog(reviewer)).toContainText('待还 0 件');
    for(const text of ['核实设备','同意交接','OUT-33','已归清']) await expect(dialog(reviewer)).toContainText(text);
    expect(sql("SELECT COUNT(*) FROM erp_document_history WHERE document_type='loan' AND document_id="+d.id)).toBe('9');

    await visit(page,'loan');
    change(1,6);
    const signed=await draft(6);
    await submitWithReason(page,signed,api,sql,'note',['reason-one']);
    const pending=flow(signed);
    expect(pending).toMatch(/^8311600:waiting:/);
    change(6,1);
    await decide(signed,'退回草稿','reject','请补充');
    await visit(page,'loan');
    await submitWithReason(page,signed,api,sql,'note',['reason-one','reason-two']);
    expect(flow(signed)).toBe(pending);
    await decide(signed,'核准借用','approve','已核对说明');
    expect(flow(signed)).toBe(pending.replace('waiting','finish'));
    await task(reviewer,signed,true);
    await expect(dialog(reviewer).getByLabel('审批进度')).toContainText('审批人 ·');
    await expect(dialog(reviewer)).toContainText('reason-one');
    await expect(dialog(reviewer)).toContainText('reason-two');
  } finally {
    const active=Number(sql("SELECT active_version FROM erp_document_release WHERE document_type='loan'"));
    if(active!==1) change(active,1);
    await reviewer.close();
    await keeper.close();
  }
});
