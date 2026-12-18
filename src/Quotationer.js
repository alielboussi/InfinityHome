import React from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import db from './dataClient';
import { fromPublic } from './dbSchema';
import { openOrCreateQuotationPdf } from './QuotationerPdfService';
import generateQuotePdf from './quotespdf';
import { FaTrashAlt } from 'react-icons/fa';
import { cacheGet, cacheSet, cacheClear } from './utils/staleCache';
import {
  isPathAllowed,
  canDeleteQuotationData,
  canEditQuotation,
  isQuotationConverted,
  isQuotationerOnlyExperience,
  getUserDisplayName,
  isHassanAwadUser,
  canManageCatalog,
  isHassanQuotationerPreviewSessionActive,
  HASSAN_QUOTATIONER_PREVIEW_QUERY,
  HASSAN_QUOTATIONER_PREVIEW_VALUE,
  HASSAN_AWAD,
} from './accessControl';
import {
  fetchQuoteProductionRouting,
  fetchQuoteProductionRoutingsMap,
  saveQuoteProductionRoute,
  suggestAluminumAccessories,
  uploadQuoteLineReferenceImageViaApi,
} from './services/quoteProductionApi';
import { executeSendQuoteOrder } from './services/sendQuoteOrderFlow';
import { isValidProductionRoute, pickQuoteProductionRouteForSend } from './services/quoteProductionApi';
import { isQuoteCustomerOrder } from './utils/quoteCustomerOrder';
import { assertZambiaNationalPhone } from './utils/zambiaPhoneDigits';
import {
  buildHassanCustomerQuoteRoutingMetadata,
  readQuoteItemFloor2AssemblyId,
  inferShowroomWorkshopRoute,
  isQuoteShowroomOrderFromRouting,
} from './utils/quoteShowroomOrder';
import { floor2StockAsFlatGroups } from './utils/warehouseFloor2StockGroups';
import { fetchCarpentryCatalog, fetchCarpentryFloorRuns } from './services/carpentryCatalogApi';
import { readWarehouseFloor2WipImageUrl } from './utils/warehouseFloor2WipImage';
import LaybyDashboardStats from './LaybyDashboardStats';
import { logUserActivity } from './utils/userActivityLog';
import { notifyLaybyWhatsApp } from './services/whatsappNotify';
import { enrichQuotationListTotals } from './services/quotationListTotals';
import {
  filterHassanQuoteUnits,
  hassanQuoteUnitDisplayLabel,
  missingHassanQuoteUnitSpecs,
} from './utils/hassanQuoteUnits';
import { apiUrl, withApiHeaders } from './utils/apiUrl';
import { resolveFirebaseStorageImageForDisplay } from './utils/storageImageUrl';
import {
  applyQuotationTotalsFromItems,
  computeQuotationDisplayTotal,
  computeQuotationTotals,
  normalizeQuotationItemRow,
  resolveQuoteLineQuantity,
  quotationHasOutstandingDue,
  resolveQuoteCustomerForSelect,
  sortQuotationRows,
  sumPaymentRows,
} from './utils/quotationDisplay';
import {
  ALUMINUM_ACCESSORY_GROUPS,
  ALUMINUM_THICKNESS_MM_OPTIONS,
  applyQuoteDimensionSetsToLineFields,
  normalizeQuoteItemAccessories,
  readQuoteDimensionSets,
} from './utils/quoteProductionItemFields';
import QuoteLineDimensionSets from './components/QuoteLineDimensionSets';
import QuoteLineAccessorySubcategoryFields from './components/QuoteLineAccessorySubcategoryFields';
import { resolveLineAccessorySubcategories } from './utils/warehouseAccessoryCatalog';
import QuoteRowActionsDropdown from './components/QuoteRowActionsDropdown';

function htmlToPlainPreview(html) {
  if (!html) return '';
  if (typeof document === 'undefined') return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const el = document.createElement('div');
  el.innerHTML = html;
  return (el.textContent || el.innerText || '').replace(/\s+/g, ' ').trim();
}

function htmlToEditableText(html) {
  if (!html) return '';
  const raw = String(html);
  if (!/[<>]/.test(raw)) return raw;
  const withBreaks = raw
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*\/\s*p\s*>/gi, '\n')
    .replace(/<\s*p[^>]*>/gi, '');
  if (typeof document === 'undefined') return withBreaks.replace(/<[^>]+>/g, '');
  const el = document.createElement('div');
  el.innerHTML = withBreaks;
  return el.textContent || el.innerText || '';
}

const ENT_BTN_PRIMARY = 'stock-periods-btn stock-periods-btn-primary';
const ENT_BTN_SECONDARY = 'stock-periods-btn stock-periods-btn-secondary';
const QUOTATION_LIST_CACHE_KEY = 'quotationer:list:v6';
const QUOTATION_LIST_CUSTOMER_MAP_CACHE_KEY = 'quotationer:list:customer-map:v2';
const QUOTE_CUSTOMER_CATALOG_CACHE_KEY = 'quotationer:quote-customers:v1';
const QUOTE_PRODUCT_CATALOG_CACHE_KEY = 'quotationer:quote-products:v1';
const QUOTE_UNIT_CATALOG_CACHE_KEY = 'quotationer:quote-units:v1';
const QUOTATION_CACHE_TTL_MS = 10 * 60 * 1000;
const CANONICAL_APP_ORIGIN = (process.env.REACT_APP_CANONICAL_ORIGIN || 'https://www.infinity-home.online').replace(/\/+$/, '');

function QuoteLineImageThumb({ url, onRemove }) {
  const [src, setSrc] = React.useState('');
  React.useEffect(() => {
    let cancelled = false;
    setSrc('');
    resolveFirebaseStorageImageForDisplay(url).then((resolved) => {
      if (!cancelled) setSrc(resolved || url);
    });
    return () => { cancelled = true; };
  }, [url]);
  if (!src) {
    return (
      <span
        style={{ width: 56, height: 56, display: 'inline-block', background: '#f0f0f0', borderRadius: 6 }}
        aria-hidden
      />
    );
  }
  return (
    <span className="quotes-line-image-thumb">
      <img
        src={src}
        alt=""
        style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 6, display: 'block' }}
      />
      {typeof onRemove === 'function' ? (
        <button
          type="button"
          className="quotes-line-image-thumb__remove"
          aria-label="Remove photo"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onRemove(url);
          }}
        >
          ×
        </button>
      ) : null}
    </span>
  );
}

function quoteLineImageList(item) {
  const urls = [];
  const push = (val) => {
    const url = String(val || '').trim();
    if (url && !urls.includes(url)) urls.push(url);
  };
  if (Array.isArray(item?.line_image_urls)) item.line_image_urls.forEach(push);
  push(item?.line_image_url);
  return urls;
}

async function uploadQuoteProductionDrawing(quoteId, file) {
  const safeName = String(file.name || 'drawing.jpg').replace(/[^\w.-]+/g, '_');
  const path = `production-drawings/${quoteId}/${Date.now()}-${safeName}`;
  const { error: upErr } = await db.storage.from('Quotations').upload(path, file, {
    upsert: true,
    contentType: file.type || 'image/jpeg',
  });
  if (upErr) throw new Error(upErr.message || 'Drawing upload failed');
  const { data: pub } = db.storage.from('Quotations').getPublicUrl(path);
  return pub?.publicUrl || null;
}

const defaultQuote = { customer_id: null, discount: 0, vat_apply: false, vat_inclusive: false, vat_rate: 0.16, currency: 'K' };
const titleCaseWords = (text) => String(text || '')
  .split(/\s+/)
  .filter(Boolean)
  .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
  .join(' ');
const canonicalName = (text) => String(text || '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const normalizePhone = (val) => {
  const s = String(val || '').trim();
  if (!s) return '';
  const digits = s.replace(/[^\d+]/g, '');
  return digits.replace(/^(?:\+)?(\d.*)$/,'+$1');
};

function normalizeUnitAbbreviation(abbreviation, unitName = '') {
  const rawAbbr = String(abbreviation || '').trim();
  const rawName = String(unitName || '').trim();
  const repaired = rawAbbr
    .replace(/Â²/g, '²')
    .replace(/â²/gi, '²')
    .replace(/\s+/g, ' ')
    .trim();

  if (/^m\s*²$/i.test(repaired)) return 'm²';

  const compactAbbr = repaired.toLowerCase().replace(/[\s._-]+/g, '').replace(/\^/g, '');
  if (compactAbbr === 'm2' || compactAbbr === 'ma2' || compactAbbr === 'sqm' || compactAbbr === 'sqmeter' || compactAbbr === 'sqmeters') {
    return 'm²';
  }

  const compactName = rawName.toLowerCase().replace(/[^a-z]/g, '');
  if (
    compactName.includes('metersquared') ||
    compactName.includes('metresquared') ||
    compactName.includes('meteresquared') ||
    compactName.includes('squaremeter') ||
    compactName.includes('squaremetre')
  ) {
    return 'm²';
  }

  return repaired || rawName;
}

const readLocalUser = () => {
  try {
    const raw = localStorage.getItem('user');
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && (parsed.id || parsed.email)) return parsed;
  } catch {}
  return null;
};

async function fetchQuotationRead(action, params = {}) {
  let headers = undefined;
  try {
    const { data } = await db.auth.getSession();
    const token = data?.session?.access_token;
    if (token) headers = { Authorization: `Bearer ${token}` };
  } catch {}

  const relQuotationRead = `/api/quotation-read?${new URLSearchParams({ action, ...params }).toString()}`;
  const relAdminRead = `/api/admin?${new URLSearchParams({ adminAction: 'quotation-read', action, ...params }).toString()}`;
  const canonicalQuotationRead = `${CANONICAL_APP_ORIGIN}/api/quotation-read?${new URLSearchParams({ action, ...params }).toString()}`;

  const attempts = [
    apiUrl(relQuotationRead),
    apiUrl(relAdminRead),
    canonicalQuotationRead,
  ];

  let lastError = null;
  for (const url of attempts) {
    const resp = await fetch(url, headers ? { headers: withApiHeaders(headers) } : undefined);
    const payload = await resp.json().catch(() => ({}));
    if (resp.ok && payload?.ok) {
      return payload.rows || [];
    }
    lastError = payload?.error || `quotation-read failed (${resp.status})`;
  }
  throw new Error(lastError || 'quotation-read failed');
}

async function fetchQuotationDetail(quoteId) {
  let headers = undefined;
  try {
    const { data } = await db.auth.getSession();
    const token = data?.session?.access_token;
    if (token) headers = { Authorization: `Bearer ${token}` };
  } catch {}

  const params = new URLSearchParams({ action: 'get-quote', id: quoteId });
  const relQuotationRead = `/api/quotation-read?${params.toString()}`;
  const relAdminRead = `/api/admin?${new URLSearchParams({ adminAction: 'quotation-read', action: 'get-quote', id: quoteId }).toString()}`;
  const canonicalQuotationRead = `${CANONICAL_APP_ORIGIN}/api/quotation-read?${params.toString()}`;

  const attempts = [apiUrl(relQuotationRead), apiUrl(relAdminRead), canonicalQuotationRead];
  let lastError = null;
  for (const url of attempts) {
    const resp = await fetch(url, headers ? { headers: withApiHeaders(headers) } : undefined);
    const payload = await resp.json().catch(() => ({}));
    if (resp.ok && payload?.ok && payload?.quote) {
      return { quote: payload.quote, items: payload.items || [] };
    }
    lastError = payload?.error || `quotation-read failed (${resp.status})`;
  }
  throw new Error(lastError || 'quotation-read failed');
}

async function fallbackGetQuote(quoteId) {
  const [{ data: quote, error: quoteErr }, { data: items, error: itemsErr }] = await Promise.all([
    db.from('quotations').select('*').eq('id', quoteId).maybeSingle(),
    db.from('quotation_items').select('*').eq('quotation_id', quoteId).order('sort_order'),
  ]);
  if (quoteErr) throw quoteErr;
  if (itemsErr) throw itemsErr;
  return { quote, items: items || [] };
}

async function fetchQuotationWrite(action, payload = {}) {
  let authHeaders = {};
  try {
    const { data } = await db.auth.getSession();
    const token = data?.session?.access_token;
    if (token) authHeaders = { Authorization: `Bearer ${token}` };
  } catch {}
  const bypass = String(process.env.REACT_APP_VERCEL_BYPASS || '').trim();
  if (bypass) authHeaders['x-vercel-protection-bypass'] = bypass;

  const attempts = [
    apiUrl('/api/quotation-save'),
    apiUrl('/api/admin?adminAction=quotation-save'),
    `${CANONICAL_APP_ORIGIN}/api/quotation-save`,
  ];

  let lastError = null;
  for (const url of attempts) {
    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: withApiHeaders({
          'Content-Type': 'application/json',
          ...authHeaders,
        }),
        body: JSON.stringify({
          ...(action ? { action } : {}),
          ...payload,
        }),
      });
      const out = await resp.json().catch(() => ({}));
      if (resp.ok && out?.ok) return out;
      lastError = out?.error || `quotation-write failed (${resp.status})`;
    } catch (error) {
      lastError = error?.message || String(error);
    }
  }

  throw new Error(lastError || 'quotation-write failed');
}

async function fallbackListQuotes(limit = 200) {
  const { data, error } = await db
    .from('quotations')
    .select('id, quote_number, customer_id, created_at, updated_at, total, subtotal, status, currency, discount, vat_apply, vat_rate, sale_id, layby_id')
    .limit(Math.min(limit * 3, 1500));
  if (error) throw error;
  return sortQuotationRows(data || []).slice(0, limit);
}

async function fallbackListProducts(query = '', limit = 200) {
  const s = String(query || '').trim().toLowerCase();
  const { data, error } = await db
    .from('quotation_products')
    .select('id, name, price, unit_id, description, active, image_url, qr_code_url, created_at, updated_at')
    .limit(Math.min(limit * 3, 1500));
  if (error) throw error;
  let rows = [...(data || [])].sort((a, b) => {
    const createdCmp = String(b.created_at || '').localeCompare(String(a.created_at || ''));
    if (createdCmp !== 0) return createdCmp;
    return String(a.name || '').localeCompare(String(b.name || ''), undefined, { sensitivity: 'base' });
  });
  if (s) {
    rows = rows.filter((row) =>
      String(row.name || '').toLowerCase().includes(s)
      || String(row.description || '').toLowerCase().includes(s));
  }
  return rows.slice(0, limit);
}

function isActiveQuoteProduct(product) {
  return product?.active !== false;
}

function invalidateQuoteProductCatalogCache() {
  try { cacheClear(QUOTE_PRODUCT_CATALOG_CACHE_KEY); } catch {}
}

async function fallbackListUnits() {
  const { data, error } = await db.from('quotation_units').select('*').order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function loadHassanQuoteUnitCatalog() {
  const listUnits = async () => {
    try {
      return await fetchQuotationRead('list-units');
    } catch {
      return fallbackListUnits();
    }
  };
  let rows = await listUnits();
  const missing = missingHassanQuoteUnitSpecs(rows || []);
  for (const spec of missing) {
    try {
      await fetchQuotationWrite('create-unit', { name: spec.name, abbreviation: spec.abbreviation });
    } catch (err) {
      console.warn('[quotationer] ensure quote unit failed:', spec.name, err?.message || err);
    }
  }
  if (missing.length) rows = await listUnits();
  return filterHassanQuoteUnits(rows || []);
}

async function fallbackListCustomers() {
  const { data, error } = await db
    .from('quote_customers')
    .select('id, name, currency, phone, address, city, country, tpin, created_at')
    .order('name', { ascending: true });
  if (error) throw error;
  return data || [];
}

async function buildQuotationCustomerMap(rows = []) {
  const ids = Array.from(new Set((rows || []).map(q => q?.customer_id).filter(Boolean).map(v => String(v))));
  if (!ids.length) return {};

  const map = {};

  // Prefer names already resolved by the server quotation-read endpoint.
  (rows || []).forEach((q) => {
    const id = q?.customer_id ? String(q.customer_id) : '';
    const name = titleCaseWords(q?.customer_name || q?.customer || '');
    if (id && name) map[id] = name;
  });

  if (ids.every((id) => Boolean(map[id]))) return map;

  const applyRows = (list) => {
    (list || []).forEach((c) => {
      if (!c || !c.id || !c.name) return;
      map[String(c.id)] = titleCaseWords(c.name);
    });
  };

  try {
    const { data: qc } = await db.from('quote_customers').select('id, name').in('id', ids);
    applyRows(qc);
  } catch {}

  const missing = ids.filter((id) => !map[id]);
  if (!missing.length) return map;

  try {
    const { data: cust } = await db.from('customers').select('id, name').in('id', missing);
    applyRows(cust);
  } catch {}

  // Mixed legacy datasets can store customer_id with different id formats.
  // For unresolved ids, do per-id lookups against both tables to avoid one bad id breaking the whole batch.
  const stillMissing = ids.filter((id) => !map[id]);
  for (const id of stillMissing) {
    try {
      const { data: qcOne } = await db.from('quote_customers').select('id, name').eq('id', id).maybeSingle();
      if (qcOne?.name) {
        map[String(qcOne.id)] = titleCaseWords(qcOne.name);
        continue;
      }
    } catch {}
    try {
      const { data: cOne } = await db.from('customers').select('id, name').eq('id', id).maybeSingle();
      if (cOne?.name) {
        map[String(cOne.id)] = titleCaseWords(cOne.name);
      }
    } catch {}
  }

  return map;
}

function useIpadProLayout() {
  const [isIpadPro, setIsIpadPro] = React.useState(false);
  React.useEffect(() => {
    const detect = () => {
      if (typeof window === 'undefined') return false;
      const platform = navigator.platform || '';
      const ua = navigator.userAgent || navigator.vendor || '';
      const touchPoints = navigator.maxTouchPoints || 0;
      const isIpadLike = /iPad/.test(ua) || (platform === 'MacIntel' && touchPoints > 2);
      const width = Math.min(window.screen.width, window.screen.height);
      const height = Math.max(window.screen.width, window.screen.height);
      const matchesPro12 = width === 1024 && height === 1366;
      return isIpadLike && matchesPro12;
    };
    const update = () => setIsIpadPro(detect());
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return isIpadPro;
}

export default function Quotationer() {
  const navigate = useNavigate();
  const location = useLocation();
  const [userId, setUserId] = React.useState('');
  const [view, setView] = React.useState('home');
  const [editQuoteId, setEditQuoteId] = React.useState('');
  const [listRefreshTick, setListRefreshTick] = React.useState(0);
  const [checking, setChecking] = React.useState(true);
  const [allowed, setAllowed] = React.useState(false);
  const [error, setError] = React.useState('');

  const evaluateSession = React.useCallback((localUser) => {
    if (!localUser?.id) {
      setAllowed(false);
      setUserId('');
      setError('You must log in to access quotations.');
      setChecking(false);
      navigate('/login');
      return;
    }
    setUserId(localUser.id);
    if (isPathAllowed(localUser, '/quotationer')) {
      setAllowed(true);
      setError('');
    } else {
      setAllowed(false);
      setError('Your account is not authorized for Quotationer access.');
      navigate('/login');
    }
    setChecking(false);
  }, [navigate]);

  React.useEffect(() => {
    evaluateSession(readLocalUser());
  }, [evaluateSession, location.key]);

  const localUserForRedirect = readLocalUser();
  const quotationerOnlyRedirect = isQuotationerOnlyExperience(
    localUserForRedirect,
    '/quotationer',
    location.search,
  );

  // Respond to query params for deep links: ?quoteId=.. or ?view=list
  React.useEffect(() => {
    const params = new URLSearchParams(location.search || '');
    const quoteParam = params.get('quoteId') || params.get('id');
    const viewParam = params.get('view');
    if (quotationerOnlyRedirect && (quoteParam || viewParam === 'create')) {
      const q = quoteParam ? `?quoteId=${encodeURIComponent(quoteParam)}` : '';
      navigate(`/orders/create${q}`, { replace: true });
      return;
    }
    if (quoteParam) {
      setEditQuoteId(quoteParam);
      setView('create');
      return;
    }
    if (viewParam) {
      const allowedViews = new Set(['home', 'list', 'customers', 'products', 'create']);
      const v = allowedViews.has(viewParam) ? viewParam : 'home';
      setView(v);
      if (v !== 'create') setEditQuoteId('');
    }
  }, [location.search, navigate, quotationerOnlyRedirect]);

  const setViewAndUrl = React.useCallback((nextView, opts = {}) => {
    const params = new URLSearchParams();
    const cur = new URLSearchParams(location.search || '');
    if (
      cur.get(HASSAN_QUOTATIONER_PREVIEW_QUERY) === HASSAN_QUOTATIONER_PREVIEW_VALUE
      || isHassanQuotationerPreviewSessionActive()
    ) {
      params.set(HASSAN_QUOTATIONER_PREVIEW_QUERY, HASSAN_QUOTATIONER_PREVIEW_VALUE);
    }
    if (nextView === 'create' && opts.quoteId) params.set('quoteId', opts.quoteId);
    else if (nextView && nextView !== 'home') params.set('view', nextView);
    navigate({ pathname: '/quotationer', search: params.toString() ? `?${params.toString()}` : '' }, { replace: true });
    setView(nextView || 'home');
    setEditQuoteId(nextView === 'create' ? (opts.quoteId || '') : '');
  }, [navigate, location.search]);

  const goHome = React.useCallback(() => setViewAndUrl('home'), [setViewAndUrl]);

  const handleOpenQuote = React.useCallback((id) => {
    if (isQuotationerOnlyExperience(readLocalUser(), '/quotationer', location.search)) {
      const q = id ? `?quoteId=${encodeURIComponent(id)}` : '';
      navigate(`/orders/create${q}`);
      return;
    }
    setViewAndUrl('create', { quoteId: id || '' });
  }, [setViewAndUrl, navigate, location.search]);

  const handleSaved = React.useCallback(() => {
    setListRefreshTick(t => t + 1);
    setViewAndUrl('list');
  }, [setViewAndUrl]);

  const localUser = readLocalUser();
  const isQuotationerOnly = isQuotationerOnlyExperience(localUser, location.pathname, location.search);
  const homeLabel = isQuotationerOnly ? 'Dashboard' : 'Quotationer';

  if (checking) return <div className="quotationer-muted-loading">Checking access…</div>;
  if (!allowed) {
    return (
      <div className="quotationer-access-denied">
        <h3>Access Restricted</h3>
        <p>{error || 'You do not have permission to view this area.'}</p>
        <button
          type="button"
          className={ENT_BTN_PRIMARY}
          onClick={() => navigate('/login')}
        >
          Back to Login
        </button>
      </div>
    );
  }

  return (
    <div
      className={
        isQuotationerOnly && view === 'home'
          ? 'dashboard-container quotationer-dashboard-page'
          : 'quotes-page quotationer-subpage'
      }
    >
      {!(isQuotationerOnly && view === 'home') && (
        <div className="page-header-row quotationer-subpage-header">
          <h2 className="quotes-title products-title" style={{ margin: 0 }}>
            {view === 'home' ? homeLabel : 'Quotationer'}
          </h2>
        </div>
      )}

      {view === 'home' && (
        isQuotationerOnly ? (
          <QuotationerLaybyDashboard
            displayName={getUserDisplayName(localUser)}
            onNewQuote={() => handleOpenQuote('')}
            onList={() => setViewAndUrl('list')}
            onCustomers={() => setViewAndUrl('customers')}
            onProducts={() => setViewAndUrl('products')}
          />
        ) : (
          <QuotationerHome
            onNewQuote={() => handleOpenQuote('')}
            onList={() => setViewAndUrl('list')}
            onCustomers={() => setViewAndUrl('customers')}
            onProducts={() => setViewAndUrl('products')}
          />
        )
      )}
      {view === 'create' && (
        <QuotationCreateView
          key={`create-${editQuoteId || 'new'}`}
          quoteId={editQuoteId}
          onBackHome={goHome}
          onSaved={handleSaved}
        />
      )}
      {view === 'list' && (
        <QuotationListView
          key={`list-${listRefreshTick}`}
          onBackHome={goHome}
          onOpenQuote={handleOpenQuote}
          userId={userId}
          refreshKey={listRefreshTick}
        />
      )}
      {view === 'customers' && (
        <QuotesCustomersView
          onBackHome={goHome}
        />
      )}
      {view === 'products' && (
        <QuoteProductsView
          onBackHome={goHome}
        />
      )}
    </div>
  );
}

function QuotationerLaybyDashboard({ displayName, onNewQuote, onList, onCustomers, onProducts }) {
  return (
    <>
      <section className="dashboard-hero dashboard-hero-single quotationer-dashboard-intro">
        <div className="dashboard-hero-left">
          <div className="dashboard-hero-heading">
            <p className="quotationer-dashboard-tagline">Layby overview and quotation tools.</p>
          </div>
          <div className="dashboard-meta">
            <div className="meta-card">
              <span className="meta-label">Signed in</span>
              <span className="meta-value">{displayName || 'User'}</span>
            </div>
            <div className="meta-card">
              <span className="meta-label">Today</span>
              <span className="meta-value">{new Date().toLocaleDateString()}</span>
            </div>
          </div>
        </div>
      </section>
      <QuotationerHome
        onNewQuote={onNewQuote}
        onList={onList}
        onCustomers={onCustomers}
        onProducts={onProducts}
      />
      <LaybyDashboardStats active />
    </>
  );
}

function QuotationerHome({ onNewQuote, onList, onCustomers, onProducts }) {
  return (
    <div className="quotationer-home-grid">
      <div className="quotationer-home-card">
        <div className="quotationer-home-card-title">Quote Customers</div>
        <button type="button" className={`quotationer-home-card-btn ${ENT_BTN_PRIMARY}`} onClick={onCustomers}>Manage Customers</button>
      </div>
      <div className="quotationer-home-card">
        <div className="quotationer-home-card-title">Quote Products</div>
        <button type="button" className={`quotationer-home-card-btn ${ENT_BTN_PRIMARY}`} onClick={onProducts}>Manage Products</button>
      </div>
      <div className="quotationer-home-card">
        <div className="quotationer-home-card-title">Create Quote</div>
        <button type="button" className={`quotationer-home-card-btn ${ENT_BTN_PRIMARY}`} onClick={onNewQuote}>New order</button>
      </div>
      <div className="quotationer-home-card">
        <div className="quotationer-home-card-title">View Quotes</div>
        <button type="button" className={`quotationer-home-card-btn ${ENT_BTN_PRIMARY}`} onClick={onList}>View Quotes</button>
      </div>
    </div>
  );
}

function QuotationListView({ onBackHome, onOpenQuote, refreshKey, userId }) {
  const tableCellStyle = { border: '1px solid #c9d3df', padding: '8px 10px', verticalAlign: 'middle' };
  const [quotes, setQuotes] = React.useState([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState('');
  const [customerMap, setCustomerMap] = React.useState({});
  const [salePaidBySaleId, setSalePaidBySaleId] = React.useState(() => new Map());
  const [routingsMap, setRoutingsMap] = React.useState({});
  const [sendBusyId, setSendBusyId] = React.useState('');

  const localUser = React.useMemo(() => readLocalUser(), []);
  const canSendOrder = React.useMemo(
    () => isHassanAwadUser(localUser) || canManageCatalog(localUser),
    [localUser],
  );

  React.useEffect(() => {
    let cancelled = false;
    async function loadPaymentFlags() {
      const saleIds = Array.from(new Set(
        (quotes || []).map(q => q.sale_id).filter(Boolean).map(String)
      ));
      if (!saleIds.length) {
        if (!cancelled) setSalePaidBySaleId(new Map());
        return;
      }
      try {
        const { data: salesPays } = await fromPublic('sales_payments')
          .select('sale_id, amount, discount_amount')
          .in('sale_id', saleIds);
        const paidBySale = new Map();
        (salesPays || []).forEach((row) => {
          if (row?.sale_id == null) return;
          const key = String(row.sale_id);
          paidBySale.set(key, (paidBySale.get(key) || 0) + Number(row.amount || 0) + Number(row.discount_amount || 0));
        });
        if (!cancelled) setSalePaidBySaleId(paidBySale);
      } catch {
        if (!cancelled) setSalePaidBySaleId(new Map());
      }
    }
    loadPaymentFlags();
    return () => { cancelled = true; };
  }, [quotes]);

  const quoteIsEditable = React.useCallback((q) => {
    const paidAmount = q?.sale_id ? Number(salePaidBySaleId.get(String(q.sale_id)) || 0) : 0;
    const hasOutstandingDue = quotationHasOutstandingDue(q, paidAmount);
    const sentToProduction = Boolean(routingsMap[String(q?.id)]?.sent_to_production_at);
    return canEditQuotation(localUser, q, { hasOutstandingDue, sentToProduction });
  }, [localUser, salePaidBySaleId, routingsMap]);

  React.useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const cachedQuotes = cacheGet(QUOTATION_LIST_CACHE_KEY);
        const cachedCustomerMap = cacheGet(QUOTATION_LIST_CUSTOMER_MAP_CACHE_KEY);
        const hasCachedQuotes = Array.isArray(cachedQuotes);
        if (hasCachedQuotes) setQuotes(sortQuotationRows(cachedQuotes));
        if (cachedCustomerMap && typeof cachedCustomerMap === 'object') setCustomerMap(cachedCustomerMap);
        setLoading(!hasCachedQuotes);
      } catch {
        setLoading(true);
      }
      let data = null;
      let error = null;
      try {
        data = await fetchQuotationRead('list-quotes', { limit: '200' });
      } catch (readErr) {
        try {
          data = await fallbackListQuotes(200);
        } catch {
          error = readErr;
        }
      }
      if (!cancelled) {
        if (!error) {
          let nextQuotes = sortQuotationRows(data || []);
          try {
            nextQuotes = await enrichQuotationListTotals(nextQuotes);
          } catch (enrichErr) {
            console.warn('Quote list total enrichment failed:', enrichErr?.message || enrichErr);
          }
          setQuotes(nextQuotes);
          fetchQuoteProductionRoutingsMap(nextQuotes.map(r => r.id).filter(Boolean))
            .then((rmap) => {
              if (!cancelled) setRoutingsMap(rmap || {});
            })
            .catch(() => {});
          try {
            const map = await buildQuotationCustomerMap(nextQuotes);
            if (!cancelled) {
              setCustomerMap(map);
              try {
                cacheSet(QUOTATION_LIST_CACHE_KEY, nextQuotes, QUOTATION_CACHE_TTL_MS);
                cacheSet(QUOTATION_LIST_CUSTOMER_MAP_CACHE_KEY, map, QUOTATION_CACHE_TTL_MS);
              } catch {}
            }
          } catch {}
        }
        setLoading(false);
      }
    }
    load();
    return () => { cancelled = true; };
  }, [refreshKey]);

  const filtered = quotes.filter(q => {
    const s = search.trim().toLowerCase();
    if (!s) return true;
    const byNum = (q.quote_number || `Q-${String(q.id).slice(0,8)}`).toLowerCase().includes(s);
    const custName = (customerMap[String(q.customer_id)] || '').toLowerCase();
    const byCust = custName.includes(s);
    const byAmt = String(computeQuotationDisplayTotal(q).toFixed(2)).toLowerCase().includes(s) || String(q.total || '').toLowerCase().includes(s);
    return byNum || byCust || byAmt;
  });

  async function handleDownloadPdf(q) {
    try {
      const [{ data: items }, { data: quoteRow }, { data: units }] = await Promise.all([
        db.from('quotation_items').select('*').eq('quotation_id', q.id).order('sort_order'),
        db.from('quotations').select('*').eq('id', q.id).single(),
        db.from('quotation_units').select('*')
      ]);
      let paid = 0;
      if (quoteRow?.sale_id) {
        try {
          const { data: pays } = await fromPublic('sales_payments').select('amount').eq('sale_id', quoteRow.sale_id);
          paid = (pays || []).reduce((s, r) => s + Number(r.amount || 0), 0);
        } catch {}
      }
      let customerName = '';
      if (quoteRow?.customer_id) {
        const { data: qc } = await db.from('quote_customers').select('name').eq('id', quoteRow.customer_id).maybeSingle();
        if (qc && qc.name) customerName = qc.name; else {
          const { data: cust } = await db.from('customers').select('name').eq('id', quoteRow.customer_id).maybeSingle();
          customerName = cust?.name || '';
        }
      }
      await openOrCreateQuotationPdf(
        { ...quoteRow, customer_name: customerName, paid_amount: paid, outstanding_amount: Math.max(0, Number(quoteRow?.total || 0) - paid) },
        (items||[]).map(it => ({
          ...it,
          unit_label: units?.find(u => u.id === it.unit_id)?.name || '-',
        })),
        { name: 'Best Rest Furniture' }
      );
    } catch (e) {
      alert('Download failed: ' + (e.message || e));
    }
  }

  async function handleSendOrder(q) {
    if (!q?.id || sendBusyId) return;
    let route = '';
    try {
      const existingRouting = routingsMap[String(q.id)];
      ({ route } = await pickQuoteProductionRouteForSend(q.id, {
        fallbackRoute: existingRouting?.route || '',
      }));
    } catch (e) {
      alert(String(e?.message || e));
      if (e?.code === 'send_order_missing_route') {
        onOpenQuote(q.id);
      }
      return;
    }
    setSendBusyId(String(q.id));
    try {
      const res = await executeSendQuoteOrder(q, { fallbackRoute: route, route });
      setRoutingsMap((prev) => ({
        ...prev,
        [String(q.id)]: {
          ...(prev[String(q.id)] || {}),
          quote_id: q.id,
          route: res.route,
          sent_to_production_at: res.sent_to_production_at,
        },
      }));
      const deptLabel = res.route === 'carpentry'
        ? 'Carpentry'
        : (res.route === 'aluminum' ? 'Aluminum' : 'Upholstery');
      const waGroup = res.route === 'aluminum' ? 'Aluminum Orders' : 'Factory New';
      alert(
        res?.pdf_warning
          ? `Order sent to ${deptLabel} app. ${res.pdf_warning}`
          : `Order sent to ${deptLabel} app and ${waGroup} WhatsApp group.`,
      );
    } catch (e) {
      alert('Send Order failed: ' + (e?.message || e));
    } finally {
      setSendBusyId('');
    }
  }

  return (
    <div className="quotes-page quotes-list-page">
      <div className="quotes-header" style={{ marginBottom: 12 }}>
        <h2 className="quotes-title" style={{ margin: 0 }}>Quotations</h2>
      </div>

      <input
        className="quotes-input"
        style={{ width: 340, maxWidth: '100%' }}
        value={search}
        onChange={e => setSearch(e.target.value)}
        placeholder="Search by number, customer, or amount"
      />

      {(loading && quotes.length === 0) ? <div className="quotes-muted-text">Loading...</div> : (
        <div className="table-container quotes-table-wrap" style={{ marginTop: 12 }}>
          <table className="table quotes-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th style={tableCellStyle}>Quote #</th>
                <th style={{ ...tableCellStyle, minWidth: 220 }}>Customer</th>
                <th style={tableCellStyle}>Date</th>
                <th style={tableCellStyle}>Status</th>
                <th style={{ ...tableCellStyle, textAlign: 'right', minWidth: 90 }}>Total</th>
                <th style={{ ...tableCellStyle, minWidth: 200 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(q => {
                const isSending = sendBusyId === String(q.id);
                const routing = routingsMap[String(q.id)];
                const alreadySent = Boolean(routing?.sent_to_production_at);
                const custLabel = customerMap[String(q.customer_id)] || titleCaseWords(q.customer_name || q.customer || '') || (q.customer_id ? `#${String(q.customer_id).slice(0,8)}` : '-');
                const showroomOrder = isQuoteShowroomOrderFromRouting(routing);
                const showCustomerOrderBadge = !showroomOrder && isQuoteCustomerOrder(q, custLabel !== '-' ? custLabel : '');
                return (
                  <tr key={q.id}>
                    <td style={tableCellStyle}>
                      <span>{q.quote_number || `Q-${String(q.id).slice(0,8)}`}</span>
                      {showroomOrder ? (
                        <span className="quotation-customer-order-badge" style={{ marginLeft: 8 }}>Showroom Order</span>
                      ) : null}
                      {showCustomerOrderBadge ? (
                        <span className="quotation-customer-order-badge" style={{ marginLeft: 8 }}>Customer Order</span>
                      ) : null}
                    </td>
                    <td style={{ ...tableCellStyle, minWidth: 220 }}>{custLabel}</td>
                    <td style={tableCellStyle}>{new Date(q.created_at).toLocaleString()}</td>
                    <td style={tableCellStyle}>{(q.status === 'converted' || q.status === 'invoice') ? 'Invoice' : 'Quote'}</td>
                    <td style={{ ...tableCellStyle, textAlign: 'right' }}>{computeQuotationDisplayTotal(q).toFixed(2)}</td>
                    <td style={{ ...tableCellStyle, minWidth: 120 }}>
                      <QuoteRowActionsDropdown
                        items={[
                          quoteIsEditable(q) ? {
                            key: 'edit',
                            label: 'Edit Quote',
                            onClick: () => onOpenQuote(q.id),
                          } : null,
                          {
                            key: 'pdf',
                            label: 'Download PDF',
                            tone: 'pdf',
                            onClick: () => handleDownloadPdf(q),
                          },
                          canSendOrder ? {
                            key: 'send',
                            label: isSending ? 'Sending…' : (alreadySent ? 'Send Order (Resend)' : 'Send Order'),
                            disabled: Boolean(sendBusyId) || !isValidProductionRoute(routing?.route),
                            onClick: () => handleSendOrder(q),
                          } : null,
                        ].filter(Boolean)}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function QuotationCreateView({ quoteId, onBackHome, onSaved, hassanOrderCreateLayout = false }) {
  const tableCellStyle = { border: '1px solid #c9d3df', padding: '8px 10px', verticalAlign: 'top' };
  const navigate = useNavigate();
  const location = useLocation();
  const [quote, setQuote] = React.useState(() => ({ ...defaultQuote }));
  const [vatChoice, setVatChoice] = React.useState('exclusive');
  const [items, setItems] = React.useState([]);
  const [quoteCustomers, setQuoteCustomers] = React.useState([]);
  const [quoteProducts, setQuoteProducts] = React.useState([]);
  const [units, setUnits] = React.useState([]);
  const [saving, setSaving] = React.useState(false);
  const [locked, setLocked] = React.useState(false);
  const [showCustomerManager, setShowCustomerManager] = React.useState(false);
  const [custSearch, setCustSearch] = React.useState('');
  const [custName, setCustName] = React.useState('');
  const [custPhone, setCustPhone] = React.useState('');
  const [custPrefix, setCustPrefix] = React.useState('+260');
  const [addSearch, setAddSearch] = React.useState('');
  const [floor2Search, setFloor2Search] = React.useState('');
  const [floor2Stock, setFloor2Stock] = React.useState([]);
  const [floor2AssemblyById, setFloor2AssemblyById] = React.useState(new Map());
  const [currentQuoteId, setCurrentQuoteId] = React.useState(quoteId || '');
  const [productionRoute, setProductionRoute] = React.useState('');
  const [productionRoutingLocked, setProductionRoutingLocked] = React.useState(false);
  const [productionDrawingUrl, setProductionDrawingUrl] = React.useState('');
  const [productionDrawingPendingFile, setProductionDrawingPendingFile] = React.useState(null);
  const [productionDrawingUploadBusy, setProductionDrawingUploadBusy] = React.useState(false);
  const [openAccessoryLineId, setOpenAccessoryLineId] = React.useState('');
  const [accessorySearchByLine, setAccessorySearchByLine] = React.useState({});
  const [aluminumAiAccessoriesByLine, setAluminumAiAccessoriesByLine] = React.useState({});
  const [aluminumAccessorySuggestBusy, setAluminumAccessorySuggestBusy] = React.useState('');
  const productionDrawingInputRef = React.useRef(null);
  const isIpadProLayout = useIpadProLayout();
  const quoteUser = React.useMemo(() => readLocalUser(), []);
  const canManageProductionRouting = React.useMemo(
    () => isHassanAwadUser(quoteUser) || canManageCatalog(quoteUser),
    [quoteUser],
  );

  const resetToNewQuote = React.useCallback(() => {
    setQuote({ ...defaultQuote });
    setItems([]);
    setLocked(false);
    setVatChoice('exclusive');
    setCurrentQuoteId('');
    setAddSearch('');
    setCustSearch('');
    setCustName('');
    setCustPhone('');
    setCustPrefix('+260');
    setShowCustomerManager(false);
    setProductionRoute('');
    setProductionRoutingLocked(false);
    setProductionDrawingUrl('');
    setProductionDrawingPendingFile(null);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    setCurrentQuoteId(quoteId || '');
    async function load() {
      if (!quoteId) {
        resetToNewQuote();
      }
      try {
        const cachedCustomers = cacheGet(QUOTE_CUSTOMER_CATALOG_CACHE_KEY);
        const cachedProducts = cacheGet(QUOTE_PRODUCT_CATALOG_CACHE_KEY);
        const cachedUnits = cacheGet(QUOTE_UNIT_CATALOG_CACHE_KEY);
        if (!cancelled) {
          if (Array.isArray(cachedCustomers)) setQuoteCustomers(cachedCustomers);
          if (Array.isArray(cachedProducts)) setQuoteProducts(cachedProducts.filter(isActiveQuoteProduct));
          if (Array.isArray(cachedUnits)) setUnits(filterHassanQuoteUnits(cachedUnits));
        }
      } catch {}
      let qcs = [];
      let qp = [];
      let qu = [];
      try {
        [qcs, qp] = await Promise.all([
          fetchQuotationRead('list-customers'),
          fetchQuotationRead('list-products', { limit: '500' }),
        ]);
        qu = await loadHassanQuoteUnitCatalog();
      } catch {
        [qcs, qp] = await Promise.all([
          fallbackListCustomers(),
          fallbackListProducts('', 500),
        ]);
        qu = await loadHassanQuoteUnitCatalog();
      }
      if (!cancelled) {
        const nextCustomers = (qcs || []).map(c => ({ ...c, name: titleCaseWords(c.name) }));
        const nextProducts = (qp || []).filter(isActiveQuoteProduct);
        const nextUnits = qu || [];
        setQuoteCustomers(nextCustomers);
        setQuoteProducts(nextProducts);
        setUnits(nextUnits);
        try {
          cacheSet(QUOTE_CUSTOMER_CATALOG_CACHE_KEY, nextCustomers, QUOTATION_CACHE_TTL_MS);
          cacheSet(QUOTE_PRODUCT_CATALOG_CACHE_KEY, nextProducts, QUOTATION_CACHE_TTL_MS);
          cacheSet(QUOTE_UNIT_CATALOG_CACHE_KEY, nextUnits, QUOTATION_CACHE_TTL_MS);
        } catch {}
      }
      if (quoteId && !cancelled) {
        let hdr = null;
        let lines = [];
        try {
          const detail = await fetchQuotationDetail(quoteId);
          hdr = detail?.quote || null;
          lines = detail?.items || [];
        } catch {
          const detail = await fallbackGetQuote(quoteId);
          hdr = detail?.quote || null;
          lines = detail?.items || [];
        }
        if (hdr) {
          const resolved = await resolveQuoteCustomerForSelect(hdr, (qcs || []).map(c => ({ ...c, name: titleCaseWords(c.name) })), db);
          if (!cancelled) {
            if (resolved.customers?.length) setQuoteCustomers(resolved.customers);
            const normalizedLines = (lines || []).map(normalizeQuotationItemRow);
            const loadedQuote = applyQuotationTotalsFromItems(resolved.header || hdr, normalizedLines);
            setQuote(loadedQuote);
            setCurrentQuoteId(loadedQuote.id || quoteId || '');
            setVatChoice(loadedQuote.vat_apply ? 'vat16' : 'exclusive');
            if (!cancelled) setItems(normalizedLines);
          }
          const user = readLocalUser();
          let hasOutstandingDue = true;
          if (hdr.sale_id) {
            try {
              const { data: salesPays } = await fromPublic('sales_payments')
                .select('amount, discount_amount')
                .eq('sale_id', hdr.sale_id);
              hasOutstandingDue = quotationHasOutstandingDue(hdr, sumPaymentRows(salesPays));
            } catch {}
          }
          let sentToProduction = false;
          try {
            const routingRow = await fetchQuoteProductionRouting(quoteId);
            sentToProduction = Boolean(routingRow?.sent_to_production_at);
          } catch {}
          if (!cancelled) setLocked(!canEditQuotation(user, hdr, { hasOutstandingDue, sentToProduction }));
        }
      }
    }
    load();
    return () => { cancelled = true; };
  }, [quoteId, resetToNewQuote]);

  React.useEffect(() => {
    if (!canManageProductionRouting || !currentQuoteId) {
      setProductionRoute('');
      setProductionRoutingLocked(false);
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        const routing = await fetchQuoteProductionRouting(currentQuoteId);
        if (cancelled) return;
        setProductionRoute(routing?.route || '');
        setProductionRoutingLocked(Boolean(routing?.sent_to_production_at));
        setProductionDrawingUrl(routing?.metadata?.drawing_url || '');
      } catch {
        if (!cancelled) {
          setProductionRoute('');
          setProductionRoutingLocked(false);
          setProductionDrawingUrl('');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [canManageProductionRouting, currentQuoteId]);

  React.useEffect(() => {
    if (!canManageProductionRouting) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const [catalog, runs] = await Promise.all([
          fetchCarpentryCatalog({ forceFresh: false }),
          fetchCarpentryFloorRuns({ forceFresh: false }),
        ]);
        if (cancelled) return;
        const map = new Map();
        (catalog?.candidates || []).forEach((a) => { if (a?.id) map.set(String(a.id), a); });
        (runs?.floor2Stock || []).forEach((row) => {
          const aid = String(row.assembly_id || '');
          if (aid && !map.has(aid)) map.set(aid, { id: aid, name: row.assembly_name || aid });
        });
        setFloor2AssemblyById(map);
        setFloor2Stock(runs?.floor2Stock || []);
      } catch {
        if (!cancelled) {
          setFloor2Stock([]);
          setFloor2AssemblyById(new Map());
        }
      }
    })();
    return () => { cancelled = true; };
  }, [canManageProductionRouting]);

  const floor2Groups = React.useMemo(
    () => floor2StockAsFlatGroups(floor2Stock, floor2AssemblyById),
    [floor2Stock, floor2AssemblyById],
  );

  const filterFloor2GroupsByQuery = React.useCallback((rawQuery) => {
    const q = String(rawQuery || '').trim().toLowerCase();
    if (!q) return [];
    return floor2Groups.filter((g) => {
      const asm = floor2AssemblyById.get(String(g.assemblyIds?.[0] || ''));
      const sku = String(asm?.family_sku || '').toLowerCase();
      const name = String(g.familyBase || '').toLowerCase();
      return name.includes(q) || sku.includes(q);
    }).slice(0, 24);
  }, [floor2Groups, floor2AssemblyById]);

  const floor2SearchResults = React.useMemo(
    () => filterFloor2GroupsByQuery(floor2Search),
    [floor2Search, filterFloor2GroupsByQuery],
  );

  const hassanAddSearchFloor2Results = React.useMemo(
    () => (hassanOrderCreateLayout ? filterFloor2GroupsByQuery(addSearch) : []),
    [hassanOrderCreateLayout, addSearch, filterFloor2GroupsByQuery],
  );

  const hassanCustomerOptions = React.useMemo(() => {
    const list = quoteCustomers || [];
    const q = custSearch.trim().toLowerCase();
    const filtered = q
      ? list.filter((c) => {
        const name = String(c.name || '').toLowerCase();
        const phone = String(c.phone || '').toLowerCase();
        return name.includes(q) || phone.includes(q);
      })
      : list;
    const selId = quote.customer_id != null && quote.customer_id !== '' ? String(quote.customer_id) : '';
    if (!selId || filtered.some((c) => String(c.id) === selId)) return filtered;
    const selected = list.find((c) => String(c.id) === selId);
    return selected ? [selected, ...filtered] : filtered;
  }, [quoteCustomers, custSearch, quote.customer_id]);

  React.useEffect(() => {
    if (!quote.customer_id) return;
    const cust = (quoteCustomers || []).find(c => String(c.id) === String(quote.customer_id));
    if (cust && cust.currency && cust.currency !== quote.currency) {
      setQuote(q => ({ ...q, currency: cust.currency }));
    }
  }, [quote.customer_id, quote.currency, quoteCustomers]);

  React.useEffect(() => {
    if (!vatChoice) return;
    setQuote(q => ({
      ...q,
      vat_rate: vatChoice === 'vat16' ? 0.16 : 0,
      vat_apply: vatChoice === 'vat16',
    }));
  }, [vatChoice]);

  const productionRouteRequired = canManageProductionRouting && !locked && !productionRoutingLocked;
  const productionRouteMissing = productionRouteRequired && !productionRoute;

  const addItemFromQuoteProduct = (qp) => {
    if (locked) return;
    if (productionRouteMissing) {
      alert('Select Upholstery, Carpentry, or Aluminum before adding products.');
      return;
    }
    setItems(prev => [...prev, {
      id: 'local-' + Math.random().toString(36).slice(2),
      quote_product_id: qp.id,
      name: qp.name,
      description: htmlToEditableText(qp.description || ''),
      unit_id: qp.unit_id,
      quantity: 1,
      unit_price: Number(qp.price || 0),
      image_url: qp.image_url,
      qr_code_url: qp.qr_code_url,
      accessory_picks: [],
      accessory_subcategory_fields: resolveLineAccessorySubcategories({
        item: { name: qp.name, sku: qp.sku, family_sku: qp.sku },
        assemblies: [...(floor2AssemblyById?.values?.() || [])],
      }),
      ...applyQuoteDimensionSetsToLineFields([{ dim_l_cm: '', dim_w_cm: '', dim_h_cm: '' }]),
    }]);
    setAddSearch('');
  };

  const addItemFromFloor2 = (group) => {
    if (hassanOrderCreateLayout) {
      alert('Customer orders can only use products from Quotationer → Products.');
      return;
    }
    if (locked) return;
    if (productionRouteMissing) {
      alert('Select Upholstery, Carpentry, or Aluminum before adding products.');
      return;
    }
    const aid = String(group.assemblyIds?.[0] || '').trim();
    if (!aid) return;
    const asm = floor2AssemblyById.get(aid);
    const route = inferShowroomWorkshopRoute(asm);
    if (productionRoute === 'aluminum') {
      alert('Floor 2 WIP templates are carpentry or upholstery only — choose Carpentry or Upholstery.');
      return;
    }
    if (productionRoute && productionRoute !== route) {
      alert(`This Floor 2 product routes to ${route}; this quote is set to ${productionRoute}.`);
      return;
    }
    const img = readWarehouseFloor2WipImageUrl(asm) || asm?.image_url || '';
    const stockQty = Math.max(0, Number(group.totalQty) || 0);
    setItems((prev) => [...prev, {
      id: `local-${Math.random().toString(36).slice(2)}`,
      quote_product_id: null,
      name: group.familyBase,
      description: '',
      unit_id: null,
      quantity: 1,
      unit_price: '',
      image_url: img,
      line_image_url: img,
      floor2_assembly_id: aid,
      floor2_image_url: img,
      floor2_wip_line: true,
      metadata: {
        floor2_assembly_id: aid,
        floor2_image_url: img,
        floor2_wip_line: true,
        floor2_stock_hint: stockQty,
      },
      accessory_picks: [],
      accessory_subcategory_fields: resolveLineAccessorySubcategories({
        item: { name: group.familyBase, floor2_assembly_id: aid },
        assemblies: [...(floor2AssemblyById?.values?.() || [])],
      }),
      ...applyQuoteDimensionSetsToLineFields([{ dim_l_cm: '', dim_w_cm: '', dim_h_cm: '' }]),
    }]);
    setFloor2Search('');
  };

  const quoteRoutingMetadata = React.useCallback(
    () => buildHassanCustomerQuoteRoutingMetadata(quote, getNormalizedItems()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [quote, items],
  );

  const updateItem = (id, patch) => setItems(prev => prev.map(it => it.id === id ? { ...it, ...patch } : it));
  const addAccessoryToItem = (lineId, accName) => {
    if (locked) return;
    const clean = String(accName || '').trim();
    if (!clean) return;
    setItems(prev => prev.map(it => {
      if (it.id !== lineId) return it;
      const current = normalizeQuoteItemAccessories(it.accessories);
      if (current.some(a => a.toLowerCase() === clean.toLowerCase())) return it;
      return { ...it, accessories: [...current, clean] };
    }));
  };
  const aluminumAccessoryGroupsForLine = React.useCallback((lineId) => {
    const aiItems = aluminumAiAccessoriesByLine[lineId] || [];
    if (!aiItems.length) return ALUMINUM_ACCESSORY_GROUPS;
    const staticItems = new Set(ALUMINUM_ACCESSORY_GROUPS.flatMap((g) => g.items).map((s) => s.toLowerCase()));
    const extra = aiItems.filter((a) => !staticItems.has(String(a).toLowerCase()));
    if (!extra.length) return ALUMINUM_ACCESSORY_GROUPS;
    return [
      { category: 'Suggested for this product (AI)', items: extra },
      ...ALUMINUM_ACCESSORY_GROUPS,
    ];
  }, [aluminumAiAccessoriesByLine]);

  const loadAluminumAccessorySuggestions = async (lineId, productName) => {
    if (locked) return;
    const lid = String(lineId || '').trim();
    if (!lid) return;
    setAluminumAccessorySuggestBusy(lid);
    try {
      const list = await suggestAluminumAccessories(productName);
      setAluminumAiAccessoriesByLine((prev) => ({ ...prev, [lid]: list }));
      setOpenAccessoryLineId(lid);
    } catch (err) {
      alert(err?.message || 'Could not load AI accessory suggestions.');
    } finally {
      setAluminumAccessorySuggestBusy('');
    }
  };

  const removeAccessoryFromItem = (lineId, accName) => {
    if (locked) return;
    const clean = String(accName || '').trim().toLowerCase();
    setItems(prev => prev.map(it => {
      if (it.id !== lineId) return it;
      const current = normalizeQuoteItemAccessories(it.accessories);
      return { ...it, accessories: current.filter(a => a.toLowerCase() !== clean) };
    }));
  };
  const removeItem = (id) => {
    if (locked) return;
    setItems(prev => prev.filter(it => it.id !== id));
  };

  const onProductionDrawingSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!String(file.type || '').startsWith('image/')) {
      alert('Please choose an image file (JPEG, PNG, etc.).');
      return;
    }
    if (!productionRoute) {
      alert('Choose Upholstery or Carpentry before attaching a drawing.');
      return;
    }
    if (productionRoutingLocked) return;
    if (!currentQuoteId) {
      setProductionDrawingPendingFile(file);
      return;
    }
    setProductionDrawingUploadBusy(true);
    try {
      const url = await uploadQuoteProductionDrawing(currentQuoteId, file);
      await saveQuoteProductionRoute(currentQuoteId, productionRoute, {
        metadata: { ...quoteRoutingMetadata(), drawing_url: url },
      });
      setProductionDrawingUrl(url);
      setProductionDrawingPendingFile(null);
    } catch (err) {
      alert(err?.message || 'Drawing upload failed.');
    } finally {
      setProductionDrawingUploadBusy(false);
    }
  };
  const getNormalizedItems = () => items.map(it => ({
    ...it,
    name: it.name || '',
    description: htmlToEditableText(it.description || ''),
    quantity: resolveQuoteLineQuantity(it.quantity, it.unit_price),
    unit_id: it.unit_id ? Number(it.unit_id) : null,
    unit_price: it.unit_price === '' ? 0 : Number(it.unit_price || 0),
  }));

  const computeTotals = () => {
    const effectiveItems = getNormalizedItems();
    const subtotal = effectiveItems.reduce((s, it) => (
      s + resolveQuoteLineQuantity(it.quantity, it.unit_price) * Number(it.unit_price || 0)
    ), 0);
    const vatApply = vatChoice === 'vat16';
    return computeQuotationTotals({
      subtotal,
      discount: quote.discount,
      vatApply,
      vatRate: vatApply ? 0.16 : 0,
    });
  };

  const saveQuote = async () => {
    const wasEditing = Boolean(currentQuoteId);
    if (!vatChoice) {
      alert('Please choose 0% or 16% VAT');
      return;
    }
    if (canManageProductionRouting && !productionRoute) {
      alert('Choose Upholstery, Carpentry, or Aluminum before saving this quote.');
      return;
    }
    if (locked) return;
    const saveItems = getNormalizedItems();
    if (hassanOrderCreateLayout) {
      const floor2Line = saveItems.find((it) => readQuoteItemFloor2AssemblyId(it) || it.floor2_wip_line);
      if (floor2Line) {
        alert('Customer orders can only use products from Quotationer → Products.');
        return;
      }
      const missingCatalog = saveItems.find((it) => !String(it.quote_product_id || '').trim());
      if (missingCatalog) {
        alert('Customer orders can only use products from Quotationer → Products.');
        return;
      }
      const selectedCustomer = (quoteCustomers || []).find((c) => String(c.id) === String(quote.customer_id));
      if (selectedCustomer?.phone) {
        try {
          assertZambiaNationalPhone(selectedCustomer.phone, '+260');
        } catch {
          /* Send/save: coerce on the server; never block on digit-count formatting. */
        }
      }
    }
    setSaving(true);
    try {
      const payload = { id: currentQuoteId || undefined, quote, items: saveItems, vatChoice };
      const out = await fetchQuotationWrite(null, payload);
      const createdQuoteId = out.id;
      if (!createdQuoteId) throw new Error('Quote saved but no id returned');
      if (createdQuoteId && !currentQuoteId) setCurrentQuoteId(createdQuoteId);

      if (canManageProductionRouting && productionRoute) {
        try {
          const routeMeta = quoteRoutingMetadata();
          const primaryAssemblyId = getNormalizedItems().map(readQuoteItemFloor2AssemblyId).find(Boolean);
          if (primaryAssemblyId) routeMeta.primary_assembly_id = primaryAssemblyId;
          await saveQuoteProductionRoute(createdQuoteId, productionRoute, { metadata: routeMeta });
          if (productionDrawingPendingFile) {
            const drawingUrl = await uploadQuoteProductionDrawing(createdQuoteId, productionDrawingPendingFile);
            await saveQuoteProductionRoute(createdQuoteId, productionRoute, {
              metadata: { ...routeMeta, drawing_url: drawingUrl },
            });
            setProductionDrawingUrl(drawingUrl);
            setProductionDrawingPendingFile(null);
          }
        } catch (routeErr) {
          console.warn('Production route save failed:', routeErr?.message || routeErr);
        }
      }

      if (out.laybyEditNotify?.laybyId) {
        try {
          const notifyResult = await notifyLaybyWhatsApp({
            laybyId: out.laybyEditNotify.laybyId,
            saleId: out.laybyEditNotify.saleId,
            eventType: out.laybyEditNotify.eventType || 'quote_edit',
            laybyClosed: out.laybyEditNotify.laybyClosed,
            editSummary: out.laybyEditNotify.editSummary,
          });
          if (!notifyResult?.ok) {
            console.warn('Layby edit WhatsApp failed:', notifyResult?.error || 'unknown error');
          }
        } catch (notifyErr) {
          console.warn('Layby edit WhatsApp failed:', notifyErr?.message || notifyErr);
        }
      }

      try {
        const selectedCustomer = quoteCustomers.find(c => String(c.id) === String(quote.customer_id));
        const customerName = selectedCustomer?.name ? titleCaseWords(selectedCustomer.name) : undefined;
        const customerPhone = selectedCustomer?.phone || null;
        const customerAddress = selectedCustomer?.address || null;
        const customerCity = selectedCustomer?.city || null;
        const customerTpin = selectedCustomer?.tpin || null;
        const customerEmail = selectedCustomer?.email || null;
        const now = new Date();
        const dateStr = now.toISOString().slice(0,10);
        const timeStr = now.toISOString().slice(11,19).replace(/:/g, '');

        const { data: freshQuote } = await db.from('quotations').select('*').eq('id', createdQuoteId).maybeSingle();
        const { data: freshItems } = await db.from('quotation_items').select('*').eq('quotation_id', createdQuoteId).order('sort_order');
        if (freshQuote) {
          setQuote(q => ({ ...q, ...freshQuote }));
          setCurrentQuoteId(freshQuote.id || createdQuoteId || currentQuoteId);
        }
        if (freshItems) setItems(freshItems.map(normalizeQuotationItemRow));

        const quoteForPdf = freshQuote || { ...quote, id: createdQuoteId, quote_number: out?.quote?.quote_number }; // fallback to current quote state
        const normalizedLocalItems = getNormalizedItems();
        const itemsForPdf = freshItems
          ? freshItems.map((row, idx) => ({
              ...(normalizedLocalItems[idx] || {}),
              ...normalizeQuotationItemRow(row),
            }))
          : normalizedLocalItems;

        const qpIds = [...new Set((itemsForPdf||[]).map(i => i.quote_product_id).filter(Boolean))];
        let productMap = new Map();
        if (qpIds.length) {
          const { data: qps } = await db
            .from('quotation_products')
            .select('id, name, unit_id, description, image_url, qr_code_url')
            .in('id', qpIds);
          (qps || []).forEach(p => productMap.set(p.id, p));
        }
        const pdfBlob = await generateQuotePdf(
          {
            ...quoteForPdf,
            customer_name: customerName,
            customer_phone: customerPhone,
            customer_address: customerAddress,
            customer_city: customerCity,
            customer_tpin: customerTpin,
            customer_email: customerEmail,
            vat_apply: vatChoice === 'vat16'
          },
          (itemsForPdf || []).map(it => {
            const qp = productMap.get(it.quote_product_id || '');
            const unitId = it.unit_id ?? qp?.unit_id ?? null;
            const unitMeta = units.find(u => u.id === unitId);
            const unitLabel = unitMeta?.name || '-';
            const unitAbbr = normalizeUnitAbbreviation(unitMeta?.abbreviation, unitLabel) || '-';
            const resolvedName = it.name_override || it.name || qp?.name || it.product_name || it.quote_product_name || '';
            const resolvedDesc = it.description || qp?.description || '';
            return {
              ...it,
              name: resolvedName,
              description: resolvedDesc,
              unit_id: unitId,
              unit_label: unitLabel,
              unit_abbr: unitAbbr,
              image_url: qp?.image_url ?? it.image_url ?? null,
              qr_code_url: qp?.qr_code_url ?? it.qr_code_url ?? null,
            };
          }),
          { mode: 'blob' }
        );

        const quoteNumber = quoteForPdf?.quote_number || out?.quote?.quote_number || '';
        const safeCustomer = (customerName || 'Customer').replace(/[^a-zA-Z0-9 _-]/g, '').replace(/\s+/g, '_');
        const safeQuoteNumber = (quoteNumber || 'Quote').replace(/[^a-zA-Z0-9#_-]/g, '');
        const fileName = `${safeCustomer}_${dateStr}_${timeStr}_${safeQuoteNumber}.pdf`;
        const path = `${safeQuoteNumber || createdQuoteId || 'quote'}/${fileName}`;

        const triggerDownload = () => {
          try {
            const blobUrl = URL.createObjectURL(pdfBlob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = fileName;
            link.style.display = 'none';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
          } catch (err) {
            console.warn('Download link failed, opening in new tab', err);
            const blobUrl = URL.createObjectURL(pdfBlob);
            window.open(blobUrl, '_blank');
            setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
          }
        };

        // Attempt bucket upload (works when storage rules allow the current key; logs if blocked)
        try {
          const { error: upErr } = await db.storage.from('Quotations').upload(path, pdfBlob, { upsert: true, contentType: 'application/pdf' });
          if (upErr) console.warn('Upload failed', upErr.message || upErr);
        } catch (uploadErr) {
          console.warn('Upload exception', uploadErr?.message || uploadErr);
        }

        triggerDownload();
      } catch (e) {
        console.warn('Quote PDF generation/upload failed:', e?.message || e);
      }
      logUserActivity({
        actionType: wasEditing ? 'quote_edit' : 'quote_create',
        actionLabel: wasEditing ? 'Quote Updated' : 'Quote Created',
        details: `${quote?.quote_number || out?.quote?.quote_number || createdQuoteId} • ${getNormalizedItems().length} line${getNormalizedItems().length === 1 ? '' : 's'}`,
        reference: quote?.quote_number || out?.quote?.quote_number || String(createdQuoteId),
        entityType: 'quotation',
        entityId: String(createdQuoteId),
      });
      const quoteUser = readLocalUser();
      const returnTo = new URLSearchParams(location.search).get('returnTo');
      if (returnTo === 'layby-management') {
        navigate('/layby-management');
        return;
      }
      if (isQuotationerOnlyExperience(quoteUser, location.pathname || '/quotationer', location.search)) {
        navigate(HASSAN_AWAD.factoryOrdersPath || '/orders');
        return;
      }
      // After successful save: if editing, return to quotes list; otherwise reset for new quote
      if (wasEditing) {
        if (typeof onSaved === 'function') onSaved();
        else navigate('/quotes');
      } else {
        resetToNewQuote();
      }
    } catch (err) {
      alert('Failed to save quote: ' + (err?.message || err));
    } finally {
      setSaving(false);
    }
  };

  const { subtotal, discount, vatAmount, total } = computeTotals();
  const isEditing = Boolean(currentQuoteId);
  const pageStyle = React.useMemo(() => ({
    padding: isIpadProLayout ? '12px 18px 24px' : 12,
  }), [isIpadProLayout]);
  const tableWrapperStyle = React.useMemo(() => ({
    marginTop: 12,
    overflowX: 'auto',
    WebkitOverflowScrolling: 'touch',
    width: '100%',
    padding: isIpadProLayout ? 2 : 0
  }), [isIpadProLayout]);
  const lockMessage = React.useMemo(() => {
    if (!locked) return '';
    if (productionRoutingLocked) return 'Already sent to production — this quote cannot be edited.';
    const converted = isQuotationConverted(quote);
    if (converted) return 'This quotation layby is fully paid and is read-only.';
    return 'This quotation is read-only.';
  }, [locked, quote, productionRoutingLocked]);

  const vatCurrencyControls = (
    <>
      <div className="quotes-create-vat-wrap hassan-quote-meta__vat">
        <span className="quotes-create-label">VAT</span>
        <div
          className="pos-currency-switch quotes-currency-switch quotes-vat-switch"
          role="group"
          aria-label="VAT rate"
        >
          <button
            type="button"
            className={vatChoice === 'exclusive' ? 'active' : ''}
            onClick={() => setVatChoice('exclusive')}
            aria-pressed={vatChoice === 'exclusive'}
          >
            <span className="pos-currency-symbol">0%</span>
          </button>
          <button
            type="button"
            className={vatChoice === 'vat16' ? 'active' : ''}
            onClick={() => setVatChoice('vat16')}
            aria-pressed={vatChoice === 'vat16'}
          >
            <span className="pos-currency-symbol">16%</span>
          </button>
        </div>
      </div>
      <div className="pos-currency-switch quotes-currency-switch hassan-quote-meta__currency" role="group" aria-label="Currency">
        <button
          type="button"
          className={quote.currency === 'K' ? 'active' : ''}
          onClick={() => setQuote(q => ({ ...q, currency: 'K' }))}
          aria-pressed={quote.currency === 'K'}
        >
          <span className="pos-currency-symbol">K</span>
        </button>
        <button
          type="button"
          className={quote.currency === '$' ? 'active' : ''}
          onClick={() => setQuote(q => ({ ...q, currency: '$' }))}
          aria-pressed={quote.currency === '$'}
        >
          <span className="pos-currency-symbol">$</span>
        </button>
      </div>
    </>
  );

  const customerRow = (
    <div className="quotes-create-panel-row">
      <div className="quotes-create-field quotes-create-field--customer">
        <span className="quotes-create-label">Customer</span>
        <select
          className="quotes-select quotes-select-customer"
          value={quote.customer_id != null && quote.customer_id !== '' ? String(quote.customer_id) : ''}
          onChange={e => setQuote(q => ({ ...q, customer_id: e.target.value || null }))}
        >
          <option value="">Select customer…</option>
          {(quoteCustomers || []).map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
        </select>
      </div>
      <button className={`action-button ${ENT_BTN_PRIMARY}`} type="button" onClick={() => setShowCustomerManager(v => !v)}>
        {showCustomerManager ? 'Hide Customers' : 'Manage Customers'}
      </button>
    </div>
  );

  const hassanWorkshopField = canManageProductionRouting ? (
    <div className="quotes-create-field hassan-workshop-field">
      <span className="quotes-create-label">
        Workshop route <span className="quotes-production-required">Required</span>
      </span>
      <select
        className={`quotes-select quotes-select-workshop${productionRouteMissing ? ' quotes-select--missing' : ''}`}
        value={productionRoute || ''}
        disabled={locked || productionRoutingLocked}
        onChange={(e) => setProductionRoute(e.target.value || '')}
        aria-label="Workshop route"
      >
        <option value="">Select workshop…</option>
        <option value="upholstery">Upholstery</option>
        <option value="carpentry">Carpentry</option>
        <option value="aluminum">Aluminum</option>
      </select>
    </div>
  ) : null;

  return (
    <div
      className={`quotes-create-page${hassanOrderCreateLayout ? ' hassan-quote-create-layout' : ' content quotes-page'}`}
      style={hassanOrderCreateLayout ? undefined : pageStyle}
    >
      {!hassanOrderCreateLayout ? <h2 className="quotes-title" style={{ margin: 0 }}>Create Quotation</h2> : null}
      {locked && lockMessage && (
        <div className="quotes-lock-notice">
          {lockMessage}
        </div>
      )}

      <div className={`quotes-create-panel${hassanOrderCreateLayout ? ' quotes-create-panel--hassan-compact' : ''}`}>
        {!hassanOrderCreateLayout && canManageProductionRouting ? (
          <div
            className={`quotes-production-panel quotes-production-panel--top${productionRouteMissing ? ' quotes-production-panel--missing' : ''}`}
          >
            <div className="quotes-production-heading">
              Workshop route <span className="quotes-production-required">Required</span>
            </div>
            <p className="quotes-production-lead">
              Select Upholstery, Carpentry, or Aluminum before adding lines or saving this quote.
            </p>
            <div className="quotes-production-route" role="group" aria-label="Production route">
              <button
                type="button"
                className={`quotes-production-route-btn${productionRoute === 'upholstery' ? ' active' : ''}`}
                disabled={locked || productionRoutingLocked}
                onClick={() => setProductionRoute('upholstery')}
                aria-pressed={productionRoute === 'upholstery'}
              >
                Upholstery
              </button>
              <button
                type="button"
                className={`quotes-production-route-btn${productionRoute === 'carpentry' ? ' active' : ''}`}
                disabled={locked || productionRoutingLocked}
                onClick={() => setProductionRoute('carpentry')}
                aria-pressed={productionRoute === 'carpentry'}
              >
                Carpentry
              </button>
              <button
                type="button"
                className={`quotes-production-route-btn${productionRoute === 'aluminum' ? ' active' : ''}`}
                disabled={locked || productionRoutingLocked}
                onClick={() => setProductionRoute('aluminum')}
                aria-pressed={productionRoute === 'aluminum'}
              >
                Aluminum
              </button>
            </div>
            {productionRouteMissing ? (
              <p className="quotes-production-hint" role="status">
                Choose a workshop to continue.
              </p>
            ) : null}
            {!productionRoutingLocked && productionRoute ? (
              <div className="quotes-production-drawing">
                <div className="quotes-production-drawing-label">Production drawing (optional)</div>
                <div className="quotes-production-drawing-actions">
                  <input
                    ref={productionDrawingInputRef}
                    type="file"
                    accept="image/*"
                    className="quotes-production-drawing-input"
                    disabled={locked || productionDrawingUploadBusy}
                    onChange={onProductionDrawingSelected}
                  />
                  <button
                    type="button"
                    className={`action-button quotes-production-drawing-btn ${ENT_BTN_SECONDARY}`}
                    disabled={locked || productionDrawingUploadBusy}
                    onClick={() => productionDrawingInputRef.current?.click()}
                  >
                    {productionDrawingUploadBusy ? 'Uploading…' : 'Attach drawing'}
                  </button>
                  {productionDrawingUrl ? (
                    <a
                      className="quotes-production-drawing-link"
                      href={productionDrawingUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      View attached drawing
                    </a>
                  ) : productionDrawingPendingFile ? (
                    <span className="quotes-production-drawing-pending">
                      {productionDrawingPendingFile.name} — saves with quote
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}
            {productionRoutingLocked ? (
              <p className="quotes-production-locked-note">
                Already sent to production — route is locked.
                {productionDrawingUrl ? (
                  <>
                    {' '}
                    <a href={productionDrawingUrl} target="_blank" rel="noopener noreferrer">View drawing</a>
                  </>
                ) : null}
              </p>
            ) : null}
          </div>
        ) : null}

        {hassanOrderCreateLayout ? (
          <div className="hassan-quote-create-toolbar">
            <div className="hassan-quote-create-toolbar__row hassan-quote-create-toolbar__row--workshop">
              {hassanWorkshopField}
            </div>
            {productionRouteMissing ? (
              <p className="quotes-production-hint" role="status">Choose a workshop to continue.</p>
            ) : null}
            <div
              className={`hassan-customer-pair${productionRouteMissing ? ' hassan-customer-pair--gated' : ''}`}
              role="group"
              aria-label="Customer search and selection"
            >
              <span className="quotes-create-label hassan-customer-pair__label-search">Search</span>
              <span className="quotes-create-label hassan-customer-pair__label-customer">Customer</span>
              <input
                className="quotes-input hassan-customer-search hassan-customer-pair__search"
                placeholder={productionRouteMissing ? 'Select workshop route first' : 'Search customers'}
                value={custSearch}
                onChange={(e) => setCustSearch(e.target.value)}
                aria-label="Search customers"
                disabled={productionRouteMissing}
              />
              <select
                className="quotes-select quotes-select-customer hassan-customer-pair__select"
                value={quote.customer_id != null && quote.customer_id !== '' ? String(quote.customer_id) : ''}
                onChange={e => setQuote(q => ({ ...q, customer_id: e.target.value || null }))}
                aria-label="Customer"
                disabled={productionRouteMissing}
              >
                <option value="">{productionRouteMissing ? 'Select workshop first…' : (custSearch.trim() ? 'No matches — clear search' : 'Select customer…')}</option>
                {hassanCustomerOptions.map(c => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </select>
            </div>
          </div>
        ) : (
          <div className="quotes-create-panel-grid">
            {customerRow}
            <div className="quotes-create-panel-row">
              {vatCurrencyControls}
            </div>
          </div>
        )}
        {hassanOrderCreateLayout && canManageProductionRouting && !productionRoutingLocked && productionRoute ? (
          <div className="quotes-production-drawing hassan-quote-drawing-row">
            <div className="quotes-production-drawing-label">Production drawing (optional)</div>
            <div className="quotes-production-drawing-actions">
              <input
                ref={productionDrawingInputRef}
                type="file"
                accept="image/*"
                className="quotes-production-drawing-input"
                disabled={locked || productionDrawingUploadBusy}
                onChange={onProductionDrawingSelected}
              />
              <button
                type="button"
                className={`action-button quotes-production-drawing-btn ${ENT_BTN_SECONDARY}`}
                disabled={locked || productionDrawingUploadBusy}
                onClick={() => productionDrawingInputRef.current?.click()}
              >
                {productionDrawingUploadBusy ? 'Uploading…' : 'Attach drawing'}
              </button>
              {productionDrawingUrl ? (
                <a className="quotes-production-drawing-link" href={productionDrawingUrl} target="_blank" rel="noopener noreferrer">
                  View attached drawing
                </a>
              ) : productionDrawingPendingFile ? (
                <span className="quotes-production-drawing-pending">{productionDrawingPendingFile.name} — saves with quote</span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>

          {showCustomerManager && !hassanOrderCreateLayout && (
            <div className="quotes-create-subpanel">
              <div style={{ fontWeight: 700, marginBottom: 8 }}>Customers</div>
              <div style={{ display:'flex', gap:8, flexWrap:'wrap', alignItems:'center' }}>
                <input className="quotes-input" placeholder="Search customers" value={custSearch} onChange={e => setCustSearch(e.target.value)} />
                <div className="phone-group">
                  <select className="phone-prefix" value={custPrefix} onChange={e => setCustPrefix(e.target.value)}>
                    <option value="+260">+260 (ZM)</option>
                    <option value="+243">+243 (CD)</option>
                  </select>
                  <input className="phone-input" placeholder="Phone" value={custPhone} onChange={e => setCustPhone(e.target.value)} />
                </div>
                <input className="quotes-input" placeholder="Customer name" value={custName} onChange={e => setCustName(e.target.value)} />
                <button className={`action-button ${ENT_BTN_PRIMARY}`} type="button" onClick={async () => {
                  if (!custName.trim()) return;
                  const clean = String(custPhone||'').replace(/\s+/g, '');
                  const fullPhone = clean ? `${custPrefix}${clean.replace(/^\+?(260|243)/, '')}` : null;
                  try {
                    if (custPrefix === '+260' || (fullPhone && /^\+?260/.test(fullPhone))) {
                      assertZambiaNationalPhone(clean || fullPhone, custPrefix);
                    }
                  } catch (phoneErr) {
                    alert(phoneErr.message || phoneErr);
                    return;
                  }
                  const normalizedName = titleCaseWords(custName.trim());
                  const nameKey = canonicalName(normalizedName);
                  const phoneKey = normalizePhone(fullPhone);
                  const hasDupe = (quoteCustomers || []).some(c => {
                    const sameName = nameKey && canonicalName(c.name) === nameKey;
                    const samePhone = phoneKey && normalizePhone(c.phone) === phoneKey;
                    return sameName || samePhone;
                  });
                  if (hasDupe) {
                    alert('A quote customer with this name or phone already exists.');
                    return;
                  }
                  const payload = { name: normalizedName, phone: fullPhone, currency: quote.currency };
                  try {
                    await fetchQuotationWrite('create-customer', payload);
                    setCustName(''); setCustPhone(''); setCustPrefix('+260');
                    let qcs = [];
                    try {
                      qcs = await fetchQuotationRead('list-customers');
                    } catch {
                      qcs = await fallbackListCustomers();
                    }
                    const nextCustomers = (qcs || []).map(c => ({ ...c, name: titleCaseWords(c.name) }));
                    setQuoteCustomers(nextCustomers);
                    try { cacheSet(QUOTE_CUSTOMER_CATALOG_CACHE_KEY, nextCustomers, QUOTATION_CACHE_TTL_MS); } catch {}
                  } catch (e) {
                    alert('Add customer failed: ' + (e.message || e));
                  }
                }}>Add Customer</button>
              </div>
              <div style={{ marginTop: 8, maxHeight: 240, overflow: 'auto' }}>
                {(quoteCustomers||[])
                  .filter(c => {
                    const s = custSearch.trim().toLowerCase();
                    if (!s) return true; return (c.name||'').toLowerCase().includes(s) || (c.phone||'').toLowerCase().includes(s);
                  })
                  .map(c => (
                    <button key={c.id} className={`action-button ${ENT_BTN_PRIMARY}`} style={{ marginRight:6, marginBottom:6 }} onClick={() => setQuote(q => ({ ...q, customer_id: c.id, currency: c.currency || q.currency }))}>{c.name}</button>
                  ))}
              </div>
            </div>
          )}

          <div
            className={hassanOrderCreateLayout ? 'hassan-quote-create-product-block' : ''}
            style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}
          >
            {hassanOrderCreateLayout ? (
              <div className="hassan-quote-create-product-row">
                <input
                  className="quotes-input hassan-product-search"
                  placeholder={productionRouteMissing ? 'Select workshop route first' : 'Search quotation products (name / description)'}
                  value={addSearch}
                  onChange={e => setAddSearch(e.target.value)}
                  aria-label="Search quotation products"
                  disabled={locked || productionRouteMissing}
                  style={{ opacity: productionRouteMissing ? 0.65 : 1 }}
                />
                <div className="hassan-quote-create-product-row__vat" aria-label="Quote VAT and currency">
                  <div className="quotes-create-vat-wrap hassan-quote-meta__vat hassan-quote-toggle-field">
                    <span className="quotes-create-label">VAT</span>
                    <div
                      className="pos-currency-switch quotes-currency-switch quotes-vat-switch"
                      role="group"
                      aria-label="VAT rate"
                    >
                      <button
                        type="button"
                        className={vatChoice === 'exclusive' ? 'active' : ''}
                        onClick={() => setVatChoice('exclusive')}
                        aria-pressed={vatChoice === 'exclusive'}
                      >
                        <span className="pos-currency-symbol">0%</span>
                      </button>
                      <button
                        type="button"
                        className={vatChoice === 'vat16' ? 'active' : ''}
                        onClick={() => setVatChoice('vat16')}
                        aria-pressed={vatChoice === 'vat16'}
                      >
                        <span className="pos-currency-symbol">16%</span>
                      </button>
                    </div>
                  </div>
                  <div className="quotes-create-field hassan-quote-toggle-field hassan-quote-toggle-field--currency">
                    <span className="quotes-create-label hassan-toolbar-label-spacer" aria-hidden="true">VAT</span>
                    <div
                      className="pos-currency-switch quotes-currency-switch hassan-quote-meta__currency"
                      role="group"
                      aria-label="Currency"
                    >
                      <button
                        type="button"
                        className={quote.currency === 'K' ? 'active' : ''}
                        onClick={() => setQuote(q => ({ ...q, currency: 'K' }))}
                        aria-pressed={quote.currency === 'K'}
                      >
                        <span className="pos-currency-symbol">K</span>
                      </button>
                      <button
                        type="button"
                        className={quote.currency === '$' ? 'active' : ''}
                        onClick={() => setQuote(q => ({ ...q, currency: '$' }))}
                        aria-pressed={quote.currency === '$'}
                      >
                        <span className="pos-currency-symbol">$</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <input
                className="quotes-input"
                placeholder={productionRouteMissing ? 'Select workshop route first' : 'Search products to add (name/description)'}
                value={addSearch}
                onChange={e => setAddSearch(e.target.value)}
                aria-label="Search products to add"
                disabled={locked || productionRouteMissing}
                style={{ width: '100%', maxWidth: 480, opacity: productionRouteMissing ? 0.65 : 1 }}
              />
            )}
            {addSearch.trim() && (
              <div className="quotes-create-product-results">
                {(quoteProducts||[])
                  .filter(isActiveQuoteProduct)
                  .filter(p => {
                    const s = addSearch.trim().toLowerCase();
                    return (p.name||'').toLowerCase().includes(s) || (p.description||'').toLowerCase().includes(s);
                  })
                  .slice(0, 30)
                  .map(p => (
                    <div key={p.id} style={{ display:'flex', alignItems:'center', gap:8, padding:'4px 0' }}>
                      <div style={{ flex:1, display:'flex', alignItems:'center', gap:8 }}>
                        {p.image_url && <img src={p.image_url} alt="img" style={{ width:24, height:24, objectFit:'cover', borderRadius:4 }} />}
                        <span style={{ fontWeight: 600 }}>{p.name}</span>
                        {hassanOrderCreateLayout ? (
                          <span className="quotes-create-product-tag">Quote product</span>
                        ) : null}
                        <span style={{ color:'#8ab' }}>{p.unit_id ? normalizeUnitAbbreviation(units.find(u => u.id === p.unit_id)?.abbreviation, units.find(u => u.id === p.unit_id)?.name) : ''}</span>
                      </div>
                      <div style={{ color:'#8ab', minWidth:80, textAlign:'right' }}>{Number(p.price||0).toFixed(2)}</div>
                      <button className={`action-button ${ENT_BTN_PRIMARY}`} disabled={locked || productionRouteMissing} onClick={() => addItemFromQuoteProduct(p)}>Add</button>
                    </div>
                  ))}
                {false && hassanOrderCreateLayout && canManageProductionRouting && hassanAddSearchFloor2Results.map((g) => {
                  const aid = String(g.assemblyIds?.[0] || '');
                  const asm = floor2AssemblyById.get(aid);
                  const img = readWarehouseFloor2WipImageUrl(asm) || asm?.image_url || '';
                  const route = inferShowroomWorkshopRoute(asm);
                  return (
                    <div key={`f2-${aid}`} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                      {img ? (
                        <img src={img} alt="" style={{ width: 24, height: 24, objectFit: 'cover', borderRadius: 4 }} />
                      ) : null}
                      <div style={{ flex: 1 }}>
                        <span style={{ fontWeight: 600 }}>{g.familyBase}</span>
                        <span className="quotes-create-product-tag">Floor 2 WIP</span>
                        <span style={{ color: '#8ab', marginLeft: 8 }}>
                          on hand {g.totalQty} · {route}
                        </span>
                      </div>
                      <button
                        type="button"
                        className={`action-button ${ENT_BTN_PRIMARY}`}
                        disabled={locked || productionRouteMissing}
                        onClick={() => addItemFromFloor2(g)}
                      >
                        Add
                      </button>
                    </div>
                  );
                })}
                {!((quoteProducts||[]).some(p => {
                  if (!isActiveQuoteProduct(p)) return false;
                  const s = addSearch.trim().toLowerCase();
                  return s && ((p.name||'').toLowerCase().includes(s) || (p.description||'').toLowerCase().includes(s));
                })) && (
                  <div style={{ color:'#8ab' }}>No matching quotation products. Add them under Quotationer → Products.</div>
                )}
              </div>
            )}
          </div>

          {false && canManageProductionRouting && !hassanOrderCreateLayout && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 12 }}>
              <div style={{ fontWeight: 700, fontSize: 14 }}>Floor 2 WIP templates</div>
              <p style={{ margin: 0, color: '#64748b', fontSize: 13 }}>
                Same catalog as Floor 2 Products — search only. Stock can be 0; workshop must manufacture to Floor 2 before starting the order.
              </p>
              <input
                className="quotes-input"
                placeholder={productionRouteMissing ? 'Select workshop route first' : 'Search Floor 2 product or SKU'}
                value={floor2Search}
                onChange={(e) => setFloor2Search(e.target.value)}
                disabled={locked || productionRouteMissing}
                style={{ width: '100%', maxWidth: 480, opacity: productionRouteMissing ? 0.65 : 1 }}
              />
              {floor2Search.trim() && (
                <div className="quotes-create-product-results">
                  {floor2SearchResults.map((g) => {
                    const aid = String(g.assemblyIds?.[0] || '');
                    const asm = floor2AssemblyById.get(aid);
                    const img = readWarehouseFloor2WipImageUrl(asm) || asm?.image_url || '';
                    const route = inferShowroomWorkshopRoute(asm);
                    return (
                      <div key={aid} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0' }}>
                        {img ? (
                          <img src={img} alt="" style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 4 }} />
                        ) : null}
                        <div style={{ flex: 1 }}>
                          <span style={{ fontWeight: 600 }}>{g.familyBase}</span>
                          <span style={{ color: '#8ab', marginLeft: 8 }}>
                            Floor 2: {g.totalQty} · {route}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`action-button ${ENT_BTN_PRIMARY}`}
                          disabled={locked || productionRouteMissing}
                          onClick={() => addItemFromFloor2(g)}
                        >
                          Add
                        </button>
                      </div>
                    );
                  })}
                  {!floor2SearchResults.length && (
                    <div style={{ color: '#8ab' }}>No matching Floor 2 products</div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="quotes-table-wrap" style={tableWrapperStyle}>
            <table className="table quotes-table quotes-table--create-lines" style={{ borderCollapse: 'collapse', width: '100%', tableLayout: 'fixed', minWidth: isIpadProLayout ? 960 : 880 }}>
              <thead>
                <tr>
                  <th style={{ ...tableCellStyle, width: 'auto' }}>Item &amp; description</th>
                  <th style={{ ...tableCellStyle, width: '7.5%', textAlign: 'center' }}>Qty</th>
                  <th style={{ ...tableCellStyle, width: '11%', textAlign: 'center' }}>Unit</th>
                  <th style={{ ...tableCellStyle, width: '15%', textAlign: 'right' }}>Price</th>
                  <th style={{ ...tableCellStyle, width: '13%', textAlign: 'right' }}>Amount</th>
                  <th style={{ ...tableCellStyle, width: '52px', textAlign: 'center' }} aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {items.map(it => {
                  const currencyLabel = quote.currency || 'K';
                  const qtyValue = it.quantity === '' ? '' : it.quantity;
                  const unitPriceValue = it.unit_price === '' || it.unit_price == null ? '' : it.unit_price;
                  const lineTotal = (
                    resolveQuoteLineQuantity(it.quantity, it.unit_price) * Number(it.unit_price || 0)
                  ).toFixed(2);
                  const showUpholsteryMeta = canManageProductionRouting && productionRoute === 'upholstery';
                  const showCarpentryMeta = canManageProductionRouting && productionRoute === 'carpentry';
                  const showAluminumMeta = canManageProductionRouting && productionRoute === 'aluminum';
                  const allowLineImages = Boolean(
                    hassanOrderCreateLayout || showCarpentryMeta || showUpholsteryMeta || showAluminumMeta,
                  );
                  const lineImages = quoteLineImageList(it);
                  return (
                    <tr key={it.id} className="quotes-line-row">
                      <td style={tableCellStyle} className="quotes-line-item-cell">
                        <div className="quotes-line-cell">
                          <input
                            className="quotes-input quotes-input--slim quotes-line-name"
                            value={it.name || ''}
                            disabled={locked}
                            onChange={e => updateItem(it.id, { name: e.target.value })}
                            placeholder="Item name"
                          />
                          <textarea
                            className="quotes-textarea quotes-textarea--slim quotes-line-desc"
                            rows={2}
                            value={it.description || ''}
                            disabled={locked}
                            onChange={e => updateItem(it.id, { description: e.target.value })}
                            placeholder={
                              allowLineImages
                                ? 'Description — paste copied images here (multiple photos allowed)'
                                : 'Description'
                            }
                            onPaste={async (e) => {
                              if (locked || !allowLineImages) return;
                              const clip = e.clipboardData;
                              if (!clip) return;
                              const files = [];
                              const itemList = clip.items ? Array.from(clip.items) : [];
                              for (const part of itemList) {
                                if (part.type?.startsWith('image/')) {
                                  const f = part.getAsFile();
                                  if (f) files.push(f);
                                }
                              }
                              const fileList = clip.files ? Array.from(clip.files) : [];
                              for (const f of fileList) {
                                if (f?.type?.startsWith('image/')) files.push(f);
                              }
                              if (!files.length) return;
                              e.preventDefault();
                              try {
                                const uploaded = [];
                                for (const file of files) {
                                  const url = await uploadQuoteLineReferenceImageViaApi(
                                    currentQuoteId || 'draft',
                                    it.id,
                                    file,
                                  );
                                  if (url) uploaded.push(url);
                                }
                                const next = [...lineImages];
                                uploaded.forEach((url) => { if (!next.includes(url)) next.push(url); });
                                updateItem(it.id, {
                                  line_image_urls: next,
                                  line_image_url: next[0] || '',
                                });
                              } catch (err) {
                                alert(err?.message || 'Line image upload failed');
                              }
                            }}
                          />
                          {allowLineImages ? (
                            <div className="quotes-line-image-row" style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                              <label className={`action-button ${ENT_BTN_SECONDARY}`} style={{ cursor: locked ? 'not-allowed' : 'pointer' }}>
                                Line images
                                <input
                                  type="file"
                                  accept="image/*"
                                  multiple
                                  disabled={locked}
                                  style={{ display: 'none' }}
                                  onChange={async (e) => {
                                    const picked = Array.from(e.target.files || []);
                                    e.target.value = '';
                                    if (!picked.length || locked) return;
                                    try {
                                      const uploaded = [];
                                      for (const file of picked) {
                                        const url = await uploadQuoteLineReferenceImageViaApi(
                                          currentQuoteId || 'draft',
                                          it.id,
                                          file,
                                        );
                                        if (url) uploaded.push(url);
                                      }
                                      const next = [...lineImages];
                                      uploaded.forEach((url) => { if (!next.includes(url)) next.push(url); });
                                      updateItem(it.id, {
                                        line_image_urls: next,
                                        line_image_url: next[0] || '',
                                      });
                                    } catch (err) {
                                      alert(err?.message || 'Line image upload failed');
                                    }
                                  }}
                                />
                              </label>
                              {lineImages.map((url) => (
                                <QuoteLineImageThumb
                                  key={url}
                                  url={url}
                                  onRemove={locked ? undefined : (removeUrl) => {
                                    const next = lineImages.filter((u) => u !== removeUrl);
                                    updateItem(it.id, {
                                      line_image_urls: next,
                                      line_image_url: next[0] || '',
                                    });
                                  }}
                                />
                              ))}
                            </div>
                          ) : null}
                          {(showUpholsteryMeta || showCarpentryMeta || showAluminumMeta) ? (
                            <div className="quotes-line-upholstery-spec-row">
                              <QuoteLineDimensionSets
                                item={it}
                                locked={locked}
                                onPatch={(patch) => updateItem(it.id, patch)}
                              />
                              {showUpholsteryMeta ? (
                                <QuoteLineAccessorySubcategoryFields
                                  item={it}
                                  locked={locked}
                                  onPatch={(patch) => updateItem(it.id, patch)}
                                />
                              ) : null}
                            </div>
                          ) : null}
                          {showAluminumMeta ? (
                            <>
                              <div className="quotes-line-meta-grid quotes-line-meta-grid--carpentry">
                                <label className="quotes-line-meta-field">
                                  <span className="quotes-line-meta-label">Thickness</span>
                                  <select
                                    className="quotes-select quotes-select--slim quotes-line-meta-control"
                                    value={it.aluminum_thickness_mm || ''}
                                    disabled={locked}
                                    onChange={e => updateItem(it.id, { aluminum_thickness_mm: e.target.value })}
                                    aria-label="Aluminum thickness mm"
                                  >
                                    <option value="">—</option>
                                    {ALUMINUM_THICKNESS_MM_OPTIONS.map((opt) => (
                                      <option key={opt} value={opt}>{opt}</option>
                                    ))}
                                  </select>
                                </label>
                                <label className="quotes-line-meta-field">
                                  <span className="quotes-line-meta-label">Color</span>
                                  <input
                                    className="quotes-input quotes-input--slim quotes-line-meta-control"
                                    value={it.color_code || ''}
                                    disabled={locked}
                                    onChange={e => updateItem(it.id, { color_code: e.target.value })}
                                    placeholder="RAL 9010"
                                    aria-label="Color code optional"
                                  />
                                </label>
                              </div>
                              <div className="quotes-line-accessories-block">
                                <div className="quotes-line-accessories-head">
                                  <span className="quotes-line-meta-label">Accessories</span>
                                  <button
                                    type="button"
                                    className={`quotes-accessories-toggle-btn${openAccessoryLineId === it.id ? ' active' : ''}`}
                                    disabled={locked}
                                    onClick={() => setOpenAccessoryLineId(prev => prev === it.id ? '' : it.id)}
                                  >
                                    {openAccessoryLineId === it.id
                                      ? 'Hide Accessories ▲'
                                      : `Select Accessories (${normalizeQuoteItemAccessories(it.accessories).length}) ▼`}
                                  </button>
                                  <button
                                    type="button"
                                    className={`action-button quotes-accessories-toggle-btn ${ENT_BTN_SECONDARY}`}
                                    disabled={locked || aluminumAccessorySuggestBusy === it.id}
                                    onClick={() => loadAluminumAccessorySuggestions(it.id, it.name)}
                                  >
                                    {aluminumAccessorySuggestBusy === it.id ? 'Searching…' : 'Suggest (AI)'}
                                  </button>
                                </div>
                                {normalizeQuoteItemAccessories(it.accessories).length > 0 ? (
                                  <div className="quotes-accessories-chips">
                                    {normalizeQuoteItemAccessories(it.accessories).map((acc) => (
                                      <span key={acc} className="quotes-accessory-chip">
                                        <span>{acc}</span>
                                        {!locked ? (
                                          <button
                                            type="button"
                                            className="quotes-accessory-chip-remove"
                                            onClick={() => removeAccessoryFromItem(it.id, acc)}
                                            aria-label={`Remove ${acc}`}
                                            title={`Remove ${acc}`}
                                          >
                                            ×
                                          </button>
                                        ) : null}
                                      </span>
                                    ))}
                                  </div>
                                ) : null}
                                {openAccessoryLineId === it.id && !locked ? (
                                  <div className="quotes-accessories-dropdown-panel">
                                    <input
                                      type="text"
                                      className="quotes-input quotes-input--slim quotes-accessories-search"
                                      placeholder="Search aluminum accessories…"
                                      value={accessorySearchByLine[it.id] || ''}
                                      onChange={(e) => setAccessorySearchByLine(prev => ({ ...prev, [it.id]: e.target.value }))}
                                    />
                                    <div className="quotes-accessories-groups">
                                      {aluminumAccessoryGroupsForLine(it.id).map((group) => {
                                        const q = String(accessorySearchByLine[it.id] || '').trim().toLowerCase();
                                        const selectedSet = new Set(
                                          normalizeQuoteItemAccessories(it.accessories).map(a => a.toLowerCase()),
                                        );
                                        const visibleItems = group.items.filter((item) =>
                                          !q
                                          || item.toLowerCase().includes(q)
                                          || group.category.toLowerCase().includes(q),
                                        );
                                        if (!visibleItems.length) return null;
                                        return (
                                          <div key={group.category} className="quotes-accessories-group">
                                            <div className="quotes-accessories-group-title">{group.category}</div>
                                            <div className="quotes-accessories-group-list">
                                              {visibleItems.map((acc) => {
                                                const isAdded = selectedSet.has(acc.toLowerCase());
                                                return (
                                                  <div
                                                    key={acc}
                                                    className={`quotes-accessory-option${isAdded ? ' is-added' : ''}`}
                                                  >
                                                    <span className="quotes-accessory-option-name">{acc}</span>
                                                    <button
                                                      type="button"
                                                      className={`quotes-accessory-add-btn${isAdded ? ' added' : ''}`}
                                                      onClick={() => (
                                                        isAdded
                                                          ? removeAccessoryFromItem(it.id, acc)
                                                          : addAccessoryToItem(it.id, acc)
                                                      )}
                                                      title={isAdded ? `Remove ${acc}` : `Include ${acc}`}
                                                      aria-label={isAdded ? `Remove ${acc}` : `Include ${acc}`}
                                                    >
                                                      {isAdded ? '✓' : '+'}
                                                    </button>
                                                  </div>
                                                );
                                              })}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>
                                ) : null}
                              </div>
                            </>
                          ) : null}
                        </div>
                      </td>
                      <td style={{ ...tableCellStyle, textAlign: 'center' }} className="quotes-line-qty-cell">
                        <input
                          className="quotes-input quotes-input--slim quotes-line-qty"
                          type="text"
                          inputMode="decimal"
                          pattern="[0-9]*"
                          value={qtyValue}
                          disabled={locked}
                          onChange={e => {
                            const quantity = e.target.value;
                            const nextQty = resolveQuoteLineQuantity(quantity, it.unit_price);
                            const resized = readQuoteDimensionSets(it, nextQty);
                            updateItem(it.id, {
                              quantity,
                              ...applyQuoteDimensionSetsToLineFields(resized),
                            });
                          }}
                          onWheel={e => e.preventDefault()}
                          onWheelCapture={e => e.preventDefault()}
                          placeholder="0"
                          aria-label="Quantity"
                        />
                      </td>
                      <td style={{ ...tableCellStyle, textAlign: 'center' }} className="quotes-line-unit-cell">
                        <select
                          className="quotes-select quotes-select--slim quotes-line-unit"
                          value={it.unit_id || ''}
                          disabled={locked}
                          onChange={e => updateItem(it.id, { unit_id: e.target.value })}
                          aria-label="Unit"
                        >
                          <option value="">Unit</option>
                          {units.map(u => (
                            <option key={u.id} value={u.id}>{hassanQuoteUnitDisplayLabel(u)}</option>
                          ))}
                        </select>
                      </td>
                      <td style={{ ...tableCellStyle, textAlign: 'right' }} className="quotes-line-price-cell">
                        {!locked ? (
                          <div className="quotes-line-price-wrap">
                            <span className="quotes-line-price-prefix">{currencyLabel}</span>
                            <input
                              className="quotes-input quotes-input--slim price-inline-input quotes-line-price"
                              type="number"
                              value={unitPriceValue}
                              disabled={locked}
                              onChange={e => updateItem(it.id, { unit_price: e.target.value })}
                              onWheelCapture={e => e.preventDefault()}
                              placeholder="0.00"
                              aria-label="Unit price"
                            />
                          </div>
                        ) : (
                          <div className="quotes-line-amount-readonly">
                            <span className="quotes-line-currency">{currencyLabel}</span>
                            <span>{unitPriceValue === '' ? '0.00' : Number(unitPriceValue || 0).toFixed(2)}</span>
                          </div>
                        )}
                      </td>
                      <td
                        style={{ ...tableCellStyle, textAlign: 'right' }}
                        className="quotes-line-amount-cell"
                      >
                        <div className="quotes-line-amount-readonly quotes-line-amount-total">
                          <span className="quotes-line-currency">{currencyLabel}</span>
                          <span>{lineTotal}</span>
                        </div>
                      </td>
                      <td
                        style={{ ...tableCellStyle, textAlign: 'center' }}
                        className="quotes-line-actions-cell"
                      >
                        {!locked ? (
                          <button
                            type="button"
                            className="danger-button quotes-line-delete"
                            disabled={locked}
                            onClick={() => removeItem(it.id)}
                            title="Remove line"
                            aria-label="Remove line"
                          >
                            <FaTrashAlt size={12} />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="quotes-totals-bar" role="status" aria-live="polite">
            <div className="quotes-totals-bar-inner">
              <span><span className="quotes-totals-label">Subtotal</span> {subtotal.toFixed(2)}</span>
              <span className="quotes-totals-sep" aria-hidden="true" />
              <span><span className="quotes-totals-label">Discount</span> {discount.toFixed(2)}</span>
              <span className="quotes-totals-sep" aria-hidden="true" />
              <span>
                <span className="quotes-totals-label">VAT</span> {vatAmount.toFixed(2)}
                {vatChoice === 'vat16' ? ' @ 16%' : ' @ 0%'}
              </span>
              <span className="quotes-totals-sep" aria-hidden="true" />
              <span className="quotes-totals-total">
                <span className="quotes-totals-label">Total</span> {total.toFixed(2)}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap:'wrap' }}>
            {!locked && (
              <button
                className={`action-button ${ENT_BTN_PRIMARY}`}
                style={{ minWidth: 140 }}
                disabled={saving || productionRouteMissing}
                title={productionRouteMissing ? 'Select workshop route first' : undefined}
                onClick={saveQuote}
              >
                {isEditing ? 'Update Quote' : 'Create Quote'}
              </button>
            )}
          </div>
    </div>
  );
}

function QuoteDescriptionDialog({ open, value, onClose, onSave }) {
  const [draft, setDraft] = React.useState('');

  React.useEffect(() => {
    if (!open) return;
    setDraft(htmlToEditableText(value));
  }, [open, value]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="quote-desc-dialog-overlay" onClick={onClose}>
      <div className="quote-desc-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Edit description">
        <textarea
          className="quote-desc-dialog-editor"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
          placeholder="Description"
          autoFocus
        />
        <div className="quote-desc-dialog-footer">
          <button type="button" className="quote-desc-dialog-cancel" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="quote-desc-dialog-save"
            onClick={() => onSave(draft)}
          >
            Save
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

function QuotesCustomersView({ onBackHome }) {
  const tableCellStyle = { border: '1px solid #c9d3df', padding: '8px 10px' };
  const canDelete = canDeleteQuotationData(readLocalUser());
  const [list, setList] = React.useState([]);
  const [search, setSearch] = React.useState('');
  const [name, setName] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [prefix, setPrefix] = React.useState('+260');
  const [address, setAddress] = React.useState('');
  const [city, setCity] = React.useState('');
  const [country, setCountry] = React.useState('Zambia');
  const [tpin, setTpin] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [selectedId, setSelectedId] = React.useState('');
  const [editingId, setEditingId] = React.useState('');
  const [loadError, setLoadError] = React.useState('');

  const DEFAULT_CURRENCY = 'K';

  const splitPhone = React.useCallback((s) => {
    const str = String(s || '');
    if (/^\+?260/.test(str)) return { prefix: '+260', phone: str.replace(/^\+?260/, '') };
    if (/^\+?243/.test(str)) return { prefix: '+243', phone: str.replace(/^\+?243/, '') };
    return { prefix: '+260', phone: str.replace(/^\+?/, '') };
  }, []);

  const load = React.useCallback(async () => {
    try {
      const cached = cacheGet(QUOTE_CUSTOMER_CATALOG_CACHE_KEY);
      if (Array.isArray(cached)) setList(cached);
    } catch {}

    let rows = null;
    let err = null;
    try {
      const { data, error } = await db
        .from('quote_customers')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      rows = data || [];
    } catch (dbErr) {
      err = dbErr;
      try {
        rows = await fetchQuotationRead('list-customers');
      } catch (readErr) {
        err = readErr;
      }
    }

    if (Array.isArray(rows)) {
      const nextList = rows.map(r => ({ ...r, name: titleCaseWords(r.name) }));
      setList(nextList);
      try { cacheSet(QUOTE_CUSTOMER_CATALOG_CACHE_KEY, nextList, QUOTATION_CACHE_TTL_MS); } catch {}
      setLoadError('');
      return;
    }

    setLoadError(err?.message || 'Unable to load quote customers.');
  }, []);

  React.useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    if (!name) return;
    setSaving(true);
    try {
      const clean = String(phone || '').replace(/\s+/g, '');
      const fullPhone = clean ? `${prefix}${clean.replace(/^\+?(260|243)/, '')}` : null;
      if (prefix === '+260' || (fullPhone && /^\+?260/.test(fullPhone))) {
        assertZambiaNationalPhone(clean || fullPhone, prefix);
      }
      const normalizedName = titleCaseWords(name);
      const nameKey = canonicalName(normalizedName);
      const phoneKey = normalizePhone(fullPhone);
      const hasDupe = (list || []).some(r => {
        if (editingId && String(r.id) === String(editingId)) return false;
        const sameName = nameKey && canonicalName(r.name) === nameKey;
        const samePhone = phoneKey && normalizePhone(r.phone) === phoneKey;
        return sameName || samePhone;
      });
      if (hasDupe) {
        alert('A quote customer with this name or phone already exists.');
        setSaving(false);
        return;
      }
      const row = { name: normalizedName, phone: fullPhone, currency: DEFAULT_CURRENCY, address: address || null, city: city || null, country: country || null, tpin: tpin || null };
      if (editingId) {
        const { error } = await db.from('quote_customers').update(row).eq('id', editingId);
        if (error) throw error;
      } else {
        await fetchQuotationWrite('create-customer', row);
      }
      setEditingId(''); setSelectedId('');
      setName(''); setPhone(''); setPrefix('+260'); setAddress(''); setCity(''); setCountry('Zambia'); setTpin('');
      await load();
    } catch (e) {
      alert('Save failed: ' + (e.message || e));
    } finally { setSaving(false); }
  };

  const startEditSelected = (id) => {
    const targetId = id || selectedId;
    if (!targetId) return;
    const rec = (list || []).find(r => r.id === targetId);
    if (!rec) return;
    if (!window.confirm('Edit this customer?')) return;
    setSelectedId(targetId);
    setEditingId(targetId);
    setName(titleCaseWords(rec.name || ''));
    const ph = splitPhone(rec.phone || '');
    setPrefix(ph.prefix);
    setPhone(ph.phone);
    setAddress(rec.address || '');
    setCity(rec.city || '');
    setCountry(rec.country || 'Zambia');
    setTpin(rec.tpin || '');
  };

  const cancelEdit = () => {
    setEditingId('');
    setSelectedId('');
    setName(''); setPhone(''); setPrefix('+260'); setAddress(''); setCity(''); setCountry('Zambia'); setTpin('');
  };

  const deleteSelected = async (id) => {
    const targetId = id || selectedId;
    if (!targetId) return;
    if (!window.confirm('Delete this quote customer? This cannot be undone.')) return;
    try {
      const { error } = await db.from('quote_customers').delete().eq('id', targetId);
      if (error) throw error;
      setSelectedId('');
      setEditingId('');
      await load();
    } catch (e) {
      alert('Delete failed: ' + (e.message || e));
    }
  };

  const filtered = (list || []).filter(r => {
    const sRaw = search.trim();
    const s = sRaw.toLowerCase();
    if (!s) return true;
    const safe = (x) => String(x||'').toLowerCase();
    const digits = (x) => String(x||'').replace(/\D+/g, '');
    const sDigits = digits(sRaw);
    return (
      safe(r.name).includes(s) ||
      safe(r.phone).includes(s) ||
      (!!sDigits && digits(r.phone).includes(sDigits))
    );
  });

  return (
    <div className="quotes-page quotes-customers-page">
      <div className="quotes-header">
        <h2 className="quotes-title">Quote Customers</h2>
      </div>
      {!!loadError && (
        <div style={{ color: '#c62828', marginBottom: 8 }}>
          {loadError}
        </div>
      )}
      <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:8, flexWrap:'wrap' }}>
        <div style={{ color:'#64748b' }}>Showing {(list||[]).length}</div>
      </div>
      <form onSubmit={add} className="quotes-customers-form">
        <input className="quotes-input" placeholder="Name" value={name} onChange={e => setName(e.target.value)} />
        <div className="phone-group">
          <select className="phone-prefix" value={prefix} onChange={e => setPrefix(e.target.value)}>
            <option value="+260">+260 (ZM)</option>
            <option value="+243">+243 (CD)</option>
          </select>
          <input className="phone-input" placeholder="Phone" value={phone} onChange={e => setPhone(e.target.value)} />
        </div>
        <input className="quotes-input" placeholder="Address" value={address} onChange={e => setAddress(e.target.value)} />
        <div className="city-group">
          <select className="city-country" value={country} onChange={e => setCountry(e.target.value)}>
            <option value="Zambia">Zambia</option>
            <option value="Congo">Congo</option>
          </select>
          <input className="city-input" placeholder="City" value={city} onChange={e => setCity(e.target.value)} />
        </div>
        <input className="quotes-input" placeholder="TPIN" value={tpin} onChange={e => setTpin(e.target.value)} />
        <div className="quotes-customers-actions">
          {editingId ? (
            <>
              <button className={`action-button ${ENT_BTN_PRIMARY}`} disabled={saving} type="submit">Save Changes</button>
              <button type="button" className="danger-button" onClick={cancelEdit}>Cancel Edit</button>
            </>
          ) : (
            <button className={`action-button ${ENT_BTN_PRIMARY}`} disabled={saving} type="submit">Add</button>
          )}
        </div>
      </form>
      <div className="table-container quotes-table-wrap">
        <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom:8, flexWrap:'wrap' }}>
          <div style={{ color:'#64748b' }}>Showing {filtered.length} of {list.length}</div>
          <input
            className="quotes-input"
            style={{ flex: '1 1 220px', minWidth: 0, maxWidth: '100%' }}
            placeholder="Search customers (name or phone)"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <table className="table quotes-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr>
              <th style={{ ...tableCellStyle, minWidth: 180 }}>Name</th>
              <th style={tableCellStyle}>Phone</th>
              <th style={tableCellStyle}>Currency</th>
              <th style={tableCellStyle}>City</th>
              <th style={tableCellStyle}>Country</th>
              <th style={tableCellStyle}>TPIN</th>
              <th style={tableCellStyle}>Created</th>
              <th style={{ ...tableCellStyle, width: '5.5cm' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(r => (
              <tr key={r.id}
                  onClick={() => setSelectedId(r.id)}
                  style={{ cursor:'pointer', background: selectedId === r.id ? 'rgba(21,101,192,0.06)' : undefined }}>
                <td style={{ ...tableCellStyle, minWidth: 180 }}>{r.name}</td>
                <td style={tableCellStyle}>{r.phone || '-'}</td>
                <td style={tableCellStyle}>{r.currency || 'K'}</td>
                <td style={tableCellStyle}>{r.city || '-'}</td>
                <td style={tableCellStyle}>{r.country || '-'}</td>
                <td style={tableCellStyle}>{r.tpin || '-'}</td>
                <td style={tableCellStyle}>{new Date(r.created_at).toLocaleString()}</td>
                <td style={{ ...tableCellStyle, width: '5.5cm' }}>
                  <div className="quotes-table-actions">
                    <button className={`action-button ${ENT_BTN_PRIMARY}`} onClick={(e) => { e.stopPropagation(); startEditSelected(r.id); }}>Edit</button>
                    {canDelete && (
                      <button className="danger-button" onClick={(e) => { e.stopPropagation(); deleteSelected(r.id); }}>Delete</button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const EMPTY_QUOTE_PRODUCT_FORM = { name: '', description: '', price: '', currency: 'K', unit_id: '' };

function QuoteProductsView({ onBackHome }) {
  const tableCellStyle = { border: '1px solid #c9d3df', padding: '8px 10px' };
  const canDelete = canDeleteQuotationData(readLocalUser());
  const [units, setUnits] = React.useState([]);
  const [products, setProducts] = React.useState([]);
  const [form, setForm] = React.useState(() => ({ ...EMPTY_QUOTE_PRODUCT_FORM }));
  const [editingId, setEditingId] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [saveNotice, setSaveNotice] = React.useState('');
  const [saveError, setSaveError] = React.useState('');
  const [loading, setLoading] = React.useState(true);
  const [tableSearch, setTableSearch] = React.useState('');
  const [descDialogOpen, setDescDialogOpen] = React.useState(false);
  const descriptionPreview = htmlToPlainPreview(form.description);

  React.useEffect(() => {
    let cancelled = false;
    async function loadInitial() {
      try {
        const cachedUnits = cacheGet(QUOTE_UNIT_CATALOG_CACHE_KEY);
        const cachedProducts = cacheGet(QUOTE_PRODUCT_CATALOG_CACHE_KEY);
        const hasCachedProducts = Array.isArray(cachedProducts);
        if (Array.isArray(cachedUnits)) setUnits(filterHassanQuoteUnits(cachedUnits));
        if (hasCachedProducts) setProducts(cachedProducts);
        setLoading(!hasCachedProducts);
      } catch {
        setLoading(true);
      }
      if (!cancelled) {
        const nextUnits = await loadHassanQuoteUnitCatalog();
        setUnits(nextUnits);
        try { cacheSet(QUOTE_UNIT_CATALOG_CACHE_KEY, nextUnits, QUOTATION_CACHE_TTL_MS); } catch {}
      }
      await fetchProducts('', cancelled);
    }
    loadInitial();
    return () => { cancelled = true; };
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => { fetchProducts(tableSearch, cancelled); }, 300);
    return () => { cancelled = true; clearTimeout(t); };
  }, [tableSearch]);

  async function fetchProducts(query, cancelled) {
    const s = String(query || '').trim();
    if (!cancelled) {
      if (!s) {
        try {
          const cachedProducts = cacheGet(QUOTE_PRODUCT_CATALOG_CACHE_KEY);
          if (Array.isArray(cachedProducts)) {
            setProducts(cachedProducts);
            setLoading(false);
          } else {
            setLoading(true);
          }
        } catch {
          setLoading(true);
        }
      } else {
        setLoading(true);
      }
    }
    try {
      let p = [];
      try {
        p = await fetchQuotationRead('list-products', { q: s, limit: '200' });
      } catch {
        p = await fallbackListProducts(s, 200);
      }
      if (!cancelled) {
        const nextProducts = p || [];
        setProducts(nextProducts);
        if (!s) {
          try { cacheSet(QUOTE_PRODUCT_CATALOG_CACHE_KEY, nextProducts, QUOTATION_CACHE_TTL_MS); } catch {}
        }
      }
    } finally { if (!cancelled) setLoading(false); }
  }

  const save = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (saving) return;
    if (!form.name) return;
    const wasEdit = Boolean(editingId);
    setSaving(true);
    setSaveNotice('');
    setSaveError('');
    try {
      const payload = {
        name: form.name,
        price: Number(form.price || 0),
        unit_id: form.unit_id ? form.unit_id : null,
        description: form.description ?? '',
      };
      if (editingId) {
        await fetchQuotationWrite('update-product', { id: editingId, ...payload });
      } else {
        await fetchQuotationWrite('create-product', payload);
      }
      invalidateQuoteProductCatalogCache();
      setEditingId('');
      setForm({ ...EMPTY_QUOTE_PRODUCT_FORM });
      setDescDialogOpen(false);
      setSaveNotice(wasEdit ? 'Product updated.' : 'Product added.');
      try {
        await fetchProducts(tableSearch);
      } catch {
        /* write already succeeded */
      }
    } catch (e2) {
      setSaveError((wasEdit ? 'Update' : 'Save') + ' failed: ' + (e2.message || e2));
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (product, { openDescription = false } = {}) => {
    setSaveNotice('');
    setSaveError('');
    setEditingId(product.id);
    setForm({
      name: product.name || '',
      description: product.description || '',
      price: product.price == null ? '' : String(product.price),
      currency: 'K',
      unit_id: product.unit_id == null ? '' : String(product.unit_id),
    });
    if (openDescription) setDescDialogOpen(true);
  };

  const cancelEdit = () => {
    setEditingId('');
    setForm({ ...EMPTY_QUOTE_PRODUCT_FORM });
    setSaveError('');
    setSaveNotice('');
  };

  const toggleActive = async (id, active) => {
    try {
      await fetchQuotationWrite('update-product', { id, active: !active });
      invalidateQuoteProductCatalogCache();
      await fetchProducts(tableSearch);
    } catch (e2) {
      alert('Update failed: ' + (e2.message || e2));
    }
  };

  const deleteProduct = async (id) => {
    if (!window.confirm('Delete this quote product? This cannot be undone.')) return;
    try {
      const { error } = await db.from('quotation_products').delete().eq('id', id);
      if (error) throw error;
      invalidateQuoteProductCatalogCache();
      await fetchProducts(tableSearch);
    } catch (e) {
      alert('Delete failed. If this product is referenced by existing quotation items, deactivate it instead.\n\nDetails: ' + (e.message || e));
    }
  };

  const filteredProducts = products.filter(p => {
    const s = tableSearch.trim().toLowerCase();
    if (!s) return true;
    const unitName = units.find(u => u.id === p.unit_id)?.name || '';
    return (
      (p.name || '').toLowerCase().includes(s) ||
      (p.description || '').toLowerCase().includes(s) ||
      unitName.toLowerCase().includes(s)
    );
  });

  return (
    <div className="quotes-page quotes-products-page">
      <div className="quotes-header">
        <h2 className="quotes-title" style={{ margin: 0 }}>Quote Products</h2>
      </div>

      {saveNotice ? <div style={{ color: '#166534', marginBottom: 8 }}>{saveNotice}</div> : null}
      {saveError ? <div style={{ color: '#c62828', marginBottom: 8 }}>{saveError}</div> : null}
      <form className="quotes-products-form-row" onSubmit={save}>
        <input
          className="quotes-field-5cm"
          placeholder="Name"
          value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })}
        />
        <button
          type="button"
          className={`quotes-field-5cm quotes-field-5cm--description${descriptionPreview ? '' : ' is-empty'}`}
          onClick={() => setDescDialogOpen(true)}
          aria-label="Edit description"
        >
          <span className="quotes-field-preview">
            {descriptionPreview || 'Description'}
          </span>
        </button>
        <input
          className="quotes-field-5cm"
          placeholder="Price"
          type="number"
          value={form.price}
          onChange={e => setForm({ ...form, price: e.target.value })}
        />
        <div
          className="pos-currency-switch quotes-currency-switch hassan-quote-meta__currency quotes-products-form-row__currency"
          role="group"
          aria-label="Currency"
        >
          <button
            type="button"
            className={form.currency === 'K' ? 'active' : ''}
            onClick={() => setForm({ ...form, currency: 'K' })}
            aria-pressed={form.currency === 'K'}
          >
            <span className="pos-currency-symbol">K</span>
          </button>
          <button
            type="button"
            className={form.currency === '$' ? 'active' : ''}
            onClick={() => setForm({ ...form, currency: '$' })}
            aria-pressed={form.currency === '$'}
          >
            <span className="pos-currency-symbol">$</span>
          </button>
        </div>
        <select
          className="quotes-field-5cm quotes-field-5cm--select"
          value={form.unit_id}
          onChange={e => setForm({ ...form, unit_id: e.target.value })}
          aria-label="Unit of measure"
        >
          <option value="">No Unit</option>
          {units.map(u => (
            <option key={u.id} value={u.id}>
              {hassanQuoteUnitDisplayLabel(u)}
            </option>
          ))}
        </select>
        <button className={`action-button quotes-submit-5cm ${ENT_BTN_PRIMARY}`} type="submit" disabled={saving}>
          {saving ? 'Saving…' : (editingId ? 'Save Changes' : 'Add')}
        </button>
        {editingId ? (
          <button type="button" className="danger-button quotes-submit-5cm" onClick={cancelEdit}>
            Cancel Edit
          </button>
        ) : null}
      </form>

      <QuoteDescriptionDialog
        open={descDialogOpen}
        value={form.description}
        onClose={() => setDescDialogOpen(false)}
        onSave={(html) => {
          setForm((prev) => ({ ...prev, description: html }));
          setDescDialogOpen(false);
        }}
      />

      {(loading && products.length === 0) ? <div style={{ color: '#64748b', marginTop: 12 }}>Loading...</div> : (
        <div className="table-container quotes-table-wrap" style={{ marginTop: 12 }}>
          <div style={{ display:'flex', alignItems:'center', gap:10, marginBottom: 8, flexWrap:'wrap' }}>
            <div style={{ color:'#64748b' }}>Showing {filteredProducts.length} of {products.length}</div>
            <input
              className="quotes-input"
              style={{ flex: '1 1 220px', minWidth: 0, maxWidth: '100%' }}
              placeholder="Filter table (name, unit, description)"
              value={tableSearch}
              onChange={e => setTableSearch(e.target.value)}
            />
          </div>
          <table className="table quotes-table" style={{ borderCollapse: 'collapse', width: '100%' }}>
            <thead>
              <tr>
                <th style={tableCellStyle}>Name</th>
                <th style={tableCellStyle}>Unit</th>
                <th style={{ ...tableCellStyle, textAlign: 'right' }}>Price</th>
                <th style={tableCellStyle}>Description</th>
                <th style={tableCellStyle}>Active</th>
                <th style={{ ...tableCellStyle, width: '5.5cm' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredProducts.map(p => (
                  <tr key={p.id}>
                    <td style={tableCellStyle}>{p.name}</td>
                    <td style={tableCellStyle}>{hassanQuoteUnitDisplayLabel(units.find(u => u.id === p.unit_id)) || '-'}</td>
                    <td style={{ ...tableCellStyle, textAlign: 'right' }}>{Number(p.price || 0).toFixed(2)}</td>
                    <td
                      style={{ ...tableCellStyle, cursor: 'pointer' }}
                      onClick={() => startEdit(p, { openDescription: true })}
                      title="Edit description"
                    >
                      {htmlToPlainPreview(p.description) || '-'}
                    </td>
                    <td style={tableCellStyle}>{p.active ? 'Yes' : 'No'}</td>
                    <td style={{ ...tableCellStyle, width: '5.5cm' }}>
                      <div className="quotes-table-actions">
                        <button type="button" className={`action-button quotes-action-btn-5cm ${ENT_BTN_PRIMARY}`} onClick={() => startEdit(p)}>
                          Edit
                        </button>
                        <button type="button" className={`action-button quotes-action-btn-5cm ${ENT_BTN_PRIMARY}`} onClick={() => toggleActive(p.id, p.active)}>
                          {p.active ? 'Deactivate' : 'Activate'}
                        </button>
                        {canDelete && (
                          <button type="button" className="portal-btn-delete quotes-action-btn-5cm" onClick={() => deleteProduct(p.id)}>
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

