/*
 * C 调 12 孔半音阶口琴（标准 Solo Tuning）指法表
 *
 * 中音区：
 *   1  2  3  4  5  6  7   1'
 *   5  5  6  6  7  7  8   8
 *   吹 吸 吹 吸 吹 吸 吸  吹
 *
 * 12 个孔的吹音（C 调）：
 *   C4 E4 G4 C5 | C5 E5 G5 C6 | C6 E6 G6 C7
 * 每个孔的吸音为：D4 F4 A4 B4 | D5 F5 A5 B5 | D6 F6 A6 B6
 * 推键（slide）让当前音升高半音。
 *
 * 12 孔有一组重复的 C：4 孔吹和 5 孔吹都是 C5，8 孔吹和 9 孔吹都是 C6。
 * 这里按“上行音阶”取孔位：C5 用 5 孔吹，C6 用 8 孔吹，
 * 因此正好满足 1-7 对应 5-8 孔、1' 对应 8 孔吹。
 * 同音异名（如 #3 与 4）按实际音高优先选不用推键的指法。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Harmonica = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // 按上行音阶选定的自然音指法（MIDI 音高以 C4 = 60 计）
  const NATURAL_FINGERINGS = [
    { midi: 60, hole: 1, breath: 'blow' },   // C4
    { midi: 62, hole: 1, breath: 'draw' },   // D4
    { midi: 64, hole: 2, breath: 'blow' },   // E4
    { midi: 65, hole: 2, breath: 'draw' },   // F4
    { midi: 67, hole: 3, breath: 'blow' },   // G4
    { midi: 69, hole: 3, breath: 'draw' },   // A4
    { midi: 71, hole: 4, breath: 'draw' },   // B4
    { midi: 72, hole: 5, breath: 'blow' },   // C5
    { midi: 74, hole: 5, breath: 'draw' },   // D5
    { midi: 76, hole: 6, breath: 'blow' },   // E5
    { midi: 77, hole: 6, breath: 'draw' },   // F5
    { midi: 79, hole: 7, breath: 'blow' },   // G5
    { midi: 81, hole: 7, breath: 'draw' },   // A5
    { midi: 83, hole: 8, breath: 'draw' },   // B5
    { midi: 84, hole: 8, breath: 'blow' },   // C6
    { midi: 86, hole: 9, breath: 'draw' },   // D6
    { midi: 88, hole: 10, breath: 'blow' },  // E6
    { midi: 89, hole: 10, breath: 'draw' },  // F6
    { midi: 91, hole: 11, breath: 'blow' },  // G6
    { midi: 93, hole: 11, breath: 'draw' },  // A6
    { midi: 95, hole: 12, breath: 'draw' },  // B6
    { midi: 96, hole: 12, breath: 'blow' }   // C7
  ];

  const LOWEST_MIDI = 60;  // C4，1 孔吹
  const HIGHEST_MIDI = 97; // C#7，12 孔吹 + 推键

  const FINGERING_BY_MIDI = new Map();

  // 先登记自然音，保证同音异名时优先不用推键。
  NATURAL_FINGERINGS.forEach(function (item) {
    FINGERING_BY_MIDI.set(item.midi, Object.freeze({
      midi: item.midi,
      hole: item.hole,
      breath: item.breath,
      slide: false
    }));
  });

  // 再补充每个自然音推键后升半音的音；已经被自然音占用的音高保持不用推键。
  NATURAL_FINGERINGS.forEach(function (item) {
    const slidMidi = item.midi + 1;
    if (slidMidi > HIGHEST_MIDI) return;
    if (FINGERING_BY_MIDI.has(slidMidi)) return;
    FINGERING_BY_MIDI.set(slidMidi, Object.freeze({
      midi: slidMidi,
      hole: item.hole,
      breath: item.breath,
      slide: true
    }));
  });

  function fingeringForMidi(midi) {
    if (!Number.isFinite(midi)) return null;
    return FINGERING_BY_MIDI.get(Math.round(midi)) || null;
  }

  function breathText(fingering) {
    return fingering && fingering.breath === 'draw' ? '吸' : '吹';
  }

  // 孔位数字；吹 / 吸由界面的“是否加圈”区分，推键的 * 也由界面单独绘制。
  function holeLabel(fingering) {
    if (!fingering) return '超';
    return String(fingering.hole);
  }

  return {
    LOWEST_MIDI: LOWEST_MIDI,
    HIGHEST_MIDI: HIGHEST_MIDI,
    fingeringForMidi: fingeringForMidi,
    breathText: breathText,
    holeLabel: holeLabel
  };
});
