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

function summarize(program) {
  return program.map(function (unit) {
    return unit.kind === 'count-in' ? 'lead:' + unit.beats : unit.eventIndex;
  });
}

test('每个拍号的一小节预备拍长度（四分音符拍）', function () {
  assert.equal(S.leadInBeatsForMeter('4/4'), 4);
  assert.equal(S.leadInBeatsForMeter('3/4'), 3);
  assert.equal(S.leadInBeatsForMeter('2/4'), 2);
  assert.equal(S.leadInBeatsForMeter('6/8'), 3);
  assert.equal(S.leadInBeatsForMeter('bad'), 4);
  assert.equal(S.leadInBeatsForMeter(null), 4);
});

test('空拍提示音：起始一拍，多拍每拍一下', function () {
  assert.deepEqual(S.cueOffsetsForBeats(4), [0, 1, 2, 3]);
  assert.deepEqual(S.cueOffsetsForBeats(3), [0, 1, 2]);
  assert.deepEqual(S.cueOffsetsForBeats(2), [0, 1]);
  assert.deepEqual(S.cueOffsetsForBeats(1), [0]);
  assert.deepEqual(S.cueOffsetsForBeats(0.5), [0]);
  assert.deepEqual(S.cueOffsetsForBeats(1.5), [0, 1]);
  assert.deepEqual(S.cueOffsetsForBeats(2.5), [0, 1, 2]);
  assert.deepEqual(S.cueOffsetsForBeats(0), []);
  assert.deepEqual(S.cueOffsetsForBeats(-1), []);
  assert.deepEqual(S.cueOffsetsForBeats('bad'), []);
});

test('演奏计划：起止都没选，先一整小节预备拍再整曲', function () {
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, null, null, '4/4')), ['lead:4', 0, 1, 2, 3, 4, 5]);
});

test('演奏计划：只选起点 / 只选终点，都在实际第一个音前加预备拍', function () {
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 3, null, '4/4')), ['lead:4', 3, 4, 5]);
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, null, 2, '4/4')), ['lead:4', 0, 1, 2]);
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 0, 3, '4/4')), ['lead:4', 0, 1, 2, 3]);
});

test('演奏计划：起止区间，只在每轮开头加一次预备拍', function () {
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 1, 3, '4/4')), ['lead:4', 1, 2, 3]);
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 2, 2, '4/4')), ['lead:4', 2]);
});

test('演奏计划：终点在起点前，起点和曲首前都加预备拍', function () {
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 4, 1, '4/4')), ['lead:4', 4, 5, 'lead:4', 0, 1]);
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 5, 0, '4/4')), ['lead:4', 5, 'lead:4', 0]);
});

test('演奏计划：预备拍拍数随拍号变化（6/8 为 3 拍 3 声）', function () {
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 1, 3, '3/4')), ['lead:3', 1, 2, 3]);
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 1, 3, '2/4')), ['lead:2', 1, 2, 3]);
  assert.deepEqual(summarize(S.buildPlaybackProgram(6, 4, 1, '6/8')), ['lead:3', 4, 5, 'lead:3', 0, 1]);
  assert.deepEqual(S.cueOffsetsForBeats(S.leadInBeatsForMeter('6/8')), [0, 1, 2]);
});

test('演奏计划：空曲目返回空计划', function () {
  assert.deepEqual(S.buildPlaybackProgram(0, null, null, '4/4'), []);
});

console.log('\n' + passed + ' tests passed.');
