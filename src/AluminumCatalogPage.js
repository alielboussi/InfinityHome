import React, { useCallback, useEffect, useMemo, useState } from 'react';
import BackToDashboard from './BackToDashboard';
import './kitwe-catalog-page.css';
import { fetchAluminumCatalog, postAluminumCatalog } from './services/aluminumCatalogApi';
import CategoryRemainingChecklist from './components/CategoryRemainingChecklist';
import {
  catalogProductsAsFlatGroups,
  filterCatalogProductsForSearch,
} from './utils/catalogProductFlatGroups';
import KitweCatalogFamilyGrid from './components/KitweCatalogFamilyGrid';

function matchRow(row, q) {
  const blob = `${row.name || ''} ${row.family_sku || ''}`.toLowerCase();
  return blob.includes(q);
}

export default function AluminumCatalogPage({ embedInHub = false } = {}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [storeroomSearch, setStoreroomSearch] = useState('');
  const [categories, setCategories] = useState([]);
  const [warehouseCandidates, setWarehouseCandidates] = useState([]);
  const [storeroomCandidates, setStoreroomCandidates] = useState([]);
  const [aluminumProducts, setAluminumProducts] = useState([]);
  const [busyId, setBusyId] = useState('');
  const [inlayFamilyKey, setInlayFamilyKey] = useState('');

  const applyCatalogSnapshot = useCallback((catalog) => {
    if (!catalog) return;
    setCategories((catalog.categories || []).map((c) => ({ id: String(c.id), name: String(c.name || '').trim() })).filter((c) => c.name));
    setWarehouseCandidates(catalog.warehouseCandidates || catalog.candidates || []);
    setStoreroomCandidates(catalog.storeroomCandidates || []);
    setAluminumProducts(catalog.aluminumProducts || []);
  }, []);

  const load = useCallback(async ({ forceFresh = false } = {}) => {
    setLoading(true);
    setError('');
    try {
      const catalog = await fetchAluminumCatalog({ forceFresh });
      applyCatalogSnapshot(catalog);
    } catch (err) {
      setError(err?.message || 'Failed to load Aluminum catalog');
    } finally {
      setLoading(false);
    }
  }, [applyCatalogSnapshot]);

  useEffect(() => { load(); }, [load]);

  const selectedProductIds = useMemo(
    () => new Set(aluminumProducts.map((p) => String(p.id))),
    [aluminumProducts],
  );

  const catalogFamilyGroups = useMemo(
    () => catalogProductsAsFlatGroups(filterCatalogProductsForSearch(aluminumProducts, search)),
    [aluminumProducts, search],
  );

  const storeroomMatches = useMemo(() => {
    const q = String(storeroomSearch || '').trim().toLowerCase();
    if (!q) return (storeroomCandidates || []).slice(0, 40);
    return (storeroomCandidates || []).filter((row) => matchRow(row, q)).slice(0, 40);
  }, [storeroomCandidates, storeroomSearch]);

  const addProducts = async (assemblyIds) => {
    const ids = [...new Set((assemblyIds || []).map((id) => String(id)).filter(Boolean))]
      .filter((id) => !selectedProductIds.has(id));
    if (!ids.length) return;
    setBusyId(`batch-${ids[0]}`);
    setError('');
    try {
      await Promise.all(
        ids.map((assemblyId) => postAluminumCatalog({ op: 'save-product', assembly_id: assemblyId, selected: true })),
      );
      setSearch('');
      setStoreroomSearch('');
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to add products');
    } finally {
      setBusyId('');
    }
  };

  const removeProduct = async (assemblyId) => {
    const targetId = String(assemblyId);
    const prev = aluminumProducts;
    setAluminumProducts((rows) => rows.filter((p) => String(p.id) !== targetId));
    setBusyId(targetId);
    setError('');
    try {
      await postAluminumCatalog({ op: 'save-product', assembly_id: targetId, selected: false });
      load({ forceFresh: true });
    } catch (err) {
      setAluminumProducts(prev);
      setError(err?.message || 'Failed to remove product');
    } finally {
      setBusyId('');
    }
  };

  const renderCatalogInlay = (group) => (
    <div className="floor2-inlay-panel__table-wrap">
      <table className="kitwe-catalog-table kitwe-catalog-table--upholstery">
        <thead>
          <tr>
            <th style={{ width: '18%' }}>SKU</th>
            <th>Product</th>
            <th style={{ width: '18%' }}>Source</th>
            <th className="col-actions">Actions</th>
          </tr>
        </thead>
        <tbody>
          {(group.items || []).map((row) => (
            <tr key={row.id}>
              <td className="col-sku">{row.family_sku || '—'}</td>
              <td><strong>{row.name}</strong></td>
              <td>{row.source_kind === 'storeroom' ? 'Storeroom' : 'Warehouse'}</td>
              <td className="col-actions">
                <button
                  type="button"
                  className="kitwe-btn-secondary kitwe-btn-compact kitwe-btn-danger"
                  disabled={busyId === row.id}
                  onClick={() => removeProduct(row.id)}
                >
                  {busyId === row.id ? '…' : 'Remove'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="kitwe-catalog-page">
      {!embedInHub ? <BackToDashboard /> : null}
      {!embedInHub ? <h1 style={{ marginTop: 16 }}>Aluminum catalog</h1> : null}
      <p style={{ color: '#475569', marginBottom: 12 }}>
        Choose warehouse products and storeroom materials. They appear on the Aluminum app View Warehouse Stock grid (image, UOM, qty).
      </p>

      <div className="kitwe-catalog-add-toolbar kitwe-catalog-add-toolbar--inline-row">
        <div className="carpentry-add-search-wrap kitwe-catalog-add-toolbar__search">
          <input
            className="kitwe-search-input carpentry-add-search-input"
            style={{ width: '100%' }}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search selected catalog…"
            autoComplete="off"
          />
        </div>
        <CategoryRemainingChecklist
          toolbarInline
          categories={categories}
          candidates={warehouseCandidates}
          setCandidates={[]}
          existingProductIds={selectedProductIds}
          busy={Boolean(busyId)}
          selectPlaceholder="Select warehouse category…"
          addButtonLabel="Add warehouse products"
          onAddSelected={(ids) => addProducts(ids)}
        />
      </div>

      <div className="kitwe-catalog-add-toolbar" style={{ marginTop: 12 }}>
        <input
          className="kitwe-search-input"
          style={{ width: '100%', maxWidth: 420 }}
          value={storeroomSearch}
          onChange={(e) => setStoreroomSearch(e.target.value)}
          placeholder="Search storeroom materials to add…"
          autoComplete="off"
        />
        {storeroomSearch.trim() || storeroomMatches.length ? (
          <ul style={{ listStyle: 'none', padding: 0, margin: '8px 0 0', maxHeight: 220, overflow: 'auto' }}>
            {storeroomMatches.map((row) => (
              <li key={row.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #eee' }}>
                <span style={{ flex: 1 }}>
                  <strong>{row.name}</strong>
                  <span style={{ color: '#64748b', marginLeft: 8 }}>{row.family_sku || row.default_uom || ''}</span>
                </span>
                <button
                  type="button"
                  className="kitwe-btn-secondary kitwe-btn-compact"
                  disabled={Boolean(busyId)}
                  onClick={() => addProducts([row.id])}
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {loading ? <p>Loading…</p> : null}
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <KitweCatalogFamilyGrid
        title="Aluminum catalog"
        groups={catalogFamilyGroups}
        imageLookup={{}}
        inlayFamilyKey={inlayFamilyKey}
        onInlayFamilyKeyChange={setInlayFamilyKey}
        emptyHint="Nothing selected yet — add warehouse products by category, or search storeroom materials."
        inlayIntro="Remove products from the Aluminum app stock list."
        renderInlayContent={renderCatalogInlay}
        detailColumnLabel="Source"
        rowActionLabel="Open"
        renderRowMeta={(row) => (row.source_kind === 'storeroom' ? 'Storeroom' : 'Warehouse')}
      />
    </div>
  );
}
