import {chromium} from 'playwright';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';

const browser=await chromium.launch({channel:'msedge'});
try{
  for(let i=0;i<4;i++){
    const page=await browser.newPage({viewport:{width:760,height:800}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(pathToFileURL(resolve(process.argv[2],'timer.html')).href);
    await page.locator('#slot').selectOption({index:i});
    const advance=()=>page.locator('#advance').click();
    const card=()=>page.locator('#card').textContent();
    assert.doesNotMatch(await card(),/访客登记|外出登记/);
    await advance();
    assert.match(await card(),i<2?/访客登记/:/外出登记/);
    assert.doesNotMatch(await card(),/pilot_signer/);
    await advance();
    assert.match(await card(),/pilot_signer/);
    await advance();
    const model=page.getByText('模型等待',{exact:true});
    assert.equal(await model.isVisible(),i===1||i===2);
    if(i===1||i===2)await model.click();
    await advance();
    await advance();
    assert.match(await card(),/事由改为必填/);
    if(i===3) await page.locator('#abort').click();
    else await advance();
    const [file]=await Promise.all([page.waitForEvent('download'),page.locator('#save').click()]);
    const row=JSON.parse(readFileSync(await file.path(),'utf8'));
    assert.equal(row.task,i<2?'A':'B');
    assert.equal(row.status,i===3?'interrupted':'review');
    assert.equal(row.checks.length,28);
    assert(row.checks.every(c=>c.result===null));
    assert(row.T1>row.confirmed);
    assert.equal(row.intervals[0].from,0);
    if(i!==3)assert.equal(row.intervals.at(-1).to,row.T2);
    assert.deepEqual(errors,[]);
    await page.context().close();
    console.log('Timer slot '+(i+1)+' passed. Temporary download discarded.');
  }
}finally{await browser.close()}
