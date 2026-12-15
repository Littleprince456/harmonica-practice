/*
 * 简谱解析器（纯逻辑，无 DOM 依赖）
 *
 * 支持：
 *   1-7      音级；0 为休止符
 *   # / b    升降音，如 #4、b7
 *   ' / ,    高 / 低八度，可叠加两个，如 1'、5,
 *   _        减时线（一条为八分音符，两条为十六分音符）
 *   .        附点（如 1. 为 1.5 拍）
 *   -        延长前一个音一拍
 *   |        小节线（仅用于阅读，不校验拍数）
 *   换行     一句
 *   //       行内注释
 *
 * 详细规则见 README.md。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Jianpu = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const KEY_ORDER = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  // 中音区 1 对应 C5（MIDI 72）：与 C 调 12 孔半音阶口琴 5 孔吹的音高一致。
  const KEY_MIDI = {
    C: 72, Db: 73, D: 74, Eb: 75, E: 76, F: 77,
    'F#': 78, G: 79, Ab: 80, A: 81, Bb: 82, B: 83
  };
  const SEMITONES = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11 };
  const MAX_OCTAVE = 2;
  const MAX_UNDERLINES = 2;

  function normalizeNotation(text) {
    return String(text == null ? '' : text)
      .replace(/\r\n?/g, '\n')
      .replace(/\u3000/g, ' ')
      .replace(/[０-９]/g, function (ch) {
        return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
      })
      .replace(/[｜│]/g, '|')
      .replace(/[－—–−﹣]/g, '-')
      .replace(/[’‘′]/g, "'")
      .replace(/，/g, ',')
      .replace(/＿/g, '_')
      .replace(/[＃♯]/g, '#')
      .replace(/[♭]/g, 'b')
      .replace(/．/g, '.');
  }

  function parseNoteWord(word) {
    const match = /^([#b])?([0-7])([',._]*)$/.exec(word);
    if (!match) return null;

    let accidental = 0;
    if (match[1] === '#') accidental = 1;
    else if (match[1] === 'b') accidental = -1;

    const degree = Number(match[2]);
    let octave = 0;
    let underlines = 0;
    let dotted = false;

    for (const ch of match[3]) {
      if (ch === "'") octave += 1;
      else if (ch === ',') octave -= 1;
      else if (ch === '_') underlines += 1;
      else if (ch === '.') {
        if (dotted) return { error: '一个音符只能有一个附点（暂不支持复附点）' };
        dotted = true;
      }
    }

    if (Math.abs(octave) > MAX_OCTAVE) return { error: '高低音点最多两个' };
    if (underlines > MAX_UNDERLINES) return { error: '减时线最多两条（支持到十六分音符）' };

    if (degree === 0) {
      if (accidental !== 0) return { error: '休止符 0 不能带升降号' };
      if (octave !== 0) return { error: '休止符 0 不能带高低音点' };
    }

    return {
      degree: degree,
      accidental: accidental,
      octave: octave,
      underlines: underlines,
      dotted: dotted,
      beats: (1 / Math.pow(2, underlines)) * (dotted ? 1.5 : 1)
    };
  }

  function fail(lineNo, token, message) {
    return {
      ok: false,
      error: '第 ' + lineNo + ' 行' + (token ? ' “' + token + '”' : '') + '：' + message,
      line: lineNo,
      token: token || null
    };
  }

  function parseNotation(text) {
    const inputLines = normalizeNotation(text).split('\n');
    const lines = [];
    const events = [];

    for (let i = 0; i < inputLines.length; i += 1) {
      const lineNo = i + 1;
      let raw = inputLines[i];
      const commentAt = raw.indexOf('//');
      if (commentAt !== -1) raw = raw.slice(0, commentAt);
      if (!raw.trim()) continue;

      // 小节线和延长线可以紧贴音符书写，如 “1 2 3|4” 或 “3-”。
      const words = raw.replace(/\|/g, ' | ').replace(/-/g, ' - ').trim().split(/\s+/);
      const tokens = [];
      let previousEvent = null;

      for (const word of words) {
        if (word === '|') {
          tokens.push({ kind: 'bar' });
          continue;
        }

        if (word === '-') {
          if (!previousEvent) return fail(lineNo, word, '“-” 前面没有可延长的音符');
          previousEvent.beats += 1;
          tokens.push({ kind: 'dash', eventIndex: previousEvent.index });
          continue;
        }

        const parsed = parseNoteWord(word);
        if (!parsed) {
          return fail(lineNo, word, '无法识别这个音符。可用：1–7、0、#4、b7，后缀 \' , _ .');
        }
        if (parsed.error) return fail(lineNo, word, parsed.error);

        const event = {
          index: events.length,
          line: lines.length,
          rest: parsed.degree === 0,
          degree: parsed.degree,
          accidental: parsed.accidental,
          octave: parsed.octave,
          beats: parsed.beats
        };
        events.push(event);
        tokens.push({
          kind: event.rest ? 'rest' : 'note',
          eventIndex: event.index,
          rest: event.rest,
          degree: parsed.degree,
          accidental: parsed.accidental,
          octave: parsed.octave,
          underlines: parsed.underlines,
          dotted: parsed.dotted,
          beats: parsed.beats
        });
        previousEvent = event;
      }

      lines.push({ tokens: tokens });
    }

    if (!events.length) {
      return {
        ok: false,
        error: '没有找到可播放的音符（至少需要一个 1–7 的数字）。',
        line: null,
        token: null
      };
    }

    return { ok: true, lines: lines, events: events };
  }

  function midiForEvent(event, keyName) {
    if (!event || event.rest) return null;
    const root = KEY_MIDI[keyName];
    const semitone = SEMITONES[event.degree];
    if (root == null || semitone == null) return null;
    return root + semitone + (event.accidental || 0) + 12 * (event.octave || 0);
  }

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  return {
    KEY_ORDER: KEY_ORDER,
    KEY_MIDI: KEY_MIDI,
    parseNotation: parseNotation,
    midiForEvent: midiForEvent,
    midiToFreq: midiToFreq,
    normalizeNotation: normalizeNotation
  };
});
