import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import db from './dataClient';
import './kitwe-catalog-page.css';
import { canManageCatalog, getCurrentUser } from './accessControl';
import { useAuthProfileMobileGrant } from './hooks/useAuthProfileMobileGrant';
import {
  isCatalogLocationPhotoUploadAllowed,
  isCatalogLocationStockIncreaseAllowed,
} from './mobile/mobileAccessManifest';
import WarehouseFloor2WipThumbnail from './components/WarehouseFloor2WipThumbnail';
import { mergeWarehouseFloor2WipImageMetadata } from './utils/warehouseFloor2WipImage';
import { farmImageUrl, isFarmCatalogAssembly } from './utils/farmWarehouseCatalogView';
import {
  fetchCarpentryCatalog,
  fetchFarmCatalogList,
  getCachedCarpentryCatalog,
  postSetFarmProductStock,
} from './services/carpentryCatalogApi';
import { deleteWarehouseAssembly } from './services/warehouseCatalog';
import { resolveFarmWarehouse1Location } from './constants/farmWarehouseLocations';
import { resolveWarehouseFloor2Location } from './constants/warehouseFloorLocations';
import { buildFarmWarehouseCandidates } from './utils/farmWarehouseCatalogView';
import { floor2StockAsFlatGroups } from './utils/warehouseFloor2StockGroups';
import { getCachedProductionPortalSnapshot } from './utils/loadProductionPortalCatalogInputs';
import WarehouseProductionLabelPrintDialog, {
  WarehouseLabelPrintIconButton,
} from './components/WarehouseProductionLabelPrintDialog';
import { isWarehouseCatalogLabelPrintAllowed } from './mobile/mobileAccessManifest';
import { buildPacketsByAssembly } from './utils/warehouseAssemblyPacketPool';
import { warehouseLabelPrintItemFromRow } from './utils/warehouseRowLabelPrint';

const UNCATEGORIZED_FILTER = '__uncategorized__';

function assemblyMatchesCategoryFilter(asm, categoryFilter) {
  if (!categoryFilter) return true;
  const id = String(asm?.category_id || '').trim();
  if (categoryFilter === UNCATEGORIZED_FILTER) return !id;
  return id === String(categoryFilter);
}

function farmOnHandQty(row) {
  return Math.max(0, Math.floor(Number(row?.farm_qty ?? row?.quantity) || 0));
}

function buildAssemblyMapFromCatalog(catalog) {
  const map = new Map();
  const snap = getCachedProductionPortalSnapshot();
  (snap?.assemblies || []).forEach((a) => {
    if (a?.id) map.set(String(a.id), a);
  });
  (catalog?.candidates || []).forEach((c) => {
    if (c?.id && !map.has(String(c.id))) map.set(String(c.id), c);
  });
  return map;
}

export default function FarmWarehouse1Page({
  pageTitle = 'Farm',
  pageSubtitle = 'Farm has its own product list. You can reuse Floor 1 / Floor 2 SKUs. Delivery sends farm stock to Floor 2 (credit existing SKU or create it).',
  embedInHub = false,
  readOnly = false,
} = {}) {
  const navigate = useNavigate();
  const initialCatalog = useMemo(() => getCachedCarpentryCatalog(), []);
  const [loading, setLoading] = useState(!initialCatalog);
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [assemblyById, setAssemblyById] = useState(() => buildAssemblyMapFromCatalog(initialCatalog));
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [categories, setCategories] = useState(() => initialCatalog?.categories || []);
  const [stockEditById, setStockEditById] = useState({});
  const [busyId, setBusyId] = useState('');
  const sessionUser = useMemo(() => getCurrentUser(), []);
  const canManage = useMemo(() => canManageCatalog(sessionUser), [sessionUser]);
  const { grant } = useAuthProfileMobileGrant();
  const canIncreaseFarmStock = !readOnly && (
    canManage || isCatalogLocationStockIncreaseAllowed(
      grant,
      'warehouse_farm_1',
      sessionUser?.email,
    )
  );
  const canEditWipPhoto = !readOnly && (
    canManage || isCatalogLocationPhotoUploadAllowed(
      grant,
      'warehouse_farm_1',
      sessionUser?.email,
    )
  );
  const canPrintLabels = !readOnly && (
    canManage || isWarehouseCatalogLabelPrintAllowed(grant, sessionUser?.email)
  );
  const showFarmActions = !readOnly && (canIncreaseFarmStock || canPrintLabels);
  const canRenameFarmProduct = canIncreaseFarmStock;
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [nameEdit, setNameEdit] = useState(null);
  const nameInputRef = useRef(null);
  const nameDraftRef = useRef('');
  const nameSaveLockRef = useRef(false);

  const packetsByAssembly = useMemo(() => {
    const snap = getCachedProductionPortalSnapshot();
    if (!snap?.assemblyPackets || !snap?.packets) return new Map();
    return buildPacketsByAssembly(snap.assemblyPackets, snap.packets);
  }, []);

  const openRowLabelPrint = useCallback((assembly, qty) => {
    const pktList = packetsByAssembly.get(String(assembly?.id)) || [];
    const item = warehouseLabelPrintItemFromRow(assembly, qty, {
      pktList,
      photoFloor: 'floor2',
    });
    if (!item) {
      setError('Name and SKU are required to print a label.');
      return;
    }
    setError('');
    setLabelPrintItem(item);
  }, [packetsByAssembly]);

  const farmQtyByAssembly = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      const aid = String(row.assembly_id || row.id || '');
      if (aid) map.set(aid, farmOnHandQty(row));
    });
    return map;
  }, [rows]);

  const farmStockRows = useMemo(
    () => rows.map((row) => ({
      assembly_id: row.assembly_id || row.id,
      quantity: farmOnHandQty(row),
      farm_qty: farmOnHandQty(row),
    })),
    [rows],
  );

  const sortedCategories = useMemo(
    () => [...(categories || [])]
      .map((c) => ({ id: String(c.id), name: String(c.name || '').trim() }))
      .filter((c) => c.name)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );

  const categoryName = useMemo(() => {
    const map = new Map((categories || []).map((c) => [String(c.id), c.name]));
    return (id) => {
      if (id == null || id === '') return 'Uncategorized';
      return map.get(String(id)) || 'Uncategorized';
    };
  }, [categories]);

  const stockFamilyGroups = useMemo(
    () => floor2StockAsFlatGroups(farmStockRows, assemblyById),
    [farmStockRows, assemblyById],
  );

  const filteredStockFamilyGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return stockFamilyGroups.filter((group) => {
      const aid = String(group.assemblyIds?.[0] || group.rows?.[0]?.assembly_id || '');
      const asm = assemblyById.get(aid);
      if (!assemblyMatchesCategoryFilter(asm, categoryFilter)) return false;
      if (!q) return true;
      if (String(group.familyBase || '').toLowerCase().includes(q)) return true;
      const name = String(asm?.name || '').toLowerCase();
      const sku = String(asm?.family_sku || '').toLowerCase();
      const cat = String(categoryName(asm?.category_id) || '').toLowerCase();
      return name.includes(q) || sku.includes(q) || cat.includes(q);
    });
  }, [stockFamilyGroups, search, assemblyById, categoryFilter, categoryName]);

  const handleAssemblyImageUpdated = useCallback((assemblyId, imageUrl) => {
    const id = String(assemblyId || '');
    if (!id) return;
    setAssemblyById((prev) => {
      const next = new Map(prev);
      const existing = next.get(id) || { id };
      const metadata = mergeWarehouseFloor2WipImageMetadata(existing.metadata, imageUrl);
      next.set(id, { ...existing, metadata, image_url: existing.image_url || imageUrl });
      return next;
    });
  }, []);

  const load = useCallback(async ({ forceFresh = false } = {}) => {
    if (forceFresh || !getCachedCarpentryCatalog()) setLoading(true);
    setError('');
    try {
      const catalog = await fetchCarpentryCatalog({ forceFresh }).catch(() => ({ candidates: [], categories: [] }));
      setCategories(
        (catalog.categories || [])
          .map((c) => ({ id: String(c.id), name: String(c.name || '').trim() }))
          .filter((c) => c.name),
      );
      const baseMap = buildAssemblyMapFromCatalog(catalog);
      let candidates = [];
      try {
        const payload = await fetchFarmCatalogList();
        candidates = Array.isArray(payload?.products) ? payload.products : [];
      } catch {
        candidates = [];
      }
      const { data: assemblyRows, error: asmErr } = await db
        .from('warehouse_assemblies')
        .select('id, name, family_sku, item_kind, metadata, image_url, category_id, dim_length, dim_width, dim_height');
      if (asmErr) throw new Error(asmErr.message || 'Failed to load farm products');
      const assemblies = assemblyRows || [];
      assemblies.forEach((a) => {
        if (a?.id) {
          const prev = baseMap.get(String(a.id)) || {};
          baseMap.set(String(a.id), { ...prev, ...a });
        }
      });
      const { data: locRows } = await db.from('locations').select('id, name');
      const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
      const farmLoc = resolveFarmWarehouse1Location(locRows || []);
      if (!farmLoc?.id) {
        throw new Error('Farm Warehouse 1 location is missing — run node scripts/ensureFarmWarehouseLocation.js');
      }
      const locIds = [floor2Loc?.id, farmLoc.id].filter(Boolean).map(String);
      const { data: invRows, error: invErr } = await db
        .from('warehouse_assembly_inventory')
        .select('assembly_id, quantity, location_id')
        .in('location_id', locIds);
      if (invErr) throw new Error(invErr.message || 'Failed to load stock');
      const floor2Inv = (invRows || []).filter((r) => String(r.location_id) === String(floor2Loc?.id || ''));
      const farmInv = (invRows || []).filter((r) => String(r.location_id) === String(farmLoc.id));
      const localFarmRows = buildFarmWarehouseCandidates(
        assemblies,
        floor2Inv,
        farmInv,
        floor2Loc?.id,
        farmLoc.id,
      );
      const merged = new Map();
      [...localFarmRows, ...(candidates || [])].forEach((row) => {
        const id = String(row?.assembly_id || row?.id || '');
        if (!id) return;
        merged.set(id, { ...row, id, assembly_id: id, farm_catalog: true });
      });
      candidates = [...merged.values()];
      candidates = (candidates || []).filter((c) => {
        const id = String(c.assembly_id || c.id || '');
        const asm = baseMap.get(id) || c;
        return c.farm_catalog === true || isFarmCatalogAssembly(asm);
      });
      candidates.forEach((c) => {
        const id = String(c.assembly_id || c.id || '');
        if (!id) return;
        const prev = baseMap.get(id) || { id };
        const qty = farmOnHandQty(c);
        baseMap.set(id, {
          ...prev,
          id,
          name: c.name || prev.name,
          family_sku: c.family_sku || prev.family_sku,
          category_id: c.category_id ?? prev.category_id,
          image_url: c.image_url || farmImageUrl(prev) || prev.image_url,
        });
        c.farm_qty = qty;
        c.quantity = qty;
      });
      setRows(candidates);
      const ids = candidates.map((c) => String(c.assembly_id || c.id)).filter(Boolean);
      if (ids.length) {
        const { data: photoRows } = await db
          .from('warehouse_assemblies')
          .select('id, name, family_sku, metadata, category_id, dim_length, dim_width, dim_height')
          .in('id', ids);
        (photoRows || []).forEach((a) => {
          const id = String(a.id);
          const prev = baseMap.get(id) || { id };
          baseMap.set(id, { ...prev, ...a, name: prev.name || a.name, family_sku: prev.family_sku || a.family_sku });
        });
      }
      setAssemblyById(baseMap);
    } catch (err) {
      setError(err?.message || 'Failed to load Farm warehouse catalog');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const el = nameInputRef.current;
    const aid = nameEdit?.aid;
    if (!aid || !el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [nameEdit?.aid]);

  const cancelNameEdit = useCallback(() => {
    setNameEdit(null);
    nameDraftRef.current = '';
  }, []);

  const startNameEdit = useCallback((aid, currentName) => {
    if (!canRenameFarmProduct) return;
    const draft = String(currentName || '').trim();
    nameDraftRef.current = draft;
    setNameEdit({ aid: String(aid), draft });
  }, [canRenameFarmProduct]);

  const saveFarmProductName = useCallback(async (aid, draftValue) => {
    if (nameSaveLockRef.current) return;
    const id = String(aid || '').trim();
    if (!id) return;
    const trimmed = String(draftValue || '').trim();
    if (!trimmed) {
      window.alert('Product name cannot be empty.');
      return;
    }
    const asm = assemblyById.get(id);
    if (!asm) return;
    const currentDisplay = String(asm.name || '').trim();
    if (trimmed === currentDisplay) {
      cancelNameEdit();
      return;
    }
    nameSaveLockRef.current = true;
    setBusyId(`name-${id}`);
    setError('');
    try {
      const { error: updateErr } = await db
        .from('warehouse_assemblies')
        .update({ name: trimmed, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (updateErr) throw updateErr;
      setAssemblyById((prev) => {
        const next = new Map(prev);
        const existing = next.get(id) || { id };
        next.set(id, { ...existing, name: trimmed });
        return next;
      });
      cancelNameEdit();
    } catch (err) {
      setError(err?.message || 'Failed to save product name');
    } finally {
      nameSaveLockRef.current = false;
      setBusyId('');
    }
  }, [assemblyById, cancelNameEdit]);

  const handleDeleteFarmProduct = async (assemblyId) => {
    if (!canIncreaseFarmStock) return;
    const id = String(assemblyId || '').trim();
    if (!id) return;
    const asm = assemblyById.get(id);
    const name = asm?.name || id;
    if (!window.confirm(`Delete farm product "${name}"?`)) return;
    setBusyId(`del-${id}`);
    setError('');
    try {
      await deleteWarehouseAssembly(id);
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to delete farm product');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveStockOnHand = async (assemblyId) => {
    const id = String(assemblyId || '').trim();
    if (!id || !canIncreaseFarmStock) return;
    const current = farmQtyByAssembly.get(id) ?? 0;
    const raw = stockEditById[id] !== undefined ? stockEditById[id] : current;
    const nextQty = Math.max(0, Math.floor(Number(raw) || 0));
    setBusyId(`stock-${id}`);
    setError('');
    try {
      await postSetFarmProductStock(id, nextQty);
      setStockEditById((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to update farm stock on hand');
    } finally {
      setBusyId('');
    }
  };

  const renderStockEditor = (aid, rowQty) => {
    if (!canIncreaseFarmStock) {
      return (
        <span className="kitwe-catalog-product-row__stock-readonly">
          {Math.max(0, Number(rowQty) || 0)}
        </span>
      );
    }
    const draftVal = stockEditById[aid] !== undefined ? stockEditById[aid] : rowQty;
    const isSaving = busyId === `stock-${aid}`;
    const asm = assemblyById.get(aid);
    return (
      <div className="floor2-stock-editor">
        <input
          type="number"
          min="0"
          step="1"
          className="kitwe-cell-input"
          style={{ width: 84, textAlign: 'center' }}
          value={draftVal}
          disabled={isSaving}
          onChange={(e) => setStockEditById((prev) => ({ ...prev, [aid]: e.target.value }))}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSaveStockOnHand(aid);
          }}
          aria-label={`Stock on hand for ${asm?.name || aid}`}
        />
        <button
          type="button"
          className="kitwe-btn kitwe-btn-primary kitwe-btn-compact"
          disabled={isSaving}
          onClick={() => handleSaveStockOnHand(aid)}
        >
          {isSaving ? 'Saving…' : 'Save'}
        </button>
      </div>
    );
  };

  return (
    <div className="kitwe-catalog-page">
      {!embedInHub ? <h1 style={{ marginTop: 16 }}>{pageTitle}</h1> : null}
      <p style={{ color: 'var(--kitwe-muted, #64748b)', marginBottom: 16, maxWidth: 720 }}>
        {pageSubtitle}
      </p>
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="warehouse-catalog-filter-row warehouse-catalog-filter-row--flat">
        <input
          type="search"
          className="warehouse-catalog-filter-control warehouse-catalog-search products-search-bar"
          placeholder="Search farm products by name or SKU…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="warehouse-catalog-filter-control warehouse-catalog-category-select"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          <option value={UNCATEGORIZED_FILTER}>Uncategorized</option>
          {sortedCategories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      {loading ? <p>Loading…</p> : null}

      {!loading && (search.trim() || categoryFilter) && filteredStockFamilyGroups.length === 0 && stockFamilyGroups.length > 0 ? (
        <p className="kitwe-empty-hint" style={{ marginTop: 8 }}>
          No farm products match your search or category.
        </p>
      ) : null}

      {!loading && !search.trim() && !categoryFilter && stockFamilyGroups.length === 0 ? (
        <p className="kitwe-empty-hint" style={{ marginTop: 8 }}>
          {readOnly
            ? 'No farm products yet.'
            : 'No farm products yet. Use Product to add one (Random SKU and photo like Floor 1). SKU may match Floor 1 or Floor 2.'}
        </p>
      ) : null}

      {filteredStockFamilyGroups.length > 0 ? (
        <div className="kitwe-catalog-table-wrap" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 16, margin: '8px 0 12px', padding: '0 10px' }}>
            Current stock at Farm
            {canEditWipPhoto ? (
              <span style={{ display: 'block', fontSize: 13, fontWeight: 400, color: '#64748b', marginTop: 4 }}>
                Farm catalog is separate from Floor 1 / Floor 2. Same SKU credits Floor 2 on delivery.
              </span>
            ) : null}
          </h2>
          <div className="kitwe-catalog-product-rows" role="list">
            <div
              className={`kitwe-catalog-product-rows__header kitwe-catalog-product-rows__header--floor2${
                showFarmActions ? '' : ' kitwe-catalog-product-rows__header--floor2-readonly'
              }`}
              aria-hidden
            >
              <span>Photo</span>
              <span>SKU</span>
              <span>Product</span>
              <span>Category</span>
              <span>Stock on hand</span>
              {showFarmActions ? <span>Actions</span> : null}
            </div>
            {filteredStockFamilyGroups.map((group) => {
              const row = (group.rows || [])[0];
              if (!row) return null;
              const aid = String(row.assembly_id);
              const asm = assemblyById.get(aid);
              const sku = asm?.family_sku || '—';
              const farmQty = farmQtyByAssembly.get(aid) ?? farmOnHandQty(row);
              const displayName = String(asm?.name || group.familyBase || '').trim() || aid;
              const nameEditing = nameEdit?.aid === aid;
              const nameSaving = busyId === `name-${aid}`;
              return (
                <article
                  key={group.key}
                  className={`kitwe-catalog-product-row kitwe-catalog-product-row--floor2${
                    showFarmActions ? '' : ' kitwe-catalog-product-row--floor2-readonly'
                  }`}
                  role="listitem"
                >
                  <div className="kitwe-catalog-product-row__wip">
                    <WarehouseFloor2WipThumbnail
                      assembly={{
                        ...(asm || { id: aid, name: group.familyBase }),
                        image_url: farmImageUrl(asm) || asm?.image_url || '',
                      }}
                      canEdit={canEditWipPhoto}
                      compactLabel="Photo"
                      onUpdated={handleAssemblyImageUpdated}
                      onError={(msg) => setError(msg || 'Failed to update photo')}
                    />
                  </div>
                  <div className="kitwe-catalog-product-row__sku">{sku}</div>
                  <div className="kitwe-catalog-product-row__name">
                    {nameEditing ? (
                      <input
                        ref={nameInputRef}
                        type="text"
                        className="kitwe-catalog-inline-name-input"
                        value={nameEdit.draft}
                        disabled={nameSaving}
                        onChange={(e) => {
                          nameDraftRef.current = e.target.value;
                          setNameEdit((prev) => (prev ? { ...prev, draft: e.target.value } : prev));
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelNameEdit();
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            await saveFarmProductName(aid, nameDraftRef.current);
                          }
                        }}
                        onBlur={() => {
                          if (nameSaveLockRef.current) return;
                          if (!nameEdit || nameEdit.aid !== aid) return;
                          cancelNameEdit();
                        }}
                        title="Press Enter to save, Escape to cancel"
                        aria-label={`Edit name for ${displayName}`}
                      />
                    ) : (
                      <strong
                        className={canRenameFarmProduct ? 'kitwe-catalog-product-row__name-btn' : undefined}
                        role={canRenameFarmProduct ? 'button' : undefined}
                        tabIndex={canRenameFarmProduct ? 0 : undefined}
                        title={canRenameFarmProduct ? 'Click to edit product name' : undefined}
                        onClick={() => startNameEdit(aid, displayName)}
                        onKeyDown={(e) => {
                          if (!canRenameFarmProduct) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            startNameEdit(aid, displayName);
                          }
                        }}
                      >
                        {displayName}
                      </strong>
                    )}
                  </div>
                  <div className="kitwe-catalog-product-row__category">
                    <span className="kitwe-catalog-product-row__category-label">
                      {categoryName(asm?.category_id)}
                    </span>
                  </div>
                  <div className="kitwe-catalog-product-row__meta kitwe-catalog-product-row__stock-qty">
                    {renderStockEditor(aid, farmQty)}
                  </div>
                  {showFarmActions ? (
                    <div className="kitwe-catalog-product-row__actions">
                      {canIncreaseFarmStock ? (
                        <button
                          type="button"
                          className="kitwe-btn kitwe-btn-secondary kitwe-btn-compact"
                          onClick={() => navigate(
                            `/warehouse-products/${aid}/edit?portal=warehouse-farm-1&return=${encodeURIComponent('/warehouse-floors?floor=farm')}`,
                          )}
                        >
                          Edit
                        </button>
                      ) : null}
                      {canIncreaseFarmStock ? (
                        <button
                          type="button"
                          className="kitwe-btn-secondary kitwe-btn-compact kitwe-btn-danger"
                          disabled={busyId === `del-${aid}`}
                          onClick={() => handleDeleteFarmProduct(aid)}
                        >
                          {busyId === `del-${aid}` ? '…' : 'Delete'}
                        </button>
                      ) : null}
                      {canPrintLabels && asm ? (
                        <WarehouseLabelPrintIconButton
                          title="Print warehouse label"
                          onClick={() => openRowLabelPrint(asm, farmQty)}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </div>
      ) : null}
      <WarehouseProductionLabelPrintDialog
        open={Boolean(labelPrintItem)}
        item={labelPrintItem}
        onClose={() => setLabelPrintItem(null)}
      />
    </div>
  );
}
