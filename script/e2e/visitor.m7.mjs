import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { test, expect, login, button, dialog, row, request } from './browser.mjs';

import { recorder } from './visitor-checks.mjs';

const hub = '/erp/apps';
const variant=process.env.M81_VARIANT;
const outing=variant==='B';
const title=outing?'外出登记':'访客登记';
const person=outing?'员工姓名':'访客姓名';
const day=outing?'外出日期':'来访日期';
const endpoint = '/biz/apps/requests';
const sql = input => execFileSync(process.env.PILOT_FIXTURE_MYSQL,
  ['--defaults-file=' + process.env.PILOT_FIXTURE_CONFIG, '--default-character-set=utf8mb4', '-N', '-B', 'pilot'],
  { input, encoding:'utf8' }).trim().replaceAll('\r\n','\n');

async function date(scope) {
  const field = scope.getByPlaceholder('选择日期');
  await field.fill('2027-01-12');
  await field.press('Enter');
  await expect(field).toHaveValue('2027-01-12');
}

const ai=process.env.PILOT_VISITOR_AI==='1';
test(variant?'M8.1 · 自动预演 '+variant+' · '+title+(ai?' AI':' 直接配置'):ai?'M7.1 · 真实模型从空白创建、修订与断开':'M7.0 · 访客登记 · 从空白手工配置路径重放', async ({page,browser}, info) => {
  test.setTimeout(ai?380000:180000);
  const {mark:event,check,fail}=recorder(ai);
  const extra = () => browser.newPage({baseURL:info.project.use.baseURL});
  const owner = await extra(), signer = await extra();
  const tab = name => page.getByRole('tab',{name,exact:true}).click();
  const confirm = () => button(page.locator('.el-message-box:visible'),'确定').click();
  const card = owner.locator('.card').filter({hasText:title});
  const release = async version => {
    let replay;
    await page.route('**/biz/apps/*?publish=true',async route=>{
      const body=route.request().postDataJSON();
      const headers=route.request().headers();
      const {authorization,clientid}=headers;
      replay=()=>page.request.put(route.request().url(),{
        headers:{authorization,clientid,'x-release-confirmation':headers['x-release-confirmation']},data:body
      });
      await check('missing'+version,async()=>{
        const missing=await route.fetch({headers:{...headers,'x-release-confirmation':''}});
        expect((await missing.json()).msg).toContain('未确认');
      });
      await check('changed'+version,async()=>{
        const changed=await route.fetch({postData:{...body,definition:{...body.definition,title:'变更后'}}});
        expect((await changed.json()).msg).toContain('未确认');
      });
      await route.continue();
    },{times:1});
    await button(page,'发布新版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V'+version);
    await check('stale'+version,async()=>{
      const stale=await replay();
      expect((await stale.json()).msg).toContain('配置已变更');
    });
  };
  const ids=[];
  const submit = async (name,version) => {
    await owner.goto(hub);
    await button(card,'发起申请').click();
    const send = () => button(owner,'提交申请').click();
    await owner.getByPlaceholder('填写'+person).fill(name);
    if(name==='测试甲'){
      await check('date',async()=>{
        await send();
        await expect(owner.getByText('请填写'+day,{exact:true})).toBeVisible();
      });
    }
    await date(dialog(owner));
    if(version===2){
      await send();
      await check('reason',async()=>{
        await expect(owner.getByText('请填写事由',{exact:true})).toBeVisible();
      });
      await owner.getByPlaceholder('填写事由').fill('交流');
    }
    const id = await request(owner,'POST',endpoint,send);
    expect(id).toMatch(/^\d+$/);
    await check('submit'+ids.length,async()=>{
      await expect(dialog(owner)).toContainText('pilot_signer');
      expect(sql('SELECT release_version FROM biz_request WHERE id='+id)).toBe(String(version));
    });
    ids.push(id);
    return id;
  };
  const decide = async (id,version,approve=true) => {
    await signer.goto('/task/taskWaiting');
    await button(row(signer,id).first(),'办理').click();
    await expect(dialog(signer)).toContainText(title+' · V'+version);
    const action = () => button(signer,approve?'批准':'退回修改').click();
    if(!approve){
      await check('opinion',async()=>{
        await action();
        await expect(signer.getByText('请填写审批意见',{exact:true})).toBeVisible();
      });
    }
    await signer.getByPlaceholder(/审批意见/).fill(approve?'同意':'请补全姓名');
    await request(signer,'POST',endpoint+'/'+id+'/decision',action);
    await expect(dialog(signer)).toHaveCount(0);
  };
  let start;
  const mark = (phase,data={}) => {
    const entry = {phase,at:new Date().toISOString(),ms:Math.round(performance.now()-start),...data};
    if(phase!=='model-off') event(phase);
    appendFileSync(process.env.PILOT_VISITOR+'/measurement.jsonl',JSON.stringify(entry)+'\n');
    console.log(entry);
  };
  try {
    event('login');
    await login(page,'pilot_designer',[]);
    await login(owner,'pilot_writer',[]);
    await login(signer,'pilot_signer',[]);
    await page.goto(hub);
    await expect(button(page,'新建应用')).toBeVisible();
    await expect(page.getByText(title)).toHaveCount(0);
    start=performance.now();
    mark('T0');
    event('requirements-confirmed');
    await button(page,'新建应用').click();
    await page.getByPlaceholder('请输入应用名称').fill(title);
    const code=await request(page,'POST','/biz/apps',()=>button(page,'开始设计').click());
    expect(code).toMatch(/^app[a-f0-9]{10}$/);
    const filter="code='"+code+"'";
    const assistant=page.locator('.assistant');
    const apply=async()=>{
      await expect(button(assistant,'应用到草稿')).toBeVisible({timeout:105000});
      await button(assistant,'应用到草稿').click();
    };
    if(ai){
      await tab('AI 辅助设计');
      const initial='员工要登记'+person+'、'+day+'和事由，审批后才算通过。';
      await assistant.locator('textarea').fill(initial);
      await button(assistant,'生成字段建议').click();
      await check('prompt',async()=>{
        await expect(assistant).toContainText('由谁审批');
        await expect(button(assistant,'应用到草稿')).toHaveCount(0);
      });
      await assistant.locator('textarea').fill(initial+person+'和'+day+'必填，事由选填。'+(variant?'事由为多行文本。':''));
      await assistant.locator('.el-select').click();
      await page.getByRole('option',{name:/pilot_signer/}).click();
      await assistant.getByText('允许退回',{exact:true}).click();
      event('generate','start');
      await button(assistant,'生成字段建议').click();
      await apply();
      event('generate');
      await check('required',()=>expect(page.locator('.preview .is-required.el-form-item')).toHaveCount(2));
    } else {
      await tab('表单设计');
      for(const [i,[kind,label]] of [['单行文本',person],['日期',day],['多行文本','事由']].entries()){
        await button(page,'＋ '+kind).click();
        await page.getByPlaceholder('字段名称 '+(i+1)).fill(label);
        if(i<2) await page.locator('.field .el-checkbox').nth(i).click();
      }
      await check('required',()=>expect(page.locator('.preview .is-required.el-form-item')).toHaveCount(2));
      await tab('审批流程');
      await page.locator('.el-select:visible').click();
      await page.getByRole('option',{name:/pilot_signer/}).click();
      await page.keyboard.press('Escape');
    }
    await request(page,'PUT','/biz/apps/'+code,()=>button(page,'保存草稿').click());
    await tab('发布前试跑');
    const trial=page.locator('.trial');
    await trial.locator('.sample > .el-select').click();
    await page.getByRole('option',{name:/pilot_writer/}).click();
    await date(trial);
    await button(trial,'开始试跑').click();
    await check('name',async()=>{
      await expect(trial).toContainText('请填写'+person);
    });
    await trial.getByPlaceholder('填写'+person).fill('样例');
    await button(trial,'开始试跑').click();
    await check('trial',async()=>{
      await expect(trial.locator('.live')).toContainText('pilot_signer');
    });
    mark('T1');
    const [catalog]=await Promise.all([
      owner.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),owner.goto(hub)
    ]);
    await expect(owner.locator('.card').filter({hasText:'原生扩展'}).first()).toBeVisible();
    await check('draft',async()=>{
      await expect(card).toHaveCount(0);
    });
    const ownerHeaders=catalog.request().headers();
    await check('publish',async()=>{
      const unauthorized=await owner.request.put('/dev-api/biz/apps/'+code+'?publish=true',{
        headers:{authorization:ownerHeaders.authorization,clientid:ownerHeaders.clientid},
        data:{revision:1,definition:null}
      });
      expect((await unauthorized.json()).code).toBe(403);
      expect(sql('SELECT active_version FROM biz_application WHERE '+filter)).toBe('0');
      expect(sql('SELECT COUNT(*) FROM biz_request WHERE '+filter)).toBe('0');
    });
    await release(1);
    const first=await submit('测试甲',1);
    const second=await submit('测试乙',1);
    const [list]=await Promise.all([owner.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),owner.goto(hub)]);
    const {authorization,clientid}=list.request().headers();
    if(ai){
      await check('proposal',async()=>{
        const forbidden=await owner.request.post('/dev-api/biz/apps/'+code+'/proposal',{
          headers:{authorization,clientid},data:{revision:0,text:'修改'}
        });
        expect((await forbidden.json()).code).toBe(403);
      });
    }
    const denied=await owner.request.post('/dev-api'+endpoint+'/'+first+'/decision',{
      headers:{authorization,clientid},data:{approve:true,revision:1,opinion:'本人审批'}
    });
    const result=await denied.json();
    await check('self',async()=>{
      expect(result.code).not.toBe(200);
      expect(result.msg).toMatch(/权限|任务已变化|无权|拒绝/);
      expect(sql('SELECT state,revision FROM biz_request WHERE id='+first)).toBe('PENDING\t1');
    });
    await decide(first,1,false);
    await owner.goto(hub);
    await owner.getByRole('tab',{name:'常规应用办理记录'}).click();
    await button(row(owner,first),'查看办理').click();
    await check('returned',async()=>{
      await expect(dialog(owner)).toContainText('请补全姓名');
      await owner.getByPlaceholder('填写'+person).fill('测试甲修订');
      await request(owner,'POST',endpoint,()=>button(owner,'重新提交').click());
    });
    await check('approve0',()=>decide(first,1));
    if(ai){
      await tab('AI 辅助设计');
      await assistant.locator('textarea').fill('事由改为必填');
      event('revise','start');
      await button(assistant,'生成修改建议').click();
      await expect(assistant).toContainText('选填 → 必填',{timeout:105000});
      await apply();
      event('revise');
      await check('offline',async()=>{
        await expect.poll(()=>readFileSync(process.env.PILOT_VISITOR+'/model.log','utf8')).toContain('Model stopped');
      });
      mark('model-off');
    } else {
      await tab('表单设计');
      await page.locator('.field .el-checkbox').nth(2).click();
    }
    await release(2);
    const third=await submit('测试丙',2);
    await check('rollback',async()=>{
      await button(dialog(page),'切换版本').click();
      await confirm();
      await expect(dialog(page)).toContainText('当前发布 V1');
    });
    const fourth=await submit('测试丁',1);
    for(const [id,v] of [[second,1],[third,2],[fourth,1]]) await check('approve'+ids.indexOf(id),()=>decide(id,v));
    await signer.goto('/task/taskFinish');
    await button(row(signer,first).first(),'查看').click();
    await check('history',async()=>{
      await expect(dialog(signer)).toContainText('测试甲修订');
      await expect(dialog(signer)).toContainText('已批准');
    });
    const releases=sql('SELECT GROUP_CONCAT(version ORDER BY revision) FROM biz_release_log WHERE '+filter);
    await check('versions',async()=>{
      expect(releases).toBe('1,2,1');
      const versions=sql('SELECT definition FROM biz_release WHERE '+filter+' ORDER BY version')
        .split('\n').map(line=>JSON.parse(line));
      expect(versions).toHaveLength(2);
      expect(versions[0].fields.map(f=>[f.label,f.required])).toEqual([
        [person,true],[day,true],['事由',false]
      ]);
      if(variant) expect(versions[0].fields.map(f=>f.type)).toEqual(['text','date','textarea']);
      const expected=structuredClone(versions[0]);
      expected.fields[2].required=true;
      expect(versions[1]).toEqual(expected);
    });
    const events=sql("SELECT release_version,state,GROUP_CONCAT(action_code ORDER BY e.revision),GROUP_CONCAT(actor_name ORDER BY e.revision) FROM biz_request r JOIN biz_request_event e ON r.id=e.request_id WHERE "+filter+" GROUP BY r.id,release_version,state ORDER BY r.id");
    await check('audit',async()=>{
      expect(events.split('\n')).toEqual([
        '1\tAPPROVED\tsubmit,return,submit,approve\tpilot_writer,pilot_signer,pilot_writer,pilot_signer',
        ...[1,2,1].map(v=>v+'\tAPPROVED\tsubmit,approve\tpilot_writer,pilot_signer')
      ]);
    });
    mark('T2',{releases,events,denial:result.code});
  } catch(error) {
    fail(error);
    throw error;
  } finally {
    await owner.close();
    await signer.close();
  }
});
