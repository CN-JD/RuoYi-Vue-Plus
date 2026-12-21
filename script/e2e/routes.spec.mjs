import { test, expect, login, button, dialog, row, request } from './browser.mjs';

test('多级流程 · 部门或签、数量分支、双人会签与在途回退', async ({page,browser},info) => {
  test.setTimeout(210000);
  const hub='/erp/apps';
  const title='多级申请'+info.project.name;
  const [owner,first,second]=await Promise.all(Array.from({length:3},()=>browser.newPage({baseURL:info.project.use.baseURL})));
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const confirm=()=>button(page.locator('.el-message-box:visible'),'确定').click();
  const flow=page.locator('.route-editor');
  const select=async name=>{
    await flow.locator('.el-select').first().click();
    await page.getByRole('option',{name:new RegExp(name)}).click();
    await page.keyboard.press('Escape');
  };
  const publish=async version=>{
    await button(page,'发布新版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V'+version);
  };
  const send=async count=>{
    await owner.goto(hub);
    await button(owner.locator('.card').filter({hasText:title}),'发起申请').click();
    await owner.getByPlaceholder('填写份数').fill(count);
    const id=await request(owner,'POST','/biz/apps/requests',()=>button(owner,'提交申请').click());
    await expect(dialog(owner)).toContainText('部门初审');
    await expect(dialog(owner)).toContainText('pilot_signer');
    await expect(dialog(owner)).toContainText('pilot_cosigner');
    return id;
  };
  const open=async (p,id,name)=>{
    await p.goto('/task/taskWaiting');
    await button(row(p,id).first(),'办理').click();
    await expect(dialog(p).locator('.status')).toContainText(name);
  };
  const vote=async (p,id,name,opened=false)=>{
    if (!opened) await open(p,id,name);
    await p.getByPlaceholder('请填写审批意见').fill(name+'同意');
    await request(p,'POST','/biz/apps/requests/'+id+'/decision',()=>button(p,'批准').click());
    await expect(dialog(p)).toHaveCount(0);
  };
  const check=async (id,state)=>{
    await owner.goto(hub);
    await owner.getByRole('tab',{name:'常规应用办理记录'}).click();
    await button(row(owner,id),'查看办理').click();
    await expect(dialog(owner).locator('.status')).toContainText(state);
  };
  try {
    await login(page,'pilot_designer',[]);
    await page.goto(hub);
    await button(page,'新建应用').click();
    await page.getByPlaceholder('请输入应用名称').fill(title);
    await button(page,'开始设计').click();
    await tab('表单设计');
    await button(page,'＋ 数字').click();
    await page.getByPlaceholder('字段名称 1').fill('份数');
    await page.locator('.field .el-checkbox').click();
    await tab('审批流程');
    await button(page,'设计多级流程').click();
    await flow.getByPlaceholder('节点名称').fill('部门初审');
    await flow.getByText('申请人同部门',{exact:true}).click();
    await publish(1);
    await tab('审批流程');
    await button(flow,'＋ 添加审批节点').click();
    await flow.getByPlaceholder('节点名称').fill('联合复核');
    await select('pilot_signer');
    await select('pilot_cosigner');
    await flow.getByText('会签 · 全部通过',{exact:true}).click();
    await flow.locator('.el-switch').click();
    await flow.getByPlaceholder('比较值').fill('3');
    await publish(2);
    await login(owner,'pilot_writer',[]);
    await login(first,'pilot_signer',[]);
    await login(second,'pilot_cosigner',[]);
    const small=await send('2');
    const large=await send('3');
    await button(dialog(page),'切换版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V1');
    await vote(first,small,'部门初审');
    await check(small,'已批准');
    await vote(second,large,'部门初审');
    await open(second,large,'联合复核');
    await vote(first,large,'联合复核');
    await check(large,'待审批');
    await expect(dialog(owner).locator('.status')).toContainText('pilot_cosigner');
    await expect(dialog(owner).locator('.status')).not.toContainText('pilot_signer');
    await vote(second,large,'联合复核',true);
    await check(large,'已批准');
    await expect(dialog(owner).locator('.el-timeline-item')).toHaveCount(4);
  } finally {
    await Promise.all([owner,first,second].map(p=>p.close()));
  }
});
