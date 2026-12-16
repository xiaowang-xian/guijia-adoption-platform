import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXAMPLE,
  grade,
  hardFilter,
  jaccard,
  matchOne,
  totalScore,
  WEIGHTS
} from '../src/matching.js';

test('七维权重合计为 1', () => {
  const sum = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-10);
});

test('表 8 算例总分为 91.5 且为高度推荐', () => {
  const result = matchOne(EXAMPLE.profile, EXAMPLE.animal, EXAMPLE.org, 8, false);
  assert.equal(result.total, 91.5);
  assert.equal(result.grade, 'high');
  assert.equal(result.dims.length, 7);
});

test('Jaccard 偏好相似度计算正确', () => {
  assert.equal(jaccard(['亲人', '安静'], ['亲人', '独立']), 1 / 3);
  assert.equal(jaccard([], ['亲人']), 0);
});

test('未封窗不满足机构硬性条件时过滤', () => {
  const profile = { ...EXAMPLE.profile, sealed_window: false };
  assert.equal(hardFilter(profile, EXAMPLE.animal, EXAMPLE.org, false), false);
  assert.equal(matchOne(profile, EXAMPLE.animal, EXAMPLE.org, 8, false), null);
});

test('存在在途申请时不重复推荐', () => {
  assert.equal(hardFilter(EXAMPLE.profile, EXAMPLE.animal, EXAMPLE.org, true), false);
});

test('分数等级边界正确', () => {
  assert.equal(grade(80), 'high');
  assert.equal(grade(79.9), 'recommend');
  assert.equal(grade(59.9), 'none');
});

test('totalScore 按权重加权并保留两位精度', () => {
  const score = totalScore({
    housing: 100,
    companionship: 100,
    economy: 100,
    experience: 90,
    family: 100,
    distance: 80,
    preference: 50
  });
  assert.equal(score, 91.5);
});
