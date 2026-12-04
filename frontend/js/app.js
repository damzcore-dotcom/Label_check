/*
 * LabelCheck - Aplikasi Web Responsif (PWA) terhubung ke Backend REST API & SQLite.
 * Layar mengikuti PRD Final v0.3 bagian 17.2 (UI-01 s/d UI-09) + hub dokumentasi proyek.
 * Data disimpan secara permanen di database server (storage/labelcheck.db) dengan
 * cadangan localStorage. Foto bukti pemeriksaan dikirim langsung ke server (storage/evidence/)
 * dan TIDAK disimpan di galeri perangkat sesuai aturan keamanan MB-05.
 */
(function () {
  'use strict';

  var D = window.MockData;
  var R = window.Rules;
  var app = document.getElementById('app');
  var STORAGE_KEY = 'labelcheck_state_v8';
  var SESSION_KEY = 'labelcheck_session_token';
  var isHydrating = false;
  var syncTimer = null;

  var DUMMY_POS = { 'JF-884920': 1, '19162854': 1, 'JF-884700': 1 };
  var DUMMY_SRS = { 'SR-2026-0041': 1, 'SR-2026-0038': 1, 'SR-2026-0029': 1 };
  var DUMMY_RCVS = { 'RCV-1021': 1, 'RCV-1019': 1, 'RCV-1012': 1 };
  var DUMMY_DEVS = { 'DEV-01': 1, 'DEV-02': 1, 'DEV-03': 1 };
  var DUMMY_USERS = { 'budi': 1, 'sari': 1, 'rina': 1, 'agus': 1, 'dewi': 1, 'admin': 1 };

  function stripDummyFromList(arr, key, map) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (x) { return x && !map[x[key]]; });
  }

  // ------------------------------------------------------------------ state & persistensi
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  var state = {
    backendOnline: false,
    backendEngine: '',
    user: null,
    view: 'home',
    srs: clone(D.SAMPLE_REQUESTS),
    receipts: clone(D.RECEIPTS),
    audit: clone(D.AUDIT),
    pos: clone(D.POS),
    jobs: clone(D.JOBS || []),
    packingLists: clone(D.PACKING_LISTS || []),
    srPieceChecks: [],
    srReplacements: [],
    warehouseScans: [],
    productionOrders: [],
    productionTargets: [],
    productionOutputs: [],
    exportCartons: [],
    labelIssuances: [],
    qcScans: [],
    liveConnected: false,
    prodSelected: null,
    prodDetailTab: 'plan',
    qcCtx: { prodId: '', station: 'ENDLINE_FINISHING', lineName: 'Line 1', cartonNo: '', expectedColor: '', expectedSize: '', inputMode: '', lastResult: null },
    master: clone(D.MASTER),
    devices: clone(D.DEVICES),
    settings: clone(D.SETTINGS),
    users: clone(D.USERS),
    menu: clone(D.MENU),
    scan: null,
    final: null,
    selectedSr: null,
    poTab: 'list',
    poPrefill: null,
    poSearch: { q: '', buyer: '', status: '', mode: '' },
    poDetail: null,
    poDetailTab: 'summary',
    poDetailColor: '',
    poHighlight: [],
    docTab: 'memory',
    blueprintDoc: 'blueprint',
    reportFilter: {
      q: '', buyer: '', decision: '', dateFrom: '', dateTo: '',
      srQ: '', srBuyer: '', srStatus: '',
      prodQ: '', qcStation: '', qcResult: '',
      auditQ: '', auditUser: ''
    },
    lastActivity: Date.now()
  };

  function getDeviceToken() {
    var key = 'labelcheck_dev_token';
    var t = null;
    try { t = localStorage.getItem(key); } catch (e) {}
    if (!t) {
      t = Math.random().toString(16).slice(2, 6) + '-' + Math.random().toString(16).slice(2, 6) + '-' + Math.random().toString(16).slice(2, 6);
      try { localStorage.setItem(key, t); } catch (e) {}
    }
    return t;
  }

  function getSessionToken() {
    try { return localStorage.getItem(SESSION_KEY) || ''; } catch (e) { return ''; }
  }
  function setSessionToken(t) {
    try {
      if (t) localStorage.setItem(SESSION_KEY, t);
      else localStorage.removeItem(SESSION_KEY);
    } catch (e) {}
  }

  function buildStatePayload() {
    return {
      userUsername: state.user ? state.user.username : null,
      view: state.view,
      srs: state.srs,
      receipts: state.receipts,
      audit: state.audit,
      pos: state.pos,
      jobs: state.jobs,
      packingLists: state.packingLists,
      devices: state.devices,
      settings: state.settings,
      users: state.users,
      menu: state.menu,
      selectedSr: state.selectedSr,
      poTab: state.poTab,
      docTab: state.docTab,
      blueprintDoc: state.blueprintDoc,
      lastActivity: state.lastActivity
    };
  }

  function buildLightUiPrefs() {
    return {
      light: true,
      userUsername: state.user ? state.user.username : null,
      view: state.view,
      selectedSr: state.selectedSr,
      prodSelected: state.prodSelected,
      poTab: state.poTab,
      docTab: state.docTab,
      blueprintDoc: state.blueprintDoc,
      lastActivity: state.lastActivity
    };
  }

  function saveLocalState() {
    try {
      // Saat server SQLite aktif, simpan hanya preferensi UI (< 300 byte) agar localStorage HP/Tablet tidak berat & tidak menimbun data sensitif
      var dataToSave = state.backendOnline ? buildLightUiPrefs() : buildStatePayload();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(dataToSave));
    } catch (e) { /* abaikan jika storage penuh / mode privat */ }
  }

  function saveState() {
    var payload = buildStatePayload();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.backendOnline ? buildLightUiPrefs() : payload));
    } catch (e) { /* abaikan jika storage penuh / mode privat */ }

    if (state.backendOnline && !isHydrating && state.user) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(function () {
        fetch('/api/state/sync', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-session-token': getSessionToken(),
            'x-device-token': getDeviceToken()
          },
          body: JSON.stringify(payload)
        }).catch(function () {
          state.backendOnline = false;
        });
      }, 120);
    }
  }

  // ------------------------------------------------------------------ Offline Outbox Queue (Store-and-Forward)
  var OUTBOX_KEY = 'labelcheck_outbox_queue_v1';
  var isFlushingOutbox = false;

  function getOutboxQueue() {
    try {
      var raw = localStorage.getItem(OUTBOX_KEY);
      var arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch (e) {
      return [];
    }
  }

  function saveOutboxQueue(q) {
    try {
      // Batasi antrean offline maks 10 item agar penyimpanan HP tidak penuh
      var trimmed = Array.isArray(q) ? q.slice(-10) : [];
      localStorage.setItem(OUTBOX_KEY, JSON.stringify(trimmed));
    } catch (e) {
      toast('Penyimpanan sementara HP hampir penuh. Hubungkan ke Wi-Fi agar antrean offline terkirim ke server.');
    }
  }

  function addToOutbox(type, endpoint, payload, label) {
    var q = getOutboxQueue();
    var item = {
      id: 'OUT-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      type: type,
      endpoint: endpoint,
      payload: payload,
      label: label || type,
      createdAt: new Date().toISOString()
    };
    q.push(item);
    saveOutboxQueue(q);
    toast('📡 Tersimpan sementara (' + (label || type) + '). Akan otomatis diunggah saat koneksi pulih.');
    render();
  }

  function flushOutboxQueue() {
    if (isFlushingOutbox) return;
    var q = getOutboxQueue();
    if (!q.length) return;
    if (!navigator.onLine && location.protocol !== 'file:') return;

    isFlushingOutbox = true;
    var currentItem = q[0];

    fetch(currentItem.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-session-token': getSessionToken(),
        'x-device-token': getDeviceToken()
      },
      body: JSON.stringify(currentItem.payload)
    })
      .then(function (res) {
        if (!res.ok) throw new Error('Server error ' + res.status);
        return res.json().catch(function () { return { ok: true }; });
      })
      .then(function (data) {
        var updated = getOutboxQueue().filter(function (it) { return it.id !== currentItem.id; });
        saveOutboxQueue(updated);
        isFlushingOutbox = false;

        if (updated.length > 0) {
          setTimeout(flushOutboxQueue, 350);
        } else {
          toast('✅ Semua data sementara berhasil dikirim ke server & memori ponsel dibersihkan.');
          state.backendOnline = true;
          if (data && (data.state || data.snapshot)) {
            applyServerSnapshot(data.state || data.snapshot);
          }
          render();
        }
      })
      .catch(function () {
        isFlushingOutbox = false;
      });
  }

  window.addEventListener('online', function () {
    state.backendOnline = true;
    toast('🌐 Koneksi internet terhubung kembali. Memulai sinkronisasi otomatis...');
    flushOutboxQueue();
  });

  window.addEventListener('offline', function () {
    state.backendOnline = false;
    toast('⚠️ Koneksi internet terputus. Data akan disimpan di temporary storage ponsel.');
    render();
  });

  setInterval(function () {
    var q = getOutboxQueue();
    if (q.length > 0 && !isFlushingOutbox && navigator.onLine) {
      flushOutboxQueue();
    }
  }, 12000);

  function applyServerSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    isHydrating = true;
    try {
      state.backendOnline = true;
      state.backendEngine = snap.engine || 'SQLite WAL';
      if (Array.isArray(snap.srs)) state.srs = stripDummyFromList(snap.srs, 'id', DUMMY_SRS);
      if (Array.isArray(snap.receipts)) state.receipts = stripDummyFromList(snap.receipts, 'id', DUMMY_RCVS);
      if (Array.isArray(snap.audit)) {
        state.audit = snap.audit.filter(function (a) {
          return a && !DUMMY_SRS[a.object] && !DUMMY_RCVS[a.object] && a.object !== 'PO 19162854' && a.object !== 'PO JF-884920';
        });
      }
      if (Array.isArray(snap.pos)) state.pos = stripDummyFromList(snap.pos, 'poNumber', DUMMY_POS);
      if (Array.isArray(snap.jobs)) state.jobs = snap.jobs;
      if (Array.isArray(snap.packingLists)) state.packingLists = snap.packingLists;
      if (Array.isArray(snap.srPieceChecks)) state.srPieceChecks = snap.srPieceChecks;
      if (Array.isArray(snap.srReplacements)) state.srReplacements = snap.srReplacements;
      if (Array.isArray(snap.warehouseScans)) state.warehouseScans = snap.warehouseScans;
      if (Array.isArray(snap.productionOrders)) state.productionOrders = snap.productionOrders;
      if (Array.isArray(snap.productionTargets)) state.productionTargets = snap.productionTargets;
      if (Array.isArray(snap.productionOutputs)) state.productionOutputs = snap.productionOutputs;
      if (Array.isArray(snap.exportCartons)) state.exportCartons = snap.exportCartons;
      if (Array.isArray(snap.labelIssuances)) state.labelIssuances = snap.labelIssuances;
      if (Array.isArray(snap.qcScans)) state.qcScans = snap.qcScans;
      if (Array.isArray(snap.master)) state.master = stripDummyFromList(snap.master, 'poNumber', DUMMY_POS);
      if (Array.isArray(snap.devices)) state.devices = stripDummyFromList(snap.devices, 'id', DUMMY_DEVS);
      if (snap.settings && typeof snap.settings === 'object') {
        state.settings = Object.assign({}, clone(D.SETTINGS), snap.settings);
        if (!Array.isArray(state.settings.adapters) || !state.settings.adapters.length) {
          state.settings.adapters = clone(D.SETTINGS.adapters);
        }
      }
      if (Array.isArray(snap.users)) state.users = stripDummyFromList(snap.users, 'username', DUMMY_USERS);
      if (Array.isArray(snap.menu)) {
        state.menu = clone(D.MENU).map(function (defItem) {
          var found = snap.menu.filter(function (x) { return x.id === defItem.id; })[0];
          if (!found) return defItem;
          defItem.roles = Array.isArray(found.roles) ? found.roles : defItem.roles;
          if (found.perms && typeof found.perms === 'object') {
            defItem.perms = Object.assign({}, defItem.perms || {}, found.perms);
          }
          return defItem;
        });
      }
      if (snap.user) {
        state.user = snap.user;
        connectLiveEvents();
      } else if (snap.user === null && state.user) {
        state.user = null;
        setSessionToken('');
        disconnectLiveEvents();
      }
    } finally {
      isHydrating = false;
    }
  }

  function authHeaders(extra) {
    var h = {
      'x-session-token': getSessionToken(),
      'x-device-token': getDeviceToken()
    };
    if (extra) {
      Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    }
    return h;
  }

  function bootstrapFromBackend(opts) {
    if (location.protocol === 'file:') return;
    fetch('/api/bootstrap', {
      headers: {
        'x-session-token': getSessionToken(),
        'x-device-token': getDeviceToken()
      },
      cache: 'no-store'
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.ok) return;
        applyServerSnapshot(data);
        if (!(opts && opts.silent)) render();
      })
      .catch(function () { /* tetap berjalan dengan localStorage bila offline */ });
  }

  // Real-Time Multi-User Sync via Server-Sent Events (SSE)
  var sseSource = null;
  var sseRefreshTimer = null;
  function disconnectLiveEvents() {
    if (sseSource) {
      try { sseSource.close(); } catch (e) {}
      sseSource = null;
    }
    state.liveConnected = false;
  }
  function connectLiveEvents() {
    if (location.protocol === 'file:' || typeof window.EventSource !== 'function') return;
    if (!state.user) return;
    var tok = getSessionToken();
    if (!tok) return;
    if (sseSource) return;
    try {
      sseSource = new window.EventSource('/api/events?token=' + encodeURIComponent(tok) + '&dev=' + encodeURIComponent(getDeviceToken()));
      sseSource.addEventListener('connected', function () {
        state.liveConnected = true;
      });
      sseSource.addEventListener('update', function () {
        state.liveConnected = true;
        if (!state.user) return;
        // Jangan ganggu user yang sedang mengetik di modal atau sedang membuka live kamera
        var activeEl = document.activeElement;
        var isTyping = activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'SELECT') && activeEl.id !== 'scInput' && activeEl.id !== 'qcScanInput';
        var camActive = !!(camera.stream || finalCam.stream || qcCam.stream);
        if (document.querySelector('.modal-bg') || isTyping || camActive) return;
        clearTimeout(sseRefreshTimer);
        sseRefreshTimer = setTimeout(function () {
          bootstrapFromBackend();
        }, 350);
      });
      sseSource.onerror = function () {
        state.liveConnected = false;
      };
    } catch (e) {
      state.liveConnected = false;
    }
  }

  function postAtomicJson(endpoint, payload, onSuccess, onError) {
    if (!state.backendOnline || typeof fetch !== 'function') {
      if (onError) onError('Mode offline: fitur ini membutuhkan koneksi ke server SQLite.');
      return;
    }
    fetch(endpoint, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        return r.json().catch(function () { return { ok: false, error: 'Respon server tidak valid' }; })
          .then(function (data) { return { status: r.status, data: data }; });
      })
      .then(function (wrap) {
        if (wrap.status === 401) {
          logout((wrap.data && wrap.data.error) || 'Sesi berakhir, silakan masuk kembali.');
          return;
        }
        var res = wrap.data;
        if (!res || !res.ok) {
          if (onError) onError((res && res.error) || 'Permintaan gagal diproses');
          else toast((res && res.error) || 'Permintaan gagal diproses');
          return;
        }
        if (res.state) applyServerSnapshot(res.state);
        if (onSuccess) onSuccess(res);
      })
      .catch(function (err) {
        if (onError) onError('Gagal menghubungi server: ' + err.message);
        else toast('Gagal menghubungi server: ' + err.message);
      });
  }

  // Segarkan otomatis dari server saat pengguna berpindah kembali ke tab browser ini (mencegah data basi antar tab)
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.user && !document.querySelector('.modal-bg') && !camera.stream && !finalCam.stream && !qcCam.stream) {
      bootstrapFromBackend();
    }
  });

  function loadState() {
    try {
      ['labelcheck_state_v1', 'labelcheck_state_v2', 'labelcheck_state_v3', 'labelcheck_state_v4', 'labelcheck_state_v5', 'labelcheck_state_v6', 'labelcheck_state_v7'].forEach(function (k) {
        try { localStorage.removeItem(k); } catch (e) {}
      });
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      if (Array.isArray(saved.srs)) state.srs = stripDummyFromList(saved.srs, 'id', DUMMY_SRS);
      if (Array.isArray(saved.receipts)) state.receipts = stripDummyFromList(saved.receipts, 'id', DUMMY_RCVS);
      if (Array.isArray(saved.audit)) {
        state.audit = saved.audit.filter(function (a) {
          return a && !DUMMY_SRS[a.object] && !DUMMY_RCVS[a.object] && a.object !== 'PO 19162854' && a.object !== 'PO JF-884920';
        });
      }
      if (Array.isArray(saved.pos)) state.pos = stripDummyFromList(saved.pos, 'poNumber', DUMMY_POS);
      if (Array.isArray(saved.jobs)) state.jobs = saved.jobs;
      if (Array.isArray(saved.packingLists)) state.packingLists = saved.packingLists;
      if (Array.isArray(saved.devices)) state.devices = stripDummyFromList(saved.devices, 'id', DUMMY_DEVS);
      if (saved.settings && typeof saved.settings === 'object') {
        state.settings = Object.assign({}, clone(D.SETTINGS), saved.settings);
        if (!Array.isArray(state.settings.adapters) || !state.settings.adapters.length) {
          state.settings.adapters = clone(D.SETTINGS.adapters);
        }
      }
      if (Array.isArray(saved.users)) {
        var cleanUsers = stripDummyFromList(saved.users, 'username', DUMMY_USERS);
        if (cleanUsers.length) state.users = cleanUsers;
      }
      if (Array.isArray(saved.menu)) {
        // Pastikan properti perms & permOptions tetap lengkap bila dimuat dari versi sebelumnya
        state.menu = clone(D.MENU).map(function (defItem) {
          var found = saved.menu.filter(function (x) { return x.id === defItem.id; })[0];
          if (!found) return defItem;
          defItem.roles = Array.isArray(found.roles) ? found.roles : defItem.roles;
          if (found.perms && typeof found.perms === 'object') {
            defItem.perms = Object.assign({}, defItem.perms || {}, found.perms);
          }
          return defItem;
        });
      }
      if (saved.selectedSr) state.selectedSr = saved.selectedSr;
      if (saved.poTab) state.poTab = saved.poTab;
      if (saved.docTab) state.docTab = saved.docTab;
      if (saved.blueprintDoc) state.blueprintDoc = saved.blueprintDoc;
      if (saved.lastActivity) state.lastActivity = saved.lastActivity;
      if (saved.userUsername) {
        var u = state.users.filter(function (x) { return x.username === saved.userUsername && !x.disabled; })[0];
        if (u) {
          var devCheck = R.checkDeviceAccess(state.devices, getDeviceToken(), u.role);
          if (devCheck.allowed) {
            state.user = u;
            state.view = saved.view || 'home';
          }
        }
      }
    } catch (e) { /* abaikan data korup */ }
  }

  // ------------------------------------------------------------------ helpers
  function esc(s) {
    return String(s === undefined || s === null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function now() {
    var d = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function today() { return now().slice(0, 10); }
  function role() { return state.user ? state.user.role : null; }
  function can(viewId) {
    return R.canAccessMenu(state.menu, role(), viewId);
  }
  function rolePerm(viewId) {
    return R.getRolePerm(state.menu, role(), viewId);
  }
  function canAct(viewId, action) {
    return R.canPerformAction(state.menu, role(), viewId, action);
  }
  function logAudit(action, object) {
    state.audit.unshift({ at: now(), user: state.user ? state.user.name : 'Sistem', action: action, object: object });
    saveState();
  }
  function findPo(no) { return state.pos.filter(function (p) { return p.poNumber === no; })[0]; }
  function findSr(id) { return state.srs.filter(function (s) { return s.id === id; })[0]; }
  function decisionBadge(d) {
    var cls = { TERIMA: 'ok', LULUS: 'ok', TAHAN: 'warn', TOLAK: 'ng', 'MENUNGGU MARKETING': 'info' }[d] || '';
    return '<span class="badge ' + cls + '">' + esc(d || '-') + '</span>';
  }
  function statusBadge(s) {
    var cls = { 'Diminta': '', 'Label dikeluarkan': 'info', 'Diterima sample': 'info', 'Sample selesai': 'warn', 'Lulus periksa': 'ok', 'Terkirim': 'ok' }[s] || '';
    return '<span class="badge ' + cls + '">' + esc(s) + '</span>';
  }

  var toastTimer;
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  // Bunyi berbeda untuk OK dan NG (PRD bagian 8, Kemudahan).
  var audioCtx;
  function beep(ok) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var seq = ok ? [[880, 0, .09], [1320, .12, .12]] : [[220, 0, .45]];
      seq.forEach(function (s) {
        var o = audioCtx.createOscillator();
        var g = audioCtx.createGain();
        o.type = ok ? 'sine' : 'square';
        o.frequency.value = s[0];
        g.gain.value = .12;
        o.connect(g); g.connect(audioCtx.destination);
        o.start(audioCtx.currentTime + s[1]);
        o.stop(audioCtx.currentTime + s[1] + s[2]);
      });
    } catch (e) { /* audio tidak tersedia */ }
    if (navigator.vibrate) navigator.vibrate(ok ? 60 : [120, 60, 120]);
  }

  function modal(html, opts) {
    closeModal();
    var bg = document.createElement('div');
    bg.className = 'modal-bg';
    bg.id = 'modal';
    var cls = 'modal' + (opts && opts.wide ? ' modal-lg' : '');
    bg.innerHTML = '<div class="' + cls + '">' + html + '</div>';
    bg.addEventListener('click', function (e) { if (e.target === bg) closeModal(); });
    document.body.appendChild(bg);
  }
  function closeModal() { var m = document.getElementById('modal'); if (m) m.remove(); }

  // ------------------------------------------------------------------ sesi (MB-06)
  setInterval(function () {
    if (!state.user) return;
    var idleMin = (Date.now() - state.lastActivity) / 60000;
    if (idleMin >= state.settings.sessionMinutes) {
      logout('Sesi berakhir otomatis karena tidak ada aktivitas ' + state.settings.sessionMinutes + ' menit.');
    }
  }, 30000);
  ['click', 'keydown', 'touchstart'].forEach(function (ev) {
    document.addEventListener(ev, function () { state.lastActivity = Date.now(); }, { passive: true });
  });

  function login(username, password, isQuickChip) {
    if (state.backendOnline) {
      fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-device-token': getDeviceToken() },
        body: JSON.stringify({
          username: username,
          password: password,
          deviceToken: getDeviceToken(),
          isQuickChip: !!isQuickChip
        })
      })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          if (!res.ok) {
            toast(res.error || 'Gagal masuk');
            return;
          }
          setSessionToken(res.sessionToken);
          if (res.state) applyServerSnapshot(res.state);
          state.user = res.user;
          if (!can(state.view)) state.view = 'home';
          state.lastActivity = Date.now();
          connectLiveEvents();
          render();
        })
        .catch(function () {
          toast('Gagal menghubungi server backend');
        });
      return;
    }

    var u = state.users.filter(function (x) { return x.username === username; })[0];
    if (!u) { toast('Pengguna tidak ditemukan'); return; }
    if (u.disabled) { toast('Akses pengguna ini telah dicabut oleh Admin'); return; }
    if (!isQuickChip && u.password && password !== u.password) {
      toast('Kata sandi tidak sesuai untuk pengguna ' + u.username);
      return;
    }
    var devCheck = R.checkDeviceAccess(state.devices, getDeviceToken(), u.role);
    if (!devCheck.allowed) {
      toast(devCheck.reason);
      return;
    }
    if (devCheck.device) {
      devCheck.device.lastActive = now();
    }
    state.user = u;
    if (!can(state.view)) state.view = 'home';
    state.lastActivity = Date.now();
    logAudit('Login', u.username + (devCheck.device ? ' (' + devCheck.device.id + ')' : ''));
    render();
  }
  function logout(msg) {
    stopCamera();
    stopFinalCamera();
    stopQcCamera();
    disconnectLiveEvents();
    var uname = state.user ? state.user.name : '';
    if (state.backendOnline) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-session-token': getSessionToken() },
        body: JSON.stringify({ sessionToken: getSessionToken(), userName: uname })
      }).catch(function () {});
      setSessionToken('');
    } else if (state.user) {
      logAudit('Logout', state.user.username);
    }
    state.user = null;
    state.scan = null;
    state.final = null;
    if (state.qcCtx) state.qcCtx.lastResult = null;
    // Bersihkan jejak data di localStorage HP/PC saat logout agar ringan & aman (MB-11)
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
    render();
    if (msg) toast(msg);
  }

  function go(view) {
    if (view === 'dashboard') view = 'home';
    if (!can(view)) { toast('Menu ini tidak tersedia untuk peran Anda (sesuai Matriks Hak Akses)'); return; }
    if (view !== 'scan') stopCamera();
    if (view !== 'final') stopFinalCamera();
    if (view !== 'qc') stopQcCamera();
    state.view = view;
    saveLocalState();
    render();
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ render utama
  var ICONS = { home: '⌂', scan: '▣', final: '✓', sr: '☰', po: '⇪', production: '🏭', qc: '🔍', dashboard: '▤', settings: '⚙', reports: '⎙', docs: '✎' };

  function pendingReplacementsForRole() {
    return (state.srReplacements || []).filter(function (r) {
      if (canAct('sr', 'release') && r.status === 'Diminta') return true;
      if (canAct('sr', 'sample') && r.status === 'Dikeluarkan Gudang') return true;
      return false;
    });
  }

  function navTaskCount(menuId) {
    if (menuId === 'home') {
      var pRHome = state.receipts.filter(function (x) { return x.decision === 'MENUNGGU MARKETING' || x.decision === 'TAHAN'; }).length;
      var pSHome = state.srs.filter(function (s) { return s.decision === 'TAHAN'; }).length;
      return srTasksForRole().length + pendingReplacementsForRole().length + (can('dashboard') ? (pRHome + pSHome) : 0);
    }
    if (menuId === 'sr') return srTasksForRole().length + pendingReplacementsForRole().length;
    if (menuId === 'final') {
      return state.srs.filter(function (s) { return s.status === 'Sample selesai' || s.status === 'Diterima sample'; }).length;
    }
    if (menuId === 'production') {
      return (state.productionOrders || []).filter(function (p) { return p.status === 'Berjalan'; }).length;
    }
    if (menuId === 'qc') {
      return (state.productionOrders || []).filter(function (p) { return p.status === 'Berjalan'; }).length;
    }
    if (menuId === 'scan') {
      var unreceived = state.pos.filter(function (p) {
        return !(state.receipts || []).some(function (r) { return r.poNumber === p.poNumber && r.decision === 'TERIMA'; });
      }).length;
      return unreceived;
    }
    return 0;
  }

  function render() {
    saveLocalState();
    if (!state.user) { app.innerHTML = viewLogin(); bindLogin(); return; }
    if (state.view === 'dashboard' || !can(state.view)) state.view = 'home';
    var menu = state.menu.filter(function (m) { return m.id !== 'dashboard' && m.roles.indexOf(role()) !== -1; });
    var current = state.menu.filter(function (m) { return m.id === state.view; })[0];
    var devStatus = R.checkDeviceAccess(state.devices, getDeviceToken(), role());
    var content = (VIEWS[state.view] || VIEWS.home)();

    var outboxQ = getOutboxQueue();
    var outboxBadge = outboxQ.length ? '<button class="badge warn" data-act="flushOutbox" style="border:0;cursor:pointer;padding:4px 9px;font-weight:700" title="Klik untuk mencoba kirim ke server sekarang">📡 ' + outboxQ.length + ' Antrean Offline (Kirim)</button>' : '';

    app.innerHTML =
      '<div class="mobile-bar"><div class="brand"><img src="icons/icon.svg" alt="">LabelCheck</div>' +
      '<div class="row" style="gap:6px">' + outboxBadge + '<button class="btn sm" data-act="logout">Keluar</button></div></div>' +
      '<div class="shell">' +
      '<aside class="sidebar"><div class="brand"><img src="icons/icon.svg" alt=""><div>LabelCheck<small>Verifikasi Hangtag & Care Label</small></div></div>' +
      menu.map(function (m) {
        var cnt = navTaskCount(m.id);
        return '<button class="nav-btn' + (m.id === state.view ? ' active' : '') + '" data-act="go" data-arg="' + m.id + '">' +
          '<span>' + ICONS[m.id] + '&nbsp; ' + esc(m.label) + '</span>' +
          (cnt > 0 ? '<span class="nav-badge">' + cnt + '</span>' : '') +
          '</button>';
      }).join('') +
      '<div class="spacer"></div>' +
      '<div class="user-box"><strong>' + esc(state.user.name) + '</strong>' + esc(D.ROLES[role()]) +
      (devStatus.device ? '<div class="small mt" style="color:#93c5fd">Perangkat: ' + esc(devStatus.device.id) + (devStatus.revoked ? ' (Dicabut)' : '') + '</div>' : '') +
      '<div class="mt"><button class="btn sm" data-act="logout">Keluar</button></div>' +
      '<div class="small mt">Sesi berakhir otomatis setelah ' + state.settings.sessionMinutes + ' menit tanpa aktivitas.</div></div>' +
      '</aside>' +
      '<main class="main">' +
      '<div class="topbar"><div><h1>' + esc(current ? current.label : '') + '</h1><p>' + esc(D.ROLES[role()]) + '</p></div>' +
      '<div class="row" style="gap:6px">' + outboxBadge + (state.backendOnline ? '<span class="badge ok">' + (state.liveConnected ? '⚡ Live Multi-User · ' : 'Backend Aktif · ') + esc(state.backendEngine) + '</span>' : '<span class="badge info">Mode Browser Lokal</span>') + '</div></div>' +
      content +
      '</main></div>' +
      '<nav class="bottom-nav">' + (function () {
        var shortLbl = {
          home: 'Beranda', scan: 'Scan', final: 'Periksa', sr: 'Sample', po: 'PO',
          production: 'Produksi', qc: 'QC', settings: 'Setelan', reports: 'Laporan'
        };
        return menu.map(function (m) {
          var cnt = navTaskCount(m.id);
          var lbl = shortLbl[m.id] || m.label.split(' ')[0];
          return '<button class="' + (m.id === state.view ? 'active' : '') + '" data-act="go" data-arg="' + m.id + '">' +
            '<span class="ico">' + ICONS[m.id] + (cnt > 0 ? '<i class="nav-dot">' + cnt + '</i>' : '') + '</span>' +
            '<span class="nav-lbl">' + esc(lbl) + '</span></button>';
        }).join('');
      })() + '</nav>';

    if (AFTER[state.view]) AFTER[state.view]();
  }

  // ------------------------------------------------------------------ UI-01 Login
  function viewLogin() {
    var token = getDeviceToken();
    var devCheck = R.checkDeviceAccess(state.devices, token, null);

    return '<div class="login-wrap">' +
      '<div class="card login-card">' +
      '<div class="login-brand">' +
      '<div class="login-logo-wrap"><img src="icons/icon.svg" alt="LabelCheck" class="login-logo"></div>' +
      '<h1 class="login-title">LabelCheck</h1>' +
      '<p class="login-sub">Sistem Verifikasi Hangtag & Care Label</p>' +
      '<div class="login-pill">🏭 Garment QC & Accessories</div>' +
      '</div>' +
      (devCheck.revoked ? '<div class="notice ng mb"><strong>Perangkat Dicabut (MB-06):</strong> Browser ini terdaftar sebagai <strong>' + esc(devCheck.device.id) + '</strong> dan aksesnya telah dicabut. Login petugas operasional diblokir. Silakan masuk sebagai <strong>Admin</strong> untuk memulihkan perangkat di menu Pengaturan.</div>' : '') +
      '<form id="loginForm" class="login-form">' +
      '<div class="field mb">' +
      '<label class="field" for="lgUser"><span>Nama Pengguna</span>' +
      '<div class="input-wrap"><span class="input-icon">👤</span><input type="text" id="lgUser" placeholder="Masukkan nama pengguna" autocomplete="username" required></div></label>' +
      '</div>' +
      '<div class="field mb">' +
      '<label class="field" for="lgPass"><span>Kata Sandi</span>' +
      '<div class="input-wrap pass-wrap"><span class="input-icon">🔑</span><input type="password" id="lgPass" placeholder="Masukkan kata sandi" autocomplete="current-password" required>' +
      '<button type="button" class="btn-toggle-pass" id="btnTogglePass" title="Lihat/Sembunyikan kata sandi" aria-label="Lihat kata sandi">👁</button></div></label>' +
      '</div>' +
      '<button class="btn primary block big login-submit-btn" type="submit"><span>Masuk ke Sistem</span> <span>→</span></button>' +
      '</form>' +
      '<div class="login-footer">' +
      '<div class="device-pill">ID Browser: <code>' + esc(token) + '</code>' + (devCheck.device ? ' · <span class="badge ok">' + esc(devCheck.device.id) + '</span>' : '') + '</div>' +
      '<p class="small muted mt" style="margin-top:10px;line-height:1.4">🔒 Sesi terenkripsi & berakhir otomatis setelah ' + state.settings.sessionMinutes + ' menit tanpa aktivitas. Foto bukti verifikasi langsung diunggah ke server (MB-05).</p>' +
      '</div>' +
      '</div></div>';
  }
  function bindLogin() {
    var form = document.getElementById('loginForm');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var uname = document.getElementById('lgUser').value.trim().toLowerCase();
        var pass = document.getElementById('lgPass').value;
        login(uname, pass, false);
      });
    }
    var toggleBtn = document.getElementById('btnTogglePass');
    if (toggleBtn) {
      toggleBtn.addEventListener('click', function () {
        var p = document.getElementById('lgPass');
        if (!p) return;
        if (p.type === 'password') {
          p.type = 'text';
          toggleBtn.textContent = '🙈';
          toggleBtn.title = 'Sembunyikan kata sandi';
        } else {
          p.type = 'password';
          toggleBtn.textContent = '👁';
          toggleBtn.title = 'Tampilkan kata sandi';
        }
      });
    }
  }

  // ------------------------------------------------------------------ UI-02 Beranda
  function srTasksForRole() {
    return state.srs.filter(function (s) {
      if (canAct('sr', 'release') && !canAct('sr', 'marketing') && !canAct('sr', 'sample')) return s.status === 'Diminta';
      if (canAct('sr', 'sample') && !canAct('sr', 'marketing') && !canAct('sr', 'release')) return s.status === 'Label dikeluarkan' || s.status === 'Diterima sample' || s.status === 'Sample selesai';
      if (canAct('sr', 'marketing') && !canAct('sr', 'release') && !canAct('sr', 'sample')) return s.status === 'Lulus periksa' || s.decision === 'TAHAN';
      return s.status !== 'Terkirim';
    });
  }

  function quickSrActionBtn(s) {
    if (canAct('sr', 'release') && s.status === 'Diminta') {
      return '<button class="btn sm primary" data-act="srRelease" data-arg="' + esc(s.id) + '">Keluarkan Label</button>';
    }
    if (canAct('sr', 'sample') && s.status === 'Label dikeluarkan') {
      return '<button class="btn sm primary" data-act="srReceive" data-arg="' + esc(s.id) + '">Terima Kantong</button>';
    }
    if (canAct('sr', 'sample') && s.status === 'Diterima sample') {
      return '<button class="btn sm primary" data-act="srAdvance" data-arg="' + esc(s.id) + '">Selesai Dijahit</button>';
    }
    if ((canAct('sr', 'sample') || canAct('final', 'act')) && s.status === 'Sample selesai') {
      return '<button class="btn sm ok" data-act="srToFinal" data-arg="' + esc(s.id) + '">📷 Periksa Akhir</button>';
    }
    if (canAct('sr', 'marketing') && s.status === 'Lulus periksa') {
      return '<button class="btn sm ok" data-act="srDecide" data-arg="' + esc(s.id) + '|LULUS">📦 Kirim RWBILL</button>';
    }
    return '';
  }

  function viewHome() {
    var tasks = srTasksForRole();
    var pendingRcv = state.receipts.filter(function (x) { return x.decision === 'MENUNGGU MARKETING' || x.decision === 'TAHAN'; });
    var donePosCount = state.pos.filter(function (p) {
      return (state.receipts || []).some(function (r) { return r.poNumber === p.poNumber && r.decision === 'TERIMA'; });
    }).length;
    var waitingFinalCount = state.srs.filter(function (s) { return s.status === 'Sample selesai' || s.status === 'Diterima sample'; }).length;
    var shippedSrCount = state.srs.filter(function (s) { return s.status === 'Terkirim'; }).length;

    var actions = '';
    if (can('scan')) actions += '<button class="btn primary big block" data-act="go" data-arg="scan">▣ Scan label (penerimaan gudang)</button>';
    if (can('final')) actions += '<button class="btn ok big block" data-act="go" data-arg="final">✓ Pemeriksaan akhir sample (' + waitingFinalCount + ')</button>';
    if (canAct('sr', 'marketing')) actions += '<button class="btn primary big block" data-act="newSr">+ Buat Sample Request</button>';
    if (canAct('po', 'upload')) actions += '<button class="btn primary big block" data-act="poUpload">⇪ Unggah Excel dan PDF Layout Approval</button>';
    if (can('production')) actions += '<button class="btn big block" data-act="go" data-arg="production">🏭 Produksi &amp; Issuing Label (' + (state.productionOrders || []).filter(function (p) { return p.status === 'Berjalan'; }).length + ')</button>';
    if (can('qc')) actions += '<button class="btn ok big block" data-act="go" data-arg="qc">🔍 Monitoring QC Produksi</button>';
    if (can('reports')) actions += '<button class="btn big block" data-act="go" data-arg="reports">⎙ Buka Laporan &amp; Ekspor CSV</button>';
    if (!actions) actions = '<p class="small muted">Tidak ada tombol aksi cepat yang diaktifkan untuk peran Anda di Matriks Hak Akses.</p>';

    var pendingRpls = pendingReplacementsForRole();
    var rplAlertHtml = pendingRpls.length ?
      '<div class="card mt" style="border-color:#f59e0b;background:#fffbeb">' +
      '<div class="row between mb" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">↻ Antrean Penggantian Label Sample (' + pendingRpls.length + ')</h2><span class="badge warn">Butuh Tindakan</span></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Tiket &amp; SR</th><th>Label &amp; Qty</th><th>Alasan Cacat</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' +
      pendingRpls.map(function (r) {
        var srObj = findSr(r.srId);
        return '<tr><td><strong>' + esc(r.id) + '</strong><div class="small muted">' + esc(r.srId) + (srObj ? ' · ' + esc(srObj.style) + ' (' + esc(srObj.color) + ' · ' + esc(srObj.size) + ')' : '') + '</div></td>' +
          '<td><strong>' + r.qtyReplace + ' pcs</strong><div class="small muted">' + esc((r.labels || []).join(', ')) + '</div></td>' +
          '<td class="small">' + esc(r.reason) + (r.defectPhotoPath ? ' · <a href="/' + esc(r.defectPhotoPath) + '" target="_blank">Lihat Foto</a>' : '') + '</td>' +
          '<td><span class="badge ' + (r.status === 'Diminta' ? 'warn' : 'info') + '">' + esc(r.status) + '</span></td>' +
          '<td><div class="row" style="gap:4px;flex-wrap:wrap">' +
          (canAct('sr', 'release') && r.status === 'Diminta' ? '<button class="btn sm primary" data-act="srIssueRpl" data-arg="' + esc(r.id) + '">Verifikasi &amp; Keluarkan</button>' : '') +
          (canAct('sr', 'sample') && r.status === 'Dikeluarkan Gudang' ? '<button class="btn sm ok" data-act="srReceiveRpl" data-arg="' + esc(r.id) + '">✓ Konfirmasi Terima</button>' : '') +
          '<button class="btn sm" data-act="openSr" data-arg="' + esc(r.srId) + '">Buka SR</button></div></td></tr>';
      }).join('') + '</tbody></table></div></div>' : '';

    return '<div class="grid g2">' +
      '<div class="card"><h2>Tindakan utama</h2><div class="grid">' + actions + '</div></div>' +
      '<div class="card"><h2>Ringkasan Operasional Live</h2><div class="grid g2" style="gap:10px">' +
      kpi(donePosCount + '/' + state.pos.length, 'VPO Diterima Gudang') +
      kpi(tasks.length, 'Tugas Sample Request') +
      kpi(waitingFinalCount, 'Menunggu Kamera Sample') +
      kpi(shippedSrCount + (pendingRcv.length ? ' (' + pendingRcv.length + ' Tahan)' : ''), 'Sample Terkirim ke Buyer') + '</div></div></div>' +
      rplAlertHtml +
      '<div class="card mt"><div class="row between" style="gap:8px;flex-wrap:wrap"><h2>Daftar Tugas Aktif (' + tasks.length + ')</h2>' + (can('sr') ? '<button class="btn sm" data-act="go" data-arg="sr">Semua Sample Request →</button>' : '') + '</div>' +
      (tasks.length ? '<div class="table-wrap"><table><thead><tr><th>ID &amp; Tahap</th><th>Buyer</th><th>Style / Warna / Ukuran</th><th>Status</th><th>Tindakan Cepat</th></tr></thead><tbody>' +
        tasks.map(function (s) {
          var qBtn = quickSrActionBtn(s);
          return '<tr><td><strong>' + esc(s.id) + '</strong><div class="small muted">' + esc(s.sampleType ? s.sampleType.replace(/\s*\(.+\)/, '') : 'PP Sample') + ' · R' + (s.submissionRound || 1) + '</div></td><td>' + esc(s.buyer) + '</td><td><strong>' + esc(s.style) + '</strong> · ' + esc(s.color) + ' · ' + esc(s.size) + ' (' + s.qty + ' pcs)</td><td>' +
            statusBadge(s.status) + (s.decision ? ' ' + decisionBadge(s.decision) : '') + '</td><td><div class="row" style="gap:6px;flex-wrap:wrap">' + qBtn + (can('sr') ? '<button class="btn sm" data-act="openSr" data-arg="' + esc(s.id) + '">Detail</button>' : '') + '</div></td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted">Tidak ada tugas Sample Request yang menunggu peran Anda saat ini.</p>') +
      '</div>' +
      '<div class="mt">' + viewDashboard() + '</div>' +
      fourPoints();
  }
  function kpi(v, l) { return '<div class="kpi"><div class="val">' + v + '</div><div class="lbl">' + esc(l) + '</div></div>'; }
  function fourPoints() {
    var pts = [
      ['1. Penerimaan', 'Supplier → gudang accessories', 'Sampling AQL, UPC, warna, boks campuran'],
      ['2. Pengeluaran', 'Gudang → marketing', 'Label sesuai Sample Request, kantong berkode'],
      ['3. Penerimaan sample', 'Marketing → bagian sample', 'Checklist isi kantong'],
      ['4. Pemeriksaan akhir', 'Bagian sample → marketing → buyer', '100% per potong sebelum kirim']
    ];
    return '<div class="card mt"><h2>Empat titik pemeriksaan</h2><div class="grid g4">' + pts.map(function (p) {
      return '<div><strong>' + p[0] + '</strong><div class="small muted">' + p[1] + '</div><div class="small">' + p[2] + '</div></div>';
    }).join('') + '</div></div>';
  }

  // ------------------------------------------------------------------ UI-03 Scan dan hasil
  function defaultScanInputMode() {
    if (state.scan && state.scan.inputMode) return state.scan.inputMode;
    try { return window.matchMedia('(min-width: 901px)').matches ? 'scanner' : 'camera'; } catch (e) { return 'camera'; }
  }

  function newScanSession(poNumber) {
    var keepMode = defaultScanInputMode();
    state.scan = {
      poNumber: poNumber, box: 1, targetColor: '', plId: '',
      inputMode: keepMode,
      boxScans: {}, results: [], counted: {},
      lastCode: null, lastAt: 0, started: now()
    };
  }

  function itemCountKey(item, fallbackColor) {
    var col = (item && item.color) || fallbackColor || '';
    return col ? (col + ' :: ' + item.size) : String(item.size || '');
  }

  function getCountedQty(sc, item, po) {
    var k = itemCountKey(item, po.color);
    if (sc.counted[k] !== undefined) return sc.counted[k];
    return sc.counted[item.size];
  }

  function packingListsForPo(po) {
    if (Array.isArray(po.packingLists) && po.packingLists.length) return po.packingLists;
    return (state.packingLists || []).filter(function (pl) { return pl.poNumber === po.poNumber; });
  }

  function findExpectedPlQty(activePl, item, poColor) {
    if (!activePl || !Array.isArray(activePl.items) || !activePl.items.length) return item.qty;
    var ic = String(item.color || poColor || '').trim().toUpperCase();
    var isz = String(item.size || '').trim().toUpperCase();
    var matched = activePl.items.filter(function (pi) {
      var pc = String(pi.color || '').trim().toUpperCase();
      var ps = String(pi.size || '').trim().toUpperCase();
      return ps === isz && (!ic || !pc || pc === ic);
    });
    if (!matched.length && isz === 'ALL') return activePl.items.reduce(function (a, b) { return a + Number(b.qty || 0); }, 0);
    if (!matched.length) return item.qty;
    return matched.reduce(function (a, b) { return a + Number(b.qty || 0); }, 0);
  }

  function formatClaimUi(receivedDate, claimWindowDays) {
    var info = R.calcClaimStatus(receivedDate, claimWindowDays);
    if (!info) {
      return { deadline: '-', tone: 'info', label: 'Belum dihitung' };
    }
    var tone = info.expired ? 'ng' : (info.urgent ? 'warn' : 'ok');
    var label = info.expired
      ? ('Lewat ' + Math.abs(info.remainingDays) + ' hr (Tenggat ' + info.deadlineDate + ')')
      : ('Sisa ' + info.remainingDays + ' hr (s/d ' + info.deadlineDate + ')');
    return { deadline: info.deadlineDate, tone: tone, label: label, info: info };
  }

  function viewScan() {
    if (!state.pos.length) {
      return '<div class="card"><p class="muted">Belum ada data PO / VPO aktif di sistem. Silakan daftarkan terlebih dahulu pada menu <strong>PO dan Revisi (UI-06)</strong>.</p></div>';
    }
    if (!state.scan || !findPo(state.scan.poNumber)) newScanSession(state.pos[0].poNumber);
    var sc = state.scan;
    var po = findPo(sc.poNumber);
    // Gabungkan hasil scan atomik dari server untuk PO ini (Multi-User Gudang pada Style/PO sama)
    var srvScans = (state.warehouseScans || []).filter(function (w) { return w.poNumber === po.poNumber; });
    if (state.backendOnline && srvScans.length) {
      sc.results = srvScans.slice();
      sc.boxScans = {};
      srvScans.forEach(function (w) {
        if (w.ok && w.upc) {
          sc.boxScans[w.box] = sc.boxScans[w.box] || [];
          if (sc.boxScans[w.box].indexOf(w.upc) === -1) sc.boxScans[w.box].push(w.upc);
        }
      });
    }
    var activeOfficers = [];
    sc.results.forEach(function (r) { if (r.officer && activeOfficers.indexOf(r.officer) === -1) activeOfficers.push(r.officer); });
    var isBarcode = R.isBarcodeLabelType(po.labelType, po.hasBarcode, po.buyer);
    var distinctColors = [];
    (po.items || []).forEach(function (it) {
      var c = (it.color || po.color || '').trim();
      if (c && distinctColors.indexOf(c) === -1) distinctColors.push(c);
    });
    var pls = packingListsForPo(po);
    var activePl = pls.filter(function (pl) { return pl.id === sc.plId; })[0] || null;
    var claimWindow = po.claimWindowDays || 5;
    var claimInfo = formatClaimUi(activePl ? activePl.receivedDate : today(), claimWindow);

    var filteredItems = (po.items || []).filter(function (i) {
      if (!sc.targetColor) return true;
      return String(i.color || po.color || '').trim().toUpperCase() === String(sc.targetColor).trim().toUpperCase();
    });

    function latestReceiptForPo(poNum) {
      return (state.receipts || []).filter(function (r) { return r.poNumber === poNum; })[0] || null;
    }
    var poReceipts = (state.receipts || []).filter(function (r) { return r.poNumber === po.poNumber; });
    var acceptedReceipt = poReceipts.filter(function (r) { return r.decision === 'TERIMA'; })[0] || null;
    var latestReceipt = poReceipts[0] || null;
    var isConfirmedDone = !!acceptedReceipt && sc.results.length === 0 && Object.keys(sc.counted || {}).length === 0;
    var totalPos = state.pos.length;
    var donePosCount = state.pos.filter(function (p) {
      return (state.receipts || []).some(function (r) { return r.poNumber === p.poNumber && r.decision === 'TERIMA'; });
    }).length;

    var last = sc.results[0];
    var passed = sc.results.filter(function (r) { return r.ok; }).map(function (r) { return r.upc || r.key || r.size; });
    var cov = isBarcode
      ? R.sizeCoverage(po, sc.results.filter(function (r) { return r.ok; }).map(function (r) { return r.upc; }), sc.targetColor)
      : (function () {
          var checkedSizes = {};
          sc.results.filter(function (r) { return r.ok && r.item; }).forEach(function (r) {
            checkedSizes[(r.item.color || '') + '::' + r.item.size] = (checkedSizes[(r.item.color || '') + '::' + r.item.size] || 0) + 1;
          });
          var list = filteredItems.map(function (i) {
            var cKey = (i.color || po.color || '') + '::' + i.size;
            return { size: i.size, color: i.color || po.color, scanned: checkedSizes[cKey] || 0 };
          });
          return { list: list, complete: list.length > 0 && list.every(function (x) { return x.scanned > 0; }) };
        })();

    var qtyChecks = filteredItems.map(function (i) {
      var expQty = findExpectedPlQty(activePl, i, po.color);
      return R.qtyWithinTolerance(expQty, getCountedQty(sc, i, po), state.settings.qtyTolerancePct);
    });
    var qtyOk = qtyChecks.indexOf(false) !== -1 ? false : (qtyChecks.indexOf(null) !== -1 ? null : true);
    var sug = R.suggestDecision(sc.results, cov.complete, qtyOk);
    var hasCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    var canScanAct = canAct('scan', 'act');
    var devCheck = R.checkDeviceAccess(state.devices, getDeviceToken(), role());
    var claimTone = claimInfo.tone;

    return (!canScanAct ? '<div class="notice warn mb"><strong>Mode Lihat Saja:</strong> Sesuai Matriks Hak Akses, peran Anda hanya memiliki izin melihat layar ini tanpa melakukan scan/pencatatan.</div>' : '') +
      (devCheck.revoked ? '<div class="notice ng mb"><strong>Perangkat Dicabut (MB-06):</strong> ' + esc(devCheck.reason) + ' Pemindaian dari perangkat ini diblokir.</div>' : '') +
      '<div class="card mb"><div class="form-row-responsive" style="gap:10px">' +
      '<label class="field" style="flex:2;min-width:220px"><span>VPO / PO (revisi aktif otomatis, M-06 · <strong>' + donePosCount + '/' + totalPos + ' VPO sudah TERIMA</strong>)</span><select id="scPo">' +
      state.pos.map(function (p) {
        var lr = latestReceiptForPo(p.poNumber);
        var stPrefix = lr
          ? (lr.decision === 'TERIMA' ? '✓ TERIMA · ' : (lr.decision === 'MENUNGGU MARKETING' ? '⏳ MENUNGGU · ' : ('⚠ ' + lr.decision + ' · ')))
          : '○ Belum periksa · ';
        return '<option value="' + esc(p.poNumber) + '"' + (p.poNumber === sc.poNumber ? ' selected' : '') + '>' +
          stPrefix + (p.jobCode ? '[' + esc(p.jobCode) + '] ' : '') + esc(p.vpoNumber || p.poNumber) + ' · ' + esc(p.buyer) + ' · ' + esc(p.style) + ' (' + esc(p.labelType) + ' · ' + esc(p.activeRevision) + ')</option>';
      }).join('') +
      '</select></label>' +
      (distinctColors.length > 1 ? '<label class="field" style="flex:1;min-width:150px"><span>Filter Warna (V-04)</span><select id="scTargetColor"><option value="">Semua Warna (' + distinctColors.length + ')</option>' +
        distinctColors.map(function (c) { return '<option value="' + esc(c) + '"' + (sc.targetColor === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') + '</select></label>' : '') +
      (pls.length ? '<label class="field" style="flex:1;min-width:170px"><span>Acuan Qty (Surat Jalan)</span><select id="scPl"><option value="">Acuan Order PO</option>' +
        pls.map(function (pl) { return '<option value="' + esc(pl.id) + '"' + (sc.plId === pl.id ? ' selected' : '') + '>SJ ' + esc(pl.dnNumber || pl.plNumber || pl.id) + ' (' + esc(pl.receivedDate) + ')</option>'; }).join('') + '</select></label>' : '') +
      '<label class="field" style="width:155px"><span>Boks / roll</span><div class="box-stepper"><input type="number" id="scBox" min="1" value="' + sc.box + '"><button class="btn sm" type="button" data-act="nextBox" title="Pindah ke boks berikutnya saat ganti ukuran"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '>+1</button></div></label>' +
      '</div>' +
      '<div class="row mt" style="gap:6px;flex-wrap:wrap">' +
      (acceptedReceipt ? '<span class="badge ok">✓ Sudah Diterima Gudang (' + esc(acceptedReceipt.id) + ' · ' + esc(acceptedReceipt.date) + ')</span>' : (latestReceipt ? decisionBadge(latestReceipt.decision) : '<span class="badge warn">Belum Diterima Gudang</span>')) +
      (po.jobCode ? '<span class="badge info">Job: ' + esc(po.jobCode) + '</span>' : '') +
      (po.buyerPo ? '<span class="badge">Buyer PO: ' + esc(po.buyerPo) + '</span>' : '') +
      (po.wave ? '<span class="badge">' + esc(po.wave) + '</span>' : '') +
      '<span class="badge ' + (isBarcode ? 'ok' : 'info') + '">' + (isBarcode ? 'Mode Scan Barcode (UPC / GTIN-14)' : 'Mode Visual Non-Barcode + Foto') + '</span>' +
      '<span class="badge">Supplier: ' + esc(po.supplier) + '</span>' +
      '<span class="badge ' + claimTone + '" title="Batas waktu klaim ke supplier jika barang cacat/kurang">Batas Klaim (' + claimWindow + ' hr): ' + esc(claimInfo.label) + '</span>' +
      '<span class="small muted">AQL: ' + aqlFor(po.buyer) + '</span>' +
      '</div></div>' +

      '<div class="scan-layout">' +
      '<div>' +
      (isBarcode ?
        (function () {
          var mode = sc.inputMode || defaultScanInputMode();
          var switcher = '<div class="mode-switch mb" role="tablist" aria-label="Pilih alat scan gudang">' +
            '<button type="button" class="mode-btn' + (mode === 'scanner' ? ' active' : '') + '" data-act="scanMode" data-arg="scanner">🔫 Barcode Scanner (USB / Bluetooth)</button>' +
            '<button type="button" class="mode-btn' + (mode === 'camera' ? ' active' : '') + '" data-act="scanMode" data-arg="camera">📷 Kamera (Live / Foto)</button>' +
            '</div>';
          var mainPanel = mode === 'scanner'
            ? '<div class="scanner-ready-box">' +
                '<div class="scanner-ready-icon">🔫</div>' +
                '<div class="scanner-ready-body">' +
                  '<div class="scanner-ready-title">Mode Barcode Scanner Genggam Aktif <span class="badge ok">Siap Tembak</span></div>' +
                  '<p class="small muted" style="margin:4px 0 0">Arahkan alat scanner USB / Bluetooth ke barcode lalu tekan pelatuk. Sistem otomatis menangkap angka UPC/GTIN-14 meski kursor tidak di kotak input. Jika ganti ukuran, klik <strong>+1</strong> pada Boks / roll.</p>' +
                '</div>' +
              '</div>'
            : '<div class="camera" id="camBox"><div class="placeholder">' +
                (hasCamera
                  ? 'Kamera belum aktif.<br><button class="btn primary mt" data-act="startCam"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '>Aktifkan kamera</button>'
                  : 'Live kamera butuh HTTPS/localhost.<br>Gunakan kamera jepret HP di bawah (jalan di HTTP LAN):<br><label class="btn primary mt" style="display:inline-flex;cursor:pointer' + (!canScanAct || devCheck.revoked ? ';opacity:.5;pointer-events:none' : '') + '">📷 Foto &amp; Scan Barcode<input type="file" id="scPhotoScan" accept="image/*" capture="environment" style="display:none"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '></label>') +
                '</div><div class="frame" id="camFrame"></div><div class="status-pill" id="camStatus">Arahkan label ke dalam bingkai</div>' +
                '<div class="watermark">' + esc(state.user.name) + '<br>' + esc(today()) + '</div></div>';
          var formCard = '<div class="card mt"><form id="scForm" class="form-row-responsive">' +
            '<input type="text" id="scCode" inputmode="numeric" placeholder="' + (mode === 'scanner' ? 'Siap tembak scanner barcode / ketik UPC-A (12) atau GTIN-14 (14)...' : 'Ketik / tembak UPC-A (12 digit) atau GTIN-14 (14 digit)') + '" style="flex:1" autocomplete="off"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '>' +
            '<button class="btn primary" type="submit"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '>Periksa</button>' +
            (mode === 'camera' && hasCamera ? '<button class="btn" type="button" data-act="stopCam">Matikan kamera</button>' : '') +
            (mode === 'camera' ? '<label class="btn" style="cursor:pointer;justify-content:center' + (!canScanAct || devCheck.revoked ? ';opacity:.5;pointer-events:none' : '') + '">📷 Scan dari Foto<input type="file" id="scPhotoScanAlt" accept="image/*" capture="environment" style="display:none"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '></label>' : '') +
            '</form>' +
            '<div class="small muted mt" style="margin-top:6px">' +
            (mode === 'scanner'
              ? 'Mendukung scanner USB / Bluetooth (HID) + input manual. Jeda anti-dobel 0,6 detik agar tembak beruntun cepat. Ingin pakai kamera? Klik tab <strong>📷 Kamera</strong> di atas.'
              : 'Mendukung kamera live, jepret foto HP (HTTP LAN), maupun tembakan barcode scanner USB/Bluetooth.') +
            '</div></div>';
          return switcher + mainPanel + formCard;
        })()
      :
        '<div class="visual-check-card">' +
        '<div class="row between mb"><h3 style="margin:0">Inspeksi Visual Non-Barcode (M-15)</h3><span class="badge info">Tanpa Scan Barcode</span></div>' +
        '<p class="small muted">Label jenis <strong>' + esc(po.labelType) + '</strong> tidak memakai barcode scan. Cocokkan isi fisik terhadap PDF Proof lalu unggah foto bukti.</p>' +
        '<form id="visForm" class="grid mt">' +
        '<div class="grid g2">' +
        '<label class="field"><span>Warna di Label</span><select id="visColor" required>' +
        (distinctColors.length ? distinctColors : [po.color || '-']).map(function (c) { return '<option value="' + esc(c) + '">' + esc(c) + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>Ukuran yang Diperiksa</span><select id="visSize" required>' +
        filteredItems.map(function (it) { return '<option value="' + esc(it.size) + '">' + esc(it.size) + (it.color ? ' (' + esc(it.color) + ')' : '') + '</option>'; }).join('') +
        '</select></label>' +
        '</div>' +
        '<label class="visual-check-item"><input type="checkbox" id="visBuyerLogo" checked><span>1. Nama / Logo Buyer sesuai Proof (<strong>' + esc(po.buyer) + '</strong>)</span></label>' +
        '<label class="visual-check-item"><input type="checkbox" id="visStyle" checked><span>2. Style / Artikel sesuai PO (<strong>' + esc(po.style) + '</strong>)</span></label>' +
        '<label class="visual-check-item"><input type="checkbox" id="visColorSize" checked><span>3. Tulisan Warna & Ukuran terbaca jelas (tidak salah cetak/pudar)</span></label>' +
        '<label class="visual-check-item"><input type="checkbox" id="visCareText" checked><span>4. Teks Instruksi Cuci / Komposisi Bahan & Asal Negara sesuai PDF Approval</span></label>' +
        '<label class="visual-check-item"><input type="checkbox" id="visUpcText"><span>5. (Khusus Carter\'s Care Label) Angka teks UPC pada label sesuai Sheet / PDF</span></label>' +
        '<label class="field mt"><span>Foto Bukti Fisik Label (Langsung ke server, MB-05)</span><input type="file" id="visPhotoFile" accept="image/*" capture="environment">' +
        '<span class="small muted" style="font-weight:400">Otomatis dikompres pintar ke maks <strong>1920 px</strong> (WebP/JPEG 85%) agar teks tetap tajam saat di-zoom namun hemat memori server.</span></label>' +
        '<label class="small row mt" style="gap:6px"><input type="checkbox" id="visKeepHd"><span>Kirim resolusi asli (HD penuh tanpa kompresi) — khusus kasus NG / bukti klaim supplier</span></label>' +
        '<div class="row mt"><button class="btn primary" type="submit"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '>✓ Catat Hasil Verifikasi Visual</button></div>' +
        '</form></div>'
      ) +
      '</div>' +

      '<div>' +
      (last ? (function () {
        var v07Fail = !last.ok && (last.checks || []).some(function (c) { return c.id === 'V-07' && !c.ok; });
        return '<div class="result-banner ' + (last.ok ? 'ok' : 'ng') + '">' + (last.ok ? 'OK' : 'NG') + '<small>' + esc(last.upc || 'VISUAL') + ' · boks #' + last.box + (last.item ? ' · ' + esc((last.item.color ? last.item.color + ' · ' : '') + 'ukuran ' + last.item.size) : '') + '</small></div>' +
          (v07Fail && canScanAct && !devCheck.revoked ? '<div class="notice warn mt" style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap"><span class="small">Pindah ukuran / boks lain?</span><button class="btn sm primary" type="button" data-act="nextBox">Pindah ke Boks #' + (sc.box + 1) + ' →</button></div>' : '') +
          '<ul class="checks">' + last.checks.map(function (c) {
            return '<li class="' + (c.ok ? 'ok' : 'ng') + '"><span class="mark">' + (c.ok ? '✔' : '✖') + '</span><span class="id">' + c.id + '</span><span>' + esc(c.msg) + '</span></li>';
          }).join('') + '</ul>';
      })()
        : (isConfirmedDone
          ? '<div class="result-banner ok">✓ SELESAI DITERIMA<small>' + esc(acceptedReceipt.id) + ' · ' + esc(acceptedReceipt.date) + ' · ' + acceptedReceipt.samples + ' sampel lulus (0 gagal) · Petugas: ' + esc(acceptedReceipt.officer) + '</small></div>'
          : '<div class="result-banner idle">Belum ada sampel diperiksa</div>')) +

      '<div class="card mt"><div class="row between"><h3>Rekap per ukuran & warna (V-09)</h3>' +
      (cov.complete
        ? '<span class="badge ok">Semua item diperiksa</span>'
        : (isConfirmedDone ? '<span class="badge ok">✓ Selesai diterima (' + esc(acceptedReceipt.id) + ')</span>' : '<span class="badge warn">Belum lengkap</span>')) + '</div>' +
      '<div class="size-grid">' + cov.list.map(function (s) {
        var cellDone = s.scanned > 0 || isConfirmedDone;
        var cellTxt = s.scanned > 0 ? (s.scanned + ' sampel') : (isConfirmedDone ? '✓ Diterima' : '0 sampel');
        return '<div class="size-cell' + (cellDone ? ' done' : '') + '">' +
          (s.color ? '<div class="small muted" style="font-size:10px">' + esc(s.color) + '</div>' : '') +
          '<strong>' + esc(s.size) + '</strong><span class="small">' + cellTxt + '</span></div>';
      }).join('') + '</div></div>' +

      '<div class="card mt"><div class="row between mb" style="gap:8px;flex-wrap:wrap"><h3 style="margin:0">Jumlah hasil hitung/timbang (V-10, toleransi ' + state.settings.qtyTolerancePct + '%)' + (activePl ? ' · Acuan SJ ' + esc(activePl.dnNumber || activePl.plNumber || activePl.id) : '') + '</h3>' +
      (canScanAct && !devCheck.revoked ? '<button class="btn sm" type="button" data-act="fillAllCounted">✓ Isi Sesuai ' + (activePl ? 'Qty SJ' : 'Order PO') + '</button>' : '') + '</div>' +
      '<div class="table-wrap"><table><thead><tr>' + (distinctColors.length > 1 ? '<th>Warna</th>' : '') + '<th>Ukuran</th><th>' + (activePl ? 'Qty SJ' : 'Order PO') + '</th><th>Hasil hitung</th><th></th></tr></thead><tbody>' +
      filteredItems.map(function (i, idx) {
        var q = qtyChecks[idx];
        var expQty = findExpectedPlQty(activePl, i, po.color);
        var ck = itemCountKey(i, po.color);
        var curVal = getCountedQty(sc, i, po);
        return '<tr>' +
          (distinctColors.length > 1 ? '<td class="small">' + esc(i.color || po.color) + '</td>' : '') +
          '<td><strong>' + esc(i.size) + '</strong></td><td>' + Number(expQty || 0).toLocaleString('id-ID') + '</td>' +
          '<td><input type="number" min="0" data-count="' + esc(ck) + '" value="' + esc(curVal === undefined ? '' : curVal) + '" placeholder="' + (isConfirmedDone ? esc(String(expQty || '')) : '') + '" style="max-width:110px"' + (!canScanAct || devCheck.revoked ? ' disabled' : '') + '></td><td>' +
          (q === null ? (isConfirmedDone ? '<span class="badge ok">✓ Diterima</span>' : '') : q ? '<span class="badge ok">OK</span>' : '<span class="badge ng">Selisih</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +

      '<div class="card mt"><h3>Saran keputusan (D-02)</h3>' +
      '<div class="row between"><div>' +
      (isConfirmedDone
        ? '<span class="badge ok">TERIMA · SELESAI</span> <span class="small">Sudah dikonfirmasi TERIMA pada ' + esc(acceptedReceipt.id) + ' (' + esc(acceptedReceipt.date) + ') oleh ' + esc(acceptedReceipt.officer) + '. Siap lanjut ke Sample Request. (Scan lagi jika ada kedatangan gelombang susulan.)</span>'
        : ((sug.status === 'BELUM' ? '<span class="badge">BELUM SELESAI</span>' : decisionBadge(sug.status)) + ' <span class="small">' + esc(sug.reason) + '</span>')) +
      '</div></div>' +
      '<div class="row mt" style="gap:6px">' +
      '<button class="btn ok" data-act="finishReceipt" ' + (sug.status === 'TERIMA' && canScanAct && !devCheck.revoked ? '' : 'disabled') + '>Konfirmasi TERIMA</button>' +
      '<button class="btn warn" data-act="proposeReceipt" ' + ((sug.status === 'TAHAN' || sug.status === 'TOLAK') && canScanAct && !devCheck.revoked ? '' : 'disabled') + '>Kirim usulan ' + (sug.status === 'TOLAK' ? 'TOLAK' : 'TAHAN') + ' ke marketing</button>' +
      '<button class="btn" data-act="resetScan"' + (!canScanAct ? ' disabled' : '') + '>Mulai ulang</button></div>' +
      '<p class="small muted">TERIMA dikonfirmasi petugas gudang. TAHAN dan TOLAK diputuskan marketing (D-03). Jika selisih/cacat, ajukan klaim sebelum <strong>' + esc(claimInfo.deadline) + '</strong> (' + claimWindow + ' hari).</p></div>' +
      '</div></div>' +

      (poReceipts.length ?
        '<div class="card mt"><div class="row between"><h3>Riwayat penerimaan gudang untuk ' + esc(po.vpoNumber || po.poNumber) + ' (' + poReceipts.length + ')</h3><span class="badge ok">' + donePosCount + '/' + totalPos + ' VPO selesai TERIMA</span></div>' +
        '<div class="table-wrap"><table class="wide-table"><thead><tr><th>ID</th><th>Tanggal</th><th>Revisi</th><th>Petugas</th><th>Sampel / Gagal</th><th>Keputusan</th><th>Catatan</th></tr></thead><tbody>' +
        poReceipts.map(function (r) {
          return '<tr><td><strong>' + esc(r.id) + '</strong></td><td>' + esc(r.date) + '</td><td>' + esc(r.revision || 'R1') + '</td><td>' + esc(r.officer) + '</td><td>' + r.samples + ' / ' + r.failed + '</td><td>' + decisionBadge(r.decision) + '</td><td class="small">' + esc(r.note || '-') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>'
      : '') +

      '<div class="card mt"><div class="row between mb" style="gap:6px;flex-wrap:wrap"><h3 style="margin:0">Riwayat sampel sesi ini (' + sc.results.length + ')</h3>' +
      (activeOfficers.length ? '<span class="badge info">👥 Multi-User Gudang: ' + esc(activeOfficers.join(', ')) + '</span>' : '') + '</div>' +
      (sc.results.length ? '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Waktu</th><th>Petugas</th><th>Boks</th><th>Kode / Mode</th><th>Warna · Ukuran</th><th>Hasil</th><th>Alasan</th></tr></thead><tbody>' +
        sc.results.map(function (r) {
          var fail = r.checks.filter(function (c) { return !c.ok; })[0];
          return '<tr><td>' + String(r.at || '').slice(11) + '</td><td class="small"><strong>' + esc(r.officer || (state.user ? state.user.name : '-')) + '</strong></td><td>#' + r.box + '</td><td><code>' + esc(r.upc || 'VISUAL') + '</code></td><td>' + esc(r.item ? ((r.item.color ? r.item.color + ' · ' : '') + r.item.size) : '-') + '</td><td>' + (r.ok ? '<span class="badge ok">OK</span>' : '<span class="badge ng">NG</span>') + '</td><td class="small">' + esc(fail ? fail.id + ': ' + fail.msg : (r.note || '-')) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted small">Belum ada.</p>') + '</div>';
  }

  function aqlFor(buyer) {
    var a = state.settings.aql.filter(function (x) { return x.buyer === buyer; })[0];
    return a ? esc(a.level) + ', AQL ' + esc(a.aql) : '-';
  }

  function generateEvidenceDataUrl(poNumber, box, upc, ok) {
    try {
      var c = document.createElement('canvas');
      c.width = 280;
      c.height = 120;
      var ctx = c.getContext('2d');
      ctx.fillStyle = ok ? '#f0fdf4' : '#fef2f2';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.strokeStyle = ok ? '#15803d' : '#b91c1c';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, 4, c.width - 8, c.height - 8);
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 14px monospace';
      ctx.fillText('PO ' + poNumber + ' · BOKS #' + box, 14, 28);
      ctx.font = 'bold 16px monospace';
      ctx.fillText('UPC: ' + upc, 14, 54);
      ctx.fillStyle = ok ? '#15803d' : '#b91c1c';
      ctx.font = 'bold 14px sans-serif';
      ctx.fillText('HASIL: ' + (ok ? 'OK (SESUAI)' : 'NG (GAGAL)'), 14, 80);
      ctx.fillStyle = '#64748b';
      ctx.font = '11px monospace';
      ctx.fillText(now() + ' · ' + (state.user ? state.user.username : ''), 14, 102);
      return c.toDataURL('image/png');
    } catch (e) {
      return null;
    }
  }

  function sendEvidencePayload(evidencePayload, label) {
    if (state.backendOnline && typeof fetch === 'function' && navigator.onLine) {
      fetch('/api/scan/evidence', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(evidencePayload)
      }).catch(function () {
        addToOutbox('evidence', '/api/scan/evidence', evidencePayload, label);
      });
    } else {
      addToOutbox('evidence', '/api/scan/evidence', evidencePayload, label);
    }
  }

  function processScan(code, source) {
    if (!canAct('scan', 'act')) { toast('Peran Anda hanya memiliki izin Lihat Saja pada layar ini'); return; }
    var devCheck = R.checkDeviceAccess(state.devices, getDeviceToken(), role());
    if (!devCheck.scanAllowed) { toast(devCheck.reason); beep(false); return; }
    var sc = state.scan;
    if (!sc) return;
    var upc = R.normalizeBarcode(code);
    if (!upc) return;
    // F-02: cegah pembacaan ganda label yang sama (2,5 detik utk kamera live; 0,6 detik utk barcode scanner genggam/manual).
    var dupWindowMs = (source === 'scanner' || source === 'manual') ? 600 : 2500;
    if (upc === sc.lastCode && Date.now() - sc.lastAt < dupWindowMs) { toast('Label sama terbaca ulang, diabaikan (F-02)'); return; }
    sc.lastCode = upc;
    sc.lastAt = Date.now();
    var po = findPo(sc.poNumber);
    var boxScans = sc.boxScans[sc.box] || [];
    var res = R.verifySample(upc, {
      po: po,
      master: state.master || D.MASTER,
      boxScans: boxScans,
      targetColor: sc.targetColor || undefined
    });
    res.box = sc.box;
    res.at = now();
    res.source = source || 'manual';
    res.officer = state.user ? state.user.name : 'Petugas Gudang';
    if (res.ok) {
      sc.boxScans[sc.box] = boxScans.concat(boxScans.indexOf(upc) === -1 ? [upc] : []);
    }
    sc.results.unshift(res);
    beep(res.ok);

    // Simpan atomik ke server agar multi-user Gudang pada PO/Style sama langsung sinkron
    if (state.backendOnline) {
      postAtomicJson('/api/warehouse/scan', {
        poNumber: sc.poNumber,
        boxNo: sc.box,
        targetColor: sc.targetColor || '',
        plId: sc.plId || '',
        upc: upc,
        mode: 'BARCODE',
        ok: res.ok,
        checks: res.checks,
        item: res.item || null,
        officerName: res.officer
      }, function () { render(); });
    }

    // MB-05 & R-01: Kirim bukti tangkapan sampel langsung ke server (tidak ke galeri ponsel).
    var imgUrl = generateEvidenceDataUrl(sc.poNumber, sc.box, upc, res.ok);
    sendEvidencePayload({
      poNumber: sc.poNumber,
      box: sc.box,
      upc: upc,
      userName: state.user ? state.user.name : 'Sistem',
      dataUrl: imgUrl
    }, 'Foto Bukti UPC ' + upc);

    render();
  }

  function processVisualInspection(data) {
    if (!canAct('scan', 'act')) { toast('Peran Anda hanya memiliki izin Lihat Saja pada layar ini'); return; }
    var devCheck = R.checkDeviceAccess(state.devices, getDeviceToken(), role());
    if (!devCheck.scanAllowed) { toast(devCheck.reason); beep(false); return; }
    var sc = state.scan;
    if (!sc) return;
    var po = findPo(sc.poNumber);
    var res = R.verifyVisualLabel({
      buyerLogoOk: data.buyerLogo,
      styleOk: data.styleOk,
      colorSizeOk: data.colorSizeOk,
      careTextOk: data.careOk,
      upcTextOk: data.upcTextOk,
      requireUpcText: !!data.upcTextOk,
      selectedSize: data.size,
      selectedColor: data.color,
      hasPhoto: true
    }, { po: po });
    res.upc = 'VISUAL';
    res.box = sc.box;
    res.at = now();
    res.source = 'visual';
    res.officer = state.user ? state.user.name : 'Petugas Gudang';
    res.note = data.fileName ? ('Foto: ' + data.fileName + (data.sizeNote ? ' (' + data.sizeNote + ')' : '')) : 'Pemeriksaan visual non-barcode';
    sc.results.unshift(res);
    beep(res.ok);

    if (state.backendOnline) {
      postAtomicJson('/api/warehouse/scan', {
        poNumber: sc.poNumber,
        boxNo: sc.box,
        targetColor: data.color || '',
        plId: sc.plId || '',
        upc: 'VISUAL-' + (data.size || 'ALL'),
        mode: 'VISUAL',
        ok: res.ok,
        checks: res.checks,
        item: res.item || { color: data.color, size: data.size },
        officerName: res.officer
      }, function () { render(); });
    }

    var imgUrl = data.photoDataUrl || generateEvidenceDataUrl(sc.poNumber, sc.box, 'VIS-' + (data.size || 'ALL'), res.ok);
    sendEvidencePayload({
      poNumber: sc.poNumber,
      box: sc.box,
      upc: 'VISUAL-' + (data.size || 'ALL'),
      userName: state.user ? state.user.name : 'Sistem',
      dataUrl: imgUrl
    }, 'Foto Visual ' + po.poNumber + ' ' + (data.size || ''));
    render();
  }

  function formatKb(bytes) {
    return bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  }

  function compressEvidenceImage(file, opts) {
    var cfg = opts || {};
    var maxDim = cfg.maxDim || 1920;
    var quality = cfg.quality || 0.85;
    var skipBelow = cfg.skipBelowBytes || 400 * 1024;
    var readRaw = function () {
      return new Promise(function (resolve) {
        var rdr = new FileReader();
        rdr.onload = function () {
          resolve({ dataUrl: rdr.result, compressed: false, sizeNote: formatKb(file.size) + (cfg.keepOriginal ? ' · HD Asli' : '') });
        };
        rdr.onerror = function () { resolve({ dataUrl: null, compressed: false, sizeNote: '' }); };
        rdr.readAsDataURL(file);
      });
    };

    if (cfg.keepOriginal || !file || file.size <= skipBelow || !/^image\//i.test(file.type || 'image/')) {
      return readRaw();
    }

    return new Promise(function (resolve) {
      var objUrl = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(objUrl);
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) { readRaw().then(resolve); return; }
          var scale = Math.min(1, maxDim / Math.max(w, h));
          var tw = Math.max(1, Math.round(w * scale));
          var th = Math.max(1, Math.round(h * scale));
          var c = document.createElement('canvas');
          c.width = tw;
          c.height = th;
          var ctx = c.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, tw, th);
          var outUrl = c.toDataURL('image/webp', quality);
          if (outUrl.indexOf('data:image/webp') !== 0) {
            outUrl = c.toDataURL('image/jpeg', quality);
          }
          var comma = outUrl.indexOf(',');
          var outBytes = comma !== -1 ? Math.round((outUrl.length - comma - 1) * 0.75) : file.size;
          if (outBytes >= file.size) {
            readRaw().then(resolve);
            return;
          }
          resolve({
            dataUrl: outUrl,
            compressed: true,
            sizeNote: formatKb(file.size) + ' → ' + formatKb(outBytes) + ' · ' + tw + '×' + th
          });
        } catch (err) {
          readRaw().then(resolve);
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(objUrl);
        readRaw().then(resolve);
      };
      img.src = objUrl;
    });
  }

  function decodeBarcodeFromImage(img, cb) {
    if ('BarcodeDetector' in window) {
      try {
        var bd = new window.BarcodeDetector({ formats: ['upc_a', 'ean_13', 'upc_e', 'itf', 'code_128', 'qr_code'] });
        bd.detect(img).then(function (codes) {
          if (codes && codes.length && codes[0].rawValue) return cb(codes[0].rawValue);
          var jsRes = window.BarcodeDecoder ? window.BarcodeDecoder.detectFromImage(img) : [];
          cb(jsRes.length ? jsRes[0].rawValue : null);
        }).catch(function () {
          var jsRes = window.BarcodeDecoder ? window.BarcodeDecoder.detectFromImage(img) : [];
          cb(jsRes.length ? jsRes[0].rawValue : null);
        });
        return;
      } catch (e) {}
    }
    var res = window.BarcodeDecoder ? window.BarcodeDecoder.detectFromImage(img) : [];
    cb(res.length ? res[0].rawValue : null);
  }

  // Penangkap otomatis barcode scanner genggam (USB/Bluetooth HID) khusus halaman Gudang (UI-02)
  // Mendukung scanner dengan akhiran Enter, Tab, maupun TANPA akhiran Enter (default Zebra DS4608)
  var hidScanState = { buf: '', firstTs: 0, lastTs: 0, idleTimer: null, bound: false };
  function flushGlobalHidScanner() {
    clearTimeout(hidScanState.idleTimer);
    hidScanState.idleTimer = null;
    var code = hidScanState.buf.trim();
    var spanMs = hidScanState.lastTs - hidScanState.firstTs;
    hidScanState.buf = '';
    hidScanState.firstTs = 0;
    if (code.length >= 8 && spanMs < 700) {
      var codeEl = document.getElementById('scCode');
      if (codeEl) codeEl.value = '';
      processScan(code, 'scanner');
    }
  }
  function ensureGlobalHidScanner() {
    if (hidScanState.bound) return;
    hidScanState.bound = true;
    document.addEventListener('keydown', function (e) {
      if (state.view !== 'scan' || !state.user || !state.scan) return;
      if (document.querySelector('.modal-bg')) return;
      var active = document.activeElement;
      if (active && active.id === 'scCode') return; // ditangani langsung oleh listener #scCode
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT')) return;
      var po = findPo(state.scan.poNumber);
      if (!po || !R.isBarcodeLabelType(po.labelType, po.hasBarcode, po.buyer)) return;

      var nowTs = Date.now();
      if (nowTs - hidScanState.lastTs > 110) {
        hidScanState.buf = '';
        hidScanState.firstTs = nowTs;
      }
      if (!hidScanState.firstTs) hidScanState.firstTs = nowTs;
      hidScanState.lastTs = nowTs;

      if (e.key === 'Enter' || e.key === 'Tab') {
        if (hidScanState.buf.trim().length >= 8) {
          e.preventDefault();
          flushGlobalHidScanner();
        } else {
          hidScanState.buf = '';
        }
        return;
      }
      if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        hidScanState.buf += e.key;
        clearTimeout(hidScanState.idleTimer);
        // Auto-submit bila scanner tidak mengirim akhiran Enter (setelah jeda sunyi 180ms)
        if (hidScanState.buf.length >= 11) {
          hidScanState.idleTimer = setTimeout(flushGlobalHidScanner, 180);
        }
      }
    });
  }

  function bindScan() {
    ensureGlobalHidScanner();
    var sc = state.scan;
    var sel = document.getElementById('scPo');
    if (!sc || !sel) return;
    sel.addEventListener('change', function () {
      if (sc.results.length && !confirm('Ganti PO / VPO akan menghapus hasil sesi ini. Lanjutkan?')) { sel.value = sc.poNumber; return; }
      newScanSession(sel.value);
      render();
    });
    var colorSel = document.getElementById('scTargetColor');
    if (colorSel) colorSel.addEventListener('change', function () { sc.targetColor = colorSel.value; render(); });
    var plSel = document.getElementById('scPl');
    if (plSel) plSel.addEventListener('change', function () { sc.plId = plSel.value; render(); });
    var boxIn = document.getElementById('scBox');
    if (boxIn) boxIn.addEventListener('change', function (e) {
      sc.box = Math.max(1, parseInt(e.target.value, 10) || 1);
    });
    var scForm = document.getElementById('scForm');
    var scCodeEl = document.getElementById('scCode');
    var boxBurst = { firstTs: 0, lastTs: 0, timer: null };
    if (scForm) scForm.addEventListener('submit', function (e) {
      e.preventDefault();
      clearTimeout(boxBurst.timer);
      boxBurst.firstTs = 0;
      var v = scCodeEl ? scCodeEl.value : '';
      if (scCodeEl) scCodeEl.value = '';
      var src = (sc.inputMode || defaultScanInputMode()) === 'scanner' ? 'scanner' : 'manual';
      processScan(v, src);
    });
    if (scCodeEl) {
      scCodeEl.addEventListener('keydown', function (e) {
        if (e.key === 'Tab' && scCodeEl.value.trim().length >= 8) {
          e.preventDefault();
          clearTimeout(boxBurst.timer);
          boxBurst.firstTs = 0;
          var tv = scCodeEl.value;
          scCodeEl.value = '';
          processScan(tv, 'scanner');
        }
      });
      scCodeEl.addEventListener('input', function () {
        var raw = scCodeEl.value.trim();
        var nowTs = Date.now();
        if (!raw) {
          clearTimeout(boxBurst.timer);
          boxBurst.firstTs = 0;
          return;
        }
        if (!boxBurst.firstTs || (nowTs - boxBurst.lastTs) > 200) {
          boxBurst.firstTs = nowTs;
        }
        boxBurst.lastTs = nowTs;
        clearTimeout(boxBurst.timer);
        // Jika angka diketik sangat cepat oleh barcode scanner (<= 650ms total, >= 11 digit) tanpa akhiran Enter, otomatis proses setelah 180ms sunyi
        var digits = raw.replace(/\D/g, '');
        if (digits.length >= 11 && (nowTs - boxBurst.firstTs) <= 650) {
          boxBurst.timer = setTimeout(function () {
            var cur = scCodeEl.value.trim();
            if (!cur) return;
            scCodeEl.value = '';
            boxBurst.firstTs = 0;
            processScan(cur, 'scanner');
          }, 180);
        }
      });
    }

    function handlePhotoBarcodeInput(inp) {
      if (!inp) return;
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0];
        inp.value = '';
        if (!file) return;
        toast('Membaca barcode dari foto…');
        var objUrl = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          URL.revokeObjectURL(objUrl);
          decodeBarcodeFromImage(img, function (code) {
            if (code) {
              var codeEl = document.getElementById('scCode');
              if (codeEl) codeEl.value = code;
              processScan(code, 'kamera-foto');
            } else {
              beep(false);
              toast('Barcode belum terbaca di foto. Dekatkan 1 label agar garis barcode jelas & tidak buram.');
            }
          });
        };
        img.onerror = function () {
          URL.revokeObjectURL(objUrl);
          toast('Gagal memuat foto dari kamera.');
        };
        img.src = objUrl;
      });
    }
    handlePhotoBarcodeInput(document.getElementById('scPhotoScan'));
    handlePhotoBarcodeInput(document.getElementById('scPhotoScanAlt'));
    var visForm = document.getElementById('visForm');
    if (visForm) visForm.addEventListener('submit', function (e) {
      e.preventDefault();
      var fileInput = document.getElementById('visPhotoFile');
      var file = fileInput && fileInput.files ? fileInput.files[0] : null;
      var keepHdEl = document.getElementById('visKeepHd');
      var payload = {
        color: document.getElementById('visColor').value,
        size: document.getElementById('visSize').value,
        buyerLogo: document.getElementById('visBuyerLogo').checked,
        styleOk: document.getElementById('visStyle').checked,
        colorSizeOk: document.getElementById('visColorSize').checked,
        careOk: document.getElementById('visCareText').checked,
        upcTextOk: document.getElementById('visUpcText').checked,
        fileName: file ? file.name : ''
      };
      if (file) {
        compressEvidenceImage(file, { keepOriginal: !!(keepHdEl && keepHdEl.checked) }).then(function (imgRes) {
          payload.photoDataUrl = imgRes.dataUrl;
          payload.sizeNote = imgRes.sizeNote;
          processVisualInspection(payload);
        });
      } else {
        processVisualInspection(payload);
      }
    });
    app.querySelectorAll('[data-count]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        sc.counted[inp.getAttribute('data-count')] = inp.value === '' ? undefined : Number(inp.value);
        render();
      });
    });
    var codeInput = document.getElementById('scCode');
    if (codeInput && ((sc.inputMode || defaultScanInputMode()) === 'scanner' || window.matchMedia('(min-width: 901px)').matches)) {
      codeInput.focus();
    }
    if (camera.stream && (sc.inputMode || defaultScanInputMode()) === 'camera') attachCamera();
  }

  function nextReceiptId() {
    var maxNum = 1021;
    (state.receipts || []).forEach(function (r) {
      var m = /(\d+)$/.exec(String(r.id || ''));
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return 'RCV-' + (maxNum + 1);
  }

  function finishReceipt(decision) {
    var sc = state.scan;
    var po = findPo(sc.poNumber);
    var pls = packingListsForPo(po);
    var activePl = pls.filter(function (pl) { return pl.id === sc.plId; })[0] || null;
    var claimWindow = po.claimWindowDays || 5;
    var claimInfo = formatClaimUi(activePl ? activePl.receivedDate : today(), claimWindow);
    var id = nextReceiptId();
    var failed = sc.results.filter(function (r) { return !r.ok; }).length;
    state.receipts.unshift({
      id: id, poNumber: po.poNumber, vpoNumber: po.vpoNumber || po.poNumber, jobCode: po.jobCode || '',
      plNumber: activePl ? (activePl.dnNumber || activePl.plNumber || activePl.id) : '', supplier: po.supplier, style: po.style, date: today(),
      claimWindowDays: claimWindow, claimDeadline: claimInfo.deadline,
      decision: decision, officer: state.user.name, samples: sc.results.length, failed: failed,
      revision: po.activeRevision, heldSince: decision === 'MENUNGGU MARKETING' ? today() : null,
      proposal: decision === 'MENUNGGU MARKETING' ? R.suggestDecision(sc.results, true, null).status : null
    });
    logAudit(decision === 'TERIMA' ? 'Menyelesaikan penerimaan (TERIMA)' : 'Mengusulkan keputusan ke marketing', id + ' / PO ' + po.poNumber);
    toast(decision === 'TERIMA' ? 'Penerimaan ' + id + ' selesai (TERIMA). Laporan dibuat.' : 'Usulan dikirim ke marketing (' + id + ')');
    if (state.backendOnline) {
      postAtomicJson('/api/warehouse/scan-clear', { poNumber: po.poNumber, byUser: state.user ? state.user.name : 'Gudang' }, function () {
        newScanSession(po.poNumber);
        render();
      });
      return;
    }
    newScanSession(po.poNumber);
    render();
  }

  // Kamera (F-01, F-04, MB-02). Memakai BarcodeDetector bawaan bila didukung, dan otomatis fallback ke BarcodeDecoder JS lokal (Windows/Firefox/iOS).
  var camera = { stream: null, timer: null, detector: null, useJsFallback: false, decodeCanvas: null, history: [], lastCode: '', lastAt: 0 };

  function startCamera() {
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (stream) {
        camera.stream = stream;
        // Aktifkan autofocus kontinu otomatis pada jarak normal (1x, tanpa paksa zoom)
        try {
          var track = stream.getVideoTracks()[0];
          if (track && track.getCapabilities && track.applyConstraints) {
            var caps = track.getCapabilities();
            var adv = [];
            if (caps.focusMode && caps.focusMode.indexOf('continuous') !== -1) adv.push({ focusMode: 'continuous' });
            if (caps.zoom && caps.zoom.min <= 1 && caps.zoom.max >= 1) adv.push({ zoom: 1 });
            if (adv.length) track.applyConstraints({ advanced: adv }).catch(function () {});
          }
        } catch (e) {}
        camera.detector = null;
        camera.useJsFallback = false;
        if (window.BarcodeDecoder) {
          camera.useJsFallback = true;
          camera.decodeCanvas = document.createElement('canvas');
        }
        if ('BarcodeDetector' in window) {
          try { camera.detector = new window.BarcodeDetector({ formats: ['upc_a', 'ean_13', 'upc_e', 'itf', 'code_128', 'qr_code'] }); } catch (e) { camera.detector = null; }
        }
        attachCamera();
        if (!camera.detector && camera.useJsFallback) {
          toast('Scanner kamera aktif (pembaca lokal UPC/EAN/GTIN-14). Arahkan 1 barcode ke tengah bingkai.');
        } else if (!camera.detector) {
          toast('Browser ini belum mendukung pembacaan barcode otomatis. Gunakan input manual atau scanner genggam.');
        }
      })
      .catch(function (err) { toast('Kamera tidak dapat diakses: ' + err.message); });
  }

  function attachCamera() {
    var box = document.getElementById('camBox');
    if (!box) return;
    var ph = box.querySelector('.placeholder');
    if (ph) ph.remove();
    var video = box.querySelector('video');
    if (!video) {
      video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.muted = true;
      box.insertBefore(video, box.firstChild);
    }
    video.srcObject = camera.stream;
    video.play();
    clearInterval(camera.timer);
    var canvas = document.createElement('canvas');
    camera.timer = setInterval(function () { analyzeFrame(video, canvas); }, 220);
  }

  function handleDetectedCode(code, status, frame) {
    var nowMs = Date.now();
    // Jeda singkat 1,6 detik agar barcode yang sama tidak tercatat ganda saat masih di depan kamera
    if (code && code === camera.lastCode && (nowMs - camera.lastAt) < 1600) {
      frame.classList.add('stable');
      status.textContent = 'Terbaca: ' + code + ' · geser ke label berikutnya';
      return;
    }
    camera.history.push(code);
    if (camera.history.length > 2) camera.history.shift();
    var stable = code && camera.history.length === 2 && camera.history[0] === camera.history[1];
    frame.classList.toggle('stable', !!stable);
    status.textContent = code
      ? (stable ? 'Stabil, membaca ' + code + '…' : 'Barcode terdeteksi (' + code + '), tahan sebentar…')
      : 'Arahkan 1 barcode dekat ke tengah bingkai';
    if (stable) {
      camera.history = [];
      camera.lastCode = code;
      camera.lastAt = nowMs;
      processScan(code, 'kamera');
    }
  }

  function analyzeFrame(video, canvas) {
    if (!video.videoWidth) return;
    var status = document.getElementById('camStatus');
    var frame = document.getElementById('camFrame');
    if (!status) return;
    // F-04: cek gelap dan buram dengan sampel kecil.
    var w = 160, h = Math.round(160 * video.videoHeight / video.videoWidth);
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(video, 0, 0, w, h);
    var px = ctx.getImageData(0, 0, w, h).data;
    var sum = 0, grad = 0, prev = 0;
    for (var i = 0; i < px.length; i += 4) {
      var l = .299 * px[i] + .587 * px[i + 1] + .114 * px[i + 2];
      sum += l;
      if (i % (w * 4) !== 0) grad += Math.abs(l - prev);
      prev = l;
    }
    var n = px.length / 4;
    var bright = sum / n, sharp = grad / n;
    if (bright < 40) { status.textContent = 'Terlalu gelap, tambah cahaya'; frame.classList.remove('stable'); return; }
    if (sharp < 3.5) { status.textContent = 'Gambar buram, tahan lebih stabil'; frame.classList.remove('stable'); return; }
    if (camera.detector) {
      camera.detector.detect(video).then(function (codes) {
        var code = codes.length ? codes[0].rawValue : null;
        // Hybrid fallback: jika BarcodeDetector bawaan HP gagal baca barcode vertikal/miring, langsung coba BarcodeDecoder JS lokal
        if (!code && camera.useJsFallback && window.BarcodeDecoder) {
          try {
            var fb = window.BarcodeDecoder.detectFromVideo(video, camera.decodeCanvas);
            if (fb.length) code = fb[0].rawValue;
          } catch (e) {}
        }
        handleDetectedCode(code, status, frame);
      }).catch(function () {
        if (camera.useJsFallback && window.BarcodeDecoder) {
          try {
            var fb2 = window.BarcodeDecoder.detectFromVideo(video, camera.decodeCanvas);
            handleDetectedCode(fb2.length ? fb2[0].rawValue : null, status, frame);
          } catch (e) {}
        }
      });
      return;
    }
    if (camera.useJsFallback && window.BarcodeDecoder) {
      try {
        var found = window.BarcodeDecoder.detectFromVideo(video, camera.decodeCanvas);
        var jsCode = found.length ? found[0].rawValue : null;
        handleDetectedCode(jsCode, status, frame);
      } catch (e) { /* abaikan frame gagal */ }
      return;
    }
    status.textContent = 'Kamera aktif · baca otomatis tidak didukung';
  }

  function stopCamera() {
    clearInterval(camera.timer);
    if (camera.stream) camera.stream.getTracks().forEach(function (t) { t.stop(); });
    camera.stream = null;
    camera.history = [];
    camera.lastCode = '';
    camera.lastAt = 0;
  }

  // ------------------------------------------------------------------ UI-04 Pemeriksaan akhir sample (WAJIB KAMERA)
  var finalCam = { stream: null, timer: null, detector: null, useJsFallback: false, decodeCanvas: null, history: [], lastCode: '', lastAt: 0 };

  function stopFinalCamera() {
    clearInterval(finalCam.timer);
    if (finalCam.stream) finalCam.stream.getTracks().forEach(function (t) { t.stop(); });
    finalCam.stream = null;
    finalCam.history = [];
    finalCam.lastCode = '';
    finalCam.lastAt = 0;
  }

  function makeThumbDataUrl(srcEl, maxW) {
    try {
      var sw = srcEl.videoWidth || srcEl.naturalWidth || srcEl.width || 0;
      var sh = srcEl.videoHeight || srcEl.naturalHeight || srcEl.height || 0;
      if (!sw || !sh) return null;
      var scale = Math.min(1, (maxW || 360) / Math.max(sw, sh));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * scale));
      c.height = Math.max(1, Math.round(sh * scale));
      c.getContext('2d').drawImage(srcEl, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.78);
    } catch (e) { return null; }
  }

  function captureVideoEvidenceDataUrl(video, maxDim) {
    try {
      var sw = video.videoWidth || 0;
      var sh = video.videoHeight || 0;
      if (!sw || !sh) return null;
      var scale = Math.min(1, (maxDim || 1600) / Math.max(sw, sh));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * scale));
      c.height = Math.max(1, Math.round(sh * scale));
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      var out = c.toDataURL('image/webp', 0.84);
      return out.indexOf('data:image/webp') === 0 ? out : c.toDataURL('image/jpeg', 0.85);
    } catch (e) { return null; }
  }

  function getActiveFinalLabel(sr) {
    if (!sr || !Array.isArray(sr.requiredLabels) || !sr.requiredLabels.length) return '';
    if (state.final && state.final.activeLabel && sr.requiredLabels.indexOf(state.final.activeLabel) !== -1) {
      return state.final.activeLabel;
    }
    var upcMap = upcBySizeFor(sr);
    var check = R.finalCheck({ buyer: sr.buyer, style: sr.style, color: sr.color, size: sr.size, requiredLabels: sr.requiredLabels, upcBySize: upcMap, requireCameraPhoto: true }, (state.final && state.final.scans) || {});
    for (var i = 0; i < check.rows.length; i++) {
      if (!check.rows[i].ok) return check.rows[i].label;
    }
    return sr.requiredLabels[0];
  }

  function recordFinalCameraEvidence(lbl, opts) {
    if (!state.final) return;
    var sr = findSr(state.final.srId);
    if (!sr) return;
    ensureFinalPieceStore(sr);
    var isBarcode = R.isBarcodeLabelType(lbl, undefined, sr.buyer);
    var prev = state.final.scans[lbl] || {};
    var next = {
      mode: isBarcode ? 'BARCODE' : 'VISUAL',
      upc: isBarcode ? (opts.upc !== undefined ? opts.upc : (prev.upc || '')) : '',
      manual: isBarcode ? !!prev.manual : false,
      visualOk: isBarcode ? false : !!prev.visualOk,
      photoOk: true,
      thumbUrl: opts.thumbUrl || prev.thumbUrl || '',
      photoAt: now(),
      sizeNote: opts.sizeNote || prev.sizeNote || '',
      source: opts.source || 'kamera',
      inspectorName: state.user ? state.user.name : 'Petugas Sample'
    };
    state.final.scans[lbl] = next;

    // Simpan atomik per potong ke server (Multi-User Sample: 2+ petugas bisa berbagi Potong #1..#N)
    if (state.backendOnline) {
      postAtomicJson('/api/sr/piece-check', {
        srId: sr.id,
        pieceNo: state.final.piece,
        labelName: lbl,
        mode: next.mode,
        upc: next.upc,
        manual: next.manual,
        visualOk: next.visualOk,
        photoOk: true,
        evidenceDataUrl: opts.evidenceDataUrl || '',
        sizeNote: next.sizeNote,
        source: next.source,
        inspectorName: next.inspectorName
      }, function () { render(); });
    } else if (opts.evidenceDataUrl) {
      sendEvidencePayload({
        poNumber: sr.id + '-P' + state.final.piece,
        box: state.final.piece,
        upc: (isBarcode && next.upc) ? next.upc : ('SAMPLE-' + lbl.replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 14)),
        userName: state.user ? state.user.name : 'Sistem',
        dataUrl: opts.evidenceDataUrl
      }, 'Foto Sample ' + sr.id + ' (' + lbl + ')');
    }

    var check = R.finalCheck({ buyer: sr.buyer, style: sr.style, color: sr.color, size: sr.size, requiredLabels: [lbl], upcBySize: upcBySizeFor(sr), requireCameraPhoto: true }, state.final.scans);
    beep(check.pass || (!isBarcode && next.photoOk));

    // Jika label ini sudah lulus, otomatis geser target kamera ke label berikutnya yang belum lulus
    if (check.pass) {
      var fullCheck = R.finalCheck({ buyer: sr.buyer, style: sr.style, color: sr.color, size: sr.size, requiredLabels: sr.requiredLabels, upcBySize: upcBySizeFor(sr), requireCameraPhoto: true }, state.final.scans);
      for (var i = 0; i < fullCheck.rows.length; i++) {
        if (!fullCheck.rows[i].ok) { state.final.activeLabel = fullCheck.rows[i].label; break; }
      }
    }
    render();
  }

  function startFinalCamera() {
    if (!canAct('final', 'act')) { toast('Mode Lihat Saja: tidak dapat mengaktifkan kamera pemeriksaan'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (stream) {
        finalCam.stream = stream;
        try {
          var track = stream.getVideoTracks()[0];
          if (track && track.getCapabilities && track.applyConstraints) {
            var caps = track.getCapabilities();
            var adv = [];
            if (caps.focusMode && caps.focusMode.indexOf('continuous') !== -1) adv.push({ focusMode: 'continuous' });
            if (caps.zoom && caps.zoom.min <= 1 && caps.zoom.max >= 1) adv.push({ zoom: 1 });
            if (adv.length) track.applyConstraints({ advanced: adv }).catch(function () {});
          }
        } catch (e) {}
        finalCam.detector = null;
        finalCam.useJsFallback = false;
        if (window.BarcodeDecoder) {
          finalCam.useJsFallback = true;
          finalCam.decodeCanvas = document.createElement('canvas');
        }
        if ('BarcodeDetector' in window) {
          try { finalCam.detector = new window.BarcodeDetector({ formats: ['upc_a', 'ean_13', 'upc_e', 'itf', 'code_128', 'qr_code'] }); } catch (e) { finalCam.detector = null; }
        }
        attachFinalCamera();
        render();
      })
      .catch(function (err) { toast('Kamera pemeriksaan sample tidak dapat diakses: ' + err.message); });
  }

  function attachFinalCamera() {
    var box = document.getElementById('finalCamBox');
    if (!box || !finalCam.stream) return;
    var ph = box.querySelector('.placeholder');
    if (ph) ph.remove();
    var video = box.querySelector('video');
    if (!video) {
      video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.muted = true;
      box.insertBefore(video, box.firstChild);
    }
    if (video.srcObject !== finalCam.stream) {
      video.srcObject = finalCam.stream;
      video.play();
    }
    clearInterval(finalCam.timer);
    var work = document.createElement('canvas');
    finalCam.timer = setInterval(function () { analyzeFinalFrame(video, work); }, 260);
  }

  function analyzeFinalFrame(video) {
    if (!video || !video.videoWidth || !state.final) return;
    var sr = findSr(state.final.srId);
    if (!sr) return;
    var status = document.getElementById('finalCamStatus');
    var frame = document.getElementById('finalCamFrame');
    var targetLbl = getActiveFinalLabel(sr);
    var isBarcode = R.isBarcodeLabelType(targetLbl, undefined, sr.buyer);
    if (!isBarcode) {
      if (status) status.textContent = 'Target: ' + targetLbl + ' (Visual) · arahkan ke baju + label lalu tekan Jepret';
      if (frame) frame.classList.remove('stable');
      return;
    }

    var onCode = function (code) {
      var nowMs = Date.now();
      if (code && code === finalCam.lastCode && (nowMs - finalCam.lastAt) < 2000) {
        if (frame) frame.classList.add('stable');
        if (status) status.textContent = 'Terfoto & terbaca: ' + code + ' (' + targetLbl + ')';
        return;
      }
      finalCam.history.push(code);
      if (finalCam.history.length > 2) finalCam.history.shift();
      var stable = code && finalCam.history.length === 2 && finalCam.history[0] === finalCam.history[1];
      if (frame) frame.classList.toggle('stable', !!stable);
      if (status) {
        status.textContent = code
          ? (stable ? 'Menjepret baju + ' + targetLbl + ' (' + code + ')…' : 'Terdeteksi ' + code + ' · tahan sebentar…')
          : 'Target: ' + targetLbl + ' · arahkan kamera ke baju + barcode label';
      }
      if (stable) {
        finalCam.history = [];
        finalCam.lastCode = code;
        finalCam.lastAt = nowMs;
        var evUrl = captureVideoEvidenceDataUrl(video, 1600);
        var thUrl = makeThumbDataUrl(video, 360);
        recordFinalCameraEvidence(targetLbl, {
          upc: code,
          evidenceDataUrl: evUrl,
          thumbUrl: thUrl,
          source: 'kamera-live'
        });
        toast('Kamera menangkap ' + targetLbl + ' (' + code + ') + foto bukti baju');
      }
    };

    if (finalCam.detector) {
      finalCam.detector.detect(video).then(function (codes) {
        var code = codes.length ? codes[0].rawValue : null;
        if (!code && finalCam.useJsFallback && window.BarcodeDecoder) {
          try {
            var fb = window.BarcodeDecoder.detectFromVideo(video, finalCam.decodeCanvas);
            if (fb.length) code = fb[0].rawValue;
          } catch (e) {}
        }
        onCode(code);
      }).catch(function () {
        if (finalCam.useJsFallback && window.BarcodeDecoder) {
          try {
            var fb2 = window.BarcodeDecoder.detectFromVideo(video, finalCam.decodeCanvas);
            onCode(fb2.length ? fb2[0].rawValue : null);
          } catch (e) {}
        }
      });
      return;
    }
    if (finalCam.useJsFallback && window.BarcodeDecoder) {
      try {
        var found = window.BarcodeDecoder.detectFromVideo(video, finalCam.decodeCanvas);
        onCode(found.length ? found[0].rawValue : null);
      } catch (e) {}
    }
  }

  function captureFinalFromLive(lbl) {
    var box = document.getElementById('finalCamBox');
    var video = box ? box.querySelector('video') : null;
    if (!video || !video.videoWidth) {
      toast('Aktifkan kamera pemeriksaan sample terlebih dahulu.');
      return;
    }
    var sr = findSr(state.final.srId);
    if (!sr) return;
    var isBarcode = R.isBarcodeLabelType(lbl, undefined, sr.buyer);
    var evUrl = captureVideoEvidenceDataUrl(video, 1600);
    var thUrl = makeThumbDataUrl(video, 360);
    if (!isBarcode) {
      recordFinalCameraEvidence(lbl, { evidenceDataUrl: evUrl, thumbUrl: thUrl, source: 'kamera-live' });
      toast('Foto baju + ' + lbl + ' tersimpan. Centang checklist visual untuk konfirmasi.');
      return;
    }
    toast('Membaca barcode dari tangkapan kamera…');
    var img = new Image();
    img.onload = function () {
      decodeBarcodeFromImage(img, function (code) {
        recordFinalCameraEvidence(lbl, { upc: code || '', evidenceDataUrl: evUrl, thumbUrl: thUrl, source: 'kamera-live' });
        if (code) {
          toast('Foto baju + barcode ' + lbl + ' terbaca: ' + code);
        } else {
          toast('Foto baju tersimpan, namun barcode belum terbaca. Foto lebih dekat atau centang P-07 jika label kusut.');
        }
      });
    };
    img.src = evUrl;
  }

  function upcBySizeFor(sr) {
    var pos = state.pos.filter(function (p) {
      if (p.style !== sr.style) return false;
      if (p.color === sr.color) return true;
      if (p.color && sr.color && String(p.color).toUpperCase().indexOf(String(sr.color).toUpperCase()) !== -1) return true;
      return (p.items || []).some(function (i) { return String(i.color || '').toUpperCase() === String(sr.color || '').toUpperCase(); });
    });
    var map = {};
    pos.forEach(function (po) {
      (po.items || []).forEach(function (i) {
        if (!i.upc || i.upc === 'NON_BARCODE' || i.upc === 'PENDING_LAYOUT') return;
        var ic = String(i.color || po.color || '').toUpperCase();
        var sc = String(sr.color || '').toUpperCase();
        if (!sc || !ic || ic === sc) {
          if (!map[i.size]) map[i.size] = i.upc;
        }
      });
    });
    return map;
  }

  function ensureFinalPieceStore(sr) {
    if (!state.final) return;
    if (!state.final.scansByPiece || typeof state.final.scansByPiece !== 'object') {
      state.final.scansByPiece = {};
      if (state.final.scans && Object.keys(state.final.scans).length) {
        state.final.scansByPiece[state.final.piece || 1] = state.final.scans;
      }
    }
    // Hydrate dari tabel atomik server sr_piece_checks agar kerja paralel 2+ petugas Sample langsung tampil
    if (sr && Array.isArray(state.srPieceChecks)) {
      state.srPieceChecks.forEach(function (chk) {
        if (chk.srId !== sr.id) return;
        state.final.scansByPiece[chk.pieceNo] = state.final.scansByPiece[chk.pieceNo] || {};
        state.final.scansByPiece[chk.pieceNo][chk.labelName] = {
          mode: chk.mode,
          upc: chk.upc || '',
          manual: !!chk.manual,
          visualOk: !!chk.visualOk,
          photoOk: !!chk.photoOk,
          photoPath: chk.photoPath || '',
          thumbUrl: chk.thumbUrl || (chk.photoPath ? ('/' + chk.photoPath) : ''),
          photoAt: chk.updatedAt || '',
          sizeNote: chk.sizeNote || '',
          source: chk.source || 'kamera',
          inspectorName: chk.inspectorName || ''
        };
      });
    }
    var p = Math.max(1, Math.min(Number(sr && sr.qty) || 1, Number(state.final.piece) || 1));
    state.final.piece = p;
    state.final.scansByPiece[p] = state.final.scansByPiece[p] || {};
    state.final.scans = state.final.scansByPiece[p];
  }

  function finalPieceSummary(sr, upcMap) {
    var totalPieces = Math.max(1, Number(sr && sr.qty) || 1);
    var store = (state.final && state.final.scansByPiece) || {};
    var passedCount = 0;
    var firstUnchecked = null;
    var statusByPiece = {};
    for (var p = 1; p <= totalPieces; p++) {
      var pScans = store[p] || {};
      var pCheck = R.finalCheck({ buyer: sr.buyer, style: sr.style, color: sr.color, size: sr.size, requiredLabels: sr.requiredLabels, upcBySize: upcMap, requireCameraPhoto: true }, pScans);
      var hasAny = Object.keys(pScans).length > 0;
      var inspectors = [];
      Object.keys(pScans).forEach(function (k) {
        var nm = pScans[k] && pScans[k].inspectorName;
        if (nm && inspectors.indexOf(nm) === -1) inspectors.push(nm);
      });
      statusByPiece[p] = { pass: pCheck.pass, hasAny: hasAny, inspector: inspectors[0] || '' };
      if (pCheck.pass) passedCount++;
      else if (firstUnchecked === null) firstUnchecked = p;
    }
    return {
      totalPieces: totalPieces,
      passedCount: passedCount,
      allPass: passedCount === totalPieces,
      firstUnchecked: firstUnchecked,
      statusByPiece: statusByPiece
    };
  }

  function viewFinal() {
    var candidates = state.srs.filter(function (s) { return s.status === 'Sample selesai' || s.status === 'Diterima sample'; });
    if (!state.final || !findSr(state.final.srId)) {
      state.final = candidates.length ? { srId: candidates[0].id, scans: {}, scansByPiece: { 1: {} }, piece: 1, activeLabel: '' } : null;
    }
    if (!state.final) return '<div class="card"><p class="muted">Tidak ada sample yang menunggu pemeriksaan akhir.</p></div>';
    var sr = findSr(state.final.srId);
    ensureFinalPieceStore(sr);
    var upcMap = upcBySizeFor(sr);
    var activeLabel = getActiveFinalLabel(sr);
    state.final.activeLabel = activeLabel;
    var check = R.finalCheck({ buyer: sr.buyer, style: sr.style, color: sr.color, size: sr.size, requiredLabels: sr.requiredLabels, upcBySize: upcMap, requireCameraPhoto: true }, state.final.scans);
    var pieceSum = finalPieceSummary(sr, upcMap);
    var ready = sr.status === 'Sample selesai';
    var canFinalAct = canAct('final', 'act');
    var devCheck = R.checkDeviceAccess(state.devices, getDeviceToken(), role());
    var allowInput = canFinalAct && !devCheck.revoked;
    var hasCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    var piecePills = '';
    for (var pi = 1; pi <= pieceSum.totalPieces; pi++) {
      var pst = pieceSum.statusByPiece[pi];
      var pIcon = pst.pass ? '✓' : (pst.hasAny ? '•' : '○');
      var pCls = 'btn sm' + (pi === state.final.piece ? ' primary' : (pst.pass ? ' ok' : ''));
      var whoTag = pst.inspector ? (' · ' + esc(pst.inspector.split(' ')[0])) : '';
      piecePills += '<button type="button" class="' + pCls + '" data-act="finalSelectPiece" data-arg="' + pi + '">' + pIcon + ' Potong #' + pi + whoTag + '</button>';
    }

    return (!canFinalAct ? '<div class="notice warn mb"><strong>Mode Lihat Saja:</strong> Sesuai Matriks Hak Akses (PRD 17.3), peran Anda hanya dapat melihat status Pemeriksaan Akhir tanpa melakukan scan/keputusan.</div>' : '') +
      (devCheck.revoked ? '<div class="notice ng mb"><strong>Perangkat Dicabut (MB-06):</strong> ' + esc(devCheck.reason) + '</div>' : '') +
      '<div class="notice mb" style="display:flex;align-items:flex-start;gap:10px">' +
      '<span style="font-size:1.25rem;line-height:1">📷</span>' +
      '<div><strong>Wajib Kamera untuk Pemeriksaan Sample:</strong> Scanner genggam / input tanpa kamera dinonaktifkan di layar ini. Setiap hangtag &amp; label wajib difoto langsung menempel di <strong>baju sample</strong> agar kesesuaian fisik baju dan label terekam sebagai bukti ke server (P-02 / MB-05).</div>' +
      '</div>' +
      '<div class="card mb"><div class="form-row-responsive" style="align-items:flex-end">' +
      '<label class="field" style="flex:1"><span>Sample Request</span><select id="fnSr">' +
      candidates.map(function (s) { return '<option value="' + s.id + '"' + (s.id === sr.id ? ' selected' : '') + '>' + s.id + ' · ' + esc(s.buyer) + ' · ' + s.style + ' · ' + esc(s.color) + ' · ' + s.size + ' (' + s.qty + ' pcs · ' + s.status + ')</option>'; }).join('') +
      '</select></label>' +
      '<div class="field"><span>Pilih Potong Baju (' + pieceSum.passedCount + '/' + pieceSum.totalPieces + ' potong lulus)</span><div class="row" style="gap:6px;flex-wrap:wrap">' + piecePills + '</div></div>' +
      '</div><p class="small muted mt" style="margin-top:8px">Sedang memeriksa <strong>Potong #' + state.final.piece + ' dari ' + pieceSum.totalPieces + '</strong>. UPC yang diharapkan untuk <strong>' + esc(sr.color) + ' · ' + esc(sr.size) + '</strong>: <code>' + esc(upcMap[sr.size] || 'tidak ditemukan / non-barcode') + '</code></p>' +
      (!ready ? '<div class="notice warn">Status masih "Diterima sample". Tandai "Sample selesai" di menu Sample Request setelah baju selesai dijahit.</div>' : '') +
      '</div>' +

      (hasCamera ?
        '<div class="card mb">' +
        '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
        '<div><h3 style="margin:0">Kamera Live Pemeriksaan Sample</h3><span class="small muted">Target aktif: <strong>' + esc(activeLabel) + '</strong> · kamera otomatis menjepret foto baju + label saat barcode terbaca</span></div>' +
        '<div class="row" style="gap:6px">' +
        (finalCam.stream
          ? '<button class="btn sm primary" type="button" data-act="finalSnapLive" data-arg="' + esc(activeLabel) + '"' + (!allowInput ? ' disabled' : '') + '>📷 Jepret ' + esc(activeLabel) + '</button>' +
            '<button class="btn sm" type="button" data-act="stopFinalCam">Matikan kamera</button>'
          : '<button class="btn sm primary" type="button" data-act="startFinalCam"' + (!allowInput ? ' disabled' : '') + '>📷 Aktifkan Kamera Sample</button>') +
        '</div></div>' +
        '<div class="camera" id="finalCamBox" style="max-height:320px"><div class="placeholder">' +
        'Kamera sample belum aktif.<br><span class="small">Aktifkan kamera live di atas atau gunakan tombol <strong>📷 Foto Baju + Label</strong> pada masing-masing kartu label di bawah.</span>' +
        '</div><div class="frame" id="finalCamFrame"></div><div class="status-pill" id="finalCamStatus">Target: ' + esc(activeLabel) + ' · arahkan ke baju + label</div>' +
        '<div class="watermark">' + esc(state.user.name) + '<br>' + esc(today()) + '</div></div>' +
        '</div>'
      : '') +

      '<div class="grid g2"><div class="card"><h2>Label wajib BOM · Potong #' + state.final.piece + ' (P-02)</h2>' +
      sr.requiredLabels.map(function (lbl, idx) {
        var s = state.final.scans[lbl] || {};
        var row = check.rows[idx];
        var isBarcode = R.isBarcodeLabelType(lbl, undefined, sr.buyer);
        var isTarget = activeLabel === lbl;
        var hasAttempt = !!(s.photoOk || s.upc || s.visualOk);
        return '<div class="card' + (isTarget ? ' final-target-card' : '') + '" style="margin-bottom:10px">' +
          '<div class="row between" style="gap:6px;flex-wrap:wrap"><strong>' + esc(lbl) + '</strong>' +
          '<div class="row" style="gap:4px">' +
          (hasCamera && !isTarget ? '<button type="button" class="btn sm" data-act="finalSelectTarget" data-arg="' + esc(lbl) + '">Jadikan Target Kamera</button>' : '') +
          (hasCamera && isTarget ? '<span class="badge info">Target Kamera</span>' : '') +
          '<span class="badge ' + (isBarcode ? 'info' : '') + '">' + (isBarcode ? 'Barcode' : 'Visual') + '</span>' +
          (hasAttempt ? (row.ok ? '<span class="badge ok">Sesuai</span>' : '<span class="badge ng">Belum Lulus</span>') : '<span class="badge">Belum</span>') +
          '</div></div>' +

          '<div class="row mt" style="gap:6px;flex-wrap:wrap">' +
          '<label class="btn sm primary" style="cursor:pointer;display:inline-flex;align-items:center;gap:5px' + (!allowInput ? ';opacity:.5;pointer-events:none' : '') + '">' +
          (isBarcode ? '📷 Foto Baju + Scan Barcode' : '📷 Foto Baju + Label') +
          '<input type="file" accept="image/*" capture="environment" data-final-photo="' + esc(lbl) + '" style="display:none"' + (!allowInput ? ' disabled' : '') + '></label>' +
          (finalCam.stream ? '<button type="button" class="btn sm" data-act="finalSnapLive" data-arg="' + esc(lbl) + '"' + (!allowInput ? ' disabled' : '') + '>Jepret dari Live</button>' : '') +
          (s.photoOk ? '<span class="badge ok">✓ Foto Kamera Terlampir</span>' : '<span class="badge warn">Belum ada foto kamera</span>') +
          '</div>' +

          (s.thumbUrl ?
            '<div class="final-photo-preview mt">' +
            '<img src="' + s.thumbUrl + '" loading="lazy" alt="Bukti kamera ' + esc(lbl) + '" class="final-photo-thumb">' +
            '<div class="small muted">Foto baju + ' + esc(lbl) + '<br>' + esc(s.photoAt || '') + (s.upc ? '<br>UPC terbaca: <code>' + esc(s.upc) + '</code>' : '') + '</div>' +
            '</div>'
          : '') +

          (isBarcode ?
            '<label class="small row mt" style="gap:6px"><input type="checkbox" data-final-manual="' + esc(lbl) + '"' + (s.manual ? ' checked' : '') + (!allowInput || !s.photoOk ? ' disabled' : '') + '> ' +
            '<span>Label kusut/terlipat di baju (P-07): konfirmasi angka UPC dari foto kamera' + (!s.photoOk ? ' <em>(ambil foto kamera dulu)</em>' : '') + '</span></label>' +
            (s.photoOk && s.manual ?
              '<form class="form-row-responsive mt" data-final-form="' + esc(lbl) + '">' +
              '<input type="text" inputmode="numeric" placeholder="Ketik angka UPC sesuai foto baju" value="' + esc(s.upc || '') + '" style="flex:1"' + (!allowInput ? ' disabled' : '') + '>' +
              '<button class="btn sm primary" type="submit"' + (!allowInput ? ' disabled' : '') + '>Konfirmasi UPC</button></form>'
            : '')
          :
            '<div class="mt">' +
            '<label class="small row" style="gap:6px"><input type="checkbox" data-final-visual="' + esc(lbl) + '"' + (s.visualOk ? ' checked' : '') + (!allowInput || !s.photoOk ? ' disabled' : '') + '> ' +
            '<span>Tulisan, posisi, komposisi &amp; warna pada baju sesuai Proof PDF' + (!s.photoOk ? ' <em>(ambil foto kamera dulu)</em>' : '') + '</span></label>' +
            '</div>'
          ) +
          '<div class="small ' + (row.ok ? '' : 'muted') + ' mt">' + esc(row.msg) + '</div></div>';
      }).join('') + '</div>' +

      '<div><div class="card"><h2>Hasil Pemeriksaan (P-06)</h2>' +
      '<div class="result-banner ' + (check.pass ? 'ok' : 'ng') + '">' + (check.pass ? 'POTONG #' + state.final.piece + ' LULUS' : 'BELUM LULUS') + '<small>' + check.rows.filter(function (r) { return r.ok; }).length + ' dari ' + check.rows.length + ' label sesuai · Total lulus: ' + pieceSum.passedCount + '/' + pieceSum.totalPieces + ' potong</small></div>' +
      '<p class="small muted mt">Foto bukti baju + hangtag/label dikirim langsung ke server dan tidak disimpan di galeri ponsel (MB-05).</p>' +
      (pieceSum.allPass
        ? '<button class="btn ok big block mt" data-act="finalReady" ' + (ready && allowInput ? '' : 'disabled') + '>✓ Semua ' + pieceSum.totalPieces + ' Potong Lulus · Teruskan ke Marketing</button>'
        : (check.pass && pieceSum.firstUnchecked
          ? '<button class="btn primary big block mt" data-act="finalSelectPiece" data-arg="' + pieceSum.firstUnchecked + '">✓ Potong #' + state.final.piece + ' Lulus · Lanjut ke Potong #' + pieceSum.firstUnchecked + ' →</button>'
          : '<button class="btn ok big block mt" disabled>Selesaikan Potong #' + state.final.piece + ' (' + pieceSum.passedCount + '/' + pieceSum.totalPieces + ' potong lulus)</button>')) +
      '<p class="small muted">Seluruh ' + pieceSum.totalPieces + ' potong sample wajib lulus pemeriksaan kamera (100% per potong) sebelum diteruskan ke Marketing.</p>' +
      (!check.pass && Object.keys(state.final.scans).length && allowInput ? '<button class="btn ng block mt" data-act="finalFail">Catat GAGAL dan kembalikan ke bagian sample</button>' : '') +
      '</div>' +

      ((sr.notes || sr.destination || sr.packMethod || (sr.refDocs && sr.refDocs.length)) ?
        '<div class="card mt" style="background:#f8fafc">' +
        '<h3 style="margin:0 0 8px">📋 Acuan BOM &amp; Instruksi Marketing</h3>' +
        (sr.destination || sr.packMethod ? '<div class="small mb"><strong>Tujuan / Kemas:</strong> ' + esc(sr.destination || '-') + (sr.packMethod ? ' · ' + esc(sr.packMethod) : '') + '</div>' : '') +
        (sr.notes ? '<div class="notice small mb">' + esc(sr.notes) + '</div>' : '') +
        (sr.refDocs && sr.refDocs.length ?
          '<div class="small"><strong>Dokumen Acuan Terlampir:</strong><ul style="margin:4px 0 0;padding-left:18px">' +
          sr.refDocs.map(function (doc) {
            var url = '/' + String(doc.filePath || '').replace(/^\/+/, '');
            return '<li><a href="' + esc(url) + '" target="_blank" rel="noopener"><strong>' + esc(doc.fileName) + '</strong></a> <span class="muted">(' + formatKb(doc.sizeBytes || 0) + ')</span></li>';
          }).join('') + '</ul></div>'
        : '') +
        '</div>'
      : '') +
      '</div></div>';
  }

  function bindFinal() {
    if (!state.final) return;
    var sel = document.getElementById('fnSr');
    if (sel) sel.addEventListener('change', function () { state.final = { srId: sel.value, scans: {}, scansByPiece: { 1: {} }, piece: 1, activeLabel: '' }; render(); });

    app.querySelectorAll('[data-final-photo]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var file = inp.files && inp.files[0];
        inp.value = '';
        if (!file) return;
        if (!canAct('final', 'act')) { toast('Mode Lihat Saja: tidak dapat melakukan pemeriksaan'); return; }
        var lbl = inp.getAttribute('data-final-photo');
        var sr = findSr(state.final.srId);
        if (!sr) return;
        var isBarcode = R.isBarcodeLabelType(lbl, undefined, sr.buyer);
        toast(isBarcode ? 'Memproses foto baju & membaca barcode ' + lbl + '…' : 'Menyimpan foto bukti baju + ' + lbl + '…');
        compressEvidenceImage(file, { maxDim: 1600, quality: 0.85 }).then(function (imgRes) {
          var objUrl = URL.createObjectURL(file);
          var img = new Image();
          img.onload = function () {
            URL.revokeObjectURL(objUrl);
            var thUrl = makeThumbDataUrl(img, 360);
            if (!isBarcode) {
              recordFinalCameraEvidence(lbl, {
                evidenceDataUrl: imgRes.dataUrl,
                thumbUrl: thUrl,
                sizeNote: imgRes.sizeNote,
                source: 'kamera-foto'
              });
              toast('Foto baju + ' + lbl + ' tersimpan. Silakan centang kesesuaian visual.');
              return;
            }
            decodeBarcodeFromImage(img, function (code) {
              recordFinalCameraEvidence(lbl, {
                upc: code || '',
                evidenceDataUrl: imgRes.dataUrl,
                thumbUrl: thUrl,
                sizeNote: imgRes.sizeNote,
                source: 'kamera-foto'
              });
              if (code) {
                toast('Foto baju + barcode ' + lbl + ' terbaca: ' + code);
              } else {
                toast('Foto baju tersimpan, namun barcode belum terbaca. Foto ulang lebih dekat atau centang P-07 jika label kusut.');
              }
            });
          };
          img.onerror = function () {
            URL.revokeObjectURL(objUrl);
            toast('Gagal membaca foto dari kamera.');
          };
          img.src = objUrl;
        });
      });
    });

    app.querySelectorAll('[data-final-form]').forEach(function (f) {
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!canAct('final', 'act')) { toast('Mode Lihat Saja: tidak dapat melakukan pemeriksaan'); return; }
        var lbl = f.getAttribute('data-final-form');
        var prev = state.final.scans[lbl] || {};
        if (!prev.photoOk) { toast('Wajib ambil foto kamera baju + label terlebih dahulu'); return; }
        prev.upc = f.querySelector('input').value.trim();
        prev.manual = true;
        prev.inspectorName = state.user ? state.user.name : 'Petugas Sample';
        state.final.scans[lbl] = prev;
        var sr = findSr(state.final.srId);
        var res = R.finalCheck({ buyer: sr.buyer, size: sr.size, requiredLabels: [lbl], upcBySize: upcBySizeFor(sr), requireCameraPhoto: true }, state.final.scans);
        beep(res.pass);
        if (state.backendOnline) {
          postAtomicJson('/api/sr/piece-check', {
            srId: sr.id, pieceNo: state.final.piece, labelName: lbl,
            mode: 'BARCODE', upc: prev.upc, manual: true, photoOk: true,
            inspectorName: prev.inspectorName
          }, function () { render(); });
        } else render();
      });
    });

    app.querySelectorAll('[data-final-manual]').forEach(function (c) {
      c.addEventListener('change', function () {
        var lbl = c.getAttribute('data-final-manual');
        state.final.scans[lbl] = state.final.scans[lbl] || {};
        if (!state.final.scans[lbl].photoOk) {
          c.checked = false;
          toast('Ambil foto kamera baju + label terlebih dahulu sebelum konfirmasi P-07.');
          return;
        }
        state.final.scans[lbl].manual = c.checked;
        if (state.backendOnline) {
          postAtomicJson('/api/sr/piece-check', {
            srId: state.final.srId, pieceNo: state.final.piece, labelName: lbl,
            mode: 'BARCODE', manual: c.checked, photoOk: true,
            inspectorName: state.user ? state.user.name : 'Petugas Sample'
          }, function () { render(); });
        } else render();
      });
    });

    app.querySelectorAll('[data-final-visual]').forEach(function (c) {
      c.addEventListener('change', function () {
        if (!canAct('final', 'act')) { c.checked = !c.checked; return; }
        var lbl = c.getAttribute('data-final-visual');
        var prev = state.final.scans[lbl] || {};
        if (!prev.photoOk) {
          c.checked = false;
          toast('Ambil foto kamera baju + label terlebih dahulu (MB-05).');
          return;
        }
        prev.mode = 'VISUAL';
        prev.visualOk = c.checked;
        prev.inspectorName = state.user ? state.user.name : 'Petugas Sample';
        state.final.scans[lbl] = prev;
        beep(c.checked);
        if (state.backendOnline) {
          postAtomicJson('/api/sr/piece-check', {
            srId: state.final.srId, pieceNo: state.final.piece, labelName: lbl,
            mode: 'VISUAL', visualOk: c.checked, photoOk: true,
            inspectorName: prev.inspectorName
          }, function () { render(); });
        } else render();
      });
    });

    if (finalCam.stream) attachFinalCamera();
  }

  // ------------------------------------------------------------------ UI-05 Sample Request
  var SAMPLE_TYPES = [
    'Pre-Production (PP Sample)',
    'Development / Proto',
    'Fit / Size Set',
    'Quality Standard (Gold Seal)',
    'Production / Shipment (TOP Sample)'
  ];

  var SIZE_ORDER = ['PRE', 'NB', '3M', '6M', '9M', '12M', '18M', '24M', '2T', '3T', '4T', '5T', 'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '2X', '3X'];

  function sortSizesGarment(list) {
    return list.slice().sort(function (a, b) {
      var ia = SIZE_ORDER.indexOf(String(a || '').toUpperCase());
      var ib = SIZE_ORDER.indexOf(String(b || '').toUpperCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return String(a).localeCompare(String(b));
    });
  }

  function srJobGroups() {
    var map = {};
    var order = [];
    (state.pos || []).forEach(function (p) {
      var key = (p.jobCode || p.poNumber) + '||' + p.buyer + '||' + p.style;
      if (!map[key]) {
        map[key] = {
          key: key,
          jobCode: p.jobCode || '',
          buyer: p.buyer,
          style: p.style,
          wave: p.wave || '',
          pos: []
        };
        order.push(key);
      }
      map[key].pos.push(p);
    });
    return order.map(function (k) {
      var g = map[k];
      var singleColors = [];
      var fallbackColors = [];
      var garmentSizes = [];
      var fallbackSizes = [];
      var articleByPrefix = {};
      var vpoByPrefix = {};
      var receivedByPrefix = {};

      g.pos.forEach(function (po) {
        var pref = inferVpoPrefix(po);
        if (pref) {
          vpoByPrefix[pref] = po;
          var isRec = (state.receipts || []).some(function (r) { return r.poNumber === po.poNumber && r.decision === 'TERIMA'; });
          if (isRec) receivedByPrefix[pref] = true;
        }
        (po.items || []).forEach(function (it) {
          if (pref && it.labelType && /^[A-Z0-9_-]{4,}/i.test(String(it.labelType).trim()) && !/\s/.test(String(it.labelType).trim())) {
            articleByPrefix[pref] = String(it.labelType).trim();
          }
          var rawC = String(it.color || po.color || '').trim();
          if (rawC && rawC !== '-') {
            if (rawC.indexOf('/') === -1) {
              if (singleColors.indexOf(rawC) === -1) singleColors.push(rawC);
            } else {
              rawC.split('/').forEach(function (part) {
                var pc = part.trim();
                if (pc && pc !== '-' && fallbackColors.indexOf(pc) === -1) fallbackColors.push(pc);
              });
            }
          }
          var sz = String(it.size || '').trim();
          if (sz) {
            if (!/^SKU-\d+$/i.test(sz) && sz.toUpperCase() !== 'ALL') {
              if (garmentSizes.indexOf(sz) === -1) garmentSizes.push(sz);
            } else if (fallbackSizes.indexOf(sz) === -1) {
              fallbackSizes.push(sz);
            }
          }
        });
      });

      g.colors = singleColors.length ? singleColors : (fallbackColors.length ? fallbackColors : ['-']);
      g.sizes = garmentSizes.length ? sortSizesGarment(garmentSizes) : (fallbackSizes.length ? fallbackSizes : ['M']);
      g.articleByPrefix = articleByPrefix;
      g.vpoByPrefix = vpoByPrefix;
      g.receivedByPrefix = receivedByPrefix;
      return g;
    });
  }

  function nextSrId() {
    var year = today().slice(0, 4) || '2026';
    var maxNum = 0;
    (state.srs || []).forEach(function (sr) {
      var m = /(\d+)$/.exec(String(sr.id || ''));
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    return 'SR-' + year + '-' + String(maxNum + 1).padStart(4, '0');
  }

  function buyerDestinationOptions(buyer) {
    if (/carter/i.test(buyer || '')) {
      return [
        'US Hanging (WD / WA)',
        'US Replenishment (WDI / WDP / WDT)',
        'US ECOM (WDC / WDN)',
        'Canada Hanging (WC)',
        'Canada ECOM',
        'Mexico (WP / WPE)',
        'Central America (WCE)',
        'Brazil (WBL / WBM)'
      ];
    }
    return [
      'Canada Retail (Loblaw / Joe Fresh)',
      'Canada ECOM',
      'Wave 1 & Wave 2 (Gabungan)'
    ];
  }

  function buyerPackOptions(buyer) {
    if (/carter/i.test(buyer || '')) {
      return [
        'Hanging (10" NB-9M / 12" 12M-24M)',
        'Folded / Bundle (ECOM / DC)',
        'Polybag Individual (Self-Seal)'
      ];
    }
    return [
      'Folded (Lipat standar BOM)',
      'Hanging',
      'Folded + Polybag'
    ];
  }

  function filteredSrs() {
    var sf = state.srFilter || { q: '', status: '' };
    var q = String(sf.q || '').trim().toLowerCase();
    var st = String(sf.status || '');
    return (state.srs || []).filter(function (s) {
      if (st) {
        if (st === 'SAMPLE' && s.status !== 'Label dikeluarkan' && s.status !== 'Diterima sample' && s.status !== 'Sample selesai') return false;
        else if (st === 'REJECTED' && (!s.buyerFeedback || s.buyerFeedback.status !== 'Rejected')) return false;
        else if (st !== 'SAMPLE' && st !== 'REJECTED' && s.status !== st) return false;
      }
      if (!q) return true;
      var hay = [
        s.id, s.jobCode, s.buyer, s.style, s.color, s.size,
        s.sampleType, s.destination, s.bagCode,
        s.shipment && s.shipment.awbNumber,
        s.buyerFeedback && s.buyerFeedback.status
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function srNextStepHint(s) {
    if (s.decision === 'TAHAN') return 'Ditahan Marketing — tinjau catatan alasan lalu putuskan ulang atau eskalasi.';
    if (s.decision === 'TOLAK') return 'Ditolak Marketing — Bagian Sample perlu memperbaiki dan periksa ulang.';
    if (s.status === 'Diminta') return 'Menunggu Petugas Gudang mengeluarkan label sesuai BOM & kode kantong (Titik 2).';
    if (s.status === 'Label dikeluarkan') return 'Menunggu Bagian Sample mengonfirmasi penerimaan isi kantong label (Titik 3).';
    if (s.status === 'Diterima sample') return 'Sample sedang diproses/dijahit — Bagian Sample menandai selesai jika baju siap diperiksa.';
    if (s.status === 'Sample selesai') return 'Menunggu Pemeriksaan Akhir 100% kamera per potong oleh Bagian Sample / QC (Titik 4).';
    if (s.status === 'Lulus periksa') return 'Menunggu Marketing mengunggah bukti kirim RWBILL/AWB dan mengirim ke buyer.';
    if (s.status === 'Terkirim') {
      if (s.buyerFeedback && s.buyerFeedback.status === 'Approved') return 'Sample sudah Approved by Buyer — siap lanjut ke Monitoring Produksi Massal (UI-10).';
      if (s.buyerFeedback && s.buyerFeedback.status === 'Rejected') return 'Sample Rejected by Buyer — Marketing dapat membuat Sample Request Round berikutnya.';
      return 'Sample sudah terkirim ke buyer — menunggu pencatatan Respon Buyer (Approved / Rejected).';
    }
    return '';
  }

  function isSrActionableForMe(s) {
    if (canAct('sr', 'release') && s.status === 'Diminta') return true;
    if (canAct('sr', 'sample') && (s.status === 'Label dikeluarkan' || s.status === 'Diterima sample' || s.status === 'Sample selesai')) return true;
    if (canAct('final', 'act') && s.status === 'Sample selesai') return true;
    if (canAct('sr', 'marketing') && (s.status === 'Lulus periksa' || (s.status === 'Terkirim' && !s.buyerFeedback) || s.decision === 'TAHAN')) return true;
    return false;
  }

  function viewSr() {
    if (!state.srFilter) state.srFilter = { q: '', status: '' };
    var allSrs = state.srs || [];
    var list = filteredSrs();
    var sel = state.selectedSr ? findSr(state.selectedSr) : (list[0] || null);
    if (!sel && list.length) {
      sel = list[0];
      state.selectedSr = sel.id;
    } else if (sel && !state.selectedSr) {
      state.selectedSr = sel.id;
    }
    var permLabel = { view: 'Lihat Saja', release: 'Keluarkan Label', sample: 'Terima & Periksa Sample', marketing: 'Buat & Putuskan', full: 'Semua Aksi' }[rolePerm('sr')] || rolePerm('sr');
    var curSt = state.srFilter.status || '';
    var cntDiminta = allSrs.filter(function (s) { return s.status === 'Diminta'; }).length;
    var cntSample = allSrs.filter(function (s) { return s.status === 'Label dikeluarkan' || s.status === 'Diterima sample' || s.status === 'Sample selesai'; }).length;
    var cntLulus = allSrs.filter(function (s) { return s.status === 'Lulus periksa'; }).length;
    var cntTerkirim = allSrs.filter(function (s) { return s.status === 'Terkirim'; }).length;
    var stTabs = [
      { k: '', l: 'Semua', c: allSrs.length },
      { k: 'Diminta', l: 'Diminta', c: cntDiminta },
      { k: 'SAMPLE', l: 'Di Sample', c: cntSample },
      { k: 'Lulus periksa', l: 'Lulus', c: cntLulus },
      { k: 'Terkirim', l: 'Terkirim', c: cntTerkirim }
    ];

    return '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
        '<div class="row" style="gap:6px;flex-wrap:wrap;align-items:center">' +
          '<span class="badge info">Hak Akses: ' + esc(permLabel) + '</span>' +
          (role() === 'admin' && rolePerm('sr') === 'view' ? '<button type="button" class="btn sm" data-act="go" data-arg="settings" title="Buka Matriks Hak Akses untuk memberi Admin izin penuh jika diperlukan">⚙ Atur Hak Akses</button>' : '') +
        '</div>' +
        (canAct('sr', 'marketing') ? '<button class="btn primary" data-act="newSr">+ Buat Sample Request</button>' : '') +
      '</div>' +
      '<div class="sr-master-detail">' +
        '<div class="card sr-list-panel">' +
          '<div class="row between mb" style="gap:6px;flex-wrap:wrap"><h2 style="margin:0">Daftar Permintaan</h2><span class="badge">' + list.length + ' / ' + allSrs.length + '</span></div>' +
          '<div class="sr-search-wrap mb">' +
            '<span class="po-search-ico">🔍</span>' +
            '<input type="search" id="srSearchQ" placeholder="Cari ID, Job, Style, Warna, Ukuran, AWB…" value="' + esc(state.srFilter.q || '') + '">' +
            (state.srFilter.q ? '<button type="button" class="btn sm po-clear-btn" data-act="srClearSearch" title="Hapus pencarian">✕</button>' : '') +
          '</div>' +
          '<div class="sr-filter-pills mb">' +
            stTabs.map(function (t) {
              return '<button type="button" class="sr-pill' + (curSt === t.k ? ' active' : '') + '" data-act="srFilterStatus" data-arg="' + esc(t.k) + '">' +
                esc(t.l) + ' <span class="sr-pill-cnt">' + t.c + '</span></button>';
            }).join('') +
          '</div>' +
          '<div class="sr-list">' +
          (list.length ? list.map(function (s) {
            var isActive = sel && sel.id === s.id;
            var needAct = isSrActionableForMe(s);
            var activeRpl = (state.srReplacements || []).filter(function (r) { return r.srId === s.id && (r.status === 'Diminta' || r.status === 'Dikeluarkan Gudang'); }).length;
            var fbBadge = s.buyerFeedback
              ? (s.buyerFeedback.status === 'Approved' ? '<span class="badge ok">✓ Approved</span>' : '<span class="badge ng">✖ Rejected</span>')
              : '';
            return '<button type="button" class="sr-item-card' + (isActive ? ' active' : '') + (needAct ? ' actionable' : '') + '" data-act="openSr" data-arg="' + esc(s.id) + '">' +
              '<div class="sr-item-top">' +
                '<span class="sr-item-id">' + esc(s.id) + '</span>' +
                '<span class="sr-item-badges">' + statusBadge(s.status) + (s.decision ? ' ' + decisionBadge(s.decision) : '') + (fbBadge ? ' ' + fbBadge : '') + '</span>' +
              '</div>' +
              '<div class="sr-item-mid">' +
                '<strong>' + esc(s.buyer) + '</strong>' +
                (s.jobCode ? ' · <span class="sr-item-job">' + esc(s.jobCode) + '</span>' : '') +
                ' · <span>' + esc(s.style) + '</span>' +
              '</div>' +
              '<div class="sr-item-bot">' +
                '<span>' + esc(s.color) + ' · <strong>' + esc(s.size) + '</strong> × ' + Number(s.qty || 0) + ' pcs</span>' +
                '<span class="muted">R' + (s.submissionRound || 1) + ' · ' + esc(s.shipDate) + '</span>' +
              '</div>' +
              ((needAct || activeRpl) ? '<div class="sr-item-tags">' +
                (needAct ? '<span class="badge info">⚡ Perlu tindakan Anda</span>' : '') +
                (activeRpl ? '<span class="badge warn">↻ ' + activeRpl + ' penggantian aktif</span>' : '') +
              '</div>' : '') +
            '</button>';
          }).join('') : '<div class="empty-state" style="padding:18px 12px"><p class="small muted" style="margin:0">Tidak ada Sample Request yang cocok dengan filter.</p></div>') +
          '</div>' +
        '</div>' +
        '<div class="card sr-detail-panel" id="srDetailCard">' + (sel ? srDetail(sel) : '<div class="empty-state"><p class="muted">Pilih salah satu Sample Request di sebelah kiri untuk melihat detail dan tindakan.</p></div>') + '</div>' +
      '</div>';
  }

  function bindSr() {
    var sq = document.getElementById('srSearchQ');
    if (sq) {
      sq.addEventListener('input', function () {
        state.srFilter = state.srFilter || { q: '', status: '' };
        state.srFilter.q = sq.value;
        var pos = sq.selectionStart;
        render();
        var nextSq = document.getElementById('srSearchQ');
        if (nextSq) {
          nextSq.focus();
          try { nextSq.setSelectionRange(pos, pos); } catch (e) {}
        }
      });
    }
  }

  function srDetail(s) {
    var idx = R.SR_FLOW.indexOf(s.status);
    var acts = '';
    var sid = esc(s.id);
    if (canAct('sr', 'release') && s.status === 'Diminta') acts += '<button class="btn primary" data-act="srRelease" data-arg="' + sid + '">Keluarkan label (titik 2)</button>';
    if (canAct('sr', 'sample') && s.status === 'Label dikeluarkan') acts += '<button class="btn primary" data-act="srReceive" data-arg="' + sid + '">Konfirmasi terima kantong (titik 3)</button>';
    if (canAct('sr', 'sample') && s.status === 'Diterima sample') acts += '<button class="btn primary" data-act="srAdvance" data-arg="' + sid + '">Tandai sample selesai dijahit</button>';
    if (canAct('sr', 'sample') && (s.status === 'Diterima sample' || s.status === 'Sample selesai')) {
      acts += '<button class="btn warn" data-act="srReqRpl" data-arg="' + sid + '">↻ Minta Label Pengganti (Cacat)</button>';
    }
    if ((canAct('sr', 'sample') || canAct('final', 'act')) && s.status === 'Sample selesai') acts += '<button class="btn ok" data-act="srToFinal" data-arg="' + sid + '">Pemeriksaan akhir (titik 4)</button>';
    if (canAct('sr', 'marketing') && s.status === 'Lulus periksa') {
      acts += '<button class="btn ok" data-act="srDecide" data-arg="' + sid + '|LULUS">LULUS · kirim ke buyer</button>' +
        '<button class="btn warn" data-act="srDecide" data-arg="' + sid + '|TAHAN">TAHAN</button>' +
        '<button class="btn ng" data-act="srDecide" data-arg="' + sid + '|TOLAK">TOLAK</button>';
    }
    if (canAct('sr', 'marketing') && s.status === 'Diminta') acts += '<button class="btn" data-act="srEdit" data-arg="' + sid + '">Ubah permintaan</button>';
    if (canAct('sr', 'marketing') && s.status !== 'Terkirim') acts += '<button class="btn" data-act="srAddRefDoc" data-arg="' + sid + '">+ Lampirkan Acuan BOM</button>';
    if (canAct('sr', 'marketing') && s.status === 'Terkirim') {
      acts += '<button class="btn" data-act="srAddDocs" data-arg="' + sid + '">+ Tambah Dokumen Kirim</button>';
      acts += '<button class="btn primary" data-act="srBuyerFeedback" data-arg="' + sid + '">' + (s.buyerFeedback ? 'Ubah Respon Buyer' : 'Catat Respon Buyer (Approved / Rejected)') + '</button>';
    }
    var esc30 = s.heldSince ? R.escalation(s.heldSince, today(), state.settings.escalationDays) : null;
    var upcMap = upcBySizeFor(s);
    var targetUpc = upcMap[s.size] || '';

    var totalSteps = R.SR_FLOW.length;
    var stepNum = idx >= 0 ? idx + 1 : 1;
    var pct = Math.round((stepNum / totalSteps) * 100);
    var curStateCls = s.decision === 'TOLAK' ? 'ng' : s.decision === 'TAHAN' ? 'warn' : s.status === 'Terkirim' ? 'ok' : 'current';
    var nextHint = srNextStepHint(s);

    return '<div class="sr-det-head">' +
        '<div>' +
          '<h2 style="margin:0">' + esc(s.id) + '</h2>' +
          '<div class="small muted" style="margin-top:2px">' + esc(s.buyer) + (s.jobCode ? ' · Job <strong>' + esc(s.jobCode) + '</strong>' : '') + ' · Style <strong>' + esc(s.style) + '</strong></div>' +
        '</div>' +
        '<div class="row" style="gap:4px;flex-wrap:wrap">' +
          '<span class="badge info">' + esc(s.sampleType || 'PP Sample') + ' · R' + (s.submissionRound || 1) + '</span>' +
          statusBadge(s.status) + (s.decision ? decisionBadge(s.decision) : '') +
        '</div>' +
      '</div>' +
      '<div class="flow-box">' +
        '<div class="row between small mb" style="margin-bottom:6px">' +
          '<span><strong>Tahap ' + stepNum + ' dari ' + totalSteps + ':</strong> ' + esc(s.status) + (s.decision === 'TAHAN' ? ' (Ditahan Marketing)' : s.decision === 'TOLAK' ? ' (Ditolak Marketing)' : '') + '</span>' +
          '<span class="muted"><strong>' + pct + '%</strong> selesai</span>' +
        '</div>' +
        '<div class="flow-bar"><div class="flow-fill ' + curStateCls + '" style="width:' + pct + '%"></div></div>' +
        '<div class="flow">' + R.SR_FLOW.map(function (st, i) {
          var isPast = i < idx || s.status === 'Terkirim';
          var isCur = i === idx && s.status !== 'Terkirim';
          var stepCls = isPast ? 'done' : isCur ? ('current ' + curStateCls) : '';
          var icon = isPast ? '✓' : (isCur && (s.decision === 'TAHAN' || s.decision === 'TOLAK') ? '!' : (i + 1));
          return '<div class="step ' + stepCls + '">' +
            '<div class="step-dot">' + icon + '</div>' +
            '<div class="step-label">' + esc(st) + '</div>' +
          '</div>';
        }).join('') + '</div>' +
      '</div>' +
      '<div class="sr-action-bar' + (acts ? ' has-acts' : '') + '">' +
        '<div class="small" style="line-height:1.45"><strong>📌 Status &amp; Langkah Selanjutnya:</strong> ' + esc(nextHint) + '</div>' +
        (acts
          ? '<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px">' + acts + '</div>'
          : '<div class="small muted" style="margin-top:6px">Tidak ada tombol aksi untuk peran <strong>' + esc(D.ROLES[role()] || role()) + '</strong> pada tahap ini.' +
            (role() === 'admin' && rolePerm('sr') === 'view' ? ' <a href="#" data-act="go" data-arg="settings" style="color:var(--accent);font-weight:600">Aktifkan izin Admin di Matriks Hak Akses →</a>' : '') +
            '</div>') +
      '</div>' +
      '<div class="sr-info-grid">' +
        '<div class="sr-info-box">' +
          '<div class="sr-info-title">Identitas Sample &amp; SKU</div>' +
          '<div class="sr-kv"><span>Buyer / Job</span><strong>' + esc(s.buyer) + (s.jobCode ? ' · <span class="badge info">' + esc(s.jobCode) + '</span>' : '') + (s.season ? ' <span class="small muted">(' + esc(s.season) + ')</span>' : '') + '</strong></div>' +
          '<div class="sr-kv"><span>Style / Warna</span><strong>' + esc(s.style) + ' · ' + esc(s.color) + '</strong></div>' +
          '<div class="sr-kv"><span>Ukuran &amp; Qty</span><strong>' + esc(s.size) + ' × ' + Number(s.qty || 0) + ' pcs</strong>' + (targetUpc ? ' · <code>' + esc(targetUpc) + '</code>' : '') + '</div>' +
          '<div class="sr-kv"><span>Kode Kantong</span><strong>' + esc(s.bagCode || 'Belum dikeluarkan') + '</strong></div>' +
        '</div>' +
        '<div class="sr-info-box">' +
          '<div class="sr-info-title">Target Kirim &amp; Instruksi</div>' +
          '<div class="sr-kv"><span>Target Kirim</span><strong>' + esc(s.shipDate) + '</strong></div>' +
          '<div class="sr-kv"><span>Tujuan / Kemas</span><strong>' + esc(s.destination || '-') + (s.packMethod ? ' · ' + esc(s.packMethod) : '') + '</strong></div>' +
          '<div class="sr-kv"><span>Penerima (Attn)</span><strong>' + esc(s.attnBuyer || '-') + '</strong></div>' +
          '<div class="sr-kv"><span>Sumber / Catatan</span><span>' + esc(s.notes || s.source || '-') + '</span></div>' +
        '</div>' +
      '</div>' +
      (s.decision ? '<div class="notice ' + (s.decision === 'TOLAK' ? 'ng' : s.decision === 'TAHAN' ? 'warn' : 'ok') + ' small mt">' +
        '<strong>Keputusan Marketing:</strong> ' + decisionBadge(s.decision) + ' ' + esc(s.decisionNote || '') +
        (esc30 && s.decision === 'TAHAN' ? ' · <strong>TAHAN sejak ' + esc(s.heldSince) + ' (' + esc30.days + ' hari)</strong> ' + (esc30.escalate ? '<span class="badge ng">Eskalasi (D-06)</span>' : '') : '') +
      '</div>' : '') +
      '<div class="sr-info-box mt">' +
        '<div class="sr-info-title">🏷 Komponen Label Wajib BOM (' + (s.requiredLabels || []).length + ')</div>' +
        '<div class="bom-pills">' + (s.requiredLabels || []).map(function (lbl) {
          return '<span class="bom-pill">' + esc(lbl) + '</span>';
        }).join('') + '</div>' +
      '</div>' +
      (s.refDocs && s.refDocs.length ?
        '<div class="card mt" style="background:#f8fafc">' +
        '<h3 style="margin:0 0 6px">📎 Dokumen Acuan BOM / Submission Form (' + s.refDocs.length + ')</h3>' +
        '<ul class="small" style="margin:0;padding-left:18px">' +
        s.refDocs.map(function (doc) {
          var url = '/' + String(doc.filePath || '').replace(/^\/+/, '');
          return '<li style="margin-bottom:4px"><span class="badge">' + esc(doc.kind || 'Acuan') + '</span> ' +
            '<a href="' + esc(url) + '" target="_blank" rel="noopener"><strong>' + esc(doc.fileName) + '</strong></a> ' +
            '<span class="muted">(' + formatKb(doc.sizeBytes || 0) + ')</span>' +
            (canAct('sr', 'marketing') ? '<button type="button" class="doc-del-btn" data-act="srDelDoc" data-arg="' + esc(s.id + '|ref|' + doc.filePath) + '" title="Hapus lampiran ini">× Hapus</button>' : '') +
            '</li>';
        }).join('') + '</ul></div>'
      : '') +
      (s.shipment ?
        '<div class="card mt" style="background:#f0fdf4;border-color:#86efac">' +
        '<div class="row between mb" style="gap:6px;flex-wrap:wrap"><h3 style="margin:0">📦 Bukti Pengiriman ke Buyer (RWBILL / AWB)</h3><span class="badge ok">Terkirim · ' + esc(s.shipment.shippedDate || '-') + '</span></div>' +
        '<div class="table-wrap"><table class="sr-detail-table"><tbody>' +
        '<tr><th>Kurir / Ekspedisi</th><td><strong>' + esc(s.shipment.courier || '-') + '</strong></td></tr>' +
        '<tr><th>Nomor RWBILL / AWB</th><td><code style="font-size:0.95rem;font-weight:700">' + esc(s.shipment.awbNumber || '-') + '</code></td></tr>' +
        '<tr><th>Dikirim oleh</th><td>' + esc(s.shipment.shippedBy || '-') + (s.shipment.shippedAt ? ' · ' + esc(s.shipment.shippedAt) : '') + '</td></tr>' +
        (s.shipment.note ? '<tr><th>Catatan kirim</th><td>' + esc(s.shipment.note) + '</td></tr>' : '') +
        '</tbody></table></div>' +
        '<div class="mt"><strong>Dokumen Terlampir (' + ((s.shipment.documents || []).length) + '):</strong>' +
        ((s.shipment.documents || []).length ?
          '<ul class="small" style="margin:6px 0 0;padding-left:18px">' +
          s.shipment.documents.map(function (doc) {
            var url = '/' + String(doc.filePath || '').replace(/^\/+/, '');
            var awbCnt = s.shipment.documents.filter(function (d) { return d.kind === 'RWBILL / AWB'; }).length;
            var canDelDoc = canAct('sr', 'marketing') && !(doc.kind === 'RWBILL / AWB' && awbCnt <= 1);
            return '<li style="margin-bottom:4px"><span class="badge ' + (doc.kind === 'RWBILL / AWB' ? 'info' : '') + '">' + esc(doc.kind || 'Dokumen') + '</span> ' +
              '<a href="' + esc(url) + '" target="_blank" rel="noopener"><strong>' + esc(doc.fileName) + '</strong></a> ' +
              '<span class="muted">(' + formatKb(doc.sizeBytes || 0) + (doc.sha256 ? ' · SHA ' + esc(doc.sha256.slice(0, 8)) : '') + ')</span>' +
              (canDelDoc ? '<button type="button" class="doc-del-btn" data-act="srDelDoc" data-arg="' + esc(s.id + '|shipment|' + doc.filePath) + '" title="Hapus dokumen ini">× Hapus</button>' : '') +
              '</li>';
          }).join('') + '</ul>'
        : '<p class="small muted">Belum ada berkas terlampir.</p>') +
        '</div></div>'
      : '') +
      (s.status === 'Terkirim' ?
        (s.buyerFeedback ?
          '<div class="card mt" style="' + (s.buyerFeedback.status === 'Approved' ? 'background:#ecfdf5;border-color:#6ee7b7' : 'background:#fef2f2;border-color:#fca5a5') + '">' +
          '<div class="row between mb" style="gap:6px;flex-wrap:wrap"><h3 style="margin:0">📋 Respon Buyer (Appendix 1-3)</h3>' +
          '<span class="badge ' + (s.buyerFeedback.status === 'Approved' ? 'ok' : 'ng') + '">' + (s.buyerFeedback.status === 'Approved' ? '✓ APPROVED BY BUYER' : '✖ REJECTED BY BUYER') + '</span></div>' +
          '<div class="small"><strong>Reviewer / Buyer:</strong> ' + esc(s.buyerFeedback.reviewer) + ' · <strong>Tanggal:</strong> ' + esc(s.buyerFeedback.date) + '</div>' +
          (s.buyerFeedback.comment ? '<div class="small mt"><strong>Komentar Buyer:</strong> ' + esc(s.buyerFeedback.comment) + '</div>' : '') +
          (s.buyerFeedback.status === 'Rejected' && canAct('sr', 'marketing') ? '<div class="mt"><button class="btn sm primary" data-act="srNextRound" data-arg="' + esc(s.id) + '">↻ Buat Sample Request Round #' + ((s.submissionRound || 1) + 1) + '</button></div>' : '') +
      (s.buyerFeedback && s.buyerFeedback.status === 'Approved' && can('production') ?
        (function () {
          var existingProd = (state.productionOrders || []).filter(function (p) { return p.jobCode === s.jobCode; })[0];
          return existingProd
            ? '<div class="mt"><button class="btn sm ok" data-act="openProd" data-arg="' + esc(existingProd.id) + '">🏭 Buka Monitoring Produksi (' + esc(existingProd.id) + ') →</button></div>'
            : (canAct('production', 'manage') ? '<div class="mt"><button class="btn sm primary" data-act="startProdFromSr" data-arg="' + esc((s.jobCode || '') + '|' + s.id) + '">🏭 Aktifkan Monitoring Produksi Massal</button></div>' : '');
        })()
      : '') +
      '</div>'
        : '<div class="notice warn mt"><strong>Menunggu Respon Buyer:</strong> Sample sudah terkirim. Setelah ada kabar dari buyer (<em>Approved / Rejected</em>), catat lewat tombol <strong>Catat Respon Buyer</strong>.</div>')
      : '') +
      (function () {
        var rpls = (state.srReplacements || []).filter(function (r) { return r.srId === s.id; });
        if (!rpls.length) return '';
        var totalExtra = rpls.filter(function (r) { return r.status !== 'Ditolak'; }).reduce(function (a, r) { return a + (Number(r.qtyReplace) || 0); }, 0);
        var scrapPct = s.qty ? ((totalExtra / s.qty) * 100).toFixed(0) : '0';
        return '<div class="card mt" style="background:#fffbeb;border-color:#fcd34d">' +
          '<div class="row between mb" style="gap:6px;flex-wrap:wrap"><h3 style="margin:0">↻ Penggantian Label Sample / Re-issue (' + rpls.length + ')</h3>' +
          '<span class="badge warn">Awal ' + s.qty + ' + Penggantian ' + totalExtra + ' = ' + (s.qty + totalExtra) + ' pcs (Scrap ' + scrapPct + '%)</span></div>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Tiket</th><th>Label &amp; Qty</th><th>Alasan &amp; Bukti Cacat</th><th>Status</th><th>Aksi</th></tr></thead><tbody>' +
          rpls.map(function (r) {
            var badgeCls = r.status === 'Diterima Sample' ? 'ok' : (r.status === 'Ditolak' ? 'ng' : (r.status === 'Dikeluarkan Gudang' ? 'info' : 'warn'));
            return '<tr><td><strong>' + esc(r.id) + '</strong><div class="small muted">' + esc(r.requestedBy) + ' · ' + esc(r.requestedAt) + '</div></td>' +
              '<td><strong>' + r.qtyReplace + ' pcs</strong><div class="small muted">' + esc((r.labels || []).join(', ')) + '</div></td>' +
              '<td class="small"><strong>' + esc(r.reason) + '</strong>' + (r.notes ? ' — ' + esc(r.notes) : '') +
              (r.defectPhotoPath ? '<div class="mt" style="margin-top:4px"><a href="/' + esc(r.defectPhotoPath) + '" target="_blank" rel="noopener">📷 Lihat Foto Bukti Cacat</a></div>' : '') + '</td>' +
              '<td><span class="badge ' + badgeCls + '">' + esc(r.status) + '</span>' +
              (r.issuedBy ? '<div class="small muted">Gudang: ' + esc(r.issuedBy) + '</div>' : '') +
              (r.receivedBy ? '<div class="small muted">Terima: ' + esc(r.receivedBy) + '</div>' : '') + '</td>' +
              '<td><div class="row" style="gap:4px;flex-wrap:wrap">' +
              (canAct('sr', 'release') && r.status === 'Diminta' ? '<button class="btn sm primary" data-act="srIssueRpl" data-arg="' + esc(r.id) + '">Verifikasi &amp; Keluarkan</button><button class="btn sm ng" data-act="srRejectRpl" data-arg="' + esc(r.id) + '">Tolak</button>' : '') +
              (canAct('sr', 'sample') && r.status === 'Dikeluarkan Gudang' ? '<button class="btn sm ok" data-act="srReceiveRpl" data-arg="' + esc(r.id) + '">✓ Konfirmasi Terima</button>' : '') +
              '</div></td></tr>';
          }).join('') + '</tbody></table></div></div>';
      })() +
      '<div class="sr-info-box mt"><div class="sr-info-title">🕒 Jejak Serah Terima (S-07 · ' + (s.history || []).length + ' catatan)</div>' +
      '<ul class="sr-timeline">' + (s.history || []).map(function (h) {
        return '<li><span class="sr-tl-dot"></span><div><strong>' + esc(h.status) + '</strong> <span class="muted">· ' + esc(h.by) + ' · ' + esc(h.at) + '</span>' + (h.note ? '<div class="small muted">' + esc(h.note) + '</div>' : '') + '</div></li>';
      }).join('') + '</ul></div>';
  }

  function bomPresetFor(buyer, jobPos) {
    var presets = D.BOM_PRESETS || {};
    if (presets[buyer]) return presets[buyer];
    if (/carter/i.test(buyer || '')) {
      var base = (presets["Carter's COM"] || []).slice();
      var prefixes = (jobPos || []).map(inferVpoPrefix);
      ["Carter's Baby", "Carter's JOY"].forEach(function (k) {
        (presets[k] || []).forEach(function (lbl) {
          var code = String(lbl.code || '').split('-')[0];
          if (!base.some(function (b) { return String(b.code || '').split('-')[0] === code; }) &&
              prefixes.indexOf(code) !== -1) {
            base.push(lbl);
          }
        });
      });
      return base;
    }
    return presets['Joe Fresh'] || [];
  }

  function fileIconForName(name) {
    var n = String(name || '').toLowerCase();
    if (/\.(jpg|jpeg|png|webp|gif)$/i.test(n)) return '🖼️';
    if (/\.pdf$/i.test(n)) return '📄';
    if (/\.(xlsx|xls|csv)$/i.test(n)) return '📊';
    return '📎';
  }

  function renderMultiFileQueueHtml(opts) {
    var id = opts.id;
    var title = opts.title || 'Lampirkan Dokumen';
    var hint = opts.hint || 'opsional · bisa pilih 1 per 1 berulang atau banyak sekaligus';
    var accept = opts.accept || '.pdf,.xlsx,.xls,.jpg,.jpeg,.png,.webp,.csv,.doc,.docx,image/*';
    return '<div class="file-queue-wrap" id="' + id + '_wrap">' +
      '<label class="file-drop-box" id="' + id + '_drop" for="' + id + '">' +
        '<div><strong style="font-size:0.84rem">📎 ' + esc(title) + '</strong> <span class="small muted">(' + esc(hint) + ')</span>' +
        '<div class="small muted" id="' + id + '_summary" style="margin-top:2px">Belum ada file dipilih · klik <strong>+ Tambah File</strong> atau seret file ke sini</div></div>' +
        '<div class="row" style="gap:6px">' +
          '<span class="btn sm primary">+ Tambah File</span>' +
          '<button type="button" class="btn sm" id="' + id + '_clear" style="display:none">Hapus Semua</button>' +
        '</div>' +
        '<input type="file" id="' + id + '" accept="' + esc(accept) + '" multiple>' +
      '</label>' +
      '<div class="file-queue-list" id="' + id + '_list" style="display:none"></div>' +
    '</div>';
  }

  function bindMultiFileQueue(id) {
    var inp = document.getElementById(id);
    var drop = document.getElementById(id + '_drop');
    var listEl = document.getElementById(id + '_list');
    var sumEl = document.getElementById(id + '_summary');
    var clearBtn = document.getElementById(id + '_clear');
    var files = [];

    function fileKey(f) { return [f.name, f.size, f.lastModified].join('|'); }

    function renderList() {
      if (sumEl) {
        sumEl.innerHTML = files.length
          ? '<strong>' + files.length + ' file siap diunggah</strong> · klik <strong>+ Tambah File</strong> untuk menambah lagi, atau klik <strong>×</strong> untuk menghapus file yang salah'
          : 'Belum ada file dipilih · klik <strong>+ Tambah File</strong> atau seret file ke sini';
      }
      if (clearBtn) clearBtn.style.display = files.length ? '' : 'none';
      if (!listEl) return;
      if (!files.length) {
        listEl.style.display = 'none';
        listEl.innerHTML = '';
        return;
      }
      listEl.style.display = 'grid';
      listEl.innerHTML = files.map(function (f, idx) {
        return '<div class="file-queue-item">' +
          '<div class="file-queue-meta">' +
            '<span>' + fileIconForName(f.name) + '</span>' +
            '<span class="file-queue-name" title="' + esc(f.name) + '">' + esc(f.name) + '</span>' +
            '<span class="file-queue-size">(' + formatKb(f.size || 0) + ')</span>' +
          '</div>' +
          '<button type="button" class="file-queue-del" data-qdel="' + idx + '" title="Hapus file ini">×</button>' +
        '</div>';
      }).join('');
      listEl.querySelectorAll('[data-qdel]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var i = Number(btn.getAttribute('data-qdel'));
          if (!isNaN(i) && i >= 0 && i < files.length) {
            files.splice(i, 1);
            renderList();
          }
        });
      });
    }

    function addFiles(incoming) {
      var arr = Array.prototype.slice.call(incoming || []);
      var seen = {};
      files.forEach(function (f) { seen[fileKey(f)] = true; });
      var added = 0;
      arr.forEach(function (f) {
        var k = fileKey(f);
        if (!seen[k]) {
          seen[k] = true;
          files.push(f);
          added++;
        }
      });
      if (added === 0 && arr.length > 0) toast('File yang sama sudah ada di daftar lampiran');
      renderList();
    }

    if (inp) {
      inp.addEventListener('change', function () {
        if (inp.files && inp.files.length) addFiles(inp.files);
        inp.value = ''; // reset agar bisa tambah 1 per 1 berulang atau pilih ulang file yg dihapus
      });
    }
    if (clearBtn) {
      clearBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        files = [];
        renderList();
      });
    }
    if (drop) {
      ['dragenter', 'dragover'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('dragover'); });
      });
      ['dragleave', 'drop'].forEach(function (ev) {
        drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('dragover'); });
      });
      drop.addEventListener('drop', function (e) {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
          addFiles(e.dataTransfer.files);
        }
      });
    }

    renderList();
    return {
      getFiles: function () { return files.slice(); },
      clear: function () { files = []; renderList(); }
    };
  }

  function srDeleteDoc(arg) {
    var parts = String(arg || '').split('|');
    var srId = parts[0], section = parts[1], filePath = parts.slice(2).join('|');
    if (!srId || !filePath) return;
    if (!confirm('Hapus lampiran ini dari ' + srId + '?')) return;
    fetch('/api/sr/doc-delete', {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ srId: srId, section: section, filePath: filePath, byUser: state.user ? state.user.name : 'Marketing' })
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res.ok) { toast(res.error || 'Gagal menghapus lampiran'); return; }
      if (res.state) applyServerSnapshot(res.state);
      render();
      toast('Lampiran berhasil dihapus');
    }).catch(function () {
      toast('Gagal menghubungi server backend.');
    });
  }

  function srForm(existing, preset) {
    var groups = srJobGroups();
    if (!groups.length) {
      toast('Belum ada Master PO terdaftar. Silakan daftarkan PO terlebih dahulu di menu PO dan Revisi (UI-06).');
      return;
    }
    var base = existing || preset || {};
    var initGroup = groups.filter(function (g) {
      if (base.jobCode && g.jobCode === base.jobCode && g.style === base.style) return true;
      return base.style && g.style === base.style && (!base.buyer || g.buyer === base.buyer);
    })[0] || groups[0];
    var defSize = initGroup.sizes.indexOf('M') !== -1 ? 'M' : initGroup.sizes[0];
    var s = {
      jobCode: base.jobCode || initGroup.jobCode,
      buyer: base.buyer || initGroup.buyer,
      style: base.style || initGroup.style,
      color: base.color || initGroup.colors[0],
      size: base.size || defSize,
      qty: base.qty || 2,
      sampleType: base.sampleType || SAMPLE_TYPES[0],
      submissionRound: Number(base.submissionRound) || 1,
      destination: base.destination || buyerDestinationOptions(initGroup.buyer)[0],
      packMethod: base.packMethod || buyerPackOptions(initGroup.buyer)[0],
      season: base.season || '',
      attnBuyer: base.attnBuyer || '',
      notes: base.notes || '',
      requiredLabels: Array.isArray(base.requiredLabels) && base.requiredLabels.length ? base.requiredLabels : [],
      shipDate: base.shipDate || '',
      source: base.source || 'Form aplikasi'
    };

    modal(
      '<form id="srForm" style="display:flex;flex-direction:column;max-height:92vh;min-height:0">' +
      '<div class="modal-head">' +
        '<h2>' + (existing ? 'Ubah ' + esc(existing.id) : (preset ? 'Buat Sample Request Revisi (Round #' + s.submissionRound + ')' : 'Buat Sample Request')) + ' <span class="badge info">S-01 · S-03</span></h2>' +
        '<button type="button" class="modal-close" data-act="closeModal" aria-label="Tutup">×</button>' +
      '</div>' +

      '<div class="modal-body">' +
        '<div class="form-section">' +
          '<div class="form-section-head"><div class="form-section-title"><span class="form-section-num">1</span>Identitas Sample &amp; Target UPC</div></div>' +
          '<label class="field"><span>Job / Style (dari master data)</span><select id="srJob">' + groups.map(function (g) {
            var doneCnt = Object.keys(g.receivedByPrefix).length;
            return '<option value="' + esc(g.key) + '"' + (g.key === initGroup.key ? ' selected' : '') + '>' +
              (g.jobCode ? '[' + esc(g.jobCode) + '] ' : '') + esc(g.buyer) + ' · ' + esc(g.style) + ' (' + g.pos.length + ' VPO · ' + doneCnt + '/' + g.pos.length + ' diterima gudang)</option>';
          }).join('') + '</select></label>' +

          '<div class="grid g3">' +
            '<label class="field"><span>Jenis / Tahap Sample</span><select id="srType">' +
              SAMPLE_TYPES.map(function (t) { return '<option value="' + esc(t) + '"' + (t === s.sampleType ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') +
            '</select></label>' +
            '<label class="field"><span>Putaran (Round #)</span><input type="number" id="srRound" min="1" max="20" value="' + s.submissionRound + '" required></label>' +
            '<label class="field"><span>Target Tanggal Kirim</span><input type="date" id="srDate" value="' + esc(s.shipDate) + '" required></label>' +
          '</div>' +

          '<div class="grid g3">' +
            '<label class="field"><span>Warna</span><select id="srColor"></select></label>' +
            '<label class="field"><span>Ukuran</span><select id="srSize"></select></label>' +
            '<label class="field"><span>Jumlah Sample (pcs)</span><input type="number" id="srQty" min="1" value="' + s.qty + '" required></label>' +
          '</div>' +

          '<div id="srUpcPreview" class="sr-upc-preview"></div>' +
        '</div>' +

        '<div class="form-section">' +
          '<div class="form-section-head">' +
            '<div class="form-section-title"><span class="form-section-num">2</span>Label Wajib BOM &amp; Status Stok Gudang</div>' +
            '<div class="row" style="gap:6px">' +
              '<span class="badge info" id="srLblCount">0 dipilih</span>' +
              '<button type="button" class="btn sm" id="srPickGarment">Label Baju</button>' +
              '<button type="button" class="btn sm" id="srPickAll">Pilih Semua</button>' +
            '</div>' +
          '</div>' +
          '<div class="sr-bom-grid" id="srLblBox"></div>' +
        '</div>' +

        '<div class="form-section">' +
          '<div class="form-section-head"><div class="form-section-title"><span class="form-section-num">3</span>Tujuan Pengiriman, Kemas &amp; Lampiran</div></div>' +
          '<div class="grid g2">' +
            '<label class="field"><span>Tujuan Pasar / Channel</span><select id="srDest"></select></label>' +
            '<label class="field"><span>Metode Kemas (BOM Pack Method)</span><select id="srPack"></select></label>' +
          '</div>' +

          '<div class="grid g3">' +
            '<label class="field"><span>Season / Delivery <span class="muted">(opsional)</span></span><input type="text" id="srSeason" value="' + esc(s.season) + '" placeholder="mis. Q1 2027 / Spring 3"></label>' +
            '<label class="field"><span>Penerima Buyer / TD <span class="muted">(opsional)</span></span><input type="text" id="srAttn" value="' + esc(s.attnBuyer) + '" placeholder="mis. Naomi Soeandy"></label>' +
            '<label class="field"><span>Sumber Permintaan</span><select id="srSource"><option' + (s.source === 'Form aplikasi' ? ' selected' : '') + '>Form aplikasi</option><option' + (s.source === 'Chat / lisan (dicatat ulang)' ? ' selected' : '') + '>Chat / lisan (dicatat ulang)</option></select></label>' +
          '</div>' +

          '<label class="field"><span>Instruksi / Catatan ke Bagian Sample <span class="muted">(opsional)</span></span><textarea id="srNotes" rows="2" placeholder="mis. Posisi care label jahitan samping kiri, lipat standar BOM, sertakan hangtag Linen Blend">' + esc(s.notes) + '</textarea></label>' +

          (!existing ?
            renderMultiFileQueueHtml({
              id: 'srRefFiles',
              title: 'Lampirkan Dokumen Acuan BOM / Submission Form',
              hint: 'opsional · PDF / Excel / Foto · bisa tambah 1 per 1 atau sekaligus',
              accept: '.pdf,.xlsx,.xls,.jpg,.jpeg,.png,.webp,image/*'
            })
          : '') +
        '</div>' +
      '</div>' +

      '<div class="modal-foot">' +
        '<button class="btn" type="button" data-act="closeModal">Batal</button>' +
        '<button class="btn primary" type="submit" id="srSubmitBtn">✓ Simpan Sample Request</button>' +
      '</div>' +
      '</form>',
      { wide: true }
    );

    var jobSel = document.getElementById('srJob');
    var typeSel = document.getElementById('srType');
    var colorSel = document.getElementById('srColor');
    var sizeSel = document.getElementById('srSize');
    var destSel = document.getElementById('srDest');
    var packSel = document.getElementById('srPack');
    var lblBox = document.getElementById('srLblBox');
    var lblCountEl = document.getElementById('srLblCount');
    var upcPreviewEl = document.getElementById('srUpcPreview');
    var refFileQueue = !existing ? bindMultiFileQueue('srRefFiles') : null;

    function updateLabelCount() {
      if (!lblCountEl || !lblBox) return;
      var cnt = lblBox.querySelectorAll('[name=srLbl]:checked').length;
      lblCountEl.textContent = cnt + ' dipilih';
      lblCountEl.className = 'badge ' + (cnt > 0 ? 'info' : 'ng');
    }

    function currentGroup() {
      return groups.filter(function (g) { return g.key === jobSel.value; })[0] || groups[0];
    }

    function updateUpcPreview() {
      var g = currentGroup();
      if (!g || !upcPreviewEl) return;
      var col = colorSel.value;
      var sz = sizeSel.value;
      if (col === '__ALL__') {
        var rows = g.colors.map(function (c) {
          var map = upcBySizeFor({ style: g.style, color: c, size: sz });
          return '<span><strong>' + esc(c) + ' · ' + esc(sz) + '</strong>: <code>' + esc(map[sz] || 'non-barcode') + '</code></span>';
        });
        upcPreviewEl.innerHTML = '<strong>UPC Target (' + g.colors.length + ' SR per warna):</strong> ' + rows.join(' &nbsp;|&nbsp; ');
        upcPreviewEl.className = 'sr-upc-preview ok';
        return;
      }
      var map = upcBySizeFor({ style: g.style, color: col, size: sz });
      var foundUpc = map[sz] || '';
      if (foundUpc) {
        upcPreviewEl.innerHTML = '<span>✓ <strong>UPC Target (' + esc(col) + ' · ' + esc(sz) + '):</strong> <code>' + esc(foundUpc) + '</code> — siap diverifikasi Gudang &amp; Kamera Sample</span>';
        upcPreviewEl.className = 'sr-upc-preview ok';
      } else {
        upcPreviewEl.innerHTML = '<span>⚠ <strong>UPC Target (' + esc(col) + ' · ' + esc(sz) + '):</strong> tidak ditemukan di master (label non-barcode atau warna/ukuran belum ada UPC)</span>';
        upcPreviewEl.className = 'sr-upc-preview warn';
      }
    }

    function renderLabels(mode) {
      var g = currentGroup();
      if (!g || !lblBox) return;
      var isTop = /TOP Sample|Production/i.test(typeSel.value || '');
      var presets = bomPresetFor(g.buyer);
      if (!presets.length) {
        presets = [
          { code: '1A', name: 'Main Label', articleCode: '', hasBarcode: false, isPackaging: false },
          { code: '2A', name: 'Care Label', articleCode: '', hasBarcode: true, isPackaging: false },
          { code: '1K', name: 'Hangtag / Price Ticket', articleCode: '', hasBarcode: true, isPackaging: false }
        ];
      }
      var savedList = (mode === 'preset' && s.requiredLabels.length) ? s.requiredLabels : null;

      lblBox.innerHTML = presets.map(function (lbl) {
        var pref = String(lbl.code || '').split('-')[0];
        var artCode = g.articleByPrefix[pref] || lbl.articleCode || '';
        var hasVpo = !!g.vpoByPrefix[pref];
        var isRec = !!g.receivedByPrefix[pref];
        var bc = R.isBarcodeLabelType(lbl.name, lbl.hasBarcode, g.buyer);
        var checked;
        if (savedList) {
          checked = savedList.indexOf(lbl.name) !== -1;
        } else if (mode === 'all') {
          checked = true;
        } else if (mode === 'garment') {
          checked = !lbl.isPackaging && (hasVpo || !Object.keys(g.vpoByPrefix).length);
        } else {
          checked = hasVpo && (!lbl.isPackaging || isTop);
        }
        var stockPill = isRec
          ? '<span class="badge ok">✓ Gudang</span>'
          : (hasVpo ? '<span class="badge warn">Belum terima</span>' : '<span class="badge">Belum VPO</span>');
        return '<label class="sr-bom-item">' +
          '<input type="checkbox" name="srLbl" value="' + esc(lbl.name) + '"' + (checked ? ' checked' : '') + '>' +
          '<div class="sr-bom-info">' +
            '<div class="sr-bom-title">' + esc(lbl.name) + '</div>' +
            '<div class="sr-bom-meta">' +
              (artCode ? '<code>' + esc(artCode) + '</code>' : '') +
              '<span class="badge ' + (bc ? 'info' : '') + '">' + (bc ? 'Barcode' : 'Visual') + '</span>' +
              stockPill +
            '</div>' +
          '</div></label>';
      }).join('');
      lblBox.querySelectorAll('[name=srLbl]').forEach(function (cb) {
        cb.addEventListener('change', updateLabelCount);
      });
      updateLabelCount();
    }

    var pickGarmentBtn = document.getElementById('srPickGarment');
    if (pickGarmentBtn) pickGarmentBtn.addEventListener('click', function () { renderLabels('garment'); });
    var pickAllBtn = document.getElementById('srPickAll');
    if (pickAllBtn) pickAllBtn.addEventListener('click', function () { renderLabels('all'); });

    function fillOptions(isInit) {
      var g = currentGroup();
      if (!g) return;
      var colorHtml = g.colors.map(function (c) {
        return '<option value="' + esc(c) + '"' + (isInit && c === s.color ? ' selected' : '') + '>' + esc(c) + '</option>';
      }).join('');
      if (!existing && g.colors.length > 1) {
        colorHtml += '<option value="__ALL__">Semua warna (' + g.colors.length + ' warna · buat SR per warna)</option>';
      }
      colorSel.innerHTML = colorHtml;

      var targetDefSz = (isInit && g.sizes.indexOf(s.size) !== -1) ? s.size : (g.sizes.indexOf('M') !== -1 ? 'M' : g.sizes[0]);
      sizeSel.innerHTML = g.sizes.map(function (sz) {
        return '<option value="' + esc(sz) + '"' + (sz === targetDefSz ? ' selected' : '') + '>' + esc(sz) + (sz === 'M' ? ' (Sample Size)' : '') + '</option>';
      }).join('');

      var destOpts = buyerDestinationOptions(g.buyer);
      destSel.innerHTML = destOpts.map(function (d) {
        return '<option value="' + esc(d) + '"' + (isInit && d === s.destination ? ' selected' : '') + '>' + esc(d) + '</option>';
      }).join('');

      var packOpts = buyerPackOptions(g.buyer);
      packSel.innerHTML = packOpts.map(function (pm) {
        return '<option value="' + esc(pm) + '"' + (isInit && pm === s.packMethod ? ' selected' : '') + '>' + esc(pm) + '</option>';
      }).join('');

      renderLabels((isInit && (existing || preset)) ? 'preset' : 'auto');
      updateUpcPreview();
    }

    jobSel.addEventListener('change', function () { fillOptions(false); });
    typeSel.addEventListener('change', function () {
      var isTop = /TOP Sample|Production/i.test(typeSel.value || '');
      var g = currentGroup();
      var presets = bomPresetFor(g.buyer);
      presets.forEach(function (lbl) {
        if (!lbl.isPackaging) return;
        var cb = lblBox.querySelector('input[value="' + lbl.name.replace(/"/g, '\\"') + '"]');
        if (cb) {
          var pref = String(lbl.code || '').split('-')[0];
          cb.checked = isTop && !!g.vpoByPrefix[pref];
        }
      });
      updateLabelCount();
    });
    colorSel.addEventListener('change', updateUpcPreview);
    sizeSel.addEventListener('change', updateUpcPreview);
    fillOptions(true);

    document.getElementById('srForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var g = currentGroup();
      var labels = Array.prototype.slice.call(document.querySelectorAll('[name=srLbl]:checked')).map(function (c) { return c.value; });
      if (!labels.length) { toast('Pilih minimal satu label wajib'); return; }
      var baseData = {
        jobCode: g.jobCode,
        buyer: g.buyer,
        style: g.style,
        size: sizeSel.value,
        qty: Number(document.getElementById('srQty').value) || 1,
        sampleType: typeSel.value,
        submissionRound: Math.max(1, Number(document.getElementById('srRound').value) || 1),
        destination: destSel.value,
        packMethod: packSel.value,
        season: document.getElementById('srSeason').value.trim(),
        attnBuyer: document.getElementById('srAttn').value.trim(),
        notes: document.getElementById('srNotes').value.trim(),
        requiredLabels: labels,
        shipDate: document.getElementById('srDate').value,
        source: document.getElementById('srSource').value
      };

      var refFiles = refFileQueue ? refFileQueue.getFiles() : [];
      var createdIds = [];

      if (existing) {
        baseData.color = colorSel.value;
        Object.keys(baseData).forEach(function (k) { existing[k] = baseData[k]; });
        existing.history.push({ status: 'Diminta', by: state.user.name, at: now(), note: 'Permintaan diubah (' + baseData.sampleType + ' · Round #' + baseData.submissionRound + ')' });
        logAudit('Mengubah Sample Request', existing.id);
        state.selectedSr = existing.id;
      } else {
        var colorsToCreate = colorSel.value === '__ALL__' ? g.colors : [colorSel.value];
        colorsToCreate.forEach(function (colName) {
          var id = nextSrId();
          var rec = Object.assign({}, baseData, {
            id: id,
            color: colName,
            status: 'Diminta',
            createdBy: state.user.name,
            bagCode: null,
            decision: null,
            heldSince: null,
            refDocs: [],
            buyerFeedback: null,
            history: [{ status: 'Diminta', by: state.user.name, at: now(), note: baseData.sampleType + ' · Round #' + baseData.submissionRound + ' · ' + baseData.source }]
          });
          state.srs.unshift(rec);
          createdIds.push(id);
          logAudit('Membuat Sample Request', id);
        });
        state.selectedSr = createdIds[0];
      }

      if (refFiles.length && createdIds.length && state.backendOnline && typeof fetch === 'function') {
        var btn = document.getElementById('srSubmitBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Mengunggah dokumen acuan…'; }
        // Pastikan SR sudah tersimpan di SQLite sebelum melampirkan dokumen acuan
        fetch('/api/state/sync', {
          method: 'POST',
          headers: authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(buildStatePayload())
        }).then(function () {
          return Promise.all(refFiles.map(function (f) { return fileToShipmentPayload(f, 'Acuan BOM / Submission'); }));
        }).then(function (docs) {
          return Promise.all(createdIds.map(function (srId) {
            return fetch('/api/sr/ref-doc', {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify({ srId: srId, files: docs.filter(Boolean), byUser: state.user ? state.user.name : 'Marketing' })
            }).then(function (r) { return r.json(); });
          }));
        }).then(function (results) {
          var lastOk = results.filter(function (r) { return r && r.ok && r.state; }).pop();
          if (lastOk) applyServerSnapshot(lastOk.state);
          closeModal();
          state.view = 'sr';
          render();
          toast(createdIds.length > 1 ? (createdIds.length + ' Sample Request + dokumen acuan disimpan') : 'Sample Request + dokumen acuan disimpan');
        }).catch(function () {
          closeModal();
          state.view = 'sr';
          render();
          toast('Sample Request disimpan (gagal mengunggah dokumen acuan).');
        });
        return;
      }

      closeModal();
      state.view = 'sr';
      render();
      toast(createdIds.length > 1 ? (createdIds.length + ' Sample Request berhasil dibuat') : 'Sample Request disimpan');
    });
  }

  function srAddRefDocModal(id) {
    var s = findSr(id);
    if (!s) return;
    modal('<h2>Lampirkan Dokumen Acuan · ' + esc(s.id) + '</h2>' +
      '<p class="small muted mb">Unggah BOM PDF, Trim Submission Form (Appendix 1-3), atau foto/panduan posisi label untuk tim Sample.</p>' +
      '<form id="refDocForm" class="grid">' +
      renderMultiFileQueueHtml({
        id: 'refDocFiles',
        title: 'Pilih File Acuan',
        hint: 'bisa tambah 1 per 1 atau banyak sekaligus',
        accept: '.pdf,.xlsx,.xls,.jpg,.jpeg,.png,.webp,image/*'
      }) +
      '<div class="row mt"><button class="btn primary" type="submit" id="refDocSubmit">Unggah Acuan</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    var qRef = bindMultiFileQueue('refDocFiles');
    document.getElementById('refDocForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var files = qRef.getFiles();
      if (!files.length) { toast('Pilih minimal satu file'); return; }
      var btn = document.getElementById('refDocSubmit');
      if (btn) { btn.disabled = true; btn.textContent = 'Mengunggah…'; }
      Promise.all(files.map(function (f) { return fileToShipmentPayload(f, 'Acuan BOM / Submission'); }))
        .then(function (docs) {
          return fetch('/api/sr/ref-doc', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ srId: s.id, files: docs.filter(Boolean), byUser: state.user ? state.user.name : 'Marketing' })
          }).then(function (r) { return r.json(); });
        })
        .then(function (res) {
          if (!res.ok) {
            if (btn) { btn.disabled = false; btn.textContent = 'Unggah Acuan'; }
            toast(res.error || 'Gagal mengunggah dokumen acuan');
            return;
          }
          if (res.state) applyServerSnapshot(res.state);
          closeModal();
          render();
          toast('Dokumen acuan ditambahkan ke ' + s.id);
        })
        .catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = 'Unggah Acuan'; }
          toast('Gagal mengirim dokumen ke server.');
        });
    });
  }

  function srBuyerFeedbackModal(id) {
    var s = findSr(id);
    if (!s) return;
    var fb = s.buyerFeedback || {};
    modal('<h2>Catat Respon Buyer (Appendix 1-3) · ' + esc(s.id) + '</h2>' +
      '<p class="small muted mb">Catat keputusan resmi dari buyer setelah sample &amp; RWBILL/AWB diterima.</p>' +
      '<form id="buyerFbForm" class="grid">' +
      '<div class="grid g2">' +
        '<label class="field"><span>Keputusan Buyer (wajib)</span><select id="fbStatus" required>' +
          '<option value="Approved"' + (fb.status !== 'Rejected' ? ' selected' : '') + '>✓ Approved (Disetujui Buyer)</option>' +
          '<option value="Rejected"' + (fb.status === 'Rejected' ? ' selected' : '') + '>✖ Rejected (Ditolak · perlu Round berikut)</option>' +
        '</select></label>' +
        '<label class="field"><span>Tanggal Respon</span><input type="date" id="fbDate" value="' + esc(fb.date || today()) + '" required></label>' +
      '</div>' +
      '<label class="field"><span>Commented by / Nama Buyer (wajib)</span><input type="text" id="fbReviewer" value="' + esc(fb.reviewer || s.attnBuyer || '') + '" placeholder="mis. Naomi Soeandy / JF QA Team" required></label>' +
      '<label class="field"><span>Komentar Buyer</span><textarea id="fbComment" rows="3" placeholder="mis. Approved for bulk production / Perbaiki posisi care label & kirim Round 2">' + esc(fb.comment || '') + '</textarea></label>' +
      '<div class="row mt"><button class="btn primary" type="submit" id="fbSubmit">Simpan Respon Buyer</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    document.getElementById('buyerFbForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var payload = {
        srId: s.id,
        status: document.getElementById('fbStatus').value,
        date: document.getElementById('fbDate').value || today(),
        reviewer: document.getElementById('fbReviewer').value.trim(),
        comment: document.getElementById('fbComment').value.trim(),
        byUser: state.user ? state.user.name : 'Marketing'
      };
      var btn = document.getElementById('fbSubmit');
      if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan…'; }
      fetch('/api/sr/buyer-feedback', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload)
      }).then(function (r) { return r.json(); }).then(function (res) {
        if (!res.ok) {
          if (btn) { btn.disabled = false; btn.textContent = 'Simpan Respon Buyer'; }
          toast(res.error || 'Gagal menyimpan respon buyer');
          return;
        }
        if (res.state) applyServerSnapshot(res.state);
        closeModal();
        render();
        toast('Respon buyer (' + payload.status + ') tersimpan untuk ' + s.id);
      }).catch(function () {
        if (btn) { btn.disabled = false; btn.textContent = 'Simpan Respon Buyer'; }
        toast('Gagal menghubungi server backend.');
      });
    });
  }

  function srCreateNextRound(id) {
    var prev = findSr(id);
    if (!prev) return;
    srForm(null, {
      jobCode: prev.jobCode,
      buyer: prev.buyer,
      style: prev.style,
      color: prev.color,
      size: prev.size,
      qty: prev.qty,
      sampleType: prev.sampleType,
      submissionRound: (Number(prev.submissionRound) || 1) + 1,
      destination: prev.destination,
      packMethod: prev.packMethod,
      season: prev.season,
      attnBuyer: prev.attnBuyer,
      notes: 'Revisi dari ' + prev.id + (prev.buyerFeedback && prev.buyerFeedback.comment ? ' · Catatan buyer: ' + prev.buyerFeedback.comment : ''),
      requiredLabels: (prev.requiredLabels || []).slice(),
      shipDate: ''
    });
  }

  function validReleaseCodesForLabel(sr, labelName, expectedUpc) {
    var valid = {};
    if (expectedUpc) valid[R.normalizeBarcode(expectedUpc)] = true;
    var isPkg = /carton|polybag|ecom|prepack|jf_pcs|wmg|cs/i.test(String(labelName || ''));
    if (isPkg || !expectedUpc) {
      state.pos.forEach(function (po) {
        if (po.style !== sr.style) return;
        (po.items || []).forEach(function (it) {
          [it.upc, it.masterUpc, it.caseUpc].forEach(function (code) {
            var norm = R.normalizeBarcode(code);
            if (norm && norm.length >= 12) valid[norm] = true;
          });
        });
      });
    }
    return valid;
  }

  function srRelease(id) {
    var s = findSr(id);
    if (!s) return;
    var map = upcBySizeFor(s);
    var expected = map[s.size];
    modal('<h2>Keluarkan label · ' + esc(s.id) + ' (S-02)</h2>' +
      '<p class="small">Scan dengan Zebra DS46 / kamera foto atau centang label visual untuk <strong>' + esc(s.color) + ' · ' + esc(s.size) + ' (' + s.qty + ' pcs)</strong>. UPC-A baju diharapkan: <code>' + esc(expected || 'non-barcode / belum ada') + '</code></p>' +
      '<form id="relForm" class="grid">' + s.requiredLabels.map(function (l, idx) {
        var isBarcode = R.isBarcodeLabelType(l, undefined, s.buyer);
        var isPkg = /carton|polybag|ecom|prepack|jf_pcs|wmg|cs/i.test(String(l || ''));
        if (isBarcode) {
          return '<div class="field"><span>' + esc(l) + ' · jumlah ' + s.qty + ' pcs (' + (isPkg ? 'Barcode UPC / GTIN-14 Karton' : 'Barcode UPC-A') + ')</span>' +
            '<div class="row" style="gap:6px">' +
              '<input type="text" data-rel="' + esc(l) + '" id="relInp_' + idx + '" placeholder="Tembak scanner / ketik UPC' + (isPkg ? ' atau GTIN-14' : '') + '" inputmode="numeric" style="flex:1" autocomplete="off">' +
              '<label class="btn sm" style="cursor:pointer;white-space:nowrap">📷 Foto<input type="file" accept="image/*" capture="environment" data-rel-photo="relInp_' + idx + '" style="display:none"></label>' +
            '</div></div>';
        }
        return '<label class="row"><input type="checkbox" data-rel-visual="' + esc(l) + '" required> ' + esc(l) + ' · jumlah ' + s.qty + ' pcs (Visual Non-Barcode sesuai Proof)</label>';
      }).join('') +
      '<div id="relMsg"></div>' +
      '<div class="row"><button class="btn primary" type="submit">Catat pengeluaran dan buat kode kantong</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');

    var firstRelInp = document.querySelector('[data-rel]');
    if (firstRelInp) firstRelInp.focus();

    document.querySelectorAll('[data-rel-photo]').forEach(function (pInp) {
      pInp.addEventListener('change', function () {
        var file = pInp.files && pInp.files[0];
        pInp.value = '';
        if (!file) return;
        var targetId = pInp.getAttribute('data-rel-photo');
        var targetEl = document.getElementById(targetId);
        toast('Membaca barcode dari foto…');
        var objUrl = URL.createObjectURL(file);
        var img = new Image();
        img.onload = function () {
          URL.revokeObjectURL(objUrl);
          decodeBarcodeFromImage(img, function (code) {
            if (code && targetEl) {
              targetEl.value = code;
              beep(true);
              toast('Terbaca: ' + code);
            } else {
              beep(false);
              toast('Barcode belum terbaca dari foto. Dekatkan kamera ke barcode.');
            }
          });
        };
        img.src = objUrl;
      });
    });

    document.getElementById('relForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var bad = [];
      document.querySelectorAll('[data-rel]').forEach(function (i) {
        var lblName = i.getAttribute('data-rel');
        var val = R.normalizeBarcode(i.value);
        var allowedMap = validReleaseCodesForLabel(s, lblName, expected);
        if (!val || !allowedMap[val]) bad.push(lblName);
      });
      document.querySelectorAll('[data-rel-visual]').forEach(function (c) {
        if (!c.checked) bad.push(c.getAttribute('data-rel-visual'));
      });
      if (bad.length) {
        beep(false);
        document.getElementById('relMsg').innerHTML = '<div class="notice ng">Kode barcode / centang belum sesuai Sample Request (' + esc(s.color + ' · ' + s.size) + '): <strong>' + bad.map(esc).join(', ') + '</strong>.</div>';
        return;
      }
      beep(true);
      s.bagCode = 'BAG-' + s.id.slice(-4);
      s.status = 'Label dikeluarkan';
      s.history.push({ status: s.status, by: state.user.name, at: now(), note: 'Kantong ' + s.bagCode + (expected ? ', UPC ' + expected : '') });
      logAudit('Mengeluarkan label', s.id + ' / ' + s.bagCode);
      closeModal();
      render();
      toast('Label dikeluarkan. Kode kantong ' + s.bagCode);
    });
  }

  function srReceive(id) {
    var s = findSr(id);
    modal('<h2>Terima kantong · ' + s.id + ' (S-06)</h2><p class="small">Kode kantong: <strong>' + esc(s.bagCode) + '</strong>. Centang setiap label yang ada di kantong sesuai permintaan.</p>' +
      '<form id="rcvForm" class="grid">' + s.requiredLabels.map(function (l) {
        return '<label class="row"><input type="checkbox" data-rcv required> ' + esc(l) + ' · ' + esc(s.size) + ' · ' + s.qty + ' pcs</label>';
      }).join('') +
      '<label class="field"><span>Scan kode kantong (opsional, S-05)</span><input type="text" id="rcvBag" placeholder="' + esc(s.bagCode) + '"></label>' +
      '<div class="row"><button class="btn primary" type="submit">Konfirmasi diterima</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    document.getElementById('rcvForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var bag = document.getElementById('rcvBag').value.trim();
      if (bag && bag !== s.bagCode) { toast('Kode kantong tidak sesuai Sample Request'); beep(false); return; }
      s.status = 'Diterima sample';
      s.history.push({ status: s.status, by: state.user.name, at: now(), note: 'Checklist lengkap' + (bag ? ', kantong dipindai' : '') });
      logAudit('Menerima kantong label', s.id);
      closeModal();
      render();
      toast('Penerimaan dikonfirmasi');
    });
  }

  function fileToShipmentPayload(file, kind) {
    if (!file) return Promise.resolve(null);
    if (/^image\//i.test(file.type || '')) {
      return compressEvidenceImage(file, { maxDim: 1920, quality: 0.85 }).then(function (imgRes) {
        return {
          name: file.name,
          kind: kind,
          base64: imgRes && imgRes.dataUrl ? imgRes.dataUrl : ''
        };
      });
    }
    return readFileAsBase64(file).then(function (b64) {
      return { name: file.name, kind: kind, base64: b64 || '' };
    });
  }

  function srAddShipmentDocs(id) {
    var s = findSr(id);
    if (!s) return;
    var sh = s.shipment || {};
    modal('<h2>Tambah Dokumen Pengiriman · ' + esc(s.id) + '</h2>' +
      '<p class="small muted mb">RWBILL / AWB: <code>' + esc(sh.awbNumber || '-') + '</code> (' + esc(sh.courier || '-') + '). Unggah dokumen penunjang tambahan seperti Proof of Delivery (POD), Commercial Invoice, Packing List Sample, atau foto paket.</p>' +
      '<form id="addShipDocForm" class="grid">' +
      '<label class="field"><span>Jenis Dokumen</span><select id="addDocKind">' +
        '<option value="Proof of Delivery (POD)">Proof of Delivery (POD)</option>' +
        '<option value="Commercial Invoice">Commercial Invoice</option>' +
        '<option value="Packing List Sample">Packing List Sample</option>' +
        '<option value="Submission Form">Submission Form</option>' +
        '<option value="Foto Paket / Karton">Foto Paket / Karton</option>' +
        '<option value="RWBILL / AWB">RWBILL / AWB (Revisi/Lampiran)</option>' +
        '<option value="Dokumen Penunjang">Dokumen Penunjang Lainnya</option>' +
      '</select></label>' +
      renderMultiFileQueueHtml({
        id: 'addDocFiles',
        title: 'Pilih File Dokumen Pengiriman',
        hint: 'bisa tambah 1 per 1 atau banyak sekaligus',
        accept: '.pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv,.doc,.docx,image/*'
      }) +
      '<div class="row mt"><button class="btn primary" type="submit" id="addDocSubmit">Unggah Dokumen</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    var qAddDoc = bindMultiFileQueue('addDocFiles');
    document.getElementById('addShipDocForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var files = qAddDoc.getFiles();
      if (!files.length) { toast('Pilih minimal satu file dokumen'); return; }
      var kind = document.getElementById('addDocKind').value;
      var btn = document.getElementById('addDocSubmit');
      if (btn) { btn.disabled = true; btn.textContent = 'Mengunggah…'; }
      Promise.all(files.map(function (f) { return fileToShipmentPayload(f, kind); }))
        .then(function (docs) {
          return fetch('/api/sr/shipment', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({
              srId: s.id,
              appendOnly: true,
              byUser: state.user ? state.user.name : 'Marketing',
              extraDocs: docs.filter(Boolean)
            })
          }).then(function (r) { return r.json(); });
        })
        .then(function (res) {
          if (!res.ok) {
            if (btn) { btn.disabled = false; btn.textContent = 'Unggah Dokumen'; }
            toast(res.error || 'Gagal mengunggah dokumen');
            return;
          }
          if (res.state) applyServerSnapshot(res.state);
          closeModal();
          render();
          toast('Dokumen pengiriman ditambahkan ke ' + s.id);
        })
        .catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = 'Unggah Dokumen'; }
          toast('Gagal mengirim dokumen ke server.');
        });
    });
  }

  function srDecide(id, decision) {
    var s = findSr(id);
    if (!s) return;
    if (decision === 'LULUS') {
      modal('<h2>Kirim Sample ke Buyer (LULUS) · ' + esc(s.id) + '</h2>' +
        '<p class="small muted mb">Untuk menyelesaikan pengiriman ke buyer, Marketing wajib mengisi <strong>Nomor RWBILL / AWB</strong> dan melampirkan <strong>bukti resi RWBILL / AWB</strong> beserta dokumen penunjang lainnya.</p>' +
        '<form id="decShipForm" class="grid">' +
        '<div class="grid g2">' +
          '<label class="field"><span>Kurir / Ekspedisi (wajib)</span><select id="shipCourier" required>' +
            '<option value="DHL Express">DHL Express</option>' +
            '<option value="FedEx">FedEx</option>' +
            '<option value="UPS">UPS</option>' +
            '<option value="TNT">TNT</option>' +
            '<option value="SF Express">SF Express</option>' +
            '<option value="JNE / Kurir Lokal">JNE / Kurir Lokal</option>' +
            '<option value="Lainnya">Lainnya</option>' +
          '</select></label>' +
          '<label class="field"><span>Tanggal Kirim (wajib)</span><input type="date" id="shipDate" value="' + today() + '" required></label>' +
        '</div>' +
        '<label class="field"><span>Nomor RWBILL / AWB (wajib)</span><input type="text" id="shipAwbNo" placeholder="mis. 7748 9201 3845" autocomplete="off" required></label>' +
        '<label class="field"><span>File Bukti RWBILL / AWB — PDF atau Foto Resi (wajib)</span><input type="file" id="shipAwbFile" accept=".pdf,.jpg,.jpeg,.png,.webp,image/*" required>' +
          '<span class="small muted" style="font-weight:400">Unggah PDF/foto Airway Bill (RWBILL) sebagai bukti resmi pengiriman ke buyer.</span></label>' +
        renderMultiFileQueueHtml({
          id: 'shipExtraFiles',
          title: 'Dokumen Penunjang Lainnya',
          hint: 'opsional · Invoice, Packing List, Submission Form, Foto Paket · bisa tambah 1 per 1',
          accept: '.pdf,.jpg,.jpeg,.png,.webp,.xlsx,.xls,.csv,.doc,.docx,image/*'
        }) +
        '<label class="field"><span>Catatan Pengiriman (opsional)</span><textarea id="shipNote" rows="2" placeholder="mis. Dikirim ke kantor Loblaw Toronto, Attn: Tech Designer"></textarea></label>' +
        '<div class="row mt"><button class="btn ok" type="submit" id="shipSubmitBtn">✓ Konfirmasi Terkirim &amp; Simpan Bukti</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
      var qShipExtra = bindMultiFileQueue('shipExtraFiles');
      document.getElementById('decShipForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var awbNo = document.getElementById('shipAwbNo').value.trim();
        var awbInput = document.getElementById('shipAwbFile');
        var awbFileObj = awbInput && awbInput.files ? awbInput.files[0] : null;
        if (!awbNo) { toast('Nomor RWBILL / AWB wajib diisi'); return; }
        if (!awbFileObj) { toast('File bukti RWBILL / AWB wajib dilampirkan'); return; }
        var courier = document.getElementById('shipCourier').value;
        var shipDate = document.getElementById('shipDate').value || today();
        var note = document.getElementById('shipNote').value.trim();
        var extraFiles = qShipExtra.getFiles();
        var btn = document.getElementById('shipSubmitBtn');
        if (btn) { btn.disabled = true; btn.textContent = 'Menyimpan RWBILL & dokumen…'; }

        Promise.all([
          fileToShipmentPayload(awbFileObj, 'RWBILL / AWB'),
          Promise.all(extraFiles.map(function (f) { return fileToShipmentPayload(f, 'Dokumen Penunjang'); }))
        ]).then(function (pair) {
          var payload = {
            srId: s.id,
            courier: courier,
            awbNumber: awbNo,
            shippedDate: shipDate,
            note: note,
            byUser: state.user ? state.user.name : 'Marketing',
            awbFile: pair[0],
            extraDocs: (pair[1] || []).filter(Boolean)
          };
          if (state.backendOnline && typeof fetch === 'function') {
            return fetch('/api/sr/shipment', {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(payload)
            }).then(function (r) { return r.json(); });
          }
          throw new Error('Offline');
        }).then(function (res) {
          if (!res.ok) {
            if (btn) { btn.disabled = false; btn.textContent = '✓ Konfirmasi Terkirim & Simpan Bukti'; }
            toast(res.error || 'Gagal menyimpan bukti pengiriman');
            return;
          }
          if (res.state) applyServerSnapshot(res.state);
          closeModal();
          render();
          toast('Sample ' + s.id + ' berstatus Terkirim (RWBILL/AWB ' + awbNo + ' tersimpan)');
        }).catch(function () {
          if (btn) { btn.disabled = false; btn.textContent = '✓ Konfirmasi Terkirim & Simpan Bukti'; }
          toast('Gagal terhubung ke server backend untuk menyimpan berkas RWBILL/AWB.');
        });
      });
      return;
    }

    modal('<h2>Keputusan ' + esc(decision) + ' · ' + esc(s.id) + '</h2>' +
      '<form id="decForm" class="grid"><label class="field"><span>Catatan alasan (wajib, D-03)</span><textarea id="decNote" rows="3" required></textarea></label>' +
      '<div class="row"><button class="btn ' + (decision === 'TAHAN' ? 'warn' : 'ng') + '" type="submit">Simpan keputusan</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    document.getElementById('decForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var note = document.getElementById('decNote').value.trim();
      s.decision = decision;
      s.decisionNote = note;
      if (decision === 'TAHAN') s.heldSince = today();
      if (decision === 'TOLAK') { s.status = 'Diterima sample'; s.heldSince = null; }
      s.history.push({ status: decision, by: state.user.name, at: now(), note: note });
      logAudit('Keputusan ' + decision, s.id);
      closeModal();
      render();
      toast('Keputusan ' + decision + ' disimpan');
    });
  }

  function receiptDecide(id, decision) {
    var r = state.receipts.filter(function (x) { return x.id === id; })[0];
    if (!r) return;
    modal('<h2>Keputusan ' + esc(decision) + ' · ' + esc(id) + '</h2><form id="rdForm" class="grid"><label class="field"><span>Catatan alasan (wajib, D-03)</span><textarea id="rdNote" rows="3" required></textarea></label>' +
      '<div class="row"><button class="btn primary" type="submit">Simpan</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    document.getElementById('rdForm').addEventListener('submit', function (e) {
      e.preventDefault();
      r.decision = decision;
      r.note = document.getElementById('rdNote').value.trim();
      r.heldSince = decision === 'TAHAN' ? (r.heldSince || today()) : null;
      logAudit('Keputusan penerimaan ' + decision, id);
      closeModal();
      render();
      toast('Keputusan disimpan');
    });
  }

  // ------------------------------------------------------------------ UI-06 PO dan revisi
  function viewPo() {
    var canUpload = canAct('po', 'upload');
    if (state.poTab === 'upload' && !canUpload) state.poTab = 'list';
    var permLabel = { view: 'Lihat Saja', upload: 'Unggah PO / PDF', activate: 'Aktifkan Revisi', full: 'Unggah & Aktifkan' }[rolePerm('po')] || rolePerm('po');
    var tabs = [['list', 'PO dan revisi (' + state.pos.length + ')'], ['tools', 'Validasi UPC & Ukuran']];
    if (canUpload) tabs.splice(1, 0, ['upload', '+ Unggah Excel / PDF']);
    return '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
        '<div class="tabs" style="margin-bottom:0">' + tabs.map(function (t) { return '<button class="tab' + (state.poTab === t[0] ? ' active' : '') + '" data-act="poTab" data-arg="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
        '<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap">' +
          '<span class="badge info">Hak Akses: ' + esc(permLabel) + '</span>' +
          (role() === 'admin' && rolePerm('po') === 'view' ? '<button type="button" class="btn sm" data-act="go" data-arg="settings" title="Buka Matriks Hak Akses untuk memberi Admin izin Unggah & Aktifkan">⚙ Atur Hak Akses</button>' : '') +
        '</div>' +
      '</div>' +
      (state.poTab === 'upload' && canUpload ? poUploadView() : state.poTab === 'tools' ? poToolsView() : poListView());
  }

  function inferVpoPrefix(po) {
    var v = String((po && (po.vpoNumber || po.poNumber)) || '').toUpperCase().trim();
    var m = v.match(/^(\d+[A-Z])\b/);
    return m ? m[1] : '';
  }

  function vpoSortOrder(po) {
    var order = ['1A', '2A', '3A', '5A', '1K', '2K', '3K', '4L', '5L', '7L', '8L'];
    var pref = inferVpoPrefix(po);
    var idx = order.indexOf(pref);
    return (idx >= 0 ? String(idx).padStart(2, '0') : '99') + '_' + String((po && (po.vpoNumber || po.poNumber)) || '');
  }

  function latestReceiptForPoNumber(poNumber) {
    var list = (state.receipts || []).filter(function (r) { return r.poNumber === poNumber; });
    var accepted = list.filter(function (r) { return r.decision === 'TERIMA'; })[0];
    return accepted || list[0] || null;
  }

  function renderJobBomPills(jobPos, buyer) {
    var labels = bomPresetFor(buyer, jobPos);
    if (!labels.length) return '';
    var prefixes = jobPos.map(inferVpoPrefix);
    return '<div class="bom-pills">' + labels.map(function (lbl) {
      var code = String(lbl.code || '').split('-')[0];
      var done = !!code && prefixes.indexOf(code) !== -1;
      return '<span class="bom-pill ' + (done ? 'done' : 'pending') + '">' + (done ? '✓ ' : '○ ') +
        (lbl.code ? esc(lbl.code) + ' ' : '') + esc(lbl.name) + '</span>';
    }).join('') + '</div>';
  }

  function poFilteredRows() {
    var ps = state.poSearch || { q: '', buyer: '', status: '', mode: '' };
    var out = [];
    state.pos.forEach(function (p) {
      var pls = packingListsForPo(p);
      var m = R.matchPoQuery(p, ps.q, ps, pls);
      if (m.ok) out.push({ po: p, hits: m.hits, pls: pls });
    });
    return out;
  }

  function poSearchBar(matchedCount) {
    var ps = state.poSearch || { q: '', buyer: '', status: '', mode: '' };
    var buyers = [];
    state.pos.forEach(function (p) { if (p.buyer && buyers.indexOf(p.buyer) === -1) buyers.push(p.buyer); });
    if (!buyers.length) buyers = ['Joe Fresh', "Carter's COM"];
    var hasFilter = !!(ps.q || ps.buyer || ps.status || ps.mode);
    return '<div class="po-search-bar card mb">' +
      '<div class="po-search-grid">' +
      '<div class="po-search-input-wrap">' +
      '<span class="po-search-ico">🔍</span>' +
      '<input type="search" id="poSearchQ" value="' + esc(ps.q || '') + '" placeholder="Cari Job, VPO, Buyer PO, Style, Warna, Supplier, atau UPC/GTIN..." autocomplete="off">' +
      '<button type="button" id="poClearBtn" class="btn sm po-clear-btn" data-act="resetPoSearch" title="Reset pencarian & filter"' + (hasFilter ? '' : ' style="display:none"') + '>✕</button>' +
      '</div>' +
      '<div class="po-filter-row">' +
      '<select id="poFilterBuyer" aria-label="Filter Buyer"><option value="">Semua Buyer</option>' +
      buyers.map(function (b) { return '<option value="' + esc(b) + '"' + (ps.buyer === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') +
      '</select>' +
      '<select id="poFilterStatus" aria-label="Filter Status">' +
      '<option value=""' + (!ps.status ? ' selected' : '') + '>Semua Status</option>' +
      '<option value="pending"' + (ps.status === 'pending' ? ' selected' : '') + '>Menunggu aktivasi</option>' +
      '<option value="active"' + (ps.status === 'active' ? ' selected' : '') + '>Aktif</option>' +
      '<option value="hasPl"' + (ps.status === 'hasPl' ? ' selected' : '') + '>Ada Packing List</option>' +
      '<option value="noPl"' + (ps.status === 'noPl' ? ' selected' : '') + '>Belum ada Packing List</option>' +
      '</select>' +
      '<select id="poFilterMode" aria-label="Filter Mode">' +
      '<option value=""' + (!ps.mode ? ' selected' : '') + '>Semua Mode</option>' +
      '<option value="barcode"' + (ps.mode === 'barcode' ? ' selected' : '') + '>Barcode</option>' +
      '<option value="visual"' + (ps.mode === 'visual' ? ' selected' : '') + '>Visual Non-Barcode</option>' +
      '</select>' +
      '</div>' +
      '<span id="poCountLabel" class="badge po-count-label"><strong>' + matchedCount + '</strong> / ' + state.pos.length + ' VPO</span>' +
      '</div></div>';
  }

  function poCompactList(matched) {
    var canUpload = canAct('po', 'upload');
    var canActivate = canAct('po', 'activate');
    if (!matched.length) {
      return '<div class="card empty-state">' +
        '<div class="empty-icon">🔍</div>' +
        '<h3>Tidak Ada VPO yang Cocok</h3>' +
        '<p class="small muted">Coba ubah kata kunci pencarian atau reset filter untuk melihat seluruh daftar PO.</p>' +
        '<button class="btn sm primary mt" data-act="resetPoSearch">Reset Pencarian</button>' +
        '</div>';
    }

    var grouped = {};
    var groupOrder = [];
    matched.forEach(function (entry) {
      var key = (entry.po.jobCode || '').trim() || '(PO Tunggal / Tanpa Kode Job)';
      if (!grouped[key]) { grouped[key] = []; groupOrder.push(key); }
      grouped[key].push(entry);
    });

    return groupOrder.map(function (jobKey) {
      var entries = grouped[jobKey].slice().sort(function (a, b) {
        return vpoSortOrder(a.po).localeCompare(vpoSortOrder(b.po));
      });
      var isSingle = jobKey === '(PO Tunggal / Tanpa Kode Job)';
      var allJobPos = isSingle
        ? entries.map(function (e) { return e.po; })
        : state.pos.filter(function (x) { return (x.jobCode || '').trim() === jobKey; });
      var first = allJobPos[0] || entries[0].po;
      var styles = [];
      allJobPos.forEach(function (x) { if (x.style && styles.indexOf(x.style) === -1) styles.push(x.style); });
      var pendingInJob = entries.filter(function (e) {
        return (e.po.revisions || []).some(function (x) { return x.status === 'Menunggu aktivasi'; });
      });
      var receivedInJob = allJobPos.filter(function (x) {
        var rc = latestReceiptForPoNumber(x.poNumber);
        return rc && rc.decision === 'TERIMA';
      }).length;
      var plCountInJob = allJobPos.reduce(function (acc, x) { return acc + packingListsForPo(x).length; }, 0);

      return '<div class="job-group">' +
        '<div class="job-head"><div>' +
        '<div class="row" style="gap:6px;align-items:center;flex-wrap:wrap"><h2 style="margin:0">' + (isSingle ? 'PO Tanpa Kode Job' : 'Job ' + esc(jobKey)) + '</h2>' +
        '<span class="badge info">' + entries.length + (entries.length !== allJobPos.length ? '/' + allJobPos.length : '') + ' VPO</span>' +
        '<span class="badge">' + esc(first.buyer) + '</span>' +
        (styles.length ? '<span class="badge">Style: ' + esc(styles.join(', ')) + '</span>' : '') +
        '<span class="badge ' + (receivedInJob === allJobPos.length && allJobPos.length ? 'ok' : (receivedInJob > 0 ? 'warn' : '')) + '">Gudang: ' + receivedInJob + '/' + allJobPos.length + ' TERIMA</span>' +
        (plCountInJob > 0 ? '<span class="badge">' + plCountInJob + ' PL</span>' : '') +
        '</div>' + renderJobBomPills(allJobPos, first.buyer) + '</div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
        (canActivate && pendingInJob.length > 1 ? '<button class="btn sm ok" data-act="poActivateJob" data-arg="' + esc(jobKey) + '">✓ Aktifkan Semua (' + pendingInJob.length + ')</button>' : '') +
        (canUpload && !isSingle ? '<button class="btn sm primary" data-act="addVpoToJob" data-arg="' + esc(jobKey) + '">+ Tambah VPO ke Job ini</button>' : '') +
        '</div>' +
        '</div>' +

        '<div class="vpo-list-wrap"><table class="vpo-compact-table"><thead><tr>' +
        '<th>VPO</th><th>Jenis Label</th><th>Supplier</th><th>SKU &amp; Qty</th><th>Mode</th><th>Revisi</th><th>Gudang</th><th>Packing List</th><th></th>' +
        '</tr></thead><tbody>' +
        entries.map(function (entry) {
          var p = entry.po;
          var pls = entry.pls;
          var hits = entry.hits || [];
          var pending = (p.revisions || []).filter(function (x) { return x.status === 'Menunggu aktivasi'; })[0];
          var isBarcode = R.isBarcodeLabelType(p.labelType, p.hasBarcode, p.buyer);
          var claimDays = p.claimWindowDays || 5;
          var totalQty = (p.items || []).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
          var itemCount = (p.items || []).length;
          var rcv = latestReceiptForPoNumber(p.poNumber);
          var isReceivedOk = rcv && rcv.decision === 'TERIMA';
          var rcvBadge = rcv
            ? decisionBadge(rcv.decision) + '<div class="small muted">' + esc(rcv.date) + '</div>'
            : '<span class="badge">Belum terima</span>';
          var plBadge = pls.length
            ? (function () {
                if (isReceivedOk) {
                  return '<span class="badge ok">✓ ' + pls.length + ' PL</span><div class="small muted">' + esc(pls[0].receivedDate || '') + '</div>';
                }
                var c = formatClaimUi(pls[0].receivedDate, claimDays);
                return '<span class="badge ' + c.tone + '" title="Batas klaim supplier: ' + esc(c.label) + '">' + pls.length + ' PL · ' + esc(c.deadline) + '</span>';
              })()
            : '<span class="small muted">Belum ada</span>';
          var hitHtml = hits.length
            ? '<div class="vpo-hit-note">cocok: ' + hits.slice(0, 2).map(function (h) {
                return esc((h.color ? h.color + ' · ' : '') + h.size);
              }).join(', ') + (hits.length > 2 ? ' (+' + (hits.length - 2) + ')' : '') + '</div>'
            : '';

          return '<tr class="vpo-compact-row" data-act="openPoDetail" data-arg="' + esc(p.poNumber) + '">' +
            '<td data-label="VPO"><strong>' + esc(p.vpoNumber || p.poNumber) + '</strong>' +
            (p.buyerPo ? '<div class="small muted">PO# ' + esc(p.buyerPo) + '</div>' : '') + hitHtml + '</td>' +
            '<td data-label="Jenis Label"><strong>' + esc(p.labelType) + '</strong><div class="small muted">' + esc(p.color || '-') + '</div></td>' +
            '<td data-label="Supplier" class="small">' + esc(p.supplier) + '<div class="muted">klaim ' + claimDays + ' hr</div></td>' +
            '<td data-label="SKU & Qty"><strong>' + totalQty.toLocaleString('id-ID') + ' pcs</strong><div class="small muted">' + itemCount + ' SKU</div></td>' +
            '<td data-label="Mode"><span class="badge ' + (isBarcode ? 'info' : '') + '">' + (isBarcode ? 'Barcode' : 'Visual') + '</span></td>' +
            '<td data-label="Revisi">' + (pending
              ? '<span class="badge warn">' + esc(pending.rev) + ' · Menunggu</span>'
              : '<span class="badge ok">' + esc(p.activeRevision) + ' · Aktif</span>') + '</td>' +
            '<td data-label="Gudang">' + rcvBadge + '</td>' +
            '<td data-label="Packing List">' + plBadge + '</td>' +
            '<td class="vpo-detail-cell">' +
            (canActivate && pending ? '<button type="button" class="btn sm ok" data-act="poActivate" data-arg="' + esc(p.poNumber) + '" style="margin-right:8px">✓ Aktifkan ' + esc(pending.rev) + '</button>' : '') +
            '<span class="vpo-detail-link">Detail ›</span></td>' +
            '</tr>';
        }).join('') +
        '</tbody></table></div></div>';
    }).join('');
  }

  function poDetailView(p) {
    var canActivate = canAct('po', 'activate');
    var canUpload = canAct('po', 'upload');
    var canUploadPl = canUpload || canAct('scan', 'act');
    var pending = (p.revisions || []).filter(function (x) { return x.status === 'Menunggu aktivasi'; })[0];
    var isBarcode = R.isBarcodeLabelType(p.labelType, p.hasBarcode, p.buyer);
    var pls = packingListsForPo(p);
    var rcv = latestReceiptForPoNumber(p.poNumber);
    var isReceivedOk = rcv && rcv.decision === 'TERIMA';
    var claimDays = p.claimWindowDays || 5;
    var hasPendingUpc = (p.items || []).some(function (i) { return i.upcStatus === 'PENDING_LAYOUT' || i.upc === 'PENDING_LAYOUT'; });
    var tab = state.poDetailTab || 'summary';
    var items = p.items || [];
    var totalQty = items.reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);

    // Navigasi VPO sebelumnya / berikutnya dalam Job yang sama (terurut sesuai BOM)
    var siblings = (p.jobCode
      ? state.pos.filter(function (x) { return x.jobCode === p.jobCode; })
      : state.pos).slice().sort(function (a, b) { return vpoSortOrder(a).localeCompare(vpoSortOrder(b)); });
    var sibIdx = siblings.findIndex(function (x) { return x.poNumber === p.poNumber; });
    var prevPo = sibIdx > 0 ? siblings[sibIdx - 1] : null;
    var nextPo = (sibIdx !== -1 && sibIdx < siblings.length - 1) ? siblings[sibIdx + 1] : null;

    var pendingNotice = pending
      ? '<div class="notice warn mt"><strong>Revisi ' + esc(pending.rev) + ' menunggu aktivasi.</strong> Perubahan (M-09):<ul class="small">' +
        (pending.diff || []).map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' +
        (canActivate
          ? '<button class="btn primary sm" data-act="poActivate" data-arg="' + esc(p.poNumber) + '">Konfirmasi dan aktifkan ' + esc(pending.rev) + ' (L-09)</button>'
          : '<span class="small">Peran Anda belum memiliki izin "Aktifkan revisi" pada Matriks Hak Akses.</span>') +
        '</div>'
      : '';

    var tabBody = '';
    if (tab === 'summary') {
      // Ringkasan qty per warna
      var byColor = {};
      var colorOrder = [];
      items.forEach(function (it) {
        var c = it.color || p.color || '-';
        if (!byColor[c]) { byColor[c] = { sizes: 0, qty: 0, sizeList: [] }; colorOrder.push(c); }
        byColor[c].sizes += 1;
        byColor[c].qty += Number(it.qty) || 0;
        if (it.size && byColor[c].sizeList.indexOf(it.size) === -1) byColor[c].sizeList.push(it.size);
      });
      tabBody =
        '<div class="metric-grid mb">' +
        '<div class="metric"><span>Total SKU / Baris</span><strong>' + items.length + ' SKU</strong></div>' +
        '<div class="metric"><span>Total Kuantitas</span><strong>' + totalQty.toLocaleString('id-ID') + ' pcs</strong></div>' +
        '<div class="metric"><span>Penerimaan Gudang</span><strong>' + (rcv ? esc(rcv.decision) + ' (' + esc(rcv.date) + ')' : 'Belum diterima') + '</strong></div>' +
        '<div class="metric"><span>Packing List &amp; Revisi</span><strong>' + pls.length + ' PL · ' + esc(p.activeRevision) + '</strong></div>' +
        '</div>' +
        '<h3>Ringkasan per Warna & Ukuran</h3>' +
        '<div class="table-wrap"><table><thead><tr><th>Warna</th><th>Jumlah Baris</th><th>Cakupan Ukuran</th><th>Total Qty</th></tr></thead><tbody>' +
        (colorOrder.length ? colorOrder.map(function (c) {
          var g = byColor[c];
          return '<tr><td><strong>' + esc(c) + '</strong></td><td>' + g.sizes + '</td><td class="small">' + esc(g.sizeList.join(', ')) + '</td><td><strong>' + g.qty.toLocaleString('id-ID') + '</strong></td></tr>';
        }).join('') : '<tr><td colspan="4" class="muted">Belum ada item.</td></tr>') +
        '</tbody></table></div>' +
        pendingNotice;
    } else if (tab === 'items') {
      var distinctColors = [];
      items.forEach(function (it) {
        var c = it.color || p.color || '';
        if (c && distinctColors.indexOf(c) === -1) distinctColors.push(c);
      });
      var selCol = state.poDetailColor || '';
      if (selCol && distinctColors.indexOf(selCol) === -1) selCol = '';
      var visItems = selCol
        ? items.filter(function (it) { return (it.color || p.color || '') === selCol; })
        : items;
      var hl = state.poHighlight || [];

      tabBody =
        (distinctColors.length > 1
          ? '<div class="row mb" style="gap:6px;flex-wrap:wrap"><span class="small muted">Filter warna:</span>' +
            '<button class="btn sm' + (!selCol ? ' primary' : '') + '" data-act="poDetailColor" data-arg="">Semua (' + items.length + ')</button>' +
            distinctColors.map(function (c) {
              return '<button class="btn sm' + (selCol === c ? ' primary' : '') + '" data-act="poDetailColor" data-arg="' + esc(c) + '">' + esc(c) + '</button>';
            }).join('') + '</div>'
          : '') +
        (hl.length ? '<div class="notice small mb">Menyorot baris yang cocok dengan pencarian kode: <code>' + esc(hl.join(', ')) + '</code></div>' : '') +
        '<div class="table-wrap"><table><thead><tr><th>Warna</th><th>Ukuran</th><th>UPC / Status</th><th>GTIN-14</th><th>Qty</th></tr></thead><tbody>' +
        visItems.map(function (i) {
          var st = i.upcStatus || (i.upc === 'PENDING_LAYOUT' ? 'PENDING_LAYOUT' : i.upc === 'NON_BARCODE' ? 'NON_BARCODE' : 'VALID');
          var upcCell = st === 'PENDING_LAYOUT'
            ? '<span class="badge warn">Menunggu Proof PDF</span>'
            : st === 'NON_BARCODE'
              ? '<span class="badge info">Non-Barcode (Visual)</span>'
              : '<code>' + esc(i.upc) + '</code>';
          var isHit = hl.length && hl.some(function (code) {
            return (i.upc && String(i.upc) === code) || (i.caseUpc && String(i.caseUpc) === code) || (i.masterUpc && String(i.masterUpc) === code);
          });
          return '<tr' + (isHit ? ' class="row-highlight"' : '') + '><td class="small">' + esc(i.color || p.color || '-') + '</td><td><strong>' + esc(i.size) + '</strong></td><td>' + upcCell + '</td><td class="small"><code>' + esc(i.masterUpc || i.caseUpc || '-') + '</code></td><td>' + Number(i.qty || 0).toLocaleString('id-ID') + '</td></tr>';
        }).join('') +
        '</tbody></table></div>';
    } else if (tab === 'pl') {
      tabBody =
        (pls.length
          ? '<div class="table-wrap"><table><thead><tr><th>SJ / PL#</th><th>Tgl Terima</th><th>Total Qty</th><th>Status / Batas Klaim</th></tr></thead><tbody>' +
            pls.map(function (pl) {
              var cInfo = formatClaimUi(pl.receivedDate, claimDays);
              var claimCell = isReceivedOk
                ? '<span class="badge ok">✓ Sudah TERIMA (' + esc(rcv.date) + ')</span><div class="small muted">Batas klaim: ' + esc(cInfo.deadline) + '</div>'
                : '<span class="badge ' + cInfo.tone + '">' + esc(cInfo.label) + '</span>';
              return '<tr><td><strong>' + esc(pl.dnNumber || pl.plNumber || pl.id) + '</strong><div class="small muted">' + esc(pl.fileName || '') + '</div></td><td>' + esc(pl.receivedDate) + '</td><td>' + Number(pl.totalQty || 0).toLocaleString('id-ID') + ' pcs</td><td>' + claimCell + '</td></tr>';
            }).join('') + '</tbody></table></div>'
          : '<div class="empty-state"><p class="small muted">Belum ada Packing List / Surat Jalan diunggah untuk VPO ini.</p>' +
            (canUploadPl ? '<button class="btn sm primary mt" data-act="openPlModal" data-arg="' + esc(p.poNumber) + '">📦 Unggah Packing List</button>' : '') +
            '</div>');
    } else {
      tabBody =
        '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Rev</th><th>Tanggal</th><th>Status</th><th>Oleh & Berkas</th></tr></thead><tbody>' +
        (p.revisions || []).map(function (v) {
          var cls = v.status === 'Aktif' ? 'ok' : v.status === 'Menunggu aktivasi' ? 'warn' : '';
          return '<tr><td>' + esc(v.rev) + '</td><td>' + esc(v.date) + '</td><td><span class="badge ' + cls + '">' + esc(v.status) + '</span></td><td class="small">' + esc(v.by) + (v.file ? '<br>' + esc(v.file) : '') + (v.fileHash ? '<br><code style="font-size:10px;color:#64748b">SHA256: ' + esc(v.fileHash) + '</code>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        pendingNotice;
    }

    return '<div class="po-detail-nav mb">' +
      '<button class="btn sm" data-act="closePoDetail">← Kembali ke daftar</button>' +
      '<div class="small muted po-breadcrumb">' + (p.jobCode ? 'Job <strong>' + esc(p.jobCode) + '</strong>' : 'PO Tunggal') + ' › <strong>' + esc(p.vpoNumber || p.poNumber) + '</strong></div>' +
      '<div class="row" style="gap:6px">' +
      '<button class="btn sm" data-act="switchPoDetail" data-arg="' + esc(prevPo ? prevPo.poNumber : '') + '"' + (prevPo ? '' : ' disabled') + '>‹ Sebelumnya</button>' +
      '<button class="btn sm" data-act="switchPoDetail" data-arg="' + esc(nextPo ? nextPo.poNumber : '') + '"' + (nextPo ? '' : ' disabled') + '>Berikutnya ›</button>' +
      '</div></div>' +

      '<div class="card">' +
      '<div class="row between" style="gap:10px;flex-wrap:wrap">' +
      '<div>' +
      '<h2 style="margin:0">' + esc(p.vpoNumber || p.poNumber) + ' · <span style="font-weight:500;color:var(--muted)">' + esc(p.labelType) + '</span></h2>' +
      '<div class="small muted mt" style="margin-top:4px">' +
      (p.buyer ? '<strong>' + esc(p.buyer) + '</strong> · ' : '') +
      'Style: <strong>' + esc(p.style) + '</strong>' +
      (p.buyerPo ? ' · Buyer PO: <strong>' + esc(p.buyerPo) + '</strong>' : '') +
      ' · Supplier: <strong>' + esc(p.supplier) + '</strong> (klaim maks ' + claimDays + ' hr)' +
      ' · Warna: ' + esc(p.color) +
      (p.wave ? ' · ' + esc(p.wave) : '') +
      '</div></div>' +
      '<div class="row" style="gap:6px;flex-wrap:wrap">' +
      '<span class="badge ' + (isBarcode ? 'info' : '') + '">' + (isBarcode ? 'Barcode' : 'Visual Non-Barcode') + '</span>' +
      (hasPendingUpc ? '<span class="badge warn">Butuh Konfirmasi Proof</span>' : '') +
      (pending
        ? '<span class="badge warn">Rev ' + esc(pending.rev) + ' · Menunggu aktivasi</span>'
        : '<span class="badge ok">Rev ' + esc(p.activeRevision) + ' · Aktif</span>') +
      '</div></div>' +

      '<div class="row mt" style="gap:6px;flex-wrap:wrap">' +
      (canUploadPl ? '<button class="btn sm" data-act="openPlModal" data-arg="' + esc(p.poNumber) + '">📦 Unggah Packing List</button>' : '') +
      (canUpload ? '<button class="btn sm" data-act="openPoRevUpload" data-arg="' + esc(p.poNumber) + '">⬆ Unggah Revisi</button>' : '') +
      (pending && canActivate ? '<button class="btn primary sm" data-act="poActivate" data-arg="' + esc(p.poNumber) + '">✓ Aktifkan ' + esc(pending.rev) + '</button>' : '') +
      (canAct('scan', 'act') && !isReceivedOk ? '<button class="btn ok sm" data-act="openScanForPo" data-arg="' + esc(p.poNumber) + '">▣ Scan Penerimaan di Gudang →</button>' : '') +
      '</div>' +

      '<div class="tabs po-detail-tabs mt">' +
      '<button class="tab' + (tab === 'summary' ? ' active' : '') + '" data-act="poDetailTab" data-arg="summary">Ringkasan</button>' +
      '<button class="tab' + (tab === 'items' ? ' active' : '') + '" data-act="poDetailTab" data-arg="items">Item (' + items.length + ')</button>' +
      '<button class="tab' + (tab === 'pl' ? ' active' : '') + '" data-act="poDetailTab" data-arg="pl">Packing List (' + pls.length + ')</button>' +
      '<button class="tab' + (tab === 'rev' ? ' active' : '') + '" data-act="poDetailTab" data-arg="rev">Riwayat Revisi (' + (p.revisions || []).length + ')</button>' +
      '</div>' +

      '<div class="mt">' + tabBody + '</div>' +
      '</div>';
  }

  function poListView() {
    var canUpload = canAct('po', 'upload');
    if (!state.pos.length) {
      return '<div class="card"><p class="muted">Belum ada data PO / VPO terdaftar di sistem.</p>' +
        (canUpload ? '<button class="btn primary mt" data-act="poTab" data-arg="upload">+ Daftarkan Job / VPO Baru & Unggah Excel / PDF</button>' : '<p class="small muted">Silakan minta bagian Purchasing / Admin untuk mengunggah PO baru.</p>') +
        '</div>';
    }
    if (state.poDetail) {
      var target = findPo(state.poDetail);
      if (target) return poDetailView(target);
      state.poDetail = null;
    }
    var matched = poFilteredRows();
    return poSearchBar(matched.length) +
      '<div id="poListContainer">' + poCompactList(matched) + '</div>';
  }

  function poUploadView() {
    var adapters = (state.settings && Array.isArray(state.settings.adapters) && state.settings.adapters.length) ? state.settings.adapters : D.SETTINGS.adapters;
    var suppliers = Object.keys(D.CLAIM_WINDOWS || {}).concat(['Avery Dennison']);
    var uniqSuppliers = [];
    suppliers.forEach(function (s) {
      var label = s === 'r-pac' ? 'r-pac' : s === 'nexgen' ? 'Nexgen Packaging' : s === 'trimco' ? 'Trimco' : s === 'ceka' ? 'Ceka' : s === 'avery' ? 'Avery Dennison' : s;
      if (uniqSuppliers.indexOf(label) === -1) uniqSuppliers.push(label);
    });
    var pf = state.poPrefill || {};
    return '<div class="card"><h2>Daftarkan Job & VPO / Unggah Order Form (.xlsx/.xls/.zip/.csv) & Proof PDF (L-08)</h2>' +
      '<div class="notice small mb"><strong>Parser Multi-Buyer & Multi-Format Aktif:</strong> Mendukung Excel OOXML (<code>.xlsx</code>), Excel Binary BIFF8 (<code>.xls</code>), Arsip <code>.zip</code> Packing List, CSV, Matrix horizontal Carter\'s <code>MIX</code>, PO Sheet Loblaw PDF, dan PI r-pac/Nexgen PDF. Untuk PDF terproteksi (<code>PA000*</code> / <code>4L-*</code>), gunakan pratinjau PDF di bawah untuk mengonfirmasi UPC secara manual.</div>' +
      '<form id="upForm" class="grid g2">' +
      '<label class="field"><span>Pilih PO / VPO Lama atau Buat Baru</span><select id="upPo">' +
      '<option value="__NEW__">+ Daftarkan VPO / PO Baru</option>' +
      state.pos.map(function (p) { return '<option value="' + esc(p.poNumber) + '"' + (pf.revPoNumber === p.poNumber ? ' selected' : '') + '>' + (p.jobCode ? '[' + esc(p.jobCode) + '] ' : '') + esc(p.vpoNumber || p.poNumber) + ' · ' + esc(p.buyer) + ' (' + esc(p.labelType) + ')</option>'; }).join('') +
      '</select></label>' +
      '<div class="field"><div class="row between"><span>Adapter buyer dan jenis label (M-11, M-12)</span><button class="btn sm" type="button" data-act="newAdapter" style="padding:2px 8px;font-size:11px">+ Tambah Pilihan</button></div><select id="upAdapter">' +
      (function () {
        var exactIdx = -1;
        if (pf.buyer && pf.labelType) {
          exactIdx = adapters.findIndex(function (ad) { return ad.indexOf(pf.buyer) !== -1 && ad.indexOf(pf.labelType) !== -1; });
        }
        return adapters.map(function (ad, idx) {
          var sel = exactIdx !== -1 ? idx === exactIdx : (pf.buyer && ad.indexOf(pf.buyer) !== -1 && idx === adapters.findIndex(function (x) { return x.indexOf(pf.buyer) !== -1; }));
          return '<option value="' + esc(ad) + '"' + (sel ? ' selected' : '') + '>' + esc(ad) + '</option>';
        }).join('');
      })() +
      '</select></div>' +
      '<div id="newPoFields" class="grid g2" style="grid-column:1 / -1">' +
      '<label class="field"><span>Kode Job Style (mis. 2615-1031)</span><input type="text" id="upJob" value="' + esc(pf.jobCode || '') + '" placeholder="mis. 2615-1031 atau 2615-1102"></label>' +
      '<label class="field"><span>Nomor VPO / PO Baru <span class="badge info" style="font-size:10px;padding:1px 6px">Wajib</span></span><input type="text" id="upNewPo" placeholder="mis. 1K-101031-1 atau 8L-101102-1" required></label>' +
      '<label class="field"><span>Buyer PO# / Master PO# (opsional)</span><input type="text" id="upBuyerPo" placeholder="mis. 4885179368 atau 54379573"></label>' +
      '<label class="field"><span>Wave / Pengiriman</span><select id="upWave"><option value="Wave 1">Wave 1</option><option value="Wave 2">Wave 2</option><option value="Wave 3">Wave 3</option><option value="REORDER">REORDER</option></select></label>' +
      '<label class="field"><span>Supplier</span><input type="text" id="upSupplier" list="dlSuppliers" value="r-pac" placeholder="mis. r-pac / Nexgen Packaging / Ceka" required>' +
      '<datalist id="dlSuppliers">' + uniqSuppliers.map(function (s) { return '<option value="' + esc(s) + '">'; }).join('') + '</datalist></label>' +
      '<label class="field"><span>Batas Klaim Supplier (Hari)</span><input type="number" id="upClaimDays" min="1" max="30" value="3"></label>' +
      '<label class="field"><span>Style <span class="badge info" style="font-size:10px;padding:1px 6px">Wajib</span></span><input type="text" id="upStyle" value="' + esc(pf.style || '') + '" placeholder="mis. GJ26F18034 atau J26F18113" required></label>' +
      '<label class="field"><span>Warna (Color) <span class="badge info" style="font-size:10px;padding:1px 6px">Wajib</span></span><input type="text" id="upColor" value="' + esc(pf.color || '') + '" placeholder="mis. BLACK / BRIGHT WHITE atau NAVY" required></label>' +
      '<label class="field" style="grid-column:1 / -1"><span>Mode Verifikasi Gudang</span><select id="upHasBarcode">' +
      '<option value="auto">Otomatis sesuai Adapter Jenis Label (Rekomendasi)</option>' +
      '<option value="1">Pakai Barcode Scan (Hangtag / Price Ticket / Sticker / Carton)</option>' +
      '<option value="0">Non-Barcode (Main Label / Size Loop / Care Label Carter\'s → Visual + Foto)</option>' +
      '</select></label>' +
      '</div>' +
      '<div class="field"><span>Order Form / PI / PL (.xlsx, .xls, .zip, .csv)</span><div class="row" style="gap:6px"><input type="file" id="upXls" accept=".xlsx,.xls,.zip,.csv" style="flex:1;min-width:0"><button type="button" class="btn sm" id="btnClearXls" title="Kosongkan berkas Excel">✕ Hapus</button></div></div>' +
      '<div class="field"><span>PDF Layout Approval / PO Sheet / PI (.pdf)</span><div class="row" style="gap:6px"><input type="file" id="upPdf" accept=".pdf" style="flex:1;min-width:0"><button type="button" class="btn sm" id="btnClearPdf" title="Kosongkan berkas PDF">✕ Hapus</button></div></div>' +
      '<div id="pdfPreviewWrap" style="grid-column:1 / -1;display:none"></div>' +
      '<div id="manualUpcWrap" class="card" style="grid-column:1 / -1;background:#f8fafc;border-style:dashed">' +
      '<div class="row between"><div><strong>Konfirmasi / Input UPC Manual dari Proof PDF (L-06)</strong>' +
      '<div class="small muted">Gunakan bagian ini jika PDF Proof berbentuk gambar vektor / terkunci kata sandi agar tidak ada UPC fiktif.</div></div>' +
      '<button class="btn sm" type="button" id="btnAddManualUpc">+ Tambah Baris UPC</button></div>' +
      '<div id="manualUpcRows" class="grid mt"></div>' +
      '</div>' +
      '<div style="grid-column:1 / -1"><button class="btn primary" type="submit">Unggah dan validasi di Backend</button></div></form><div id="upResult" class="mt"></div></div>';
  }

  function poToolsView() {
    return '<div class="grid g2"><div class="card"><h2>Cek check digit UPC-A (L-02)</h2><form id="upcForm" class="row"><input type="text" id="upcIn" inputmode="numeric" placeholder="12 digit UPC" style="flex:1"><button class="btn primary" type="submit">Cek</button></form><div id="upcOut" class="mt"></div></div>' +
      '<div class="card"><h2>Normalisasi ukuran (L-03)</h2><form id="szForm" class="row"><input type="text" id="szIn" placeholder="mis. pre, nb, 3m, XL / TG" style="flex:1"><button class="btn primary" type="submit">Normalkan</button></form><div id="szOut" class="mt"></div>' +
      '<table class="mt"><thead><tr><th>Tertulis</th><th>Baku</th></tr></thead><tbody>' +
      [['PRE, p, pre', 'PRE'], ['NB, nb', 'NB'], ['3M, 3m', '3M'], ['XL / TG', 'XL']].map(function (x) { return '<tr><td>' + x[0] + '</td><td><strong>' + x[1] + '</strong></td></tr>'; }).join('') +
      '</tbody></table></div></div>';
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      if (!file) return resolve(null);
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || '');
        var idx = res.indexOf(',');
        resolve(idx !== -1 ? res.slice(idx + 1) : res);
      };
      reader.onerror = function (err) { reject(err); };
      reader.readAsDataURL(file);
    });
  }

  function inferClaimDays(supplier) {
    var s = String(supplier || '').toLowerCase();
    var map = D.CLAIM_WINDOWS || {};
    var matched = Object.keys(map).filter(function (k) { return s.indexOf(k) !== -1; })[0];
    return matched ? map[matched] : 5;
  }

  function addManualUpcRow(prefill) {
    var box = document.getElementById('manualUpcRows');
    if (!box) return;
    var row = document.createElement('div');
    row.className = 'form-row-responsive manual-upc-row';
    row.style.gap = '6px';
    row.innerHTML =
      '<input type="text" class="mu-color" placeholder="Warna (opsional, mis. BLACK)" value="' + esc((prefill && prefill.color) || '') + '" style="flex:1">' +
      '<input type="text" class="mu-size" placeholder="Ukuran (mis. M atau 12M)" value="' + esc((prefill && prefill.size) || '') + '" style="width:110px">' +
      '<input type="text" class="mu-upc" inputmode="numeric" placeholder="UPC 12 digit / GTIN-14" value="' + esc((prefill && prefill.upc) || '') + '" style="flex:1.4">' +
      '<button type="button" class="btn sm mu-del" title="Hapus baris">✕</button>';
    row.querySelector('.mu-del').addEventListener('click', function () { row.remove(); });
    box.appendChild(row);
  }

  function collectManualItems() {
    var list = [];
    document.querySelectorAll('#manualUpcRows .manual-upc-row').forEach(function (row) {
      var upc = (row.querySelector('.mu-upc').value || '').trim();
      var size = (row.querySelector('.mu-size').value || '').trim();
      var color = (row.querySelector('.mu-color').value || '').trim();
      if (upc && (size || color)) list.push({ color: color, size: R.normalizeSize(size || 'ALL'), upc: upc });
    });
    return list;
  }

  var poSearchTimer = null;

  function refreshPoListOnly() {
    var box = document.getElementById('poListContainer');
    if (!box) return;
    var matched = poFilteredRows();
    box.innerHTML = poCompactList(matched);
    var cnt = document.getElementById('poCountLabel');
    if (cnt) cnt.innerHTML = '<strong>' + matched.length + '</strong> / ' + state.pos.length + ' VPO';
    var clr = document.getElementById('poClearBtn');
    var ps = state.poSearch || {};
    if (clr) clr.style.display = (ps.q || ps.buyer || ps.status || ps.mode) ? '' : 'none';
  }

  function bindPo() {
    var sq = document.getElementById('poSearchQ');
    var fb = document.getElementById('poFilterBuyer');
    var fs = document.getElementById('poFilterStatus');
    var fm = document.getElementById('poFilterMode');
    if (sq) {
      sq.addEventListener('input', function () {
        state.poSearch.q = sq.value;
        clearTimeout(poSearchTimer);
        poSearchTimer = setTimeout(refreshPoListOnly, 200);
      });
    }
    if (fb) fb.addEventListener('change', function () { state.poSearch.buyer = fb.value; refreshPoListOnly(); });
    if (fs) fs.addEventListener('change', function () { state.poSearch.status = fs.value; refreshPoListOnly(); });
    if (fm) fm.addEventListener('change', function () { state.poSearch.mode = fm.value; refreshPoListOnly(); });

    var up = document.getElementById('upForm');
    var poSel = document.getElementById('upPo');
    var newPoBox = document.getElementById('newPoFields');
    if (poSel && newPoBox) {
      function toggleNewPoFields() {
        var isNew = poSel.value === '__NEW__';
        newPoBox.style.display = isNew ? '' : 'none';
        ['upNewPo', 'upSupplier', 'upStyle', 'upColor'].forEach(function (id) {
          var el = document.getElementById(id);
          if (el) el.required = isNew;
        });
      }
      poSel.addEventListener('change', toggleNewPoFields);
      toggleNewPoFields();
    }

    var supIn = document.getElementById('upSupplier');
    var claimIn = document.getElementById('upClaimDays');
    if (supIn && claimIn) {
      supIn.addEventListener('change', function () {
        claimIn.value = inferClaimDays(supIn.value);
      });
    }

    var addManualBtn = document.getElementById('btnAddManualUpc');
    if (addManualBtn) {
      addManualBtn.addEventListener('click', function () { addManualUpcRow(); });
    }

    function selectAdapterOption(adSel, target) {
      if (!adSel || !target) return false;
      var opts = Array.from(adSel.options);
      for (var i = 0; i < opts.length; i++) {
        if (opts[i].value.toLowerCase().indexOf(target.toLowerCase()) !== -1) {
          adSel.selectedIndex = i;
          return true;
        }
      }
      return false;
    }

    function tryAutoDetect(file) {
      if (!file || !file.name) return;
      var name = file.name;
      var jobIn = document.getElementById('upJob');
      var poIn = document.getElementById('upNewPo');
      var bpoIn = document.getElementById('upBuyerPo');
      var styleIn = document.getElementById('upStyle');
      var colorIn = document.getElementById('upColor');
      var supInput = document.getElementById('upSupplier');
      var adSel = document.getElementById('upAdapter');
      var detectedAny = false;

      var jobMatch = name.match(/\b(26\d{2}-\d{4})\b/);
      if (jobMatch && jobIn && !jobIn.value) {
        jobIn.value = jobMatch[1];
        detectedAny = true;
      }

      var vpoMatch = name.match(/\b([1-8][AKL]-\d{5,8}(?:-\d+)?)\b/i);
      if (vpoMatch && poIn && !poIn.value) {
        poIn.value = vpoMatch[1].toUpperCase();
        detectedAny = true;
      } else {
        var poMatch = name.match(/\b(19\d{6}|JF-\d{6}|488\d{7})\b/i);
        if (poMatch && poIn && !poIn.value) {
          poIn.value = poMatch[1].toUpperCase();
          detectedAny = true;
        }
      }

      var bpoMatch = name.match(/\b(488\d{7}|543\d{5})\b/);
      if (bpoMatch && bpoIn && !bpoIn.value) {
        bpoIn.value = bpoMatch[1];
        detectedAny = true;
      }

      var styleMatch = name.match(/\b([A-Z]{1,2}\d{2}[A-Z]\d{5}|[1-9][A-Z0-9]{6,8}|S[0-9][A-Z0-9]{7,9})\b/i);
      if (styleMatch && styleIn && (!styleIn.value || styleIn.value === '-')) {
        styleIn.value = styleMatch[1].toUpperCase();
        detectedAny = true;
      }

      if (colorIn && !colorIn.value) {
        if (/BLACK/i.test(name) && /WHITE/i.test(name)) { colorIn.value = 'BLACK / BRIGHT WHITE'; detectedAny = true; }
        else if (/JF\s*BLACK/i.test(name)) { colorIn.value = 'JF BLACK'; detectedAny = true; }
        else if (/\bNAVY\b/i.test(name)) { colorIn.value = 'NAVY'; detectedAny = true; }
        else if (/\bIVY\b/i.test(name)) { colorIn.value = 'IVY'; detectedAny = true; }
      }

      if (supInput) {
        if (/r-?pac/i.test(name)) { supInput.value = 'r-pac'; if (claimIn) claimIn.value = 3; }
        else if (/nexgen/i.test(name)) { supInput.value = 'Nexgen Packaging'; if (claimIn) claimIn.value = 5; }
        else if (/ceka/i.test(name)) { supInput.value = 'Ceka'; if (claimIn) claimIn.value = 7; }
      }

      if (adSel) {
        var targetAd = null;
        var curVpo = (poIn && poIn.value ? poIn.value.trim().toUpperCase() : '');
        if (/GTIN-PSTK/i.test(name)) targetAd = "Carter's · Ecom / Polybag";
        else if (/WMG-NMS|Carton/i.test(name)) targetAd = "Carter's · Carton Sticker";
        else if (/WAL/i.test(name)) targetAd = "Carter's · Waistband";
        else if (/WKT/i.test(name)) targetAd = "Carter's · Woven";
        else if (/Hangtag\s*International|CKT-?124058/i.test(name)) targetAd = "Carter's · Hangtag International";
        else if (/Hangtag\s*US|CKT/i.test(name)) targetAd = "Carter's · Hangtag US";
        else if (/Care\s*Label\s*International|GCL-?132679/i.test(name)) targetAd = "Carter's · Care Label International";
        else if (/GCL/i.test(name)) targetAd = "Carter's · Care Label";
        else if (/WHS/i.test(name)) targetAd = "Carter's · Hanger Sticker";
        else if (/Price\s*Ticket|5A-|4L-/i.test(name)) targetAd = "Joe Fresh · Size Loop";
        else if (/Care\s*Label|JF_CC|2A-|6L-/i.test(name)) targetAd = "Joe Fresh · Care Label";
        else if (/1A-|JF_PL1221/i.test(name)) targetAd = "Joe Fresh · Main Label";
        else if (/Hangtag|1K-|JF_PRT|2K-/i.test(name)) targetAd = "Joe Fresh · Hangtag (Price Ticket RFID)";
        else if (/7L-|8L-|JF_PCS/i.test(name) || (/488\d{7}/i.test(name) && (!curVpo || /^(7L|8L)-/.test(curVpo)))) targetAd = "Joe Fresh · Carton";
        else if (/Joe\s*Fresh|GJ26|J26/i.test(name)) targetAd = "Joe Fresh · Hangtag";
        if (targetAd && selectAdapterOption(adSel, targetAd)) detectedAny = true;
      }

      if (detectedAny) {
        toast('Sistem otomatis mengisi Job / VPO / Style / Adapter yang terdeteksi dari nama berkas');
      }
    }

    var xlsIn = document.getElementById('upXls');
    var pdfIn = document.getElementById('upPdf');
    var pdfWrap = document.getElementById('pdfPreviewWrap');
    var clearXlsBtn = document.getElementById('btnClearXls');
    var clearPdfBtn = document.getElementById('btnClearPdf');
    if (clearXlsBtn && xlsIn) {
      clearXlsBtn.addEventListener('click', function () {
        xlsIn.value = '';
        toast('Pilihan berkas Excel/PL dikosongkan');
      });
    }
    if (clearPdfBtn && pdfIn) {
      clearPdfBtn.addEventListener('click', function () {
        pdfIn.value = '';
        if (pdfWrap) { pdfWrap.style.display = 'none'; pdfWrap.innerHTML = ''; }
        toast('Pilihan berkas PDF dikosongkan');
      });
    }
    if (xlsIn) xlsIn.addEventListener('change', function () { if (xlsIn.files[0]) tryAutoDetect(xlsIn.files[0]); });
    if (pdfIn) pdfIn.addEventListener('change', function () {
      var pf = pdfIn.files[0];
      if (!pf) {
        if (pdfWrap) { pdfWrap.style.display = 'none'; pdfWrap.innerHTML = ''; }
        return;
      }
      tryAutoDetect(pf);
      if (pdfWrap) {
        var blobUrl = URL.createObjectURL(pf);
        pdfWrap.style.display = '';
        pdfWrap.innerHTML = '<div class="pdf-preview-box">' +
          '<div class="row between" style="padding:8px 12px;background:#e2e8f0"><strong>Pratinjau PDF Proof (' + esc(pf.name) + ')</strong>' +
          '<a class="btn sm" href="' + blobUrl + '" target="_blank" rel="noopener">Buka Tab Penuh ↗</a></div>' +
          '<iframe class="pdf-preview-frame" src="' + blobUrl + '" title="Pratinjau PDF Proof"></iframe></div>';
        if (!document.querySelectorAll('#manualUpcRows .manual-upc-row').length) {
          addManualUpcRow({ color: (document.getElementById('upColor') || {}).value || '' });
        }
      }
    });

    if (up) up.addEventListener('submit', function (e) {
      e.preventDefault();
      var xls = document.getElementById('upXls').files[0];
      var pdf = document.getElementById('upPdf').files[0];
      if (!xls && !pdf) { toast('Pilih minimal satu file (Excel/ZIP atau PDF)'); return; }
      var selVal = document.getElementById('upPo').value;
      var isNew = selVal === '__NEW__';
      var poNumber = isNew ? document.getElementById('upNewPo').value.trim() : selVal;
      var existingPo = isNew ? null : findPo(selVal);
      var adapter = document.getElementById('upAdapter').value;
      var jobCode = isNew ? (document.getElementById('upJob').value.trim()) : (existingPo && existingPo.jobCode);
      var buyerPo = isNew ? (document.getElementById('upBuyerPo').value.trim()) : (existingPo && existingPo.buyerPo);
      var wave = isNew ? (document.getElementById('upWave').value) : (existingPo && existingPo.wave);
      var supplier = isNew ? document.getElementById('upSupplier').value.trim() : undefined;
      var claimWindowDays = isNew ? (Number(document.getElementById('upClaimDays').value) || inferClaimDays(supplier)) : undefined;
      var style = isNew ? document.getElementById('upStyle').value.trim() : undefined;
      var color = isNew ? document.getElementById('upColor').value.trim() : undefined;
      var hbVal = document.getElementById('upHasBarcode') ? document.getElementById('upHasBarcode').value : 'auto';
      var hasBarcode = hbVal === 'auto' ? undefined : hbVal === '1';
      var manualItems = collectManualItems();
      var outEl = document.getElementById('upResult');
      outEl.innerHTML = '<div class="notice small">Memproses & memvalidasi isi file di backend…</div>';

      if (state.backendOnline && typeof fetch === 'function') {
        var uploadPayload = null;
        Promise.all([readFileAsBase64(xls), readFileAsBase64(pdf)])
          .then(function (b64s) {
            uploadPayload = {
              poNumber: poNumber,
              vpoNumber: poNumber,
              jobCode: jobCode || undefined,
              buyerPo: buyerPo || undefined,
              wave: wave || undefined,
              supplier: supplier,
              claimWindowDays: claimWindowDays,
              style: style,
              color: color,
              adapter: adapter,
              hasBarcode: hasBarcode,
              manualItems: manualItems.length ? manualItems : undefined,
              byUser: state.user.name,
              xlsName: xls ? xls.name : null,
              xlsBase64: b64s[0],
              pdfName: pdf ? pdf.name : null,
              pdfBase64: b64s[1]
            };
            return fetch('/api/po/upload', {
              method: 'POST',
              headers: authHeaders({ 'Content-Type': 'application/json' }),
              body: JSON.stringify(uploadPayload)
            });
          })
          .then(function (r) { return r.json(); })
          .then(function (res) {
            if (!res.ok) {
              var errs = (res.validation && res.validation.errors) || [res.error || 'Validasi gagal'];
              var warns = (res.validation && res.validation.warnings) || [];
              outEl.innerHTML = '<div class="notice ng"><strong>Validasi File Ditolak (M-08 / M-13 / L-02):</strong><ul class="small">' +
                errs.map(function (er) { return '<li>' + esc(er) + '</li>'; }).join('') + '</ul>' +
                (warns.length ? '<strong>Peringatan:</strong><ul class="small">' + warns.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
                '</div>';
              toast('File ditolak karena mengandung kesalahan format/data');
              return;
            }
            state.poPrefill = null;
            if (res.state || res.snapshot) applyServerSnapshot(res.state || res.snapshot);
            var v = res.validation || {};
            var revName = res.rev || (res.revision && res.revision.rev) || '-';
            var fileName = res.file || (res.revision && res.revision.file) || '-';
            var fileHash = res.fileHash || (res.revision && res.revision.fileHash) || '-';
            outEl.innerHTML = '<div class="notice"><strong>VPO ' + esc(poNumber) + ' · Revisi ' + esc(revName) + ' berhasil divalidasi & berstatus Menunggu Aktivasi!</strong><br>' +
              'Berkas: ' + esc(fileName) + ' · Hash SHA-256 (L-04): <code>' + esc(fileHash) + '</code><br>' +
              '<strong>Ringkasan Perubahan (M-09):</strong><ul class="small">' +
              (v.diff || []).map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul>' +
              (v.warnings && v.warnings.length ? '<strong>Catatan / Peringatan (M-14 / L-05 / L-06):</strong><ul class="small">' + v.warnings.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul>' : '') +
              '</div>';
            toast('Revisi ' + revName + ' siap diaktifkan oleh Marketing');
          })
          .catch(function () {
            if (uploadPayload) {
              addToOutbox('po_upload', '/api/po/upload', uploadPayload, 'Upload PO ' + poNumber);
              outEl.innerHTML = '<div class="notice warn"><strong>Koneksi Terputus:</strong> Berkas PO ' + esc(poNumber) + ' telah disimpan sementara di ponsel Anda. Begitu koneksi internet pulih, berkas akan otomatis diunggah & divalidasi ke server.</div>';
            } else {
              outEl.innerHTML = '<div class="notice ng">Gagal membaca berkas di browser.</div>';
            }
          });
        return;
      }

      toast('Server backend tidak aktif. Jalankan node serve.js untuk memproses file Excel / ZIP / PDF.');
    });
    var uf = document.getElementById('upcForm');
    if (uf) uf.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = R.normalizeBarcode(document.getElementById('upcIn').value);
      var ok = R.isValidSupportedBarcode(v);
      var masterList = state.master || D.MASTER;
      var reg = masterList.filter(function (m) { return m.upc === v || m.masterUpc === v || m.caseUpc === v; })[0];
      document.getElementById('upcOut').innerHTML = (ok ? '<span class="badge ok">Check digit valid (' + v.length + ' digit)</span>' : '<span class="badge ng">Tidak valid</span>' + (v.length === 12 || v.length === 14 ? ' <span class="small">digit cek seharusnya ' + R.mod10CheckDigit(v.slice(0, -1)) + '</span>' : '')) +
        (reg ? '<div class="small mt">Terdaftar: ' + esc(reg.style) + ' · ' + esc(reg.color) + ' · ' + esc(reg.size) + ' · PO ' + esc(reg.poNumber) + ' ' + esc(reg.revision) + '</div>' : '');
    });
    var sf = document.getElementById('szForm');
    if (sf) sf.addEventListener('submit', function (e) {
      e.preventDefault();
      document.getElementById('szOut').innerHTML = 'Hasil: <strong>' + esc(R.normalizeSize(document.getElementById('szIn').value)) + '</strong>';
    });
  }

  function openPlModal(poNumber) {
    var po = findPo(poNumber);
    if (!po) return;
    modal('<h2>Unggah Packing List Kedatangan · ' + esc(po.vpoNumber || po.poNumber) + '</h2>' +
      '<p class="small muted mb">Unggah Surat Jalan / Packing List Supplier (<code>.xlsx</code>, <code>.xls</code> BIFF8, atau <code>.zip</code>) agar kuantitas datang di gudang & tenggat klaim (' + (po.claimWindowDays || 5) + ' hari) otomatis tercatat.</p>' +
      '<form id="plForm" class="grid">' +
      '<div class="grid g2"><label class="field"><span>Nomor PL / Surat Jalan</span><input type="text" id="plNo" placeholder="mis. SJ-RPAC-001" required></label>' +
      '<label class="field"><span>Tanggal Terima di Gudang</span><input type="date" id="plDate" value="' + today() + '" required></label></div>' +
      '<label class="field"><span>Berkas Packing List (.xlsx / .xls / .zip)</span><input type="file" id="plFile" accept=".xlsx,.xls,.zip,.csv" required></label>' +
      '<label class="field"><span>Catatan Kedatangan (opsional)</span><input type="text" id="plNotes" placeholder="mis. Gelombang 1 lengkap 3 karton"></label>' +
      '<div class="row mt"><button class="btn primary" type="submit">Unggah & Simpan ke Server</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    document.getElementById('plForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = document.getElementById('plFile').files[0];
      if (!f) { toast('Pilih file Packing List'); return; }
      var plPayload = null;
      readFileAsBase64(f).then(function (b64) {
        plPayload = {
          poNumber: po.poNumber,
          dnNumber: document.getElementById('plNo').value.trim(),
          supplier: po.supplier,
          receivedDate: document.getElementById('plDate').value,
          notes: document.getElementById('plNotes').value.trim(),
          byUser: state.user.name,
          fileName: f.name,
          fileBase64: b64
        };
        if (state.backendOnline && typeof fetch === 'function') {
          return fetch('/api/packing-list/upload', {
            method: 'POST',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(plPayload)
          }).then(function (r) { return r.json(); });
        }
        throw new Error('Offline');
      }).then(function (res) {
        if (!res.ok) {
          toast((res.validation && res.validation.errors && res.validation.errors[0]) || res.error || 'Gagal memproses Packing List');
          return;
        }
        if (res.state || res.snapshot) applyServerSnapshot(res.state || res.snapshot);
        var plObj = res.packingList || res.pl || {};
        closeModal();
        render();
        toast('Packing List ' + (plObj.dnNumber || plPayload.dnNumber) + ' tersimpan (' + (plObj.totalQty || 0) + ' pcs)');
      }).catch(function () {
        if (plPayload) {
          addToOutbox('packing_list', '/api/packing-list/upload', plPayload, 'Packing List ' + plPayload.dnNumber);
          closeModal();
        }
      });
    });
  }

  function rebuildMasterFromPos() {
    var master = [];
    state.pos.forEach(function (po) {
      (po.items || []).forEach(function (it) {
        var isRealUpc = it.upc && it.upc !== 'NON_BARCODE' && it.upc !== 'PENDING_LAYOUT';
        if (!isRealUpc && !it.masterUpc && !it.caseUpc) return;
        master.push({
          upc: isRealUpc ? it.upc : (it.masterUpc || it.caseUpc || ''),
          masterUpc: it.masterUpc || '',
          caseUpc: it.caseUpc || '',
          upcStatus: it.upcStatus || 'VALID',
          buyer: po.buyer,
          poNumber: po.poNumber,
          jobCode: po.jobCode || '',
          style: po.style,
          color: it.color || po.color,
          size: it.size,
          qty: it.qty,
          revision: po.activeRevision,
          country: po.market === 'US' ? 'US' : 'CA',
          labelType: po.labelType
        });
      });
    });
    state.master = master;
  }

  function poActivate(no) {
    if (!canAct('po', 'activate')) { toast('Peran Anda belum memiliki izin mengaktifkan revisi'); return; }
    var po = findPo(no);
    if (!po) return;
    var pending = po.revisions.filter(function (x) { return x.status === 'Menunggu aktivasi'; })[0];
    if (!pending) return;
    po.revisions.forEach(function (v) { if (v.status === 'Aktif') v.status = 'Tidak aktif'; });
    pending.status = 'Aktif';
    po.activeRevision = pending.rev;
    if (pending.items && pending.items.length) {
      po.items = clone(pending.items);
    } else if (pending.newQty) {
      po.items.forEach(function (i) { if (i.size === pending.newQty.size) i.qty = pending.newQty.qty; });
    }
    rebuildMasterFromPos();
    logAudit('Mengaktifkan revisi ' + pending.rev, 'PO ' + no);
    render();
    toast('Revisi ' + pending.rev + ' (' + no + ') aktif');
  }

  function poActivateJob(jobKey) {
    if (!canAct('po', 'activate')) { toast('Peran Anda belum memiliki izin mengaktifkan revisi'); return; }
    var isSingle = jobKey === '(PO Tunggal / Tanpa Kode Job)';
    var targets = state.pos.filter(function (p) {
      var k = (p.jobCode || '').trim() || '(PO Tunggal / Tanpa Kode Job)';
      var hasPend = (p.revisions || []).some(function (x) { return x.status === 'Menunggu aktivasi'; });
      return (isSingle ? k === '(PO Tunggal / Tanpa Kode Job)' : k === jobKey) && hasPend;
    });
    if (!targets.length) { toast('Tidak ada VPO yang menunggu aktivasi pada Job ini'); return; }
    modal('<h2>Aktifkan Semua VPO · ' + (isSingle ? 'PO Tanpa Kode Job' : 'Job ' + esc(jobKey)) + ' (L-09)</h2>' +
      '<p class="small muted">Konfirmasi aktivasi sekaligus untuk <strong>' + targets.length + ' VPO</strong> berikut:</p>' +
      '<ul class="small mb">' + targets.map(function (p) {
        var pv = p.revisions.filter(function (x) { return x.status === 'Menunggu aktivasi'; })[0];
        return '<li><strong>' + esc(p.vpoNumber || p.poNumber) + '</strong> · ' + esc(p.labelType) + ' → <span class="badge ok">' + esc(pv.rev) + '</span> (' + (p.items || []).length + ' baris)</li>';
      }).join('') + '</ul>' +
      '<div class="row"><button class="btn ok" type="button" id="btnConfirmActivateJob">✓ Ya, Aktifkan Semua (' + targets.length + ')</button><button class="btn" type="button" data-act="closeModal">Batal</button></div>');
    document.getElementById('btnConfirmActivateJob').addEventListener('click', function () {
      targets.forEach(function (po) {
        var pending = po.revisions.filter(function (x) { return x.status === 'Menunggu aktivasi'; })[0];
        if (!pending) return;
        po.revisions.forEach(function (v) { if (v.status === 'Aktif') v.status = 'Tidak aktif'; });
        pending.status = 'Aktif';
        po.activeRevision = pending.rev;
        if (pending.items && pending.items.length) po.items = clone(pending.items);
        state.audit.unshift({ at: now(), user: state.user ? state.user.name : 'Sistem', action: 'Mengaktifkan revisi ' + pending.rev, object: 'PO ' + po.poNumber });
      });
      rebuildMasterFromPos();
      saveState();
      closeModal();
      render();
      toast(targets.length + ' VPO pada ' + (isSingle ? 'daftar ini' : 'Job ' + jobKey) + ' berhasil diaktifkan');
    });
  }

  // ------------------------------------------------------------------ UI-07 Dashboard
  function dashboardKpiCard(label, val, sub, tone, icon) {
    return '<div class="kpi-card ' + tone + '">' +
      '<div class="kpi-card-head">' +
      '<span class="kpi-card-icon">' + icon + '</span>' +
      '<span class="badge ' + tone + '">' + (tone === 'ok' ? 'Lulus' : (tone === 'ng' ? 'Perhatian' : (tone === 'warn' ? 'Review' : 'Metrik'))) + '</span>' +
      '</div>' +
      '<div class="kpi-card-val">' + val + '</div>' +
      '<div class="kpi-card-lbl">' + esc(label) + '</div>' +
      '<div class="kpi-card-sub">' + esc(sub) + '</div>' +
      '</div>';
  }

  function viewDashboard() {
    var rc = state.receipts;
    var total = rc.length;
    var accepted = rc.filter(function (x) { return x.decision === 'TERIMA'; }).length;
    var held = rc.filter(function (x) { return x.decision === 'TAHAN' || x.decision === 'MENUNGGU MARKETING'; }).length;
    var rejected = rc.filter(function (x) { return x.decision === 'TOLAK'; }).length;
    var samples = rc.reduce(function (a, x) { return a + x.samples; }, 0);
    var failed = rc.reduce(function (a, x) { return a + x.failed; }, 0);
    var bySup = {};
    rc.forEach(function (x) {
      bySup[x.supplier] = bySup[x.supplier] || { s: 0, f: 0 };
      bySup[x.supplier].s += x.samples; bySup[x.supplier].f += x.failed;
    });
    var pendingR = rc.filter(function (x) { return x.decision === 'TAHAN' || x.decision === 'MENUNGGU MARKETING'; });
    var pendingS = state.srs.filter(function (s) { return s.decision === 'TAHAN'; });
    var canDecide = canAct('dashboard', 'decide');

    var pctAccepted = total ? ((accepted / total) * 100).toFixed(1) : '100.0';
    var pctHeld = total ? ((held / total) * 100).toFixed(1) : '0.0';
    var pctRejected = total ? ((rejected / total) * 100).toFixed(1) : '0.0';
    var pctFailedSamples = samples ? ((failed / samples) * 100).toFixed(1) : '0.0';

    return '<div class="dashboard-wrap">' +
      '<div class="dashboard-header card mb">' +
      '<div class="row between">' +
      '<div>' +
      '<h2 style="margin:0 0 4px">Ringkasan Mutu & Operasional</h2>' +
      '<p class="small muted" style="margin:0">Inspeksi AQL Level II (ANSI/ASQ Z1.4) · Toleransi Kuantitas ±' + state.settings.qtyTolerancePct + '% (V-10)</p>' +
      '</div>' +
      '<div class="row">' +
      (can('reports') ? '<button class="btn sm" data-act="go" data-arg="reports">⎙ Laporan Lengkap</button>' : '') +
      (can('scan') ? '<button class="btn sm primary" data-act="go" data-arg="scan">▣ Pindai Batch Baru</button>' : '') +
      '</div></div></div>' +

      '<div class="metric-grid">' +
      dashboardKpiCard('Total Batch PO', total, 'Batch label diterima', 'info', '📦') +
      dashboardKpiCard('Batch Lulus (TERIMA)', accepted, (total ? pctAccepted + '% rasio kelulusan' : 'Siap periksa'), 'ok', '✓') +
      dashboardKpiCard('Sampel Diperiksa', samples, (samples - failed) + ' sampel lolos validasi', 'accent', '🔍') +
      dashboardKpiCard('Tingkat Cacat Sampel', (samples ? pctFailedSamples + '%' : '0%'), failed + ' sampel cacat/salah', (failed > 0 ? 'ng' : 'ok'), '⚠') +
      '</div>' +

      '<div class="card mt">' +
      '<div class="row between mb">' +
      '<div>' +
      '<h2 style="margin:0">Distribusi Keputusan Batch Penerimaan</h2>' +
      '<p class="small muted" style="margin:2px 0 0">Rasio status verifikasi penerimaan accessories di gudang</p>' +
      '</div>' +
      '<div class="row" style="gap:6px">' +
      '<span class="badge ok">TERIMA: ' + accepted + ' (' + pctAccepted + '%)</span>' +
      '<span class="badge warn">TAHAN: ' + held + ' (' + pctHeld + '%)</span>' +
      '<span class="badge ng">TOLAK: ' + rejected + ' (' + pctRejected + '%)</span>' +
      '</div></div>' +
      (total > 0 ?
        '<div class="quality-bar-track">' +
        '<div class="quality-bar-seg ok" style="width:' + pctAccepted + '%" title="TERIMA: ' + pctAccepted + '%"></div>' +
        '<div class="quality-bar-seg warn" style="width:' + pctHeld + '%" title="TAHAN: ' + pctHeld + '%"></div>' +
        '<div class="quality-bar-seg ng" style="width:' + pctRejected + '%" title="TOLAK: ' + pctRejected + '%"></div>' +
        '</div>' :
        '<div class="quality-bar-track neutral"><div class="quality-bar-seg neutral" style="width:100%"></div></div><p class="small muted text-center mt" style="text-align:center;margin-top:8px">Belum ada batch penerimaan tercatat. Progress bar akan terisi otomatis setelah penerimaan pertama diverifikasi.</p>'
      ) +
      '</div>' +

      '<div class="grid g2 mt">' +

      '<div class="card"><h2>Kesalahan per supplier (R-04)</h2>' +
      (Object.keys(bySup).length ? Object.keys(bySup).map(function (k) {
        var pct = bySup[k].s ? (bySup[k].f / bySup[k].s * 100) : 0;
        var barColor = pct > 10 ? 'var(--ng)' : (pct > 2 ? 'var(--warn)' : 'var(--ok)');
        return '<div class="supplier-row mt">' +
          '<div class="row between small"><strong>' + esc(k) + '</strong><span class="badge ' + (pct > 10 ? 'ng' : (pct > 2 ? 'warn' : 'ok')) + '">' + bySup[k].f + '/' + bySup[k].s + ' cacat (' + pct.toFixed(1) + '%)</span></div>' +
          '<div class="supplier-bar-track"><div class="supplier-bar-fill" style="width:' + Math.min(100, Math.max(4, pct)) + '%;background:' + barColor + '"></div></div></div>';
      }).join('') :
        '<div class="empty-state">' +
        '<div class="empty-icon">📊</div>' +
        '<h3>Belum Ada Riwayat Supplier</h3>' +
        '<p class="small muted">Data performa cacat per supplier (seperti Avery Dennison atau Supplier Lokal) akan otomatis muncul saat barcode / hangtag diperiksa di gudang.</p>' +
        (can('scan') ? '<button class="btn sm primary mt" data-act="go" data-arg="scan">Mulai Scan Label</button>' : '') +
        '</div>'
      ) +
      '</div>' +

      '<div class="card"><h2>Menunggu keputusan marketing (D-06)</h2>' +
      (pendingR.length + pendingS.length ? '<div class="table-wrap"><table><thead><tr><th>Objek</th><th>Status</th><th>Lama</th><th>Aksi</th></tr></thead><tbody>' +
        pendingR.map(function (x) {
          var e = R.escalation(x.heldSince || x.date, today(), state.settings.escalationDays);
          return '<tr><td><strong>' + esc(x.id) + '</strong><div class="small muted">PO ' + esc(x.poNumber) + (x.proposal ? ' · usulan ' + esc(x.proposal) : '') + '</div></td><td>' + decisionBadge(x.decision) + '</td><td>' + e.days + ' hari ' + (e.escalate ? '<span class="badge ng">Eskalasi</span>' : '') + '</td><td>' +
            (canDecide ? '<div class="btn-group"><button class="btn sm ok" data-act="rcvDecide" data-arg="' + x.id + '|TERIMA">Terima</button><button class="btn sm warn" data-act="rcvDecide" data-arg="' + x.id + '|TAHAN">Tahan</button><button class="btn sm ng" data-act="rcvDecide" data-arg="' + x.id + '|TOLAK">Tolak</button></div>' : '<span class="small muted">Lihat saja</span>') + '</td></tr>';
        }).join('') +
        pendingS.map(function (s) {
          var e = R.escalation(s.heldSince, today(), state.settings.escalationDays);
          return '<tr><td><strong>' + esc(s.id) + '</strong><div class="small muted">' + esc(s.decisionNote || '') + '</div></td><td>' + decisionBadge('TAHAN') + '</td><td>' + e.days + ' hari ' + (e.escalate ? '<span class="badge ng">Eskalasi</span>' : '') + '</td><td>' + (can('sr') ? '<button class="btn sm" data-act="openSr" data-arg="' + s.id + '">Buka</button>' : '-') + '</td></tr>';
        }).join('') + '</tbody></table></div>' :
        '<div class="empty-state">' +
        '<div class="empty-icon">✓</div>' +
        '<h3>Semua Keputusan Bersih</h3>' +
        '<p class="small muted">Tidak ada batch penerimaan atau Sample Request yang tertahan (HOLD) atau membutuhkan eskalasi marketing saat ini.</p>' +
        '</div>'
      ) +
      '<p class="small muted mt">Batas eskalasi: ' + state.settings.escalationDays + ' hari sejak status TAHAN, lalu notifikasi dikirimkan ke atasan.</p></div>' +

      '</div></div>';
  }

  // ------------------------------------------------------------------ UI-08 Pengaturan
  function viewSettings() {
    var s = state.settings;
    var curToken = getDeviceToken();
    var boundDev = state.devices.filter(function (d) { return d.token === curToken; })[0];
    var tab = state.settingsTab || 'users';
    var uFilter = state.userFilter || { q: '', role: '' };
    var mRole = state.matrixRoleFilter || '';

    var tabsHtml = '<div class="tabs mb">' +
      '<button type="button" class="tab' + (tab === 'users' ? ' active' : '') + '" data-act="settingsTab" data-arg="users">👤 Pengguna (' + state.users.length + ')</button>' +
      '<button type="button" class="tab' + (tab === 'devices' ? ' active' : '') + '" data-act="settingsTab" data-arg="devices">📱 Perangkat (' + state.devices.length + ')</button>' +
      '<button type="button" class="tab' + (tab === 'matrix' ? ' active' : '') + '" data-act="settingsTab" data-arg="matrix">🛡 Matriks Hak Akses</button>' +
      '<button type="button" class="tab' + (tab === 'params' ? ' active' : '') + '" data-act="settingsTab" data-arg="params">⚙ Parameter &amp; Adapter</button>' +
      '</div>';

    if (tab === 'users') {
      var uq = String(uFilter.q || '').trim().toLowerCase();
      var ur = String(uFilter.role || '');
      var filteredUsers = state.users.filter(function (u) {
        var okQ = !uq || (u.name + ' ' + u.username + ' ' + (D.ROLES[u.role] || u.role)).toLowerCase().indexOf(uq) !== -1;
        var okR = !ur || u.role === ur;
        return okQ && okR;
      });
      var activeUsersCount = state.users.filter(function (u) { return !u.disabled; }).length;

      return tabsHtml + '<div class="card">' +
        '<div class="row between mb" style="gap:10px;flex-wrap:wrap">' +
          '<div><h2 style="margin:0">Manajemen Pengguna &amp; Peran (U-01)</h2>' +
          '<div class="small muted">' + activeUsersCount + ' aktif dari ' + state.users.length + ' pengguna · perubahan peran &amp; kata sandi langsung tersimpan di server &amp; tercatat di Log Audit.</div></div>' +
          '<button class="btn primary" type="button" data-act="addUser">+ Tambah Pengguna</button>' +
        '</div>' +
        '<div class="settings-filter-bar mb">' +
          '<div class="sr-search-wrap" style="flex:1;min-width:200px">' +
            '<span class="po-search-ico">🔍</span>' +
            '<input type="search" id="usrSearchQ" placeholder="Cari nama lengkap atau username…" value="' + esc(uFilter.q || '') + '">' +
          '</div>' +
          '<select id="usrFilterRole" style="width:auto;min-width:170px;height:38px">' +
            '<option value="">Semua Peran (' + Object.keys(D.ROLES).length + ')</option>' +
            Object.keys(D.ROLES).map(function (k) {
              var cnt = state.users.filter(function (u) { return u.role === k; }).length;
              return '<option value="' + k + '"' + (ur === k ? ' selected' : '') + '>' + esc(D.ROLES[k]) + ' (' + cnt + ')</option>';
            }).join('') +
          '</select>' +
          '<span class="badge">' + filteredUsers.length + ' / ' + state.users.length + ' akun</span>' +
        '</div>' +
        '<div class="table-wrap"><table class="wide-table settings-user-table"><thead><tr><th>Pengguna</th><th>Username</th><th>Peran / Hak Akses</th><th>Status</th><th style="text-align:right">Aksi</th></tr></thead><tbody>' +
        (filteredUsers.length ? filteredUsers.map(function (u) {
          var isMe = state.user && u.username === state.user.username;
          return '<tr>' +
            '<td><strong>' + esc(u.name) + '</strong>' + (isMe ? ' <span class="badge info">Anda</span>' : '') + '</td>' +
            '<td><code>' + esc(u.username) + '</code></td>' +
            '<td><select class="role-select" data-user-role="' + esc(u.username) + '"' + (isMe ? ' disabled title="Peran akun Admin aktif tidak dapat diubah sendiri"' : '') + '>' +
              Object.keys(D.ROLES).map(function (k) { return '<option value="' + k + '"' + (k === u.role ? ' selected' : '') + '>' + esc(D.ROLES[k]) + '</option>'; }).join('') +
            '</select></td>' +
            '<td>' + (u.disabled ? '<span class="badge ng">Dicabut</span>' : '<span class="badge ok">Aktif</span>') + '</td>' +
            '<td style="text-align:right"><div class="row" style="gap:6px;justify-content:flex-end;flex-wrap:nowrap">' +
              '<button class="btn sm" type="button" data-act="changeUserPass" data-arg="' + esc(u.username) + '" title="Ganti kata sandi">🔑 Ganti Sandi</button>' +
              (!isMe ? '<button class="btn sm' + (u.disabled ? ' ok' : ' ng') + '" type="button" data-act="toggleUser" data-arg="' + esc(u.username) + '">' + (u.disabled ? 'Pulihkan' : 'Cabut') + '</button>' : '') +
            '</div></td></tr>';
        }).join('') : '<tr><td colspan="5" class="muted">Tidak ada pengguna yang cocok dengan pencarian.</td></tr>') +
        '</tbody></table></div></div>';
    }

    if (tab === 'devices') {
      return tabsHtml + '<div class="card">' +
        '<div class="row between mb" style="gap:10px;flex-wrap:wrap">' +
          '<div><h2 style="margin:0">Perangkat Terdaftar (MB-06, MB-09)</h2>' +
          '<div class="small muted">Daftarkan HP/Tablet/PC petugas agar bisa dipantau dan dicabut aksesnya jika hilang atau berganti petugas.</div></div>' +
          '<button class="btn primary" type="button" data-act="addDevice">+ Daftarkan Perangkat Baru</button>' +
        '</div>' +
        '<div class="notice small mb" style="background:#f8fafc;border-color:#cbd5e1">' +
          '<div class="row between" style="gap:8px;flex-wrap:wrap">' +
            '<div><strong>Perangkat / Browser Saat Ini:</strong> <code>' + esc(curToken) + '</code> ' +
              (boundDev ? '<span class="badge ok">✓ Terdaftar sebagai ' + esc(boundDev.id) + ' (' + esc(boundDev.owner) + ')</span>' : '<span class="badge">Belum dipasangkan</span>') +
            '</div>' +
            (!boundDev ? '<button class="btn sm primary" type="button" data-act="addDevice">Pasangkan Browser Ini</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="table-wrap"><table class="wide-table"><thead><tr><th>ID &amp; Jenis Perangkat</th><th>Token Browser</th><th>Pemilik</th><th>Terakhir Aktif</th><th>Status</th><th style="text-align:right">Aksi</th></tr></thead><tbody>' +
        (state.devices.length ? state.devices.map(function (d) {
          var isThis = d.token === curToken;
          return '<tr><td><strong>' + esc(d.id) + '</strong> ' + (isThis ? '<span class="badge info">Browser Ini</span>' : '') + '<div class="small muted">' + esc(d.type) + '</div></td>' +
            '<td><code>' + esc(d.token || '-') + '</code></td>' +
            '<td><strong>' + esc(d.owner) + '</strong></td>' +
            '<td class="small muted">' + esc(d.lastActive || d.registered || '-') + '</td>' +
            '<td>' + (d.active ? '<span class="badge ok">Aktif</span>' : '<span class="badge ng">Dicabut</span>') + '</td>' +
            '<td style="text-align:right"><div class="row" style="gap:6px;justify-content:flex-end;flex-wrap:nowrap">' +
              '<button class="btn sm" type="button" data-act="showDevPair" data-arg="' + esc(d.id) + '">🔗 Tautan Pairing</button>' +
              '<button class="btn sm' + (d.active ? ' ng' : ' ok') + '" type="button" data-act="toggleDevice" data-arg="' + esc(d.id) + '">' + (d.active ? 'Cabut' : 'Aktifkan') + '</button>' +
            '</div></td></tr>';
        }).join('') : '<tr><td colspan="6"><div class="empty-state" style="padding:20px 12px"><div class="empty-icon">📱</div><h3>Belum Ada Perangkat Terdaftar</h3><p class="small muted" style="margin:0">Klik <strong>+ Daftarkan Perangkat Baru</strong> untuk membuat tautan pairing HP/PC karyawan.</p></div></td></tr>') +
        '</tbody></table></div></div>';
    }

    if (tab === 'matrix') {
      var allRoleKeys = Object.keys(D.ROLES);
      var visibleRoles = mRole && D.ROLES[mRole] ? [mRole] : allRoleKeys;
      return tabsHtml + '<div class="card"><form id="matrixForm">' +
        '<div class="row between mb" style="gap:10px;flex-wrap:wrap">' +
          '<div><h2 style="margin:0">Matriks Hak Akses per Peran</h2>' +
          '<div class="small muted">Pilih peran tertentu di bawah agar lebih mudah dilihat tanpa geser layar, lalu klik <strong>Simpan Perubahan Matriks</strong>.</div></div>' +
          '<div class="row" style="gap:6px;flex-wrap:wrap">' +
            '<button class="btn primary sm" type="submit">✓ Simpan Perubahan Matriks</button>' +
            '<button class="btn sm" type="button" data-act="cancelMatrix">Batal</button>' +
            '<button class="btn sm" type="button" data-act="resetMatrix">↺ Standar PRD 17.3</button>' +
          '</div>' +
        '</div>' +
        '<div class="sr-filter-pills mb">' +
          '<button type="button" class="sr-pill' + (!mRole ? ' active' : '') + '" data-act="matrixRoleFilter" data-arg="">Semua Peran <span class="sr-pill-cnt">' + allRoleKeys.length + '</span></button>' +
          allRoleKeys.map(function (rk) {
            return '<button type="button" class="sr-pill' + (mRole === rk ? ' active' : '') + '" data-act="matrixRoleFilter" data-arg="' + esc(rk) + '">' + esc(D.ROLES[rk]) + '</button>';
          }).join('') +
        '</div>' +
        '<div id="matrixNotice" class="mb"></div>' +
        '<div class="table-wrap matrix-scroll-wrap"><table class="matrix-table"><thead><tr><th class="sticky-col">Menu / Layar</th>' +
        visibleRoles.map(function (rk) { return '<th>' + esc(D.ROLES[rk]) + '</th>'; }).join('') +
        '</tr></thead><tbody>' +
        state.menu.map(function (m) {
          var dispLabel = m.id === 'dashboard' ? 'Beranda · Panel Keputusan & Mutu' : m.label;
          return '<tr><td class="sticky-col"><strong>' + esc(dispLabel) + '</strong><div class="small muted">' + esc(m.ui) + '</div></td>' +
            visibleRoles.map(function (r) {
              if (m.id === 'settings') {
                return '<td>' + (r === 'admin' ? '<span class="badge ok">Khusus Admin</span>' : '<span class="badge">Terkunci</span>') + '</td>';
              }
              if (m.id === 'home') {
                return '<td><span class="badge ok">Semua</span></td>';
              }
              var hasAccess = m.roles.indexOf(r) !== -1;
              var curPerm = (m.perms && m.perms[r]) ? m.perms[r] : R.defaultPermFor(m.id, r);
              var permSelect = '';
              if (m.permOptions && m.permOptions.length) {
                permSelect = '<div style="margin-top:5px"><select data-matrix-perm="' + m.id + '|' + r + '"' + (!hasAccess ? ' disabled' : '') + ' class="matrix-perm-sel">' +
                  m.permOptions.map(function (opt) {
                    return '<option value="' + opt.value + '"' + (opt.value === curPerm ? ' selected' : '') + '>' + esc(opt.label) + '</option>';
                  }).join('') + '</select></div>';
              }
              return '<td><label style="cursor:pointer;display:inline-flex;align-items:center;gap:6px">' +
                '<input type="checkbox" data-matrix-menu="' + m.id + '" data-matrix-role="' + r + '"' + (hasAccess ? ' checked' : '') + '>' +
                '<span class="badge ' + (hasAccess ? 'ok' : '') + '">' + (hasAccess ? 'Aktif' : 'Nonaktif') + '</span></label>' + permSelect + '</td>';
            }).join('') + '</tr>';
        }).join('') +
        '</tbody></table></div>' +
        '<div class="row between mt" style="gap:8px;flex-wrap:wrap">' +
          '<span class="small muted">Catatan: Menu "Pengguna &amp; Pengaturan" dikunci khusus Admin demi keamanan sistem.</span>' +
          '<button class="btn primary sm" type="submit">✓ Simpan Perubahan Matriks</button>' +
        '</div></form></div>';
    }

    var adaptersList = (s.adapters && s.adapters.length) ? s.adapters : D.SETTINGS.adapters;
    return tabsHtml +
      '<div class="card mb">' +
        '<h2 style="margin:0 0 10px">Parameter Sistem &amp; Mode QC Produksi</h2>' +
        '<form id="setForm" class="grid g4">' +
        '<label class="field"><span>Masa simpan bukti (tahun)</span><input type="number" id="stRet" min="1" value="' + s.retentionYears + '"></label>' +
        '<label class="field"><span>Eskalasi TAHAN (hari, D-06)</span><input type="number" id="stEsc" min="1" value="' + s.escalationDays + '"></label>' +
        '<label class="field"><span>Toleransi jumlah (%, V-10)</span><input type="number" id="stTol" min="0" step="0.5" value="' + s.qtyTolerancePct + '"></label>' +
        '<label class="field"><span>Sesi berakhir (menit)</span><input type="number" id="stSes" min="5" value="' + s.sessionMinutes + '"></label>' +
        '<div style="grid-column:1/-1;background:#f8fafc;border:1px solid var(--line);border-radius:10px;padding:12px">' +
          '<div class="small" style="font-weight:700;margin-bottom:8px">🔍 Konfigurasi Mode Pemeriksaan QC Produksi (UI-11)</div>' +
          '<div class="grid g3" style="gap:10px">' +
            '<label class="row small" style="gap:8px;cursor:pointer"><input type="checkbox" id="stQcScanner"' + (s.qcEnableScanner !== false ? ' checked' : '') + '><span>🔫 Barcode Scanner (USB / Bluetooth)</span></label>' +
            '<label class="row small" style="gap:8px;cursor:pointer"><input type="checkbox" id="stQcCamera"' + (s.qcEnableCamera !== false ? ' checked' : '') + '><span>📷 Kamera (Live / Foto)</span></label>' +
            '<label class="row small" style="gap:8px;cursor:pointer"><input type="checkbox" id="stQcPhotoPass"' + (s.qcRequirePhotoPass === true ? ' checked' : '') + '><span>📸 Wajib foto pada setiap PASS (NG selalu wajib)</span></label>' +
          '</div>' +
        '</div>' +
        '<div style="grid-column:1/-1"><button class="btn primary" type="submit">✓ Simpan Parameter Sistem</button></div></form>' +
      '</div>' +
      '<div class="grid g2 mb">' +
        '<div class="card">' +
          '<div class="row between mb" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">Adapter Buyer &amp; Label (' + adaptersList.length + ')</h2>' +
          '<button class="btn primary sm" type="button" data-act="newAdapter">+ Tambah Adapter</button></div>' +
          '<p class="small muted mb">Pilihan dropdown saat mendaftarkan PO baru atau mengunggah Excel/PDF (M-11, M-12).</p>' +
          '<div class="table-wrap" style="max-height:340px;overflow-y:auto"><table><thead><tr><th>Buyer</th><th>Jenis Label</th><th style="text-align:right">Aksi</th></tr></thead><tbody>' +
          adaptersList.map(function (ad, idx) {
            var parts = String(ad).split('·');
            var byr = (parts[0] || '').trim();
            var lbl = (parts.slice(1).join('·') || '').trim();
            return '<tr><td><strong>' + esc(byr) + '</strong></td><td class="small">' + esc(lbl || ad) + '</td>' +
              '<td style="text-align:right"><button class="btn sm" type="button" data-act="delAdapter" data-arg="' + idx + '">Hapus</button></td></tr>';
          }).join('') + '</tbody></table></div>' +
        '</div>' +
        '<div class="card">' +
          '<h2 style="margin:0 0 8px">Standar AQL per Buyer (D-05)</h2>' +
          '<p class="small muted mb">Nilai ditetapkan QC bersama Marketing dan langsung tersimpan otomatis saat diubah.</p>' +
          '<div class="table-wrap"><table><thead><tr><th>Buyer</th><th>Tingkat Inspeksi</th><th>AQL</th></tr></thead><tbody>' +
          s.aql.map(function (a, i) {
            return '<tr><td><strong>' + esc(a.buyer) + '</strong></td><td><select data-aql-level="' + i + '">' + ['General Inspection Level I', 'General Inspection Level II', 'General Inspection Level III'].map(function (l) { return '<option' + (l === a.level ? ' selected' : '') + '>' + l + '</option>'; }).join('') + '</select></td>' +
              '<td><select data-aql-val="' + i + '" style="min-width:74px">' + ['0.65', '1.0', '1.5', '2.5', '4.0'].map(function (v) { return '<option' + (v === a.aql ? ' selected' : '') + '>' + v + '</option>'; }).join('') + '</select></td></tr>';
          }).join('') + '</tbody></table></div>' +
        '</div>' +
      '</div>' +
      '<div class="card" style="border-color:#fca5a5;background:#fef2f2">' +
        '<div class="row between" style="gap:10px;flex-wrap:wrap">' +
          '<div><h3 style="margin:0;color:#991b1b">⚠ Zona Berbahaya — Reset Data Transaksi</h3>' +
          '<div class="small" style="color:#7f1d1d">Menghapus seluruh PO, Sample Request, Penerimaan, Produksi, dan Log Audit. Semua akun pengguna tetap dipertahankan.</div></div>' +
          '<button class="btn sm ng" type="button" data-act="resetAllData">Kosongkan Data Transaksi</button>' +
        '</div>' +
      '</div>';
  }

  function showMatrixDraftNotice() {
    var notice = document.getElementById('matrixNotice');
    if (notice) {
      notice.innerHTML = '<div class="notice warn"><strong>Ada perubahan yang belum disimpan!</strong> Silakan periksa kembali centang menu dan pilihan aksi di atas, lalu klik <strong>Simpan Perubahan Matriks</strong>.</div>';
    }
  }

  function bindSettings() {
    var uqEl = document.getElementById('usrSearchQ');
    if (uqEl) {
      uqEl.addEventListener('input', function () {
        state.userFilter = state.userFilter || { q: '', role: '' };
        state.userFilter.q = uqEl.value;
        var pos = uqEl.selectionStart;
        render();
        var nx = document.getElementById('usrSearchQ');
        if (nx) { nx.focus(); try { nx.setSelectionRange(pos, pos); } catch (e) {} }
      });
    }
    var urEl = document.getElementById('usrFilterRole');
    if (urEl) {
      urEl.addEventListener('change', function () {
        state.userFilter = state.userFilter || { q: '', role: '' };
        state.userFilter.role = urEl.value;
        render();
      });
    }
    var sf = document.getElementById('setForm');
    if (sf) sf.addEventListener('submit', function (e) {
      e.preventDefault();
      var s = state.settings;
      var enScan = document.getElementById('stQcScanner') ? document.getElementById('stQcScanner').checked : true;
      var enCam = document.getElementById('stQcCamera') ? document.getElementById('stQcCamera').checked : true;
      if (!enScan && !enCam) {
        toast('Minimal 1 metode scan QC (Barcode Scanner atau Kamera) harus diaktifkan!');
        return;
      }
      s.retentionYears = Number(document.getElementById('stRet').value);
      s.escalationDays = Number(document.getElementById('stEsc').value);
      s.qtyTolerancePct = Number(document.getElementById('stTol').value);
      s.sessionMinutes = Number(document.getElementById('stSes').value);
      s.qcEnableScanner = enScan;
      s.qcEnableCamera = enCam;
      s.qcRequirePhotoPass = document.getElementById('stQcPhotoPass') ? document.getElementById('stQcPhotoPass').checked : false;
      logAudit('Mengubah parameter sistem & mode QC', 'Pengaturan');
      render();
      toast('Parameter sistem & konfigurasi QC disimpan');
    });
    app.querySelectorAll('[data-aql-level]').forEach(function (el) {
      el.addEventListener('change', function () { state.settings.aql[+el.getAttribute('data-aql-level')].level = el.value; logAudit('Mengubah AQL', state.settings.aql[+el.getAttribute('data-aql-level')].buyer); });
    });
    app.querySelectorAll('[data-aql-val]').forEach(function (el) {
      el.addEventListener('change', function () { state.settings.aql[+el.getAttribute('data-aql-val')].aql = el.value; logAudit('Mengubah AQL', state.settings.aql[+el.getAttribute('data-aql-val')].buyer); });
    });
    app.querySelectorAll('[data-user-role]').forEach(function (el) {
      el.addEventListener('change', function () {
        var u = state.users.filter(function (x) { return x.username === el.getAttribute('data-user-role'); })[0];
        if (!u) return;
        if (state.user && u.username === state.user.username) {
          toast('Peran akun Anda sendiri tidak dapat diubah agar tidak terkunci keluar.');
          render();
          return;
        }
        u.role = el.value;
        logAudit('Mengubah peran menjadi ' + D.ROLES[el.value], u.username);
        toast('Peran ' + u.name + ' diubah');
      });
    });
    app.querySelectorAll('[data-matrix-menu]').forEach(function (chk) {
      chk.addEventListener('change', function () {
        var mid = chk.getAttribute('data-matrix-menu');
        var rid = chk.getAttribute('data-matrix-role');
        var badge = chk.parentElement.querySelector('.badge');
        if (badge) {
          badge.className = chk.checked ? 'badge ok' : 'badge warn';
          badge.textContent = chk.checked ? 'Aktif (draft)' : 'Nonaktif (draft)';
        }
        var permSel = app.querySelector('[data-matrix-perm="' + mid + '|' + rid + '"]');
        if (permSel) permSel.disabled = !chk.checked;
        showMatrixDraftNotice();
      });
    });
    app.querySelectorAll('[data-matrix-perm]').forEach(function (sel) {
      sel.addEventListener('change', function () {
        showMatrixDraftNotice();
      });
    });

    var mf = document.getElementById('matrixForm');
    if (mf) {
      mf.addEventListener('submit', function (e) {
        e.preventDefault();
        var activeRoleFilter = state.matrixRoleFilter && D.ROLES[state.matrixRoleFilter] ? state.matrixRoleFilter : '';
        var checkedMap = {};
        app.querySelectorAll('[data-matrix-menu]:checked').forEach(function (c) {
          var mid = c.getAttribute('data-matrix-menu');
          var rid = c.getAttribute('data-matrix-role');
          checkedMap[mid] = checkedMap[mid] || [];
          checkedMap[mid].push(rid);
        });

        var permMap = {};
        app.querySelectorAll('[data-matrix-perm]').forEach(function (s) {
          var parts = s.getAttribute('data-matrix-perm').split('|');
          permMap[parts[0]] = permMap[parts[0]] || {};
          permMap[parts[0]][parts[1]] = s.value;
        });

        state.menu.forEach(function (m) {
          if (m.id === 'settings') {
            m.roles = ['admin'];
          } else if (m.id === 'home') {
            m.roles = Object.keys(D.ROLES);
          } else if (activeRoleFilter) {
            // Hanya perbarui peran yang sedang difilter agar peran lain tetap utuh
            var others = (m.roles || []).filter(function (r) { return r !== activeRoleFilter; });
            var isChecked = (checkedMap[m.id] || []).indexOf(activeRoleFilter) !== -1;
            m.roles = isChecked ? others.concat([activeRoleFilter]) : others;
            if (permMap[m.id]) {
              m.perms = Object.assign({}, m.perms || {}, permMap[m.id]);
            }
          } else {
            m.roles = checkedMap[m.id] || [];
            if (permMap[m.id]) {
              m.perms = Object.assign({}, m.perms || {}, permMap[m.id]);
            }
          }
        });

        logAudit('Menyimpan perubahan matriks hak akses per peran', 'Pengaturan');
        render();
        toast('Matriks hak akses berhasil disimpan!');
      });
    }
  }

  // ------------------------------------------------------------------ UI-09 Laporan dan audit
  function ensureReportFilter() {
    var d = {
      q: '', buyer: '', decision: '', dateFrom: '', dateTo: '',
      srQ: '', srBuyer: '', srStatus: '',
      prodQ: '', qcStation: '', qcResult: '',
      auditQ: '', auditUser: ''
    };
    state.reportFilter = Object.assign(d, state.reportFilter || {});
    return state.reportFilter;
  }

  function receiptBuyerJob(r) {
    var po = findPo(r.poNumber);
    return {
      buyer: (po && po.buyer) || '-',
      jobCode: (po && po.jobCode) || '',
      labelType: (po && po.labelType) || ''
    };
  }

  function filteredReceipts() {
    var f = ensureReportFilter();
    var q = (f.q || '').toLowerCase();
    return (state.receipts || []).filter(function (r) {
      var meta = receiptBuyerJob(r);
      var hay = (r.id + ' ' + r.poNumber + ' ' + r.style + ' ' + r.supplier + ' ' + r.date + ' ' + (r.officer || '') + ' ' + meta.buyer + ' ' + meta.jobCode + ' ' + (r.note || '')).toLowerCase();
      var okQ = !q || hay.indexOf(q) !== -1;
      var okDec = !f.decision || r.decision === f.decision;
      var okBuyer = !f.buyer || meta.buyer === f.buyer;
      var rDate = String(r.date || '').slice(0, 10);
      var okFrom = !f.dateFrom || (rDate && rDate >= f.dateFrom);
      var okTo = !f.dateTo || (rDate && rDate <= f.dateTo);
      return okQ && okDec && okBuyer && okFrom && okTo;
    });
  }

  function computeSupplierSummary(receiptRows) {
    var map = {};
    (receiptRows || []).forEach(function (r) {
      var sup = r.supplier || 'Tanpa Supplier';
      if (!map[sup]) {
        map[sup] = { supplier: sup, batches: 0, terima: 0, tahan: 0, tolak: 0, pending: 0, samples: 0, failed: 0 };
      }
      var m = map[sup];
      m.batches++;
      if (r.decision === 'TERIMA') m.terima++;
      else if (r.decision === 'TAHAN') m.tahan++;
      else if (r.decision === 'TOLAK') m.tolak++;
      else m.pending++;
      m.samples += Number(r.samples) || 0;
      m.failed += Number(r.failed) || 0;
    });
    return Object.keys(map).map(function (k) {
      var m = map[k];
      m.defectRate = m.samples > 0 ? Number(((m.failed / m.samples) * 100).toFixed(2)) : 0;
      m.passRate = m.batches > 0 ? Number(((m.terima / m.batches) * 100).toFixed(1)) : 0;
      return m;
    }).sort(function (a, b) { return b.defectRate - a.defectRate || b.batches - a.batches; });
  }

  function filteredSrsReport() {
    var f = ensureReportFilter();
    var q = (f.srQ || '').toLowerCase();
    return (state.srs || []).filter(function (s) {
      var sh = s.shipment || {};
      var fb = s.buyerFeedback || {};
      var hay = (s.id + ' ' + (s.jobCode || '') + ' ' + s.buyer + ' ' + s.style + ' ' + s.color + ' ' + s.size + ' ' + (sh.courier || '') + ' ' + (sh.awbNumber || '') + ' ' + (fb.reviewer || '')).toLowerCase();
      var okQ = !q || hay.indexOf(q) !== -1;
      var okBuyer = !f.srBuyer || s.buyer === f.srBuyer;
      var okSt = true;
      if (f.srStatus === '__APPROVED__') okSt = fb.status === 'Approved';
      else if (f.srStatus === '__REJECTED__') okSt = fb.status === 'Rejected';
      else if (f.srStatus) okSt = s.status === f.srStatus;
      return okQ && okBuyer && okSt;
    });
  }

  function filteredReplacementsReport(srRows) {
    var srIds = {};
    (srRows || []).forEach(function (s) { srIds[s.id] = true; });
    return (state.srReplacements || []).filter(function (r) { return !!srIds[r.srId]; });
  }

  function filteredProdOrdersReport() {
    var f = ensureReportFilter();
    var q = (f.prodQ || '').toLowerCase();
    return (state.productionOrders || []).filter(function (pr) {
      if (!q) return true;
      var hay = (pr.id + ' ' + pr.jobCode + ' ' + pr.buyer + ' ' + pr.style + ' ' + pr.status + ' ' + (pr.approvedSrId || '') + ' ' + (pr.overrideNote || '')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function filteredIssuancesReport() {
    var f = ensureReportFilter();
    var q = (f.prodQ || '').toLowerCase();
    return (state.labelIssuances || []).filter(function (li) {
      if (!q) return true;
      var hay = (li.id + ' ' + li.prodId + ' ' + li.jobCode + ' ' + li.poNumber + ' ' + li.lineName + ' ' + li.issueType + ' ' + li.color + ' ' + li.size + ' ' + (li.scannedUpc || '') + ' ' + li.issuedBy + ' ' + (li.receivedBy || '')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
  }

  function filteredQcScansReport() {
    var f = ensureReportFilter();
    var q = (f.prodQ || '').toLowerCase();
    return (state.qcScans || []).filter(function (qc) {
      var hay = (qc.id + ' ' + qc.prodId + ' ' + qc.jobCode + ' ' + qc.buyer + ' ' + qc.style + ' ' + qc.station + ' ' + qc.lineName + ' ' + (qc.cartonNo || '') + ' ' + (qc.scannedCode || '') + ' ' + (qc.failReason || '') + ' ' + qc.operatorName).toLowerCase();
      var okQ = !q || hay.indexOf(q) !== -1;
      var okSt = !f.qcStation || qc.station === f.qcStation;
      var okRes = !f.qcResult || qc.result === f.qcResult;
      return okQ && okSt && okRes;
    });
  }

  function filteredAuditReport() {
    var f = ensureReportFilter();
    var q = (f.auditQ || '').toLowerCase();
    return (state.audit || []).filter(function (a) {
      var hay = (a.at + ' ' + a.user + ' ' + a.action + ' ' + a.object).toLowerCase();
      var okQ = !q || hay.indexOf(q) !== -1;
      var okU = !f.auditUser || a.user === f.auditUser;
      return okQ && okU;
    });
  }

  function qcStationLabel(st) {
    if (st === 'INLINE_SEWING') return 'Inline Sewing';
    if (st === 'ENDLINE_FINISHING') return 'Endline / Finishing';
    if (st === 'PACKING_CARTON' || st === 'PACKING_AUDIT') return 'Packing & Karton';
    return st || '-';
  }

  function issueTypeBadge(t) {
    if (t === 'BULK_ISSUE') return '<span class="badge ok">Issuing Awal</span>';
    if (t === 'LINE_REPLACEMENT') return '<span class="badge warn">Penggantian / Scrap</span>';
    if (t === 'RETURN_LEFTOVER' || t === 'LINE_RETURN') return '<span class="badge info">Retur Gudang</span>';
    return '<span class="badge">' + esc(t) + '</span>';
  }

  function reportPrintHeader(title, filterSummary) {
    var uName = state.user ? (state.user.name + ' (' + (D.ROLES[state.user.role] || state.user.role) + ')') : '-';
    return '<div class="print-only-header">' +
      '<div class="print-head-row">' +
      '<div><div class="print-brand">LabelCheck · Sistem Verifikasi Hangtag &amp; Care Label</div><h1 class="print-title">' + esc(title) + '</h1></div>' +
      '<div class="print-meta"><div><strong>Dicetak:</strong> ' + esc(now()) + '</div><div><strong>Oleh:</strong> ' + esc(uName) + '</div><div><strong>Filter:</strong> ' + esc(filterSummary || 'Semua Data') + '</div></div>' +
      '</div></div>';
  }

  function reportPrintFooter() {
    return '<div class="print-only-footer">' +
      '<div class="print-sign-grid">' +
      '<div class="print-sign-box"><div class="print-sign-role">Dibuat Oleh</div><div class="print-sign-line"></div><div class="print-sign-name">' + esc(state.user ? state.user.name : 'Petugas') + '</div></div>' +
      '<div class="print-sign-box"><div class="print-sign-role">Diperiksa Oleh (Gudang / QC)</div><div class="print-sign-line"></div><div class="print-sign-name">( ………………………………… )</div></div>' +
      '<div class="print-sign-box"><div class="print-sign-role">Disetujui Oleh (Marketing / Pimpinan)</div><div class="print-sign-line"></div><div class="print-sign-name">( ………………………………… )</div></div>' +
      '</div></div>';
  }

  function reportKpiCard(val, lbl, sub, tone) {
    return '<div class="kpi-card ' + (tone || 'info') + '" style="padding:14px 16px">' +
      '<div class="kpi-card-val" style="font-size:1.55rem">' + val + '</div>' +
      '<div class="kpi-card-lbl">' + esc(lbl) + '</div>' +
      (sub ? '<div class="kpi-card-sub">' + esc(sub) + '</div>' : '') +
      '</div>';
  }

  function viewReports() {
    var f = ensureReportFilter();
    var rTab = state.reportTab || 'receipts';
    var srAll = state.srs || [];
    var prodAll = state.productionOrders || [];
    var tabsHtml = '<div class="tabs mb no-print">' +
      '<button type="button" class="tab' + (rTab === 'receipts' ? ' active' : '') + '" data-act="reportTab" data-arg="receipts">📦 Penerimaan Gudang (' + state.receipts.length + ')</button>' +
      '<button type="button" class="tab' + (rTab === 'srs' ? ' active' : '') + '" data-act="reportTab" data-arg="srs">✈️ Sample &amp; RWBILL (' + srAll.length + ')</button>' +
      '<button type="button" class="tab' + (rTab === 'prodqc' ? ' active' : '') + '" data-act="reportTab" data-arg="prodqc">🏭 Produksi &amp; QC (' + prodAll.length + ')</button>' +
      '<button type="button" class="tab' + (rTab === 'audit' ? ' active' : '') + '" data-act="reportTab" data-arg="audit">🛡 Log Audit (' + state.audit.length + ')</button>' +
      '</div>';

    if (rTab === 'prodqc') {
      var prodRows = filteredProdOrdersReport();
      var issRows = filteredIssuancesReport();
      var qcRows = filteredQcScansReport();
      var prodIdsMap = {};
      prodRows.forEach(function (p) { prodIdsMap[p.id] = true; });
      var ctnRows = (state.exportCartons || []).filter(function (c) {
        if (!f.prodQ) return true;
        if (prodIdsMap[c.prodId]) return true;
        var hay = (c.id + ' ' + c.prodId + ' ' + c.jobCode + ' ' + c.cartonNo + ' ' + c.status + ' ' + c.packedBy + ' ' + (c.verifiedBy || '')).toLowerCase();
        return hay.indexOf(f.prodQ.toLowerCase()) !== -1;
      });
      var runningCount = prodRows.filter(function (p) { return p.status === 'Berjalan'; }).length;
      var closedCount = prodRows.filter(function (p) { return p.status === 'QC Selesai' || p.status === 'Tutup / Ekspor'; }).length;
      var sumBuyerExport = 0;
      var sumSewTarget = 0;
      var sumSewDone = 0;
      var sumPackDone = 0;
      prodRows.forEach(function (pr) {
        var mx = computeProdMatrix(pr);
        sumBuyerExport += mx.totals.buyerPoQty;
        sumSewTarget += mx.totals.sewingTargetQty;
        sumSewDone += mx.totals.sewGood;
        sumPackDone += mx.totals.packedPcs;
      });
      var sumSewRem = Math.max(0, sumSewTarget - sumSewDone);
      var sumPackRem = Math.max(0, sumBuyerExport - sumPackDone);
      var totalCartonsCount = ctnRows.reduce(function (a, c) { return a + (Number(c.cartonCount) || 1); }, 0);
      var totalBulk = issRows.filter(function (i) { return i.issueType === 'BULK_ISSUE'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var totalScrap = issRows.filter(function (i) { return i.issueType === 'LINE_REPLACEMENT'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var totalRetur = issRows.filter(function (i) { return i.issueType === 'RETURN_LEFTOVER' || i.issueType === 'LINE_RETURN'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var totalPass = qcRows.filter(function (q) { return q.result === 'PASS'; }).length;
      var totalNg = qcRows.filter(function (q) { return q.result === 'NG'; }).length;
      var qcPassRate = qcRows.length ? ((totalPass / qcRows.length) * 100).toFixed(1) : '0.0';
      var prodFilterSummary = [
        f.prodQ ? ('Cari: "' + f.prodQ + '"') : '',
        f.qcStation ? ('Pos: ' + qcStationLabel(f.qcStation)) : '',
        f.qcResult ? ('Hasil QC: ' + f.qcResult) : ''
      ].filter(Boolean).join(' · ') || 'Semua Produksi, Jahit, Packing & QC';

      return tabsHtml +
        reportPrintHeader('Laporan Rekonsiliasi Produksi Massal, Jahit, Packing Ekspor & QC', prodFilterSummary) +
        '<div class="grid g4 mb report-kpi-grid">' +
          reportKpiCard(prodRows.length + ' Order', 'Target Ekspor: ' + sumBuyerExport.toLocaleString('id-ID') + ' pcs', 'Berjalan: ' + runningCount + ' · Selesai/Ekspor: ' + closedCount, 'info') +
          reportKpiCard(sumSewDone.toLocaleString('id-ID') + ' / ' + sumSewTarget.toLocaleString('id-ID'), 'Progres Jahit (Sewing)', 'Sisa harus dijahit: ' + sumSewRem.toLocaleString('id-ID') + ' pcs', sumSewRem > 0 ? 'warn' : 'ok') +
          reportKpiCard(sumPackDone.toLocaleString('id-ID') + ' / ' + sumBuyerExport.toLocaleString('id-ID'), 'Progres Packing Ekspor', 'Sisa packing: ' + sumPackRem.toLocaleString('id-ID') + ' pcs · ' + totalCartonsCount + ' karton', sumPackRem > 0 ? 'accent' : 'ok') +
          reportKpiCard(qcRows.length ? (qcPassRate + '%') : '-', 'QC Pass Rate & Label', 'PASS: ' + totalPass + ' · NG: ' + totalNg + ' · Label: ' + totalBulk.toLocaleString('id-ID') + ' (Scrap ' + totalScrap + ', Retur ' + totalRetur + ')', totalNg > 0 ? 'ng' : 'ok') +
        '</div>' +
        '<div class="card mb">' +
          '<div class="row between mb" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">Rekap Order Produksi, Jahit &amp; Packing Ekspor</h2>' +
          '<div class="row no-print" style="gap:6px;flex-wrap:wrap">' +
            '<button class="btn primary sm" type="button" data-act="exportProdSummaryCsv">Ekspor Rekap Produksi (CSV)</button>' +
            '<button class="btn sm" type="button" data-act="exportCartonsCsv">Ekspor Packing List (CSV)</button>' +
            '<button class="btn sm" type="button" data-act="exportIssuanceCsv">Ekspor Issuing (CSV)</button>' +
            '<button class="btn sm" type="button" data-act="exportProdQcCsv">Ekspor Log QC (CSV)</button>' +
            '<button class="btn sm" type="button" data-act="exportPdf">Cetak / PDF</button>' +
          '</div></div>' +
          '<form id="rpProdForm" class="report-filter-bar mb no-print">' +
            '<input type="text" id="rpProdQ" placeholder="Cari ID Produksi, Job, Buyer, Style, Line, Karton, Barcode, Operator" value="' + esc(f.prodQ) + '" style="flex:1;min-width:200px">' +
            '<select id="rpQcSt"><option value="">Semua Pos QC</option>' +
              ['INLINE_SEWING', 'ENDLINE_FINISHING', 'PACKING_CARTON'].map(function (st) { return '<option value="' + st + '"' + (f.qcStation === st ? ' selected' : '') + '>' + qcStationLabel(st) + '</option>'; }).join('') +
            '</select>' +
            '<select id="rpQcRes"><option value="">Semua Hasil QC</option>' +
              ['PASS', 'NG'].map(function (rs) { return '<option value="' + rs + '"' + (f.qcResult === rs ? ' selected' : '') + '>' + rs + '</option>'; }).join('') +
            '</select>' +
            '<div class="report-btn-group"><button class="btn primary sm" type="submit">Terapkan</button><button class="btn sm" type="button" data-act="resetReportFilter">Reset</button></div>' +
          '</form>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>ID &amp; Status</th><th>Job / Buyer / ETD</th><th>Order Ekspor</th><th>Jahit (Selesai / Sisa)</th><th>Packing (Selesai / Sisa)</th><th>Label (Keluar / Scrap)</th><th>QC PASS / NG</th><th class="no-print">Aksi</th></tr></thead><tbody>' +
          (prodRows.length ? prodRows.map(function (pr) {
            var mx = computeProdMatrix(pr);
            var tt = mx.totals;
            var iss = (state.labelIssuances || []).filter(function (i) { return i.prodId === pr.id; });
            var bulkOut = iss.filter(function (i) { return i.issueType === 'BULK_ISSUE'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
            var scrapOut = iss.filter(function (i) { return i.issueType === 'LINE_REPLACEMENT'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
            var retIn = iss.filter(function (i) { return i.issueType === 'RETURN_LEFTOVER' || i.issueType === 'LINE_RETURN'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
            var qcs = (state.qcScans || []).filter(function (q) { return q.prodId === pr.id; });
            var qPass = qcs.filter(function (q) { return q.result === 'PASS'; }).length;
            var qNg = qcs.filter(function (q) { return q.result === 'NG'; }).length;
            var qRate = qcs.length ? ((qPass / qcs.length) * 100).toFixed(1) + '%' : '-';
            return '<tr><td><strong>' + esc(pr.id) + '</strong><div><span class="badge ' + (pr.status === 'Tutup / Ekspor' ? 'ok' : (pr.status === 'QC Selesai' ? 'info' : 'warn')) + '">' + esc(pr.status) + '</span></div></td>' +
              '<td><strong>' + esc(pr.jobCode) + '</strong> · ' + esc(pr.buyer) + '<div class="small muted">' + esc(pr.style) + (pr.etdDate ? ' · ETD ' + esc(pr.etdDate) : '') + '</div><div class="small">' + (pr.approvedSrId ? '<span class="badge ok">✓ ' + esc(pr.approvedSrId) + '</span>' : '<span class="badge warn">Override</span>') + '</div></td>' +
              '<td><strong>' + tt.buyerPoQty.toLocaleString('id-ID') + ' pcs</strong><div class="small muted">Target jahit: ' + tt.sewingTargetQty.toLocaleString('id-ID') + '</div></td>' +
              '<td><strong>' + tt.sewGood.toLocaleString('id-ID') + '</strong> (' + tt.sewPct + '%)<div class="small ' + (tt.sewRemain > 0 ? 'muted' : '') + '">Sisa: <strong>' + tt.sewRemain.toLocaleString('id-ID') + '</strong></div></td>' +
              '<td><strong>' + tt.packedPcs.toLocaleString('id-ID') + '</strong> (' + tt.packPct + '%)<div class="small muted">Sisa: <strong>' + tt.packRemain.toLocaleString('id-ID') + '</strong> · ' + tt.totalCartons + ' ktn</div></td>' +
              '<td><strong>' + bulkOut.toLocaleString('id-ID') + '</strong> pcs<div class="small muted">' + (scrapOut > 0 ? 'Scrap ' + scrapOut : 'Scrap 0') + (retIn > 0 ? ' · Retur ' + retIn : '') + '</div></td>' +
              '<td><span class="badge ok">' + qPass.toLocaleString('id-ID') + ' PASS</span> ' + (qNg > 0 ? '<span class="badge ng">' + qNg.toLocaleString('id-ID') + ' NG</span>' : '<span class="badge">0 NG</span>') + '<div class="small muted">Rate: ' + qRate + '</div></td>' +
              '<td class="no-print"><button class="btn sm" type="button" data-act="openProd" data-arg="' + esc(pr.id) + '">Buka</button></td></tr>';
          }).join('') : '<tr><td colspan="8" class="muted">Belum ada order produksi massal yang cocok dengan filter.</td></tr>') + '</tbody></table></div>' +
        '</div>' +
        '<div class="card mb">' +
          '<h2 style="margin-bottom:8px">Export Packing List — Daftar Karton Ekspor (' + totalCartonsCount + ' Karton · ' + ctnRows.reduce(function (a, c) { return a + (Number(c.totalPcs) || 0); }, 0).toLocaleString('id-ID') + ' pcs)</h2>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>No. Karton &amp; Waktu</th><th>Job / Order</th><th>Jml Karton &amp; Tipe</th><th>Isi per Warna · Ukuran</th><th>Total Pcs</th><th>NW / GW (kg)</th><th>Status &amp; Verifikator</th></tr></thead><tbody>' +
          (ctnRows.length ? ctnRows.slice(0, 150).map(function (c) {
            var stCls = c.status === 'Siap Ekspor' ? 'ok' : (c.status === 'QC Lulus' ? 'info' : 'warn');
            var itemsStr = (c.items || []).map(function (it) { return esc(it.color) + ' ' + esc(it.size) + ': ' + it.qtyPerCarton + '/ktn (' + it.totalQty + ' pcs)'; }).join('<br>');
            return '<tr><td><strong>' + esc(c.cartonNo) + '</strong><div class="small muted">' + esc(c.createdAt) + '</div></td>' +
              '<td><strong>' + esc(c.jobCode) + '</strong><div class="small muted">' + esc(c.prodId) + '</div></td>' +
              '<td><strong>' + c.cartonCount + ' ktn</strong><div><span class="badge">' + esc(c.packingType) + '</span></div></td>' +
              '<td class="small">' + itemsStr + '</td>' +
              '<td><strong>' + Number(c.totalPcs || 0).toLocaleString('id-ID') + '</strong> pcs</td>' +
              '<td class="small">' + (c.netWeight || c.grossWeight ? ('NW ' + c.netWeight + ' / GW ' + c.grossWeight) : '-') + '</td>' +
              '<td><span class="badge ' + stCls + '">' + esc(c.status) + '</span><div class="small muted">Pack: ' + esc(c.packedBy) + (c.verifiedBy ? '<br>Verif: ' + esc(c.verifiedBy) : '') + '</div></td></tr>';
          }).join('') : '<tr><td colspan="7" class="muted">Belum ada catatan karton packing ekspor.</td></tr>') + '</tbody></table></div>' +
        '</div>' +
        '<div class="card mb">' +
          '<h2 style="margin-bottom:8px">Riwayat Issuing, Penggantian &amp; Retur Label Line (' + issRows.length + ')</h2>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Waktu &amp; ID</th><th>Tipe</th><th>Job / PO</th><th>Line</th><th>Warna · Ukuran · Qty</th><th>Verifikasi Barcode</th><th>Gudang → Penerima</th></tr></thead><tbody>' +
          (issRows.length ? issRows.slice(0, 100).map(function (li) {
            return '<tr><td><strong>' + esc(li.id) + '</strong><div class="small muted">' + esc(li.createdAt) + '</div></td>' +
              '<td>' + issueTypeBadge(li.issueType) + (li.reason ? '<div class="small muted">' + esc(li.reason) + '</div>' : '') + '</td>' +
              '<td><strong>' + esc(li.jobCode) + '</strong><div class="small muted">' + esc(li.poNumber) + '</div></td>' +
              '<td>' + esc(li.lineName) + '</td>' +
              '<td>' + esc(li.color) + ' · <strong>' + esc(li.size) + '</strong> × <strong>' + Number(li.qty || 0).toLocaleString('id-ID') + '</strong> pcs</td>' +
              '<td>' + (li.scannedUpc ? '<code>' + esc(li.scannedUpc) + '</code> ' : '') + (li.verifiedOk ? '<span class="badge ok">✓ Cocok</span>' : '<span class="badge warn">Visual</span>') + '</td>' +
              '<td class="small">' + esc(li.issuedBy || '-') + ' → <strong>' + esc(li.receivedBy || '-') + '</strong></td></tr>';
          }).join('') : '<tr><td colspan="7" class="muted">Belum ada riwayat pengeluaran atau retur label ke line produksi.</td></tr>') + '</tbody></table></div>' +
        '</div>' +
        '<div class="card">' +
          '<h2 style="margin-bottom:8px">Log Scan QC &amp; Temuan NG (' + qcRows.length + ')</h2>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Waktu</th><th>Pos QC &amp; Line</th><th>Job / Style</th><th>Barcode / Mode</th><th>Warna · Ukuran</th><th>Hasil</th><th>Catatan NG &amp; Foto</th><th>Operator QC</th></tr></thead><tbody>' +
          (qcRows.length ? qcRows.slice(0, 150).map(function (q) {
            return '<tr><td class="small">' + esc(q.createdAt) + '</td>' +
              '<td><strong>' + esc(qcStationLabel(q.station)) + '</strong><div class="small muted">' + esc(q.lineName) + (q.cartonNo ? ' · Karton ' + esc(q.cartonNo) : '') + '</div></td>' +
              '<td><strong>' + esc(q.jobCode) + '</strong><div class="small muted">' + esc(q.buyer) + ' · ' + esc(q.style) + '</div></td>' +
              '<td>' + (q.scannedCode && q.scannedCode !== 'VISUAL' ? '<code>' + esc(q.scannedCode) + '</code>' : '<span class="badge">VISUAL</span>') + '</td>' +
              '<td>' + esc(q.matchedColor || q.expectedColor || '-') + ' · <strong>' + esc(q.matchedSize || q.expectedSize || '-') + '</strong></td>' +
              '<td><span class="badge ' + (q.result === 'PASS' ? 'ok' : 'ng') + '">' + esc(q.result) + '</span></td>' +
              '<td class="small">' + (q.failReason ? '<strong>' + esc(q.failReason) + '</strong>' : '<span class="muted">-</span>') + (q.photoPath ? ' · <a href="/' + esc(q.photoPath) + '" target="_blank">📷 Foto</a>' : '') + '</td>' +
              '<td class="small">' + esc(q.operatorName || '-') + '</td></tr>';
          }).join('') : '<tr><td colspan="8" class="muted">Belum ada log scan QC yang sesuai dengan filter.</td></tr>') + '</tbody></table></div>' +
        '</div>' +
        reportPrintFooter();
    }

    if (rTab === 'srs') {
      var srRows = filteredSrsReport();
      var rplRows = filteredReplacementsReport(srRows);
      var srBuyers = [];
      (state.srs || []).forEach(function (s) { if (s.buyer && srBuyers.indexOf(s.buyer) === -1) srBuyers.push(s.buyer); });
      var totalSrQty = srRows.reduce(function (a, s) { return a + (Number(s.qty) || 0); }, 0);
      var shippedSrs = srRows.filter(function (s) { return s.status === 'Terkirim'; });
      var awbCount = srRows.filter(function (s) { return s.shipment && s.shipment.awbNumber; }).length;
      var approvedCount = srRows.filter(function (s) { return s.buyerFeedback && s.buyerFeedback.status === 'Approved'; }).length;
      var rejectedCount = srRows.filter(function (s) { return s.buyerFeedback && s.buyerFeedback.status === 'Rejected'; }).length;
      var waitingFbCount = srRows.length - approvedCount - rejectedCount;
      var totalRplQty = rplRows.filter(function (r) { return r.status !== 'Ditolak'; }).reduce(function (a, r) { return a + (Number(r.qtyReplace) || 0); }, 0);
      var pendingRplCount = rplRows.filter(function (r) { return r.status === 'Diminta' || r.status === 'Dikeluarkan Gudang'; }).length;
      var srFilterSummary = [
        f.srQ ? ('Cari: "' + f.srQ + '"') : '',
        f.srBuyer ? ('Buyer: ' + f.srBuyer) : '',
        f.srStatus ? ('Status: ' + f.srStatus.replace(/__/g, '')) : ''
      ].filter(Boolean).join(' · ') || 'Semua Sample Request';

      return tabsHtml +
        reportPrintHeader('Laporan Sample Request, Bukti Kirim RWBILL & Penggantian Label', srFilterSummary) +
        '<div class="grid g4 mb report-kpi-grid">' +
          reportKpiCard(srRows.length, 'Total Sample Request', 'Total order sample: ' + totalSrQty.toLocaleString('id-ID') + ' pcs', 'info') +
          reportKpiCard(shippedSrs.length + ' / ' + srRows.length, 'Terkirim ke Buyer', awbCount + ' SR sudah memiliki RWBILL/AWB', shippedSrs.length > 0 ? 'ok' : 'accent') +
          reportKpiCard(approvedCount + ' Approved', 'Respon Buyer', 'Rejected: ' + rejectedCount + ' · Menunggu: ' + waitingFbCount, rejectedCount > 0 ? 'warn' : 'ok') +
          reportKpiCard(totalRplQty + ' pcs', 'Penggantian / Scrap Label', rplRows.length + ' tiket RPL' + (pendingRplCount ? ' (' + pendingRplCount + ' aktif)' : ''), totalRplQty > 0 ? 'warn' : 'ok') +
        '</div>' +
        '<div class="card mb">' +
          '<div class="row between mb" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">Daftar Sample Request &amp; Bukti Kirim RWBILL</h2>' +
          '<div class="row no-print" style="gap:6px;flex-wrap:wrap">' +
            '<button class="btn primary sm" type="button" data-act="exportSrCsv">Ekspor Sample &amp; RWBILL (CSV)</button>' +
            (rplRows.length ? '<button class="btn sm" type="button" data-act="exportRplCsv">Ekspor Penggantian (CSV)</button>' : '') +
            '<button class="btn sm" type="button" data-act="exportPdf">Cetak / PDF</button>' +
          '</div></div>' +
          '<form id="rpSrForm" class="report-filter-bar mb no-print">' +
            '<input type="text" id="rpSrQ" placeholder="Cari ID SR, Job, Style, Warna, Kurir, RWBILL/AWB" value="' + esc(f.srQ) + '" style="flex:1;min-width:200px">' +
            '<select id="rpSrBuyer"><option value="">Semua Buyer</option>' +
              srBuyers.map(function (b) { return '<option value="' + esc(b) + '"' + (f.srBuyer === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') +
            '</select>' +
            '<select id="rpSrStatus"><option value="">Semua Status &amp; Respon</option>' +
              ['Diminta', 'Label dikeluarkan', 'Diterima sample', 'Sample selesai', 'Lulus periksa', 'Terkirim'].map(function (st) { return '<option value="' + st + '"' + (f.srStatus === st ? ' selected' : '') + '>' + st + '</option>'; }).join('') +
              '<option value="__APPROVED__"' + (f.srStatus === '__APPROVED__' ? ' selected' : '') + '>✓ Buyer Approved</option>' +
              '<option value="__REJECTED__"' + (f.srStatus === '__REJECTED__' ? ' selected' : '') + '>✕ Buyer Rejected</option>' +
            '</select>' +
            '<div class="report-btn-group"><button class="btn primary sm" type="submit">Terapkan</button><button class="btn sm" type="button" data-act="resetReportFilter">Reset</button></div>' +
          '</form>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>ID &amp; Target</th><th>Job / Buyer / Style</th><th>Tahap &amp; Round</th><th>Warna · Ukuran · Qty</th><th>Penggantian (RPL)</th><th>Status</th><th>Kurir &amp; RWBILL / AWB</th><th>Respon Buyer</th><th class="no-print">Aksi</th></tr></thead><tbody>' +
          (srRows.length ? srRows.map(function (s) {
            var sh = s.shipment || {};
            var fb = s.buyerFeedback;
            var myRpls = (state.srReplacements || []).filter(function (r) { return r.srId === s.id && r.status !== 'Ditolak'; });
            var rplQty = myRpls.reduce(function (a, r) { return a + (Number(r.qtyReplace) || 0); }, 0);
            var refCount = (s.refDocs || []).length;
            return '<tr><td><strong>' + esc(s.id) + '</strong><div class="small muted">Target: ' + esc(s.shipDate) + '</div></td>' +
              '<td><strong>' + esc(s.buyer) + '</strong><div class="small muted">' + (s.jobCode ? '[' + esc(s.jobCode) + '] ' : '') + esc(s.style) + '</div></td>' +
              '<td>' + esc(s.sampleType || 'PP Sample') + ' · <strong>R' + (s.submissionRound || 1) + '</strong>' + (refCount ? '<div class="small muted">📎 ' + refCount + ' dok acuan</div>' : '') + '</td>' +
              '<td>' + esc(s.color) + ' · <strong>' + esc(s.size) + '</strong> × ' + s.qty + '</td>' +
              '<td>' + (rplQty > 0 ? '<span class="badge warn">+' + rplQty + ' pcs (' + myRpls.length + '×)</span>' : '<span class="small muted">0</span>') + '</td>' +
              '<td>' + statusBadge(s.status) + (s.decision ? ' ' + decisionBadge(s.decision) : '') + '</td>' +
              '<td>' + (sh.awbNumber ? '<strong>' + esc(sh.courier) + '</strong><br><code>' + esc(sh.awbNumber) + '</code> (' + ((sh.documents || []).length) + ' dok)' : '<span class="muted">-</span>') + '</td>' +
              '<td>' + (fb ? ('<span class="badge ' + (fb.status === 'Approved' ? 'ok' : 'ng') + '">' + esc(fb.status) + '</span><div class="small muted">' + esc(fb.reviewer) + '</div>') : '<span class="muted">Menunggu</span>') + '</td>' +
              '<td class="no-print"><button class="btn sm" type="button" data-act="openSr" data-arg="' + esc(s.id) + '">Detail</button></td></tr>';
          }).join('') : '<tr><td colspan="9" class="muted">Tidak ada Sample Request yang cocok dengan filter.</td></tr>') + '</tbody></table></div>' +
        '</div>' +
        '<div class="card">' +
          '<h2 style="margin-bottom:8px">Riwayat Penggantian Label Sample / Scrap (RPL · ' + rplRows.length + ' Tiket)</h2>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>ID Tiket &amp; Waktu</th><th>ID Sample &amp; Style</th><th>Komponen Label &amp; Qty</th><th>Alasan Cacat &amp; Bukti Foto</th><th>Status</th><th>Riwayat Serah Terima</th></tr></thead><tbody>' +
          (rplRows.length ? rplRows.map(function (r) {
            var srObj = findSr(r.srId);
            var stCls = r.status === 'Diterima Sample' ? 'ok' : (r.status === 'Ditolak' ? 'ng' : (r.status === 'Dikeluarkan Gudang' ? 'info' : 'warn'));
            return '<tr><td><strong>' + esc(r.id) + '</strong><div class="small muted">' + esc(r.requestedAt) + '</div></td>' +
              '<td><strong>' + esc(r.srId) + '</strong>' + (srObj ? '<div class="small muted">' + esc(srObj.buyer) + ' · ' + esc(srObj.style) + ' (' + esc(srObj.color) + '/' + esc(srObj.size) + ')</div>' : '') + '</td>' +
              '<td><strong>' + Number(r.qtyReplace || 0) + ' pcs</strong><div class="small muted">' + esc((r.labels || []).join(', ')) + '</div></td>' +
              '<td class="small"><strong>' + esc(r.reason) + '</strong>' + (r.notes ? '<div class="muted">' + esc(r.notes) + '</div>' : '') + (r.defectPhotoPath ? '<div><a href="/' + esc(r.defectPhotoPath) + '" target="_blank">📷 Lihat Foto Cacat</a></div>' : '') + '</td>' +
              '<td><span class="badge ' + stCls + '">' + esc(r.status) + '</span>' + (r.rejectedReason ? '<div class="small muted">' + esc(r.rejectedReason) + '</div>' : '') + '</td>' +
              '<td class="small">Minta: ' + esc(r.requestedBy) + (r.issuedBy ? '<br>Gudang: ' + esc(r.issuedBy) + ' (' + esc(r.issuedAt) + ')' : '') + (r.receivedBy ? '<br>Terima: ' + esc(r.receivedBy) + ' (' + esc(r.receivedAt) + ')' : '') + '</td></tr>';
          }).join('') : '<tr><td colspan="6" class="muted">Belum ada permintaan penggantian label sample (0% scrap sample).</td></tr>') + '</tbody></table></div>' +
        '</div>' +
        reportPrintFooter();
    }

    if (rTab === 'audit') {
      var auditRows = filteredAuditReport();
      var auditUsers = [];
      (state.audit || []).forEach(function (a) { if (a.user && auditUsers.indexOf(a.user) === -1) auditUsers.push(a.user); });
      var auditFilterSummary = [
        f.auditQ ? ('Cari: "' + f.auditQ + '"') : '',
        f.auditUser ? ('Pengguna: ' + f.auditUser) : ''
      ].filter(Boolean).join(' · ') || 'Semua Log Audit Terbaru';

      return tabsHtml +
        reportPrintHeader('Log Audit Sistem (U-02 · Append-Only)', auditFilterSummary) +
        '<div class="card">' +
          '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
            '<div><h2 style="margin:0">Log Audit Sistem (U-02)</h2><div class="small muted">Menampilkan ' + auditRows.length + ' dari ' + state.audit.length + ' entri log terbaru (pencatatan append-only tidak dapat dihapus).</div></div>' +
            '<div class="row no-print" style="gap:6px;flex-wrap:wrap"><button class="btn primary sm" type="button" data-act="exportAuditCsv">Ekspor Log Audit (CSV)</button><button class="btn sm" type="button" data-act="exportPdf">Cetak / PDF</button></div>' +
          '</div>' +
          '<form id="rpAuditForm" class="report-filter-bar mb no-print">' +
            '<input type="text" id="rpAuditQ" placeholder="Cari aksi, objek, ID, tanggal (YYYY-MM-DD)" value="' + esc(f.auditQ) + '" style="flex:1;min-width:200px">' +
            '<select id="rpAuditUser"><option value="">Semua Pengguna</option>' +
              auditUsers.map(function (u) { return '<option value="' + esc(u) + '"' + (f.auditUser === u ? ' selected' : '') + '>' + esc(u) + '</option>'; }).join('') +
            '</select>' +
            '<div class="report-btn-group"><button class="btn primary sm" type="submit">Terapkan</button><button class="btn sm" type="button" data-act="resetReportFilter">Reset</button></div>' +
          '</form>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th style="width:48px">#</th><th>Waktu</th><th>Pengguna</th><th>Aksi</th><th>Objek</th></tr></thead><tbody>' +
          (auditRows.length ? auditRows.map(function (a, idx) {
            return '<tr><td class="small muted">' + (idx + 1) + '</td><td class="small">' + esc(a.at) + '</td><td><strong>' + esc(a.user) + '</strong></td><td>' + esc(a.action) + '</td><td><code>' + esc(a.object) + '</code></td></tr>';
          }).join('') : '<tr><td colspan="5" class="muted">Tidak ada log audit yang cocok dengan filter.</td></tr>') +
          '</tbody></table></div>' +
        '</div>' +
        reportPrintFooter();
    }

    // Tab 1 (default): Penerimaan Gudang (R-02 & R-04)
    var rows = filteredReceipts();
    var buyers = [];
    (state.pos || []).forEach(function (p) { if (p.buyer && buyers.indexOf(p.buyer) === -1) buyers.push(p.buyer); });
    var terimaCount = rows.filter(function (r) { return r.decision === 'TERIMA'; }).length;
    var holdRejectCount = rows.filter(function (r) { return r.decision === 'TAHAN' || r.decision === 'TOLAK'; }).length;
    var waitMktCount = rows.filter(function (r) { return r.decision === 'MENUNGGU MARKETING'; }).length;
    var batchPassRate = rows.length ? ((terimaCount / rows.length) * 100).toFixed(1) : '0.0';
    var totalSamples = rows.reduce(function (a, r) { return a + (Number(r.samples) || 0); }, 0);
    var totalFailed = rows.reduce(function (a, r) { return a + (Number(r.failed) || 0); }, 0);
    var defectRate = totalSamples > 0 ? ((totalFailed / totalSamples) * 100).toFixed(2) : '0.00';
    var uniquePos = {};
    rows.forEach(function (r) { if (r.poNumber) uniquePos[r.poNumber] = true; });
    var supSummary = computeSupplierSummary(rows);
    var rcvFilterSummary = [
      f.q ? ('Cari: "' + f.q + '"') : '',
      f.buyer ? ('Buyer: ' + f.buyer) : '',
      f.decision ? ('Keputusan: ' + f.decision) : '',
      (f.dateFrom || f.dateTo) ? ('Periode: ' + (f.dateFrom || 'Awal') + ' s/d ' + (f.dateTo || 'Sekarang')) : ''
    ].filter(Boolean).join(' · ') || 'Semua Penerimaan Gudang';

    return tabsHtml +
      reportPrintHeader('Laporan Penerimaan Gudang & Performa Supplier (R-02 / R-04)', rcvFilterSummary) +
      '<div class="grid g4 mb report-kpi-grid">' +
        reportKpiCard(rows.length, 'Total Batch Penerimaan', Object.keys(uniquePos).length + ' VPO · ' + (waitMktCount ? waitMktCount + ' tunggu Marketing' : 'Semua terproses'), 'info') +
        reportKpiCard(rows.length ? (batchPassRate + '%') : '-', 'Tingkat Lulus Batch', 'TERIMA: ' + terimaCount + ' · TAHAN/TOLAK: ' + holdRejectCount, holdRejectCount > 0 ? 'warn' : 'ok') +
        reportKpiCard(totalSamples.toLocaleString('id-ID'), 'Total Sampel Diperiksa', 'Sampling AQL / Visual di Gudang', 'accent') +
        reportKpiCard(totalFailed.toLocaleString('id-ID') + ' (' + defectRate + '%)', 'Sampel Gagal / Defect', totalFailed > 0 ? 'Perlu evaluasi supplier terkait' : 'Zero defect pada periode ini', totalFailed > 0 ? 'ng' : 'ok') +
      '</div>' +
      '<div class="card mb">' +
        '<div class="row between mb" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">Riwayat Penerimaan Gudang (R-02)</h2>' +
        '<div class="row no-print" style="gap:6px;flex-wrap:wrap">' +
          '<button class="btn primary sm" type="button" data-act="exportCsv">Ekspor Penerimaan (CSV)</button>' +
          '<button class="btn sm" type="button" data-act="exportSupplierCsv">Ekspor Supplier (CSV)</button>' +
          '<button class="btn sm" type="button" data-act="exportPdf">Cetak / PDF</button>' +
        '</div></div>' +
        '<form id="rpForm" class="report-filter-bar mb no-print">' +
          '<input type="text" id="rpQ" placeholder="Cari ID, PO, Job, Style, Supplier, Petugas" value="' + esc(f.q) + '" style="flex:1;min-width:190px">' +
          '<select id="rpBuyer"><option value="">Semua Buyer</option>' +
            buyers.map(function (b) { return '<option value="' + esc(b) + '"' + (f.buyer === b ? ' selected' : '') + '>' + esc(b) + '</option>'; }).join('') +
          '</select>' +
          '<select id="rpD"><option value="">Semua Keputusan</option>' +
            ['TERIMA', 'TAHAN', 'TOLAK', 'MENUNGGU MARKETING'].map(function (d) { return '<option value="' + d + '"' + (f.decision === d ? ' selected' : '') + '>' + d + '</option>'; }).join('') +
          '</select>' +
          '<input type="date" id="rpFrom" value="' + esc(f.dateFrom) + '" title="Dari tanggal">' +
          '<input type="date" id="rpTo" value="' + esc(f.dateTo) + '" title="Sampai tanggal">' +
          '<div class="report-btn-group"><button class="btn primary sm" type="submit">Terapkan</button><button class="btn sm" type="button" data-act="resetReportFilter">Reset</button></div>' +
        '</form>' +
        '<div class="table-wrap"><table class="wide-table"><thead><tr><th>ID &amp; Rev</th><th>Tanggal</th><th>Job &amp; Buyer</th><th>PO / Style</th><th>Supplier</th><th>Sampel / Gagal</th><th>Keputusan</th><th>Petugas &amp; Catatan</th></tr></thead><tbody>' +
        (rows.length ? rows.map(function (r) {
          var meta = receiptBuyerJob(r);
          var rDef = (Number(r.samples) || 0) > 0 ? (((Number(r.failed) || 0) / Number(r.samples)) * 100).toFixed(1) : '0.0';
          return '<tr><td><strong>' + esc(r.id) + '</strong>' + (r.revision ? '<div class="small muted">' + esc(r.revision) + '</div>' : '') + '</td>' +
            '<td class="small">' + esc(r.date) + '</td>' +
            '<td><strong>' + esc(meta.buyer) + '</strong>' + (meta.jobCode ? '<div class="small muted">Job ' + esc(meta.jobCode) + '</div>' : '') + '</td>' +
            '<td><strong>' + esc(r.poNumber) + '</strong><div class="small muted">' + esc(r.style) + (meta.labelType ? ' · ' + esc(meta.labelType) : '') + '</div></td>' +
            '<td>' + esc(r.supplier) + '</td>' +
            '<td><strong>' + Number(r.samples || 0) + '</strong> / ' + (Number(r.failed) > 0 ? '<span class="badge ng">' + r.failed + ' (' + rDef + '%)</span>' : '<span class="badge ok">0</span>') + '</td>' +
            '<td>' + decisionBadge(r.decision) + '</td>' +
            '<td class="small"><strong>' + esc(r.officer) + '</strong>' + (r.note ? '<div class="muted">' + esc(r.note) + '</div>' : '') + '</td></tr>';
        }).join('') : '<tr><td colspan="8" class="muted">Tidak ada data penerimaan gudang yang cocok dengan filter.</td></tr>') + '</tbody></table></div>' +
        '<p class="small muted mt">Laporan siap diunggah manual ke portal buyer (R-06). Hasil tidak dapat diubah setelah selesai; koreksi dicatat sebagai revisi (U-03).</p>' +
      '</div>' +
      '<div class="card">' +
        '<h2 style="margin-bottom:8px">Ringkasan Performa Supplier (R-04 · ' + supSummary.length + ' Supplier)</h2>' +
        '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Supplier</th><th>Total Batch</th><th>TERIMA</th><th>TAHAN / TOLAK</th><th>Total Sampel</th><th>Gagal</th><th>Defect Rate</th><th>Tingkat Lulus</th></tr></thead><tbody>' +
        (supSummary.length ? supSummary.map(function (sp) {
          var tone = sp.defectRate >= 5 ? 'ng' : (sp.defectRate > 0 ? 'warn' : 'ok');
          return '<tr><td><strong>' + esc(sp.supplier) + '</strong></td>' +
            '<td>' + sp.batches + '</td>' +
            '<td><span class="badge ok">' + sp.terima + '</span></td>' +
            '<td>' + ((sp.tahan + sp.tolak) > 0 ? '<span class="badge ng">' + (sp.tahan + sp.tolak) + '</span>' : '<span class="small muted">0</span>') + '</td>' +
            '<td>' + sp.samples.toLocaleString('id-ID') + '</td>' +
            '<td>' + (sp.failed > 0 ? '<span class="badge ng">' + sp.failed + '</span>' : '0') + '</td>' +
            '<td><span class="badge ' + tone + '">' + sp.defectRate.toFixed(2) + '%</span></td>' +
            '<td><strong>' + sp.passRate.toFixed(1) + '%</strong></td></tr>';
        }).join('') : '<tr><td colspan="8" class="muted">Belum ada data supplier pada periode ini.</td></tr>') + '</tbody></table></div>' +
      '</div>' +
      reportPrintFooter();
  }

  function bindReports() {
    var rf = document.getElementById('rpForm');
    if (rf) rf.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = ensureReportFilter();
      f.q = (document.getElementById('rpQ').value || '').trim();
      f.buyer = document.getElementById('rpBuyer').value || '';
      f.decision = document.getElementById('rpD').value || '';
      f.dateFrom = document.getElementById('rpFrom').value || '';
      f.dateTo = document.getElementById('rpTo').value || '';
      render();
    });
    var srf = document.getElementById('rpSrForm');
    if (srf) srf.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = ensureReportFilter();
      f.srQ = (document.getElementById('rpSrQ').value || '').trim();
      f.srBuyer = document.getElementById('rpSrBuyer').value || '';
      f.srStatus = document.getElementById('rpSrStatus').value || '';
      render();
    });
    var prf = document.getElementById('rpProdForm');
    if (prf) prf.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = ensureReportFilter();
      f.prodQ = (document.getElementById('rpProdQ').value || '').trim();
      f.qcStation = document.getElementById('rpQcSt').value || '';
      f.qcResult = document.getElementById('rpQcRes').value || '';
      render();
    });
    var auf = document.getElementById('rpAuditForm');
    if (auf) auf.addEventListener('submit', function (e) {
      e.preventDefault();
      var f = ensureReportFilter();
      f.auditQ = (document.getElementById('rpAuditQ').value || '').trim();
      f.auditUser = document.getElementById('rpAuditUser').value || '';
      render();
    });
  }

  function sanitizeCsvCell(val) {
    var s = (val === undefined || val === null) ? '' : String(val);
    if (/^[=+@\t\r]/.test(s) || (/^-/.test(s) && !/^-\d+(\.\d+)?$/.test(s))) {
      s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function downloadCsvFile(filename, head, rows, auditLabel) {
    if (!rows || !rows.length) {
      toast('Tidak ada data untuk diekspor sesuai filter saat ini.');
      return;
    }
    var csv = [head].concat(rows)
      .map(function (line) { return line.map(sanitizeCsvCell).join(';'); })
      .join('\r\n');
    var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    logAudit(auditLabel || 'Ekspor laporan CSV', rows.length + ' baris');
    toast('Berhasil mengekspor ' + rows.length + ' baris ke ' + filename);
  }

  function exportCsv() {
    var rows = filteredReceipts();
    var head = ['ID', 'Revisi', 'Tanggal', 'Job', 'Buyer', 'PO', 'Jenis Label', 'Supplier', 'Style', 'Sampel', 'Gagal', 'Defect (%)', 'Keputusan', 'Petugas', 'Catatan'];
    var data = rows.map(function (r) {
      var meta = receiptBuyerJob(r);
      var defPct = (Number(r.samples) || 0) > 0 ? (((Number(r.failed) || 0) / Number(r.samples)) * 100).toFixed(2) : '0.00';
      return [r.id, r.revision || '', r.date, meta.jobCode, meta.buyer, r.poNumber, meta.labelType, r.supplier, r.style, r.samples, r.failed, defPct, r.decision, r.officer, r.note || ''];
    });
    downloadCsvFile('laporan-penerimaan-' + today() + '.csv', head, data, 'Ekspor laporan Penerimaan Gudang CSV');
  }

  function exportSupplierCsv() {
    var sup = computeSupplierSummary(filteredReceipts());
    var head = ['Supplier', 'Total Batch', 'TERIMA', 'TAHAN', 'TOLAK', 'Menunggu Marketing', 'Total Sampel', 'Sampel Gagal', 'Defect Rate (%)', 'Tingkat Lulus Batch (%)'];
    var data = sup.map(function (s) {
      return [s.supplier, s.batches, s.terima, s.tahan, s.tolak, s.pending, s.samples, s.failed, s.defectRate.toFixed(2), s.passRate.toFixed(1)];
    });
    downloadCsvFile('laporan-performa-supplier-' + today() + '.csv', head, data, 'Ekspor laporan Performa Supplier CSV');
  }

  function exportSrCsv() {
    var rows = filteredSrsReport();
    var head = ['ID', 'Job', 'Buyer', 'Style', 'Jenis Sample', 'Round', 'Warna', 'Ukuran', 'Qty Awal', 'Qty Penggantian (RPL)', 'Status', 'Kurir', 'RWBILL/AWB', 'Jumlah Dokumen Kirim', 'Tanggal Kirim', 'Respon Buyer', 'Reviewer Buyer'];
    var data = rows.map(function (s) {
      var sh = s.shipment || {};
      var fb = s.buyerFeedback || {};
      var rplQty = (state.srReplacements || []).filter(function (r) { return r.srId === s.id && r.status !== 'Ditolak'; }).reduce(function (a, r) { return a + (Number(r.qtyReplace) || 0); }, 0);
      return [s.id, s.jobCode || '', s.buyer, s.style, s.sampleType || 'PP Sample', s.submissionRound || 1, s.color, s.size, s.qty, rplQty, s.status, sh.courier || '', sh.awbNumber || '', (sh.documents || []).length, sh.shippedDate || s.shipDate || '', fb.status || '', fb.reviewer || ''];
    });
    downloadCsvFile('laporan-sample-rwbill-' + today() + '.csv', head, data, 'Ekspor laporan Sample & RWBILL CSV');
  }

  function exportRplCsv() {
    var rows = filteredReplacementsReport(filteredSrsReport());
    var head = ['ID Tiket', 'Waktu Permintaan', 'ID Sample', 'Buyer', 'Style', 'Warna', 'Ukuran', 'Qty Pengganti', 'Komponen Label', 'Alasan Cacat', 'Catatan', 'Status', 'Peminta', 'Dikeluarkan Gudang', 'Waktu Keluar', 'Diterima Sample', 'Waktu Terima'];
    var data = rows.map(function (r) {
      var s = findSr(r.srId) || {};
      return [r.id, r.requestedAt, r.srId, s.buyer || '', s.style || '', s.color || '', s.size || '', r.qtyReplace, (r.labels || []).join(', '), r.reason, r.notes || '', r.status, r.requestedBy, r.issuedBy || '', r.issuedAt || '', r.receivedBy || '', r.receivedAt || ''];
    });
    downloadCsvFile('laporan-penggantian-label-sample-' + today() + '.csv', head, data, 'Ekspor laporan Penggantian Label Sample CSV');
  }

  function exportProdSummaryCsv() {
    var rows = filteredProdOrdersReport();
    var head = ['ID Produksi', 'Mulai', 'Job', 'Buyer PO', 'Buyer', 'Style', 'ETD', 'Destinasi', 'Status', 'Order Ekspor (pcs)', 'Target Jahit (pcs)', 'Sudah Jahit (pcs)', 'Sisa Jahit (pcs)', 'Sudah Packing (pcs)', 'Sisa Packing (pcs)', 'Total Karton', 'Issuing Label (pcs)', 'Scrap Label (pcs)', 'Retur Label (pcs)', 'QC PASS', 'QC NG', 'QC Pass Rate (%)'];
    var data = rows.map(function (pr) {
      var mx = computeProdMatrix(pr);
      var tt = mx.totals;
      var iss = (state.labelIssuances || []).filter(function (i) { return i.prodId === pr.id; });
      var bulkOut = iss.filter(function (i) { return i.issueType === 'BULK_ISSUE'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var scrapOut = iss.filter(function (i) { return i.issueType === 'LINE_REPLACEMENT'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var retIn = iss.filter(function (i) { return i.issueType === 'RETURN_LEFTOVER' || i.issueType === 'LINE_RETURN'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var qcs = (state.qcScans || []).filter(function (q) { return q.prodId === pr.id; });
      var qPass = qcs.filter(function (q) { return q.result === 'PASS'; }).length;
      var qNg = qcs.filter(function (q) { return q.result === 'NG'; }).length;
      var qRate = qcs.length ? ((qPass / qcs.length) * 100).toFixed(1) : '0.0';
      return [pr.id, pr.startedAt, pr.jobCode, pr.buyerPo || '', pr.buyer, pr.style, pr.etdDate || '', pr.destination || '', pr.status, tt.buyerPoQty, tt.sewingTargetQty, tt.sewGood, tt.sewRemain, tt.packedPcs, tt.packRemain, tt.totalCartons, bulkOut, scrapOut, retIn, qPass, qNg, qRate];
    });
    downloadCsvFile('laporan-rekap-produksi-ekspor-' + today() + '.csv', head, data, 'Ekspor laporan Rekap Produksi & Ekspor CSV');
  }

  function exportCartonsCsv() {
    var f = ensureReportFilter();
    var prodRows = filteredProdOrdersReport();
    var prodMap = {};
    prodRows.forEach(function (p) { prodMap[p.id] = p; });
    var ctns = (state.exportCartons || []).filter(function (c) {
      if (!f.prodQ) return true;
      if (prodMap[c.prodId]) return true;
      var hay = (c.id + ' ' + c.prodId + ' ' + c.jobCode + ' ' + c.cartonNo + ' ' + c.status + ' ' + c.packedBy).toLowerCase();
      return hay.indexOf(f.prodQ.toLowerCase()) !== -1;
    });
    var head = ['ID', 'Waktu', 'ID Produksi', 'Job', 'Buyer', 'Style', 'No. Karton', 'Jumlah Karton', 'Tipe', 'Warna', 'Ukuran', 'Qty / Karton', 'Total Pcs', 'NW (kg)', 'GW (kg)', 'Status', 'Petugas Packing', 'Verifikator QC', 'Catatan'];
    var data = [];
    ctns.forEach(function (c) {
      var pr = prodMap[c.prodId] || (state.productionOrders || []).filter(function (x) { return x.id === c.prodId; })[0] || {};
      (c.items || []).forEach(function (it) {
        data.push([c.id, c.createdAt, c.prodId, c.jobCode, pr.buyer || '', pr.style || '', c.cartonNo, c.cartonCount, c.packingType, it.color, it.size, it.qtyPerCarton, it.totalQty, c.netWeight || 0, c.grossWeight || 0, c.status, c.packedBy, c.verifiedBy || '', c.note || '']);
      });
    });
    downloadCsvFile('export-packing-list-' + today() + '.csv', head, data, 'Ekspor Export Packing List CSV');
  }

  function exportIssuanceCsv() {
    var rows = filteredIssuancesReport();
    var head = ['ID', 'Waktu', 'ID Produksi', 'Job', 'PO', 'Line', 'Tipe', 'Warna', 'Ukuran', 'Qty (pcs)', 'Barcode', 'Terverifikasi', 'Alasan', 'Dikeluarkan Oleh', 'Diterima Oleh'];
    var data = rows.map(function (li) {
      return [li.id, li.createdAt, li.prodId, li.jobCode, li.poNumber, li.lineName, li.issueType, li.color, li.size, li.qty, li.scannedUpc || '', li.verifiedOk ? 'YA' : 'VISUAL', li.reason || '', li.issuedBy || '', li.receivedBy || ''];
    });
    downloadCsvFile('laporan-issuing-label-' + today() + '.csv', head, data, 'Ekspor laporan Issuing Label CSV');
  }

  function exportProdQcCsv() {
    var rows = filteredQcScansReport();
    var head = ['ID', 'Waktu', 'ID Produksi', 'Job', 'Buyer', 'Style', 'Pos QC', 'Line', 'Karton', 'Kode Barcode', 'Warna', 'Ukuran', 'Hasil', 'Alasan NG', 'Bukti Foto', 'Operator QC'];
    var data = rows.map(function (q) {
      return [q.id, q.createdAt, q.prodId, q.jobCode, q.buyer, q.style, qcStationLabel(q.station), q.lineName, q.cartonNo || '', q.scannedCode || 'VISUAL', q.matchedColor || q.expectedColor || '', q.matchedSize || q.expectedSize || '', q.result, q.failReason || '', q.photoPath ? ('/' + q.photoPath) : '', q.operatorName];
    });
    downloadCsvFile('laporan-log-qc-' + today() + '.csv', head, data, 'Ekspor laporan Log Scan QC CSV');
  }

  function exportAuditCsv() {
    var rows = filteredAuditReport();
    var head = ['No', 'Waktu', 'Pengguna', 'Aksi', 'Objek'];
    var data = rows.map(function (a, i) { return [i + 1, a.at, a.user, a.action, a.object]; });
    downloadCsvFile('laporan-log-audit-' + today() + '.csv', head, data, 'Ekspor Log Audit CSV');
  }

  // ------------------------------------------------------------------ PILAR B: MODAL PENGGANTIAN LABEL SAMPLE (RE-ISSUE · WAJIB FOTO CACAT)
  function srRequestReplacementModal(srId) {
    var s = findSr(srId);
    if (!s) return;
    if (!canAct('sr', 'sample')) { toast('Hanya Bagian Sample yang dapat mengajukan penggantian label.'); return; }
    var defectDataUrl = '';
    var defectFileName = '';
    modal('<h2>↻ Minta Penggantian Label Sample (Cacat/Reject)</h2>' +
      '<div class="notice warn small mb"><strong>' + esc(s.id) + '</strong> · ' + esc(s.buyer) + ' · <strong>' + esc(s.style) + '</strong> · ' + esc(s.color) + ' · Ukuran <strong>' + esc(s.size) + '</strong> (Order Sample: ' + s.qty + ' pcs).<br><strong>Kebijakan Wajib:</strong> Foto bukti baju/label yang rusak WAJIB dilampirkan sebelum diajukan ke Gudang.</div>' +
      '<form id="srRplForm" class="grid">' +
      '<div class="field"><span>Pilih Komponen Label / Hangtag yang Diminta Ulang</span><div class="grid g2" style="gap:6px;margin-top:4px">' +
      (s.requiredLabels || []).map(function (lbl) {
        return '<label class="row small" style="gap:6px;padding:6px 8px;border:1px solid var(--border);border-radius:8px;cursor:pointer"><input type="checkbox" name="rplLbl" value="' + esc(lbl) + '" checked><span>' + esc(lbl) + '</span></label>';
      }).join('') + '</div></div>' +
      '<div class="grid g2">' +
      '<label class="field"><span>Jumlah Baju / Label Pengganti (pcs)</span><input type="number" id="rplQty" min="1" max="' + Math.max(10, (Number(s.qty) || 1) * 2) + '" value="1" required></label>' +
      '<label class="field"><span>Alasan Cacat / Reject</span><select id="rplReason" required>' +
      '<option value="Salah Jahit / Defect Baju">Salah Jahit / Defect Baju</option>' +
      '<option value="Label Robek / Terpotong">Label Robek / Terpotong</option>' +
      '<option value="Salah Pasang Posisi / Ukuran">Salah Pasang Posisi / Ukuran</option>' +
      '<option value="Noda / Rusak Mesin / Setrika">Noda / Rusak Mesin / Setrika</option>' +
      '<option value="Lainnya">Lainnya</option>' +
      '</select></label></div>' +
      '<label class="field"><span>Catatan Tambahan (opsional)</span><input type="text" id="rplNotes" placeholder="mis. 2 pcs jahitan kerah meleset, perlu label baru"></label>' +
      '<div class="field"><span>📷 Foto Bukti Baju / Label Rusak <strong style="color:var(--ng)">(WAJIB)</strong></span>' +
      '<input type="file" id="rplDefectPhoto" accept="image/*" capture="environment" required>' +
      '<div id="rplPhotoPreview" class="small muted mt" style="margin-top:6px">Belum ada foto dipilih.</div></div>' +
      '<div class="row mt"><button class="btn primary" type="submit" id="rplSubmitBtn">Kirim Permintaan ke Gudang</button><button class="btn" type="button" data-act="closeModal">Batal</button></div>' +
      '</form>', { wide: true });

    var photoInp = document.getElementById('rplDefectPhoto');
    var prevBox = document.getElementById('rplPhotoPreview');
    if (photoInp) {
      photoInp.addEventListener('change', function () {
        var f = photoInp.files && photoInp.files[0];
        if (!f) { defectDataUrl = ''; prevBox.textContent = 'Belum ada foto dipilih.'; return; }
        defectFileName = f.name;
        prevBox.textContent = 'Memproses & mengompres foto bukti…';
        compressEvidenceImage(f, { maxDim: 1600, quality: 0.84 }).then(function (res) {
          defectDataUrl = res.dataUrl || '';
          if (defectDataUrl) {
            prevBox.innerHTML = '<div class="row" style="gap:8px;align-items:center"><img src="' + defectDataUrl + '" style="width:72px;height:72px;object-fit:cover;border-radius:8px;border:1px solid var(--border)"><span class="badge ok">✓ Foto bukti siap (' + esc(res.sizeNote || f.name) + ')</span></div>';
          }
        });
      });
    }

    document.getElementById('srRplForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var labels = Array.prototype.slice.call(document.querySelectorAll('[name=rplLbl]:checked')).map(function (c) { return c.value; });
      if (!labels.length) { toast('Pilih minimal 1 label yang diminta.'); return; }
      if (!defectDataUrl) { toast('Foto bukti baju/label yang rusak WAJIB dilampirkan!'); return; }
      var btn = document.getElementById('rplSubmitBtn');
      if (btn) { btn.disabled = true; btn.textContent = 'Mengirim ke Gudang…'; }
      postAtomicJson('/api/sr/replacement/create', {
        srId: s.id,
        qtyReplace: Number(document.getElementById('rplQty').value) || 1,
        labels: labels,
        reason: document.getElementById('rplReason').value,
        notes: document.getElementById('rplNotes').value.trim(),
        defectPhotoDataUrl: defectDataUrl,
        defectPhotoName: defectFileName,
        byUser: state.user ? state.user.name : 'Sample'
      }, function (res) {
        closeModal();
        render();
        toast('Permintaan penggantian ' + res.id + ' berhasil dikirim ke Gudang!');
      }, function (err) {
        if (btn) { btn.disabled = false; btn.textContent = 'Kirim Permintaan ke Gudang'; }
        toast(err);
      });
    });
  }

  function srIssueReplacementModal(rplId) {
    if (!canAct('sr', 'release')) { toast('Hanya Petugas Gudang yang dapat mengeluarkan label pengganti.'); return; }
    var r = (state.srReplacements || []).filter(function (x) { return x.id === rplId; })[0];
    if (!r) return;
    var s = findSr(r.srId);
    if (!s) return;
    var upcMap = upcBySizeFor(s);
    var expected = upcMap[s.size] || '';
    var lbls = r.labels || [];
    modal('<h2>📦 Verifikasi &amp; Keluarkan Label Pengganti · ' + esc(r.id) + '</h2>' +
      '<div class="notice small mb"><strong>' + esc(s.id) + '</strong> · ' + esc(s.buyer) + ' · <strong>' + esc(s.style) + '</strong> · ' + esc(s.color) + ' · Ukuran <strong>' + esc(s.size) + '</strong> · Qty Pengganti: <strong>' + r.qtyReplace + ' pcs</strong><br>' +
      'Alasan Cacat: <strong>' + esc(r.reason) + '</strong>' + (r.defectPhotoPath ? ' · <a href="/' + esc(r.defectPhotoPath) + '" target="_blank">📷 Lihat Foto Bukti Cacat</a>' : '') + '</div>' +
      '<form id="rplIssueForm" class="grid">' +
      lbls.map(function (lbl, idx) {
        var isBc = R.isBarcodeLabelType(lbl, undefined, s.buyer);
        var validCodes = validReleaseCodesForLabel(s, lbl, expected);
        if (!isBc) {
          return '<label class="visual-check-item"><input type="checkbox" name="rplVis" value="' + esc(lbl) + '" required><span><strong>' + esc(lbl) + '</strong> (Visual Non-Barcode) — ' + r.qtyReplace + ' pcs sudah dicek &amp; disiapkan</span></label>';
        }
        return '<label class="field"><span><strong>' + esc(lbl) + '</strong> (Wajib Scan/Ketik UPC · ' + r.qtyReplace + ' pcs · Acuan: <code>' + esc(validCodes.join(' / ') || expected || '-') + '</code>)</span>' +
          '<input type="text" data-rpl-upc="' + idx + '" data-rpl-lbl="' + esc(lbl) + '" placeholder="Tembak scanner / ketik barcode ' + esc(validCodes[0] || expected) + '" required></label>';
      }).join('') +
      '<div class="row mt"><button class="btn primary" type="submit">✓ Verifikasi &amp; Keluarkan ' + r.qtyReplace + ' pcs</button><button class="btn" type="button" data-act="closeModal">Batal</button></div>' +
      '</form>');

    var firstInp = document.querySelector('[data-rpl-upc="0"]');
    if (firstInp) firstInp.focus();

    document.getElementById('rplIssueForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var scans = {};
      var bad = null;
      document.querySelectorAll('[data-rpl-upc]').forEach(function (inp) {
        var lbl = inp.getAttribute('data-rpl-lbl');
        var code = R.normalizeBarcode(inp.value);
        var validCodes = validReleaseCodesForLabel(s, lbl, expected);
        if (!R.isValidSupportedBarcode(code, true) || (validCodes.length && validCodes.indexOf(code) === -1)) {
          bad = lbl + ': barcode "' + code + '" tidak sesuai target (' + (validCodes.join(' / ') || expected) + ')';
        }
        scans[lbl] = code;
      });
      if (bad) { beep(false); toast('GAGAL VERIFIKASI — ' + bad); return; }
      beep(true);
      postAtomicJson('/api/sr/replacement/issue', {
        replacementId: r.id,
        verifiedScans: scans,
        byUser: state.user ? state.user.name : 'Gudang'
      }, function () {
        closeModal();
        render();
        toast('Label pengganti ' + r.id + ' (' + r.qtyReplace + ' pcs) berhasil dikeluarkan & terverifikasi!');
      });
    });
  }

  // ------------------------------------------------------------------ UI-10 Produksi Massal & Issuing Label
  function computeJobStockRows(jobCode) {
    var jobPos = (state.pos || []).filter(function (p) { return p.jobCode === jobCode; });
    var issList = (state.labelIssuances || []).filter(function (i) { return i.jobCode === jobCode; });
    var jobSrs = (state.srs || []).filter(function (s) { return s.jobCode === jobCode; });
    var rows = [];
    jobPos.forEach(function (po) {
      var received = (state.receipts || []).some(function (r) { return r.poNumber === po.poNumber && r.decision === 'TERIMA'; });
      (po.items || []).forEach(function (it) {
        var col = it.color || po.color || '-';
        var sz = it.size || 'ALL';
        var orderQty = Number(it.qty) || 0;
        var sampleQty = jobSrs.filter(function (s) {
          var colMatch = !s.color || String(s.color).toUpperCase() === String(col).toUpperCase() || String(col).toUpperCase().indexOf(String(s.color).toUpperCase()) !== -1;
          var szMatch = sz === 'ALL' || R.normalizeSize(s.size) === R.normalizeSize(sz);
          return colMatch && szMatch && s.status !== 'Diminta';
        }).reduce(function (a, s) {
          var extra = (state.srReplacements || []).filter(function (r) { return r.srId === s.id && r.status !== 'Ditolak' && r.status !== 'Diminta'; })
            .reduce(function (x, r) { return x + (Number(r.qtyReplace) || 0); }, 0);
          return a + (Number(s.qty) || 0) + extra;
        }, 0);
        var relIss = issList.filter(function (li) {
          return li.poNumber === po.poNumber && String(li.color).toUpperCase() === String(col).toUpperCase() && R.normalizeSize(li.size) === R.normalizeSize(sz);
        });
        var lineOut = relIss.filter(function (li) { return li.issueType === 'BULK_ISSUE'; }).reduce(function (a, li) { return a + (Number(li.qty) || 0); }, 0);
        var lineScrap = relIss.filter(function (li) { return li.issueType === 'LINE_REPLACEMENT'; }).reduce(function (a, li) { return a + (Number(li.qty) || 0); }, 0);
        var retIn = relIss.filter(function (li) { return li.issueType === 'RETURN_LEFTOVER'; }).reduce(function (a, li) { return a + (Number(li.qty) || 0); }, 0);
        var stockIn = received ? orderQty : 0;
        var remain = stockIn - sampleQty - lineOut - lineScrap + retIn;
        rows.push({
          poNumber: po.poNumber, labelType: po.labelType, hasBarcode: R.isBarcodeLabelType(po.labelType, po.hasBarcode, po.buyer),
          color: col, size: sz, upc: it.upc || it.caseUpc || '', received: received,
          orderQty: orderQty, sampleQty: sampleQty, lineOut: lineOut, lineScrap: lineScrap, retIn: retIn, remain: remain
        });
      });
    });
    return rows;
  }

  function computeProdMatrix(prod) {
    var targets = (state.productionTargets || []).filter(function (t) { return t.prodId === prod.id; });
    var outputs = (state.productionOutputs || []).filter(function (o) { return o.prodId === prod.id; });
    var cartons = (state.exportCartons || []).filter(function (c) { return c.prodId === prod.id; });
    var issList = (state.labelIssuances || []).filter(function (i) { return i.prodId === prod.id && i.issueType === 'BULK_ISSUE'; });
    var jobPos = (state.pos || []).filter(function (p) { return p.jobCode === prod.jobCode; });
    var primaryVpo = jobPos.filter(function (p) { return /^1K/i.test(p.vpoNumber || p.poNumber); })[0]
      || jobPos.filter(function (p) { return /^1A|^2A/i.test(p.vpoNumber || p.poNumber); })[0]
      || jobPos[0] || null;
    var tol = prod.tolerancePct !== undefined && prod.tolerancePct !== null ? Number(prod.tolerancePct) : 3;
    var defPpc = Number(prod.pcsPerCarton) || 24;
    var hasSavedTargets = targets.length > 0;

    var map = {};
    var orderKeys = [];
    function ensureSku(col, sz, bQty, sQty, ppc) {
      var cStr = String(col || '-').trim();
      var sStr = String(sz || 'ALL').trim();
      var k = cStr.toUpperCase() + '||' + R.normalizeSize(sStr);
      if (!map[k]) {
        orderKeys.push(k);
        map[k] = {
          color: cStr, size: sStr,
          buyerPoQty: 0, sewingTargetQty: 0, pcsPerCarton: ppc || defPpc,
          cutGood: 0, sewGood: 0, sewReject: 0, finGood: 0,
          packedPcs: 0, qcVerifiedPacked: 0, labelIssued: 0
        };
      }
      if (bQty !== undefined) map[k].buyerPoQty = Number(bQty) || 0;
      if (sQty !== undefined) map[k].sewingTargetQty = Number(sQty) || 0;
      if (ppc) map[k].pcsPerCarton = Number(ppc) || defPpc;
      return map[k];
    }

    if (hasSavedTargets) {
      targets.forEach(function (t) {
        ensureSku(t.color, t.size, t.buyerPoQty, t.sewingTargetQty, t.pcsPerCarton);
      });
    } else if (primaryVpo && Array.isArray(primaryVpo.items)) {
      primaryVpo.items.forEach(function (it) {
        var col = it.color || primaryVpo.color || '-';
        var sz = it.size || 'ALL';
        var gQty = Number(it.garmentQty) || Number(it.qty) || 0;
        var row = ensureSku(col, sz);
        row.buyerPoQty += gQty;
        row.sewingTargetQty = Math.ceil(row.buyerPoQty * (1 + (Number(prod.sewingBufferPct) || 2) / 100));
      });
    }

    outputs.forEach(function (o) {
      var r = ensureSku(o.color, o.size);
      if (o.stage === 'CUTTING') r.cutGood += Number(o.qtyGood) || 0;
      else if (o.stage === 'FINISHING') r.finGood += Number(o.qtyGood) || 0;
      else {
        r.sewGood += Number(o.qtyGood) || 0;
        r.sewReject += Number(o.qtyReject) || 0;
      }
    });

    cartons.forEach(function (c) {
      var verified = c.status === 'QC Lulus' || c.status === 'Siap Ekspor';
      (c.items || []).forEach(function (it) {
        var r = ensureSku(it.color, it.size);
        var q = Number(it.totalQty) || ((Number(it.qtyPerCarton) || 0) * (Number(c.cartonCount) || 1));
        r.packedPcs += q;
        if (verified) r.qcVerifiedPacked += q;
      });
    });

    // Hitung label yang dikeluarkan untuk SKU (utamakan VPO utama agar tidak dobel hitung antar VPO label)
    var issPoMap = {};
    issList.forEach(function (li) {
      var k = String(li.color || '-').trim().toUpperCase() + '||' + R.normalizeSize(li.size || 'ALL');
      issPoMap[k] = issPoMap[k] || {};
      issPoMap[k][li.poNumber] = (issPoMap[k][li.poNumber] || 0) + (Number(li.qty) || 0);
    });

    var rows = orderKeys.map(function (k) {
      var r = map[k];
      if (issPoMap[k]) {
        if (primaryVpo && issPoMap[k][primaryVpo.poNumber]) {
          r.labelIssued = issPoMap[k][primaryVpo.poNumber];
        } else {
          var poVals = Object.keys(issPoMap[k]).map(function (pn) { return issPoMap[k][pn]; });
          r.labelIssued = Math.max.apply(null, poVals);
        }
      }
      r.sewRemain = Math.max(0, r.sewingTargetQty - r.sewGood);
      r.packRemain = Math.max(0, r.buyerPoQty - r.packedPcs);
      r.estCartons = r.buyerPoQty > 0 ? Math.ceil(r.buyerPoQty / Math.max(1, r.pcsPerCarton)) : 0;
      r.minExport = Math.floor(r.buyerPoQty * (1 - tol / 100));
      r.maxExport = Math.ceil(r.buyerPoQty * (1 + tol / 100));
      if (r.buyerPoQty <= 0) r.exportStatus = 'NONE';
      else if (r.packedPcs > r.maxExport) r.exportStatus = 'OVER';
      else if (r.packedPcs >= r.minExport) r.exportStatus = 'READY';
      else r.exportStatus = 'SHORT';
      return r;
    });

    var totals = rows.reduce(function (a, r) {
      a.buyerPoQty += r.buyerPoQty;
      a.sewingTargetQty += r.sewingTargetQty;
      a.estCartons += r.estCartons;
      a.cutGood += r.cutGood;
      a.sewGood += r.sewGood;
      a.sewReject += r.sewReject;
      a.finGood += r.finGood;
      a.sewRemain += r.sewRemain;
      a.packedPcs += r.packedPcs;
      a.qcVerifiedPacked += r.qcVerifiedPacked;
      a.packRemain += r.packRemain;
      a.labelIssued += r.labelIssued;
      return a;
    }, {
      buyerPoQty: 0, sewingTargetQty: 0, estCartons: 0,
      cutGood: 0, sewGood: 0, sewReject: 0, finGood: 0, sewRemain: 0,
      packedPcs: 0, qcVerifiedPacked: 0, packRemain: 0, labelIssued: 0
    });
    totals.totalCartons = cartons.reduce(function (a, c) { return a + (Number(c.cartonCount) || 1); }, 0);
    totals.verifiedCartons = cartons.filter(function (c) { return c.status !== 'Dipacking'; }).reduce(function (a, c) { return a + (Number(c.cartonCount) || 1); }, 0);
    totals.totalGw = Number(cartons.reduce(function (a, c) { return a + ((Number(c.grossWeight) || 0) * (Number(c.cartonCount) || 1)); }, 0).toFixed(2));
    totals.totalNw = Number(cartons.reduce(function (a, c) { return a + ((Number(c.netWeight) || 0) * (Number(c.cartonCount) || 1)); }, 0).toFixed(2));
    totals.sewPct = totals.sewingTargetQty > 0 ? Math.min(100, Math.round((totals.sewGood / totals.sewingTargetQty) * 100)) : 0;
    totals.packPct = totals.buyerPoQty > 0 ? Math.min(100, Math.round((totals.packedPcs / totals.buyerPoQty) * 100)) : 0;
    return { rows: rows, totals: totals, hasSavedTargets: hasSavedTargets, outputs: outputs, cartons: cartons };
  }

  function viewProduction() {
    var prods = state.productionOrders || [];
    var jobsMap = {};
    (state.pos || []).forEach(function (p) {
      if (!p.jobCode) return;
      if (!jobsMap[p.jobCode]) jobsMap[p.jobCode] = { jobCode: p.jobCode, buyer: p.buyer, style: p.style, pos: [] };
      jobsMap[p.jobCode].pos.push(p);
    });
    var unstartedJobs = Object.keys(jobsMap).filter(function (jc) {
      return !prods.some(function (pr) { return pr.jobCode === jc; });
    }).map(function (jc) { return jobsMap[jc]; });

    if (!state.prodSelected || !prods.some(function (p) { return p.id === state.prodSelected; })) {
      state.prodSelected = prods.length ? prods[0].id : null;
    }
    var activeProd = prods.filter(function (p) { return p.id === state.prodSelected; })[0] || null;
    var canManageProd = canAct('production', 'manage') || role() === 'admin' || role() === 'marketing';
    var canIssue = canAct('production', 'issue') || canManageProd;
    var canLine = canAct('production', 'line') || canManageProd;
    var canPackingOnly = canAct('production', 'packing');
    var canLabelReq = canLine || canPackingOnly;
    var canPack = canPackingOnly || canLine || canAct('qc', 'act');
    var canDelPack = canPackingOnly || canLine;
    var canVerifyCtn = canAct('qc', 'act') || canManageProd;
    var pTab = state.prodDetailTab || (role() === 'packing' ? 'packing' : 'plan');

    var startCards = unstartedJobs.length ?
      '<div class="card mb"><div class="row between mb" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">🚦 Job Siap Aktivasi Produksi &amp; Packing Ekspor</h2><span class="small muted">Default memerlukan Sample Approved by Buyer · Tersedia opsi Override untuk Marketing/Admin</span></div>' +
      '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Job &amp; Buyer</th><th>Style</th><th>Status Approval Sample</th><th>Aksi</th></tr></thead><tbody>' +
      unstartedJobs.map(function (j) {
        var approvedSr = (state.srs || []).filter(function (s) {
          return (s.jobCode === j.jobCode || s.style === j.style) && s.buyerFeedback && s.buyerFeedback.status === 'Approved';
        })[0];
        return '<tr><td><strong>' + esc(j.jobCode) + '</strong> · ' + esc(j.buyer) + '</td><td><strong>' + esc(j.style) + '</strong> (' + j.pos.length + ' VPO)</td>' +
          '<td>' + (approvedSr
            ? '<span class="badge ok">✓ Sample Approved (' + esc(approvedSr.id) + ')</span>'
            : '<span class="badge warn">Belum ada Sample Approved by Buyer</span>') + '</td>' +
          '<td>' + (canManageProd
            ? (approvedSr
              ? '<button class="btn sm ok" data-act="startProdFromSr" data-arg="' + esc(j.jobCode + '|' + approvedSr.id) + '">🏭 Mulai Monitoring Produksi</button>'
              : '<button class="btn sm warn" data-act="openStartProdOverride" data-arg="' + esc(j.jobCode) + '">⚠ Mulai (Override dengan Catatan)</button>')
            : '<span class="small muted">Menunggu Marketing/Admin</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' : '';

    var detailHtml = '';
    if (activeProd) {
      var mx = computeProdMatrix(activeProd);
      var tt = mx.totals;
      var stockRows = computeJobStockRows(activeProd.jobCode);
      var issRows = (state.labelIssuances || []).filter(function (i) { return i.prodId === activeProd.id; });
      var qcRows = (state.qcScans || []).filter(function (q) { return q.prodId === activeProd.id; });
      var totalPass = qcRows.filter(function (q) { return q.result === 'PASS'; }).length;
      var totalNg = qcRows.filter(function (q) { return q.result === 'NG'; }).length;
      var totalLineOut = issRows.filter(function (i) { return i.issueType === 'BULK_ISSUE'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);
      var totalLineScrap = issRows.filter(function (i) { return i.issueType === 'LINE_REPLACEMENT'; }).reduce(function (a, i) { return a + (Number(i.qty) || 0); }, 0);

      var exportMetaBanner = '<div class="notice small mb" style="background:#f8fafc;border-color:#cbd5e1">' +
        '<div class="row between" style="gap:8px;flex-wrap:wrap">' +
        '<div><strong>📋 Acuan Ekspor (Marketing):</strong> ' +
        'Buyer PO: <strong>' + esc(activeProd.buyerPo || '-') + '</strong> · ' +
        'ETD / Ex-Factory: <strong>' + esc(activeProd.etdDate || 'Belum diisi') + '</strong> · ' +
        'Destinasi: <strong>' + esc(activeProd.destination || '-') + '</strong> · ' +
        'Toleransi: <strong>±' + Number(activeProd.tolerancePct || 3) + '%</strong> · ' +
        'Packing: <strong>' + esc(activeProd.packingMode || 'SOLID') + ' (' + (activeProd.pcsPerCarton || 24) + ' pcs/ktn)</strong>' +
        (activeProd.planNote ? '<div class="muted" style="margin-top:3px">Catatan Marketing: ' + esc(activeProd.planNote) + '</div>' : '') +
        (!mx.hasSavedTargets ? '<div style="margin-top:4px;color:#b45309">⚠ Target baju masih estimasi otomatis dari VPO label. Marketing disarankan memverifikasi angka PO Baju Buyer melalui tombol <strong>Atur Target Baju &amp; Packing</strong>.</div>' : '') +
        '</div>' +
        (canManageProd ? '<button class="btn sm primary" type="button" data-act="openProdTargetModal" data-arg="' + esc(activeProd.id) + '">📋 Atur Target Baju &amp; Packing (Marketing)</button>' : '') +
        '</div></div>';

      var subTabs = '<div class="tabs mb">' +
        '<button type="button" class="tab' + (pTab === 'plan' ? ' active' : '') + '" data-act="prodDetailTab" data-arg="plan">🎯 Target Jahit &amp; Progres Ekspor (' + mx.rows.length + ' SKU)</button>' +
        '<button type="button" class="tab' + (pTab === 'packing' ? ' active' : '') + '" data-act="prodDetailTab" data-arg="packing">📦 Packing List Karton (' + tt.totalCartons + ' ktn)</button>' +
        '<button type="button" class="tab' + (pTab === 'labels' ? ' active' : '') + '" data-act="prodDetailTab" data-arg="labels">🏷 Stok &amp; Issuing Label (' + issRows.length + ')</button>' +
        '</div>';

      var tabBody = '';
      if (pTab === 'packing') {
        tabBody = '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
          '<div><h3 style="margin:0">📦 Daftar Karton Packing Ekspor</h3>' +
          '<div class="small muted">Total: <strong>' + tt.totalCartons + ' karton</strong> (' + tt.verifiedCartons + ' QC Lulus/Siap Ekspor) · <strong>' + tt.packedPcs.toLocaleString('id-ID') + ' pcs</strong> · NW ' + tt.totalNw + ' kg / GW ' + tt.totalGw + ' kg</div></div>' +
          '<div class="row" style="gap:6px;flex-wrap:wrap">' +
            (canPack ? '<button class="btn sm primary" type="button" data-act="openExportCartonModal" data-arg="' + esc(activeProd.id) + '">+ Catat Packing Karton Ekspor</button>' : '') +
            '<button class="btn sm" type="button" data-act="exportCartonsCsv">Ekspor Packing List (CSV)</button>' +
          '</div></div>' +
          '<div class="table-wrap"><table class="wide-table"><thead><tr><th>No. Karton</th><th>Jml &amp; Tipe</th><th>Isi per Warna · Ukuran</th><th>Total Pcs</th><th>Berat (NW/GW)</th><th>Status</th><th>Petugas</th><th>Aksi</th></tr></thead><tbody>' +
          (mx.cartons.length ? mx.cartons.map(function (c) {
            var stCls = c.status === 'Siap Ekspor' ? 'ok' : (c.status === 'QC Lulus' ? 'info' : 'warn');
            var itemsHtml = (c.items || []).map(function (it) {
              return esc(it.color) + ' · <strong>' + esc(it.size) + '</strong>: ' + it.qtyPerCarton + '/ktn (' + Number(it.totalQty || 0).toLocaleString('id-ID') + ' pcs)';
            }).join('<br>');
            return '<tr><td><strong>' + esc(c.cartonNo) + '</strong><div class="small muted">' + esc(c.createdAt) + '</div></td>' +
              '<td><strong>' + c.cartonCount + ' ktn</strong><div><span class="badge">' + esc(c.packingType) + '</span></div></td>' +
              '<td class="small">' + itemsHtml + (c.note ? '<div class="muted">' + esc(c.note) + '</div>' : '') + '</td>' +
              '<td><strong>' + Number(c.totalPcs || 0).toLocaleString('id-ID') + '</strong> pcs</td>' +
              '<td class="small">' + (c.netWeight || c.grossWeight ? ('NW ' + c.netWeight + ' kg<br>GW ' + c.grossWeight + ' kg') : '-') + '</td>' +
              '<td><span class="badge ' + stCls + '">' + esc(c.status) + '</span>' + (c.verifiedBy ? '<div class="small muted">' + esc(c.verifiedBy) + '</div>' : '') + '</td>' +
              '<td class="small">' + esc(c.packedBy) + '</td>' +
              '<td><div class="row" style="gap:4px;flex-wrap:wrap">' +
                (canVerifyCtn && c.status === 'Dipacking' ? '<button class="btn sm ok" type="button" data-act="setCartonStatus" data-arg="' + esc(c.id + '|QC Lulus') + '">✓ QC Lulus</button>' : '') +
                (canManageProd && c.status !== 'Siap Ekspor' ? '<button class="btn sm primary" type="button" data-act="setCartonStatus" data-arg="' + esc(c.id + '|Siap Ekspor') + '">✈ Siap Ekspor</button>' : '') +
                (canDelPack ? '<button class="btn sm" type="button" data-act="delExportCarton" data-arg="' + esc(c.id) + '" title="Hapus karton">✕</button>' : '') +
              '</div></td></tr>';
          }).join('') : '<tr><td colspan="8" class="muted">Belum ada karton ekspor dicatat. Klik <strong>+ Catat Packing Karton Ekspor</strong> untuk mulai mencatat hasil packing.</td></tr>') +
          '</tbody></table></div>';
      } else if (pTab === 'labels') {
        tabBody = '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
          '<h3 style="margin:0">📊 Saldo Stok Label Gudang per VPO &amp; Ukuran (Titik 5)</h3>' +
          '<div class="row" style="gap:6px;flex-wrap:wrap">' +
            (canIssue ? '<button class="btn sm primary" data-act="openIssueModal" data-arg="' + esc(activeProd.id + '|BULK_ISSUE') + '">📦 Keluarkan Label ke Line</button>' : '') +
            (canLabelReq ? '<button class="btn sm warn" data-act="openIssueModal" data-arg="' + esc(activeProd.id + '|LINE_REPLACEMENT') + '">↻ Penggantian Line / Packing</button>' +
              '<button class="btn sm" data-act="openIssueModal" data-arg="' + esc(activeProd.id + '|RETURN_LEFTOVER') + '">↩ Retur Sisa</button>' : '') +
          '</div></div>' +
          '<div class="table-wrap mb"><table class="wide-table"><thead><tr><th>VPO &amp; Jenis Label</th><th>Warna · Ukuran</th><th>UPC</th><th>Order PO</th><th>Sample (+RPL)</th><th>Keluar Line</th><th>Scrap Line</th><th>Retur</th><th>Sisa Stok</th></tr></thead><tbody>' +
          stockRows.map(function (r) {
            return '<tr><td><strong>' + esc(r.poNumber) + '</strong><div class="small muted">' + esc(r.labelType) + '</div></td>' +
              '<td>' + esc(r.color) + ' · <strong>' + esc(r.size) + '</strong></td>' +
              '<td class="small">' + (r.upc ? '<code>' + esc(r.upc) + '</code>' : '<span class="muted">Visual</span>') + '</td>' +
              '<td>' + r.orderQty.toLocaleString('id-ID') + (r.received ? '' : ' <span class="badge warn">Belum terima</span>') + '</td>' +
              '<td>' + r.sampleQty.toLocaleString('id-ID') + '</td>' +
              '<td><strong>' + r.lineOut.toLocaleString('id-ID') + '</strong></td>' +
              '<td>' + (r.lineScrap ? '<span class="badge warn">' + r.lineScrap + '</span>' : '0') + '</td>' +
              '<td>' + r.retIn + '</td>' +
              '<td><span class="badge ' + (r.remain < 0 ? 'ng' : 'ok') + '">' + r.remain.toLocaleString('id-ID') + '</span></td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<h3 class="mt">📋 Riwayat Pengeluaran / Penggantian / Retur Label (' + issRows.length + ')</h3>' +
          (issRows.length ? '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Waktu</th><th>Jenis</th><th>Line</th><th>VPO · Warna · Ukuran</th><th>Qty</th><th>Verifikasi Barcode</th><th>Petugas / Penerima</th></tr></thead><tbody>' +
            issRows.map(function (li) {
              var tBadge = li.issueType === 'LINE_REPLACEMENT' ? '<span class="badge warn">Penggantian Line</span>' : (li.issueType === 'RETURN_LEFTOVER' ? '<span class="badge info">Retur Sisa</span>' : '<span class="badge ok">Issuing Bulk</span>');
              return '<tr><td class="small">' + esc(li.createdAt) + '</td><td>' + tBadge + (li.reason ? '<div class="small muted">' + esc(li.reason) + '</div>' : '') + '</td><td><strong>' + esc(li.lineName) + '</strong></td>' +
                '<td>' + esc(li.poNumber) + '<div class="small muted">' + esc(li.color) + ' · <strong>' + esc(li.size) + '</strong></div></td>' +
                '<td><strong>' + Number(li.qty).toLocaleString('id-ID') + '</strong></td>' +
                '<td class="small">' + (li.scannedUpc ? '<code>' + esc(li.scannedUpc) + '</code> <span class="badge ok">✓</span>' : '<span class="muted">Visual</span>') + '</td>' +
                '<td class="small">' + esc(li.issuedBy) + (li.receivedBy ? ' → ' + esc(li.receivedBy) : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<p class="small muted">Belum ada pengeluaran label ke line produksi.</p>');
      } else {
        tabBody = '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
          '<h3 style="margin:0">🎯 Matriks Jumlah Baju Dijahit &amp; Packing Ekspor per Warna / Ukuran</h3>' +
          '<div class="row" style="gap:6px;flex-wrap:wrap">' +
            (canLine ? '<button class="btn sm primary" type="button" data-act="openProdOutputModal" data-arg="' + esc(activeProd.id) + '">+ Catat Output Jahit / Cutting</button>' : '') +
            (canPack ? '<button class="btn sm ok" type="button" data-act="openExportCartonModal" data-arg="' + esc(activeProd.id) + '">+ Catat Packing Karton</button>' : '') +
          '</div></div>' +
          '<div class="table-wrap mb"><table class="wide-table"><thead><tr><th>Warna · Ukuran</th><th>Order Ekspor (Buyer PO)</th><th>Target Jahit</th><th>Cutting</th><th>Hasil Jahit (Reject)</th><th>Sisa Harus Dijahit</th><th>Sudah Packing</th><th>Sisa Harus Packing</th><th>Label Keluar</th><th>Status Ekspor</th></tr></thead><tbody>' +
          (mx.rows.length ? mx.rows.map(function (r) {
            var stBadge = r.exportStatus === 'READY'
              ? '<span class="badge ok">✓ Dalam Toleransi</span>'
              : (r.exportStatus === 'OVER' ? '<span class="badge warn">⚠ Over Toleransi</span>' : '<span class="badge">Kurang ' + r.packRemain.toLocaleString('id-ID') + '</span>');
            return '<tr><td><strong>' + esc(r.color) + '</strong> · <span class="badge info">' + esc(r.size) + '</span><div class="small muted">' + r.pcsPerCarton + ' pcs/ktn (est. ' + r.estCartons + ' ktn)</div></td>' +
              '<td><strong>' + r.buyerPoQty.toLocaleString('id-ID') + '</strong><div class="small muted">Min ' + r.minExport + ' – Max ' + r.maxExport + '</div></td>' +
              '<td>' + r.sewingTargetQty.toLocaleString('id-ID') + '</td>' +
              '<td class="small">' + r.cutGood.toLocaleString('id-ID') + '</td>' +
              '<td><strong>' + r.sewGood.toLocaleString('id-ID') + '</strong>' + (r.sewReject > 0 ? ' <span class="badge ng">Rej ' + r.sewReject + '</span>' : '') + '</td>' +
              '<td>' + (r.sewRemain > 0 ? '<span class="badge warn"><strong>' + r.sewRemain.toLocaleString('id-ID') + ' pcs</strong></span>' : '<span class="badge ok">✓ Selesai</span>') + '</td>' +
              '<td><strong>' + r.packedPcs.toLocaleString('id-ID') + '</strong>' + (r.qcVerifiedPacked > 0 ? '<div class="small muted">QC OK: ' + r.qcVerifiedPacked.toLocaleString('id-ID') + '</div>' : '') + '</td>' +
              '<td>' + (r.packRemain > 0 ? '<span class="badge info"><strong>' + r.packRemain.toLocaleString('id-ID') + ' pcs</strong></span>' : '<span class="badge ok">✓ Lengkap</span>') + '</td>' +
              '<td class="small">' + r.labelIssued.toLocaleString('id-ID') + (r.labelIssued < r.packedPcs ? ' <span class="badge warn" title="Packing melebihi label keluar">!</span>' : '') + '</td>' +
              '<td>' + stBadge + '</td></tr>';
          }).join('') +
          '<tr style="background:#f1f5f9;font-weight:700"><td>TOTAL (' + mx.rows.length + ' SKU)</td><td>' + tt.buyerPoQty.toLocaleString('id-ID') + ' pcs</td><td>' + tt.sewingTargetQty.toLocaleString('id-ID') + ' pcs</td><td>' + tt.cutGood.toLocaleString('id-ID') + '</td><td>' + tt.sewGood.toLocaleString('id-ID') + (tt.sewReject ? ' (Rej ' + tt.sewReject + ')' : '') + '</td><td>' + tt.sewRemain.toLocaleString('id-ID') + ' pcs</td><td>' + tt.packedPcs.toLocaleString('id-ID') + ' pcs</td><td>' + tt.packRemain.toLocaleString('id-ID') + ' pcs</td><td>' + tt.labelIssued.toLocaleString('id-ID') + '</td><td>' + tt.packPct + '%</td></tr>'
          : '<tr><td colspan="10" class="muted">Belum ada target warna &amp; ukuran. Marketing dapat mengisi melalui tombol <strong>Atur Target Baju &amp; Packing</strong>.</td></tr>') +
          '</tbody></table></div>' +
          '<h3 class="mt">🧵 Riwayat Input Output Harian (Cutting / Jahit / Finishing · ' + mx.outputs.length + ')</h3>' +
          (mx.outputs.length ? '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Tanggal</th><th>Tahap</th><th>Line</th><th>Warna · Ukuran</th><th>Qty OK</th><th>Qty Reject</th><th>Catatan &amp; Petugas</th><th>Aksi</th></tr></thead><tbody>' +
            mx.outputs.slice(0, 60).map(function (o) {
              var stgCls = o.stage === 'SEWING' ? 'ok' : (o.stage === 'CUTTING' ? 'info' : 'accent');
              return '<tr><td class="small">' + esc(o.workDate) + '<div class="muted">' + esc(o.createdAt) + '</div></td>' +
                '<td><span class="badge ' + stgCls + '">' + esc(o.stage) + '</span></td>' +
                '<td><strong>' + esc(o.lineName) + '</strong></td>' +
                '<td>' + esc(o.color) + ' · <strong>' + esc(o.size) + '</strong></td>' +
                '<td><strong>' + Number(o.qtyGood || 0).toLocaleString('id-ID') + '</strong> pcs</td>' +
                '<td>' + (o.qtyReject > 0 ? '<span class="badge ng">' + o.qtyReject + '</span>' : '0') + '</td>' +
                '<td class="small">' + esc(o.recordedBy) + (o.note ? '<div class="muted">' + esc(o.note) + '</div>' : '') + '</td>' +
                '<td>' + (canLine ? '<button class="btn sm" type="button" data-act="delProdOutput" data-arg="' + esc(o.id) + '" title="Hapus catatan">✕</button>' : '') + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<p class="small muted">Belum ada input output jahit/cutting. Bagian Produksi dapat mencatat hasil harian melalui tombol <strong>+ Catat Output Jahit / Cutting</strong>.</p>');
      }

      detailHtml = '<div class="card">' +
        '<div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
        '<div><h2 style="margin:0">' + esc(activeProd.id) + ' · Job ' + esc(activeProd.jobCode) + ' (' + esc(activeProd.buyer) + ')</h2>' +
        '<div class="small muted">Style <strong>' + esc(activeProd.style) + '</strong> · ' +
        (activeProd.approvedSrId ? '<span class="badge ok">✓ Ref. ' + esc(activeProd.approvedSrId) + ' Approved</span>' : '<span class="badge warn">⚠ Override: ' + esc(activeProd.overrideNote) + '</span>') + '</div></div>' +
        '<div class="row" style="gap:6px;flex-wrap:wrap">' +
        (can('qc') ? '<button class="btn sm ok" data-act="openQcForProd" data-arg="' + esc(activeProd.id) + '">🔍 Buka Pos QC →</button>' : '') +
        '</div></div>' +
        exportMetaBanner +
        '<div class="grid g4 mb report-kpi-grid" style="gap:10px">' +
          reportKpiCard(tt.buyerPoQty.toLocaleString('id-ID') + ' pcs', 'Order Ekspor (Buyer PO)', 'Est. ' + tt.estCartons + ' karton · Target jahit ' + tt.sewingTargetQty.toLocaleString('id-ID') + ' pcs', 'info') +
          reportKpiCard(tt.sewGood.toLocaleString('id-ID') + ' (' + tt.sewPct + '%)', 'Sudah Dijahit (Sewing)', 'Sisa harus dijahit: ' + tt.sewRemain.toLocaleString('id-ID') + ' pcs' + (tt.sewReject ? ' · Reject ' + tt.sewReject : ''), tt.sewRemain > 0 ? 'warn' : 'ok') +
          reportKpiCard(tt.packedPcs.toLocaleString('id-ID') + ' (' + tt.packPct + '%)', 'Sudah Packing Ekspor', 'Sisa harus packing: ' + tt.packRemain.toLocaleString('id-ID') + ' pcs · ' + tt.totalCartons + ' ktn', tt.packRemain > 0 ? 'accent' : 'ok') +
          reportKpiCard(totalPass.toLocaleString('id-ID') + ' PASS / ' + totalNg + ' NG', 'QC & Issuing Label', 'Label keluar: ' + totalLineOut.toLocaleString('id-ID') + ' · Scrap: ' + totalLineScrap, totalNg > 0 ? 'ng' : 'ok') +
        '</div>' +
        (canManageProd ? '<div class="row mb" style="gap:6px;align-items:center;flex-wrap:wrap"><span class="small muted">Status order:</span>' +
          ['Berjalan', 'QC Selesai', 'Tutup / Ekspor'].map(function (st) {
            return '<button class="btn sm' + (activeProd.status === st ? ' primary' : '') + '" data-act="setProdStatus" data-arg="' + esc(activeProd.id + '|' + st) + '">' + esc(st) + '</button>';
          }).join('') + '</div>' : '') +
        subTabs +
        tabBody +
        '</div>';
    }

    return startCards +
      (prods.length ?
        '<div class="sr-master-detail">' +
        '<div class="card"><h2 style="margin:0 0 10px">Order Produksi Aktif (' + prods.length + ')</h2><div class="grid" style="gap:8px">' +
        prods.map(function (pr) {
          var sel = pr.id === state.prodSelected;
          var mxMini = computeProdMatrix(pr);
          return '<button type="button" class="card" data-act="openProd" data-arg="' + esc(pr.id) + '" style="text-align:left;cursor:pointer;padding:10px 12px;border-color:' + (sel ? 'var(--primary)' : 'var(--border)') + ';background:' + (sel ? '#eff6ff' : '#fff') + '">' +
            '<div class="row between"><strong>' + esc(pr.id) + ' · Job ' + esc(pr.jobCode) + '</strong><span class="badge ' + (pr.status === 'Tutup / Ekspor' ? 'ok' : 'info') + '">' + esc(pr.status) + '</span></div>' +
            '<div class="small muted mt" style="margin-top:4px">' + esc(pr.buyer) + ' · <strong>' + esc(pr.style) + '</strong></div>' +
            '<div class="small muted">Jahit: <strong>' + mxMini.totals.sewPct + '%</strong> · Packing: <strong>' + mxMini.totals.packPct + '%</strong> (' + mxMini.totals.totalCartons + ' ktn)</div>' +
            '<div class="small muted">' + (pr.etdDate ? 'ETD: ' + esc(pr.etdDate) + ' · ' : '') + (pr.approvedSrId ? '✓ ' + esc(pr.approvedSrId) : '⚠ Override') + '</div></button>';
        }).join('') + '</div></div>' + detailHtml + '</div>'
      : '<div class="card"><p class="muted">Belum ada order produksi massal yang diaktifkan. Pilih Job di atas setelah Sample Request mendapat status <strong>Approved by Buyer</strong> (atau gunakan Override Marketing/Admin).</p></div>');
  }

  function openProdTargetModal(prodId) {
    var prod = (state.productionOrders || []).filter(function (p) { return p.id === prodId; })[0];
    if (!prod) return;
    if (!canAct('production', 'manage') && role() !== 'admin' && role() !== 'marketing') {
      toast('Hanya Marketing atau Admin yang dapat mengatur Target Baju & Packing Ekspor.');
      return;
    }
    var mx = computeProdMatrix(prod);
    var rowsInit = mx.rows.length ? mx.rows.map(function (r) {
      return { color: r.color, size: r.size, buyerPoQty: r.buyerPoQty, sewingTargetQty: r.sewingTargetQty, pcsPerCarton: r.pcsPerCarton };
    }) : [{ color: 'ALL', size: 'M', buyerPoQty: 0, sewingTargetQty: 0, pcsPerCarton: prod.pcsPerCarton || 24 }];

    function rowTrHtml(r) {
      return '<tr class="tgt-row">' +
        '<td><input type="text" class="tgt-col" value="' + esc(r.color) + '" placeholder="Warna" required></td>' +
        '<td><input type="text" class="tgt-sz" value="' + esc(r.size) + '" placeholder="Ukuran" style="max-width:90px" required></td>' +
        '<td><input type="number" class="tgt-po" min="0" value="' + Number(r.buyerPoQty || 0) + '" style="max-width:110px" required></td>' +
        '<td><input type="number" class="tgt-sew" min="0" value="' + Number(r.sewingTargetQty || 0) + '" style="max-width:110px" required></td>' +
        '<td><input type="number" class="tgt-ppc" min="1" value="' + Number(r.pcsPerCarton || prod.pcsPerCarton || 24) + '" style="max-width:85px" required></td>' +
        '<td><button type="button" class="btn sm tgt-del" title="Hapus baris">✕</button></td></tr>';
    }

    modal('<h2>📋 Atur Target Baju &amp; Rencana Packing Ekspor (Marketing)</h2>' +
      '<div class="notice small mb"><strong>' + esc(prod.id) + '</strong> · Job <strong>' + esc(prod.jobCode) + '</strong> · ' + esc(prod.buyer) + ' · Style <strong>' + esc(prod.style) + '</strong><br>Angka <strong>Order Ekspor (Buyer PO)</strong> menjadi target resmi Packing Ekspor, sedangkan <strong>Target Jahit</strong> (Order + Buffer) menjadi target Bagian Produksi.</div>' +
      '<form id="prodTgtForm" class="grid">' +
      '<div class="grid g3">' +
        '<label class="field"><span>Nomor Buyer PO</span><input type="text" id="ptBuyerPo" value="' + esc(prod.buyerPo || '') + '" placeholder="mis. 4885179368"></label>' +
        '<label class="field"><span>Tanggal ETD / Ex-Factory</span><input type="date" id="ptEtd" value="' + esc(prod.etdDate || '') + '"></label>' +
        '<label class="field"><span>Destinasi / Market</span><input type="text" id="ptDest" value="' + esc(prod.destination || '') + '" placeholder="mis. Canada / USA"></label>' +
      '</div>' +
      '<div class="grid g4">' +
        '<label class="field"><span>Toleransi Ekspor (±%)</span><input type="number" id="ptTol" min="0" max="25" step="0.5" value="' + Number(prod.tolerancePct !== undefined ? prod.tolerancePct : 3) + '"></label>' +
        '<label class="field"><span>Buffer Jahit (+%)</span><input type="number" id="ptBuf" min="0" max="30" step="0.5" value="' + Number(prod.sewingBufferPct !== undefined ? prod.sewingBufferPct : 2) + '"></label>' +
        '<label class="field"><span>Mode Packing</span><select id="ptMode"><option value="SOLID"' + (prod.packingMode !== 'ASSORTED' ? ' selected' : '') + '>SOLID (1 Warna/Ukuran per Ktn)</option><option value="ASSORTED"' + (prod.packingMode === 'ASSORTED' ? ' selected' : '') + '>ASSORTED (Campuran Rasio)</option></select></label>' +
        '<label class="field"><span>Standar Isi/Karton (pcs)</span><input type="number" id="ptPpc" min="1" value="' + Number(prod.pcsPerCarton || 24) + '"></label>' +
      '</div>' +
      '<label class="field"><span>Catatan Instruksi Packing / Shipping Mark</span><input type="text" id="ptNote" value="' + esc(prod.planNote || '') + '" placeholder="mis. Polybag satuan, 24 pcs/karton solid, label karton 2 sisi"></label>' +
      '<div class="row between" style="gap:8px;flex-wrap:wrap"><strong>Breakdown Target per Warna &amp; Ukuran</strong>' +
        '<div class="row" style="gap:6px"><button type="button" class="btn sm" id="ptApplyBuf">↺ Hitung Target Jahit (+Buffer)</button><button type="button" class="btn sm" id="ptAddRow">+ Tambah Baris</button></div></div>' +
      '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Warna</th><th>Ukuran</th><th>Order Ekspor (pcs)</th><th>Target Jahit (pcs)</th><th>Isi/Ktn</th><th></th></tr></thead><tbody id="ptBody">' +
        rowsInit.map(rowTrHtml).join('') +
      '</tbody></table></div>' +
      '<div id="ptTotals" class="small muted"></div>' +
      '<div class="row mt"><button class="btn primary" type="submit">✓ Simpan Target Baju &amp; Packing</button><button class="btn" type="button" data-act="closeModal">Batal</button></div>' +
      '</form>', { wide: true });

    var bodyEl = document.getElementById('ptBody');
    var totEl = document.getElementById('ptTotals');
    function recalcTotals() {
      var sumPo = 0, sumSew = 0, estKtn = 0;
      bodyEl.querySelectorAll('.tgt-row').forEach(function (tr) {
        var b = Number(tr.querySelector('.tgt-po').value) || 0;
        var s = Number(tr.querySelector('.tgt-sew').value) || 0;
        var p = Math.max(1, Number(tr.querySelector('.tgt-ppc').value) || 24);
        sumPo += b; sumSew += s;
        if (b > 0) estKtn += Math.ceil(b / p);
      });
      totEl.innerHTML = 'Total Order Ekspor: <strong>' + sumPo.toLocaleString('id-ID') + ' pcs</strong> · Total Target Jahit: <strong>' + sumSew.toLocaleString('id-ID') + ' pcs</strong> · Estimasi: <strong>' + estKtn.toLocaleString('id-ID') + ' karton</strong>';
    }
    bodyEl.addEventListener('input', recalcTotals);
    bodyEl.addEventListener('click', function (e) {
      if (e.target.closest('.tgt-del')) {
        var tr = e.target.closest('.tgt-row');
        if (bodyEl.querySelectorAll('.tgt-row').length > 1) { tr.remove(); recalcTotals(); }
      }
    });
    document.getElementById('ptAddRow').addEventListener('click', function () {
      var tmp = document.createElement('tbody');
      tmp.innerHTML = rowTrHtml({ color: '', size: '', buyerPoQty: 0, sewingTargetQty: 0, pcsPerCarton: Number(document.getElementById('ptPpc').value) || 24 });
      bodyEl.appendChild(tmp.firstChild);
      recalcTotals();
    });
    document.getElementById('ptApplyBuf').addEventListener('click', function () {
      var buf = Number(document.getElementById('ptBuf').value) || 0;
      var defPpc = Math.max(1, Number(document.getElementById('ptPpc').value) || 24);
      bodyEl.querySelectorAll('.tgt-row').forEach(function (tr) {
        var b = Number(tr.querySelector('.tgt-po').value) || 0;
        tr.querySelector('.tgt-sew').value = Math.ceil(b * (1 + buf / 100));
        if (!Number(tr.querySelector('.tgt-ppc').value)) tr.querySelector('.tgt-ppc').value = defPpc;
      });
      recalcTotals();
      toast('Target jahit diperbarui dengan buffer +' + buf + '%');
    });
    recalcTotals();

    document.getElementById('prodTgtForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var targets = [];
      bodyEl.querySelectorAll('.tgt-row').forEach(function (tr) {
        targets.push({
          color: tr.querySelector('.tgt-col').value.trim(),
          size: tr.querySelector('.tgt-sz').value.trim(),
          buyerPoQty: Number(tr.querySelector('.tgt-po').value) || 0,
          sewingTargetQty: Number(tr.querySelector('.tgt-sew').value) || 0,
          pcsPerCarton: Number(tr.querySelector('.tgt-ppc').value) || 24
        });
      });
      postAtomicJson('/api/production/targets', {
        prodId: prod.id,
        buyerPo: document.getElementById('ptBuyerPo').value.trim(),
        etdDate: document.getElementById('ptEtd').value,
        destination: document.getElementById('ptDest').value.trim(),
        tolerancePct: Number(document.getElementById('ptTol').value) || 0,
        sewingBufferPct: Number(document.getElementById('ptBuf').value) || 0,
        packingMode: document.getElementById('ptMode').value,
        pcsPerCarton: Number(document.getElementById('ptPpc').value) || 24,
        planNote: document.getElementById('ptNote').value.trim(),
        targets: targets,
        byUser: state.user ? state.user.name : 'Marketing'
      }, function () {
        closeModal();
        render();
        toast('Target Baju & Rencana Packing Ekspor berhasil disimpan!');
      });
    });
  }

  function openProdOutputModal(prodId) {
    var prod = (state.productionOrders || []).filter(function (p) { return p.id === prodId; })[0];
    if (!prod) return;
    var mx = computeProdMatrix(prod);
    if (!mx.rows.length) {
      toast('Belum ada daftar warna/ukuran. Minta Marketing mengatur Target Baju terlebih dahulu.');
      return;
    }
    modal('<h2>🧵 Catat Output Harian Produksi (Cutting / Jahit / Finishing)</h2>' +
      '<div class="notice small mb"><strong>' + esc(prod.id) + '</strong> · Job <strong>' + esc(prod.jobCode) + '</strong> · ' + esc(prod.buyer) + ' · Style <strong>' + esc(prod.style) + '</strong></div>' +
      '<form id="prodOutForm" class="grid">' +
      '<div class="grid g3">' +
        '<label class="field"><span>Tanggal Kerja</span><input type="date" id="poDate" value="' + today() + '" required></label>' +
        '<label class="field"><span>Tahap Produksi</span><select id="poStage" required>' +
          '<option value="SEWING">SEWING — Hasil Jahit</option>' +
          '<option value="CUTTING">CUTTING — Potong Kain</option>' +
          '<option value="FINISHING">FINISHING — Setrika / Trim</option>' +
        '</select></label>' +
        '<label class="field"><span>Line / Meja</span><input type="text" id="poLine" value="Line 1" placeholder="mis. Line 1, Line 2" required></label>' +
      '</div>' +
      '<label class="field"><span>Warna &amp; Ukuran (SKU)</span><select id="poSku" required>' +
        mx.rows.map(function (r, idx) {
          return '<option value="' + idx + '">' + esc(r.color) + ' · ' + esc(r.size) + ' (Sudah jahit: ' + r.sewGood + '/' + r.sewingTargetQty + ' · Sisa: ' + r.sewRemain + ' pcs)</option>';
        }).join('') +
      '</select></label>' +
      '<div class="grid g2">' +
        '<label class="field"><span>Jumlah OK / Bagus (pcs)</span><input type="number" id="poGood" min="0" value="50" required></label>' +
        '<label class="field"><span>Jumlah Reject / Perbaikan (pcs)</span><input type="number" id="poRej" min="0" value="0" required></label>' +
      '</div>' +
      '<label class="field"><span>Catatan (opsional)</span><input type="text" id="poNote" placeholder="mis. Shift pagi selesai, 2 pcs perlu perbaikan jahitan bahu"></label>' +
      '<div class="row mt"><button class="btn primary" type="submit">✓ Simpan Output Produksi</button><button class="btn" type="button" data-act="closeModal">Batal</button></div>' +
      '</form>', { wide: true });

    document.getElementById('prodOutForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var sku = mx.rows[Number(document.getElementById('poSku').value) || 0];
      if (!sku) return;
      postAtomicJson('/api/production/output', {
        prodId: prod.id,
        workDate: document.getElementById('poDate').value || today(),
        stage: document.getElementById('poStage').value,
        lineName: document.getElementById('poLine').value.trim() || 'Line 1',
        color: sku.color,
        size: sku.size,
        qtyGood: Number(document.getElementById('poGood').value) || 0,
        qtyReject: Number(document.getElementById('poRej').value) || 0,
        note: document.getElementById('poNote').value.trim(),
        byUser: state.user ? state.user.name : 'Produksi'
      }, function () {
        closeModal();
        render();
        toast('Output produksi berhasil dicatat!');
      });
    });
  }

  function openExportCartonModal(prodId) {
    var prod = (state.productionOrders || []).filter(function (p) { return p.id === prodId; })[0];
    if (!prod) return;
    var mx = computeProdMatrix(prod);
    if (!mx.rows.length) {
      toast('Belum ada daftar warna/ukuran. Minta Marketing mengatur Target Baju terlebih dahulu.');
      return;
    }
    var nextNo = mx.totals.totalCartons + 1;
    var defaultCtnNo = 'CTN-' + String(nextNo).padStart(3, '0');
    var skuOpts = mx.rows.map(function (r, idx) {
      return '<option value="' + idx + '">' + esc(r.color) + ' · ' + esc(r.size) + ' (Sisa packing: ' + r.packRemain + ' pcs · std ' + r.pcsPerCarton + '/ktn)</option>';
    }).join('');

    function ctnItemRow(selIdx, qpc) {
      return '<div class="ctn-item-row row" style="gap:8px;align-items:center;margin-bottom:6px">' +
        '<select class="ctn-sku" style="flex:1">' + skuOpts + '</select>' +
        '<input type="number" class="ctn-qpc" min="1" value="' + Number(qpc || mx.rows[selIdx || 0].pcsPerCarton || prod.pcsPerCarton || 24) + '" style="width:110px" placeholder="Qty/ktn" required>' +
        '<button type="button" class="btn sm ctn-del" title="Hapus SKU">✕</button></div>';
    }

    modal('<h2>📦 Catat Packing Karton Ekspor</h2>' +
      '<div class="notice small mb"><strong>' + esc(prod.id) + '</strong> · Job <strong>' + esc(prod.jobCode) + '</strong> · ' + esc(prod.buyer) + ' · Style <strong>' + esc(prod.style) + '</strong><br>Bisa mencatat 1 karton atau sekaligus beberapa karton identik (mis. <code>CTN-001 s/d CTN-010</code>, Jumlah Karton = <code>10</code>).</div>' +
      '<form id="expCtnForm" class="grid">' +
      '<div class="grid g3">' +
        '<label class="field"><span>Nomor / Rentang Karton</span><input type="text" id="ecNo" value="' + esc(defaultCtnNo) + '" placeholder="mis. CTN-001 atau CTN-001..010" required></label>' +
        '<label class="field"><span>Jumlah Karton Identik</span><input type="number" id="ecCnt" min="1" value="1" required></label>' +
        '<label class="field"><span>Tipe Packing</span><select id="ecType">' +
          '<option value="SOLID"' + (prod.packingMode !== 'ASSORTED' ? ' selected' : '') + '>SOLID (1 Warna &amp; Ukuran)</option>' +
          '<option value="ASSORTED"' + (prod.packingMode === 'ASSORTED' ? ' selected' : '') + '>ASSORTED (Campuran Rasio)</option>' +
        '</select></label>' +
      '</div>' +
      '<div class="field">' +
        '<div class="row between mb" style="gap:6px"><span>Isi per 1 Karton (Warna · Ukuran · Qty/Karton)</span><button type="button" class="btn sm" id="ecAddItem">+ Tambah SKU dalam Karton</button></div>' +
        '<div id="ecItemsBox">' + ctnItemRow(0) + '</div>' +
        '<div id="ecPreview" class="small muted mt"></div>' +
      '</div>' +
      '<div class="grid g3">' +
        '<label class="field"><span>Berat Bersih / NW per Ktn (kg)</span><input type="number" id="ecNw" min="0" step="0.1" value="0"></label>' +
        '<label class="field"><span>Berat Kotor / GW per Ktn (kg)</span><input type="number" id="ecGw" min="0" step="0.1" value="0"></label>' +
        '<label class="field"><span>Catatan (opsional)</span><input type="text" id="ecNote" placeholder="mis. Sudah pasang carton sticker WMG"></label>' +
      '</div>' +
      '<div class="row mt"><button class="btn primary" type="submit">✓ Simpan Karton Packing Ekspor</button><button class="btn" type="button" data-act="closeModal">Batal</button></div>' +
      '</form>', { wide: true });

    var boxEl = document.getElementById('ecItemsBox');
    var prevEl = document.getElementById('ecPreview');
    var cntEl = document.getElementById('ecCnt');
    function updatePreview() {
      var cnt = Math.max(1, Number(cntEl.value) || 1);
      var perCtn = 0;
      boxEl.querySelectorAll('.ctn-item-row').forEach(function (r) {
        perCtn += Number(r.querySelector('.ctn-qpc').value) || 0;
      });
      prevEl.innerHTML = 'Ringkasan: <strong>' + cnt + ' karton</strong> × <strong>' + perCtn + ' pcs/karton</strong> = <strong>' + (cnt * perCtn).toLocaleString('id-ID') + ' pcs</strong> total masuk Packing Ekspor.';
    }
    cntEl.addEventListener('input', updatePreview);
    boxEl.addEventListener('input', updatePreview);
    boxEl.addEventListener('change', function (e) {
      if (e.target.classList.contains('ctn-sku')) {
        var rowEl = e.target.closest('.ctn-item-row');
        var sku = mx.rows[Number(e.target.value) || 0];
        if (sku && document.getElementById('ecType').value === 'SOLID') {
          rowEl.querySelector('.ctn-qpc').value = sku.pcsPerCarton || prod.pcsPerCarton || 24;
        }
        updatePreview();
      }
    });
    boxEl.addEventListener('click', function (e) {
      if (e.target.closest('.ctn-del')) {
        if (boxEl.querySelectorAll('.ctn-item-row').length > 1) {
          e.target.closest('.ctn-item-row').remove();
          updatePreview();
        }
      }
    });
    document.getElementById('ecAddItem').addEventListener('click', function () {
      document.getElementById('ecType').value = 'ASSORTED';
      var tmp = document.createElement('div');
      tmp.innerHTML = ctnItemRow(0, 4);
      boxEl.appendChild(tmp.firstChild);
      updatePreview();
    });
    updatePreview();

    document.getElementById('expCtnForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var items = [];
      boxEl.querySelectorAll('.ctn-item-row').forEach(function (r) {
        var sku = mx.rows[Number(r.querySelector('.ctn-sku').value) || 0];
        var qpc = Number(r.querySelector('.ctn-qpc').value) || 0;
        if (sku && qpc > 0) items.push({ color: sku.color, size: sku.size, qtyPerCarton: qpc });
      });
      if (!items.length) { toast('Isi minimal 1 SKU dengan Qty/Karton > 0.'); return; }
      postAtomicJson('/api/production/carton', {
        prodId: prod.id,
        cartonNo: document.getElementById('ecNo').value.trim(),
        cartonCount: Math.max(1, Number(cntEl.value) || 1),
        packingType: document.getElementById('ecType').value,
        items: items,
        netWeight: Number(document.getElementById('ecNw').value) || 0,
        grossWeight: Number(document.getElementById('ecGw').value) || 0,
        note: document.getElementById('ecNote').value.trim(),
        byUser: state.user ? state.user.name : 'Produksi'
      }, function (res) {
        closeModal();
        state.prodDetailTab = 'packing';
        render();
        toast('Packing karton ekspor (' + (res.totalPcs || 0) + ' pcs) berhasil dicatat!');
      });
    });
  }

  function openStartProdOverrideModal(jobCode) {
    modal('<h2>⚠ Mulai Monitoring Produksi Massal (Override)</h2>' +
      '<div class="notice warn small mb">Job <strong>' + esc(jobCode) + '</strong> belum memiliki Sample Request dengan status <strong>Approved by Buyer</strong>.<br>Anda dapat tetap mengaktifkan monitoring produksi dengan mencantumkan <strong>Catatan Alasan Override</strong> (akan tercatat permanen di Log Audit).</div>' +
      '<form id="prodOvrForm" class="grid">' +
      '<label class="field"><span>Catatan Alasan Override <strong style="color:var(--ng)">(Wajib)</strong></span><textarea id="ovrNote" rows="3" placeholder="mis. Approval email buyer diterima verbal/urgent shipment schedule, form resmi menyusul" required></textarea></label>' +
      '<div class="row mt"><button class="btn warn" type="submit">✓ Aktifkan Produksi dengan Override</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
    document.getElementById('prodOvrForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var note = document.getElementById('ovrNote').value.trim();
      if (!note) { toast('Catatan alasan override wajib diisi.'); return; }
      postAtomicJson('/api/production/start', {
        jobCode: jobCode,
        overrideNote: note,
        byUser: state.user ? state.user.name : 'Marketing'
      }, function (res) {
        state.prodSelected = res.id;
        closeModal();
        render();
        toast('Order Produksi ' + res.id + ' aktif (Override tercatat di audit).');
      });
    });
  }

  function openIssueLabelModal(prodId, issueType) {
    var prod = (state.productionOrders || []).filter(function (p) { return p.id === prodId; })[0];
    if (!prod) return;
    var jobPos = (state.pos || []).filter(function (p) { return p.jobCode === prod.jobCode; });
    if (!jobPos.length) return;
    var titleMap = {
      BULK_ISSUE: '📦 Keluarkan Label Gudang → Line Produksi',
      LINE_REPLACEMENT: '↻ Penggantian Label Rusak di Line (Scrap)',
      RETURN_LEFTOVER: '↩ Retur Sisa Label dari Line → Gudang'
    };
    modal('<h2>' + (titleMap[issueType] || titleMap.BULK_ISSUE) + '</h2>' +
      '<div class="notice small mb"><strong>' + esc(prod.id) + '</strong> · Job <strong>' + esc(prod.jobCode) + '</strong> · ' + esc(prod.buyer) + ' · Style <strong>' + esc(prod.style) + '</strong></div>' +
      '<form id="issForm" class="grid">' +
      '<div class="grid g2">' +
      '<label class="field"><span>Pilih VPO / Jenis Label</span><select id="issPo" required>' +
      jobPos.map(function (p) { return '<option value="' + esc(p.poNumber) + '">' + esc(p.poNumber) + ' · ' + esc(p.labelType) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>Line Produksi / Meja Finishing</span><input type="text" id="issLine" value="Line 1" placeholder="mis. Line 1, Line 2, Finishing A" required></label></div>' +
      '<div class="grid g3">' +
      '<label class="field"><span>Warna &amp; Ukuran (SKU)</span><select id="issSku" required></select></label>' +
      '<label class="field"><span>Jumlah Label (pcs)</span><input type="number" id="issQty" min="1" value="100" required></label>' +
      '<label class="field"><span>Penerima di Line (opsional)</span><input type="text" id="issRecv" placeholder="Nama leader line"></label></div>' +
      '<div id="issScanWrap"></div>' +
      (issueType !== 'BULK_ISSUE' ? '<label class="field"><span>Alasan ' + (issueType === 'LINE_REPLACEMENT' ? 'Kerusakan/Penggantian' : 'Retur') + ' (Wajib)</span><input type="text" id="issReason" placeholder="mis. Label tersangkut mesin / kelebihan produksi" required></label>' : '<input type="hidden" id="issReason" value="">') +
      '<div class="row mt"><button class="btn primary" type="submit">✓ Simpan &amp; Catat Transaksi</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>', { wide: true });

    var poSel = document.getElementById('issPo');
    var skuSel = document.getElementById('issSku');
    var scanWrap = document.getElementById('issScanWrap');

    function populateSkus() {
      var po = findPo(poSel.value);
      if (!po) return;
      skuSel.innerHTML = (po.items || []).map(function (it, idx) {
        var col = it.color || po.color || '-';
        return '<option value="' + idx + '">' + esc(col) + ' · ' + esc(it.size) + ' (Order ' + Number(it.qty || 0).toLocaleString('id-ID') + (it.upc ? ' · UPC ' + it.upc : '') + ')</option>';
      }).join('');
      updateScanField();
    }
    function updateScanField() {
      var po = findPo(poSel.value);
      var it = po && po.items && po.items[Number(skuSel.value) || 0];
      if (!po || !it) { scanWrap.innerHTML = ''; return; }
      var isBc = R.isBarcodeLabelType(po.labelType, po.hasBarcode, po.buyer) && (it.upc || it.caseUpc);
      if (isBc) {
        var target = it.upc || it.caseUpc;
        scanWrap.innerHTML = '<label class="field"><span>🔫 Wajib Scan / Verifikasi Barcode Roll/Boks (Target: <code>' + esc(target) + '</code>)</span>' +
          '<input type="text" id="issUpc" placeholder="Tembak scanner ke label ' + esc(target) + ' sebelum diserahkan" required></label>';
      } else {
        scanWrap.innerHTML = '<div class="notice small">Label Visual Non-Barcode: pastikan fisik label sesuai Style <strong>' + esc(po.style) + '</strong> · Ukuran <strong>' + esc(it.size) + '</strong>.</div>';
      }
    }
    poSel.addEventListener('change', populateSkus);
    skuSel.addEventListener('change', updateScanField);
    populateSkus();

    document.getElementById('issForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var po = findPo(poSel.value);
      var it = po && po.items && po.items[Number(skuSel.value) || 0];
      if (!po || !it) return;
      var upcEl = document.getElementById('issUpc');
      var scanned = upcEl ? R.normalizeBarcode(upcEl.value) : '';
      var expected = it.upc || it.caseUpc || '';
      if (upcEl && expected && scanned !== expected) {
        beep(false);
        toast('SALAH LABEL! Barcode terbaca ' + scanned + ', sedangkan target SKU ini adalah ' + expected);
        return;
      }
      beep(true);
      postAtomicJson('/api/production/issue', {
        prodId: prod.id,
        poNumber: po.poNumber,
        lineName: document.getElementById('issLine').value.trim(),
        issueType: issueType,
        color: it.color || po.color || '-',
        size: it.size || 'ALL',
        qty: Number(document.getElementById('issQty').value) || 1,
        scannedUpc: scanned,
        verifiedOk: true,
        reason: document.getElementById('issReason').value.trim(),
        receivedBy: document.getElementById('issRecv').value.trim(),
        byUser: state.user ? state.user.name : 'Gudang'
      }, function () {
        closeModal();
        render();
        toast('Transaksi label produksi berhasil dicatat!');
      });
    });
  }

  // ------------------------------------------------------------------ UI-11 Monitoring QC Produksi (Multi-User · Scanner &/atau Kamera)
  var qcCam = { stream: null, timer: null, detector: null, useJsFallback: false, decodeCanvas: null, lastCode: '', lastAt: 0 };
  function stopQcCamera() {
    clearInterval(qcCam.timer);
    if (qcCam.stream) qcCam.stream.getTracks().forEach(function (t) { t.stop(); });
    qcCam.stream = null;
    qcCam.lastCode = '';
    qcCam.lastAt = 0;
  }

  function startQcCamera() {
    if (!canAct('qc', 'act')) { toast('Mode Lihat Saja: tidak dapat mengaktifkan kamera QC.'); return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
      .then(function (stream) {
        qcCam.stream = stream;
        qcCam.detector = null;
        qcCam.useJsFallback = false;
        if (window.BarcodeDecoder) { qcCam.useJsFallback = true; qcCam.decodeCanvas = document.createElement('canvas'); }
        if ('BarcodeDetector' in window) {
          try { qcCam.detector = new window.BarcodeDetector({ formats: ['upc_a', 'ean_13', 'upc_e', 'itf', 'code_128'] }); } catch (e) { qcCam.detector = null; }
        }
        render();
      })
      .catch(function (err) { toast('Kamera QC tidak dapat diakses: ' + err.message); });
  }

  function attachQcCamera() {
    var box = document.getElementById('qcCamBox');
    if (!box || !qcCam.stream) return;
    var ph = box.querySelector('.placeholder');
    if (ph) ph.remove();
    var video = box.querySelector('video');
    if (!video) {
      video = document.createElement('video');
      video.setAttribute('playsinline', '');
      video.muted = true;
      box.insertBefore(video, box.firstChild);
    }
    if (video.srcObject !== qcCam.stream) { video.srcObject = qcCam.stream; video.play(); }
    clearInterval(qcCam.timer);
    qcCam.timer = setInterval(function () {
      if (!video || video.readyState < 2) return;
      var onCode = function (code) {
        if (!code) return;
        var norm = R.normalizeBarcode(code);
        if (!norm || (norm === qcCam.lastCode && Date.now() - qcCam.lastAt < 2000)) return;
        qcCam.lastCode = norm;
        qcCam.lastAt = Date.now();
        var photoDataUrl = captureVideoEvidenceDataUrl(video, 1280);
        processQcBarcode(norm, photoDataUrl);
      };
      if (qcCam.detector) {
        qcCam.detector.detect(video).then(function (hits) {
          if (hits && hits.length) { onCode(hits[0].rawValue); return; }
          if (qcCam.useJsFallback && window.BarcodeDecoder) {
            try {
              var jf = window.BarcodeDecoder.detectFromVideo(video, qcCam.decodeCanvas);
              if (jf.length) onCode(jf[0].rawValue);
            } catch (e) {}
          }
        }).catch(function () {});
      } else if (qcCam.useJsFallback && window.BarcodeDecoder) {
        try {
          var found = window.BarcodeDecoder.detectFromVideo(video, qcCam.decodeCanvas);
          if (found.length) onCode(found[0].rawValue);
        } catch (e) {}
      }
    }, 280);
  }

  function openQcPhotoModal(opts) {
    var isNg = opts.result === 'NG';
    var photoUrl = opts.initialPhoto || '';
    modal('<h2>' + (isNg ? '⚠ Wajib Foto Bukti Temuan QC (NG / Reject)' : '📸 Wajib Foto Bukti QC (PASS)') + '</h2>' +
      '<div class="notice ' + (isNg ? 'ng' : 'ok') + ' small mb">' +
      '<strong>Pos:</strong> ' + esc(opts.stationLabel) + ' · <strong>Line:</strong> ' + esc(opts.lineName) +
      (opts.scannedCode ? ' · <strong>Kode:</strong> <code>' + esc(opts.scannedCode) + '</code>' : '') +
      (opts.failReason ? '<br><strong>Temuan:</strong> ' + esc(opts.failReason) : '') + '</div>' +
      '<form id="qcPhotoForm" class="grid">' +
      (isNg ? '<label class="field"><span>Detail Alasan NG / Reject</span><input type="text" id="qcNgReason" value="' + esc(opts.failReason || '') + '" placeholder="mis. Salah ukuran hangtag, label miring/terbalik" required></label>' : '') +
      '<div class="field"><span>📷 Foto Bukti Fisik <strong style="color:var(--ng)">(WAJIB)</strong></span>' +
      '<input type="file" id="qcEvFile" accept="image/*" capture="environment"' + (photoUrl ? '' : ' required') + '>' +
      '<div id="qcEvPrev" class="small muted mt" style="margin-top:6px">' + (photoUrl ? '<img src="' + photoUrl + '" style="width:90px;height:90px;object-fit:cover;border-radius:8px">' : 'Ambil foto bukti terlebih dahulu.') + '</div></div>' +
      '<div class="row mt"><button class="btn ' + (isNg ? 'ng' : 'ok') + '" type="submit">✓ Simpan Hasil QC ' + opts.result + '</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');

    var fi = document.getElementById('qcEvFile');
    var pv = document.getElementById('qcEvPrev');
    if (fi) {
      fi.addEventListener('change', function () {
        var f = fi.files && fi.files[0];
        if (!f) return;
        compressEvidenceImage(f, { maxDim: 1600, quality: 0.84 }).then(function (r) {
          photoUrl = r.dataUrl || '';
          if (photoUrl) pv.innerHTML = '<img src="' + photoUrl + '" style="width:90px;height:90px;object-fit:cover;border-radius:8px;border:1px solid var(--border)"> <span class="badge ok">✓ Siap (' + esc(r.sizeNote || f.name) + ')</span>';
        });
      });
    }

    document.getElementById('qcPhotoForm').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!photoUrl) { toast('Foto bukti wajib dilampirkan!'); return; }
      var reasonVal = isNg ? (document.getElementById('qcNgReason').value.trim() || opts.failReason) : '';
      postAtomicJson('/api/qc/scan', {
        prodId: opts.prodId,
        station: opts.station,
        lineName: opts.lineName,
        cartonNo: opts.cartonNo,
        poNumber: opts.poNumber || '',
        scannedCode: opts.scannedCode || 'VISUAL',
        matchedColor: opts.matchedColor || opts.expectedColor || '',
        matchedSize: opts.matchedSize || opts.expectedSize || '',
        expectedColor: opts.expectedColor || '',
        expectedSize: opts.expectedSize || '',
        result: opts.result,
        failReason: reasonVal,
        photoDataUrl: photoUrl,
        operatorName: state.user ? state.user.name : 'Petugas QC'
      }, function () {
        state.qcCtx.lastResult = { ok: !isNg, upc: opts.scannedCode || 'VISUAL', msg: isNg ? reasonVal : 'PASS tercatat dengan foto bukti', color: opts.matchedColor || opts.expectedColor, size: opts.matchedSize || opts.expectedSize };
        closeModal();
        render();
        toast('Hasil QC ' + opts.result + ' tersimpan ke server.');
      });
    });
  }

  function processQcBarcode(rawCode, capturedPhoto) {
    if (!canAct('qc', 'act')) { toast('Mode Lihat Saja pada Monitoring QC.'); return; }
    var ctx = state.qcCtx || {};
    var prod = (state.productionOrders || []).filter(function (p) { return p.id === ctx.prodId; })[0];
    if (!prod) { toast('Pilih Order Produksi terlebih dahulu.'); return; }
    var jobPos = (state.pos || []).filter(function (p) { return p.jobCode === prod.jobCode; });
    var res = R.verifyQcScan(rawCode, {
      jobCode: prod.jobCode,
      style: prod.style,
      buyer: prod.buyer,
      jobPos: jobPos,
      master: state.master || [],
      expectedColor: ctx.expectedColor || '',
      expectedSize: ctx.expectedSize || '',
      station: ctx.station || 'ENDLINE_FINISHING'
    });
    beep(res.ok);
    var stLabels = { INLINE_SEWING: 'QC Inline Sewing', ENDLINE_FINISHING: 'QC Endline Finishing', PACKING_CARTON: 'QC Packing & Karton' };

    if (!res.ok) {
      if (capturedPhoto) {
        postAtomicJson('/api/qc/scan', {
          prodId: prod.id, station: ctx.station, lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '',
          poNumber: res.poNumber, scannedCode: res.upc, matchedColor: res.matchedColor, matchedSize: res.matchedSize,
          expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
          result: 'NG', failReason: res.failReason, photoDataUrl: capturedPhoto,
          operatorName: state.user ? state.user.name : 'Petugas QC'
        }, function () {
          state.qcCtx.lastResult = { ok: false, upc: res.upc, msg: res.failReason, color: res.matchedColor, size: res.matchedSize };
          render();
          toast('TEMUAN NG TERCATAT: ' + res.failReason);
        });
      } else {
        openQcPhotoModal({
          prodId: prod.id, station: ctx.station, stationLabel: stLabels[ctx.station] || ctx.station,
          lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '', poNumber: res.poNumber,
          scannedCode: res.upc, matchedColor: res.matchedColor, matchedSize: res.matchedSize,
          expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
          result: 'NG', failReason: res.failReason
        });
      }
      return;
    }

    if (state.settings.qcRequirePhotoPass === true && !capturedPhoto) {
      openQcPhotoModal({
        prodId: prod.id, station: ctx.station, stationLabel: stLabels[ctx.station] || ctx.station,
        lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '', poNumber: res.poNumber,
        scannedCode: res.upc, matchedColor: res.matchedColor, matchedSize: res.matchedSize,
        expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
        result: 'PASS', failReason: ''
      });
      return;
    }

    postAtomicJson('/api/qc/scan', {
      prodId: prod.id, station: ctx.station, lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '',
      poNumber: res.poNumber, scannedCode: res.upc, matchedColor: res.matchedColor, matchedSize: res.matchedSize,
      expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
      result: 'PASS', failReason: '', photoDataUrl: capturedPhoto || '',
      operatorName: state.user ? state.user.name : 'Petugas QC'
    }, function () {
      state.qcCtx.lastResult = { ok: true, upc: res.upc, msg: 'PASS · ' + (res.matchedColor || '-') + ' · Ukuran ' + (res.matchedSize || '-'), color: res.matchedColor, size: res.matchedSize };
      render();
    });
  }

  function viewQc() {
    var prods = state.productionOrders || [];
    if (!prods.length) {
      return '<div class="card"><h2>🔍 Monitoring QC Produksi</h2><p class="muted">Belum ada Order Produksi Massal yang aktif. Aktifkan terlebih dahulu dari menu <strong>🏭 Produksi &amp; Issuing</strong> setelah Sample Approved (atau Override Marketing/Admin).</p>' +
        (can('production') ? '<button class="btn primary mt" data-act="go" data-arg="production">Buka Produksi &amp; Issuing →</button>' : '') + '</div>';
    }
    var ctx = state.qcCtx || (state.qcCtx = { prodId: '', station: 'ENDLINE_FINISHING', lineName: 'Line 1', cartonNo: '', expectedColor: '', expectedSize: '', inputMode: '', lastResult: null });
    if (!ctx.prodId || !prods.some(function (p) { return p.id === ctx.prodId; })) ctx.prodId = prods[0].id;
    var prod = prods.filter(function (p) { return p.id === ctx.prodId; })[0];
    var jobPos = (state.pos || []).filter(function (p) { return p.jobCode === prod.jobCode; });
    var canQcAct = canAct('qc', 'act');

    var enScanner = state.settings.qcEnableScanner !== false;
    var enCamera = state.settings.qcEnableCamera !== false;
    if (!enScanner && !enCamera) enScanner = true;
    var mode = ctx.inputMode;
    if (mode !== 'scanner' && mode !== 'camera') mode = enScanner ? 'scanner' : 'camera';
    if (mode === 'scanner' && !enScanner) mode = 'camera';
    if (mode === 'camera' && !enCamera) mode = 'scanner';
    ctx.inputMode = mode;

    // Kumpulkan warna & ukuran dari VPO job
    var colors = [];
    var sizes = [];
    var skuOrderMap = {};
    var primaryPo = jobPos.filter(function (p) { return /^1K/i.test(p.vpoNumber || p.poNumber); })[0] || jobPos[0];
    if (primaryPo) {
      (primaryPo.items || []).forEach(function (it) {
        var c = it.color || primaryPo.color || '-';
        if (colors.indexOf(c) === -1) colors.push(c);
        if (sizes.indexOf(it.size) === -1) sizes.push(it.size);
        var k = c + '||' + it.size;
        skuOrderMap[k] = (skuOrderMap[k] || 0) + (Number(it.qty) || 0);
      });
    }

    var prodScans = (state.qcScans || []).filter(function (q) { return q.prodId === prod.id; });
    var operators = [];
    prodScans.slice(0, 80).forEach(function (q) { if (q.operatorName && operators.indexOf(q.operatorName) === -1) operators.push(q.operatorName); });
    var passTotal = prodScans.filter(function (q) { return q.result === 'PASS'; }).length;
    var ngTotal = prodScans.filter(function (q) { return q.result === 'NG'; }).length;
    var hasCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

    var modeSwitcher = (enScanner && enCamera) ?
      '<div class="mode-switcher mb">' +
      '<button type="button" class="mode-btn' + (mode === 'scanner' ? ' active' : '') + '" data-act="qcMode" data-arg="scanner">🔫 Barcode Scanner (USB / BT)</button>' +
      '<button type="button" class="mode-btn' + (mode === 'camera' ? ' active' : '') + '" data-act="qcMode" data-arg="camera">📷 Kamera (Live / Foto)</button>' +
      '</div>' :
      '<div class="notice small mb">Mode Aktif sesuai Pengaturan Admin: <strong>' + (enScanner ? '🔫 Barcode Scanner (USB / Bluetooth)' : '📷 Kamera (Live / Foto)') + '</strong></div>';

    var inputPanel = mode === 'scanner'
      ? '<div class="scanner-ready-box mb"><div class="scanner-ico">🔫</div><div><div class="row" style="gap:8px;align-items:center"><strong>Scanner QC Siap Tembak Multi-User</strong><span class="badge ok">⚡ Real-Time</span></div>' +
        '<div class="small muted">Arahkan scanner USB/Bluetooth ke barcode Hangtag / Care Label / Carton Sticker. Hasil langsung tersinkronisasi dengan petugas QC lain.</div></div></div>' +
        '<form id="qcScanForm" class="row" style="gap:8px">' +
        '<input type="text" id="qcScanInput" placeholder="Tembak barcode UPC-A / GTIN-14 di sini..." autocomplete="off" style="flex:1"' + (!canQcAct ? ' disabled' : '') + '>' +
        '<button class="btn primary" type="submit"' + (!canQcAct ? ' disabled' : '') + '>Cek Barcode</button></form>'
      : '<div id="qcCamBox" class="camera-box mb">' +
        '<div class="placeholder"><p><strong>Kamera QC Produksi</strong></p>' +
        '<div class="row" style="justify-content:center;gap:8px;flex-wrap:wrap">' +
        (hasCamera ? '<button class="btn primary" type="button" data-act="startQcCam"' + (!canQcAct ? ' disabled' : '') + '>📷 Aktifkan Kamera Live</button>' : '') +
        '<label class="btn" style="cursor:pointer">📸 Jepret / Scan dari Foto<input type="file" id="qcPhotoScanInp" accept="image/*" capture="environment" style="display:none"' + (!canQcAct ? ' disabled' : '') + '></label>' +
        '</div></div><div class="cam-frame"></div></div>' +
        (qcCam.stream ? '<div class="row mb"><button class="btn sm" type="button" data-act="stopQcCam">Matikan Kamera QC</button></div>' : '');

    var lastB = ctx.lastResult;
    var matrixKeys = Object.keys(skuOrderMap);

    return '<div class="card mb"><div class="row between mb" style="gap:8px;flex-wrap:wrap">' +
      '<div><h2 style="margin:0">🔍 Pos Pemeriksaan QC Produksi (Multi-User Real-Time)</h2>' +
      '<div class="small muted">Setiap tembakan barcode/visual tersimpan atomik di server — banyak petugas QC dapat memindai Style yang sama serentak tanpa tabrakan.</div></div>' +
      (operators.length ? '<span class="badge info">👥 Operator QC Aktif (' + operators.length + '): ' + esc(operators.join(', ')) + '</span>' : '<span class="badge">Belum ada scan QC</span>') +
      '</div>' +
      '<div class="grid g4" style="gap:8px">' +
      '<label class="field"><span>Order Produksi / Job</span><select id="qcProdSel">' +
      prods.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === prod.id ? ' selected' : '') + '>' + esc(p.id) + ' · [' + esc(p.jobCode) + '] ' + esc(p.buyer) + ' · ' + esc(p.style) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>Pos Pemeriksaan QC</span><select id="qcStationSel">' +
      '<option value="INLINE_SEWING"' + (ctx.station === 'INLINE_SEWING' ? ' selected' : '') + '>1. QC Inline (Jahit · Main/Care Label)</option>' +
      '<option value="ENDLINE_FINISHING"' + (ctx.station === 'ENDLINE_FINISHING' ? ' selected' : '') + '>2. QC Endline (Finishing · Hangtag/RFID)</option>' +
      '<option value="PACKING_CARTON"' + (ctx.station === 'PACKING_CARTON' ? ' selected' : '') + '>3. QC Packing &amp; Karton (GTIN-14)</option>' +
      '</select></label>' +
      '<label class="field"><span>Line / Meja QC</span><input type="text" id="qcLineInp" value="' + esc(ctx.lineName || 'Line 1') + '" placeholder="Line 1 / Meja QC A"></label>' +
      '<label class="field"><span>No. Karton / Bundel (opsional)</span><input type="text" id="qcCartonInp" value="' + esc(ctx.cartonNo || '') + '" placeholder="mis. CTN-01"></label>' +
      '</div>' +
      '<div class="grid g2 mt" style="gap:8px">' +
      '<label class="field"><span>Kunci Target Warna (opsional — kosongkan untuk Auto-Detect)</span><select id="qcColorSel"><option value="">Semua Warna (Auto-Detect dari UPC)</option>' +
      colors.map(function (c) { return '<option value="' + esc(c) + '"' + (ctx.expectedColor === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
      '</select></label>' +
      '<label class="field"><span>Kunci Target Ukuran (opsional — kosongkan untuk Auto-Detect)</span><select id="qcSizeSel"><option value="">Semua Ukuran (Auto-Detect dari UPC)</option>' +
      sizes.map(function (sz) { return '<option value="' + esc(sz) + '"' + (ctx.expectedSize === sz ? ' selected' : '') + '>' + esc(sz) + '</option>'; }).join('') +
      '</select></label>' +
      '</div></div>' +

      '<div class="grid g2">' +
      '<div class="card">' + modeSwitcher + inputPanel +
      '<div class="mt" style="border-top:1px solid var(--border);padding-top:10px">' +
      '<div class="small muted mb">Inspeksi Visual Non-Barcode (Main Label / Size Loop / Label tanpa UPC):</div>' +
      '<div class="row" style="gap:8px;flex-wrap:wrap">' +
      '<button class="btn ok sm" type="button" data-act="qcManualPass"' + (!canQcAct ? ' disabled' : '') + '>✓ Catat PASS Visual</button>' +
      '<button class="btn ng sm" type="button" data-act="qcManualNg"' + (!canQcAct ? ' disabled' : '') + '>✖ Catat Temuan NG (Wajib Foto)</button>' +
      '</div></div></div>' +
      '<div class="card">' +
      (lastB ? '<div class="result-banner ' + (lastB.ok ? 'ok' : 'ng') + ' mb">' + (lastB.ok ? '✓ QC PASS' : '✖ QC NG') + '<small>' + esc(lastB.upc) + ' · ' + esc(lastB.msg) + '</small></div>' : '<div class="result-banner idle mb">Siap Memindai QC · ' + esc(prod.style) + '</div>') +
      '<div class="grid g2" style="gap:10px">' +
      kpi(passTotal.toLocaleString('id-ID'), 'Total QC PASS') +
      kpi(ngTotal.toLocaleString('id-ID'), 'Total QC NG / Reject') +
      '</div>' +
      '<p class="small muted mt">Kebijakan foto: <strong>Temuan NG selalu wajib foto</strong> · Foto tiap PASS: <strong>' + (state.settings.qcRequirePhotoPass ? 'Wajib' : 'Opsional (Mode Cepat)') + '</strong>.</p>' +
      '</div></div>' +

      '<div class="card mt"><h3>📊 Matriks Progres Produksi &amp; QC Live per Warna × Ukuran</h3>' +
      '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Warna · Ukuran</th><th>Target Order</th><th>Inline PASS</th><th>Endline PASS</th><th>Packing PASS</th><th>Total NG</th><th>% Lolos Endline</th></tr></thead><tbody>' +
      matrixKeys.map(function (k) {
        var parts = k.split('||');
        var c = parts[0], sz = parts[1];
        var tgt = skuOrderMap[k] || 0;
        var skuQcs = prodScans.filter(function (q) {
          var qcC = q.matchedColor || q.expectedColor || '';
          var qcS = q.matchedSize || q.expectedSize || '';
          return String(qcC).toUpperCase() === String(c).toUpperCase() && R.normalizeSize(qcS) === R.normalizeSize(sz);
        });
        var inP = skuQcs.filter(function (q) { return q.station === 'INLINE_SEWING' && q.result === 'PASS'; }).length;
        var endP = skuQcs.filter(function (q) { return q.station === 'ENDLINE_FINISHING' && q.result === 'PASS'; }).length;
        var pkP = skuQcs.filter(function (q) { return q.station === 'PACKING_CARTON' && q.result === 'PASS'; }).length;
        var ngs = skuQcs.filter(function (q) { return q.result === 'NG'; }).length;
        var pct = tgt ? Math.min(100, (endP / tgt) * 100).toFixed(1) : '0.0';
        return '<tr><td>' + esc(c) + ' · <strong>' + esc(sz) + '</strong></td><td>' + tgt.toLocaleString('id-ID') + '</td>' +
          '<td>' + inP + '</td><td><strong>' + endP + '</strong></td><td>' + pkP + '</td>' +
          '<td>' + (ngs ? '<span class="badge ng">' + ngs + '</span>' : '0') + '</td>' +
          '<td><span class="badge ' + (Number(pct) >= 100 ? 'ok' : 'info') + '">' + pct + '%</span></td></tr>';
      }).join('') + '</tbody></table></div></div>' +

      '<div class="card mt"><h3>🕒 Log Scan QC Terbaru (' + prodScans.length + ')</h3>' +
      (prodScans.length ? '<div class="table-wrap"><table class="wide-table"><thead><tr><th>Waktu</th><th>Operator QC</th><th>Pos / Line</th><th>Kode</th><th>Warna · Ukuran</th><th>Hasil</th><th>Keterangan / Foto</th></tr></thead><tbody>' +
        prodScans.slice(0, 40).map(function (q) {
          return '<tr><td class="small">' + esc(q.createdAt) + '</td><td><strong>' + esc(q.operatorName) + '</strong></td>' +
            '<td class="small">' + esc(q.station) + ' · ' + esc(q.lineName) + (q.cartonNo ? ' · ' + esc(q.cartonNo) : '') + '</td>' +
            '<td><code>' + esc(q.scannedCode || 'VISUAL') + '</code></td>' +
            '<td class="small">' + esc((q.matchedColor || q.expectedColor || '-') + ' · ' + (q.matchedSize || q.expectedSize || '-')) + '</td>' +
            '<td><span class="badge ' + (q.result === 'PASS' ? 'ok' : 'ng') + '">' + esc(q.result) + '</span></td>' +
            '<td class="small">' + esc(q.failReason || '-') + (q.photoPath ? ' · <a href="/' + esc(q.photoPath) + '" target="_blank">📷 Foto</a>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="small muted">Belum ada data scan QC untuk order produksi ini.</p>') + '</div>';
  }

  function bindQc() {
    var ctx = state.qcCtx || {};
    var ps = document.getElementById('qcProdSel');
    if (ps) ps.addEventListener('change', function () { ctx.prodId = ps.value; ctx.expectedColor = ''; ctx.expectedSize = ''; ctx.lastResult = null; render(); });
    var ss = document.getElementById('qcStationSel');
    if (ss) ss.addEventListener('change', function () { ctx.station = ss.value; render(); });
    var li = document.getElementById('qcLineInp');
    if (li) li.addEventListener('change', function () { ctx.lineName = li.value.trim() || 'Line 1'; });
    var ci = document.getElementById('qcCartonInp');
    if (ci) ci.addEventListener('change', function () { ctx.cartonNo = ci.value.trim(); });
    var cs = document.getElementById('qcColorSel');
    if (cs) cs.addEventListener('change', function () { ctx.expectedColor = cs.value; });
    var sz = document.getElementById('qcSizeSel');
    if (sz) sz.addEventListener('change', function () { ctx.expectedSize = sz.value; });

    var sf = document.getElementById('qcScanForm');
    var si = document.getElementById('qcScanInput');
    if (sf && si) {
      var burstTimer = null;
      si.addEventListener('input', function () {
        clearTimeout(burstTimer);
        var v = R.normalizeBarcode(si.value);
        if (v.length === 12 || v.length === 14) {
          burstTimer = setTimeout(function () {
            var cur = R.normalizeBarcode(si.value);
            if (cur.length === 12 || cur.length === 14) { si.value = ''; processQcBarcode(cur, ''); }
          }, 180);
        }
      });
      sf.addEventListener('submit', function (e) {
        e.preventDefault();
        clearTimeout(burstTimer);
        var val = si.value.trim();
        si.value = '';
        if (val) processQcBarcode(val, '');
      });
      si.focus();
    }

    var pf = document.getElementById('qcPhotoScanInp');
    if (pf) {
      pf.addEventListener('change', function () {
        var f = pf.files && pf.files[0];
        pf.value = '';
        if (!f) return;
        toast('Membaca barcode dari foto QC…');
        compressEvidenceImage(f, { maxDim: 1600, quality: 0.85 }).then(function (imgRes) {
          var objUrl = URL.createObjectURL(f);
          var img = new Image();
          img.onload = function () {
            URL.revokeObjectURL(objUrl);
            decodeBarcodeFromImage(img, function (code) {
              if (code) processQcBarcode(code, imgRes.dataUrl);
              else { beep(false); toast('Barcode tidak terbaca pada foto. Dekatkan kamera ke barcode.'); }
            });
          };
          img.src = objUrl;
        });
      });
    }
    if (qcCam.stream && ctx.inputMode === 'camera') attachQcCamera();
  }

  // ------------------------------------------------------------------ Hub dokumentasi (Memory, Progress, Lab, Blueprint)
  var DOCS = {
    memory: { label: '1. Memory', file: '/docs/1_Memory.md', desc: 'Daftar pekerjaan yang telah dikerjakan' },
    progress: { label: '2. Progress', file: '/docs/2_Progress.md', desc: 'Tracking penyelesaian' },
    lab: { label: '3. Lab', file: '/docs/3_Lab.md', desc: 'Hasil uji test sistem' },
    blueprint: { label: '4. Blueprint', file: '/docs/4_Blueprint.md', desc: 'Kumpulan markdown acuan' }
  };
  var BLUEPRINT_DOCS = {
    blueprint: { label: 'Indeks Blueprint', file: '/docs/4_Blueprint.md' },
    prdFinal: { label: 'PRD Final (v0.3)', file: '/PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample)Final.md' },
    prdDraft: { label: 'PRD draf', file: '/PRD - Sistem Verifikasi Hangtag dan Care Label (Gudang sampai Sample).md' }
  };

  function viewDocs() {
    var tab = state.docTab;
    return '<div class="tabs">' + Object.keys(DOCS).map(function (k) {
      return '<button class="tab' + (tab === k ? ' active' : '') + '" data-act="docTab" data-arg="' + k + '">' + DOCS[k].label + '</button>';
    }).join('') + '</div>' +
      (tab === 'blueprint' ? '<div class="row mb">' + Object.keys(BLUEPRINT_DOCS).map(function (k) {
        return '<button class="btn sm' + (state.blueprintDoc === k ? ' primary' : '') + '" data-act="bpDoc" data-arg="' + k + '">' + BLUEPRINT_DOCS[k].label + '</button>';
      }).join('') + '</div>' : '') +
      '<div class="card doc-body" id="docBody"><p class="muted">Memuat ' + esc(DOCS[tab].desc) + '…</p></div>';
  }

  function loadDoc() {
    var file = state.docTab === 'blueprint' ? BLUEPRINT_DOCS[state.blueprintDoc].file : DOCS[state.docTab].file;
    fetch(encodeURI(file), { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (md) {
        var el = document.getElementById('docBody');
        if (el) el.innerHTML = window.Markdown.render(md);
      })
      .catch(function (err) {
        var el = document.getElementById('docBody');
        if (el) el.innerHTML = '<div class="notice warn">Dokumen tidak dapat dimuat (' + esc(err.message) + '). Jalankan aplikasi lewat server lokal: <code>node serve.js</code> dari folder proyek, lalu buka http://localhost:5178/</div>';
      });
  }

  // ------------------------------------------------------------------ registrasi view
  var VIEWS = {
    home: viewHome, scan: viewScan, final: viewFinal, sr: viewSr, po: viewPo,
    production: viewProduction, qc: viewQc,
    dashboard: viewDashboard, settings: viewSettings, reports: viewReports, docs: viewDocs
  };
  var AFTER = {
    scan: bindScan, final: bindFinal, sr: bindSr, po: bindPo, qc: bindQc, settings: bindSettings, reports: bindReports, docs: loadDoc
  };

  // ------------------------------------------------------------------ aksi (event delegation)
  var ACTIONS = {
    flushOutbox: function () { toast('Mencoba sinkronisasi data antrean ke server...'); flushOutboxQueue(); },
    go: function (a) { go(a); },
    logout: function () { logout(); },
    closeModal: closeModal,
    startCam: startCamera,
    stopCam: function () { stopCamera(); render(); },
    scanMode: function (mode) {
      if (!state.scan) return;
      state.scan.inputMode = (mode === 'scanner') ? 'scanner' : 'camera';
      if (state.scan.inputMode === 'scanner') stopCamera();
      render();
    },
    nextBox: function () {
      if (!state.scan) return;
      state.scan.box = (Number(state.scan.box) || 1) + 1;
      toast('Pindah ke Boks / roll #' + state.scan.box);
      render();
    },
    fillAllCounted: function () {
      var sc = state.scan;
      if (!sc) return;
      var po = findPo(sc.poNumber);
      if (!po) return;
      var pls = packingListsForPo(po);
      var activePl = pls.filter(function (pl) { return pl.id === sc.plId; })[0] || null;
      (po.items || []).forEach(function (it) {
        if (sc.targetColor && String(it.color || po.color || '').trim().toUpperCase() !== String(sc.targetColor).trim().toUpperCase()) return;
        var ck = itemCountKey(it, po.color);
        sc.counted[ck] = findExpectedPlQty(activePl, it, po.color);
      });
      toast('Semua baris Hasil Hitung diisi sesuai ' + (activePl ? 'Qty Surat Jalan' : 'Order PO'));
      render();
    },
    simScan: function (a) { processScan(a, 'simulasi'); },
    resetScan: function () {
      var poNum = state.scan && state.scan.poNumber;
      if (state.backendOnline && poNum) {
        postAtomicJson('/api/warehouse/scan-clear', { poNumber: poNum, byUser: state.user ? state.user.name : 'Gudang' }, function () {
          newScanSession(poNum);
          render();
        });
        return;
      }
      newScanSession(poNum);
      render();
    },
    finishReceipt: function () { finishReceipt('TERIMA'); },
    proposeReceipt: function () { finishReceipt('MENUNGGU MARKETING'); },
    newSr: function () { srForm(null); },
    srEdit: function (a) { srForm(findSr(a)); },
    openSr: function (a) {
      state.selectedSr = a;
      if (can('sr')) {
        go('sr');
        try {
          if (window.matchMedia('(max-width: 900px)').matches) {
            var det = document.getElementById('srDetailCard');
            if (det) det.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        } catch (e) {}
      }
    },
    srFilterStatus: function (st) {
      state.srFilter = state.srFilter || { q: '', status: '' };
      state.srFilter.status = st || '';
      render();
    },
    srClearSearch: function () {
      state.srFilter = state.srFilter || { q: '', status: '' };
      state.srFilter.q = '';
      render();
    },
    srRelease: srRelease,
    srReceive: srReceive,
    srAdvance: function (a) {
      var s = findSr(a);
      if (!s) return;
      var nxt = R.nextStatus(s.status);
      if (!nxt) return;
      s.status = nxt;
      s.history.push({ status: s.status, by: state.user.name, at: now() });
      logAudit('Mengubah status menjadi ' + s.status, s.id);
      render();
    },
    srToFinal: function (a) { state.final = { srId: a, scans: {}, scansByPiece: { 1: {} }, piece: 1, activeLabel: '' }; go('final'); },
    srDecide: function (a) { var p = a.split('|'); srDecide(p[0], p[1]); },
    srAddDocs: function (a) { srAddShipmentDocs(a); },
    srAddRefDoc: function (a) { srAddRefDocModal(a); },
    srDelDoc: function (a) { srDeleteDoc(a); },
    srBuyerFeedback: function (a) { srBuyerFeedbackModal(a); },
    srNextRound: function (a) { srCreateNextRound(a); },
    srReqRpl: function (a) { srRequestReplacementModal(a); },
    srIssueRpl: function (a) { srIssueReplacementModal(a); },
    srReceiveRpl: function (a) {
      postAtomicJson('/api/sr/replacement/receive', { replacementId: a, byUser: state.user ? state.user.name : 'Sample' }, function () {
        render();
        toast('Label pengganti ' + a + ' dikonfirmasi telah diterima Bagian Sample.');
      });
    },
    srRejectRpl: function (a) {
      var reason = prompt('Masukkan alasan penolakan permintaan penggantian ' + a + ':');
      if (reason === null) return;
      postAtomicJson('/api/sr/replacement/reject', { replacementId: a, reason: reason || 'Ditolak Gudang', byUser: state.user ? state.user.name : 'Gudang' }, function () {
        render();
        toast('Tiket penggantian ' + a + ' ditolak.');
      });
    },
    openProd: function (id) { state.prodSelected = id; go('production'); },
    startProdFromSr: function (arg) {
      var parts = String(arg || '').split('|');
      postAtomicJson('/api/production/start', {
        jobCode: parts[0], approvedSrId: parts[1] || '', byUser: state.user ? state.user.name : 'Marketing'
      }, function (res) {
        state.prodSelected = res.id;
        go('production');
        toast('Monitoring Produksi Massal ' + res.id + ' berhasil diaktifkan!');
      });
    },
    openStartProdOverride: function (jc) { openStartProdOverrideModal(jc); },
    prodDetailTab: function (t) { state.prodDetailTab = t || 'plan'; render(); },
    openProdTargetModal: function (id) { openProdTargetModal(id); },
    openProdOutputModal: function (id) { openProdOutputModal(id); },
    delProdOutput: function (id) {
      if (!confirm('Hapus catatan output produksi ini?')) return;
      postAtomicJson('/api/production/output/delete', { outputId: id, byUser: state.user ? state.user.name : 'Produksi' }, function () {
        render();
        toast('Catatan output produksi dihapus.');
      });
    },
    openExportCartonModal: function (id) { openExportCartonModal(id); },
    setCartonStatus: function (arg) {
      var parts = String(arg || '').split('|');
      postAtomicJson('/api/production/carton/status', { cartonId: parts[0], status: parts[1], byUser: state.user ? state.user.name : 'QC' }, function () {
        render();
        toast('Status karton diperbarui menjadi ' + parts[1]);
      });
    },
    delExportCarton: function (id) {
      if (!confirm('Hapus catatan karton packing ekspor ini?')) return;
      postAtomicJson('/api/production/carton/delete', { cartonId: id, byUser: state.user ? state.user.name : 'Produksi' }, function () {
        render();
        toast('Catatan karton ekspor dihapus.');
      });
    },
    openIssueModal: function (arg) {
      var parts = String(arg || '').split('|');
      openIssueLabelModal(parts[0], parts[1] || 'BULK_ISSUE');
    },
    setProdStatus: function (arg) {
      var parts = String(arg || '').split('|');
      postAtomicJson('/api/production/status', { prodId: parts[0], status: parts[1], byUser: state.user ? state.user.name : 'Admin' }, function () {
        render();
        toast('Status order produksi diubah menjadi ' + parts[1]);
      });
    },
    openQcForProd: function (id) { state.qcCtx = state.qcCtx || {}; state.qcCtx.prodId = id; go('qc'); },
    qcMode: function (m) {
      state.qcCtx = state.qcCtx || {};
      state.qcCtx.inputMode = m === 'camera' ? 'camera' : 'scanner';
      if (state.qcCtx.inputMode === 'scanner') stopQcCamera();
      render();
    },
    startQcCam: startQcCamera,
    stopQcCam: function () { stopQcCamera(); render(); },
    qcManualPass: function () {
      var ctx = state.qcCtx || {};
      var prod = (state.productionOrders || []).filter(function (p) { return p.id === ctx.prodId; })[0];
      if (!prod) return;
      if (state.settings.qcRequirePhotoPass === true) {
        openQcPhotoModal({
          prodId: prod.id, station: ctx.station, stationLabel: ctx.station,
          lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '',
          scannedCode: 'VISUAL', expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
          result: 'PASS', failReason: ''
        });
        return;
      }
      beep(true);
      postAtomicJson('/api/qc/scan', {
        prodId: prod.id, station: ctx.station, lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '',
        scannedCode: 'VISUAL', matchedColor: ctx.expectedColor || '', matchedSize: ctx.expectedSize || '',
        expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
        result: 'PASS', failReason: '', photoDataUrl: '', operatorName: state.user ? state.user.name : 'Petugas QC'
      }, function () {
        state.qcCtx.lastResult = { ok: true, upc: 'VISUAL', msg: 'PASS Visual (' + (ctx.expectedColor || 'Semua') + ' · ' + (ctx.expectedSize || 'Semua') + ')' };
        render();
      });
    },
    qcManualNg: function () {
      var ctx = state.qcCtx || {};
      var prod = (state.productionOrders || []).filter(function (p) { return p.id === ctx.prodId; })[0];
      if (!prod) return;
      openQcPhotoModal({
        prodId: prod.id, station: ctx.station, stationLabel: ctx.station,
        lineName: ctx.lineName || 'Line 1', cartonNo: ctx.cartonNo || '',
        scannedCode: 'VISUAL', expectedColor: ctx.expectedColor || '', expectedSize: ctx.expectedSize || '',
        result: 'NG', failReason: ''
      });
    },
    exportProdSummaryCsv: exportProdSummaryCsv,
    exportCartonsCsv: exportCartonsCsv,
    exportIssuanceCsv: exportIssuanceCsv,
    exportProdQcCsv: exportProdQcCsv,
    rcvDecide: function (a) { var p = a.split('|'); receiptDecide(p[0], p[1]); },
    startFinalCam: startFinalCamera,
    stopFinalCam: function () { stopFinalCamera(); render(); },
    finalSnapLive: function (lbl) { captureFinalFromLive(lbl); },
    finalSelectTarget: function (lbl) {
      if (!state.final) return;
      state.final.activeLabel = lbl;
      render();
    },
    finalSelectPiece: function (pStr) {
      if (!state.final) return;
      var sr = findSr(state.final.srId);
      if (!sr) return;
      ensureFinalPieceStore(sr);
      state.final.piece = Math.max(1, Math.min(Number(sr.qty) || 1, Number(pStr) || 1));
      ensureFinalPieceStore(sr);
      state.final.activeLabel = '';
      render();
    },
    finalReady: function () {
      if (!state.final) return;
      var sr = findSr(state.final.srId);
      if (!sr) return;
      ensureFinalPieceStore(sr);
      var upcMap = upcBySizeFor(sr);
      var sum = finalPieceSummary(sr, upcMap);
      if (!sum.allPass) {
        if (sum.firstUnchecked) {
          state.final.piece = sum.firstUnchecked;
          ensureFinalPieceStore(sr);
          state.final.activeLabel = '';
          toast('Lanjutkan pemeriksaan kamera untuk Potong #' + sum.firstUnchecked);
          render();
        }
        return;
      }
      stopFinalCamera();
      if (state.backendOnline) {
        postAtomicJson('/api/sr/final-pass', { srId: sr.id, byUser: state.user ? state.user.name : 'Sample' }, function () {
          state.final = null;
          render();
          toast('Semua ' + sum.totalPieces + ' potong LULUS (terverifikasi atomik di server). Diteruskan ke marketing.');
        }, function (err) {
          toast(err);
        });
        return;
      }
      sr.status = 'Lulus periksa';
      sr.history.push({ status: sr.status, by: state.user.name, at: now(), note: 'Semua ' + sum.totalPieces + '/' + sum.totalPieces + ' potong lulus pemeriksaan kamera' });
      logAudit('Pemeriksaan akhir LULUS (' + sum.totalPieces + ' potong kamera wajib)', sr.id);
      state.final = null;
      toast('Semua ' + sum.totalPieces + ' potong LULUS. Diteruskan ke marketing untuk persetujuan kirim.');
      render();
    },
    finalFail: function () {
      stopFinalCamera();
      var sr = findSr(state.final.srId);
      var p = state.final.piece || 1;
      if (state.backendOnline) {
        postAtomicJson('/api/sr/piece-reset', { srId: sr.id, pieceNo: p, byUser: state.user ? state.user.name : 'Sample' }, function () {
          if (state.final && state.final.scansByPiece) state.final.scansByPiece[p] = {};
          if (state.final) { state.final.scans = {}; state.final.activeLabel = ''; }
          render();
          toast('GAGAL pada Potong #' + p + ' dicatat. Perbaiki label lalu periksa ulang.');
        });
        return;
      }
      sr.history.push({ status: 'GAGAL periksa akhir', by: state.user.name, at: now(), note: 'Potong #' + p });
      logAudit('Pemeriksaan akhir GAGAL', sr.id);
      if (state.final.scansByPiece) state.final.scansByPiece[p] = {};
      state.final.scans = {};
      state.final.activeLabel = '';
      toast('GAGAL pada Potong #' + p + ' dicatat. Perbaiki label lalu periksa ulang.');
      render();
    },
    poTab: function (a) {
      if (a !== 'upload') state.poPrefill = null;
      if (a === 'list') { state.poDetail = null; state.poHighlight = []; }
      state.poTab = a;
      render();
    },
    poUpload: function () { state.poPrefill = null; state.poDetail = null; state.poTab = 'upload'; go('po'); },
    openPoDetail: function (poNumber) {
      var po = findPo(poNumber);
      if (!po) return;
      var ps = state.poSearch || {};
      var hitRes = R.matchPoQuery(po, ps.q, ps, packingListsForPo(po));
      var hlCodes = (hitRes.hits || []).map(function (h) { return h.upc; }).filter(Boolean);
      state.poDetail = po.poNumber;
      state.poDetailColor = '';
      state.poHighlight = hlCodes;
      state.poDetailTab = hlCodes.length ? 'items' : 'summary';
      state.poTab = 'list';
      try {
        if (window.history && window.history.pushState) {
          window.history.pushState({ view: 'po', poDetail: po.poNumber }, document.title);
        }
      } catch (e) {}
      render();
      window.scrollTo(0, 0);
    },
    switchPoDetail: function (poNumber) {
      if (!poNumber || !findPo(poNumber)) return;
      state.poDetail = poNumber;
      state.poDetailColor = '';
      state.poHighlight = [];
      try {
        if (window.history && window.history.replaceState) {
          window.history.replaceState({ view: 'po', poDetail: poNumber }, document.title);
        }
      } catch (e) {}
      render();
      window.scrollTo(0, 0);
    },
    closePoDetail: function () {
      state.poDetail = null;
      state.poHighlight = [];
      state.poDetailColor = '';
      try {
        if (window.history && window.history.state && window.history.state.poDetail) {
          window.history.back();
          return;
        }
      } catch (e) {}
      render();
    },
    poDetailTab: function (t) { state.poDetailTab = t || 'summary'; render(); },
    poDetailColor: function (c) { state.poDetailColor = c || ''; render(); },
    openPoRevUpload: function (poNumber) {
      var po = findPo(poNumber);
      if (!po) return;
      state.poPrefill = { revPoNumber: po.poNumber, buyer: po.buyer, labelType: po.labelType };
      state.poDetail = null;
      state.poTab = 'upload';
      go('po');
    },
    resetPoSearch: function () {
      state.poSearch = { q: '', buyer: '', status: '', mode: '' };
      var sq = document.getElementById('poSearchQ');
      var fb = document.getElementById('poFilterBuyer');
      var fs = document.getElementById('poFilterStatus');
      var fm = document.getElementById('poFilterMode');
      if (sq) sq.value = '';
      if (fb) fb.value = '';
      if (fs) fs.value = '';
      if (fm) fm.value = '';
      if (document.getElementById('poListContainer')) refreshPoListOnly();
      else render();
    },
    addVpoToJob: function (jobCode) {
      var first = state.pos.filter(function (p) { return p.jobCode === jobCode; })[0];
      state.poPrefill = first ? { jobCode: jobCode, buyer: first.buyer, style: first.style, color: first.color } : { jobCode: jobCode };
      state.poDetail = null;
      state.poTab = 'upload';
      go('po');
    },
    openPlModal: openPlModal,
    openScanForPo: function (poNumber) {
      if (!poNumber || !findPo(poNumber)) return;
      newScanSession(poNumber);
      go('scan');
    },
    poActivate: poActivate,
    poActivateJob: poActivateJob,
    addUser: function () {
      modal('<h2>Daftarkan Pengguna Baru (U-01)</h2>' +
        '<form id="usrForm" class="grid">' +
        '<label class="field"><span>Nama Lengkap</span><input type="text" id="nuName" placeholder="contoh: Eko Pratama" required></label>' +
        '<label class="field"><span>Nama Pengguna (Username login)</span><input type="text" id="nuUser" placeholder="contoh: eko" required></label>' +
        '<label class="field"><span>Peran / Hak Akses</span><select id="nuRole">' +
        Object.keys(D.ROLES).map(function (k) { return '<option value="' + k + '">' + D.ROLES[k] + '</option>'; }).join('') +
        '</select></label>' +
        '<label class="field"><span>Kata Sandi Awal</span><input type="password" id="nuPass" value="123456" required></label>' +
        '<div class="row mt"><button class="btn primary" type="submit">Simpan & Daftarkan</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
      document.getElementById('usrForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var uname = document.getElementById('nuUser').value.trim().toLowerCase();
        var name = document.getElementById('nuName').value.trim();
        var urole = document.getElementById('nuRole').value;
        var upass = document.getElementById('nuPass').value;
        if (state.users.some(function (u) { return u.username === uname; })) {
          toast('Username sudah dipakai! Silakan pilih username lain.');
          return;
        }
        state.users.push({ username: uname, name: name, role: urole, password: upass, disabled: false });
        logAudit('Mendaftarkan pengguna baru (' + D.ROLES[urole] + ')', uname);
        closeModal();
        render();
        toast('Pengguna ' + name + ' (' + D.ROLES[urole] + ') berhasil didaftarkan');
      });
    },
    settingsTab: function (t) { state.settingsTab = t || 'users'; render(); },
    matrixRoleFilter: function (r) { state.matrixRoleFilter = r || ''; render(); },
    showDevPair: function (id) {
      var d = state.devices.filter(function (x) { return x.id === id; })[0];
      if (!d) return;
      showPairingSuccessModal(d.id, d.token, d.owner);
    },
    reportTab: function (t) { state.reportTab = t || 'receipts'; render(); },
    resetReportFilter: function () {
      var f = ensureReportFilter();
      var rTab = state.reportTab || 'receipts';
      if (rTab === 'receipts') { f.q = ''; f.buyer = ''; f.decision = ''; f.dateFrom = ''; f.dateTo = ''; }
      else if (rTab === 'srs') { f.srQ = ''; f.srBuyer = ''; f.srStatus = ''; }
      else if (rTab === 'prodqc') { f.prodQ = ''; f.qcStation = ''; f.qcResult = ''; }
      else if (rTab === 'audit') { f.auditQ = ''; f.auditUser = ''; }
      render();
    },
    exportSupplierCsv: exportSupplierCsv,
    exportSrCsv: exportSrCsv,
    exportRplCsv: exportRplCsv,
    exportAuditCsv: exportAuditCsv,
    changeUserPass: function (uname) {
      var u = state.users.filter(function (x) { return x.username === uname; })[0];
      if (!u) return;
      modal('<h2>🔑 Ganti Kata Sandi · ' + esc(u.name) + ' (<code>' + esc(u.username) + '</code>)</h2>' +
        '<form id="pwForm" class="grid">' +
        '<label class="field"><span>Kata Sandi Baru</span><input type="password" id="npVal" minlength="4" placeholder="Minimal 4 karakter" required></label>' +
        '<div class="row mt"><button class="btn primary" type="submit">Simpan Kata Sandi</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
      var inp = document.getElementById('npVal');
      if (inp) inp.focus();
      document.getElementById('pwForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var np = document.getElementById('npVal').value;
        if (!np || np.length < 4) { toast('Kata sandi minimal 4 karakter'); return; }
        u.password = np;
        logAudit('Mengubah kata sandi pengguna', u.username);
        closeModal();
        render();
        toast('Kata sandi untuk ' + u.name + ' berhasil diperbarui');
      });
    },
    toggleUser: function (a) {
      var u = state.users.filter(function (x) { return x.username === a; })[0];
      if (!u) return;
      if (state.user && u.username === state.user.username && !u.disabled) {
        toast('Anda tidak dapat menonaktifkan akun Anda sendiri yang sedang aktif.');
        return;
      }
      u.disabled = !u.disabled;
      logAudit(u.disabled ? 'Mencabut akses pengguna' : 'Memulihkan akses pengguna', u.username);
      render();
    },
    toggleDevice: function (a) {
      var d = state.devices.filter(function (x) { return x.id === a; })[0];
      if (!d) return;
      d.active = !d.active;
      logAudit(d.active ? 'Mengaktifkan perangkat' : 'Mencabut perangkat', d.id);
      render();
      toast(d.id + (d.active ? ' diaktifkan kembali' : ' dicabut aksesnya'));
    },
    bindCurrentBrowser: function () {
      var curToken = getDeviceToken();
      var dev3 = state.devices.filter(function (d) { return d.id === 'DEV-03'; })[0] || state.devices[0];
      if (dev3) {
        dev3.token = curToken;
        dev3.lastActive = now();
        logAudit('Memasangkan browser aktif ke ' + dev3.id, curToken);
        render();
        toast('Browser ini dipasangkan ke ' + dev3.id + '. Anda dapat menguji tombol Cabut sekarang.');
      }
    },
    addDevice: function () {
      var currentBrowserToken = getDeviceToken();
      var randToken = Math.random().toString(16).slice(2, 6) + '-' + Math.random().toString(16).slice(2, 6) + '-' + Math.random().toString(16).slice(2, 6);
      var nextId = 'DEV-' + String(state.devices.length + 1).padStart(2, '0');
      modal('<h2>Daftarkan Perangkat Baru (MB-06, MB-09)</h2>' +
        '<div class="notice small mb"><strong>Bagaimana cara kerja token?</strong> Anda tidak perlu membongkar setelan browser ponsel. Token dibuat otomatis oleh sistem. Setelah mendaftar, Admin cukup membagikan <strong>tautan aktivasi/pairing</strong> ke karyawan untuk dibuka di ponselnya.</div>' +
        '<form id="devForm" class="grid">' +
        '<div class="grid g2"><label class="field"><span>ID Perangkat</span><input type="text" id="ndId" value="' + nextId + '" readonly style="background:#f8fafc"></label>' +
        '<label class="field"><span>Device Token Unik</span><input type="text" id="ndToken" value="' + randToken + '" style="font-family:monospace" required></label></div>' +
        '<div class="row mb"><button class="btn sm" type="button" id="btnUseThisDev">Pakai Token Browser Saat Ini (' + currentBrowserToken + ')</button>' +
        '<button class="btn sm" type="button" id="btnGenNewToken">Buat Token Acak Lain</button></div>' +
        '<label class="field"><span>Pemilik / Petugas yang Menggunakan</span><select id="ndOwner">' +
        state.users.map(function (u) { return '<option value="' + esc(u.name) + '">' + esc(u.name) + ' (' + D.ROLES[u.role] + ')</option>'; }).join('') +
        '<option value="Stasiun Meja Gudang">Stasiun Meja Gudang (Umum)</option>' +
        '<option value="Stasiun Meja Sample">Stasiun Meja Sample (Umum)</option>' +
        '</select></label>' +
        '<div class="grid g2"><label class="field"><span>Jenis Perangkat</span><select id="ndType">' +
        '<option value="Ponsel pribadi (Android, Chrome)">Ponsel pribadi (Android, Chrome)</option>' +
        '<option value="Ponsel pribadi (iOS, Safari)">Ponsel pribadi (iOS, Safari)</option>' +
        '<option value="Ponsel inventaris kantor (MDM)">Ponsel inventaris kantor (MDM)</option>' +
        '<option value="PC Desktop + Kamera USB">PC Desktop + Kamera USB</option>' +
        '</select></label>' +
        '<label class="field"><span>Model Perangkat (opsional)</span><input type="text" id="ndModel" placeholder="mis. Samsung Galaxy A54"></label></div>' +
        '<div class="row mt"><button class="btn primary" type="submit">Daftarkan & Dapatkan Tautan Pairing</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');

      document.getElementById('btnUseThisDev').addEventListener('click', function () {
        document.getElementById('ndToken').value = currentBrowserToken;
        toast('Menggunakan token browser aktif saat ini');
      });
      document.getElementById('btnGenNewToken').addEventListener('click', function () {
        var fresh = Math.random().toString(16).slice(2, 6) + '-' + Math.random().toString(16).slice(2, 6) + '-' + Math.random().toString(16).slice(2, 6);
        document.getElementById('ndToken').value = fresh;
        toast('Token baru dibuat');
      });

      document.getElementById('devForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var tokenVal = document.getElementById('ndToken').value.trim();
        var owner = document.getElementById('ndOwner').value;
        var type = document.getElementById('ndType').value;
        var model = document.getElementById('ndModel').value.trim();
        var fullType = model ? model + ' · ' + type : type;
        state.devices.push({
          id: nextId,
          token: tokenVal,
          owner: owner,
          type: fullType,
          registered: today(),
          lastActive: now(),
          active: true
        });
        logAudit('Mendaftarkan perangkat ' + nextId + ' (Token: ' + tokenVal + ')', owner);
        render();
        showPairingSuccessModal(nextId, tokenVal, owner);
      });
    },
    newAdapter: function () {
      modal('<h2>Tambah Adapter Buyer & Jenis Label (M-11, M-12)</h2>' +
        '<p class="small muted mb">Tambahkan kombinasi Buyer dan Jenis Label baru untuk muncul di pilihan list box saat mengunggah PO.</p>' +
        '<form id="adForm" class="grid">' +
        '<label class="field"><span>Nama Buyer</span><input type="text" id="adBuyer" placeholder="mis. Joe Fresh, Carter\'s, Uniqlo, H&M" required></label>' +
        '<label class="field"><span>Jenis Label / Format</span><input type="text" id="adLabel" placeholder="mis. Hangtag, Care Label, Price Ticket, Sticker Box" required></label>' +
        '<div class="row mt"><button class="btn primary" type="submit">Simpan ke Daftar</button><button class="btn" type="button" data-act="closeModal">Batal</button></div></form>');
      document.getElementById('adForm').addEventListener('submit', function (e) {
        e.preventDefault();
        var buyer = document.getElementById('adBuyer').value.trim();
        var label = document.getElementById('adLabel').value.trim();
        if (!buyer || !label) return;
        var combined = buyer + ' · ' + label;
        if (!Array.isArray(state.settings.adapters)) state.settings.adapters = clone(D.SETTINGS.adapters);
        if (state.settings.adapters.indexOf(combined) !== -1) {
          toast('Adapter tersebut sudah ada di dalam daftar');
          return;
        }
        state.settings.adapters.push(combined);
        var hasBuyerAql = (state.settings.aql || []).some(function (a) { return a.buyer.toLowerCase() === buyer.toLowerCase(); });
        if (!hasBuyerAql) {
          state.settings.aql.push({ buyer: buyer, level: 'General Inspection Level II', aql: '2.5' });
        }
        logAudit('Menambahkan adapter buyer/label: ' + combined, 'Pengaturan');
        closeModal();
        render();
        var sel = document.getElementById('upAdapter');
        if (sel) sel.value = combined;
        toast('Berhasil menambahkan "' + combined + '"');
      });
    },
    delAdapter: function (idxStr) {
      var idx = Number(idxStr);
      if (!Array.isArray(state.settings.adapters)) state.settings.adapters = clone(D.SETTINGS.adapters);
      if (state.settings.adapters.length <= 1) {
        toast('Minimal harus tersisa 1 pilihan adapter di sistem');
        return;
      }
      var removed = state.settings.adapters[idx];
      if (!removed) return;
      if (!confirm('Hapus "' + removed + '" dari daftar pilihan adapter?')) return;
      state.settings.adapters.splice(idx, 1);
      logAudit('Menghapus adapter buyer/label: ' + removed, 'Pengaturan');
      render();
      toast('Pilihan "' + removed + '" dihapus');
    },
    exportCsv: exportCsv,
    cancelMatrix: function () {
      render();
      toast('Perubahan matriks hak akses dibatalkan');
    },
    resetMatrix: function () {
      state.menu = clone(D.MENU);
      logAudit('Mereset matriks hak akses ke standar PRD 17.3', 'Pengaturan');
      render();
      toast('Matriks hak akses dikembalikan ke standar PRD 17.3');
    },
    resetAllData: function () {
      if (!confirm('Kosongkan semua data transaksi (PO, Sample Request, Penerimaan, Perangkat, dan Log Audit) dengan tetap mempertahankan akun Pengguna?')) return;
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
      if (state.backendOnline && typeof fetch === 'function') {
        fetch('/api/reset', {
          method: 'POST',
          headers: { 'x-session-token': getSessionToken(), 'x-device-token': getDeviceToken() }
        })
          .then(function (r) { return r.json(); })
          .then(function (res) {
            if (!res || !res.ok) { toast((res && res.error) || 'Gagal mengosongkan data'); return; }
            if (res.state || res.snapshot) applyServerSnapshot(res.state || res.snapshot);
            state.user = state.users.filter(function (u) { return u.role === 'admin'; })[0] || state.users[0];
            render();
            toast('Data transaksi berhasil dikosongkan (Akun pengguna tetap dipertahankan)');
          })
          .catch(function () {});
        return;
      }
      state.srs = [];
      state.receipts = [];
      state.audit = [];
      state.pos = [];
      state.jobs = [];
      state.packingLists = [];
      state.devices = [];
      state.settings = clone(D.SETTINGS);
      state.menu = clone(D.MENU);
      rebuildMasterFromPos();
      logAudit('Mengosongkan seluruh data transaksi', 'Sistem');
      render();
      toast('Data transaksi berhasil dikosongkan');
    },
    exportPdf: function () { logAudit('Cetak laporan', 'PDF'); window.print(); },
    docTab: function (a) { state.docTab = a; render(); },
    bpDoc: function (a) { state.blueprintDoc = a; render(); }
  };

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    var fn = ACTIONS[el.getAttribute('data-act')];
    if (fn) { e.preventDefault(); fn(el.getAttribute('data-arg')); }
  });

  window.addEventListener('popstate', function (e) {
    var hs = e && e.state;
    if (state.view === 'po') {
      if (hs && hs.poDetail && findPo(hs.poDetail)) {
        state.poDetail = hs.poDetail;
        state.poTab = 'list';
      } else {
        state.poDetail = null;
        state.poHighlight = [];
      }
      render();
    }
  });

  // Cek jika membuka lewat tautan pairing: ?pair=TOKEN
  (function checkPairingUrl() {
    try {
      var params = new URLSearchParams(window.location.search);
      var pairToken = params.get('pair');
      if (pairToken) {
        localStorage.setItem('labelcheck_dev_token', pairToken);
        if (window.history && window.history.replaceState) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }
        setTimeout(function () {
          toast('Perangkat ini berhasil dipasangkan (Token: ' + pairToken + ')');
        }, 600);
      }
    } catch (e) {}
  })();

  function showPairingSuccessModal(devId, token, owner) {
    var pairUrl = window.location.origin + window.location.pathname + '?pair=' + token;
    modal('<h2>Perangkat ' + devId + ' Berhasil Didaftarkan!</h2>' +
      '<div class="notice mb"><strong>Pemilik:</strong> ' + esc(owner) + '<br><strong>Token Browser:</strong> <code>' + token + '</code></div>' +
      '<p class="small">Karyawan tidak perlu mencari token di setelan ponsel. Cukup <strong>kirimkan tautan pairing berikut</strong> (lewat WhatsApp / Email) dan minta karyawan membukanya di browser ponsel:</p>' +
      '<label class="field mb"><span>Tautan Pairing Otomatis</span>' +
      '<input type="text" id="pairUrlInp" value="' + esc(pairUrl) + '" readonly style="background:#f8fafc;font-family:monospace"></label>' +
      '<div class="row">' +
      '<button class="btn primary" type="button" id="copyPairBtn">Salin Tautan Pairing</button>' +
      '<button class="btn" type="button" data-act="closeModal">Selesai</button>' +
      '</div>');
    var cpBtn = document.getElementById('copyPairBtn');
    if (cpBtn) {
      cpBtn.addEventListener('click', function () {
        var inp = document.getElementById('pairUrlInp');
        inp.select();
        try {
          navigator.clipboard.writeText(inp.value);
          toast('Tautan pairing berhasil disalin ke clipboard!');
        } catch (e) {
          toast('Tautan disorot, tekan Ctrl+C untuk menyalin');
        }
      });
    }
  }

  // ------------------------------------------------------------------ Pembersihan Cache & Service Worker Lama
  if ('caches' in window) {
    caches.keys().then(function (keys) {
      keys.forEach(function (k) { caches.delete(k); });
    }).catch(function () {});
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.getRegistrations().then(function (regs) {
      regs.forEach(function (reg) { reg.unregister(); });
    }).catch(function () {});
  }

  loadState();
  render();
  bootstrapFromBackend();
  connectLiveEvents();
})();
