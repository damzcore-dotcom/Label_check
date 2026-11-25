/*
 * Router REST API Backend LabelCheck.
 * Melayani request /api/* dari frontend PWA dan menghubungkannya ke SQLite & Parser Excel/PDF.
 */
'use strict';

const { createDbInstance } = require('./db.js');

function createApiHandler(customDbPath) {
  const store = createDbInstance(customDbPath);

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

