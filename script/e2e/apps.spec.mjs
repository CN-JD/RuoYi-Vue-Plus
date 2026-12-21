import { test, expect, login, button, dialog, row, request } from './browser.mjs';

test('应用中心 · 空白创建、发布、跨账号退回、在途回退与原版重提', async ({ page, browser }, info) => {
  test.setTimeout(180000);
  const applicant = await browser.newPage({ baseURL: info.project.use.baseURL });
  const signer = await browser.newPage({ baseURL: info.project.use.baseURL });
  const title = '合同用印' + info.project.name;
  const hub = '/erp/apps';
  const tab = name => page.getByRole('tab', { name, exact:true }).click();
  const confirm = () => button(page.locator('.el-message-box:visible'), '确定').click();
  const release = async version => {
    await button(page,'发布新版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V' + version);
  };
  const task = async p => {
    await p.goto('/task/taskWaiting');
    await button(row(p,title+' V1').first(),'办理').click();
    await expect(dialog(p)).toContainText(title+' · V1');
  };
  try {
    await login(page,'pilot_designer',[]);
    await page.goto(hub);
    await expect(page.locator('.card').filter({hasText:'原生扩展'})).toHaveCount(4);
    await button(page,'新建应用').click();
    await page.getByPlaceholder('请输入应用名称').fill(title);
    const code=await request(page,'POST','/biz/apps',()=>button(page,'开始设计').click());
    await tab('表单设计');
    await button(page,'＋ 单行文本').click();
    await page.getByPlaceholder('字段名称 1').fill('合同名称');
    await page.locator('.field .el-checkbox').click();
    await tab('审批流程');
    await page.locator('.el-select:visible').click();
    await page.getByRole('option',{name:/pilot_signer/}).click();
    await page.keyboard.press('Escape');
    await request(page,'PUT','/biz/apps/'+code,()=>button(page,'保存草稿').click());
    await login(applicant,'pilot_writer',[]);
    await applicant.goto(hub);
    await expect(applicant.locator('.card').filter({hasText:'原生扩展'}).first()).toBeVisible();
    await expect(applicant.getByText(title)).toHaveCount(0);
    await expect(button(applicant,'新建应用')).toHaveCount(0);
    await release(1);
    await login(signer,'pilot_signer',[]);
    await Promise.all([signer.waitForResponse(r=>r.url().includes('/pageByTaskWait')),signer.goto('/task/taskWaiting')]);
    await expect(row(signer,title+' V1')).toHaveCount(0);
    await applicant.reload();
    await button(applicant.locator('.card').filter({hasText:title}),'发起申请').click();
    await button(applicant,'提交申请').click();
    await expect(applicant.getByText('请填写合同名称',{exact:true})).toBeVisible();
    await applicant.getByPlaceholder('填写合同名称').fill('维护合同');
    await applicant.route('**/dev-api/biz/apps/requests',async route=>{
      const data=route.request().postDataJSON();
      for (const values of [{}, {...data.values, injected:'extra'}]) {
        const result=await route.fetch({postData:{...data,values}});
        expect((await result.json()).code).not.toBe(200);
      }
      await route.continue();
    },{times:1});
    await request(applicant,'POST','/biz/apps/requests',()=>button(applicant,'提交申请').click());
    await expect(dialog(applicant)).toContainText('pilot_signer');
    await tab('表单设计');
    await page.getByPlaceholder('字段名称 1').fill('新版合同名称');
    await release(2);
    await button(dialog(page),'切换版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V1');
    await button(applicant,'查看办理流程图').click();
    await expect(applicant.locator('.tracking .block.live')).toHaveCount(1);
    await button(row(signer,title+' V1').first(),'办理').click();
    await signer.getByPlaceholder('请填写审批意见').fill('请完善');
    await button(signer,'退回修改').click();
    await expect(dialog(signer)).toHaveCount(0);
    await expect(applicant.locator('.tracking .block.back')).toHaveCount(1,{timeout:12000});
    await expect(applicant.locator('.tracking')).toContainText('请完善');
    await applicant.keyboard.press('Escape');
    await expect(applicant.locator('.tracking')).toHaveCount(0);
    await applicant.getByPlaceholder('填写合同名称').fill('维护合同修订版');
    await button(applicant,'重新提交').click();
    await button(applicant,'查看办理流程图').click();
    await expect(applicant.locator('.tracking .handler')).toContainText('pilot_signer');
    await task(signer);
    await expect(dialog(signer)).toContainText('维护合同修订版');
    await signer.getByPlaceholder('请填写审批意见').fill('已核实');
    await button(signer,'批准').click();
    await expect(dialog(signer)).toHaveCount(0);
    await expect(applicant.locator('.tracking .block.end')).toContainText('已办结',{timeout:12000});
    await signer.goto('/task/taskFinish');
    await button(row(signer,title+' V1').first(),'查看').click();
    await expect(dialog(signer)).toContainText('已批准');
    await expect(dialog(signer)).toContainText('已核实');
    await expect(button(dialog(signer),'批准')).toHaveCount(0);
    await button(signer,'查看办理流程图').click();
    const graph=signer.locator('.tracking');
    await expect(graph).toContainText('已核实');
    await expect(graph).not.toContainText('请完善');
    await signer.getByText('第 1 轮 · 已退回',{exact:true}).click();
    await graph.locator('.block.back').click();
    await expect(graph.locator('.selected')).toContainText('请完善');
    await expect(graph).not.toContainText('已核实');
  } finally {
    await applicant.close();
    await signer.close();
  }
});
