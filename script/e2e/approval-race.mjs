import {execFileSync,spawn} from 'node:child_process';
import {expect} from './browser.mjs';

const mysql=process.env.PILOT_FIXTURE_MYSQL;
const args=['--defaults-file='+process.env.PILOT_FIXTURE_CONFIG,'--default-character-set=utf8mb4','-N','-B','pilot'];
export const sql=input=>execFileSync(mysql,args,{input,encoding:'utf8'}).trim().replaceAll('\r\n','\n');
export const snapshot=id=>sql(`
  SELECT r.state,r.revision,i.flow_status,i.id,
    (SELECT GROUP_CONCAT(id ORDER BY id) FROM flow_task WHERE instance_id=i.id AND del_flag='0'),
    (SELECT GROUP_CONCAT(id ORDER BY id) FROM flow_his_task WHERE instance_id=i.id),
    (SELECT GROUP_CONCAT(action_code ORDER BY revision) FROM biz_request_event WHERE request_id=r.id)
  FROM biz_request r JOIN erp_approval_instance a ON a.document_type=r.code AND a.document_id=r.id
  JOIN flow_instance i ON i.id=a.instance_id WHERE r.id=${id}`);
// Force real overlap on the target row before letting either node proceed.
export async function race(decide,mark,table,where,ids,revision){
  const client=spawn(mysql,[...args,'--unbuffered'],{windowsHide:true});
  const exit=new Promise(resolve=>client.once('exit',resolve));
  client.stdin.write(`START TRANSACTION; SELECT 1 FROM ${table} FORCE INDEX(PRIMARY) WHERE ${where} FOR UPDATE;\n`);
  const locks=` FROM performance_schema.data_locks WHERE OBJECT_SCHEMA='pilot' AND OBJECT_NAME='${table}'
    AND LOCK_TYPE='RECORD' AND INDEX_NAME='PRIMARY'`;
  let pending;
  try{
    await expect.poll(()=>sql('SELECT COUNT(*)'+locks+" AND LOCK_STATUS='GRANTED'")).toBe('1');
    pending=Promise.allSettled([decide(ids[0],'A',revision),decide(ids[1],'B',revision)]);
    await expect.poll(()=>sql('SELECT COUNT(DISTINCT ENGINE_TRANSACTION_ID)'+locks+" AND LOCK_STATUS='WAITING'"),
      {timeout:8000}).toBe('2');
    mark('two-waiters',{table,revision});
  }finally{
    client.stdin.end('ROLLBACK;\n');
    await exit;
  }
  return (await pending).map(result=>{
    if(result.status==='rejected') throw result.reason;
    return result.value;
  });
}
