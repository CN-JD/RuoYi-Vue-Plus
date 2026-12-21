import { submitWithReason } from './submission.mjs';
import { execFileSync } from 'node:child_process';
import { switchSQL } from '../definition/release-switch.mjs';
import { test, expect, button, login, dialog, request, row, visit } from './browser.mjs';

const api = '/erp/booking';
const sql = input => execFileSync(process.env.PILOT_FIXTURE_MYSQL,
  ['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'-N','-B','pilot'],{input,encoding:'utf8'}).trim();

async function select(page, name) {
  const input = dialog(page).locator('.el-select').last().getByRole('combobox');
  await dialog(page).locator('.el-select').last().click();
  await expect(input).toHaveAttribute('aria-expanded','true');
  const panel = await input.getAttribute('aria-controls');
  await page.locator('#' + panel).getByRole('option',{name:new RegExp(name)}).click();
  await expect(input).toHaveAttribute('aria-expanded','false');
}

test('会议室预约 · 版本回退、退回重提、跨单抢占与取消释放', async ({page,context}, info) => {
  test.setTimeout(180000);
  const change=(a,b)=>{
    const revision=Number(sql("SELECT revision FROM erp_document_release WHERE document_type='booking'"));
    expect(sql(switchSQL(a,b,revision,[1,2,3,4],'booking'))).toBe('1');
  };
  const enter=async (p,user)=>{
    await login(p,'pilot_'+user,['booking']);
    await visit(p,'booking');
  };
  const newPage=()=>context.browser().newPage({baseURL:info.project.use.baseURL});
  const reviewer=await newPage();
  const commit=(p,d,command,text)=>request(p,'GET',api+'/list',()=>
    request(p,'POST',d?api+'/'+d.id+'/'+command:api,()=>button(dialog(p),text).click()));
  const draft=async version=>{
    const purpose='预约-'+version+'-'+info.project.name;
    await button(page,'会议室预约').click();
    const form=dialog(page);
    await form.getByPlaceholder('填写会议主题').fill(purpose);
    const date=form.locator('.el-date-editor input').first();
    const day={chromium:16,webkit:17,firefox:18}[info.project.name];
    await date.fill('2035-05-'+(version===4?day+10:version===3?day+5:day));
    await date.press('Enter');
    await select(page,version===1?'小会议室':'大会议室');
    await button(form,'新增行').click();
    await select(page,'培训室');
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
  const flow=d=>sql("SELECT CONCAT(i.definition_id,':',i.flow_status,':',i.id) FROM flow_instance i JOIN erp_approval_instance a ON a.instance_id=i.id WHERE a.document_type='booking' AND a.document_id="+d.id);
  const slots=d=>sql("SELECT COUNT(*) FROM erp_room_slot WHERE booking_id="+d.id);
  const state=d=>sql("SELECT CONCAT(status,':',version) FROM erp_booking WHERE id="+d.id);
  await enter(page,'host');
  const a=await draft(1);
  change(1,2);
  try {
    await submit(a);
    const b=await draft(2);
    await submit(b);
    const first=flow(a), second=flow(b);
    expect(first).toMatch(/^8321100:waiting:/);
    expect(second).toMatch(/^8321200:waiting:/);
    change(2,3);
    const light=await draft(3);
    await submit(light);
    expect(sql("SELECT CONCAT(release_id,':',definition_id) FROM erp_approval_instance WHERE document_type='booking' AND document_id="+light.id)).toBe('3:8321200');
    change(3,1);
    await enter(reviewer,'scheduler');
    await decide(light,'确认预约','approve','复用旧图');
    expect(flow(light)).toMatch(/^8321200:finish:/);
    await task(reviewer,light,true);
    await expect(dialog(reviewer).locator('.summary > span').first()).toContainText('预约人');
    await decide(a,'退回草稿','reject','核实时间');
    expect(flow(a)).toBe(first.replace('waiting','back'));
    await task(page,a);
    await button(dialog(page),'提交').click();
    await commit(page,a,'submit','确认提交');
    expect(flow(a)).toBe(first);
    expect([slots(a),slots(b)]).toEqual(['0','0']);
    await task(reviewer,a);
    await button(dialog(reviewer),'批准并预约').click();
    await dialog(reviewer).getByPlaceholder('填写意见').fill('同意预约');
    const path=api+'/'+a.id+'/approve';
    let results;
    await reviewer.route('**/dev-api'+path,async route=>{
      const h=route.request().headers();
      const pair=await Promise.all([
        route.fetch({headers:{...h,'x-test-node':'A'}}),
        route.fetch({url:route.request().url().replace(path,api+'/'+b.id+'/approve'),
          headers:{...h,'x-test-node':'B','idempotency-key':'other_'+h['idempotency-key']},
          postData:{version:2,note:'核准场地'}})
      ]);
      results=await Promise.all(pair.map(r=>r.json()));
      await route.fulfill({response:pair[0]});
    },{times:1});
    await Promise.all([reviewer.waitForResponse(r=>r.url().endsWith(path)),button(dialog(reviewer),'确认批准并预约').click()]);
    expect(results.filter(r=>r.code===200),JSON.stringify(results)).toHaveLength(1);
    expect(results.find(r=>r.code!==200).msg).toContain('已被占用');
    const [win,lose]=results[0].code===200?[a,b]:[b,a];
    expect([slots(win),slots(lose)]).toEqual(['2','0']);
    expect(state(win)).toBe(win===a?'RESERVED:5':'RESERVED:3');
    expect(state(lose)).toBe(lose===a?'PENDING:4':'PENDING:2');
    const initial=d=>d===a?first:second;
    expect(flow(win)).toBe(initial(win).replace('waiting','finish'));
    expect(flow(lose)).toBe(initial(lose));
    await visit(page,'booking');
    await button(row(page,win.purpose),'取消预约').click();
    await dialog(page).getByPlaceholder('填写取消原因').fill('会议取消');
    await commit(page,win,'cancel','确认取消预约');
    expect(slots(win)).toBe('0');
    expect(flow(win)).toBe(initial(win).replace('waiting','finish'));
    await decide(lose,lose===a?'批准并预约':'核准并预约','approve','确认空闲');
    expect(slots(lose)).toBe('2');
    expect(flow(lose)).toBe(initial(lose).replace('waiting','finish'));
    const actions=d=>sql("SELECT GROUP_CONCAT(action_code ORDER BY version) FROM erp_document_history WHERE document_type='booking' AND document_id="+d.id);
    expect(actions(a)).toBe('add,submit,reject,submit,approve'+(win===a?',cancel':''));
    expect(actions(b)).toBe('add,submit,approve'+(win===b?',cancel':''));
    await task(reviewer,win,true);
    await expect(dialog(reviewer)).toContainText('会议取消');
    await task(reviewer,lose,true);

    await visit(page,'booking');
    change(1,4);
    const signed=await draft(4);
    await submitWithReason(page,signed,api,sql,'note',['reason-one']);
    const pending=flow(signed);
    expect(pending).toMatch(/^8321400:waiting:/);
    change(4,1);
    await decide(signed,'确认预约','approve','已核对说明');
    expect(flow(signed)).toBe(pending.replace('waiting','finish'));
    await task(reviewer,signed,true);
    await expect(dialog(reviewer).getByLabel('审批进度')).toContainText('审批人 ·');
    await expect(dialog(reviewer)).toContainText('reason-one');
    expect(slots(signed)).toBe('2');
  } finally {
    const active=Number(sql("SELECT active_version FROM erp_document_release WHERE document_type='booking'"));
    if(active!==1) change(active,1);
    await reviewer.close();
  }
});
