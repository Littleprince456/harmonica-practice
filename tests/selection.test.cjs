/* 循环选区规则测试：在项目根目录运行
 *   node tests/selection.test.cjs
 */
'use strict';

const assert = require('node:assert/strict');
const S = require('../selection.js');

let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

test('起止都没选：整曲循环', function () {
  assert.deepEqual(S.buildLoopPlan(6, null, null), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(S.buildLoopPlan(6, undefined, undefined), [0, 1, 2, 3, 4, 5]);
});

test('只选起点：从起点到曲末', function () {
  assert.deepEqual(S.buildLoopPlan(6, 3, null), [3, 4, 5]);
  assert.deepEqual(S.buildLoopPlan(6, 0, null), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(S.buildLoopPlan(6, 5, null), [5]);
});

test('只选终点：从曲首到终点', function () {
  assert.deepEqual(S.buildLoopPlan(6, null, 2), [0, 1, 2]);
  assert.deepEqual(S.buildLoopPlan(6, null, 0), [0]);
  assert.deepEqual(S.buildLoopPlan(6, null, 5), [0, 1, 2, 3, 4, 5]);
});

test('起止都选：正常区间循环', function () {
  assert.deepEqual(S.buildLoopPlan(6, 1, 3), [1, 2, 3]);
  assert.deepEqual(S.buildLoopPlan(6, 0, 5), [0, 1, 2, 3, 4, 5]);
});

test('终点在起点前：跳过中间部分，跨曲尾曲首循环', function () {
  assert.deepEqual(S.buildLoopPlan(6, 4, 1), [4, 5, 0, 1]);
  assert.deepEqual(S.buildLoopPlan(6, 5, 0), [5, 0]);
  assert.deepEqual(S.buildLoopPlan(6, 3, 2), [3, 4, 5, 0, 1, 2]);
});

test('起点等于终点：单音循环', function () {
  assert.deepEqual(S.buildLoopPlan(6, 2, 2), [2]);
  assert.deepEqual(S.buildLoopPlan(1, 0, 0), [0]);
});

test('空曲目与非法索引', function () {
  assert.deepEqual(S.buildLoopPlan(0, null, null), []);
  assert.deepEqual(S.buildLoopPlan(3, 9, null), [0, 1, 2]);
  assert.deepEqual(S.buildLoopPlan(3, 1, 99), [1, 2]);
  assert.deepEqual(S.buildLoopPlan(3, -1, 0), [0]);
});

console.log('\n' + passed + ' tests passed.');
