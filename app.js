/* 口琴跟练 — 应用逻辑
 * 无框架、无构建步骤；音频由 Web Audio API 实时合成。
 */
(function () {
  'use strict';

  const J = window.Jianpu;
  const H = window.Harmonica;
  const Selection = window.Selection;
  const CUSTOM_SONGS_KEY = 'harmonica-practice:custom-songs:v1';
  const SETTINGS_KEY = 'harmonica-practice:settings:v1';
  const TICK_MS = 25;
  const LOOKAHEAD = 0.18;
  const START_DELAY = 0.1;
  const METER_OPTIONS = ['2/4', '3/4', '4/4', '6/8'];
  const DEFAULT_METER = '4/4';
  const MAX_TITLE_LENGTH = 60;
  const MAX_NOTATION_LENGTH = 20000;

  const $ = function (id) { return document.getElementById(id); };
  const els = {
    openLibrary: $('openLibrary'),
    songSelect: $('songSelect'),
    keySelect: $('keySelect'),
    meterSelect: $('meterSelect'),
    soundInputs: Array.from(document.querySelectorAll('input[name="sound"]')),
    bpmRange: $('bpmRange'),
    bpmOut: $('bpmOut'),
    notice: $('notice'),
    sheetTitle: $('sheetTitle'),
    sheetMeta: $('sheetMeta'),
    resetDefaults: $('resetDefaults'),
    notation: $('notation'),
    playButton: $('playButton'),
    playLabel: $('playLabel'),
    resetSelection: $('resetSelection'),
    libraryDialog: $('libraryDialog'),
    closeLibrary: $('closeLibrary'),
    customSongList: $('customSongList'),
    emptySongs: $('emptySongs'),
    editorSection: document.querySelector('.editor'),
    editorTitle: $('editorTitle'),
    editTitle: $('editTitle'),
    editKey: $('editKey'),
    editMeter: $('editMeter'),
    editBpm: $('editBpm'),
    editNotation: $('editNotation'),
    formError: $('formError'),
    saveSong: $('saveSong'),
    newSong: $('newSong'),
    exportSongs: $('exportSongs'),
    importSongs: $('importSongs'),
    importFile: $('importFile'),
    libraryStatus: $('libraryStatus')
  };

  const state = {
    builtinSongs: [],
    customSongs: [],
    songs: [],
    song: null,
    parsed: null,
    eventEls: new Map(),
    lineEls: [],
    startIndex: null,
    endIndex: null,
    activeIndex: null,
    fingerEntries: [],
    session: null,
    serial: 0,
    audio: null,
    editingId: null
  };

  let noticeTimer = null;
  let wakeLock = null;
  let wakeLockRequestId = 0;

  // ---------------------------------------------------------------------------
  // 基础工具
  // ---------------------------------------------------------------------------

  function clampBpm(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 90;
    return Math.min(220, Math.max(30, Math.round(number)));
  }

  function formatBeats(beats) {
    return String(Math.round(beats * 100) / 100);
  }

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function readSettings() {
    let parsed = null;
    const raw = storageGet(SETTINGS_KEY);
    if (raw) {
      try { parsed = JSON.parse(raw); } catch (error) { parsed = null; }
    }
    return {
      lastSongId: parsed && typeof parsed.lastSongId === 'string' ? parsed.lastSongId : null,
      sound: parsed && parsed.sound === 'harmonica' ? 'harmonica' : 'piano'
    };
  }

  function saveSettings() {
    storageSet(SETTINGS_KEY, JSON.stringify({
      lastSongId: state.song ? state.song.id : null,
      sound: getSound()
    }));
  }

  function makeSongId(taken) {
    let id = '';
    do {
      id = 'u-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    } while (taken && taken.has(id));
    return id;
  }

  function cleanSongFields(raw, fallbackId) {
    const obj = raw && typeof raw === 'object' ? raw : {};
    const title = typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, MAX_TITLE_LENGTH)
      : '未命名曲目';
    const key = J.KEY_ORDER.indexOf(obj.key) !== -1 ? obj.key : 'C';
    const meter = METER_OPTIONS.indexOf(obj.meter) !== -1 ? obj.meter : DEFAULT_METER;
    const bpm = clampBpm(obj.bpm);
    const notation = typeof obj.notation === 'string' ? obj.notation : '';
    return { id: fallbackId, title: title, key: key, meter: meter, bpm: bpm, notation: notation };
  }

  function loadBuiltinSongs() {
    const list = Array.isArray(window.HM_SONGS) ? window.HM_SONGS : [];
    const taken = new Set();
    const result = [];
    list.forEach(function (raw, index) {
      const initial = cleanSongFields(raw, 'builtin-' + index);
      let id = raw && typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : initial.id;
      if (taken.has(id)) {
        let suffix = 2;
        let candidate = id + '-' + suffix;
        while (taken.has(candidate)) { suffix += 1; candidate = id + '-' + suffix; }
        id = candidate;
      }
      taken.add(id);
      result.push({
        id: id,
        title: initial.title,
        key: initial.key,
        meter: initial.meter,
        bpm: initial.bpm,
        notation: initial.notation,
        builtin: true
      });
    });
    return result;
  }

  function normalizeCustomSong(raw, takenIds) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

    const title = typeof raw.title === 'string' ? raw.title.trim() : '';
    if (!title || title.length > MAX_TITLE_LENGTH) return null;

    const notation = typeof raw.notation === 'string' ? raw.notation : '';
    if (!notation.trim() || notation.length > MAX_NOTATION_LENGTH) return null;

    const parsed = J.parseNotation(notation);
    if (!parsed.ok) return null;

    let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
    if (!id) id = makeSongId(takenIds);
    if (takenIds && takenIds.has(id)) id = makeSongId(takenIds);

    return {
      id: id,
      title: title,
      key: J.KEY_ORDER.indexOf(raw.key) !== -1 ? raw.key : 'C',
      meter: METER_OPTIONS.indexOf(raw.meter) !== -1 ? raw.meter : DEFAULT_METER,
      bpm: clampBpm(raw.bpm),
      notation: notation,
      builtin: false
    };
  }

  function loadCustomSongs() {
    const raw = storageGet(CUSTOM_SONGS_KEY);
    if (!raw) return [];

    let list;
    try { list = JSON.parse(raw); } catch (error) { return []; }
    if (!Array.isArray(list)) return [];

    const taken = new Set(state.builtinSongs.map(function (song) { return song.id; }));
    const result = [];
    list.forEach(function (item) {
      const song = normalizeCustomSong(item, taken);
      if (!song) return;
      taken.add(song.id);
      result.push(song);
    });
    return result;
  }

  function persistCustomSongs() {
    const data = state.customSongs.map(function (song) {
      return {
        id: song.id,
        title: song.title,
        key: song.key,
        meter: song.meter,
        bpm: song.bpm,
        notation: song.notation
      };
    });
    return storageSet(CUSTOM_SONGS_KEY, JSON.stringify(data));
  }

  function rebuildSongs() {
    state.songs = state.builtinSongs.concat(state.customSongs);
  }

  // ---------------------------------------------------------------------------
  // 播放设置与乐谱渲染
  // ---------------------------------------------------------------------------

  function getSound() {
    for (const input of els.soundInputs) {
      if (input.checked) return input.value === 'harmonica' ? 'harmonica' : 'piano';
    }
    return 'piano';
  }

  function setSound(value) {
    const wanted = value === 'harmonica' ? 'harmonica' : 'piano';
    els.soundInputs.forEach(function (input) {
      input.checked = input.value === wanted;
    });
  }

  function getBpm() {
    return clampBpm(els.bpmRange.value);
  }

  function setBpm(value) {
    const bpm = clampBpm(value);
    els.bpmRange.value = String(bpm);
    els.bpmOut.textContent = '♩ = ' + bpm;
  }

  function getKey() {
    return J.KEY_ORDER.indexOf(els.keySelect.value) !== -1 ? els.keySelect.value : 'C';
  }

  function setKey(value) {
    els.keySelect.value = J.KEY_ORDER.indexOf(value) !== -1 ? value : 'C';
  }

  function getMeter() {
    return METER_OPTIONS.indexOf(els.meterSelect.value) !== -1 ? els.meterSelect.value : DEFAULT_METER;
  }

  function setMeter(value) {
    els.meterSelect.value = METER_OPTIONS.indexOf(value) !== -1 ? value : DEFAULT_METER;
  }

  function updateResetDefaults() {
    if (!els.resetDefaults) return;
    const song = state.song;
    const changed = !!song && (
      getKey() !== song.key ||
      getMeter() !== song.meter ||
      getBpm() !== song.bpm
    );
    els.resetDefaults.hidden = !changed;
    if (changed) {
      els.resetDefaults.setAttribute(
        'aria-label',
        '恢复本曲默认配置：1 = ' + song.key + '，拍号 ' + song.meter + '，速度 ' + song.bpm
      );
    }
  }

  function updateSheetMeta() {
    const bpm = getBpm();
    els.bpmOut.textContent = '♩ = ' + bpm;
    els.sheetMeta.textContent = '1 = ' + getKey() + ' · ' + getMeter() + ' · ♩ = ' + bpm + ' · ' + (getSound() === 'harmonica' ? '口琴' : '钢琴');
    updateResetDefaults();
  }

  function populateSelects() {
    J.KEY_ORDER.forEach(function (key) {
      els.keySelect.add(new Option(key, key));
      els.editKey.add(new Option(key, key));
    });
    METER_OPTIONS.forEach(function (meter) {
      els.meterSelect.add(new Option(meter, meter));
      els.editMeter.add(new Option(meter, meter));
    });
  }

  function registerEventEl(eventIndex, el) {
    let list = state.eventEls.get(eventIndex);
    if (!list) {
      list = [];
      state.eventEls.set(eventIndex, list);
    }
    list.push(el);
  }

  function getFingering(event, keyName) {
    if (!event || event.rest) return null;
    const midi = J.midiForEvent(event, keyName);
    return midi == null ? null : H.fingeringForMidi(midi);
  }

  function fingerAria(fingering) {
    if (!fingering) return '超出 C 调 12 孔半音阶口琴音域';
    return '口琴 ' + fingering.hole + ' 孔' + H.breathText(fingering) + (fingering.slide ? '，按推键' : '');
  }

  function describeEvent(event, keyName) {
    if (!event) return '';
    const beats = formatBeats(event.beats);

    let description;
    if (event.rest) {
      description = '休止符';
    } else {
      const octave = event.octave > 0 ? '高音' : event.octave < 0 ? '低音' : '中音';
      const accidental = event.accidental > 0 ? '升' : event.accidental < 0 ? '降' : '';
      description = octave + ' ' + (accidental ? accidental + ' ' : '') + event.degree;
    }

    const finger = event.rest ? '' : '；' + fingerAria(getFingering(event, keyName));
    return description + (beats ? '，' + beats + ' 拍' : '') + finger + '，点击选择循环点';
  }

  function fillFinger(el, fingering) {
    el.replaceChildren();
    el.classList.toggle('is-out', !fingering);

    if (!fingering) {
      el.textContent = '超';
      return;
    }

    const hole = document.createElement('span');
    hole.className = 'jp-hole' + (fingering.breath === 'draw' ? ' is-draw' : '');
    hole.textContent = H.holeLabel(fingering);
    el.append(hole);

    if (fingering.slide) {
      const star = document.createElement('span');
      star.className = 'jp-star';
      star.textContent = '*';
      star.setAttribute('aria-hidden', 'true');
      el.append(star);
    }
  }

  function minCellFor(token, fingering) {
    let min = 1.05;
    if (token.accidental && token.dotted) min = 1.68;
    else if (token.accidental) min = 1.5;
    else if (token.dotted) min = 1.34;

    if (fingering) {
      if (H.holeLabel(fingering).length >= 2) min = Math.max(min, 1.16);
      if (fingering.slide) min = Math.max(min, 1.35);
    }
    return min;
  }

  function createNoteButton(token) {
    const event = state.parsed.events[token.eventIndex];
    const keyName = getKey();
    const initialFingering = token.rest ? null : getFingering(event, keyName);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'jp-cell jp-note' +
      (token.rest ? ' is-rest' : '') +
      (token.accidental ? ' has-acc' : '') +
      (token.dotted ? ' is-dotted' : '');
    button.dataset.event = String(token.eventIndex);
    button.style.setProperty('--beats', String(token.beats));
    button.style.setProperty('--min-cell', minCellFor(token, initialFingering) + 'em');
    button.setAttribute('aria-label', describeEvent(event, keyName));

    const up = document.createElement('span');
    up.className = 'jp-oct jp-oct-up';
    up.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < Math.max(0, token.octave); i += 1) up.append(document.createElement('i'));
    button.append(up);

    const main = document.createElement('span');
    main.className = 'jp-main';

    if (token.accidental) {
      const accidental = document.createElement('span');
      accidental.className = 'jp-acc';
      accidental.textContent = token.accidental > 0 ? '♯' : '♭';
      main.append(accidental);
    }

    const number = document.createElement('span');
    number.className = 'jp-num';
    number.textContent = token.rest ? '0' : String(token.degree);
    main.append(number);

    if (token.dotted) {
      const dot = document.createElement('span');
      dot.className = 'jp-dot';
      dot.setAttribute('aria-hidden', 'true');
      main.append(dot);
    }

    button.append(main);

    const down = document.createElement('span');
    down.className = 'jp-oct jp-oct-down';
    down.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < Math.max(0, -token.octave); i += 1) down.append(document.createElement('i'));
    button.append(down);

    const underlines = document.createElement('span');
    underlines.className = 'jp-under';
    underlines.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < token.underlines; i += 1) underlines.append(document.createElement('i'));
    button.append(underlines);

    const finger = document.createElement('span');
    finger.className = 'jp-finger';
    finger.setAttribute('aria-hidden', 'true');

    if (!token.rest) {
      fillFinger(finger, initialFingering);
      state.fingerEntries.push({
        eventIndex: token.eventIndex,
        token: token,
        el: finger,
        button: button
      });
    }

    button.append(finger);
    registerEventEl(token.eventIndex, button);
    return button;
  }

  function createDashCell(token) {
    const dash = document.createElement('span');
    dash.className = 'jp-cell jp-dash';
    dash.dataset.event = String(token.eventIndex);
    dash.style.setProperty('--beats', '1');
    dash.setAttribute('aria-hidden', 'true');

    const line = document.createElement('span');
    line.className = 'jp-dash-line';
    dash.append(line);

    registerEventEl(token.eventIndex, dash);
    return dash;
  }

  function renderNotation() {
    els.notation.replaceChildren();
    state.eventEls = new Map();
    state.lineEls = [];
    state.fingerEntries = [];

    const parsed = state.parsed;
    if (!parsed || !parsed.ok) {
      const message = document.createElement('p');
      message.className = 'notation-error';
      message.textContent = parsed && parsed.error ? parsed.error : '没有可显示的简谱。';
      els.notation.append(message);
      return;
    }

    const fragment = document.createDocumentFragment();
    parsed.lines.forEach(function (line) {
      const lineEl = document.createElement('div');
      lineEl.className = 'jp-line';
      let measureEl = document.createElement('div');
      measureEl.className = 'jp-measure';
      lineEl.append(measureEl);

      line.tokens.forEach(function (token) {
        if (token.kind === 'bar') {
          const bar = document.createElement('span');
          bar.className = 'jp-bar';
          bar.setAttribute('aria-hidden', 'true');
          measureEl.append(bar);
          measureEl = document.createElement('div');
          measureEl.className = 'jp-measure';
          lineEl.append(measureEl);
          return;
        }

        if (token.kind === 'dash') {
          measureEl.append(createDashCell(token));
          return;
        }

        measureEl.append(createNoteButton(token));
      });

      if (!measureEl.firstChild) measureEl.remove();
      state.lineEls.push(lineEl);
      fragment.append(lineEl);
    });

    els.notation.append(fragment);
  }

  function refreshFingerings() {
    if (!state.parsed || !state.parsed.ok) return;
    const keyName = getKey();

    state.fingerEntries.forEach(function (entry) {
      const event = state.parsed.events[entry.eventIndex];
      if (!event) return;
      const fingering = getFingering(event, keyName);
      fillFinger(entry.el, fingering);
      if (entry.button) {
        entry.button.style.setProperty('--min-cell', minCellFor(entry.token, fingering) + 'em');
        entry.button.setAttribute('aria-label', describeEvent(event, keyName));
      }
    });
  }

  function setActiveEvent(index) {
    if (state.activeIndex === index) return;
    if (state.activeIndex != null) {
      const oldList = state.eventEls.get(state.activeIndex);
      if (oldList) oldList.forEach(function (el) { el.classList.remove('is-active'); });
    }
    state.activeIndex = index;
    if (index != null) {
      const newList = state.eventEls.get(index);
      if (newList) newList.forEach(function (el) { el.classList.add('is-active'); });
    }
  }

  function paintSelection() {
    state.eventEls.forEach(function (list) {
      list.forEach(function (el) {
        el.classList.remove('is-start', 'is-end');
      });
    });

    if (state.startIndex != null) {
      const startEls = state.eventEls.get(state.startIndex);
      if (startEls) startEls.forEach(function (el) { el.classList.add('is-start'); });
    }

    if (state.endIndex != null) {
      const endEls = state.eventEls.get(state.endIndex);
      if (endEls) endEls.forEach(function (el) { el.classList.add('is-end'); });
    }
  }

  function updateTransport() {
    const playing = !!state.session;
    const canPlay = !!(state.parsed && state.parsed.ok && state.parsed.events && state.parsed.events.length);

    els.playButton.disabled = !canPlay;
    els.playButton.classList.toggle('is-playing', playing);
    els.playLabel.textContent = playing ? '停止' : '播放';
    els.playButton.setAttribute('aria-label', playing ? '停止播放' : '按当前选区循环播放');
    els.resetSelection.disabled = state.startIndex == null && state.endIndex == null;
  }

  function notify(message) {
    window.clearTimeout(noticeTimer);
    els.notice.textContent = message;
    els.notice.hidden = false;
    noticeTimer = window.setTimeout(function () { els.notice.hidden = true; }, 6000);
  }

  // 尽量在播放时保持亮屏，避免 iPhone 自动锁屏打断练习。
  // 不支持 Screen Wake Lock 的浏览器会自动忽略；锁屏/切后台仍会停播。
  function acquireWakeLock() {
    if (!navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
    const requestId = wakeLockRequestId + 1;
    wakeLockRequestId = requestId;

    navigator.wakeLock.request('screen').then(function (lock) {
      if (requestId !== wakeLockRequestId || !state.session) {
        try { lock.release(); } catch (error) { /* 已释放 */ }
        return;
      }
      wakeLock = lock;
      lock.addEventListener('release', function () {
        if (wakeLock === lock) wakeLock = null;
      });
    }).catch(function () { /* 不支持或被拒绝 */ });
  }

  function releaseWakeLock() {
    wakeLockRequestId += 1;
    const lock = wakeLock;
    wakeLock = null;
    if (lock) {
      try { lock.release(); } catch (error) { /* 已释放 */ }
    }
  }

  function applySong(songId) {
    const song = state.songs.find(function (item) { return item.id === songId; }) || state.songs[0] || null;
    if (!song) return;

    state.serial += 1;
    haltSession();

    state.song = song;
    state.parsed = J.parseNotation(song.notation);
    state.startIndex = null;
    state.endIndex = null;
    state.activeIndex = null;
    els.notice.hidden = true;

    els.songSelect.value = song.id;
    els.sheetTitle.textContent = song.title;
    setKey(song.key);
    setMeter(song.meter);
    setBpm(song.bpm);

    renderNotation();
    paintSelection();

    updateSheetMeta();
    updateTransport();
    saveSettings();
  }

  // ---------------------------------------------------------------------------
  // Web Audio 合成与调度
  // ---------------------------------------------------------------------------

  // 空拍提示音的短噪声瞬态，和振荡器一起做出“嗒”的木头质感。
  function createCueNoiseBuffer(ctx) {
    const length = Math.max(1, Math.floor(ctx.sampleRate * 0.06));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  function ensureAudio() {
    if (state.audio) return state.audio;

    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;

    try {
      const ctx = new AudioCtor({ latencyHint: 'interactive' });
      const master = ctx.createGain();
      master.gain.value = 0.85;

      let output = master;
      if (typeof ctx.createDynamicsCompressor === 'function') {
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -14;
        compressor.knee.value = 20;
        compressor.ratio.value = 3.5;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.22;
        master.connect(compressor);
        output = compressor;
      }
      output.connect(ctx.destination);

      let cueNoise = null;
      try {
        cueNoise = createCueNoiseBuffer(ctx);
      } catch (error) {
        cueNoise = null;
      }

      ctx.onstatechange = function () {
        const audio = state.audio;
        if (audio && audio.ctx.state !== 'running' && state.session) {
          stopPlayback();
        }
      };

      state.audio = { ctx: ctx, master: master, cueNoise: cueNoise };
      return state.audio;
    } catch (error) {
      return null;
    }
  }

  function scheduleVoice(ctx, event, when, durationSec, destination, sound, keyName) {
    const midi = J.midiForEvent(event, keyName);
    if (midi == null) return;

    const freq = J.midiToFreq(midi);
    if (!Number.isFinite(freq) || freq < 20 || freq > 18000) return;

    if (sound === 'harmonica') {
      createHarmonicaVoice(ctx, freq, when, durationSec, destination);
    } else {
      createPianoVoice(ctx, freq, when, durationSec, destination);
    }
  }

  // 空拍 / 预备拍的“嗒”声：短促的木质感点击，和钢琴、口琴音色区分开。
  function createCueVoice(ctx, when, destination, noiseBuffer) {
    const out = ctx.createGain();
    out.gain.setValueAtTime(0.0001, when);
    out.gain.exponentialRampToValueAtTime(0.36, when + 0.004);
    out.gain.exponentialRampToValueAtTime(0.0001, when + 0.095);
    out.connect(destination);

    const tone = ctx.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(1480, when);
    tone.frequency.exponentialRampToValueAtTime(760, when + 0.055);
    tone.connect(out);
    tone.start(when);
    tone.stop(when + 0.12);

    if (noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2100, when);
      filter.Q.setValueAtTime(1.1, when);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.75, when);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, when + 0.04);

      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(out);
      noise.start(when);
      noise.stop(when + 0.05);
    }
  }

  function createPianoVoice(ctx, freq, when, durationSec, destination) {
    const out = ctx.createGain();
    const end = when + durationSec;
    const peak = 0.5;

    out.gain.setValueAtTime(0.0001, when);
    out.gain.exponentialRampToValueAtTime(peak, when + 0.012);
    out.gain.exponentialRampToValueAtTime(peak * 0.38, Math.max(when + 0.12, end));
    out.gain.exponentialRampToValueAtTime(0.0001, end + 0.2);
    out.connect(destination);

    const partials = [
      { ratio: 1, gain: 0.62, type: 'triangle' },
      { ratio: 2, gain: 0.22, type: 'sine' },
      { ratio: 3, gain: 0.1, type: 'sine' },
      { ratio: 4, gain: 0.045, type: 'sine' }
    ];
    const stopAt = end + 0.3;

    partials.forEach(function (partial) {
      if (freq * partial.ratio > 18000) return;
      const osc = ctx.createOscillator();
      osc.type = partial.type;
      osc.frequency.setValueAtTime(freq * partial.ratio, when);

      const gain = ctx.createGain();
      gain.gain.value = partial.gain;
      osc.connect(gain);
      gain.connect(out);
      osc.start(when);
      osc.stop(stopAt);
    });
  }

  function createHarmonicaVoice(ctx, freq, when, durationSec, destination) {
    const end = when + durationSec;
    const peak = 0.26;

    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, when);
    envelope.gain.exponentialRampToValueAtTime(peak, when + 0.04);
    envelope.gain.setTargetAtTime(peak * 0.72, when + 0.06, 0.18);
    envelope.gain.setTargetAtTime(0.0001, end, 0.045);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(3400, when);
    lowpass.Q.setValueAtTime(0.7, when);

    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.setValueAtTime(1250, when);
    body.Q.setValueAtTime(1.1, when);
    body.gain.setValueAtTime(4, when);

    envelope.connect(lowpass);
    lowpass.connect(body);
    body.connect(destination);

    const mix = ctx.createGain();
    mix.gain.value = 0.5;
    mix.connect(envelope);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, when);
    oscA.detune.setValueAtTime(-4, when);

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.setValueAtTime(freq, when);
    oscB.detune.setValueAtTime(4, when);

    oscA.connect(mix);
    oscB.connect(mix);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.1, when);
    const lfoGain = ctx.createGain();
    lfoGain.gain.setValueAtTime(6, when);
    lfo.connect(lfoGain);
    lfoGain.connect(oscA.detune);
    lfoGain.connect(oscB.detune);

    const stopAt = end + 0.45;
    oscA.start(when);
    oscB.start(when);
    lfo.start(when);
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    lfo.stop(stopAt);
  }

  function scheduleCue(session, when) {
    createCueVoice(session.ctx, when, session.gain, session.cueNoise);
  }

  function tickSession(session) {
    if (state.session !== session) return;

    const now = session.ctx.currentTime;
    const bpm = getBpm();
    const beatSec = 60 / bpm;
    const sound = getSound();
    const key = getKey();

    while (session.unitPos < session.program.length && session.nextTime < now + LOOKAHEAD) {
      const unit = session.program[session.unitPos];
      const startAt = session.nextTime;

      if (unit.kind === 'count-in') {
        // 预备空拍：每个四分拍响一下提示音，但不产生高亮事件。
        Selection.cueOffsetsForBeats(unit.beats).forEach(function (offset) {
          scheduleCue(session, startAt + offset * beatSec);
        });
        session.nextTime = startAt + unit.beats * beatSec;
      } else {
        const event = session.events[unit.eventIndex];
        if (event) {
          const durationSec = event.beats * beatSec;

          if (event.rest) {
            // 空拍：空拍起始响一下；跨多拍时每拍再响一下。
            Selection.cueOffsetsForBeats(event.beats).forEach(function (offset) {
              scheduleCue(session, startAt + offset * beatSec);
            });
          } else {
            scheduleVoice(session.ctx, event, startAt, durationSec, session.gain, sound, key);
          }

          session.ui.push({
            eventIndex: event.index,
            start: startAt,
            end: startAt + durationSec
          });
          session.nextTime = startAt + durationSec;
        }
      }

      session.unitPos += 1;
      if (session.unitPos >= session.program.length) {
        session.unitPos = 0;
      }
    }

    while (session.ui.length && session.ui[0].end < now - 0.4) session.ui.shift();
  }

  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  function autoScrollLine(lineIndex) {
    if (els.libraryDialog && els.libraryDialog.open) return;
    const lineEl = state.lineEls[lineIndex];
    if (!lineEl) return;

    const rect = lineEl.getBoundingClientRect();
    const topLimit = 12;
    const bottomLimit = window.innerHeight - 110;
    if (rect.top >= topLimit && rect.bottom <= bottomLimit) return;

    try {
      lineEl.scrollIntoView({
        block: 'center',
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
    } catch (error) {
      lineEl.scrollIntoView();
    }
  }

  function highlightSession(session) {
    if (state.session !== session) return;

    const now = session.ctx.currentTime;
    let activeIndex = null;
    for (const item of session.ui) {
      if (item.start <= now && now < item.end) {
        activeIndex = item.eventIndex;
        break;
      }
    }
    if (activeIndex !== session.activeEvent) {
      session.activeEvent = activeIndex;
      setActiveEvent(activeIndex);

      if (activeIndex != null) {
        const event = state.parsed.events[activeIndex];
        if (event && event.line !== session.scrolledLine) {
          session.scrolledLine = event.line;
          autoScrollLine(event.line);
        }
      }
    }
    session.raf = window.requestAnimationFrame(function () { highlightSession(session); });
  }

  function startSession(program, audio) {
    const ctx = audio.ctx;
    const events = state.parsed.events;

    const gain = ctx.createGain();
    gain.gain.value = 1;
    gain.connect(audio.master);

    const session = {
      ctx: ctx,
      events: events,
      program: program,
      gain: gain,
      unitPos: 0,
      nextTime: ctx.currentTime + START_DELAY,
      cueNoise: audio.cueNoise || null,
      timer: null,
      raf: null,
      activeEvent: null,
      scrolledLine: null,
      ui: []
    };

    state.session = session;
    setActiveEvent(null);
    session.timer = window.setInterval(function () { tickSession(session); }, TICK_MS);
    session.raf = window.requestAnimationFrame(function () { highlightSession(session); });
    tickSession(session);
    acquireWakeLock();

    updateTransport();
  }

  function haltSession() {
    const session = state.session;
    if (!session) {
      releaseWakeLock();
      setActiveEvent(null);
      return null;
    }

    state.session = null;
    window.clearInterval(session.timer);
    if (session.raf) window.cancelAnimationFrame(session.raf);
    releaseWakeLock();
    setActiveEvent(null);

    try {
      const now = session.ctx.currentTime;
      session.gain.gain.cancelScheduledValues(now);
      session.gain.gain.setValueAtTime(1, now);
      session.gain.gain.linearRampToValueAtTime(0, now + 0.05);
    } catch (error) { /* 忽略 */ }

    window.setTimeout(function () {
      try { session.gain.disconnect(); } catch (error) { /* 已断开 */ }
    }, 220);

    return session;
  }

  function buildPlaybackProgram() {
    return Selection.buildPlaybackProgram(state.parsed.events.length, state.startIndex, state.endIndex, getMeter());
  }

  function playSelection() {
    if (!state.parsed || !state.parsed.ok) return;
    if (!state.parsed.events.length) return;
    const program = buildPlaybackProgram();
    if (!program.length) return;

    const serial = state.serial + 1;
    state.serial = serial;

    haltSession();

    const audio = ensureAudio();
    if (!audio) {
      notify('这个浏览器不支持 Web Audio，无法播放声音。');
      updateTransport();
      return;
    }

    const begin = function () {
      if (serial !== state.serial) return;
      if (!state.parsed || !state.parsed.ok) return;

      if (audio.ctx.state !== 'running') {
        notify('声音没有启动成功，请再点一次播放。');
        updateTransport();
        return;
      }

      startSession(program, audio);
    };

    if (audio.ctx.state === 'running') {
      begin();
    } else {
      audio.ctx.resume().then(begin).catch(function () {
        if (serial === state.serial) {
          notify('无法启动声音。请确认没有静音，并再点一次播放。');
          updateTransport();
        }
      });
    }

    updateTransport();
  }

  function stopPlayback() {
    state.serial += 1;
    haltSession();
    updateTransport();
  }

  // ---------------------------------------------------------------------------
  // 事件绑定
  // ---------------------------------------------------------------------------

  function onNotationClick(event) {
    if (!event.target || typeof event.target.closest !== 'function') return;
    const target = event.target.closest('[data-event]');
    if (!target || !els.notation.contains(target)) return;

    const index = Number(target.dataset.event);
    if (!Number.isInteger(index)) return;
    if (!state.parsed || !state.parsed.ok) return;
    if (index < 0 || index >= state.parsed.events.length) return;

    const wasPlaying = !!state.session;

    if (state.startIndex == null) {
      // 还没有起点：设为起点；如果原本只有终点，则保留终点。
      state.startIndex = index;
    } else if (state.endIndex == null) {
      // 只有起点：再点一个音符设为终点。
      state.endIndex = index;
    } else if (index === state.startIndex) {
      // 起点和终点都已设置时，点起点只取消起点。
      state.startIndex = null;
    } else if (index === state.endIndex) {
      // 点终点只取消终点。
      state.endIndex = null;
    } else {
      // 点其他音符：重新开始选起点，并清除旧终点。
      state.startIndex = index;
      state.endIndex = null;
    }

    paintSelection();
    updateTransport();
    if (wasPlaying) playSelection();
  }

  function resetSelectionPoints() {
    if (state.startIndex == null && state.endIndex == null) return;
    const wasPlaying = !!state.session;
    state.startIndex = null;
    state.endIndex = null;
    paintSelection();
    updateTransport();
    if (wasPlaying) playSelection();
  }

  function resetToSongDefaults() {
    if (!state.song) return;
    setKey(state.song.key);
    setMeter(state.song.meter);
    setBpm(state.song.bpm);
    refreshFingerings();
    updateSheetMeta();
  }

  function bindEvents() {
    els.openLibrary.addEventListener('click', openLibrary);
    els.closeLibrary.addEventListener('click', closeLibrary);
    els.libraryDialog.addEventListener('close', function () {
      document.body.classList.remove('modal-open');
    });

    els.songSelect.addEventListener('change', function () {
      if (els.songSelect.value) applySong(els.songSelect.value);
    });

    els.keySelect.addEventListener('change', function () {
      refreshFingerings();
      updateSheetMeta();
    });
    els.meterSelect.addEventListener('change', updateSheetMeta);
    els.bpmRange.addEventListener('input', updateSheetMeta);
    els.resetDefaults.addEventListener('click', resetToSongDefaults);

    els.soundInputs.forEach(function (input) {
      input.addEventListener('change', function () {
        if (!input.checked) return;
        updateSheetMeta();
        saveSettings();
      });
    });

    els.notation.addEventListener('click', onNotationClick);

    els.playButton.addEventListener('click', function () {
      if (state.session) {
        stopPlayback();
        return;
      }
      if (!state.parsed || !state.parsed.ok || !state.parsed.events.length) return;
      playSelection();
    });

    els.resetSelection.addEventListener('click', resetSelectionPoints);

    els.saveSong.addEventListener('click', saveSongFromForm);
    els.newSong.addEventListener('click', resetEditor);
    els.customSongList.addEventListener('click', onSongListClick);
    els.exportSongs.addEventListener('click', exportSongs);
    els.importSongs.addEventListener('click', function () {
      els.importFile.value = '';
      els.importFile.click();
    });
    els.importFile.addEventListener('change', handleImportFile);

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && els.libraryDialog.classList.contains('fallback-open')) {
        closeLibrary();
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.hidden && state.session) stopPlayback();
    });
  }

  // ---------------------------------------------------------------------------
  // 曲库
  // ---------------------------------------------------------------------------

  function setLibraryStatus(message, isError) {
    els.libraryStatus.textContent = message || '';
    els.libraryStatus.classList.toggle('is-error', !!isError);
  }

  function openLibrary() {
    if (!els.libraryDialog.open) {
      if (typeof els.libraryDialog.showModal === 'function') {
        els.libraryDialog.showModal();
      } else {
        els.libraryDialog.classList.add('fallback-open');
        els.libraryDialog.setAttribute('open', '');
      }
      document.body.classList.add('modal-open');
      resetEditor();
      renderCustomSongList();
      setLibraryStatus('');
      const dialogBody = els.libraryDialog.querySelector('.dialog-body');
      if (dialogBody) dialogBody.scrollTop = 0;
    }
  }

  function closeLibrary() {
    const fallbackOpen = els.libraryDialog.classList.contains('fallback-open');

    if (!els.libraryDialog.open) {
      document.body.classList.remove('modal-open');
    } else if (!fallbackOpen && typeof els.libraryDialog.close === 'function') {
      els.libraryDialog.close();
    } else {
      els.libraryDialog.removeAttribute('open');
      document.body.classList.remove('modal-open');
    }
    els.libraryDialog.classList.remove('fallback-open');
  }

  function resetEditor() {
    state.editingId = null;
    els.editorTitle.textContent = '添加歌曲';
    els.editTitle.value = '';
    els.editKey.value = 'C';
    els.editMeter.value = DEFAULT_METER;
    els.editBpm.value = '90';
    els.editNotation.value = '';
    els.formError.textContent = '';
  }

  function renderCustomSongList() {
    els.customSongList.replaceChildren();
    els.emptySongs.hidden = state.customSongs.length > 0;

    state.customSongs.forEach(function (song) {
      const item = document.createElement('li');
      item.className = 'song-item';

      const main = document.createElement('div');
      main.className = 'song-item-main';

      const title = document.createElement('div');
      title.className = 'song-item-title';
      title.textContent = song.title;

      const meta = document.createElement('div');
      meta.className = 'song-item-meta';
      meta.textContent = '1 = ' + song.key + ' · ' + song.meter + ' · ♩ = ' + song.bpm;

      main.append(title, meta);

      const actions = document.createElement('div');
      actions.className = 'song-item-actions';

      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.className = 'small-button';
      editButton.textContent = '编辑';
      editButton.setAttribute('aria-label', '编辑《' + song.title + '》');
      editButton.dataset.action = 'edit';
      editButton.dataset.id = song.id;

      const deleteButton = document.createElement('button');
      deleteButton.type = 'button';
      deleteButton.className = 'small-button danger';
      deleteButton.textContent = '删除';
      deleteButton.setAttribute('aria-label', '删除《' + song.title + '》');
      deleteButton.dataset.action = 'delete';
      deleteButton.dataset.id = song.id;

      actions.append(editButton, deleteButton);
      item.append(main, actions);
      els.customSongList.append(item);
    });

    els.exportSongs.disabled = state.customSongs.length === 0;
  }

  function onSongListClick(event) {
    if (!event.target || typeof event.target.closest !== 'function') return;
    const button = event.target.closest('button[data-action]');
    if (!button || !els.customSongList.contains(button)) return;

    const id = button.dataset.id;
    if (button.dataset.action === 'edit') {
      startEditing(id);
    } else if (button.dataset.action === 'delete') {
      deleteCustomSong(id);
    }
  }

  function startEditing(id) {
    const song = state.customSongs.find(function (item) { return item.id === id; });
    if (!song) return;

    state.editingId = id;
    els.editorTitle.textContent = '编辑曲目';
    els.editTitle.value = song.title;
    els.editKey.value = song.key;
    els.editMeter.value = song.meter;
    els.editBpm.value = String(song.bpm);
    els.editNotation.value = song.notation;
    els.formError.textContent = '';

    if (els.editorSection && typeof els.editorSection.scrollIntoView === 'function') {
      els.editorSection.scrollIntoView({ block: 'start' });
    }
  }

  function deleteCustomSong(id) {
    const index = state.customSongs.findIndex(function (song) { return song.id === id; });
    if (index === -1) return;

    const song = state.customSongs[index];
    if (!window.confirm('删除《' + song.title + '》？此操作不可撤销。')) return;

    state.customSongs.splice(index, 1);
    const stored = persistCustomSongs();

    const currentId = state.song ? state.song.id : null;
    const wasCurrent = currentId === id;

    if (state.editingId === id) resetEditor();

    rebuildSongs();

    if (wasCurrent) {
      const nextId = state.songs.length ? state.songs[0].id : null;
      rebuildSongSelect(nextId);
      if (nextId) applySong(nextId);
    } else {
      rebuildSongSelect(currentId);
    }

    renderCustomSongList();
    setLibraryStatus(stored ? '已删除。' : '已删除，但浏览器不允许写入本地存储。', !stored);
  }

  function saveSongFromForm() {
    const title = els.editTitle.value.trim();
    const key = els.editKey.value;
    const meter = els.editMeter.value;
    const bpmNumber = Number(els.editBpm.value);
    const notation = els.editNotation.value;

    if (!title) {
      els.formError.textContent = '请填写曲名。';
      els.editTitle.focus();
      return;
    }
    if (title.length > MAX_TITLE_LENGTH) {
      els.formError.textContent = '曲名最多 ' + MAX_TITLE_LENGTH + ' 个字符。';
      els.editTitle.focus();
      return;
    }
    if (J.KEY_ORDER.indexOf(key) === -1) {
      els.formError.textContent = '请选择调号。';
      return;
    }
    if (METER_OPTIONS.indexOf(meter) === -1) {
      els.formError.textContent = '请选择拍号。';
      return;
    }
    if (!Number.isFinite(bpmNumber) || bpmNumber < 30 || bpmNumber > 220) {
      els.formError.textContent = '速度需要是 30–220 之间的数字。';
      els.editBpm.focus();
      return;
    }
    if (!notation.trim()) {
      els.formError.textContent = '请填写简谱。';
      els.editNotation.focus();
      return;
    }
    if (notation.length > MAX_NOTATION_LENGTH) {
      els.formError.textContent = '简谱太长了，请控制在 ' + MAX_NOTATION_LENGTH + ' 个字符以内。';
      els.editNotation.focus();
      return;
    }

    const parsed = J.parseNotation(notation);
    if (!parsed.ok) {
      els.formError.textContent = parsed.error;
      els.editNotation.focus();
      return;
    }

    const data = {
      title: title,
      key: key,
      meter: meter,
      bpm: clampBpm(bpmNumber),
      notation: notation
    };

    let saved = null;
    if (state.editingId) {
      const index = state.customSongs.findIndex(function (song) { return song.id === state.editingId; });
      if (index !== -1) {
        saved = Object.assign({}, state.customSongs[index], data);
        state.customSongs[index] = saved;
      }
    }

    if (!saved) {
      const taken = new Set(state.songs.map(function (song) { return song.id; }));
      saved = {
        id: makeSongId(taken),
        title: data.title,
        key: data.key,
        meter: data.meter,
        bpm: data.bpm,
        notation: data.notation,
        builtin: false
      };
      state.customSongs.push(saved);
    }

    const stored = persistCustomSongs();

    rebuildSongs();
    rebuildSongSelect(saved.id);
    renderCustomSongList();
    resetEditor();

    closeLibrary();
    applySong(saved.id);

    if (!stored) {
      notify('曲目已添加，但浏览器不允许本地存储，刷新后可能丢失。建议在曲库里导出备份。');
    }
  }

  function exportSongs() {
    if (!state.customSongs.length) {
      setLibraryStatus('还没有可导出的自定义曲目。', true);
      return;
    }

    const payload = {
      version: 1,
      app: '口琴跟练',
      songs: state.customSongs.map(function (song) {
        return {
          id: song.id,
          title: song.title,
          key: song.key,
          meter: song.meter,
          bpm: song.bpm,
          notation: song.notation
        };
      })
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = '口琴跟练-我的曲目.json';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
    setLibraryStatus('已生成包含 ' + state.customSongs.length + ' 首曲目的备份文件。');
  }

  function handleImportFile() {
    const file = els.importFile.files && els.importFile.files[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      setLibraryStatus('导入失败：文件超过 2 MB。', true);
      els.importFile.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = function () {
      try {
        importPayload(JSON.parse(String(reader.result)));
      } catch (error) {
        setLibraryStatus('导入失败：不是有效的 JSON 文件。', true);
      }
      els.importFile.value = '';
    };
    reader.onerror = function () {
      setLibraryStatus('导入失败：无法读取文件。', true);
      els.importFile.value = '';
    };
    reader.readAsText(file);
  }

  function importPayload(raw) {
    const list = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.songs) ? raw.songs : null);
    if (!list) {
      setLibraryStatus('导入失败：文件中没有找到曲目列表。', true);
      return;
    }

    const taken = new Set(state.songs.map(function (song) { return song.id; }));
    const updatedIds = new Set();
    let added = 0;
    let updated = 0;
    let skipped = 0;

    list.forEach(function (item) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        skipped += 1;
        return;
      }

      const existingIndex = typeof item.id === 'string'
        ? state.customSongs.findIndex(function (song) { return song.id === item.id; })
        : -1;

      if (existingIndex !== -1) {
        const updatedSong = normalizeCustomSong(item, null);
        if (!updatedSong || updatedSong.id !== item.id) {
          skipped += 1;
          return;
        }
        state.customSongs[existingIndex] = updatedSong;
        taken.add(updatedSong.id);
        updatedIds.add(updatedSong.id);
        updated += 1;
        return;
      }

      const addedSong = normalizeCustomSong(item, taken);
      if (!addedSong) {
        skipped += 1;
        return;
      }
      state.customSongs.push(addedSong);
      taken.add(addedSong.id);
      added += 1;
    });

    if (!added && !updated) {
      setLibraryStatus(skipped ? '没有导入任何曲目：文件内曲目格式不完整。' : '文件里没有曲目。', true);
      return;
    }

    const stored = persistCustomSongs();
    const currentId = state.song ? state.song.id : null;
    rebuildSongs();

    if (currentId && updatedIds.has(currentId)) {
      rebuildSongSelect(currentId);
      applySong(currentId);
    } else {
      rebuildSongSelect(currentId);
    }

    renderCustomSongList();
    setLibraryStatus(
      '已导入 ' + (added + updated) + ' 首（新增 ' + added + '，更新 ' + updated + '）' +
      (skipped ? '，跳过 ' + skipped + ' 首' : '') + '。' +
      (stored ? '' : ' 浏览器不允许本地存储，刷新后可能丢失。'),
      !stored
    );
  }

  function rebuildSongSelect(preferredId) {
    const select = els.songSelect;
    const previous = preferredId || select.value;

    select.replaceChildren();

    if (state.builtinSongs.length) {
      const group = document.createElement('optgroup');
      group.label = '内置曲目';
      state.builtinSongs.forEach(function (song) { group.append(new Option(song.title, song.id)); });
      select.append(group);
    }

    if (state.customSongs.length) {
      const group = document.createElement('optgroup');
      group.label = '我的曲目';
      state.customSongs.forEach(function (song) { group.append(new Option(song.title, song.id)); });
      select.append(group);
    }

    if (state.songs.length) {
      const exists = state.songs.some(function (song) { return song.id === previous; });
      select.value = exists ? previous : state.songs[0].id;
    }
  }

  // ---------------------------------------------------------------------------
  // 启动
  // ---------------------------------------------------------------------------

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () { /* 本地 file:// 或非安全上下文时忽略 */ });
    });
  }

  function isIOS() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function init() {
    populateSelects();

    const settings = readSettings();
    setSound(settings.sound);

    state.builtinSongs = loadBuiltinSongs();
    state.customSongs = loadCustomSongs();
    rebuildSongs();

    const preferredId = state.songs.some(function (song) { return song.id === settings.lastSongId; })
      ? settings.lastSongId
      : (state.songs[0] ? state.songs[0].id : null);

    rebuildSongSelect(preferredId);

    bindEvents();

    if (isIOS()) {
      const hint = document.querySelector('.hint');
      if (hint) {
        hint.textContent += ' iPhone：请关闭静音开关；锁屏或切到后台会停止播放。';
      }
    }

    if (preferredId) {
      applySong(preferredId);
    } else {
      els.sheetTitle.textContent = '口琴跟练';
      els.sheetMeta.textContent = '';
      const message = document.createElement('p');
      message.className = 'notation-error';
      message.textContent = '没有可用的曲目。请确认 songs.js 已正确加载。';
      els.notation.append(message);
      updateTransport();
    }

    registerServiceWorker();
  }

  init();
})();
