import {execFileSync} from 'node:child_process';
import {designAmounts} from './design-amounts.mjs';
import {fields,form,fillHeader} from './expense-fields.mjs';
import {appendFileSync} from 'node:fs';
import {test,expect,login,button,dialog,row,request} from './browser.mjs';

const ai=process.env.PILOT_VISITOR_AI==='1';
const wide=process.env.M82_EXPENSE==='1';
const sql=input=>execFileSync(process.env.PILOT_FIXTURE_MYSQL,
  ['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'--default-character-set=utf8mb4','-N','-B','pilot'],
  {input,encoding:'utf8'}).trim().replaceAll('\r\n','\n');
const hub='/erp/apps', title='费用报销', endpoint='/biz/apps/requests';
async function add(scope,item,amount){
  await button(scope,'＋ 添加明细').click();
  await scope.getByPlaceholder('填写项目').last().fill(item);
  await scope.getByPlaceholder('0.00').last().fill(amount);
}
const total=(scope,value)=>expect(scope.locator('.amount-lines strong')).toHaveText('合计 '+value+' 元');

test((wide?'M8.2':'M7.2')+' · '+(ai?'AI':'手工')+' · 金额明细、试跑、按分复核、退回和在途回退',async({page,browser},info)=>{
  test.setTimeout(310000);
  const [owner,first,second]=await Promise.all(Array.from({length:3},()=>browser.newPage({baseURL:info.project.use.baseURL})));
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const confirm=()=>button(page.locator('.el-message-box:visible'),'确定').click();
  const flow=page.locator('.route-editor');
  const publish=async version=>{
    await button(page,'发布新版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V'+version);
  };
  let start,keys,amountKey;
  const mark=(phase,extra={})=>{
    const record={phase,ai,ms:Math.round(performance.now()-start),...extra};
    if(wide) Object.assign(record,{sample:'M82',operator:'automation',at:new Date().toISOString(),
      build:process.env.M80_BUILD,round:Number(process.env.M80_ROUND),attempt:process.env.M80_ATTEMPT});
    console.log(record);
    appendFileSync(process.env.PILOT_VISITOR+'/measurement.jsonl',JSON.stringify(record)+'\n');
  };
  const send=async (part,sum,tamper=false)=>{
    await owner.goto(hub);
    await button(owner.locator('.card').filter({hasText:title}),'发起申请').click();
    const scope=dialog(owner);
    if(wide) await fillHeader(scope);
    await add(scope,'车费','999.90');
    await add(scope,'材料',part);
    await total(scope,sum);
    if(tamper) await owner.route('**/biz/apps/requests',async route=>{
      const data=route.request().postDataJSON();
      const key=amountKey??Object.keys(data.values)[0];
      const rows=data.values[key];
      for(const [patch,why] of [
        [{...data.values,total:'0.01'},'未声明'],
        [{[key]:[{...rows[0],total:'0.01'},rows[1]]},'仅接受'],
        [{[key]:'0.01'},'明细数组'],
        [{[key]:[rows[0],{...rows[1],amount:'0.101'}]},'金额格式'],
        ...(wide?fields.slice(0,4).map(([label],i)=>[{[keys[i]]:''},'请填写'+label]):[])
      ]){
        const values={...data.values,...patch};
        const response=await route.fetch({postData:{...data,values}});
        const result=await response.json();
        expect(result.code).not.toBe(200);
        expect(result.msg).toContain(why);
        if(wide) mark('reject:'+why);
      }
      await route.continue();
    },{times:1});
    const id=await request(owner,'POST',endpoint,()=>button(scope,'提交申请').click());
    expect(id).toMatch(/^\d+$/);
    await expect(scope.locator('.status')).toContainText('部门初审');
    await total(scope,sum);
    return id;
  };
  const vote=async (p,id,sum,approve=true)=>{
    await p.goto('/task/taskWaiting');
    await button(row(p,id).first(),'办理').click();
    await expect(dialog(p).locator('.status')).toContainText(p===first?'部门初审':'财务复核');
    await total(dialog(p),sum);
    await p.getByPlaceholder('请填写审批意见').fill(approve?'核对无误':'补明细');
    await request(p,'POST',endpoint+'/'+id+'/decision',()=>button(p,approve?'批准':'退回修改').click());
    await expect(dialog(p)).toHaveCount(0);
  };
  try{
    await login(page,'pilot_designer',[]);
    await login(owner,'pilot_writer',[]);
    await login(first,'pilot_signer',[]);
    await login(second,'pilot_cosigner',[]);
    await page.goto(hub);
    await expect(button(page,'新建应用')).toBeVisible();
    start=performance.now();
    mark('T0');
    const code=await designAmounts(page,title,ai,wide?mark:undefined);
    await flow.locator('.el-switch').click();
    await flow.getByPlaceholder('比较值').fill('1000');
    if(wide) mark('route-ready',{manual:['部门初审','财务复核','pilot_cosigner','>1000'],firstReviewer:ai?'人工澄清':'人工选人'});
    let resume;
    const switched=new Promise(resolve=>{resume=resolve});
    await page.route('**/biz/apps/'+code+'/editor',async route=>{
      await switched;
      await route.continue();
    },{times:1});
    await request(page,'PUT','/biz/apps/'+code,()=>button(page,'保存草稿').click());
    try { await tab('发布前试跑'); } finally { resume(); }
    await expect(button(page,'保存草稿')).toBeEnabled();
    await expect(page.getByRole('tab',{name:'发布前试跑'})).toHaveAttribute('aria-selected','true');
    const trial=page.locator('.trial');
    await trial.locator('.sample > .el-select').click();
    await page.getByRole('option',{name:/pilot_writer/}).click();
    if(wide) await fillHeader(trial);
    await add(trial,'车费','999.90');
    await add(trial,'材料','0.10');
    await total(trial,'1000.00');
    await button(trial,'开始试跑').click();
    await expect(trial.locator('.stage').last()).toContainText('跳过');
    if(wide) mark('trial-skip');
    await add(trial,'快递','0.01');
    await total(trial,'1000.01');
    await button(trial,'开始试跑').click();
    await expect(trial.locator('.stage').last()).toContainText('pilot_cosigner');
    if(wide) mark('trial-review');
    await trial.getByRole('button',{name:'删除第3行'}).click();
    await total(trial,'1000.00');
    await expect(trial.locator('.stage')).toHaveCount(0);
    mark('T1');
    await publish(1);
    if(wide){
      const v1=JSON.parse(sql("SELECT definition FROM biz_release WHERE code='"+code+"' AND version=1"));
      expect(v1.fields.map(f=>[f.label,f.type,f.required])).toEqual(fields.map(([name,type])=>[name,type,true]));
      keys=v1.fields.map(f=>f.key);
      amountKey=v1.fields.find(f=>f.type==='amountLines').key;
      expect(v1.steps[1].guard).toEqual({field:amountKey,op:'>',value:'1000'});
      mark('published-v1');
    }
    const low=await send('0.09','999.99');
    const equal=await send('0.10','1000.00');
    const high=await send('0.11','1000.01',true);
    const revised=await send('0.10','1000.00');
    await vote(first,revised,'1000.00',false);
    if(wide) mark('returned');
    await tab('审批流程');
    await flow.locator('.map button').filter({hasText:'财务复核'}).click();
    await flow.getByPlaceholder('比较值').fill('2000');
    await publish(2);
    if(wide) mark('published-v2');
    const newer=await send('0.11','1000.01');
    await owner.goto(hub);
    await owner.getByRole('tab',{name:'常规应用办理记录'}).click();
    await button(row(owner,revised),'查看办理').click();
    await total(dialog(owner),'1000.00');
    await add(dialog(owner),'快递','0.01');
    await request(owner,'POST',endpoint,()=>button(owner,'重新提交').click());
    await expect(dialog(owner).locator('.status')).toContainText('财务复核');
    if(wide) mark('resubmitted');
    await button(dialog(page),'切换版本').click();
    await confirm();
    await expect(dialog(page)).toContainText('当前发布 V1');
    if(wide) mark('rollback');
    const after=await send('0.11','1000.01');
    for(const [id,sum,extra] of [[low,'999.99',false],[equal,'1000.00',false],[high,'1000.01',true],
      [revised,'1000.01',true],[newer,'1000.01',false],[after,'1000.01',true]]){
      await vote(first,id,sum);
      expect(sql('SELECT state FROM biz_request WHERE id='+id)).toBe(extra?'PENDING':'APPROVED');
      if(extra) await vote(second,id,sum);
      expect(sql('SELECT state FROM biz_request WHERE id='+id)).toBe('APPROVED');
      if(wide){
        const row=JSON.parse(sql('SELECT form_data FROM biz_request WHERE id='+id));
        expect(keys.slice(0,4).map(k=>row[k])).toEqual(form);
        expect(sql('SELECT release_version FROM biz_request WHERE id='+id)).toBe(id===newer?'2':'1');
        mark('approved',{sum,extra,version:id===newer?2:1});
      }
    }
    const audit=sql("SELECT release_version,COUNT(*),SUM(actor_name='pilot_cosigner') FROM biz_request r JOIN biz_request_event e ON r.id=e.request_id WHERE r.code='"+code+"' GROUP BY release_version ORDER BY release_version");
    expect(audit).toBe('1\t15\t3\n2\t2\t0');
    const saved=JSON.parse(sql('SELECT form_data FROM biz_request WHERE id='+revised));
    expect(wide?saved[amountKey]:Object.values(saved)[0]).toEqual([{item:'车费',amount:'999.90'},{item:'材料',amount:'0.10'},{item:'快递',amount:'0.01'}]);
    expect(Object.keys(saved)).toHaveLength(wide?5:1);
    expect(sql("SELECT COUNT(*) FROM biz_request WHERE code='"+code+"'")).toBe('6');
    mark('T2',{audit});
  }catch(error){
    if(wide&&start) mark('failure',{reason:error.matcherResult?'assertion':error.name});
    throw error;
  }finally{
    await Promise.all([owner,first,second].map(p=>p.close()));
  }
});
