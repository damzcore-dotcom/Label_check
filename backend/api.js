/*
 * Router REST API Backend LabelCheck.
 * Melayani request /api/* dari frontend PWA dan menghubungkannya ke SQLite & Parser Excel/PDF.
 */
'use strict';

const { createDbInstance } = require('./db.js');
const R = require('../frontend/js/rules.js');

function createApiHandler(customDbPath) {
  const sseClients = new Set();
  function broadcastChange(ev) {
    if (!sseClients.size) return;
    const msg = 'event: update\ndata: ' + JSON.stringify(ev || { scope: 'all', at: Date.now() }) + '\n\n';
    for (const res of sseClients) {
      try { res.write(msg); } catch (e) { sseClients.delete(res); }
    }
  }
  const store = createDbInstance(customDbPath, { onChange: broadcastChange });

  function sendJson(res, status, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(body);
  }

  function readJsonBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > 25 * 1024 * 1024) {
          reject(new Error('Ukuran unggahan melebihi batas 25 MB'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
        } catch (e) {
          reject(new Error('Format JSON tidak valid'));
        }
      });
      req.on('error', reject);
    });
  }

  function requireSession(res, sessionToken, deviceToken) {
    const caller = store.getSessionUser(sessionToken, deviceToken);
    if (!caller) {
      sendJson(res, 401, { ok: false, error: 'Sesi tidak valid atau telah berakhir. Silakan masuk kembali.' });
      return null;
    }
    return caller;
  }

  async function handleApi(req, res, urlPath) {
    const sessionToken = req.headers['x-session-token'] || '';
    const deviceToken = req.headers['x-device-token'] || '';

    try {
      if (req.method === 'GET' && urlPath === '/api/events') {
        const parsedUrl = new URL(req.url || '/api/events', 'http://localhost');
        const sseToken = sessionToken || parsedUrl.searchParams.get('token') || '';
        const sseDev = deviceToken || parsedUrl.searchParams.get('dev') || '';
        const caller = requireSession(res, sseToken, sseDev);
        if (!caller) return;
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        });
        res.write('event: connected\ndata: ' + JSON.stringify({ ok: true, clients: sseClients.size + 1, at: Date.now() }) + '\n\n');
        sseClients.add(res);
        const hb = setInterval(() => {
          try { res.write(': ping\n\n'); } catch (e) { clearInterval(hb); sseClients.delete(res); }
        }, 25000);
        req.on('close', () => {
          clearInterval(hb);
          sseClients.delete(res);
        });
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/bootstrap') {
        const snap = store.getStateSnapshot(sessionToken, deviceToken);
        if (!snap.user) {
          const matchedDev = deviceToken
            ? (snap.devices || []).filter((d) => d.token === deviceToken)
            : [];
          return sendJson(res, 200, {
            ok: true,
            backendOnline: true,
            engine: 'SQLite WAL (storage/labelcheck.db)',
            user: null,
            devices: matchedDev,
            settings: { sessionMinutes: (snap.settings && snap.settings.sessionMinutes) || 30 }
          });
        }
        return sendJson(res, 200, Object.assign({ ok: true, backendOnline: true, engine: 'SQLite WAL (storage/labelcheck.db)' }, snap));
      }

      if (req.method === 'POST' && urlPath === '/api/auth/login') {
        const body = await readJsonBody(req);
        const result = store.loginUser({
          username: body.username,
          password: body.password,
          deviceToken: body.deviceToken || deviceToken,
          isQuickChip: !!body.isQuickChip
        });
        if (!result.ok) return sendJson(res, 401, result);
        const snap = store.getStateSnapshot(result.sessionToken, body.deviceToken || deviceToken);
        return sendJson(res, 200, {
          ok: true,
          sessionToken: result.sessionToken,
          user: result.user,
          state: snap
        });
      }

      if (req.method === 'POST' && urlPath === '/api/auth/logout') {
        const body = await readJsonBody(req);
        const tok = sessionToken || body.sessionToken || '';
        const caller = tok ? store.getSessionUser(tok, deviceToken) : null;
        store.logoutSession(tok, (caller && caller.name) || body.userName || '');
        return sendJson(res, 200, { ok: true });
      }

      // Seluruh endpoint di bawah ini WAJIB memiliki sesi login valid (anti bypass 401)
      const caller = requireSession(res, sessionToken, deviceToken);
      if (!caller) return;
      const actorName = caller.name;

      if (req.method === 'POST' && urlPath === '/api/state/sync') {
        const body = await readJsonBody(req);
        store.syncFromClient(body, sessionToken, deviceToken);
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && urlPath === '/api/po/upload') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'po', 'upload') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin mengunggah PO / Layout.' });
        }
        const body = await readJsonBody(req);
        const result = store.processPoUpload(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && urlPath === '/api/packing-list/upload') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'po', 'upload')
          || R.canPerformAction(snap.menu, caller.role, 'scan', 'act')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin mengunggah Packing List / Surat Jalan.' });
        }
        const body = await readJsonBody(req);
        const result = store.processPackingListUpload(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && urlPath === '/api/scan/evidence') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'scan', 'act') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin mengunggah bukti scan penerimaan.' });
        }
        const body = await readJsonBody(req);
        const result = store.saveEvidencePhoto(Object.assign({}, body, { userName: actorName }));
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/shipment') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'marketing') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mencatat pengiriman RWBILL.' });
        }
        const body = await readJsonBody(req);
        const result = store.saveSrShipment(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/ref-doc') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'marketing') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang melampirkan dokumen acuan SR.' });
        }
        const body = await readJsonBody(req);
        const result = store.saveSrRefDoc(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/buyer-feedback') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'marketing') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mencatat respon buyer.' });
        }
        const body = await readJsonBody(req);
        const result = store.saveSrBuyerFeedback(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/doc-delete') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'marketing') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang menghapus lampiran SR.' });
        }
        const body = await readJsonBody(req);
        const result = store.deleteSrDoc(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/piece-check') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'final', 'act')
          || R.canPerformAction(snap.menu, caller.role, 'sr', 'sample')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin melakukan pemeriksaan akhir sample.' });
        }
        const body = await readJsonBody(req);
        const result = store.saveSrPieceCheck(Object.assign({}, body, { inspectorName: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/piece-reset') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'final', 'act')
          || R.canPerformAction(snap.menu, caller.role, 'sr', 'sample')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin mereset pemeriksaan potongan sample.' });
        }
        const body = await readJsonBody(req);
        const result = store.clearSrPieceChecks(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/final-pass') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'final', 'act')
          || R.canPerformAction(snap.menu, caller.role, 'sr', 'sample')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin menyelesaikan pemeriksaan akhir sample.' });
        }
        const body = await readJsonBody(req);
        const result = store.completeSrFinalCheck(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/create') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'sample') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Bagian Sample atau Admin yang dapat mengajukan penggantian label sample.' });
        }
        const body = await readJsonBody(req);
        const result = store.createSrReplacement(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/issue') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'release') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Petugas Gudang atau Admin yang dapat mengeluarkan label pengganti.' });
        }
        const body = await readJsonBody(req);
        const result = store.issueSrReplacement(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/receive') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'sample') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Bagian Sample atau Admin yang dapat mengonfirmasi penerimaan label pengganti.' });
        }
        const body = await readJsonBody(req);
        const result = store.receiveSrReplacement(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/reject') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'sr', 'release') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Petugas Gudang atau Admin yang dapat menolak penggantian label.' });
        }
        const body = await readJsonBody(req);
        const result = store.rejectSrReplacement(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/warehouse/scan') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'scan', 'act') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin melakukan scan penerimaan gudang.' });
        }
        const body = await readJsonBody(req);
        const result = store.recordWarehouseScan(Object.assign({}, body, { officerName: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/warehouse/scan-clear') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'scan', 'act') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin mereset sesi scan penerimaan.' });
        }
        const body = await readJsonBody(req);
        const result = store.clearWarehouseScans(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/start') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'production', 'manage') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mengaktifkan order produksi massal.' });
        }
        const body = await readJsonBody(req);
        const result = store.startProductionOrder(Object.assign({}, body, {
          byUser: actorName,
          byRole: caller.role
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/status') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'production', 'manage') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mengubah status order produksi.' });
        }
        const body = await readJsonBody(req);
        const result = store.updateProductionStatus(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/targets') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'production', 'manage') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mengatur Target Baju & Rencana Packing Ekspor.' });
        }
        const body = await readJsonBody(req);
        const result = store.saveProductionTargets(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/output') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'line')
          || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Hanya Bagian Produksi, Marketing, atau Admin yang dapat mencatat output jahit/cutting.' });
        }
        const body = await readJsonBody(req);
        const result = store.recordProductionOutput(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/output/delete') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'line')
          || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin menghapus catatan output produksi.' });
        }
        const body = await readJsonBody(req);
        const result = store.deleteProductionOutput(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/carton') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'packing')
          || R.canPerformAction(snap.menu, caller.role, 'production', 'line')
          || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
          || R.canPerformAction(snap.menu, caller.role, 'qc', 'act')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Hanya Bagian Packing, Produksi, QC, Marketing, atau Admin yang dapat mencatat karton packing ekspor.' });
        }
        const body = await readJsonBody(req);
        const result = store.recordExportCarton(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/carton/status') {
        const body = await readJsonBody(req);
        const snap = store.getStateSnapshot();
        const isManage = R.canPerformAction(snap.menu, caller.role, 'production', 'manage') || caller.role === 'admin';
        const isQc = R.canPerformAction(snap.menu, caller.role, 'qc', 'act');
        if (body.status === 'Siap Ekspor' && !isManage) {
          return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang menetapkan karton menjadi Siap Ekspor.' });
        }
        if (!isQc && !isManage) {
          return sendJson(res, 403, { ok: false, error: 'Hanya Petugas QC, Marketing, atau Admin yang dapat memverifikasi status karton ekspor.' });
        }
        const result = store.updateExportCartonStatus(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/carton/delete') {
        const snap = store.getStateSnapshot();
        const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'packing')
          || R.canPerformAction(snap.menu, caller.role, 'production', 'line')
          || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
          || caller.role === 'admin';
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin menghapus data karton ekspor.' });
        }
        const body = await readJsonBody(req);
        const result = store.deleteExportCarton(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/issue') {
        const body = await readJsonBody(req);
        const snap = store.getStateSnapshot();
        const iType = body.issueType || 'BULK_ISSUE';
        const isBulk = iType === 'BULK_ISSUE';
        const okRole = isBulk
          ? (R.canPerformAction(snap.menu, caller.role, 'production', 'issue') || R.canPerformAction(snap.menu, caller.role, 'production', 'manage') || caller.role === 'admin')
          : (R.canPerformAction(snap.menu, caller.role, 'production', 'line') || R.canPerformAction(snap.menu, caller.role, 'production', 'packing') || R.canPerformAction(snap.menu, caller.role, 'production', 'issue') || R.canPerformAction(snap.menu, caller.role, 'production', 'manage') || caller.role === 'admin');
        if (!okRole) {
          return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin mencatat transaksi label produksi ini.' });
        }
        const result = store.recordLabelIssuance(Object.assign({}, body, { byUser: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/qc/scan') {
        const snap = store.getStateSnapshot();
        if (!R.canPerformAction(snap.menu, caller.role, 'qc', 'act') && caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Peran Anda hanya memiliki izin Lihat Saja pada Monitoring QC.' });
        }
        const body = await readJsonBody(req);
        const result = store.recordQcScan(Object.assign({}, body, { operatorName: actorName }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/reset') {
        if (caller.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Hanya Administrator yang memiliki izin mengosongkan data transaksi.' });
        }
        store.resetToDemo();
        const snap = store.getStateSnapshot(sessionToken, deviceToken);
        return sendJson(res, 200, { ok: true, state: snap });
      }

      return sendJson(res, 404, { ok: false, error: 'Endpoint API tidak ditemukan: ' + urlPath });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err.message || 'Kesalahan internal server' });
    }
  }

  return {
    handleApi: handleApi,
    store: store
  };
}

module.exports = { createApiHandler: createApiHandler };

