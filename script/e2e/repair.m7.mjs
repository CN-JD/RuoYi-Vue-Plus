import {appendFileSync,readFileSync} from 'node:fs';
import {sql,snapshot,race} from './approval-race.mjs';
import {test,expect,login,button,row,dialog,request} from './browser.mjs';

const hub='/erp/apps', endpoint='/biz/apps/requests', title='设备报修';
test('M8.3 设备报修',async({page,browser},info)=>{
  test.setTimeout(240000);
  const output=process.env.M90_EVENTS;
  const start=performance.now();
  function record(id,observed={}){
    if(!output)return;
    const {sample,checks}=JSON.parse(readFileSync(new URL('./m90-card.json',import.meta.url),'utf8'));
    const [,actor,expected]=checks.find(check=>check[0]===id);
    appendFileSync(output,JSON.stringify({sample,operator:'automation',actor,id,expected,observed,
      result:'pass',at:new Date().toISOString(),ms:Math.round(performance.now()-start),
      attempt:process.env.M90_ATTEMPT,build:process.env.M90_BUILD})+'\n');
  }
  const [owner,first,worker,other]=await Promise.all(Array.from({length:4},()=>browser.newPage({baseURL:info.project.use.baseURL})));
  try{
    for(const [p,name] of [[page,'designer'],[owner,'writer'],[first,'signer'],[worker,'cosigner'],[other,'org']])
      await login(p,'pilot_'+name,[]);
    const [catalog]=await Promise.all([first.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),first.goto(hub)]);
    const {authorization,clientid}=catalog.request().headers();
    const decide=async(id,node)=>{
      const res=await first.request.post('/dev-api'+endpoint+'/'+id+'/decision',{
        headers:{authorization,clientid,'x-test-node':node},data:{approve:true,opinion:'同意维修',revision:1}
      });
      expect(res.headers()['x-pilot-node']).toBe(node);
      return res.json();
    };
    await page.goto(hub);
    record('T0');
    await button(page,'新建应用').click();
    await page.getByPlaceholder('请输入应用名称').fill(title);
    const code=await request(page,'POST','/biz/apps',()=>button(page,'开始设计').click());
    expect(code).toMatch(/^app[a-f0-9]{10}$/);
    await page.getByRole('tab',{name:'表单设计'}).click();
    for(const [i,label] of ['设备编号','故障描述'].entries()){
      await button(page,'＋ 单行文本').click();
      await page.getByPlaceholder('字段名称 '+(i+1)).fill(label);
      await page.locator('.field .el-checkbox').nth(i).click();
    }
    await page.getByRole('tab',{name:'审批流程'}).click();
    await page.locator('.el-select:visible').click();
    await page.getByRole('option',{name:/pilot_signer/}).click();
    await page.keyboard.press('Escape');
    await request(page,'PUT','/biz/apps/'+code,()=>button(page,'保存草稿').click());
    await expect(button(page,'保存草稿')).toBeEnabled();
    if(output){
      expect(process.env.M83_CONTROL).not.toBe('1');
      await expect(page.locator('.field .el-checkbox.is-checked')).toHaveCount(2);
      record('R01');
      await page.getByRole('tab',{name:'发布前试跑'}).click();
      const trial=page.locator('.trial');
      await trial.locator('.sample > .el-select').click();
      await page.getByRole('option',{name:/pilot_writer/}).click();
      for(const label of ['设备编号','故障描述'])await expect(trial.getByPlaceholder('填写'+label)).toBeEditable();
      record('preview');
      await trial.getByPlaceholder('填写设备编号').fill('EQ-01');
      await trial.getByPlaceholder('填写故障描述').fill('异响');
      await button(trial,'开始试跑').click();
      await expect(trial.locator('.live')).toContainText('pilot_signer');
      expect(sql("SELECT COUNT(*) FROM biz_request WHERE code='"+code+"'")).toBe('0');
      record('T1',{requests:0,reviewer:'pilot_signer'});
    }
    const publish=async version=>{
      await button(page,'发布新版本').click();
      await button(page.locator('.el-message-box:visible'),'确定').click();
      await expect(dialog(page)).toContainText('当前发布 V'+version);
    };
    const send=async fault=>{
      await owner.goto(hub);
      await button(owner.locator('.card').filter({hasText:title}),'发起申请').click();
      await dialog(owner).getByPlaceholder('填写设备编号').fill('EQ-01');
      await dialog(owner).getByPlaceholder('填写故障描述').fill(fault);
      const id=await request(owner,'POST',endpoint,()=>button(owner,'提交申请').click());
      expect(id).toMatch(/^\d+$/);
      return id;
    };
    const bound=process.env.M83_CONTROL!=='1';
    if(bound)sql("INSERT INTO erp_repair_device(device,technician) VALUES('EQ-01',9814);"+
      "INSERT INTO erp_repair_binding(code,device_field,fault_field) SELECT code,JSON_UNQUOTE(JSON_EXTRACT(draft,'$.fields[0].key')),"+
      "JSON_UNQUOTE(JSON_EXTRACT(draft,'$.fields[1].key')) FROM biz_application WHERE active_version=0 AND code='"+code+"'");
    await publish(1);
    const a=await send('异响'),b=await send('过热');
    if(!bound){
      const results=await Promise.all([decide(a,'A'),decide(b,'B')]);
      console.log('unbound',results.map(r=>r.code),sql("SELECT state,COUNT(*) FROM biz_request WHERE code='"+code+"' GROUP BY state"));
      expect(results.map(r=>r.code)).toEqual([200,200]);
      expect(sql("SELECT COUNT(*) FROM biz_request WHERE state='APPROVED'")).toBe('2');
      return;
    }
    const mark=(phase,details)=>console.log(phase,details);
    const before={[a]:snapshot(a),[b]:snapshot(b)};
    if(output){
      for(const state of Object.values(before))expect(state).toMatch(/^PENDING\t1\t/);
      expect(a).not.toBe(b);
      record('R02',{requests:2});
    }
    const held=()=>sql("SELECT active_request FROM erp_repair_device WHERE device='EQ-01'");
    const fault=async(table,node,action)=>{
      sql("CREATE TRIGGER fail_repair BEFORE INSERT ON "+table+" FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='m83-"+table+"'");
      try{expect((await action()).code).not.toBe(200)}
      finally{sql('DROP TRIGGER fail_repair')}
      await expect.poll(()=>readFileSync(process.env.PILOT_VISITOR+'/backend-'+node+'.log','utf8').includes('m83-'+table)).toBe(true);
    };
    await fault('biz_request_event','A',()=>decide(a,'A'));
    expect([held(),snapshot(a),sql('SELECT COUNT(*) FROM erp_repair_job'),sql('SELECT COUNT(*) FROM erp_repair_event')])
      .toEqual(['NULL',before[a],'0','0']);
    record('R03');
    const replies=await race(decide,mark,'erp_repair_device',"device='EQ-01'",[a,b],1);
    expect(replies.filter(r=>r.code===200),JSON.stringify(replies)).toHaveLength(1);
    expect(replies.find(r=>r.code!==200).msg).toContain('设备已有未结案报修');
    const [win,lose]=replies[0].code===200?[a,b]:[b,a];
    expect(held()).toBe(win);
    expect(snapshot(lose)).toBe(before[lose]);
    expect(snapshot(win)).toMatch(/^APPROVED\t2\tfinish/);
    record('R04',{winner:win===a?'A':'B',approved:replies.filter(r=>r.code===200).length});
    const repair='/biz/repairs';
    const open=async p=>{
      await p.goto(hub);
      return request(p,'GET',repair,()=>p.getByRole('tab',{name:'设备维修'}).click());
    };
    const call=async(p,data,key,node='B')=>{
      const [response]=await Promise.all([p.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),p.goto(hub)]);
      const {authorization,clientid}=response.request().headers();
      const result=await p.request.post('/dev-api'+repair,{data,headers:{authorization,clientid,'Idempotency-Key':key,'x-test-node':node}});
      expect(result.headers()['x-pilot-node']).toBe(node);
      return result.json();
    };
    const act=async(p,label,note)=>{
      await open(p);
      await button(row(p,win),label).click();
      if(note){
        await expect(button(dialog(p),'确认办理')).toBeDisabled();
        await dialog(p).locator('textarea').fill(note);
      }
      const [response]=await Promise.all([p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith(repair)),
        request(p,'POST',repair,()=>button(dialog(p),'确认办理').click())]);
      await expect(dialog(p)).toHaveCount(0);
      return response.request();
    };
    const claim={id:win,action:'claim',revision:1,note:''};
    expect((await call(owner,claim,'m83-invalid-claim')).code).not.toBe(200);
    await act(worker,'接单');
    expect((await call(worker,claim,'m83-stale-replay')).msg).toContain('已更新');
    expect((await call(worker,{...claim,revision:2,action:'finish'},'m83-empty-result')).msg).toContain('维修结果');
    record('R05');
    await act(worker,'提交结果','更换轴承');
    expect((await call(worker,{...claim,action:'accept',revision:3},'m83-invalid-close')).code).not.toBe(200);
    expect(await open(other)).toEqual([]);
    expect((await call(other,{...claim,action:'accept',revision:3},'m83-other-owner-id')).msg).toContain('当前不可办理');
    expect((await call(owner,{...claim,action:'rework',revision:3,note:'   '},'m83-empty-reason')).msg).toContain('返修原因');
    await act(owner,'退回返修','仍有异响');
    expect(held()).toBe(win);
    expect((await decide(lose,'B')).msg).toContain('设备已有未结案报修');
    expect(snapshot(lose)).toBe(before[lose]);
    record('R06');
    await act(worker,'提交结果','更换皮带并试机');
    const close={id:win,revision:5,action:'accept',note:''};
    await fault('erp_repair_event','A',()=>call(owner,close,'m83-failed-close','A'));
    expect(held()).toBe(win);
    const state=()=>sql('SELECT state,revision FROM erp_repair_job WHERE request_id='+win);
    expect(state()).toBe('VERIFY\t5');
    expect(sql("SELECT COUNT(*) FROM erp_idempotency WHERE request_id='m83-failed-close'")).toBe('0');
    record('R07',{state:state()});
    const posted=await act(owner,'验收结案');
    expect([state(),held()]).toEqual(['CLOSED\t6','NULL']);
    expect((await decide(lose,'B')).code).toBe(200);
    expect(held()).toBe(lose);
    record('R08');
    const key=posted.headers()['idempotency-key'];
    expect((await call(owner,posted.postDataJSON(),key,'A')).code).toBe(200);
    expect((await call(owner,{...close,note:'更改'},key)).code).not.toBe(200);
    expect(held()).toBe(lose);
    record('R09');
    const history=(await open(owner)).find(job=>job.id===win).history;
    expect(history.map(e=>[e.action,e.actor,e.note])).toEqual([
      ['open','9813',''],['claim','9814',''],['finish','9814','更换轴承'],['rework','9812','仍有异响'],
      ['finish','9814','更换皮带并试机'],['accept','9812','']]);
    record('T2',{actions:history.map(e=>e.action)});
    console.log('M83 rollback x2, conflict, retry, replay, history',history.map(e=>e.action));
  }finally{await Promise.all([owner,first,worker,other].map(p=>p.close()))}
});
