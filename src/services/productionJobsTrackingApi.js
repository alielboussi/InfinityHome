import { firebaseGetAccessToken } from '../utils/firebaseAuthApi';
import { apiUrl, withApiHeaders } from '../utils/apiUrl';
import { mergeProductionJobsTrackingClient } from '../utils/buildProductionJobsTrackingClient';
import { fetchUpholsteryProductionJobs } from './warehouseProductionApi';
import {
  fetchCarpentryProductionJobs,
  fetchPaintingProductionJobs,
  fetchProductionQuoteOrdersForRoute,
} from './carpentryCatalogApi';

function isUnknownOpError(message) {
  const msg = String(message || '').toLowerCase();
  return msg.includes('unknown op') || msg.includes('unknown action');
}

async function fetchProductionJobsTrackingFallback({ department, limit } = {}) {
  const cap = Math.min(500, Math.max(1, Number(limit) || 300));
  const [upholstery, carpentryPayload, paintingPayload, aluminumQuotes] = await Promise.all([
    fetchUpholsteryProductionJobs({ activeOnly: false }).catch(() => []),
    fetchCarpentryProductionJobs({ activeOnly: false, limit: cap }).catch(() => ({ jobs: [] })),
    fetchPaintingProductionJobs({ activeOnly: false, limit: cap }).catch(() => ({ jobs: [] })),
    fetchProductionQuoteOrdersForRoute('aluminum').catch(() => []),
  ]);
  const carpentry = carpentryPayload?.jobs || [];
  const painting = paintingPayload?.jobs || [];
  const payload = mergeProductionJobsTrackingClient({
    upholstery,
    carpentry,
    painting,
    aluminum: aluminumQuotes,
    department,
  });
  return {
    ...payload,
    jobs: payload.jobs.slice(0, cap),
    fallback: true,
  };
}

export async function fetchProductionJobsTracking({ department, track_kind, limit } = {}) {
  const token = await firebaseGetAccessToken();
  if (!token) throw new Error('Authentication required');
  const response = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers: withApiHeaders({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      op: 'production-jobs-tracking-list',
      department: department || undefined,
      track_kind: track_kind || undefined,
      limit: limit || undefined,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    const errMsg = payload?.error || `Request failed (${response.status})`;
    if (isUnknownOpError(errMsg)) {
      return fetchProductionJobsTrackingFallback({ department, limit });
    }
    throw new Error(errMsg);
  }
  return payload;
}

export async function approveProductionFloor1Credit({ quoteId, jobId, department } = {}) {
  const token = await firebaseGetAccessToken();
  if (!token) throw new Error('Authentication required');
  const response = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers: withApiHeaders({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      op: 'production-floor1-approve',
      quote_id: quoteId || undefined,
      job_id: jobId || undefined,
      department: department || undefined,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || `Request failed (${response.status})`);
  }
  return payload;
}
