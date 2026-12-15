/*
 * 播放选区 -> 循环序列（纯逻辑，无 DOM 依赖）
 *
 * 规则：
 *   - 起止都没选：整曲循环
 *   - 只选起点：从起点循环到曲末
 *   - 只选终点：从曲首循环到终点
 *   - 起止都选：在区间内循环；终点在起点之前时，跨过曲尾与曲首，跳过中间部分
 *   - 起点 == 终点：单音循环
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

  return { buildLoopPlan: buildLoopPlan };
});
