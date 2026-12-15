# -*- coding: utf-8 -*-
"""爬取真实领养数据（首都爱护动物协会 cawabj.cn）→ 下载真实照片 → 生成种子 SQL + 科普库。"""
import json, os, urllib.request, ssl

BASE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.join(BASE, 'public', 'animals')
os.makedirs(IMG, exist_ok=True)
ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE

A = [
 # name, species, breed, gender, age, neutered, vaccinated, care, cost, tags, status, sponsor, desc, src, img
 ("黄嘻嘻","狗","田园犬","公","1岁3个月",1,1,"中",600,["活泼","温顺"],"available","2027-04-30","慢热懂事修勾，熟悉环境和家人后十分粘人，偏爱贴身陪伴。","directus-animal-164","164-8fe57cd8e80c4179e9b5931d8bb09fd7345595c7d2df88cbf6db6b37f827a593.jpg"),
 ("超超","狗","中华田园犬","母","7岁2个月",1,1,"高",800,["温顺","安静","活泼"],"available","2026-12-31","脊椎先天畸形，压迫神经，后腿没有知觉，已截肢。活泼亲人，阳光积极，每次出来遛弯活动，都会用前肢将身体撑起，跑来跑去。","directus-animal-143","143-10020e55ba2636c80513ceea3734dfb948ea6b3f7f14fdcad4c27ac0857c4df9.jpg"),
 ("布朗尼","猫","中华田园猫","母","1岁11个月",1,1,"中",450,["安静","温顺"],"available","2027-05-26","颇有小脾气的傲娇小女喵，顺毛驴，爱生气，也喜欢贴贴蹭蹭，一叫就来。","directus-animal-129","129-465799a3b3373da9b79f0bd7e6c90d65ad01eec09eb2b1bf23c73aa4b9853713.jpg"),
 ("黄小九","猫","中华田园猫","公","3岁1个月",1,1,"中",450,["温顺","安静","活泼"],"available","2027-04-30","戴白手套的小绅士，翘屁嫩猫，叫它名字第一个给出反应的部位是翘到可以顶一瓶汽水的屁屁，可爱粘人。","directus-animal-105","105-b92e6075ad137b6cc467eec35ee2b9590962408bb8f927a02f8091df0671cc98.jpg"),
 ("乐乐","狗","拉布拉多串串","母","6岁8个月",1,1,"中",700,["温顺","安静"],"available","","退役疗愈犬。活泼爱笑的纯黑小女生，性格温顺亲人，乖巧懂事，爱吃好吃的，喜欢围绕在人的身边，贴心小棉袄一枚。","directus-animal-21","21-2810c5d05b1540293c2c1904abf3fc8a52a7702285b6a15024d7a171cb075414.jpg"),
 ("瞅瞅","狗","梗犬混血","母","1岁11个月",1,1,"中",650,["温顺","安静","活泼"],"available","","软呼呼的腼腆小可爱，初期安静内敛，相处久了秒变粘人小跟班。","directus-animal-165","165-f9386c7dbc6ee2c65e57ce7daa0bce474f3ce77fb17b5414d00866d49c4ff32f.jpg"),
 ("麦麦","狗","梗犬混血","母","成年",1,1,"中",650,["温顺","安静"],"available","","性格温顺亲人，属于慢热型狗狗，初期会略带拘谨，熟悉后格外粘人乖巧。","directus-animal-161","161-434a8c3ee7ec8cc30b67921d77d118d2fa554ceed305cd0a67ab9bd7e9933721.jpg"),
 ("玥玥","狗","中华田园犬/拉布拉多串串","母","3岁1个月",1,1,"高",750,["安静","温顺","活泼"],"available","","活泼可爱的鬼灵精，体型虽大，本质还是个宝宝，毫无压迫感，半点没有攻击性。见到人就疯狂摇尾巴，乖巧可爱有分寸。（肩高超限，北京市内重点管理区无法办理犬证）","directus-animal-115","115-a5e6dddde2e82714318d1f2540a2fde5110187844ada700349fa5d425e039b9e.jpg"),
 ("小麦","猫","中华田园猫-狸花加白","母","11个月",0,0,"中",400,["亲人","活泼","可爱"],"available","","非常美丽的淡色彩狸，软萌好撸，活泼可爱，喜欢跟小猫玩耍。","01M9DFYXKA1S5M58XQPMYNBY1S","1796822886028-uh8rdh-image-1796822885041"),
 ("小佐","猫","中华田园猫-奶牛","公","7个月",0,0,"中",400,["亲人","温顺","可爱"],"available","","长相奇特的小奶牛，性格超级无敌棒，喜欢贴贴，非常温顺亲人。","01M9DFMK1KVMZ253VRY6MTNRQ4","1796822545231-ecfylj-MVIMG_20261112_104242.jpg"),
 ("果子","猫","田园英短串串","公","3个月",0,0,"中",400,["活泼","温顺","亲人"],"available","","贪吃小猫，活泼可爱，喜欢跟小猫玩耍。","01M7M8BA09P1E26WW04S3QNBPN","1796884998518-ihe0zo-image-1796884997619"),
 ("饼子","猫","田园猫","公","3个月",0,0,"中",400,["活泼","温顺","亲人"],"available","","活泼可爱的小猫，喜欢跟小猫玩耍，非常亲人贪吃。","01M7M895K69JQY7SFBRQDA9482","1796885018686-6z6q8v-image-1796885017792"),
 ("包子","猫","中华田园猫-纯狸","母","3个月",0,0,"中",400,["温顺","亲人"],"available","","活泼温顺可爱的小猫，性格淡淡的。","01M7M86FVE5F2435KBFMZA0ATY","1796884789948-x6vwxg-image-1796884789049"),
 ("翩翩","猫","田园猫","母","1岁11个月",0,0,"低",400,["温顺","贪吃","亲人"],"available","","比较贪吃，安静腼腆温顺的小猫。","01M7M77MJ9PPEMEB85C6MZPVBC","1795429586442-frqphe-image-1795429586891"),
 ("芒果核","猫","田园猫","公","4岁11个月",0,0,"高",600,[],"off","","肝损伤需要特殊照护的小猫，比较怂。","01M7M6WS7PREMPE9B2YSX35N0M","1795445168574-apox2q-image-1795445168371"),
 ("汽水","猫","中华田园猫-橘白","公","2岁11个月",0,0,"高",600,[],"off","","智力障碍，耳聋小猫，看不到人就会一直大叫。","01M7M6TH2HWF168H97W1X4M3Z5","1795430388699-kr9wyc-d4acb8ab8db28679ecb906026f9b5d6e.jpg"),
]

def dl(url, path):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.cawabj.cn/'})
    with urllib.request.urlopen(req, timeout=60, context=ctx) as r, open(path, 'wb') as f:
        f.write(r.read())

records = []
for i, a in enumerate(A, 1):
    name, sp, breed, gender, age, neu, vac, care, cost, tags, status, sponsor, desc, src, img = a
    remote = f"https://cawasys.tos-cn-beijing.volces.com/media/{'' if img.startswith('17') else 'directus-animals/'}{img}?x-tos-process=image%2Fresize%2Cm_lfit%2Cw_900%2Fformat%2Cjpg%2Fquality%2Cq_82"
    fn = f"a{i:02d}.jpg"
    try:
        dl(remote, os.path.join(IMG, fn)); ok = True
    except Exception as e:
        print('dl fail', name, e); ok = False
    records.append(dict(id=i, name=name, species=sp, breed=breed, gender=gender, age=age, neutered=neu, vaccinated=vac,
                        care_level=care, monthly_cost=cost, tags=tags, status=status, sponsor=sponsor, descr=desc,
                        city='北京', photo=f'animals/{fn}' if ok else '', source_url=f'https://www.cawabj.cn/adopt/{src}?orgSlug=cawa',
                        health=('已绝育 · 已免疫' if neu and vac else '待绝育 · 待免疫')))

with open(os.path.join(BASE, 'real_animals.json'), 'w', encoding='utf-8') as f:
    json.dump(records, f, ensure_ascii=False, indent=1)

def q(s): return "'" + str(s).replace("'", "''") + "'"
lines = ["DELETE FROM animal;", "DELETE FROM article;", "DELETE FROM sqlite_sequence WHERE name IN ('animal','article');"]
for r in records:
    lines.append("INSERT INTO animal(id,org_id,name,species,breed,age,gender,city,care_level,monthly_cost,tags,status,health,descr,photo,source_url,sponsor,neutered,vaccinated) VALUES(%d,1,%s,%s,%s,%s,%s,%s,%s,%d,%s,%s,%s,%s,%s,%s,%s,%d,%d);" % (
        r['id'], q(r['name']), q(r['species']), q(r['breed']), q(r['age']), q(r['gender']), q(r['city']), q(r['care_level']),
        r['monthly_cost'], q(json.dumps(r['tags'], ensure_ascii=False)), q(r['status']), q(r['health']), q(r['descr']),
        q(r['photo']), q(r['source_url']), q(r['sponsor']), r['neutered'], r['vaccinated']))

ART = [
 ("领养指南","领养全流程：从心动到接它回家","先浏览档案筛选物种/城市/性格，完善领养人档案后获取七维匹配推荐；提交申请经机构初审、面谈、家访、签约、交接、回访六阶段。签约前动物置为已预订，交接后置为已领养，全程状态可追溯。理性领养、负责到底，领养前请确认住房封窗、家人同意、经济预算与每日陪伴时间。",6,"animals/a03.jpg"),
 ("健康免疫","猫狗疫苗与驱虫时间表","幼猫首免约8周龄起猫三联，间隔3-4周共2-3针，狂犬疫苗3月龄以上；幼犬首免6-8周龄起犬四联/六联，间隔3-4周共3针，狂犬3月龄。成年后每年加强。体内驱虫幼龄每月一次、成年每3个月一次；体外驱虫每月一次。领养时务必核对免疫本与绝育记录。",7,"animals/a04.jpg"),
 ("健康免疫","绝育的利与弊：什么时候做合适","绝育可降低子宫蓄脓、乳腺肿瘤、睾丸肿瘤与前列腺疾病风险，减少发情嚎叫、标记与出走。建议猫6月龄左右、犬依体型6-12月龄，术前体检、术后伊丽莎白圈与限制运动。绝育后代谢下降，需控制热量防肥胖。",6,"animals/a09.jpg"),
 ("行为训练","新猫到家：应激期照护清单","前两周提供独立安静房间、躲藏箱、原有猫粮与猫砂，避免强行抱摸与洗澡；用费洛蒙与固定作息降低应激。观察食欲、排泄与精神，异常及时就医。多猫家庭先隔离再逐步气味交换、视觉接触、监督合笼。",7,"animals/a10.jpg"),
 ("行为训练","犬行为正向训练入门","以奖励为基础标记正确行为（响片/口头标记+零食），忽略或_redirect_错误行为，避免体罚。基础指令：坐下、等待、召回、松绳随行。每天短时多次训练，社会化期多接触人、犬、环境声音。",6,"animals/a06.jpg"),
 ("救助科普","什么是 TNR：流浪猫的科学管理","TNR 即捕捉-绝育-放归，是控制流浪猫数量、减少发情扰民与疾病传播的人道手段。配合定点投喂与社区共建，可稳定群落、降低扑杀争议。领养代替购买、绝育代替扑杀是核心原则。",5,"animals/a13.jpg"),
 ("法律法规","领养的法律与责任边界","领养构成饲养关系，饲养人承担管理义务：犬只登记办证、牵绳、清理粪便、防疫；遗弃与虐待可能承担治安乃至刑事责任。北京重点管理区禁养烈性犬与超肩高犬只，领养前务必核对当地养犬管理条例。",6,"animals/a08.jpg"),
 ("领养指南","封窗与阳台安全：养猫第一课","猫对高度与移动物体敏感，未封窗易坠楼（高楼综合征）。纱窗需金刚网或加密网并锁扣，阳台全封闭，避免仅用普通纱窗。封窗是领养审核的硬性条件之一，也是匹配居住维度的关键项。",5,"animals/a02.jpg"),
]
for i, (cat, title, body, rm, cover) in enumerate(ART, 1):
    lines.append("INSERT INTO article(id,category,title,content,top,status,cover,read_min,body) VALUES(%d,%s,%s,%s,%d,'published',%s,%d,%s);" % (
        i, q(cat), q(title), q(body[:60]), 1 if i == 1 else 0, q(cover), rm, q(body)))

with open(os.path.join(BASE, 'seed_real.sql'), 'w', encoding='utf-8') as f:
    f.write('\n'.join(lines))
print('animals:', len(records), 'articles:', len(ART))
print('photos:', sum(1 for r in records if r['photo']))