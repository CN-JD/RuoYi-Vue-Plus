import {readFileSync} from 'node:fs';
import {expect,button,request} from './browser.mjs';
import {completeFields,prompt} from './expense-fields.mjs';

export async function designAmounts(page,title,ai,mark){
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const flow=page.locator('.route-editor');
  const select=async name=>{
    await flow.locator('.el-select').first().click();
    await page.getByRole('option',{name:new RegExp(name)}).click();
    await page.keyboard.press('Escape');
  };
  await button(page,'新建应用').click();
  await page.getByPlaceholder('请输入应用名称').fill(title);
  const code=await request(page,'POST','/biz/apps',()=>button(page,'开始设计').click());
  expect(code).toMatch(/^app[a-f0-9]{10}$/);
  if(ai){
    await tab('AI 辅助设计');
    const panel=page.locator('.assistant');
    await panel.locator('textarea').fill(mark?prompt:'只需要一个必填字段，名称为金额明细。每行填写项目和金额。');
    await button(panel,'生成字段建议').click();
    await panel.locator('.el-select').click();
    await page.getByRole('option',{name:/pilot_signer/}).click();
    await panel.getByText('允许退回',{exact:true}).click();
    mark?.('generation-start');
    const response=mark && page.waitForResponse(r=>r.url().endsWith('/biz/apps/'+code+'/proposal'),{timeout:105000});
    await button(panel,'生成字段建议').click();
    const result=mark && await (await response).json();
    if(mark){
      mark('generation-end',{status:result.code});
      expect(result.code,result.msg).toBe(200);
    }
    await expect(button(panel,'应用到草稿')).toBeVisible({timeout:105000});
    await button(panel,'应用到草稿').click();
    await expect.poll(()=>readFileSync(process.env.PILOT_VISITOR+'/model.log','utf8')).toContain('Model stopped');
    if(mark){
      await tab('表单设计');
      await completeFields(page,result.data,mark);
    }
  }else{
    await tab('表单设计');
    if(mark) await completeFields(page,[],mark);
    else{
      await button(page,'＋ 金额明细').click();
      await page.getByPlaceholder('字段名称 1').fill('金额明细');
    }
  }
  await expect(page.locator('.field')).toHaveCount(mark?5:1);
  if(!mark) await expect(page.getByPlaceholder('字段名称 1')).toHaveValue('金额明细');
  await expect(page.locator('.preview .amount-lines')).toBeVisible();
  mark?.('route-start');
  await tab('审批流程');
  await button(page,'设计多级流程').click();
  await flow.getByPlaceholder('节点名称').fill('部门初审');
  if(!ai) await select('pilot_signer');
  await button(flow,'＋ 添加审批节点').click();
  await flow.getByPlaceholder('节点名称').fill('财务复核');
  await select('pilot_cosigner');
  return code;
}
