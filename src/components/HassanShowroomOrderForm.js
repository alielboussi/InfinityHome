import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createShowroomQuoteAndSend } from '../services/showroomQuoteApi';
import { uploadQuoteLineReferenceImageViaApi } from '../services/quoteProductionApi';
import { floor2StockAsFlatGroups } from '../utils/warehouseFloor2StockGroups';
import { inferShowroomWorkshopRoute } from '../utils/quoteShowroomOrder';
import { fetchCarpentryCatalog, fetchCarpentryFloorRuns, getCachedCarpentryCatalog, getCachedCarpentryFloorRuns } from '../services/carpentryCatalogApi';
import { readWarehouseFloor2WipImageUrl } from '../utils/warehouseFloor2WipImage';
import WarehouseFloor2WipThumbnail from './WarehouseFloor2WipThumbnail';

const WORKSHOP_OPTIONS = [
  { id: 'upholstery', label: 'Upholstery' },
  { id: 'carpentry', label: 'Carpentry' },
  { id: 'aluminum', label: 'Aluminum' },
];

function newCustomId() {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

async function collectPastedImageFiles(clip) {
  const files = [];
  const itemList = clip?.items ? Array.from(clip.items) : [];
  for (const part of itemList) {
    if (part.type?.startsWith('image/')) {
      const f = part.getAsFile();
      if (f) files.push(f);
    }
  }
  const fileList = clip?.files ? Array.from(clip.files) : [];
  for (const f of fileList) {
    if (f?.type?.startsWith('image/')) files.push(f);
  }
  const seen = new Set();
  return files.filter((f) => {
    const key = `${f.name}-${f.size}-${f.lastModified}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function LinePhotos({ urls, onRemove, onPaste, disabled }) {
  return (
    <div
      className="hassan-showroom-photos"
      onPaste={disabled ? undefined : onPaste}
      tabIndex={0}
    >
      <div className="hassan-showroom-photos__hint">Paste photos here (Ctrl+V). Multiple photos allowed.</div>
      <div className="hassan-showroom-photos__row">
        {(urls || []).map((url) => (
          <span key={url} className="hassan-showroom-photos__thumb">
            <img src={url} alt="" />
            <button
              type="button"
              className="hassan-showroom-photos__remove"
              aria-label="Remove photo"
              onClick={() => onRemove(url)}
              disabled={disabled}
            >
              ×
            </button>
          </span>
        ))}
      </div>
    </div>
  );
}

export default function HassanShowroomOrderForm({ onDonePath = '/orders', sourceMode = 'floor2' }) {
  const navigate = useNavigate();
  const isNewProduct = sourceMode === 'new';
  const [loading, setLoading] = useState(!isNewProduct);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [floor2Stock, setFloor2Stock] = useState([]);
  const [assemblyById, setAssemblyById] = useState(new Map());
  const [cart, setCart] = useState([]);
  const [busy, setBusy] = useState(false);
  const [workshopRoute, setWorkshopRoute] = useState('');

  const load = useCallback(async () => {
    if (isNewProduct) return;
    setLoading(true);
    setError('');
    try {
      const [catalog, runs] = await Promise.all([
        fetchCarpentryCatalog({ forceFresh: true }),
        fetchCarpentryFloorRuns({ forceFresh: true }),
      ]);
      const map = new Map();
      (catalog?.candidates || []).forEach((a) => { if (a?.id) map.set(String(a.id), a); });
      (catalog?.carpentryProducts || []).forEach((a) => { if (a?.id) map.set(String(a.id), { ...map.get(String(a.id)), ...a }); });
      (catalog?.upholsteryProducts || []).forEach((a) => { if (a?.id) map.set(String(a.id), { ...map.get(String(a.id)), ...a }); });
      const stockById = new Map();
      (runs?.floor2Stock || []).forEach((row) => {
        const aid = String(row.assembly_id || '');
        if (!aid) return;
        stockById.set(aid, { ...row, assembly_id: aid, quantity: Math.max(0, Number(row.quantity) || 0) });
        if (!map.has(aid)) map.set(aid, { id: aid, name: row.assembly_name || aid });
      });
      [...(catalog?.carpentryProducts || []), ...(catalog?.upholsteryProducts || [])].forEach((a) => {
        const aid = String(a.id || '');
        if (!aid || stockById.has(aid)) return;
        stockById.set(aid, { assembly_id: aid, quantity: 0 });
      });
      setAssemblyById(map);
      setFloor2Stock([...stockById.values()]);
    } catch (e) {
      setError(e?.message || 'Failed to load Floor 2 products.');
    } finally {
      setLoading(false);
    }
  }, [isNewProduct]);

  useEffect(() => {
    if (isNewProduct) {
      setLoading(false);
      return;
    }
    const cachedRuns = getCachedCarpentryFloorRuns();
    const cachedCat = getCachedCarpentryCatalog();
    if (cachedRuns?.floor2Stock?.length || cachedCat?.carpentryProducts?.length) {
      const map = new Map();
      (cachedCat?.candidates || []).forEach((a) => { if (a?.id) map.set(String(a.id), a); });
      const stockById = new Map();
      (cachedRuns?.floor2Stock || []).forEach((row) => {
        const aid = String(row.assembly_id || '');
        if (!aid) return;
        stockById.set(aid, { ...row, assembly_id: aid, quantity: Math.max(0, Number(row.quantity) || 0) });
      });
      [...(cachedCat?.carpentryProducts || []), ...(cachedCat?.upholsteryProducts || [])].forEach((a) => {
        const aid = String(a.id || '');
        if (!aid) return;
        map.set(aid, { ...map.get(aid), ...a });
        if (!stockById.has(aid)) stockById.set(aid, { assembly_id: aid, quantity: 0 });
      });
      setAssemblyById(map);
      setFloor2Stock([...stockById.values()]);
      setLoading(false);
    }
    void load();
  }, [load, isNewProduct]);

  useEffect(() => {
    setCart([]);
    setSearch('');
    setError('');
    setWorkshopRoute('');
  }, [sourceMode]);

  const selectWorkshopRoute = (id) => {
    const next = String(id || '').toLowerCase();
    if (next === workshopRoute) return;
    setWorkshopRoute(next);
    setCart([]);
    setError('');
  };

  const groups = useMemo(
    () => floor2StockAsFlatGroups(floor2Stock, assemblyById),
    [floor2Stock, assemblyById],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || !workshopRoute) return [];
    return groups.filter((g) => {
      const asm = assemblyById.get(String(g.assemblyIds?.[0] || ''));
      if (inferShowroomWorkshopRoute(asm) !== workshopRoute) return false;
      const sku = String(asm?.family_sku || '').toLowerCase();
      const name = String(g.familyBase || '').toLowerCase();
      return name.includes(q) || sku.includes(q);
    });
  }, [groups, search, assemblyById, workshopRoute]);

  const addLine = (group) => {
    if (!workshopRoute) {
      setError('Select Upholstery, Carpentry, or Aluminum before adding products.');
      return;
    }
    const aid = String(group.assemblyIds?.[0] || '').trim();
    if (!aid) return;
    const stockQty = Math.max(0, Number(group.totalQty) || 0);
    const asm = assemblyById.get(aid);
    const route = inferShowroomWorkshopRoute(asm);
    if (route !== workshopRoute) {
      setError(`This product is ${route}. Select that workshop route, or pick a matching Floor 2 product.`);
      return;
    }
    setError('');
    setCart((prev) => {
      const existing = prev.find((l) => l.assembly_id === aid);
      if (existing) return prev;
      return [...prev, {
        id: aid,
        assembly_id: aid,
        name: group.familyBase,
        route: workshopRoute,
        stockQty,
        quantity: 1,
        description: '',
        image_urls: [readWarehouseFloor2WipImageUrl(asm) || asm?.image_url || ''].filter(Boolean),
      }];
    });
  };

  const addCustomLine = () => {
    if (!workshopRoute) {
      setError('Select Upholstery, Carpentry, or Aluminum before adding products.');
      return;
    }
    setError('');
    setCart((prev) => [...prev, {
      id: newCustomId(),
      assembly_id: '',
      name: 'Showroom product',
      route: workshopRoute,
      quantity: 1,
      description: '',
      image_urls: [],
    }]);
  };

  const patchLine = (id, patch) => {
    setCart((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const updateQty = (id, qty) => {
    const line = cart.find((l) => l.id === id);
    const n = Math.max(1, Math.floor(Number(qty) || 1));
    const cap = line?.assembly_id != null && line?.stockQty != null
      ? Math.max(1, Math.floor(Number(line.stockQty) || 0) || 1)
      : n;
    patchLine(id, { quantity: Math.min(n, cap) });
  };

  const removeLine = (id) => setCart((prev) => prev.filter((l) => l.id !== id));

  const attachImages = async (id, files) => {
    if (!files?.length) return;
    setError('');
    try {
      const uploaded = [];
      for (const file of files) {
        const url = await uploadQuoteLineReferenceImageViaApi('draft', id, file);
        if (url) uploaded.push(url);
      }
      setCart((prev) => prev.map((l) => {
        if (l.id !== id) return l;
        const image_urls = [...(l.image_urls || [])];
        uploaded.forEach((u) => { if (!image_urls.includes(u)) image_urls.push(u); });
        return { ...l, image_urls };
      }));
    } catch (e) {
      setError(e?.message || 'Photo upload failed.');
    }
  };

  const handleCreate = async () => {
    if (!workshopRoute) {
      setError('Select Upholstery, Carpentry, or Aluminum before adding products.');
      return;
    }
    if (!cart.length || busy) return;
    const overStock = cart.find((l) => l.assembly_id && Number(l.quantity) > Number(l.stockQty || 0));
    if (overStock) {
      setError(`Floor 2 stock for "${overStock.name}" is ${overStock.stockQty || 0}. Reduce qty before sending.`);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const payload = await createShowroomQuoteAndSend(
        cart.map((l) => ({
          assembly_id: l.assembly_id || undefined,
          name: l.name,
          quantity: l.quantity,
          route: workshopRoute,
          description: l.description,
          line_image_urls: l.image_urls || [],
          line_image_url: (l.image_urls || [])[0] || '',
        })),
        { send: false },
      );
      const routeLabel = WORKSHOP_OPTIONS.find((o) => o.id === payload.route)?.label || payload.route;
      alert(`Showroom order ${payload.quote_number || ''} saved. Send Order from Orders when it is ready for ${routeLabel}.`);
      navigate(onDonePath);
    } catch (e) {
      setError(e?.message || 'Failed to create showroom order.');
    } finally {
      setBusy(false);
    }
  };

  const canCreate = Boolean(workshopRoute) && cart.length > 0 && !busy && (
    !isNewProduct || cart.every((l) => String(l.description || '').trim() || (l.image_urls || []).length)
  );

  return (
    <div className="hassan-showroom-order-form">
      {isNewProduct ? (
        <p className="quotes-muted-text" style={{ marginTop: 0 }}>
          Select a workshop first, then add photos and details. The order is sent to that workshop.
        </p>
      ) : (
        <p className="quotes-muted-text" style={{ marginTop: 0 }}>
          Select a workshop first, then search Floor 2 WIP. Lines can be added at stock 0 — manufacture to Floor 2 before the workshop starts the order.
        </p>
      )}
      {error ? <div className="report-error" style={{ marginBottom: 12 }}>{error}</div> : null}

      <div className="hassan-showroom-workshop" style={{ marginBottom: 16 }}>
        <span style={{ fontWeight: 700, marginRight: 10 }}>Workshop route</span>
        {WORKSHOP_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`hassan-order-kind-switch__btn${workshopRoute === opt.id ? ' active' : ''}`}
            onClick={() => selectWorkshopRoute(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      {!workshopRoute ? (
        <p className="quotes-muted-text" style={{ marginBottom: 16 }}>
          Select Upholstery, Carpentry, or Aluminum before adding products.
        </p>
      ) : null}

      {!isNewProduct && workshopRoute ? (
        <>
          <input
            className="quotes-input kitwe-search-input"
            style={{ width: '100%', maxWidth: 480, marginBottom: 12 }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search Floor 2 product or SKU…"
          />
          {loading ? <div className="quotes-muted-text">Loading Floor 2…</div> : null}
          {!loading && !search.trim() ? (
            <p className="quotes-muted-text" style={{ marginBottom: 16 }}>Type in the search box to find Floor 2 products.</p>
          ) : null}
          <div className="hassan-showroom-order-form__grid">
            {filtered.map((g) => {
              const aid = String(g.assemblyIds?.[0] || '');
              const asm = assemblyById.get(aid);
              const inCart = cart.some((c) => c.assembly_id === aid);
              return (
                <button
                  key={aid}
                  type="button"
                  disabled={inCart}
                  onClick={() => addLine(g)}
                  className="hassan-showroom-order-form__pick"
                >
                  <WarehouseFloor2WipThumbnail assembly={asm} style={{ width: '100%', height: 100, marginBottom: 8 }} />
                  <div style={{ fontWeight: 700, fontSize: 14 }}>{g.familyBase}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>
                    Stock: {g.totalQty} · {inferShowroomWorkshopRoute(asm) === 'upholstery' ? 'Upholstery' : 'Carpentry'}
                  </div>
                </button>
              );
            })}
          </div>
        </>
      ) : null}

      <h3 style={{ marginBottom: 8 }}>Order lines</h3>
      {isNewProduct ? (
        <button
          type="button"
          className="action-button btn-tier-secondary"
          onClick={addCustomLine}
          disabled={!workshopRoute}
          style={{ marginBottom: 12 }}
        >
          Add product line
        </button>
      ) : null}
      {!cart.length ? (
        <p className="quotes-muted-text">{isNewProduct ? 'Add a product line, then paste photos and description.' : 'Select products above.'}</p>
      ) : (
        <table className="table quotes-table" style={{ marginBottom: 16 }}>
          <thead>
            <tr>
              <th>Product</th>
              <th>Details</th>
              <th>Qty</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {cart.map((line) => (
              <tr key={line.id}>
                <td>
                  {isNewProduct ? (
                    <input
                      className="quotes-input"
                      value={line.name}
                      onChange={(e) => patchLine(line.id, { name: e.target.value })}
                      placeholder="Product name"
                    />
                  ) : (
                    <>
                      {line.name}
                      <div style={{ fontSize: 12, color: '#64748b', textTransform: 'capitalize' }}>{line.route}</div>
                    </>
                  )}
                </td>
                <td>
                  <textarea
                    className="quotes-textarea"
                    rows={3}
                    value={line.description}
                    onChange={(e) => patchLine(line.id, { description: e.target.value })}
                    placeholder="Description details"
                    onPaste={async (e) => {
                      const files = await collectPastedImageFiles(e.clipboardData);
                      if (!files.length) return;
                      e.preventDefault();
                      await attachImages(line.id, files);
                    }}
                  />
                  <LinePhotos
                    urls={line.image_urls}
                    disabled={busy}
                    onRemove={(url) => patchLine(line.id, {
                      image_urls: (line.image_urls || []).filter((u) => u !== url),
                    })}
                    onPaste={async (e) => {
                      const files = await collectPastedImageFiles(e.clipboardData);
                      if (!files.length) return;
                      e.preventDefault();
                      await attachImages(line.id, files);
                    }}
                  />
                </td>
                <td>
                  <input
                    type="number"
                    min={1}
                    value={line.quantity}
                    onChange={(e) => updateQty(line.id, e.target.value)}
                    style={{ width: 72 }}
                  />
                  {!isNewProduct ? (
                    <span style={{ fontSize: 12, color: '#64748b', marginLeft: 6 }}>
                      Floor 2 stock: {line.stockQty ?? 0}
                    </span>
                  ) : null}
                </td>
                <td>
                  <button type="button" className="action-button" onClick={() => removeLine(line.id)}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <button
        type="button"
        className="action-button"
        disabled={!canCreate}
        onClick={handleCreate}
        style={{ background: '#1565c0', color: '#fff', padding: '10px 20px', fontWeight: 700 }}
      >
        {busy ? 'Creating…' : 'Create & send to workshop'}
      </button>
    </div>
  );
}
