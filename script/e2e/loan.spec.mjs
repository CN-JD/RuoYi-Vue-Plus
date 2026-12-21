import { execFileSync } from 'node:child_process';
import { switchSQL } from '../definition/release-switch.mjs';
import { test, expect, button, login, dialog, request, row, visit } from './browser.mjs';

const api = '/erp/loan';
const sql = input => execFileSync(process.env.PILOT_FIXTURE_MYSQL,
  ['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'-N','-B','pilot'],{input,encoding:'utf8'}).trim();

test('三角色借还，回退保留在途规则，累计及历史一致', async ({page,context},info) => {
  const purpose = '借还-'+info.project.name;
  const revision = Number(sql("SELECT revision FROM erp_document_release WHERE document_type='loan' AND active_version=1;"));
  const switchTo = (a,b,r) => sql(switchSQL(a,b,r,[1,2],'loan'));
  const enter = async (p,user) => {
    await login(p,'pilot_'+user,['loan']);
    await visit(p,'loan');
  };
  await enter(page,'borrower');
  let id;
  const commit = (p,key,text) => request(p,'GET',api+'/list',() =>
    request(p,'POST',key ? api+'/'+id+'/'+key : api,()=>button(dialog(p),text).click()));
  const open = (p,label) => button(row(p,purpose),label).click();
  expect(switchTo(1,2,revision)).toBe('1');
  try {
    await button(page,'申请借用').click();
    await dialog(page).getByPlaceholder('填写借用用途').fill(purpose);
    await dialog(page).getByPlaceholder('填写设备代码').fill('PC');
    await dialog(page).getByRole('spinbutton').fill('5');
    const list = await commit(page,null,'保存');
    const doc = list.rows.find(d=>d.purpose===purpose);
    expect(doc.definitionVersion).toBe(2);
    id = doc.id;
    await open(page,'提交');
    await commit(page,'submit','确认提交');
  } finally {
    expect(switchTo(2,1,revision+1)).toBe('1');
  }
  expect(switchTo(1,2,revision)).toBe('0');
  const newPage = () => context.browser().newPage({baseURL:info.project.use.baseURL});
  const reviewer = await newPage(), keeper = await newPage();
  try {
    await enter(reviewer,'reviewer');
    await open(reviewer,'批准并签注');
    await button(dialog(reviewer),'确认批准并签注').click();
    await expect(reviewer.locator('.el-message')).toContainText('请填写意见');
    await dialog(reviewer).getByPlaceholder('填写意见').fill('同意借用');
    await commit(reviewer,'approve','确认批准并签注');
    await enter(keeper,'keeper');
    await open(keeper,'整单借出');
    await dialog(keeper).getByPlaceholder('填写交接凭据').fill('OUT-1');
    await commit(keeper,'issue','确认整单借出');
    // Two different intents compete for the same version. Replay the winner on the other node.
    let contested = false;
    await keeper.route('**/dev-api'+api+'/'+id+'/receive',async route => {
      const headers = route.request().headers();
      const send = (node,key) => route.fetch({headers:{...headers,'x-test-node':node,'idempotency-key':key}});
      const keys = [headers['idempotency-key'],'other_'+headers['idempotency-key']];
      const responses = await Promise.all([send('A',keys[0]),send('B',keys[1])]);
      if (process.env.PILOT_SECOND_PORT) expect(responses.map(r=>r.headers()['x-pilot-node'])).toEqual(['A','B']);
      const results = await Promise.all(responses.map(r=>r.json()));
      const winner = results.findIndex(r=>r.code===200);
      expect(winner).toBeGreaterThanOrEqual(0);
      expect(results[1-winner].msg).toContain('版本冲突');
      const replay = await send('B',keys[winner]);
      expect(await replay.json()).toEqual(results[winner]);
      contested = true;
      await route.fulfill({response:replay});
    },{times:1});
    for (const amount of [2,1,2]) {
      await open(keeper,'登记归还');
      await dialog(keeper).getByRole('spinbutton').fill(String(amount));
      await commit(keeper,'receive','确认登记归还');
    }
    expect(contested).toBe(true);
    await visit(page,'loan');
    await expect(row(page,purpose)).toContainText('已归清');
    await open(page,'查看');
    await expect(dialog(page)).toContainText('待还 0 件');
    await expect(dialog(page)).toContainText('同意借用');
    await expect(dialog(page).locator('.el-timeline-item')).toHaveCount(7);
    expect(sql(`SELECT COUNT(*), SUM(delta), SUM(IF(delta<0,-delta,0)) FROM erp_loan_movement WHERE loan_id=${id};`)).toBe('4\t0\t5');
    expect(sql(`SELECT COUNT(*) FROM sys_data_change WHERE module_key='loan' AND biz_key='${id}' AND new_value='CLOSED';`)).toBe('1');
  } finally {
    await reviewer.close();
    await keeper.close();
  }
});
