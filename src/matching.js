/* 七维领养匹配引擎：纯函数，便于单元测试与论文算例复现。 */
export const WEIGHTS = {
  housing: .20,
  companionship: .20,
  economy: .15,
  experience: .15,
  family: .10,
  distance: .10,
  preference: .10
};

export const DIM_LABEL = {
  housing: '居住条件',
  companionship: '陪伴时间',
  economy: '经济能力',
  experience: '养宠经验',
  family: '家庭支持',
  distance: '地理距离',
  preference: '偏好契合'
};

const CARE_NEED = { 低: 2, 中: 4, 高: 6 };

export const jaccard = (a, b) => {
  a = new Set(a || []);
  b = new Set(b || []);
  const union = new Set([...a, ...b]);
  if (!union.size) return 0;
  let intersection = 0;
  a.forEach(x => { if (b.has(x)) intersection++; });
  return intersection / union.size;
};

export const housingScore = (housingType, sealedWindow, landlordOk, needWindow) => {
  const windowReady = !!sealedWindow || !needWindow;
  if (housingType === 'own') return windowReady ? 100 : 80;
  return landlordOk ? (windowReady ? 85 : 65) : 30;
};

export const companionshipScore = (hours, careLevel) =>
  Math.min(100, (hours || 0) / (CARE_NEED[careLevel] || 4) * 100);

export const economyScore = (budget, monthlyCost) =>
  monthlyCost <= 0 ? 100 : Math.min(100, (budget || 0) / monthlyCost * 100);

export const experienceScore = (years, careLevel) => {
  if (years >= 3) return { 低: 100, 中: 90, 高: 75 }[careLevel] ?? 80;
  if (years >= 1) return { 低: 90, 中: 75, 高: 55 }[careLevel] ?? 70;
  return { 低: 70, 中: 40, 高: 20 }[careLevel] ?? 40;
};

export const familyScore = (familyAgree, noAllergy) =>
  !familyAgree ? 20 : noAllergy ? 100 : 40;

export const distanceScore = (sameCity, distanceKm, crossCityAllowed) => {
  if (!sameCity) return crossCityAllowed ? 30 : 0;
  if (distanceKm <= 5) return 100;
  if (distanceKm <= 20) return 80;
  return 60;
};

export const preferenceScore = (userTags, animalTags) =>
  !userTags || !userTags.length ? 60 : jaccard(userTags, animalTags) * 100;

export function hardFilter(profile, animal, org, hasPendingApplication) {
  return animal.status === 'available'
    && !(org.limit_same_city && profile.city !== animal.city)
    && !(profile.preferred_species && animal.species !== profile.preferred_species)
    && !(org.need_sealed_window && !profile.sealed_window)
    && !(org.no_infant && profile.has_infant)
    && !(org.need_experience && (profile.exp_years || 0) < 1)
    && !hasPendingApplication;
}

export function subScores(profile, animal, org, distanceKm) {
  return {
    housing: housingScore(profile.housing_type, profile.sealed_window, profile.landlord_ok, org.need_sealed_window),
    companionship: companionshipScore(profile.hours_per_day, animal.care_level),
    economy: economyScore(profile.monthly_budget, animal.monthly_cost),
    experience: experienceScore(profile.exp_years, animal.care_level),
    family: familyScore(profile.family_agree, profile.no_allergy),
    distance: distanceScore(profile.city === animal.city, distanceKm, profile.cross_city_ok),
    preference: preferenceScore(profile.pref_tags, animal.tags)
  };
}

export const totalScore = scores =>
  Math.round(Object.keys(WEIGHTS).reduce((sum, key) => sum + WEIGHTS[key] * scores[key], 0) * 100) / 100;

export const grade = score => score >= 80 ? 'high' : score >= 60 ? 'recommend' : 'none';

export const GRADE_NAME = { high: '高度推荐', recommend: '推荐', none: '可检索' };

export function matchOne(profile, animal, org, distanceKm, hasPendingApplication) {
  if (!hardFilter(profile, animal, org, hasPendingApplication)) return null;
  const scores = subScores(profile, animal, org, distanceKm);
  const total = totalScore(scores);
  return {
    animal_id: animal.id,
    total,
    grade: grade(total),
    dims: Object.keys(WEIGHTS).map(key => ({
      key,
      label: DIM_LABEL[key],
      score: Math.round(scores[key] * 10) / 10,
      weight: WEIGHTS[key]
    }))
  };
}

export const EXAMPLE = {
  profile: {
    housing_type: 'own',
    sealed_window: true,
    landlord_ok: true,
    hours_per_day: 6,
    monthly_budget: 600,
    exp_years: 3,
    family_agree: true,
    no_allergy: true,
    city: '西安',
    pref_tags: ['亲人', '安静', '粘人'],
    preferred_species: '猫',
    has_infant: false,
    cross_city_ok: false
  },
  animal: {
    id: 1,
    species: '猫',
    city: '西安',
    care_level: '中',
    monthly_cost: 500,
    tags: ['亲人', '安静', '独立'],
    status: 'available'
  },
  org: { limit_same_city: 1, need_sealed_window: 1, no_infant: 0, need_experience: 0 }
};
