import { submitWithReason } from './submission.mjs';
import { execFileSync } from 'node:child_process';
import { switchSQL } from '../definition/release-switch.mjs';
import { test, expect, button, login, dialog, request, row, visit } from './browser.mjs';

const api = '/erp/stocktake';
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

test('库存盘点 · 在途回退、库存过期整单回滚、复盘调账', async ({page,context}, info) => {
  test.setTimeout(180000);
  const change=(a,b)=>{
    const revision=Number(sql("SELECT revision FROM erp_document_release WHERE document_type='stocktake'"));
    expect(sql(switchSQL(a,b,revision,[1,2,3,4],'stocktake'))).toBe('1');
  };
  const enter=async (p,user)=>{
    await login(p,'pilot_'+user,['stocktake']);
    await visit(p,'stocktake');
  };
  const newPage=()=>context.browser().newPage({baseURL:info.project.use.baseURL});
  const reviewer=await newPage();
  const commit=(p,d,command,text)=>request(p,'GET',api+'/list',()=>
    request(p,'POST',d?api+'/'+d.id+'/'+command:api,()=>button(dialog(p),text).click()));
  const draft=async version=>{
    const purpose='盘点-'+version+'-'+info.project.name;
    await button(page,'库存盘点').click();
    const form=dialog(page);
    await form.getByPlaceholder('填写盘点说明').fill(purpose);
    const date=form.locator('.el-date-editor input').first();
    await date.fill('2026-01-01');
    await date.press('Enter');
    await select(page,'打印纸');
    await button(form,'新增行').click();
    await select(page,'墨盒');
    await form.getByRole('spinbutton').first().fill('0');
    await form.getByRole('spinbutton').last().fill(version===4?'16':'15');
    await form.getByRole('spinbutton').last().blur();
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
  const flow=d=>sql("SELECT CONCAT(i.definition_id,':',i.flow_status,':',i.id) FROM flow_instance i JOIN erp_approval_instance a ON a.instance_id=i.id WHERE a.document_type='stocktake' AND a.document_id="+d.id);
  const balances=()=>sql("SELECT GROUP_CONCAT(quantity ORDER BY sku_code) FROM erp_stock");
  await enter(page,'counter');
  sql("UPDATE erp_stock SET quantity=IF(sku_code='A',20,10),revision=revision+1");
  change(1,2);
  try {
    const d=await draft(2);
    change(2,1);
    await submit(d);
    const initial=flow(d);
    expect(initial).toMatch(/^8331200:waiting:/);
    await enter(reviewer,'checker');
    const detail=await task(reviewer,d);
    expect(detail.items.map(x=>[x.bookQty,x.counted])).toEqual([[20,0],[10,15]]);
    sql("UPDATE erp_stock SET quantity=9,revision=revision+1 WHERE sku_code='B'");
    await button(dialog(reviewer),'复核并调账').click();
    await dialog(reviewer).getByPlaceholder('填写意见').fill('核对');
    const [res]=await Promise.all([reviewer.waitForResponse(r=>r.url().endsWith('/'+d.id+'/approve')),
      button(dialog(reviewer),'确认复核并调账').click()]);
    expect((await res.json()).msg).toContain('库存已变化');
    expect(balances()).toBe('20,9');
    expect(flow(d)).toBe(initial);
    expect(sql("SELECT COUNT(*) FROM erp_idempotency WHERE document_id="+d.id)).toBe('2');
    await decide(d,'退回草稿','reject','重新清点');
    await visit(page,'stocktake');
    await button(row(page,d.purpose),'编辑').click();
    const form=dialog(page);
    await form.getByRole('button',{name:'删除'}).last().click();
    await button(form,'新增行').click();
    await select(page,'墨盒');
    await form.getByRole('spinbutton').last().fill('14');
    await form.getByRole('spinbutton').last().blur();
    await request(page,'GET',api+'/list',()=>button(form,'保存').click());
    await submit(d);
    await decide(d,'复核并调账','approve','复盘无误');
    expect(balances()).toBe('0,14');
    expect(flow(d)).toBe(initial.replace('waiting','finish'));
    expect(sql("SELECT GROUP_CONCAT(action_code ORDER BY version) FROM erp_document_history WHERE document_type='stocktake' AND document_id="+d.id)).toBe('add,submit,reject,edit,submit,approve');
    const done=await task(reviewer,d,true);
    expect(done.document.status).toBe('POSTED');
    expect(done.items[1].bookQty).toBe(9);
    await visit(page,'stocktake');
    change(1,2);
    change(2,3);
    const light=await draft(3);
    await submit(light);
    expect(sql("SELECT CONCAT(release_id,':',definition_id) FROM erp_approval_instance WHERE document_type='stocktake' AND document_id="+light.id)).toBe('3:8331200');
    change(3,1);
    await decide(light,'确认盘点差异','approve','复用旧图');
    expect(flow(light)).toMatch(/^8331200:finish:/);
    expect(balances()).toBe('0,15');
    await task(reviewer,light,true);

    await visit(page,'stocktake');
    change(1,4);
    const signed=await draft(4);
    await submitWithReason(page,signed,api,sql,'note',['reason-one']);
    const pending=flow(signed);
    expect(pending).toMatch(/^8331400:waiting:/);
    change(4,1);
    await decide(signed,'确认盘点差异','approve','已核对说明');
    expect(flow(signed)).toBe(pending.replace('waiting','finish'));
    await task(reviewer,signed,true);
    await expect(dialog(reviewer).getByLabel('审批进度')).toContainText('审批人 ·');
    await expect(dialog(reviewer)).toContainText('reason-one');
    expect(balances()).toBe('0,16');
  } finally {
    const active=Number(sql("SELECT active_version FROM erp_document_release WHERE document_type='stocktake'"));
    if(active!==1) change(active,1);
    await reviewer.close();
  }
});
