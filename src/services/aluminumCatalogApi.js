import { apiUrl, withApiHeaders } from '../utils/apiUrl';
import { firebaseGetAccessToken } from '../utils/firebaseAuthApi';
import { buildAluminumCatalogPayload } from '../utils/aluminumCatalogView';
import { saveAluminumProductSelection } from '../utils/aluminumCatalogMutations';
import {
  fetchSharedProductionPortalSnapshot,
  invalidateProductionPortalSnapshotCache,
} from '../utils/loadProductionPortalCatalogInputs';
import { canManageCatalog, getCurrentUser } from '../accessControl';
import db from '../dataClient';

const CANONICAL = (process.env.REACT_APP_CANONICAL_ORIGIN || 'https://www.infinity-home.online').replace(/\/+$/, '');

function uniqueUrls(urls) {
  return [...new Set((urls || []).filter(Boolean))];
}

async function staffAuthHeaders() {
  const token = await firebaseGetAccessToken(false);
  if (!token) throw new Error('Sign in required to load Aluminum catalog');
  return withApiHeaders({
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
  });
}

async function parseResponse(resp) {
  const raw = await resp.text().catch(() => '');
  if (!raw) return { payload: {}, raw: '' };
  try {
    return { payload: JSON.parse(raw), raw };
  } catch {
    return { payload: {}, raw };
  }
}

function shouldFallbackFromAdminError(message, status) {
  const msg = String(message || '').toLowerCase();
  if (status === 404) return true;
  return (
    msg.includes('unknown adminaction')
    || msg.includes('unknown op')
    || msg.includes('network error')
    || msg.includes('failed to fetch')
  );
}

export async function fetchAluminumCatalog({ forceFresh = false } = {}) {
  const snap = await fetchSharedProductionPortalSnapshot({ forceFresh });
  return buildAluminumCatalogPayload(snap.assemblies, snap.portalInputs);
}

async function postAluminumCatalogDirect(body) {
  const user = getCurrentUser();
  if (!canManageCatalog(user)) throw new Error('Catalog admin access required');
  const op = String(body?.op || '').trim().toLowerCase();
  if (op === 'save-product') {
    await saveAluminumProductSelection(db, body.assembly_id || body.assemblyId, body.selected !== false);
    return { ok: true };
  }
  if (op === 'list') {
    return fetchAluminumCatalog({ forceFresh: true });
  }
  throw new Error(`Unknown op: ${op || '(missing)'}`);
}

export async function postAluminumCatalog(body) {
  invalidateProductionPortalSnapshotCache();
  let headers;
  try {
    headers = {
      'Content-Type': 'application/json',
      ...(await staffAuthHeaders()),
    };
  } catch {
    return postAluminumCatalogDirect(body);
  }

  const urls = uniqueUrls([
    apiUrl('/api/admin?adminAction=aluminum-catalog'),
    `${CANONICAL}/api/admin?adminAction=aluminum-catalog`,
  ]);

  let lastErr = 'Save failed';
  for (const url of urls) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const { payload, raw } = await parseResponse(resp);
      if (resp.ok && payload?.ok !== false) return payload;
      lastErr = payload?.error || raw || `Save failed (${resp.status})`;
      if (!shouldFallbackFromAdminError(lastErr, resp.status)) {
        throw new Error(lastErr);
      }
    } catch (netErr) {
      lastErr = netErr?.message || 'Network error';
      if (!shouldFallbackFromAdminError(lastErr, 0)) throw netErr;
    }
  }

  try {
    return await postAluminumCatalogDirect(body);
  } catch (directErr) {
    throw new Error(directErr?.message || lastErr || 'aluminum-catalog failed');
  }
}
