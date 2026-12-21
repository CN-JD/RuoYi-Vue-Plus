import {sql,snapshot,race} from './approval-race.mjs';
import {appendFileSync,readFileSync} from 'node:fs';
import {designAmounts} from './design-amounts.mjs';
import {test,expect,login,button,dialog,row,request} from './browser.mjs';

const ai=process.env.PILOT_VISITOR_AI==='1';
const hub='/erp/apps', endpoint='/biz/apps/requests', title='采购申请';
async function fill(scope,item){
  await button(scope,'＋ 添加明细').click();
  await scope.getByPlaceholder('填写项目').fill(item);
  await scope.getByPlaceholder('0.00').fill('600.00');
  await expect(scope.locator('.amount-lines strong')).toHaveText('合计 600.00 元');
}
async function task(p,id){
  await p.goto('/task/taskWaiting');
  await button(row(p,id).first(),'办理').click();
  await expect(dialog(p)).toContainText('最终批准时按明细合计占用采购预算');
}
async function act(p,id,approve=true){
  await task(p,id);
  await p.getByPlaceholder('请填写审批意见').fill(approve?'同意':'减少金额');
  await request(p,'POST',endpoint+'/'+id+'/decision',()=>button(p,approve?'批准':'退回修改').click());
  await expect(dialog(p)).toHaveCount(0);
}

test('M7.3 · '+(ai?'AI':'手工')+' · 采购终审双节点争用、失败回滚及重放',async({page,browser},info)=>{
  test.setTimeout(300000);
  const [owner,first,last]=await Promise.all(Array.from({length:3},()=>browser.newPage({baseURL:info.project.use.baseURL})));
  let start;
  const mark=(phase,extra={})=>{
    const data={phase,ai,ms:Math.round(performance.now()-start),...extra};
    console.log(data);
    appendFileSync(process.env.PILOT_VISITOR+'/measurement.jsonl',JSON.stringify(data)+'\n');
  };
  try{
    for(const [p,name] of [[page,'designer'],[owner,'writer'],[first,'signer'],[last,'cosigner']])
      await login(p,'pilot_'+name,[]);
    const [catalog]=await Promise.all([last.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),last.goto(hub)]);
    const {authorization,clientid}=catalog.request().headers();
    const decide=async(id,node,revision=2)=>{
      const res=await last.request.post('/dev-api'+endpoint+'/'+id+'/decision',{
        headers:{authorization,clientid,'x-test-node':node},data:{approve:true,opinion:'采购终审',revision}
      });
      expect(res.headers()['x-pilot-node']).toBe(node);
      return res.json();
    };
    await page.goto(hub);
    await expect(button(page,'新建应用')).toBeVisible();
    start=performance.now();
    mark('T0');
    const code=await designAmounts(page,title,ai);
    const filter="code='"+code+"'";
    const balance=()=>sql('SELECT available_cents FROM erp_purchase_budget WHERE '+filter);
    const holds=()=>sql('SELECT COUNT(*) FROM erp_purchase_hold WHERE '+filter);
    const notices=id=>sql(`SELECT COUNT(*) FROM sys_message WHERE message LIKE '%已批准 · ${id}'`);
    await request(page,'PUT','/biz/apps/'+code,()=>button(page,'保存草稿').click());
    await expect(button(page,'保存草稿')).toBeEnabled();
    await page.getByRole('tab',{name:'发布前试跑'}).click();
    const trial=page.locator('.trial');
    await trial.locator('.sample > .el-select').click();
    await page.getByRole('option',{name:/pilot_writer/}).click();
    await fill(trial,'试跑');
    await button(trial,'开始试跑').click();
    await expect(trial.locator('.live')).toContainText('pilot_signer');
    await button(trial,'模拟通过').click();
    await expect(trial.locator('.live')).toContainText('pilot_cosigner');
    mark('T1');
    // Only the isolated deployment fixture can provision an account.
    sql(`INSERT INTO erp_purchase_budget(code,amount_field,opening_cents,available_cents)
      SELECT code,JSON_UNQUOTE(JSON_EXTRACT(draft,'$.fields[0].key')),100000,100000
      FROM biz_application WHERE ${filter} AND active_version=0`);
    await button(page,'发布新版本').click();
    await button(page.locator('.el-message-box:visible'),'确定').click();
    await expect(dialog(page)).toContainText('当前发布 V1');
    expect(sql('SELECT version FROM erp_purchase_release WHERE '+filter)).toBe('1');
    const send=async item=>{
      await owner.goto(hub);
      await button(owner.locator('.card').filter({hasText:title}),'发起申请').click();
      await fill(dialog(owner),item);
      const id=await request(owner,'POST',endpoint,()=>button(owner,'提交申请').click());
      expect(id).toMatch(/^\d+$/);
      await act(first,id);
      return id;
    };
    const a=await send('办公椅'),b=await send('书柜');
    const before={[a]:snapshot(a),[b]:snapshot(b)};
    for(const value of Object.values(before)) expect(value).toMatch(/^PENDING\t2\t.*submit,approve$/);
    expect([balance(),holds()]).toEqual(['100000','0']);

    // Deliberately fail after the write to the budget and hold, before commit.
    sql("CREATE TRIGGER fail_purchase_event BEFORE INSERT ON biz_request_event FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='m73-event-rollback'");
    try{
      expect((await decide(a,'A')).code).not.toBe(200);
    }finally{sql('DROP TRIGGER fail_purchase_event')}
    await expect.poll(()=>readFileSync(process.env.PILOT_VISITOR+'/backend-A.log','utf8').includes('m73-event-rollback')).toBe(true);
    expect(notices(a)).toBe('0');
    expect([balance(),holds(),snapshot(a)]).toEqual(['100000','0',before[a]]);

    const replies=await race(decide,mark,'erp_purchase_budget',filter,[a,b],2);
    expect(replies.filter(r=>r.code===200),JSON.stringify(replies)).toHaveLength(1);
    expect(replies.find(r=>r.code!==200).msg).toContain('可用预算不足');
    const [win,lose]=replies[0].code===200?[a,b]:[b,a];
    const approved=snapshot(win);
    expect(approved).toMatch(/^APPROVED\t3\tfinish\t/);
    expect([balance(),holds(),snapshot(lose)]).toEqual(['40000','1',before[lose]]);
    expect((await decide(win,'B')).code).not.toBe(200);
    expect((await decide(lose,'A')).msg).toContain('可用预算不足');
    expect([balance(),holds(),snapshot(win),snapshot(lose)]).toEqual(['40000','1',approved,before[lose]]);
    expect([notices(win),notices(lose)]).toEqual(['1','0']);
    mark('race',{winner:win===a?'A':'B',remaining:40000,approvedMessages:1});
    await act(last,lose,false);
    await owner.goto(hub);
    await owner.getByRole('tab',{name:'常规应用办理记录'}).click();
    await button(row(owner,lose),'查看办理').click();
    await owner.getByPlaceholder('0.00').fill('400');
    await request(owner,'POST',endpoint,()=>button(owner,'重新提交').click());
    await act(first,lose);
    expect([balance(),holds()]).toEqual(['40000','1']);
    expect(snapshot(lose)).toMatch(/^PENDING\t5\t/);
    const duplicate=await race(decide,mark,'biz_request','id='+lose,[lose,lose],5);
    expect(duplicate.filter(r=>r.code===200)).toHaveLength(1);
    expect(duplicate.find(r=>r.code!==200).msg).toContain('任务已变化');
    expect([balance(),holds()]).toEqual(['0','2']);
    const ledger=sql(`SELECT h.amount_cents,h.remaining_cents,h.revision,e.actor_name FROM erp_purchase_hold h
      JOIN biz_request_event e ON e.request_id=h.request_id AND e.revision=h.revision AND e.actor_id=h.actor_id
      WHERE h.code='${code}' AND e.action_code='approve' ORDER BY h.remaining_cents DESC`);
    expect(ledger).toBe('60000\t40000\t3\tpilot_cosigner\n40000\t0\t6\tpilot_cosigner');
    expect(snapshot(lose)).toMatch(/^APPROVED\t6\tfinish\t/);
    expect([notices(win),notices(lose)]).toEqual(['1','1']);
    mark('same-request',{winner:duplicate[0].code===200?'A':'B',revision:6,approvedMessages:1});
    await owner.goto(hub);
    await owner.getByRole('tab',{name:'常规应用办理记录'}).click();
    await button(row(owner,lose),'查看办理').click();
    await expect(dialog(owner)).toContainText('采购预算已占用');
    mark('T2',{ledger});
  }finally{await Promise.all([owner,first,last].map(p=>p.close()))}
});
