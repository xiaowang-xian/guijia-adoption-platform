INSERT OR IGNORE INTO app_user(user_id, role, nickname) VALUES
  ('demo-citizen', 'citizen', '演示市民'),
  ('demo-org', 'org', '西安爱心救助站'),
  ('demo-admin', 'admin', '演示管理员');

INSERT OR IGNORE INTO organization(id, user_id, name, city, address, intro, status,
  limit_same_city, need_sealed_window, no_infant, need_experience)
VALUES
  (1, 'demo-org', '北京爱心救助站', '北京', '北京市朝阳区', '本地救助机构演示数据', 'approved', 0, 1, 0, 0);

INSERT OR IGNORE INTO adopter_profile(
  user_id, city, housing_type, sealed_window, landlord_ok, hours_per_day,
  monthly_budget, exp_years, family_agree, no_allergy, has_infant,
  cross_city_ok, preferred_species, pref_tags
) VALUES (
  'demo-citizen', '北京', 'own', 1, 1, 6.0,
  600.0, 3, 1, 1, 0,
  0, '猫', '["亲人", "安静", "粘人"]'
);
