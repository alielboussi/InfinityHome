import { orderedStockGroups, compareVariants } from './utils/warehouseCatalogOrder';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import BackToDashboard from './BackToDashboard';
import db from './dataClient';
import './kitwe-catalog-page.css';
import { canManageCatalog, getCurrentUser } from './accessControl';
import { deleteWarehouseAssembly, duplicateWarehouseCatalogAssembly } from './services/warehouseCatalog';
import WarehouseAssemblyInlineSpecs from './components/WarehouseAssemblyInlineSpecs';
import { mergeWarehouseFloor2WipImageMetadata } from './utils/warehouseFloor2WipImage';
import { overlaySkuFamilyIdentity } from './utils/warehouseSkuFamilyIdentity';
import { mergeAssemblyMetadataPreservingStoreroomPackaging } from './utils/storeroomPackaging';
import {
  dimensionQtyLinesForVariants,
  groupStockRowsByProductSku,
  sumVariantQty,
  withLabelPrintDimensionOptions,
} from './utils/warehouseSkuDimensionVariants';
import WarehouseFloor2WipThumbnail from './components/WarehouseFloor2WipThumbnail';
import {
  fetchCarpentryCatalog,
  fetchCarpentryFloorRuns,
  getCachedCarpentryCatalog,
  getCachedCarpentryFloorRuns,
  postAddFloor2Product,
  postSetFloor2ProductStock,
} from './services/carpentryCatalogApi';
import { getCachedProductionPortalSnapshot } from './utils/loadProductionPortalCatalogInputs';
import CategoryRemainingChecklist from './components/CategoryRemainingChecklist';
import WarehouseProductionLabelPrintDialog, {
  WarehouseLabelPrintIconButton,
} from './components/WarehouseProductionLabelPrintDialog';
import { useAuthProfileMobileGrant } from './hooks/useAuthProfileMobileGrant';
import { isWarehouseCatalogLabelPrintAllowed } from './mobile/mobileAccessManifest';
import { buildPacketsByAssembly } from './utils/warehouseAssemblyPacketPool';
import { warehouseLabelPrintItemFromRow } from './utils/warehouseRowLabelPrint';
import WarehouseAssemblyCategoryDialog from './components/WarehouseAssemblyCategoryDialog';
import { isWarehouseAccessorySubcategory } from './utils/warehouseAccessoryCatalog';
import {
  assemblyUnitsPerCarton,
  boxCountFromFinishedUnits,
  finishedUnitsFromBoxCount,
} from './utils/warehouseUnitsPerCarton';
import WarehouseBoxedStockPanel from './components/WarehouseBoxedStockPanel';

const UNCATEGORIZED_FILTER = '__uncategorized__';

function assemblyMatchesCategoryFilter(asm, categoryFilter) {
  if (!categoryFilter) return true;
  const id = String(asm?.category_id || '').trim();
  if (categoryFilter === UNCATEGORIZED_FILTER) return !id;
  return id === String(categoryFilter);
}

function floor2ProductDisplayName(asm, fallback = '') {
  const explicitSetName = String(asm?.metadata?.floor2_set_name || '').trim();
  if (explicitSetName) return explicitSetName;
  return String(asm?.name || fallback || '').trim();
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

export default function WarehouseFloor2Page({
  pageTitle = 'Warehouse Floor 2',
  pageSubtitle = 'Floor 2 WIP only. Floor 1 catalog products stay on Floor 1 (search them there).',
  embedInHub = false,
  readOnly = false,
  loadFreshOnMount = false,
  floor2StockPhysicalOnly = false,
} = {}) {
  const initialCatalog = useMemo(() => getCachedCarpentryCatalog(), []);
  const initialRuns = useMemo(() => getCachedCarpentryFloorRuns(), []);
  const [loading, setLoading] = useState(!(initialCatalog && initialRuns));
  const [error, setError] = useState('');
  const [runs, setRuns] = useState(() => initialRuns?.rows || []);
  const [floor2Stock, setFloor2Stock] = useState(() => initialRuns?.floor2Stock || []);
  const [tableMissing, setTableMissing] = useState(() => Boolean(initialRuns?.tableMissing));
  const [assemblyById, setAssemblyById] = useState(() => buildAssemblyMapFromCatalog(initialCatalog));

  const [candidates, setCandidates] = useState(() => initialCatalog?.candidates || []);
  const [warehouseSetCandidates, setWarehouseSetCandidates] = useState(() => initialCatalog?.setCandidates || []);
  const [categories, setCategories] = useState(() => initialCatalog?.categories || []);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [stockEditById, setStockEditById] = useState({});
  const [busyId, setBusyId] = useState('');
  const sessionUser = useMemo(() => getCurrentUser(), []);
  const canManage = useMemo(
    () => !readOnly && canManageCatalog(sessionUser),
    [sessionUser, readOnly],
  );
  const { grant } = useAuthProfileMobileGrant();
  const canPrintLabels = canManage || isWarehouseCatalogLabelPrintAllowed(grant, sessionUser?.email);
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [categoryDialogAssembly, setCategoryDialogAssembly] = useState(null);
  const [nameEdit, setNameEdit] = useState(null);
  const navigate = useNavigate();
  const catalogDupLockRef = useRef(false);
  const nameInputRef = useRef(null);
  const nameDraftRef = useRef('');
  const nameSaveLockRef = useRef(false);

  const packetsByAssembly = useMemo(() => {
    const snap = getCachedProductionPortalSnapshot();
    if (!snap?.assemblyPackets || !snap?.packets) return new Map();
    return buildPacketsByAssembly(snap.assemblyPackets, snap.packets);
  }, []);

  const categoryName = useMemo(() => {
    const map = new Map((categories || []).map((c) => [String(c.id), c.name]));
    return (id) => {
      if (id == null || id === '') return 'Uncategorized';
      return map.get(String(id)) || 'Uncategorized';
    };
  }, [categories]);

  const handleAssemblyFieldsUpdated = useCallback((assemblyId, patch) => {
    setAssemblyById((prev) => {
      const next = new Map(prev);
      const id = String(assemblyId);
      const existing = next.get(id) || { id };
      next.set(id, { ...existing, ...patch });
      return next;
    });
  }, []);

  const openRowLabelPrint = useCallback((assembly, qty, variants, qtyFor) => {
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
    setLabelPrintItem(withLabelPrintDimensionOptions(item, variants, qtyFor));
  }, [packetsByAssembly]);

  const handleAssemblyImageUpdated = useCallback((assemblyId, imageUrl) => {
    const id = String(assemblyId || '');
    if (!id) return;
    setAssemblyById((prev) => {
      const next = new Map(prev);
      const existing = next.get(id) || { id };
      const metadata = mergeWarehouseFloor2WipImageMetadata(existing.metadata, imageUrl);
      next.set(id, { ...existing, metadata });
      return next;
    });
  }, []);

  const load = useCallback(async ({ forceFresh = false } = {}) => {
    if (forceFresh || !(getCachedCarpentryCatalog() && getCachedCarpentryFloorRuns())) {
      setLoading(true);
    }
    setError('');
    try {
      const [payload, catalog] = await Promise.all([
        fetchCarpentryFloorRuns({ forceFresh: forceFresh || loadFreshOnMount }),
        fetchCarpentryCatalog({ forceFresh }).catch(() => ({ candidates: [], setCandidates: [], categories: [] })),
      ]);
      const runRows = payload.rows || [];
      const stockRows = payload.floor2Stock || [];
      setRuns(runRows);
      setFloor2Stock(stockRows);
      setTableMissing(Boolean(payload.tableMissing));
      setCandidates(catalog.candidates || []);
      setWarehouseSetCandidates(catalog.setCandidates || []);
      setCategories(
        (catalog.categories || [])
          .map((c) => ({ id: String(c.id), name: String(c.name || '').trim() }))
          .filter((c) => c.name),
      );

      const baseMap = buildAssemblyMapFromCatalog(catalog);
      const snapAsm = getCachedProductionPortalSnapshot()?.assemblies || [];
      snapAsm.forEach((a) => {
        if (!a?.id) return;
        const id = String(a.id);
        const prev = baseMap.get(id) || {};
        baseMap.set(id, { ...prev, ...a, name: a.name || prev.name });
      });
      const missingIds = [
        ...new Set([
          ...runRows.map((r) => r.assembly_id),
          ...stockRows.map((s) => s.assembly_id),
        ].filter((id) => id && !baseMap.has(String(id)))),
      ];
      if (missingIds.length) {
        const { data } = await db
          .from('warehouse_assemblies')
          .select('id, name, family_sku, metadata, category_id, dim_length, dim_width, dim_height')
          .in('id', missingIds);
        (data || []).forEach((a) => {
          baseMap.set(String(a.id), a);
        });
      }
      setAssemblyById(baseMap);
    } catch (err) {
      setError(err?.message || 'Failed to load floor runs');
    } finally {
      setLoading(false);
    }
  }, [loadFreshOnMount]);

  useEffect(() => {
    load({ forceFresh: loadFreshOnMount });
  }, [load, loadFreshOnMount]);

  const floor2QtyByAssembly = useMemo(() => {
    const map = new Map();
    (floor2Stock || []).forEach((row) => {
      map.set(String(row.assembly_id), Number(row.quantity) || 0);
    });
    return map;
  }, [floor2Stock]);

  const displayFloor2Stock = useMemo(() => {
    if (!floor2StockPhysicalOnly) return floor2Stock;
    // Hassan Floor 2: listed Floor 2 products including qty 0 (no WIP photo required).
    return floor2Stock;
  }, [floor2Stock, floor2StockPhysicalOnly]);

  const stockFamilyGroups = useMemo(
    () => groupStockRowsByProductSku(displayFloor2Stock, assemblyById)
      .filter((group) => {
        const asm = assemblyById.get(String(group.assemblyIds?.[0] || ''));
        if (isWarehouseAccessorySubcategory(asm)) return false;
        return true;
      }),
    [displayFloor2Stock, assemblyById],
  );

  const sortedCategories = useMemo(
    () => [...(categories || [])]
      .map((c) => ({ id: String(c.id), name: String(c.name || '').trim() }))
      .filter((c) => c.name)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );

  const filteredStockFamilyGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visible = stockFamilyGroups.filter((group) => {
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
    const peers = [...assemblyById.values()];
    return orderedStockGroups(visible, assemblyById, (item, group) =>
      floor2ProductDisplayName(overlaySkuFamilyIdentity(item, peers), group.familyBase));
  }, [stockFamilyGroups, search, assemblyById, categoryFilter, categoryName]);

  const renderStockEditor = (aid, rowQty) => {
    const asm = assemblyById.get(aid);
    const per = assemblyUnitsPerCarton(asm);
    const boxDisplay = per > 1 ? boxCountFromFinishedUnits(rowQty, per) : rowQty;
    const draftVal = stockEditById[aid] !== undefined ? stockEditById[aid] : boxDisplay;
    const isSaving = busyId === `stock-${aid}`;
    return (
      <WarehouseBoxedStockPanel
        storedQty={rowQty}
        unitsPerBox={per}
        editable
        inputValue={draftVal}
        disabled={isSaving}
        ariaLabel={`Stock on hand for ${asm?.name || aid}`}
        onInputChange={(e) => setStockEditById((prev) => ({ ...prev, [aid]: e.target.value }))}
        onInputKeyDown={(e) => {
          if (e.key === 'Enter') handleSaveStockOnHand(aid);
        }}
        saveButton={(
          <button
            type="button"
            className="kitwe-btn kitwe-btn-primary kitwe-btn-compact"
            disabled={isSaving}
            onClick={() => handleSaveStockOnHand(aid)}
          >
            {isSaving ? 'Saving…' : 'Save'}
          </button>
        )}
      />
    );
  };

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
    if (!canManage) return;
    const draft = String(currentName || '').trim();
    nameDraftRef.current = draft;
    setNameEdit({ aid: String(aid), draft });
  }, [canManage]);

  const saveFloor2ProductName = useCallback(async (aid, draftValue) => {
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
    const currentDisplay = floor2ProductDisplayName(asm, id);
    if (trimmed === currentDisplay) {
      cancelNameEdit();
      return;
    }
    const hasSetName = Boolean(String(asm?.metadata?.floor2_set_name || '').trim());
    nameSaveLockRef.current = true;
    setBusyId(`name-${id}`);
    setError('');
    const now = new Date().toISOString();
    try {
      const patch = hasSetName
        ? {
          metadata: mergeAssemblyMetadataPreservingStoreroomPackaging(
            asm.metadata,
            { ...(asm.metadata || {}), floor2_set_name: trimmed },
          ),
          updated_at: now,
        }
        : { name: trimmed, updated_at: now };
      const { error } = await db.from('warehouse_assemblies').update(patch).eq('id', id);
      if (error) throw error;
      setAssemblyById((prev) => {
        const next = new Map(prev);
        const existing = next.get(id) || { id };
        next.set(id, hasSetName
          ? { ...existing, metadata: { ...(existing.metadata || {}), floor2_set_name: trimmed } }
          : { ...existing, name: trimmed });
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

  const handleSaveStockOnHand = async (assemblyId) => {
    const id = String(assemblyId || '').trim();
    if (!id) return;
    const current = floor2QtyByAssembly.get(id) ?? 0;
    const asm = assemblyById.get(id);
    const per = assemblyUnitsPerCarton(asm);
    const raw = stockEditById[id] !== undefined
      ? stockEditById[id]
      : (per > 1 ? boxCountFromFinishedUnits(current, per) : current);
    const nextBoxes = Math.max(0, Math.floor(Number(raw) || 0));
    const nextQty = per > 1 ? finishedUnitsFromBoxCount(nextBoxes, per) : nextBoxes;
    setBusyId(`stock-${id}`);
    setError('');
    try {
      await postSetFloor2ProductStock(id, nextQty);
      setStockEditById((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to update Floor 2 stock on hand');
    } finally {
      setBusyId('');
    }
  };

  const handleDuplicateFloor2Product = async (assemblyId) => {
    if (!canManage || catalogDupLockRef.current) return;
    const id = String(assemblyId || '').trim();
    if (!id) return;
    catalogDupLockRef.current = true;
    const asm = assemblyById.get(id);
    const name = asm?.name || id;
    if (!window.confirm(`Duplicate "${name}" with a new SKU? Stock on the copy starts at 0.`)) {
      catalogDupLockRef.current = false;
      return;
    }
    setBusyId(`dup-${id}`);
    setError('');
    try {
      const saved = await duplicateWarehouseCatalogAssembly(id);
      const newId = String(saved?.id || '').trim();
      if (!newId) throw new Error('Duplicate did not return a product.');
      await postAddFloor2Product(newId, 0);
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to duplicate product');
    } finally {
      catalogDupLockRef.current = false;
      setBusyId('');
    }
  };

  const handleDeleteFloor2Product = async (assemblyId) => {
    if (!canManage) return;
    const id = String(assemblyId || '').trim();
    if (!id) return;
    const asm = assemblyById.get(id);
    const name = asm?.name || id;
    if (!window.confirm(`Delete product "${name}" from Floor 2 and catalog?`)) return;
    const prevFloor2Stock = floor2Stock;
    const prevRuns = runs;
    setError('');
    setFloor2Stock((prev) => prev.filter((r) => String(r.assembly_id) !== id));
    setRuns((prev) => prev.filter((r) => String(r.assembly_id) !== id));
    setBusyId(`del-${id}`);
    try {
      await deleteWarehouseAssembly(id);
      load({ forceFresh: true });
    } catch (err) {
      setFloor2Stock(prevFloor2Stock);
      setRuns(prevRuns);
      setError(err?.message || 'Failed to delete Floor 2 product');
    } finally {
      setBusyId('');
    }
  };

  const existingFloor2ProductIds = useMemo(() => {
    const set = new Set();
    (floor2Stock || []).forEach((row) => {
      if ((Number(row.quantity) || 0) > 0 && row.assembly_id) {
        set.add(String(row.assembly_id));
      }
    });
    (runs || []).forEach((run) => {
      if (run?.assembly_id) {
        set.add(String(run.assembly_id));
      }
    });
    return set;
  }, [floor2Stock, runs]);

  const handleAddFloor2Batch = async (ids) => {
    const unique = [...new Set((ids || []).map((id) => String(id)).filter(Boolean))]
      .filter((id) => !existingFloor2ProductIds.has(id));
    if (!unique.length) return;
    setBusyId(`cat-batch-${unique[0]}`);
    setError('');
    try {
      await Promise.all(unique.map((id) => postAddFloor2Product(id, 1)));
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to add selected products to Warehouse Floor 2');
      throw err;
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="kitwe-catalog-page">
      {!embedInHub ? <BackToDashboard /> : null}
      {!embedInHub ? <h1 style={{ marginTop: 16 }}>{pageTitle}</h1> : null}
      <p style={{ color: 'var(--kitwe-muted, #64748b)', marginBottom: 16, maxWidth: 720 }}>
        {pageSubtitle}
      </p>
      {tableMissing ? (
        <p style={{ color: '#b45309' }}>
          Carpentry production collections are not registered yet. Run{' '}
          <code>node scripts/applyCarpentryProductionSchema.js</code> (Firestore) after deploying server changes.
        </p>
      ) : null}
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="warehouse-catalog-filter-row warehouse-catalog-filter-row--flat">
        <input
          type="search"
          className="warehouse-catalog-filter-control warehouse-catalog-search products-search-bar"
          placeholder="Search Floor 2 products by name or SKU…"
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
      {!readOnly ? (
        <div className="kitwe-catalog-add-toolbar kitwe-catalog-add-toolbar--inline-row">
          <CategoryRemainingChecklist
            toolbarInline
            categories={categories}
            candidates={candidates}
            setCandidates={warehouseSetCandidates}
            existingProductIds={existingFloor2ProductIds}
            busy={Boolean(busyId)}
            selectPlaceholder="Select category to add remaining…"
            addButtonLabel="Add selected to Floor 2"
            onAddSelected={handleAddFloor2Batch}
          />
        </div>
      ) : null}

      {loading ? <p>Loading…</p> : null}

      {!loading && (search.trim() || categoryFilter) && filteredStockFamilyGroups.length === 0 && stockFamilyGroups.length > 0 ? (
        <p className="kitwe-empty-hint" style={{ marginTop: 8 }}>
          No Floor 2 products match your search or category.
        </p>
      ) : null}

      {!loading && !search.trim() && !categoryFilter && stockFamilyGroups.length === 0 ? (
        <p className="kitwe-empty-hint" style={{ marginTop: 8 }}>
          No unfinished products on Floor 2 yet. Add from Floor 1 above, create in the carpentry app, or set stock on
          a carpentry-catalog product.
        </p>
      ) : null}

      {filteredStockFamilyGroups.length > 0 ? (
        <div className="kitwe-catalog-table-wrap" style={{ marginBottom: 24 }}>
          <h2 style={{ fontSize: 16, margin: '8px 0 12px', padding: '0 10px' }}>
            Current Unfinished Stock on Floor 2
          </h2>
          <div className="kitwe-catalog-product-rows" role="list">
            <div
              className={`kitwe-catalog-product-rows__header kitwe-catalog-product-rows__header--floor2${readOnly ? ' kitwe-catalog-product-rows__header--floor2-readonly' : ''}`}
              aria-hidden
            >
              <span>Photo</span>
              <span>SKU</span>
              <span>Product</span>
              <span>Category</span>
              <span>Stock on hand</span>
              {!readOnly ? <span>Actions</span> : null}
            </div>
            {filteredStockFamilyGroups.map((group) => {
              const row = (group.rows || [])[0];
              if (!row) return null;
              const aid = String(row.assembly_id);
              const asm = overlaySkuFamilyIdentity(
                assemblyById.get(aid),
                [...assemblyById.values()],
              );
              const sku = asm?.family_sku || '—';
              const skuVariantAsms = (group.assemblyIds || [])
                .map((id) => overlaySkuFamilyIdentity(assemblyById.get(String(id)), [...assemblyById.values()]))
                .filter(Boolean).sort(compareVariants);
              const qtyOf = (a) => Math.max(0, Number(floor2QtyByAssembly.get(String(a.id)) ?? 0));
              const stockQty = skuVariantAsms.length
                ? sumVariantQty(skuVariantAsms, qtyOf)
                : Math.max(0, Number(row.quantity) || 0);
              const skuDimQtyLines = dimensionQtyLinesForVariants(
                skuVariantAsms.length ? skuVariantAsms : [asm],
                qtyOf,
              );
              const unitsPerBox = assemblyUnitsPerCarton(asm);
              const displayName = floor2ProductDisplayName(asm, group.familyBase);
              const nameEditing = nameEdit?.aid === aid;
              const nameSaving = busyId === `name-${aid}`;
              return (
                <article
                  key={group.key}
                  className={`kitwe-catalog-product-row kitwe-catalog-product-row--floor2${readOnly ? ' kitwe-catalog-product-row--floor2-readonly' : ''}`}
                  role="listitem"
                >
                  <div className="kitwe-catalog-product-row__wip">
                    <WarehouseFloor2WipThumbnail
                      assembly={asm || { id: aid, name: group.familyBase, metadata: {} }}
                      allAssemblies={[...assemblyById.values()]}
                      canEdit={canManage}
                      compactLabel="WIP"
                      onUpdated={handleAssemblyImageUpdated}
                      onError={(msg) => setError(msg || 'Failed to update WIP photo')}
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
                            await saveFloor2ProductName(aid, nameDraftRef.current);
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
                        className={canManage ? 'kitwe-catalog-product-row__name-btn' : undefined}
                        role={canManage ? 'button' : undefined}
                        tabIndex={canManage ? 0 : undefined}
                        title={canManage ? 'Click to edit product name' : undefined}
                        onClick={() => startNameEdit(aid, displayName)}
                        onKeyDown={(e) => {
                          if (!canManage) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            startNameEdit(aid, displayName);
                          }
                        }}
                      >
                        {displayName}
                      </strong>
                    )}
                    <WarehouseAssemblyInlineSpecs
                      assembly={asm || { id: aid }}
                      stockQty={stockQty}
                      canEdit={canManage && skuDimQtyLines.length < 2}
                      dimensionQtyLines={skuDimQtyLines}
                      showDimFieldLabels
                      onUpdated={handleAssemblyFieldsUpdated}
                      onError={(msg) => setError(msg || 'Failed to save dimensions')}
                    />
                  </div>
                  <div className="kitwe-catalog-product-row__category">
                    {canManage ? (
                      <button
                        type="button"
                        className="kitwe-catalog-product-row__category-link"
                        onClick={() => setCategoryDialogAssembly(
                          asm || { id: aid, name: displayName, category_id: null },
                        )}
                        title="Assign category"
                      >
                        {categoryName(asm?.category_id)}
                      </button>
                    ) : (
                      <span className="kitwe-catalog-product-row__category-label">
                        {categoryName(asm?.category_id)}
                      </span>
                    )}
                  </div>
                  <div className="kitwe-catalog-product-row__meta kitwe-catalog-product-row__stock-qty">
                    {readOnly ? (
                      <WarehouseBoxedStockPanel
                        storedQty={stockQty}
                        unitsPerBox={unitsPerBox}
                      />
                    ) : (
                      renderStockEditor(aid, row.quantity)
                    )}
                  </div>
                  {!readOnly ? (
                    <div className="kitwe-catalog-product-row__actions">
                      <div className="kitwe-catalog-product-row__actions-inner">
                        {canPrintLabels && asm ? (
                          <WarehouseLabelPrintIconButton
                            title="Print warehouse label"
                            onClick={() => openRowLabelPrint(asm, row.quantity, skuVariantAsms, qtyOf)}
                          />
                        ) : null}
                        {canManage ? (
                          <>
                            <button
                              type="button"
                              className="kitwe-btn-secondary kitwe-btn-compact"
                              onClick={() => navigate(
                                `/warehouse-products/${aid}/edit?portal=warehouse-floor-2&return=${encodeURIComponent(
                                  embedInHub ? '/warehouse-floors?floor=2' : '/warehouse-floor-2',
                                )}`,
                              )}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="kitwe-btn-secondary kitwe-btn-compact"
                              disabled={busyId === `dup-${aid}`}
                              onClick={() => handleDuplicateFloor2Product(aid)}
                            >
                              {busyId === `dup-${aid}` ? '…' : 'Duplicate'}
                            </button>
                            <button
                              type="button"
                              className="kitwe-btn-secondary kitwe-btn-compact kitwe-btn-danger"
                              disabled={busyId === `del-${aid}`}
                              onClick={() => handleDeleteFloor2Product(aid)}
                            >
                              {busyId === `del-${aid}` ? '…' : 'Delete'}
                            </button>
                          </>
                        ) : !canPrintLabels ? (
                          <span style={{ fontSize: 13, color: 'var(--kitwe-muted, #64748b)' }}>
                            {unitsPerBox > 1 ? (
                              <WarehouseBoxedStockPanel
                                storedQty={stockQty}
                                unitsPerBox={unitsPerBox}
                              />
                            ) : `Qty: ${stockQty}`}
                          </span>
                        ) : null}
                      </div>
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
      <WarehouseAssemblyCategoryDialog
        open={Boolean(categoryDialogAssembly)}
        assembly={categoryDialogAssembly}
        categories={categories}
        onClose={() => setCategoryDialogAssembly(null)}
        onCategoriesChange={setCategories}
        onUpdated={handleAssemblyFieldsUpdated}
        onError={(msg) => setError(msg)}
      />
    </div>
  );
}
