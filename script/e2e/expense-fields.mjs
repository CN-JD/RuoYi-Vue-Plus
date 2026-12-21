import {expect,button} from './browser.mjs';

export const prompt='报销表单按顺序只有五个字段，全部必填：费用日期（日期）、部门（单行文本）、项目名称（单行文本）、事由（多行文本）、金额明细（金额明细）。';
export const fields=[['费用日期','date'],['部门','text'],['项目名称','text'],['事由','textarea'],['金额明细','amountLines']];
const kinds={text:'单行文本',date:'日期',textarea:'多行文本',amountLines:'金额明细'};
export const form=['2027-01-12','研发部','设备调研','实地调研报销'];

export async function fillHeader(scope){
  const date=scope.getByPlaceholder('选择日期');
  await date.fill(form[0]);
  await date.press('Enter');
  await expect(date).toHaveValue(form[0]);
  for(let i=1;i<4;i++) await scope.getByPlaceholder('填写'+fields[i][0],{exact:true}).fill(form[i]);
}

// Preserve matching suggestions. Correct mismatches through the designer and log every edit.
export async function completeFields(page,proposed,mark){
  const rows=page.locator('.field');
  const draft=proposed.map(({label,type,required})=>({label,type,required}));
  const edits=[];
  mark('field-start',{proposed:draft.map(f=>({...f})),missing:fields.filter(([name])=>!draft.some(f=>f.label===name)).map(f=>f[0])});
  await expect(rows).toHaveCount(draft.length);
  for(let i=0;i<fields.length;i++){
    const [label,type]=fields[i];
    let j=draft.findIndex((f,k)=>k>=i&&f.label===label&&f.type===type);
    if(j<0){
      await button(page,'＋ '+kinds[type]).click();
      j=draft.length;
      await page.getByPlaceholder('字段名称 '+(j+1),{exact:true}).fill(label);
      draft.push({label,type,required:type==='amountLines'});
      edits.push('add:'+label);
    }
    const [match]=draft.splice(j,1);
    for(;j>i;j--){
      await rows.nth(j).getByTitle('上移').click();
      edits.push('up:'+label);
    }
    draft.splice(i,0,match);
    if(!match.required){
      await rows.nth(i).locator('.el-checkbox').click();
      edits.push('required:'+label);
    }
  }
  while(draft.length>fields.length){
    await button(rows.last(),'删除').click();
    edits.push('remove:'+draft.pop().label);
  }
  for(const [i,[label,type]] of fields.entries()){
    await expect(rows.nth(i).locator('.el-tag').first()).toHaveText(kinds[type]);
    await expect(page.getByPlaceholder('字段名称 '+(i+1),{exact:true})).toHaveValue(label);
    await expect(rows.nth(i).locator('.el-checkbox')).toHaveClass(/is-checked/);
  }
  mark('fields-ready',{edits});
}
