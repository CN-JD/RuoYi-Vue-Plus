// Use a real signed-in browser, without injecting credentials or changing the data.
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');

async function checkDiagrams(page) {
  const read = file => JSON.parse(readFileSync(join(__dirname, '..', file), 'utf8'));
  const codes = new Set();
  for (const feature of read('baseline/modules.json').modules.filter(m => m.template === 'document')) {
    const graphs = read('../ruoyi-modules/ruoyi-erp/src/main/resources/models/' + feature.key + '.approval.json');
    for (const graph of graphs) codes.add(graph.flowCode);
  }
  assert.ok(codes.size);
  await page.goto('http://localhost/workflow/processDefinition');
  const filter = page.getByPlaceholder('请输入流程定义编码');
  for (const code of codes) {
    await filter.fill(code);
    await filter.press('Enter');
    const row = page.locator('tr.el-table__row').filter({ has: page.getByText(code, { exact: true }) });
    await row.getByRole('button', { name: '查看流程', exact: true }).click();
    const dialog = page.locator('.el-dialog:visible');
    const canvas = dialog.frameLocator('iframe');
    await canvas.locator('.lf-node').first().waitFor({ state: 'visible' });
    await canvas.locator('.lf-edge').nth(3).waitFor({ state: 'attached' });
    assert.equal(await canvas.locator('.lf-node').count(), 4, code);
    assert.equal(await canvas.locator('.lf-edge').count(), 4, code);
    await dialog.locator('.el-dialog__headerbtn').click();
    await page.locator('.el-dialog iframe').waitFor({ state: 'detached' });
  }
  return codes.size;
}

module.exports = { checkDiagrams };
if (require.main === module) {
  const { chromium } = require(require.resolve('playwright', { paths: [join(__dirname, '../e2e')] }));
  (async () => {
    const browser = await chromium.launch({ channel: 'msedge', headless: false });
    try {
      const page = await browser.newPage();
      await page.goto('http://localhost/login');
      console.log('请在打开的窗口登录有流程查询权限的本地账号。');
      await page.waitForURL(url => url.pathname === '/index', { timeout: 180000 });
      console.log('画布验证通过', await checkDiagrams(page));
    } finally {
      await browser.close();
    }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
