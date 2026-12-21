import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {test,expect,login,row,button,dialog,request} from './browser.mjs';

const sql=input=>execFileSync(process.env.PILOT_FIXTURE_MYSQL,[
  '--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'--default-character-set=utf8mb4','-N','-B','pilot'
],{input,encoding:'utf8'}).trim();
const field=(key,label,type='text',required=true)=>({key,label,type,required,options:[]});

const ok=r=>{expect(r.code,r.msg).toBe(200);return r.data};
const rejected=(r,msg)=>{expect(r.code).not.toBe(200);expect(r.msg).toContain(msg)};

async function session(page,name){
  await login(page,'pilot_'+name,[]);
  const [catalog]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),page.goto('/erp/apps')]);
  const {authorization,clientid}=catalog.request().headers();
  return async(method,path,data,extra={})=>{
    const res=await page.request.fetch('/dev-api/biz'+(path==='/repairs'?path:'/apps'+path),{method,data,headers:{authorization,clientid,...extra}});
    expect(res.headers()['x-pilot-node']).toBe(extra['x-test-node'] || (method==='GET'?'A':'B'));
    return res.json();
  };
}

test('M8.4 · 报修跨版、撤权与恢复',async({page,browser},info)=>{
  test.setTimeout(180000);
  const pages=[page,...await Promise.all(Array.from({length:3},()=>browser.newPage({baseURL:info.project.use.baseURL})))];
  const start=performance.now();
  const mark=(phase,data={})=>{
    const entry={phase,ms:Math.round(performance.now()-start),...data};
    console.log(entry);
    appendFileSync(process.env.PILOT_VISITOR+'/measurement.jsonl',JSON.stringify(entry)+'\n');
  };
  try{
    const sessions=[];
    for(const name of ['designer','writer','signer','cosigner'])sessions.push(await session(pages[sessions.length],name));
    const [design,owner,first,worker]=sessions;
    const title='维修换版';
    const code=ok(await design('POST','',{title}));
    expect(code).toMatch(/^app[a-f0-9]{10}$/);
    const path='/'+code;
    const definition={title,description:'',stage:'主管审批',nativeVersion:0,opinionRequired:true,allowReturn:true,
      fields:[field('device','设备编号'),field('fault','故障描述')],reviewers:['9813']};
    const editor=async()=>ok(await design('GET',path+'/editor'));
    const publish=async()=>{
      const edit={definition,revision:(await editor()).app.revision};
      const ticket=ok(await design('POST',path+'/review',edit));
      ok(await design('PUT',path+'?publish=true',edit,{'X-Release-Confirmation':ticket}));
    };
    const where="code='"+code+"'";
    sql("INSERT INTO erp_repair_binding(code,device_field,fault_field) VALUES('"+code+"','device','fault');"+
        "INSERT INTO erp_repair_device(device,technician) VALUES ('A',9814),('B',9814),('C',9814),('D',9814),('E',9814)");
    const submit=async(version,device)=>{
      const id=ok(await owner('POST','/requests',{code,version,revision:0,values:{device,fault:'异响'}},{'Idempotency-Key':randomUUID()}));
      expect(id).toMatch(/^\d+$/);
      return id;
    };
    const approve=async id=>ok(await first('POST','/requests/'+id+'/decision',{approve:true,opinion:'同意',revision:1}));
    const job=async(id,user=owner)=>ok(await user('GET','/repairs')).find(j=>j.id===id);
    const act=(user,id,revision,action,note='',key=randomUUID())=>user('POST','/repairs',{id,revision,action,note},{'Idempotency-Key':key});
    const claim=async id=>{await approve(id);ok(await act(worker,id,1,'claim'))};
    const finishV1=async id=>{
      await claim(id);
      ok(await act(worker,id,2,'finish','好'));
      ok(await act(owner,id,3,'accept'));
      expect((await job(id)).state).toBe('CLOSED');
    };
    await publish();
    const done=await submit(1,'A');
    await finishV1(done);
    const history=await job(done);
    const old=await submit(1,'B');
    mark('V1');
    const probe=process.env.M84_PROBE==='1';
    if(!probe)sql("UPDATE erp_repair_binding SET policy_version=2 WHERE "+where);
    definition.description='维修结果至少八字，原报修人须具备验收资格';
    await publish();
    mark('publish');
    const current=await submit(2,'C');
    await claim(current);
    const short=await act(worker,current,2,'finish','好');
    if(probe){
      ok(short);
      ok(await act(owner,current,3,'accept'));
      expect((await job(current)).state).toBe('CLOSED');
      mark('unrestricted',{short:short.code,accepted:true});
      return;
    }
    rejected(short,'至少 8');
    const device=()=>sql("SELECT active_request FROM erp_repair_device WHERE device='C'");
    const currentBefore=await job(current);
    expect(currentBefore).toMatchObject({state:'WORKING',revision:2,policyVersion:2,releaseVersion:2,resultMinimum:8});
    const late=await submit(2,'D');
    const switchBack=async()=>design('POST',path+'/activate/1?revision='+(await editor()).app.revision);
    // Remove only the disposable binding to simulate a partial deployment.
    const active=await editor();
    sql("DELETE FROM erp_repair_binding WHERE "+where);
    try{
      rejected(await switchBack(),'快照不完整');
      expect((await editor()).app).toEqual(active.app);
      expect(device()).toBe(current);
    }finally{
      sql("INSERT INTO erp_repair_binding(code,device_field,fault_field,policy_version) VALUES('"+code+"','device','fault',2)");
    }
    mark('guard');
    ok(await switchBack());
    mark('rollback');
    expect(await job(current)).toEqual(currentBefore);
    expect(await job(done)).toEqual(history);
    const newId=await submit(1,'E');
    for(const id of [old,newId]){
      await finishV1(id);
      expect(await job(id)).toMatchObject({releaseVersion:1,policyVersion:1,resultMinimum:1});
    }
    await claim(late);
    rejected(await act(worker,late,2,'finish',' 123456😀 '),'至少 8');
    ok(await act(worker,late,2,'finish','1234567😀'));
    const panel=pages[3];
    await panel.goto('/erp/apps');
    await panel.getByRole('tab',{name:'设备维修'}).click();
    await row(panel,current).getByRole('button',{name:'提交结果'}).click();
    await expect(dialog(panel)).toContainText('维修结果至少 8 个字');
    const confirm=button(dialog(panel),'确认办理');
    await dialog(panel).locator('textarea').fill(' 123456😀 ');
    await expect(confirm).toBeDisabled();
    await dialog(panel).locator('textarea').fill('更换皮带试机正常');
    await request(panel,'POST','/biz/repairs',()=>confirm.click());
    await expect(dialog(panel)).toHaveCount(0);
    const grant=()=>sql("INSERT INTO sys_role_menu(role_id,menu_id) VALUES(9812,1761400000000098705)");
    const revoke=()=>sql("DELETE FROM sys_role_menu WHERE role_id=9812 AND menu_id=1761400000000098705");
    const denied=async()=>{
      const before=await job(current);
      expect(before).toMatchObject({actions:[],canAccept:false,state:'VERIFY',revision:3});
      rejected(await act(owner,current,3,'accept'),'无维修验收资格');
      rejected(await act(owner,current,3,'rework','仍有异响'),'无维修验收资格');
      expect(await job(current)).toEqual(before);
      expect(device()).toBe(current);
    };
    await denied();
    grant();
    expect((await job(current)).actions).toEqual(['rework','accept']);
    const key=randomUUID();
    ok(await act(owner,late,3,'accept','',key));
    revoke();
    rejected(await act(owner,late,3,'accept','',key),'无维修验收资格');
    await denied();
    grant();
    ok(await act(owner,late,3,'accept','',key));
    ok(await act(owner,current,3,'rework','仍有异响'));
    expect(device()).toBe(current);
    rejected(await act(worker,current,4,'finish','好'),'至少 8');
    ok(await act(worker,current,4,'finish','检查轴承试机正常'));
    ok(await act(owner,current,5,'accept'));
    expect(await job(done)).toEqual(history);
    expect(sql("SELECT GROUP_CONCAT(version ORDER BY revision) FROM biz_release_log WHERE "+where)).toBe('1,2,1');
    expect(sql("SELECT COUNT(*) FROM erp_repair_device WHERE active_request IS NOT NULL")).toBe('0');
    expect(sql("SELECT COUNT(*),SUM(revision) FROM erp_repair_job WHERE state='CLOSED'")).toBe('5\t22');
    expect(sql("SELECT COUNT(*) FROM erp_repair_event")).toBe('22');
    mark('verified',{closed:5,events:22,held:0});
  }finally{await Promise.all(pages.slice(1).map(p=>p.close()))}
});
