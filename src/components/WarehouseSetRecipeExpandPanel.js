import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { patchWarehouseAssemblyFields, saveWarehouseFactorySetRecipeQuantities } from '../services/warehouseCatalog';
import WarehouseAssemblyThumbnail from './WarehouseAssemblyThumbnail';
import { formatAssemblyDimensions } from '../utils/warehouseAssemblySpecs';
import { overlaySkuFamilyIdentity } from '../utils/warehouseSkuFamilyIdentity';
import {
  resolveWarehouseFloor2PortalImageUrl,
} from '../utils/farmWarehouseCatalogView';
import { resolveFloor1CatalogImageUrlForAssembly } from '../utils/warehouseFloor1CatalogImage';

function recipeKey(setId, componentId) {
  return `${setId}:${componentId}`;
}

function dimDraftKey(componentId, field) {
  return `${componentId}:${field}`;
}

function numOrEmpty(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

function SetRecipeComponentRow({
  line,
  setId,
  displayComp,
  allAssemblies,
  listFloor = 'floor1',
  canEdit,
  savingRecipe,
  recipeDraft,
  dimDraft,
  onRecipeDraftChange,
  onDimDraftChange,
  onComponentFieldsUpdated,
  onError,
}) {
  const navigate = useNavigate();
  const cid = String(line?.component_assembly_id || '');
  const [dimSaving, setDimSaving] = useState(false);

  const qtyKey = recipeKey(setId, cid);
  const qtyValue = recipeDraft?.[qtyKey] !== undefined
    ? recipeDraft[qtyKey]
    : String(Math.max(1, Number(line?.quantity) || 1));

  const dimL = dimDraft?.[dimDraftKey(cid, 'dim_length')] ?? numOrEmpty(displayComp?.dim_length);
  const dimW = dimDraft?.[dimDraftKey(cid, 'dim_width')] ?? numOrEmpty(displayComp?.dim_width);
  const dimH = dimDraft?.[dimDraftKey(cid, 'dim_height')] ?? numOrEmpty(displayComp?.dim_height);

  const saveDims = async () => {
    if (!canEdit || !cid || dimSaving) return;
    setDimSaving(true);
    try {
      const patch = await patchWarehouseAssemblyFields(cid, {
        dim_length: dimL,
        dim_width: dimW,
        dim_height: dimH,
      });
      onComponentFieldsUpdated?.(cid, {
        dim_length: patch.dim_length,
        dim_width: patch.dim_width,
        dim_height: patch.dim_height,
      });
      onDimDraftChange?.((prev) => {
        const next = { ...(prev || {}) };
        delete next[dimDraftKey(cid, 'dim_length')];
        delete next[dimDraftKey(cid, 'dim_width')];
        delete next[dimDraftKey(cid, 'dim_height')];
        return next;
      });
    } catch (err) {
      onError?.(err?.message || 'Failed to save dimensions');
    } finally {
      setDimSaving(false);
    }
  };

  const sku = String(displayComp?.family_sku || '').trim() || '—';
  const name = String(displayComp?.name || '').trim() || 'Product';
  const useFloor2Wip = listFloor === 'floor2';
  const thumbUrl = displayComp
    ? (useFloor2Wip
      ? resolveWarehouseFloor2PortalImageUrl(displayComp, allAssemblies)
      : resolveFloor1CatalogImageUrlForAssembly(displayComp, allAssemblies))
    : '';
  const thumbAssembly = displayComp
    ? { ...displayComp, image_url: thumbUrl || '' }
    : null;
  const thumbCanEdit = canEdit && (useFloor2Wip ? !thumbUrl : true);

  return (
    <tr className="warehouse-set-recipe-table__row">
      <td className="warehouse-set-recipe-table__photo">
        {thumbAssembly ? (
          <WarehouseAssemblyThumbnail
            assembly={thumbAssembly}
            canEdit={thumbCanEdit}
            thumbSize="40mm"
            onUpdated={(id, url) => onComponentFieldsUpdated?.(id, { image_url: url })}
            onError={onError}
          />
        ) : (
          <span className="warehouse-field-hint">—</span>
        )}
      </td>
      <td className="warehouse-set-recipe-table__product">
        <div className="warehouse-set-recipe-table__product-name">{name}</div>
        <code className="warehouse-set-recipe-table__sku">{sku}</code>
      </td>
      <td className="warehouse-set-recipe-table__qty">
        {canEdit ? (
          <input
            type="number"
            min={1}
            step={1}
            className="warehouse-inline-spec__input warehouse-set-recipe-table__qty-input"
            value={qtyValue}
            disabled={savingRecipe}
            aria-label={`Qty per set for ${name}`}
            onChange={(e) => {
              onRecipeDraftChange?.((prev) => ({
                ...(prev || {}),
                [qtyKey]: e.target.value,
              }));
            }}
          />
        ) : (
          <strong className="warehouse-set-recipe-table__qty-read">{qtyValue}</strong>
        )}
      </td>
      <td className="warehouse-set-recipe-table__dims">
        {canEdit ? (
          <span className="warehouse-inline-spec__dims warehouse-set-recipe-table__dims-edit">
            <input
              type="number"
              min="0"
              step="any"
              className="warehouse-inline-spec__input"
              value={dimL}
              placeholder="L"
              aria-label={`Length cm for ${name}`}
              disabled={dimSaving || savingRecipe}
              onChange={(e) => onDimDraftChange?.((prev) => ({
                ...(prev || {}),
                [dimDraftKey(cid, 'dim_length')]: e.target.value,
              }))}
              onBlur={saveDims}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
            <input
              type="number"
              min="0"
              step="any"
              className="warehouse-inline-spec__input"
              value={dimW}
              placeholder="W"
              aria-label={`Width cm for ${name}`}
              disabled={dimSaving || savingRecipe}
              onChange={(e) => onDimDraftChange?.((prev) => ({
                ...(prev || {}),
                [dimDraftKey(cid, 'dim_width')]: e.target.value,
              }))}
              onBlur={saveDims}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
            <input
              type="number"
              min="0"
              step="any"
              className="warehouse-inline-spec__input"
              value={dimH}
              placeholder="H"
              aria-label={`Height cm for ${name}`}
              disabled={dimSaving || savingRecipe}
              onChange={(e) => onDimDraftChange?.((prev) => ({
                ...(prev || {}),
                [dimDraftKey(cid, 'dim_height')]: e.target.value,
              }))}
              onBlur={saveDims}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            />
            <span className="warehouse-inline-spec__unit">cm</span>
          </span>
        ) : (
          <span className="warehouse-set-recipe-table__dims-read">
            {formatAssemblyDimensions(displayComp) || '—'}
          </span>
        )}
      </td>
      <td className="warehouse-set-recipe-table__actions">
        {canEdit && cid ? (
          <button
            type="button"
            className="warehouse-card-btn warehouse-set-recipe-table__edit-btn"
            onClick={() => navigate(`/warehouse-products/${cid}/edit`)}
          >
            Edit
          </button>
        ) : null}
      </td>
    </tr>
  );
}

export default function WarehouseSetRecipeExpandPanel({
  setAssembly,
  setLines,
  locationId,
  assemblies,
  /** floor1 = catalog image_url; floor2 = WIP / farm mirror photos */
  listFloor = 'floor1',
  canEdit,
  recipeDraft,
  onRecipeDraftChange,
  onSaved,
  onError,
  onComponentFieldsUpdated,
}) {
  const [saving, setSaving] = useState(false);
  const [dimDraft, setDimDraft] = useState({});
  const setId = String(setAssembly?.id || '');

  const resolveDisplayComp = useCallback((line) => {
    const cid = String(line?.component_assembly_id || '');
    const fromCatalog = cid
      ? (assemblies || []).find((row) => String(row.id) === cid)
      : null;
    const comp = fromCatalog || line?.component;
    if (!comp) return null;
    return overlaySkuFamilyIdentity(comp, assemblies);
  }, [assemblies]);

  const getQtyDraft = useCallback((line) => {
    const cid = String(line?.component_assembly_id || '');
    const key = recipeKey(setId, cid);
    if (recipeDraft?.[key] !== undefined) return recipeDraft[key];
    return String(Math.max(1, Number(line?.quantity) || 1));
  }, [recipeDraft, setId]);

  const handleSaveRecipe = async () => {
    if (!canEdit || !setId || saving) return;
    setSaving(true);
    try {
      const lines = (setLines || []).map((line) => ({
        component_assembly_id: line.component_assembly_id,
        quantity: Math.max(1, Math.floor(Number(getQtyDraft(line)) || 1)),
      }));
      await saveWarehouseFactorySetRecipeQuantities(setId, lines, {
        locationId,
        assemblies,
      });
      onRecipeDraftChange?.((prev) => {
        const next = { ...(prev || {}) };
        setLines.forEach((line) => {
          delete next[recipeKey(setId, line.component_assembly_id)];
        });
        return next;
      });
      onSaved?.();
    } catch (err) {
      onError?.(err?.message || 'Failed to save set components');
    } finally {
      setSaving(false);
    }
  };

  if (!setLines?.length) {
    return (
      <div className="warehouse-set-expand-panels">
        <p className="warehouse-field-hint" style={{ margin: 0 }}>
          No products in this set — edit the set to add components.
        </p>
      </div>
    );
  }

  return (
    <div className="warehouse-set-expand-panels">
      <p className="warehouse-set-expand-panel__title">Products in this set</p>
      <p className="warehouse-field-hint warehouse-set-expand-panel__hint">
        Quantities per complete set. Dimensions save per component when you leave each field.
        Set volume uses these components only.
      </p>
      <div className="warehouse-set-recipe-table-wrap">
        <table className="warehouse-set-recipe-table">
          <thead>
            <tr>
              <th className="warehouse-set-recipe-table__th-photo">Photo</th>
              <th className="warehouse-set-recipe-table__th-product">Product</th>
              <th className="warehouse-set-recipe-table__th-qty">Qty / set</th>
              <th className="warehouse-set-recipe-table__th-dims">L × W × H (cm)</th>
              {canEdit ? <th className="warehouse-set-recipe-table__th-actions">Actions</th> : null}
            </tr>
          </thead>
          <tbody>
            {setLines.map((line) => (
              <SetRecipeComponentRow
                key={String(line.component_assembly_id)}
                line={line}
                setId={setId}
                displayComp={resolveDisplayComp(line)}
                allAssemblies={assemblies}
                listFloor={listFloor}
                canEdit={canEdit}
                savingRecipe={saving}
                recipeDraft={recipeDraft}
                dimDraft={dimDraft}
                onRecipeDraftChange={onRecipeDraftChange}
                onDimDraftChange={setDimDraft}
                onComponentFieldsUpdated={onComponentFieldsUpdated}
                onError={onError}
              />
            ))}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <button
          type="button"
          className="kitwe-btn kitwe-btn-primary kitwe-btn-compact warehouse-set-recipe-table__save"
          disabled={saving}
          onClick={handleSaveRecipe}
        >
          {saving ? 'Saving…' : 'Save set quantities'}
        </button>
      ) : null}
    </div>
  );
}