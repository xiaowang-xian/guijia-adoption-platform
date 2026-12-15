INSERT INTO organization(user_id,name,city,address,intro,status,limit_same_city,need_sealed_window) VALUES('seed','西安爱心救助站','西安','西安市雁塔区','民间流浪动物救助团队','approved',1,1);
INSERT INTO animal(org_id,name,species,breed,age,gender,city,care_level,monthly_cost,tags,status,health,descr) VALUES
 (1,'咪咪','猫','中华田园猫','2岁','母','西安','中',500,'["亲人","安静","独立"]','available','已免疫已绝育','性格温顺，适合家庭领养。'),
 (1,'豆豆','狗','柯基','1岁','公','西安','高',800,'["活泼","粘人"]','available','已免疫','精力旺盛，需要较多陪伴。'),
 (1,'雪球','猫','英短','3岁','母','西安','低',400,'["安静","独立"]','available','已免疫已绝育','安静独立，适合上班族。'),
 (1,'大黄','狗','中华田园犬','4岁','公','咸阳','中',600,'["亲人","安静"]','available','已免疫','忠诚亲人。');
INSERT INTO rescue_lead(user_id,category,urgency,city,address,descr,status) VALUES('seed','伤病','紧急','西安','小寨公园附近','发现一只受伤流浪猫，需要救助','approved');
INSERT INTO rescue_lead(user_id,category,urgency,city,address,descr,status) VALUES('seed','流浪母幼','一般','西安','大学城','一窝流浪小猫待救助','pending');
INSERT INTO review_record(target_type,target_id,status) VALUES('lead',2,'pending');
INSERT INTO article(category,title,content,top) VALUES
 ('平台公告','欢迎使用流浪动物领养匹配平台','本平台提供求助上报、领养匹配与公益资讯服务。',1),
 ('科普知识','领养前的准备：封窗与陪伴','养猫务必封窗，每日保证陪伴时间。',0),
 ('领养活动','本周六线下领养日','欢迎市民到场了解待领养动物。',0);