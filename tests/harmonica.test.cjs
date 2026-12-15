/* C 调 12 孔半音阶口琴指法测试：在项目根目录运行
 *   node tests/harmonica.test.cjs
 */
'use strict';

const assert = require('node:assert/strict');
const H = require('../harmonica.js');
const J = require('../jianpu.js');

let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

function fingering(midi) {
  const result = H.fingeringForMidi(midi);
  assert.ok(result, 'MIDI ' + midi + ' 应该有指法');
  return result;
}

test('中音区 1–7 对应 5–8 孔，1\' 为 8 孔吹', function () {
  const parsed = J.parseNotation("1 2 3 4 5 6 7 1'");
  assert.equal(parsed.ok, true);

  const got = parsed.events.map(function (event) {
    const midi = J.midiForEvent(event, 'C');
    const f = fingering(midi);
    return [f.hole, f.breath, f.slide];
  });

  assert.deepEqual(got, [
    [5, 'blow', false],
    [5, 'draw', false],
    [6, 'blow', false],
    [6, 'draw', false],
    [7, 'blow', false],
    [7, 'draw', false],
    [8, 'draw', false],
    [8, 'blow', false]
  ]);
});

test('中音区半音用推键', function () {
  assert.deepEqual(fingering(73), { midi: 73, hole: 5, breath: 'blow', slide: true });
  assert.deepEqual(fingering(75), { midi: 75, hole: 5, breath: 'draw', slide: true });
  assert.deepEqual(fingering(78), { midi: 78, hole: 6, breath: 'draw', slide: true });
  assert.deepEqual(fingering(80), { midi: 80, hole: 7, breath: 'blow', slide: true });
  assert.deepEqual(fingering(82), { midi: 82, hole: 7, breath: 'draw', slide: true });
});

test('同音异名优先不用推键', function () {
  // F5 既可以用 6 孔吸，也可以用 6 孔吹 + 推键
  assert.equal(fingering(77).slide, false);
  assert.deepEqual(fingering(77), { midi: 77, hole: 6, breath: 'draw', slide: false });

  // C6 既可以用 8 孔吹，也可以用 9 孔吹
  assert.equal(fingering(84).slide, false);
  assert.deepEqual(fingering(84), { midi: 84, hole: 8, breath: 'blow', slide: false });

  // E# = F，按实际音高仍走 6 孔吸
  assert.equal(fingering(77).hole, 6);
});

test('低八度与高八度延伸到 1–12 孔', function () {
  assert.deepEqual(fingering(60), { midi: 60, hole: 1, breath: 'blow', slide: false }); // C4
  assert.deepEqual(fingering(62), { midi: 62, hole: 1, breath: 'draw', slide: false }); // D4
  assert.deepEqual(fingering(71), { midi: 71, hole: 4, breath: 'draw', slide: false }); // B4
  assert.deepEqual(fingering(86), { midi: 86, hole: 9, breath: 'draw', slide: false }); // D6
  assert.deepEqual(fingering(88), { midi: 88, hole: 10, breath: 'blow', slide: false }); // E6
  assert.deepEqual(fingering(95), { midi: 95, hole: 12, breath: 'draw', slide: false }); // B6
  assert.deepEqual(fingering(96), { midi: 96, hole: 12, breath: 'blow', slide: false }); // C7
  assert.deepEqual(fingering(97), { midi: 97, hole: 12, breath: 'blow', slide: true }); // C#7
});

test('音域之外没有指法', function () {
  assert.equal(H.fingeringForMidi(59), null); // B3
  assert.equal(H.fingeringForMidi(98), null); // D7
  assert.equal(H.fingeringForMidi(NaN), null);
  assert.equal(H.fingeringForMidi('72'), null);
  assert.equal(H.holeLabel(null), '超');
});

test('C4–C#7 的每个半音都有唯一指法', function () {
  for (let midi = H.LOWEST_MIDI; midi <= H.HIGHEST_MIDI; midi += 1) {
    const f = fingering(midi);
    assert.ok(f.hole >= 1 && f.hole <= 12, '孔号应在 1–12');
    assert.ok(f.breath === 'blow' || f.breath === 'draw');
    assert.equal(typeof f.slide, 'boolean');
    assert.equal(f.midi, midi);
  }
});

test('改调号后，孔位和推键随实际音高重算', function () {
  const parsed = J.parseNotation('1 7');
  assert.equal(parsed.ok, true);

  const g1 = fingering(J.midiForEvent(parsed.events[0], 'G')); // G5
  assert.deepEqual(g1, { midi: 79, hole: 7, breath: 'blow', slide: false });

  const g7 = fingering(J.midiForEvent(parsed.events[1], 'G')); // F#6
  assert.deepEqual(g7, { midi: 90, hole: 10, breath: 'draw', slide: true });

  const b1 = fingering(J.midiForEvent(parsed.events[0], 'B')); // B5
  assert.deepEqual(b1, { midi: 83, hole: 8, breath: 'draw', slide: false });
});

test('孔位数字与吹吸类型', function () {
  assert.equal(H.holeLabel(fingering(72)), '5');
  assert.equal(H.holeLabel(fingering(62)), '1');
  assert.equal(H.holeLabel(fingering(88)), '10');
  assert.equal(H.holeLabel(null), '超');
  assert.equal(H.breathText(fingering(73)), '吹');
  assert.equal(H.breathText(fingering(75)), '吸');
  assert.equal(H.breathText(fingering(72)), '吹');
  assert.equal(H.breathText(fingering(74)), '吸');
});

console.log('\n' + passed + ' tests passed.');
