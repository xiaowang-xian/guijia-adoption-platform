CREATE TABLE IF NOT EXISTS app_user(user_id TEXT PRIMARY KEY, role TEXT DEFAULT 'citizen', nickname TEXT);
CREATE TABLE IF NOT EXISTS organization(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, name TEXT, city TEXT, address TEXT, intro TEXT, status TEXT DEFAULT 'pending',
  limit_same_city INTEGER DEFAULT 1, need_sealed_window INTEGER DEFAULT 0, no_infant INTEGER DEFAULT 0, need_experience INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS adopter_profile(user_id TEXT PRIMARY KEY, city TEXT, housing_type TEXT, sealed_window INTEGER, landlord_ok INTEGER,
  hours_per_day REAL, monthly_budget REAL, exp_years INTEGER, family_agree INTEGER, no_allergy INTEGER, has_infant INTEGER, cross_city_ok INTEGER,
  preferred_species TEXT, pref_tags TEXT);
CREATE TABLE IF NOT EXISTS animal(id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER, name TEXT, species TEXT, breed TEXT, age TEXT, gender TEXT,
  city TEXT, care_level TEXT, monthly_cost REAL, tags TEXT, status TEXT DEFAULT 'pending', health TEXT, descr TEXT,
  photo TEXT DEFAULT '', photos TEXT DEFAULT '[]', video_url TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS rescue_lead(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, category TEXT, urgency TEXT, city TEXT, address TEXT,
  descr TEXT, status TEXT DEFAULT 'pending', org_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS adoption_application(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, animal_id INTEGER, reason TEXT,
  status TEXT DEFAULT 'submitted', resubmit_count INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  adopted_at TEXT, last_followup_at TEXT, next_followup_at TEXT);
CREATE TABLE IF NOT EXISTS review_record(id INTEGER PRIMARY KEY AUTOINCREMENT, target_type TEXT, target_id INTEGER, status TEXT DEFAULT 'pending', reason TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS article(id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT, title TEXT, content TEXT, top INTEGER DEFAULT 0, status TEXT DEFAULT 'published', views INTEGER DEFAULT 0, summary TEXT DEFAULT '', cover TEXT DEFAULT '', read_min INTEGER DEFAULT 5, body TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS site_content(key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS notification(id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT, event TEXT, biz_id INTEGER, read INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS adoption_agreement(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL UNIQUE,
  template_version TEXT DEFAULT 'v1',
  content TEXT NOT NULL,
  citizen_signature TEXT DEFAULT '',
  org_signature TEXT DEFAULT '',
  citizen_signed_at TEXT,
  org_signed_at TEXT,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS application_record(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'followup',
  result TEXT DEFAULT '',
  content TEXT NOT NULL,
  staff_id TEXT DEFAULT '',
  staff_name TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS application_message(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  application_id INTEGER NOT NULL,
  sender_id TEXT NOT NULL,
  sender_role TEXT NOT NULL,
  sender_name TEXT DEFAULT '',
  content TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_animal_city_species_status ON animal(city, species, status);
CREATE INDEX IF NOT EXISTS idx_app_user_status ON adoption_application(user_id, status);
CREATE INDEX IF NOT EXISTS idx_app_animal_status ON adoption_application(animal_id, status);
CREATE INDEX IF NOT EXISTS idx_lead_city_status ON rescue_lead(city, status);
CREATE INDEX IF NOT EXISTS idx_review_target ON review_record(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_app_record_app ON application_record(application_id, id);
CREATE INDEX IF NOT EXISTS idx_app_message_app ON application_message(application_id, id);