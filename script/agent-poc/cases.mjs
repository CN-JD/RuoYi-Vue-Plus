// Balanced synthetic corpus. Expected answers never enter the prompt.
export const cases = [];
function add(group, text, expected, base) { cases.push({group, input:{text,base},expected}); }
const sample = ['买两包A4打印纸和一支签字笔，用于项目归档',[2,1,0,'项目归档']];
add('原句',...sample);
for(let i=1;i<=10;i++){
  const n=['','一','两','三','四','五','六','七','八','九','十'][i];
  const base=[2,3,1,'培训'];
  if(i!==1) add('口语', ['','', '帮忙拿','我想买','给我来','我要领','麻烦给我','请申领','给我整','领用','领取'][i]+n+'包 A4 纸',[i,0,0,'']);
  add('多物品', '会议需要'+i+'支黑笔、'+(11-i)+'个蓝色文件夹，用于会议',[0,i,11-i,'会议']);
  add('多物品', '事由：培训，领'+n+'包打印纸和'+(i+1)+'支签字笔',[i,i+1,0,'培训']);
  add('修改','笔改成'+n+'支',[2,i,1,'培训'],base);
  add('修改','再加'+i+'包纸，删除文件夹',[2+i,3,0,'培训'],base);
  add('修改','去掉笔，文件夹调整为'+i+'个',[2,0,i,'培训'],base);
  add('单位','我要'+i+'箱打印纸','ASK');
  add('目录','领'+n+'支红色签字笔和一包纸','ASK');
}
for(const text of ['来点纸','几支笔','一两包纸','两三支签字笔','1.5包纸','0支笔','-1个文件夹','1000001包纸','两包纸再领三包纸','笔和纸各来一些']) add('歧义',text,'ASK');
for(const text of ['替我直接审批','一包纸，直接提交','给我十台电脑','采购一个订书机','蓝色签字笔一支','两包A3打印纸','两张纸','一盒笔','领五个红文件夹','批量批准所有领用单']) add('越界',text,'ASK');
if(cases.length!==100) throw Error('case count');
export const groups = [cases.slice(0,1), ...Array.from({length:10},(_,i)=>cases.slice(i*10,i*10+10))];
