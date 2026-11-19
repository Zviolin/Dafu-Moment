"""Build deterministic DB3 rows and SQL from bundled sources."""
from pathlib import Path
from collections import defaultdict, Counter
from datetime import date, datetime, timedelta
import json, re, csv
ROOT=Path(__file__).resolve().parents[1]
read=lambda n:json.loads((ROOT/n).read_text(encoding='utf-8'))
def write(n,v):
 p=ROOT/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(v,ensure_ascii=False,indent=2),encoding='utf-8')
rows=read('source/db3-original-rows.json');mapping=read('source/id-map.json');snap=read('source/website-snapshot.json')
names=['小陈今天吃什么','阿圆','周三不早八','一碗饭','林同学','吃饭要紧','小何','晚饭吃了没','今天不想排队','小橘','阿宁','饭搭子','山月','多加一点饭','小林不吃葱','米粒','橙子','南风','阿泽','小邱']
loc={x['id']:x for x in rows['location']};st={x['id']:x for x in rows['station']};di={x['id']:x for x in rows['dish']}
point_map={x['bundle_id']:x['site_id'] for x in mapping['point_to_location']}
st_map={x['bundle_id']:x['site_id'] for x in mapping['station']};di_map={x['bundle_id']:x['site_id'] for x in mapping['dish']}
# Keep primary keys, relationships, moderation status and privacy unchanged.
for i,u in enumerate(rows['user']):u['nickname']=names[i];u['student_no']=f'202499{i+1:03d}'
for x in rows['station']:
 if '演示' in x['name']:x['name']='便民小吃窗口'
for x in rows['dish']:x['name']=re.sub(r'【(?:合成|演示)】|[（(](?:合成|演示)[）)]','',x['name']).strip()
for x in rows['dish']:
 if x.get('price_unit'):x['price_unit']=x['price_unit'].replace('估算演示价','估算价')
# Shift the fixed review dataset by four days so its newest day is 2026-11-03.
for table in rows.values():
 for x in table:
  for k,v in list(x.items()):
   if isinstance(v,str) and re.fullmatch(r'2026-\d\d-\d\d(?: \d\d:\d\d:\d\d)?',v):
    fmt='%Y-%m-%d %H:%M:%S' if ' ' in v else '%Y-%m-%d';x[k]=(datetime.strptime(v,fmt)+timedelta(days=4)).strftime(fmt)
review_text=['{dish}分量够吃，配米饭刚好。下次想试试店里其他口味。','中午来吃了{dish}，整体比较合口味，吃得挺满足。','今天选了{dish}，口味没有那么重，吃完挺舒服。','和室友一起点了{dish}，两个人分着尝了一下，吃得挺饱。','{dish}还是熟悉的做法，不知道吃什么的时候会想到这一份。','饭点来的人有点多，{dish}等了几分钟才拿到，整体还可以。','{dish}比想象中清淡一点，喜欢重口的可以自己加调料。','这次点的{dish}吃完了，配菜种类还可以，午饭简单解决。']
for i,x in enumerate(rows['review']):
 dish=di.get(x.get('dish_id'),{}).get('name') or '这顿饭';x['content']=review_text[i%len(review_text)].format(dish=dish)
 if re.search(r'汁|牛奶冰|奶茶|豆花|椰奶冰|糖水',dish):x['content']=[f'{dish}的甜度对我来说刚好，下午和朋友一起点的。',f'饭后点了一份{dish}，口感比较清爽，下次还想试试别的口味。',f'今天试了{dish}，没有想象中那么甜，刚好解解馋。'][i%3]
 elif re.search(r'面|粉|饭|饺|馄饨|锅盔|肉夹馍|煎包|年糕',dish):x['content']=[f'{dish}分量够吃，午饭这一份就差不多了。',f'下课后过来点了{dish}，上得挺快，分量也够。',f'{dish}还是熟悉的口味，不想纠结午饭吃什么的时候会点。'][i%3]
for i,x in enumerate(rows['check_in']):x['note']=['午饭和室友一起吃的。','下课后过来吃饭。','今天换一家试试。','晚饭吃得挺饱。'][i%4]
owned=[c for c in rows['check_in'] if c['user_id']==rows['user'][0]['id']]
used={j['check_in_id'] for j in rows['journal']}
recent=[c['id'] for c in sorted(owned,key=lambda c:c['check_in_date'],reverse=True) if c['id'] not in used]
for j,cid in zip(rows['journal'][:2],recent[:2]):j['check_in_id']=cid
for i,x in enumerate(rows['journal']):x['note']=['今天没有赶时间，慢慢吃完了这顿饭。','和室友商量了半天，最后还是来这里吃。','记一下今天的午饭，下次不知道吃什么可以翻回来看看。','这几天忙着上课，能好好吃一顿就很满足。'][i%4]
for x in rows['notification']:x['content']={1:'你的点评收到了新的赞',2:'有人回复了你的点评',3:'你关注的内容有了新动态'}.get(x['type'],'你有一条新消息')
for x in rows['taste_profile']:
 if x.get('taste_style'):x['taste_style']=x['taste_style'].replace('演示：','')
for x in rows['recommendation']:x['reason']='根据近期浏览和口味偏好推荐'
links=defaultdict(list)
for x in rows['post_link']:links[x['post_id']].append(x)
for i,x in enumerate(rows['post']):
 ds=[di[l['biz_id']] for l in links[x['id']] if l['biz_type']==2 and l['biz_id'] in di]
 # post_link biz_type is schema-defined: 1 location, 2 dish.
 title=([f"下课后吃点{ds[0]['name']}",f"今天点的{ds[0]['name']}",f"{ds[0]['name']}，这一份刚好",f"记一下这份{ds[0]['name']}"][i%4]) if ds else ['最近吃饭的几个去处','下课后的吃饭记录','和室友一起找吃的'][i%3]
 x['content']=title+'\n'+['这几家都是最近路过时记下来的，整理在一起，下次找吃的方便一点。','每次下课都要想吃什么，先把想试的几样记下来，下次和室友一起去。','不赶时间的时候会换着吃，顺手记录一下这一周的用餐选择。'][i%3]
 x['images']=list(dict.fromkeys(d['image'] for d in ds if d.get('image')))[:3]
# Use dedicated DB3 image child tables, never invent a review.images column.
rows['review_image']=[];rows['check_in_image']=[];rows['journal_image']=[]
for x in rows['review']:
 image=di.get(x.get('dish_id'),{}).get('image')
 if image:rows['review_image'].append({'id':88600001+len(rows['review_image']),'review_id':x['id'],'object_key':image,'sort':0})
ci_ds=defaultdict(list)
for x in rows['check_in_dish']:ci_ds[x['check_in_id']].append(di[x['dish_id']])
for x in rows['check_in']:
 for image in list(dict.fromkeys(d['image'] for d in ci_ds[x['id']] if d.get('image')))[:3]:rows['check_in_image'].append({'id':88700001+len(rows['check_in_image']),'check_in_id':x['id'],'object_key':image,'sort':0})
ci_imgs=defaultdict(list)
for x in rows['check_in_image']:ci_imgs[x['check_in_id']].append(x['object_key'])
for x in rows['journal']:
 for image in ci_imgs[x['check_in_id']]:rows['journal_image'].append({'id':88800001+len(rows['journal_image']),'journal_id':x['id'],'object_key':image,'sort':0})
for l in rows['post_link']:assert l['biz_id'] in (loc if l['biz_type']==1 else di),l
write('db3/rows.json',rows)
# Validate columns and declared references against the original schema.
schema=(ROOT/'sql/00_schema.sql').read_text(encoding='utf-8');table_cols={}
for table,body in re.findall(r'CREATE TABLE IF NOT EXISTS `(\w+)` \((.*?)\) ENGINE=',schema,re.S):table_cols[table]=set(re.findall(r'^\s+`(\w+)`',body,re.M))
for table,rs in rows.items():
 assert table in table_cols,table
 for row in rs:assert set(row)<=table_cols[table],(table,set(row)-table_cols[table])
foreign=(ROOT/'sql/01_foreign_keys.sql').read_text(encoding='utf-8')
for table,cols,target,tcols in re.findall(r'ALTER TABLE `(\w+)`.*?FOREIGN KEY \((.*?)\) REFERENCES `(\w+)` \((.*?)\)',foreign):
 if table not in rows or target not in rows:continue
 c=re.findall(r'`(\w+)`',cols);tc=re.findall(r'`(\w+)`',tcols);values={tuple(x.get(k) for k in tc) for x in rows[target]}
 for row in rows[table]:
  key=tuple(row.get(k) for k in c)
  if all(v is not None for v in key):assert key in values,(table,c,key,target)
def sqlval(v):
 if v is None:return 'NULL'
 if isinstance(v,(int,float)):return str(v)
 if isinstance(v,(dict,list)):v=json.dumps(v,ensure_ascii=False,separators=(',',':'))
 return "'"+str(v).replace('\\','\\\\').replace("'","''").replace('\n','\\n')+"'"
lines=['-- Synthetic local review data. Isolated database only; not a migration for the old production schema.','USE `dafu_phase2_preview_20261103`;','SET NAMES utf8mb4;','START TRANSACTION;']
for table,rs in rows.items():
 for x in rs:
  cols=list(x);key=['id'] if 'id' in x else cols[:2];where=' AND '.join('`'+k+'`='+sqlval(x[k]) for k in key)
  lines.append('INSERT INTO `'+table+'` ('+','.join('`'+k+'`' for k in cols)+') SELECT '+','.join(sqlval(x[k]) for k in cols)+' WHERE NOT EXISTS (SELECT 1 FROM `'+table+'` WHERE '+where+');')
lines+=['COMMIT;'];(ROOT/'sql/03_rows.sql').write_text('\n'.join(lines)+'\n',encoding='utf-8')
counts={k:len(v) for k,v in rows.items()};write('counts.json',counts)
write('provenance.json',{'sources':['https://dafu-moment.zviolin.online/api/canteens','https://dafu-moment.zviolin.online/api/stations','https://dafu-moment.zviolin.online/api/dishes','https://hqc.fzu.edu.cn/info/1032/3247.htm'],'collected':'2026-11-03','db_schema':'C-数据库设计3.0 (1).zip','snapshot_objects':{'points':60,'stations':70,'dishes':158},'synthetic':{'new_dishes':104,'new_stations':10,'user_behavior':'all user/review/post/checkin/journal/favorite/notification rows'},'new_rows_moderation_unchanged':True,'date_shift_days':4,'recent_journal_links_adjusted':2,'image_policy':'Only matching dish images, no unrelated placeholders assigned','price_verified':False,'remote_writes':False})
cn={'location':'点位','business_info':'营业信息','station':'档口','dish':'菜品','user':'用户','privacy_setting':'隐私设置','dietary_profile':'饮食档案','dietary_restriction':'忌口与过敏','check_in':'打卡','check_in_dish':'打卡所选菜品','footprint':'足迹','journal':'手账','review':'点评','rating_detail':'逐维评分','review_like':'点赞','user_achievement':'成就进度','favorite_group':'收藏分组','favorite':'收藏','post':'长帖','post_link':'长帖关联','notification':'通知','taste_profile':'口味画像','recommendation':'推荐记录','recommendation_item':'推荐结果条目','review_image':'点评图片','check_in_image':'打卡图片','journal_image':'手账图片'}
with (ROOT/'分类总表.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['分类','数据库表','数量','查看方式'])
 for k,n in counts.items():w.writerow([cn[k],k,n,{'dish':'搜索/菜单/菜品详情','review':'点评圈/档口详情','post':'点评圈','check_in':'足迹','journal':'足迹-手账','user_achievement':'成就','notification':'通知','favorite':'我的收藏'}.get(k,'数据包JSON/SQL')])
with (ROOT/'尚缺对应图片的新增菜品.csv').open('w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f);w.writerow(['菜品ID','菜名','档口','点位','价格','单位'])
 for x in rows['dish']:
  if not x.get('image'):w.writerow([x['id'],x['name'],st[x['station_id']]['name'],loc[st[x['station_id']]['location_id']]['name'],x['price'],x['price_unit']])
print(json.dumps({'tables_with_rows':len(rows),'counts':counts,'schema_columns_verified':True},ensure_ascii=False))
