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

  async function handleApi(req, res, urlPath) {
    const sessionToken = req.headers['x-session-token'] || '';
    const deviceToken = req.headers['x-device-token'] || '';

    try {
      if (req.method === 'GET' && urlPath === '/api/events') {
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
        store.logoutSession(sessionToken || body.sessionToken, body.userName);
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && urlPath === '/api/state/sync') {
        const body = await readJsonBody(req);
        store.syncFromClient(body, sessionToken);
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && urlPath === '/api/po/upload') {
        const body = await readJsonBody(req);
        const result = store.processPoUpload(body);
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && urlPath === '/api/packing-list/upload') {
        const body = await readJsonBody(req);
        const result = store.processPackingListUpload(body);
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && urlPath === '/api/scan/evidence') {
        const body = await readJsonBody(req);
        const result = store.saveEvidencePhoto(body);
        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/shipment') {
        const body = await readJsonBody(req);
        const result = store.saveSrShipment(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/ref-doc') {
        const body = await readJsonBody(req);
        const result = store.saveSrRefDoc(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/buyer-feedback') {
        const body = await readJsonBody(req);
        const result = store.saveSrBuyerFeedback(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/doc-delete') {
        const body = await readJsonBody(req);
        const result = store.deleteSrDoc(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/piece-check') {
        const body = await readJsonBody(req);
        const result = store.saveSrPieceCheck(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/piece-reset') {
        const body = await readJsonBody(req);
        const result = store.clearSrPieceChecks(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/final-pass') {
        const body = await readJsonBody(req);
        const result = store.completeSrFinalCheck(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/create') {
        const body = await readJsonBody(req);
        const result = store.createSrReplacement(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/issue') {
        const body = await readJsonBody(req);
        const result = store.issueSrReplacement(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/receive') {
        const body = await readJsonBody(req);
        const result = store.receiveSrReplacement(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/sr/replacement/reject') {
        const body = await readJsonBody(req);
        const result = store.rejectSrReplacement(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/warehouse/scan') {
        const body = await readJsonBody(req);
        const result = store.recordWarehouseScan(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/warehouse/scan-clear') {
        const body = await readJsonBody(req);
        const result = store.clearWarehouseScans(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/start') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        const result = store.startProductionOrder(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'Marketing',
          byRole: (caller && caller.role) || body.byRole || ''
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/status') {
        const body = await readJsonBody(req);
        if (sessionToken) {
          const caller = store.getSessionUser(sessionToken);
          const snap = store.getStateSnapshot();
          if (caller && !R.canPerformAction(snap.menu, caller.role, 'production', 'manage') && caller.role !== 'admin') {
            return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mengubah status order produksi.' });
          }
        }
        const result = store.updateProductionStatus(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/targets') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        if (caller) {
          const snap = store.getStateSnapshot();
          if (!R.canPerformAction(snap.menu, caller.role, 'production', 'manage') && caller.role !== 'admin') {
            return sendJson(res, 403, { ok: false, error: 'Hanya Marketing atau Admin yang berwenang mengatur Target Baju & Rencana Packing Ekspor.' });
          }
        }
        const result = store.saveProductionTargets(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'Marketing'
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/output') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        if (caller) {
          const snap = store.getStateSnapshot();
          const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'line')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
            || caller.role === 'admin';
          if (!okRole) {
            return sendJson(res, 403, { ok: false, error: 'Hanya Bagian Produksi, Marketing, atau Admin yang dapat mencatat output jahit/cutting.' });
          }
        }
        const result = store.recordProductionOutput(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'Produksi'
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/output/delete') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        if (caller) {
          const snap = store.getStateSnapshot();
          const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'line')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
            || caller.role === 'admin';
          if (!okRole) {
            return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin menghapus catatan output produksi.' });
          }
        }
        const result = store.deleteProductionOutput(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'Produksi'
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/carton') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        if (caller) {
          const snap = store.getStateSnapshot();
          const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'packing')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'line')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
            || R.canPerformAction(snap.menu, caller.role, 'qc', 'act')
            || caller.role === 'admin';
          if (!okRole) {
            return sendJson(res, 403, { ok: false, error: 'Hanya Bagian Packing, Produksi, QC, Marketing, atau Admin yang dapat mencatat karton packing ekspor.' });
          }
        }
        const result = store.recordExportCarton(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'Packing'
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/carton/status') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        if (caller) {
          const snap = store.getStateSnapshot();
          const okRole = R.canPerformAction(snap.menu, caller.role, 'qc', 'act')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
            || caller.role === 'admin';
          if (!okRole) {
            return sendJson(res, 403, { ok: false, error: 'Hanya Petugas QC, Marketing, atau Admin yang dapat memverifikasi status karton ekspor.' });
          }
        }
        const result = store.updateExportCartonStatus(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'QC'
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/carton/delete') {
        const body = await readJsonBody(req);
        const caller = sessionToken ? store.getSessionUser(sessionToken) : null;
        if (caller) {
          const snap = store.getStateSnapshot();
          const okRole = R.canPerformAction(snap.menu, caller.role, 'production', 'packing')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'line')
            || R.canPerformAction(snap.menu, caller.role, 'production', 'manage')
            || caller.role === 'admin';
          if (!okRole) {
            return sendJson(res, 403, { ok: false, error: 'Anda tidak memiliki izin menghapus data karton ekspor.' });
          }
        }
        const result = store.deleteExportCarton(Object.assign({}, body, {
          byUser: body.byUser || (caller && caller.name) || 'Packing'
        }));
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/production/issue') {
        const body = await readJsonBody(req);
        const result = store.recordLabelIssuance(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/qc/scan') {
        const body = await readJsonBody(req);
        if (sessionToken) {
          const caller = store.getSessionUser(sessionToken);
          const snap = store.getStateSnapshot();
          if (caller && !R.canPerformAction(snap.menu, caller.role, 'qc', 'act')) {
            return sendJson(res, 403, { ok: false, error: 'Peran Anda hanya memiliki izin Lihat Saja pada Monitoring QC.' });
          }
        }
        const result = store.recordQcScan(body);
        return sendJson(res, result.ok ? 200 : 400, result);
      }

      if (req.method === 'POST' && urlPath === '/api/reset') {
        if (sessionToken) {
          const caller = store.getSessionUser(sessionToken);
          if (!caller || caller.role !== 'admin') {
            return sendJson(res, 403, { ok: false, error: 'Hanya Administrator yang memiliki izin mengosongkan data transaksi.' });
          }
        }
        store.resetToDemo();
        const snap = store.getStateSnapshot('', deviceToken);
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

