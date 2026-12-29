import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import db from './dataClient';
import { canManageCatalog, getCurrentUser } from './accessControl';
import { WAREHOUSE_FACTORY_LOCATION_ID } from './constants/warehouseShowroomLocations';
import {
  readMaterialRollCategoryIds,
  withMaterialRollCategoryIds,
} from './utils/warehouseMaterialRolls';

export default function WarehouseMaterialRollsPage() {
  const canManage = useMemo(() => canManageCatalog(getCurrentUser()), []);
  const [categories, setCategories] = useState([]);
  const [selected, setSelected] = useState(() => new Set());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [savedOk, setSavedOk] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [{ data: catRows, error: catErr }, { data: loc, error: locErr }] = await Promise.all([
        db.from('categories').select('id, name'),
        db.from('locations').select('id, metadata').eq('id', WAREHOUSE_FACTORY_LOCATION_ID).maybeSingle(),
      ]);
      if (catErr) throw new Error(catErr.message || 'Failed to load categories');
      if (locErr) throw new Error(locErr.message || 'Failed to load warehouse settings');
      const list = (catRows || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
      setCategories(list);
      setSelected(new Set(readMaterialRollCategoryIds(loc)));
    } catch (err) {
      setError(err?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = (id) => {
    const key = String(id);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
    setSavedOk(false);
  };

  const save = async () => {
    if (!canManage || saving) return;
    setSaving(true);
    setError('');
    setSavedOk(false);
    try {
      const { data: loc, error: locErr } = await db
        .from('locations')
        .select('id, metadata')
        .eq('id', WAREHOUSE_FACTORY_LOCATION_ID)
        .maybeSingle();
      if (locErr) throw new Error(locErr.message || 'Failed to load warehouse settings');
      if (!loc?.id) throw new Error('Warehouse location is not configured.');
      const metadata = withMaterialRollCategoryIds(loc.metadata, [...selected]);
      const { error: updErr } = await db
        .from('locations')
        .update({ metadata, updated_at: new Date().toISOString() })
        .eq('id', loc.id);
      if (updErr) throw new Error(updErr.message || 'Failed to save');
      setSavedOk(true);
    } catch (err) {
      setError(err?.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="products-container warehouse-products-page" style={{ maxWidth: 720, margin: '0 auto', padding: 16 }}>
      <p style={{ marginBottom: 12 }}>
        <Link to="/warehouse-floors?floor=all">← Warehouses</Link>
      </p>
      <h1 className="products-title">Material Rolls (M)</h1>
      <p className="warehouse-field-hint" style={{ marginBottom: 16 }}>
        Categories checked here appear under the <strong>M</strong> button in the Catalog app Warehouses screen,
        separate from the main warehouse grid. Same product cards (qty, photo, sizes, pallet #).
      </p>
      {error ? <div className="warehouse-edit-alert" role="alert">{error}</div> : null}
      {savedOk ? <p className="warehouse-field-hint">Saved. Catalog Warehouses → M uses these categories.</p> : null}
      {loading ? <p>Loading…</p> : (
        <div className="locations-checkbox-group">
          {categories.length === 0 ? <p>No categories yet.</p> : null}
          {categories.map((c) => {
            const id = String(c.id);
            return (
              <label key={id} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                <input
                  type="checkbox"
                  className="locations-checkbox-input"
                  checked={selected.has(id)}
                  disabled={!canManage || saving}
                  onChange={() => toggle(id)}
                />
                <span>{c.name || id}</span>
              </label>
            );
          })}
        </div>
      )}
      {canManage ? (
        <div className="warehouse-form-actions" style={{ marginTop: 16 }}>
          <button
            type="button"
            className="product-form-btn product-form-btn--primary"
            disabled={saving || loading}
            onClick={save}
          >
            {saving ? 'Saving…' : 'Save categories'}
          </button>
        </div>
      ) : (
        <p className="warehouse-field-hint">Only catalog managers can change this list.</p>
      )}
    </div>
  );
}
