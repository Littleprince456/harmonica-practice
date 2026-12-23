/*
 * 播放选区 -> 循环演奏计划（纯逻辑，无 DOM 依赖）
 *
 * 规则：
 *   - 起止都没选：整曲循环
 *   - 只选起点：从起点循环到曲末
 *   - 只选终点：从曲首循环到终点
 *   - 起止都选：在区间内循环；终点在起点之前时，跨过曲尾与曲首，跳过中间部分
 *   - 起点 == 终点：单音循环
 *
 * 每次开始演奏（以及每一轮重新开始时）先加入一整小节的预备空拍；
 * 曲尾自然接到曲首的跨曲首循环，在起点和曲首前都各加一次预备拍。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.Selection = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  function normalizeIndex(value, count) {
    if (!Number.isInteger(value)) return null;
    if (value < 0 || value >= count) return null;
    return value;
  }

  function buildLoopPlan(eventCount, startIndex, endIndex) {
    const count = Math.max(0, Math.floor(Number(eventCount) || 0));
    if (count === 0) return [];

    const start = normalizeIndex(startIndex, count);
    const end = normalizeIndex(endIndex, count);
    const plan = [];

    if (start == null && end == null) {
      for (let i = 0; i < count; i += 1) plan.push(i);
    } else if (end == null) {
      for (let i = start; i < count; i += 1) plan.push(i);
    } else if (start == null) {
      for (let i = 0; i <= end; i += 1) plan.push(i);
    } else if (start <= end) {
      for (let i = start; i <= end; i += 1) plan.push(i);
    } else {
      for (let i = start; i < count; i += 1) plan.push(i);
      for (let i = 0; i <= end; i += 1) plan.push(i);
    }

    return plan;
  }

  const DEFAULT_LEAD_IN_BEATS = 4;

  // 一个拍号对应的一整小节，换算成四分音符拍数：
  // 4/4 -> 4，3/4 -> 3，2/4 -> 2，6/8 -> 3。
  function leadInBeatsForMeter(meter) {
    const match = /^(\d+)\s*\/\s*(\d+)$/.exec(String(meter == null ? '' : meter));
    if (!match) return DEFAULT_LEAD_IN_BEATS;

    const numerator = Number(match[1]);
    const denominator = Number(match[2]);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator <= 0 || denominator <= 0) {
      return DEFAULT_LEAD_IN_BEATS;
    }

    const beats = numerator * 4 / denominator;
    return Number.isFinite(beats) && beats > 0 ? beats : DEFAULT_LEAD_IN_BEATS;
  }

  // 空拍 / 预备拍里提示音的位置（单位：四分音符拍）。
  // 每个空拍起始都响一下；跨多拍的空拍每拍再响一下。
  // 例如 4 拍 -> [0, 1, 2, 3]，1.5 拍 -> [0, 1]，半拍 -> [0]。
  function cueOffsetsForBeats(beats) {
    const total = Number(beats);
    if (!Number.isFinite(total) || total <= 0) return [];

    const offsets = [];
    for (let offset = 0; offset < total - 1e-9; offset += 1) {
      offsets.push(offset);
    }
    return offsets;
  }

  // 生成一轮反复播放的单元序列：
  //   { kind: 'count-in', beats }  预备空拍，每个四分拍响一下提示音
  //   { kind: 'event', eventIndex } 乐谱事件（音符或空拍）
  // 每轮开头带预备拍；跨曲首的循环在曲首前再带一次。
  function buildPlaybackProgram(eventCount, startIndex, endIndex, meter) {
    const plan = buildLoopPlan(eventCount, startIndex, endIndex);
    if (!plan.length) return [];

    const leadInBeats = leadInBeatsForMeter(meter);
    const program = [{ kind: 'count-in', beats: leadInBeats }];

    plan.forEach(function (eventIndex, index) {
      // 0 出现在非首位，只可能来自「终点在起点前」的跨曲首循环。
      if (index > 0 && eventIndex === 0) {
        program.push({ kind: 'count-in', beats: leadInBeats });
      }
      program.push({ kind: 'event', eventIndex: eventIndex });
    });

    return program;
  }

  return {
    buildLoopPlan: buildLoopPlan,
    leadInBeatsForMeter: leadInBeatsForMeter,
    cueOffsetsForBeats: cueOffsetsForBeats,
    buildPlaybackProgram: buildPlaybackProgram
  };
});
