import {execFileSync} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {appendFileSync} from 'node:fs';
import {test,expect,login} from './browser.mjs';

const sql=input=>execFileSync(process.env.PILOT_FIXTURE_MYSQL,[
  '--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'--default-character-set=utf8mb4','-N','-B','pilot'
],{input,encoding:'utf8'}).trim();
const field=(key,label,type='text',required=true)=>({key,label,type,required,options:[]});
const step=(name,id,guard=null)=>({name,all:false,source:'fixed',people:[id],guard});
const ok=r=>{expect(r.code,r.msg).toBe(200);return r.data};
const rejected=(r,msg)=>{expect(r.code).not.toBe(200);expect(r.msg).toContain(msg)};

async function session(page,name){
  await login(page,'pilot_'+name,[]);
  const [catalog]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/dev-api/biz/apps'),page.goto('/erp/apps')]);
  const {authorization,clientid}=catalog.request().headers();
  return async(method,path,data,extra={})=>{
    const res=await page.request.fetch('/dev-api/biz/apps'+path,{method,data,headers:{authorization,clientid,...extra}});
    expect(res.headers()['x-pilot-node']).toBe(extra['x-test-node'] || (method==='GET'?'A':'B'));
    return res.json();
  };
}

test('M7.4 · 三类申请换版、权限隔离、在途与回退',async({page,browser},info)=>{
  test.setTimeout(240000);
  sql("INSERT INTO sys_user(user_id,dept_id,user_name,nick_name,password) SELECT 9816,9882,'pilot_backup','替补审批',password FROM sys_user WHERE user_name='admin'; INSERT INTO sys_user_role VALUES(9816,9813)");
  const pages=[page,...await Promise.all(Array.from({length:4},()=>browser.newPage({baseURL:info.project.use.baseURL})))];
  try{
    const sessions=[];
    for(const name of ['designer','writer','signer','cosigner','backup']) sessions.push(await session(pages[sessions.length],name));
    const [design,owner,first,old]=sessions;
    let next=sessions[4];
    for(const title of ['访客登记','费用报销','采购申请']){
      const visitor=title==='访客登记',expense=title==='费用报销',purchase=title==='采购申请';
      const label=visitor?'来访事由':expense?'报销说明':'采购用途';
      const code=ok(await design('POST','',{title}));
      expect(code).toMatch(/^app[a-f0-9]{10}$/);
      const path='/'+code;
      const v1={title,description:'',stage:'业务审批',nativeVersion:0,opinionRequired:true,allowReturn:true,
        fields:[...visitor?[field('guest','访客姓名'),field('day','来访日期','date')]:[field('lines','金额明细','amountLines')],field('note',label,'text',false)],
        reviewers:visitor?['9813']:[],steps:visitor?null:[step('部门初审','9813'),step('财务复核','9814',expense?{field:'lines',op:'>',value:'1000'}:null)]};
      const editor=async()=>ok(await design('GET',path+'/editor'));
      const publish=async definition=>{
        const edit={definition,revision:(await editor()).app.revision};
        const ticket=ok(await design('POST',path+'/review',edit));
        return design('PUT',path+'?publish=true',edit,{'X-Release-Confirmation':ticket});
      };
      ok(await design('PUT',path+'?publish=false',{definition:v1,revision:0}));
      const where="code='"+code+"'";
      if(purchase) sql("INSERT INTO erp_purchase_budget VALUES('"+code+"','lines',100000,100000)");
      ok(await publish(v1));
      const submit=(version,note='',amount=expense?'1000.01':'250.00')=>owner('POST','/requests',{
        code,version,revision:0,values:visitor?{guest:'测试访客',day:'2026-12-21',note}:{lines:[{item:title,amount}],note}
      },{'Idempotency-Key':randomUUID()});
      const detail=async id=>ok(await owner('GET','/requests/'+id));
      const decide=(user,id,revision,node)=>user('POST','/requests/'+id+'/decision',{approve:true,opinion:'同意',revision},{'x-test-node':node});
      const pending=async(version,note)=>{
        const id=ok(await submit(version,note));
        expect(id).toMatch(/^\d+$/);
        if(!visitor) ok(await decide(first,id,1,'A'));
        return id;
      };
      const finish=async(id,version)=>{
        const revision=visitor?1:2,original=visitor?first:old;
        const before=await detail(id);
        expect(before.row).toMatchObject({version,revision,state:'PENDING'});
        expect(before.config.fields.at(-1).required).toBe(version===2);
        expect(before.budgetBound).toBe(purchase);
        expect((await decide(owner,id,revision,'A')).code).toBe(403);
        rejected(await decide(version===1?next:original,id,revision,'B'),'任务已变化');
        expect((await detail(id)).events).toEqual(before.events);
        ok(await decide(version===1?original:next,id,revision,'A'));
        expect((await detail(id)).row.state).toBe('APPROVED');
      };
      const done=await pending(1);
      await finish(done,1);
      const history=await detail(done),inflight=await pending(1);
      if(purchase){
        const invalid=structuredClone(v1);
        invalid.fields[0].key='replacement';
        rejected(await publish(invalid),'采购预算要求保留');
        const unchanged=await editor();
        expect(unchanged.app.active).toBe(1);
        expect(unchanged.releases).toHaveLength(1);
        expect(sql('SELECT available_cents FROM erp_purchase_budget WHERE '+where)).toBe('75000');
      }
      const start=performance.now();
      const v2=structuredClone(v1);
      v2.fields.at(-1).required=true;
      if(visitor) v2.reviewers=['9816'];
      else v2.steps[1].people=['9816'];
      ok(await publish(v2));
      const published=performance.now();
      rejected(await submit(1),'应用已换版');
      rejected(await submit(2),'请填写'+label);
      const current=await pending(2,'已补充');
      if(expense){
        const boundary=ok(await submit(2,'边界','1000.00'));
        ok(await decide(first,boundary,1,'A'));
        expect((await detail(boundary)).row.state).toBe('APPROVED');
      }
      const rollbackStart=performance.now();
      ok(await design('POST',path+'/activate/1?revision='+(await editor()).app.revision));
      const rolledBack=performance.now();
      rejected(await submit(2,'已补充'),'应用已换版');
      const restored=await pending(1);
      if(purchase||visitor){
        // Reauthenticate the actual V2 assignee after revoking review permission.
        const before=await detail(current);
        sql('UPDATE sys_user_role SET role_id=9812 WHERE user_id=9816 AND role_id=9813');
        const fresh=await browser.newPage({baseURL:info.project.use.baseURL});
        try{
          const stale=await decide(next,current,visitor?1:2,'A');
          expect(stale.code,'revoked reviewer still has an active session: '+title).not.toBe(200);
          expect(ok(await next('GET','/requests')).some(item=>item.id===current)).toBe(false);
          rejected(await next('GET','/requests/'+current),'无权查看此单据');
          expect(await detail(current)).toMatchObject({row:before.row,events:before.events,values:before.values});
          const revoked=await session(fresh,'backup');
          expect((await decide(revoked,current,visitor?1:2,'B')).code).toBe(403);
          expect(await detail(current)).toMatchObject({row:before.row,events:before.events,values:before.values});
          if(purchase) expect(sql('SELECT available_cents FROM erp_purchase_budget WHERE '+where)).toBe('75000');
        }finally{
          sql('UPDATE sys_user_role SET role_id=9813 WHERE user_id=9816 AND role_id=9812');
          await fresh.close();
        }
        const renewed=await browser.newPage({baseURL:info.project.use.baseURL});
        pages.push(renewed);
        next=await session(renewed,'backup');
      }
      await finish(current,2);
      await finish(inflight,1);
      await finish(restored,1);
      expect(await detail(done)).toEqual(history);
      expect(sql("SELECT GROUP_CONCAT(version ORDER BY revision) FROM biz_release_log WHERE "+where)).toBe('1,2,1');
      expect(sql("SELECT COUNT(*),SUM(state='APPROVED') FROM biz_request WHERE "+where)).toBe(expense?'5\t5':'4\t4');
      if(purchase){
        expect(sql("SELECT available_cents FROM erp_purchase_budget WHERE "+where)).toBe('0');
        expect(sql("SELECT GROUP_CONCAT(release_version ORDER BY release_version),SUM(amount_cents) FROM erp_purchase_hold WHERE "+where)).toBe('1,1,1,2\t100000');
      }
      const result={title,code,publishMs:Math.round(published-start),verifyMs:Math.round(performance.now()-published-(rolledBack-rollbackStart)),rollbackMs:Math.round(rolledBack-rollbackStart),approved:expense?5:4};
      appendFileSync(process.env.PILOT_VISITOR+'/measurement.jsonl',JSON.stringify(result)+'\n');
      console.log(result);
    }
  }finally{await Promise.all(pages.slice(1).map(p=>p.close()))}
});
