import { button, dialog, expect, request, row } from './browser.mjs';

export async function submitWithReason(page, doc, api, sql, field, reasons) {
  const label = '填写说明并提交';
  await button(row(page, doc.purpose ?? doc.documentNo), label).click();
  const prompt = field === 'opinion';
  const box = prompt ? page.locator('.el-message-box:visible') : dialog(page);
  const input = prompt ? box.locator('input') : box.getByPlaceholder('填写意见');
  const confirm = prompt ? box.locator('.el-button--primary') : button(box, '确认' + label);
  await input.fill('   ');
  await confirm.click();
  if (prompt) await expect(box).toContainText('请输入提交说明');
  else await expect(page.getByText('请填写意见', {exact:true}).last()).toBeVisible();

  const path = api + '/' + doc.id + '/submit';
  const history = () => sql("SELECT opinion FROM erp_document_history WHERE document_id=" + doc.id +
    " AND LOWER(action_code)='submit' ORDER BY version");
  let invalid, afterFailure;
  await page.route('**/dev-api' + path, async route => {
    const body = route.request().postDataJSON();
    invalid = await (await route.fetch({postData:{...body, [field]:'   '}})).json();
    afterFailure = history();
    await route.continue();
  }, {times:1});
  await input.fill(reasons.at(-1));
  await request(page, 'GET', api + '/list', () => request(page, 'POST', path, () => confirm.click()));
  await button(row(page, doc.purpose ?? doc.documentNo), '查看').click();
  const progress = dialog(page).getByLabel('审批进度');
  await expect(progress).toContainText('当前审批人');
  await expect(progress).toContainText(/pilot_(approver|reviewer|scheduler|checker)/);
  await button(dialog(page), '关闭').click();
  await expect(dialog(page)).toHaveCount(0);
  expect(invalid.code).not.toBe(200);
  expect(invalid.msg).toMatch(/请输入提交说明|请填写(有效的办理)?意见/);
  expect(afterFailure).toBe(reasons.slice(0,-1).join('\n'));
  expect(history().replaceAll('\r','')).toBe(reasons.join('\n'));
}
