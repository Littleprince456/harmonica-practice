/* 解析器测试：在项目根目录运行
 *   node tests/jianpu.test.cjs
 */
'use strict';

const assert = require('node:assert/strict');
const J = require('../jianpu.js');

let passed = 0;

function test(name, fn) {
  fn();
  passed += 1;
  console.log('ok - ' + name);
}

function meterQuarterBeats(meter) {
  const parts = String(meter).split('/').map(Number);
  return parts[0] * 4 / parts[1];
}

test('解析小星星前两句', function () {
  const result = J.parseNotation('1 1 5 5 | 6 6 5 -\n4 4 3 3 | 2 2 1 -');
  assert.equal(result.ok, true);
  assert.equal(result.lines.length, 2);
  assert.equal(result.events.length, 14);
  assert.deepEqual(
    result.lines[0].tokens.map(function (token) { return token.kind; }),
    ['note', 'note', 'note', 'note', 'bar', 'note', 'note', 'note', 'dash']
  );
  // 第一行：四个四分音符 + 两个四分音符 + 5 的 1 拍延长 = 8 拍
  assert.equal(result.events[0].beats, 1);
  assert.equal(result.events[6].beats, 2);
  assert.equal(result.events[6].degree, 5);
  assert.equal(result.events[6].rest, false);
  assert.equal(result.events[7].line, 1);
});

test('时值：减时线、附点、延长线', function () {
  const result = J.parseNotation('1 1_ 1_. 1__ 0 1 1 - -');
  assert.equal(result.ok, true);
  const got = result.events.map(function (event) { return event.beats; });
  assert.deepEqual(got, [1, 0.5, 0.75, 0.25, 1, 1, 3]);
  assert.equal(result.events[4].rest, true);
  assert.equal(result.lines[0].tokens[4].kind, 'rest');
  assert.equal(result.lines[0].tokens[4].rest, true);
  const dashTokens = result.lines[0].tokens.filter(function (token) { return token.kind === 'dash'; });
  assert.equal(dashTokens.length, 2);
  assert.equal(dashTokens[0].eventIndex, 6);
  assert.equal(dashTokens[0].kind, 'dash');
});

test('八度与升降号', function () {
  const result = J.parseNotation("1' 5, #4 b7 1'' 5,,");
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.events.map(function (event) { return [event.octave, event.accidental]; }),
    [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0]]
  );
  assert.equal(J.midiForEvent(result.events[0], 'C'), 84);
  assert.equal(J.midiForEvent(result.events[2], 'C'), 78);
  assert.equal(J.midiForEvent(result.events[3], 'C'), 82);
});

test('调号移调映射', function () {
  const result = J.parseNotation("1 1' 5,");
  assert.equal(J.midiForEvent(result.events[0], 'G'), 79);
  assert.equal(J.midiForEvent(result.events[1], 'G'), 91);
  assert.equal(J.midiForEvent(result.events[2], 'G'), 74);
  assert.equal(J.midiForEvent(result.events[0], 'Bb'), 82);
  assert.equal(J.midiForEvent(result.events[0], 'F#'), 78);
  assert.ok(Math.abs(J.midiToFreq(69) - 440) < 1e-9);
  assert.ok(Math.abs(J.midiToFreq(60) - 261.625565) < 1e-5);
});

test('小节线可与音符紧贴，换行是新的句子', function () {
  const result = J.parseNotation('1 2 3|4\n5- - -');
  assert.equal(result.ok, true);
  assert.equal(result.events.length, 5);
  assert.equal(result.events[4].beats, 4);
  assert.equal(result.lines[0].tokens.filter(function (token) { return token.kind === 'bar'; }).length, 1);
  assert.equal(result.events[0].line, 0);
  assert.equal(result.events[4].line, 1);
});

test('注释与空行', function () {
  const result = J.parseNotation('// 第一段\n1 2 // 前奏\n\n3 4\n// 结尾');
  assert.equal(result.ok, true);
  assert.equal(result.lines.length, 2);
  assert.equal(result.events.length, 4);
});

test('全角数字与全角符号', function () {
  const result = J.parseNotation('１ ２ ３ ｜ ５， １，');
  assert.equal(result.ok, true);
  assert.equal(result.events.length, 5);
  assert.equal(result.events[3].octave, -1);
  assert.equal(result.events[4].octave, -1);
  assert.equal(result.lines[0].tokens.filter(function (token) { return token.kind === 'bar'; }).length, 1);
});

test('错误：无法识别的音符给出行号和 token', function () {
  const result = J.parseNotation('1 2\n3 x 5');
  assert.equal(result.ok, false);
  assert.equal(result.line, 2);
  assert.equal(result.token, 'x');
  assert.match(result.error, /第 2 行/);
  assert.match(result.error, /x/);
});

test('错误：延长线前没有音符', function () {
  const result = J.parseNotation('1 2\n- 3');
  assert.equal(result.ok, false);
  assert.equal(result.line, 2);
  assert.match(result.error, /没有可延长的音符/);
});

test('错误：休止符不能带升降号或高低音点', function () {
  assert.equal(J.parseNotation('0').ok, true);
  assert.equal(J.parseNotation('0').events[0].rest, true);
  assert.equal(J.parseNotation('#0').ok, false);
  assert.equal(J.parseNotation("0'").ok, false);
  assert.equal(J.parseNotation('5,').ok, true);
});

test('错误：超出当前支持的记号范围', function () {
  assert.equal(J.parseNotation('1___').ok, false);
  assert.equal(J.parseNotation('1..').ok, false);
  assert.equal(J.parseNotation("1'''").ok, false);
  assert.equal(J.parseNotation('1').ok, true);
});

test('错误：没有音符', function () {
  assert.equal(J.parseNotation('// 只有注释\n|').ok, false);
  assert.equal(J.parseNotation('').ok, false);
});

test('内置曲目均可解析，且每小节拍数与拍号一致', function () {
  global.window = {};
  require('../songs.js');

  assert.ok(Array.isArray(global.window.HM_SONGS));
  assert.ok(global.window.HM_SONGS.length >= 2);

  global.window.HM_SONGS.forEach(function (song) {
    assert.ok(['2/4', '3/4', '4/4', '6/8'].includes(song.meter), song.title + ' 应带有效拍号');
    const result = J.parseNotation(song.notation);
    assert.equal(result.ok, true, song.title + ' 解析失败: ' + result.error);
    assert.ok(result.events.length > 0);
    const expectedBeats = meterQuarterBeats(song.meter);
    result.lines.forEach(function (line, index) {
      let beats = 0;
      let hasTokens = false;
      let measure = 0;

      function checkMeasure() {
        if (!hasTokens) return;
        measure += 1;
        assert.equal(
          beats,
          expectedBeats,
          song.title + ' 第 ' + (index + 1) + ' 行第 ' + measure + ' 小节应为 ' + expectedBeats + ' 拍，实际 ' + beats + ' 拍'
        );
        beats = 0;
        hasTokens = false;
      }

      line.tokens.forEach(function (token) {
        if (token.kind === 'bar') {
          checkMeasure();
          return;
        }
        hasTokens = true;
        if (token.kind === 'note' || token.kind === 'rest') {
          beats += result.events[token.eventIndex].beats;
        }
      });
      checkMeasure();
    });
    // 每个事件都应指向有效的输出行
    result.events.forEach(function (event) {
      assert.ok(event.line >= 0 && event.line < result.lines.length);
    });
  });

  delete global.window;
});

console.log('\n' + passed + ' tests passed.');
