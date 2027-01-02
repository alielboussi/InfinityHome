import { orderLabelBatch } from './utils/warehouseLabelOrder.js';
import { compareCatalogNames, compareVariants } from './utils/warehouseCatalogOrder';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import BackToDashboard from './BackToDashboard';
import db from './dataClient';
import './kitwe-catalog-page.css';
import './storeroom-portal.css';
import {
  CARPENTRY_WAREHOUSE_NAMES,
  listStoreroomLocations,
  storeroomLabelForWarehouseIndex,
} from './constants/carpentryWarehouses';
import FarmWarehouseFootprintPanel from './components/FarmWarehouseFootprintPanel';
import FarmWarehouseFootprintAllSummary from './components/FarmWarehouseFootprintAllSummary';
import WarehouseAssemblyInlineSpecs from './components/WarehouseAssemblyInlineSpecs';
import {
  formatWarehouseVolumeM3,
  readWarehouseFootprintM,
} from './utils/farmWarehouseFootprint';
import { estimatedOccupiedVolumeFromBaseQty, formatVolumeM3, locationCapacitySummary, occupiedVolumeFromEntry, sumStoreroomOccupiedVolume } from './utils/storeroomVolume';
import { parseStoreroomMaterialMeta } from './utils/productionPortalCatalog';
import { generateRandomWarehouseSku16 } from './utils/warehouseRandomSku';
import { useMaterialUomOptions } from './hooks/useMaterialUomOptions';
import { labelFromMaterialUomCode } from './constants/carpentryUom';
import {
  postCarpentryCatalog,
  postStoreroomCreate,
  postStoreroomDeleteStock,
  postStoreroomLookupSku,
  postStoreroomReceive,
  postStoreroomUpdateMaterial,
} from './services/carpentryCatalogApi';
import { normalizeWarehouseProductSku } from './utils/warehouseScanResolver';
import { generateProductCreateOperationId, generateVariantClientKey } from './utils/warehouseProductGroups';
import {
  clearPendingStockOp,
  fingerprintStockOpPayload,
  storeroomStockDraftKey,
  takePendingStockOp,
} from './utils/storeroomPendingStockOp';
import { storeroomEditPayload } from './utils/storeroomEditPayload';
import { editVariation, prefillVariation, variationDefaults } from './utils/storeroomVariationDefaults';
import CountryOfOriginSelect from './components/CountryOfOriginSelect';
import StoreroomPackagingFields from './components/StoreroomPackagingFields';
import StoreroomPhotoField from './components/StoreroomPhotoField';
import WarehouseAssemblyThumbnail from './components/WarehouseAssemblyThumbnail';
import {
  assertStoreroomPackaging,
  formatOccupancyBreakdown,
  buildStoreroomOpeningPayload,
  emptyStoreroomPackaging,
  formatStoreroomPackagingSummary,
  packagingFromAssembly,
  packagingIsEnabled,
  stockEntryHasExplicitQuantity,
  storeroomDisplayImageUrl,
  unitsFromPackagingEntry,
} from './utils/storeroomPackaging';
import {
  uploadWarehouseAssemblyImage,
  uploadWarehouseProductGroupImage,
} from './services/warehouseCatalog';
import {
  COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE,
  formatCountryOfOriginDisplay,
  interactiveCreateDraftReset,
  readCountryOfOrigin,
} from './utils/countryOfOrigin';
import { canManageCatalog, getCurrentUser } from './accessControl';
import { useAuthProfileMobileGrant } from './hooks/useAuthProfileMobileGrant';
import { isCatalogPageLabelPrintAllowed } from './mobile/mobileAccessManifest';
import { readParentProductName, readProductGroupId, readVariantName } from './utils/warehouseProductGroups';
import {
  addBulkLabelIds,
  removeBulkLabelIds,
} from './utils/warehouseBulkLabelSelection';
import { checkboxHeaderState } from './utils/storeroomLabelV2';
import StoreroomLabelPrintDialog, {
  StoreroomLabelPrintIconButton,
  StoreroomVariantLabelPicker,
} from './components/StoreroomLabelPrintDialog';
import { FaCheck } from 'react-icons/fa';

const STOREROOM_DIM_UNITS = ['mm', 'cm', 'm'];

const STOREROOM_INV_PAGE_SIZE = 40;

function rowHasPrintableSku(row) {
  const sku = String(row?.sku || '').trim();
  return Boolean(sku) && sku !== '—';
}

function stockBadge(qty, minQty) {
  const n = Number(qty) || 0;
  const min = Number(minQty) || 0;
  if (n <= 0) return { cls: 'is-out', label: 'Out of stock' };
  if (min > 0 && n <= min) return { cls: 'is-low', label: 'Low stock' };
  return { cls: 'is-ok', label: 'Available' };
}

function emptyStoreroomVariantDraft(defaultCountry = '') {
  return {
    key: generateVariantClientKey(),
    variant_name: '',
    quantity: '',
    dim_length: '',
    dim_width: '',
    dim_height: '',
    dim_unit: 'mm',
    default_uom: '',
    min_qty: '',
    family_sku: generateRandomWarehouseSku16(),
    country_of_origin: defaultCountry || '',
    countryManual: false,
    packaging: emptyStoreroomPackaging(),
    quantityEntry: 'direct',
    boxes: '',
    packets: '',
    loose: '',
    qty_by_level: {},
    variable_containers: [],
    photoFile: null,
    photoPreview: '',
  };
}

function StoreroomDimRow({ length, width, height, unit, onChange, disabled, id = 'storeroom-unit-dims' }) {
  return (
    <div className="storeroom-dim-row" id={id}>
      <div className="storeroom-field">
        <span>Length</span>
        <input className="kitwe-form-control" value={length} disabled={disabled} onChange={(e) => onChange({ dim_length: e.target.value })} />
      </div>
      <div className="storeroom-field">
        <span>Width</span>
        <input className="kitwe-form-control" value={width} disabled={disabled} onChange={(e) => onChange({ dim_width: e.target.value })} />
      </div>
      <div className="storeroom-field">
        <span>Height</span>
        <input className="kitwe-form-control" value={height} disabled={disabled} onChange={(e) => onChange({ dim_height: e.target.value })} />
      </div>
      <div className="storeroom-field">
        <span>Measurement unit</span>
        <select className="kitwe-form-control" value={unit || 'mm'} disabled={disabled} onChange={(e) => onChange({ dim_unit: e.target.value })}>
          {STOREROOM_DIM_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </div>
    </div>
  );
}

function isStoreroomMaterialAssembly(assembly) {
  return assembly?.metadata?.storeroom?.is_storeroom_material === true;
}

export default function CarpentryWarehouseStockPage({
  warehouseIndexOverride,
  embedInHub = false,
  roomKey,
  onRoomChange,
} = {}) {
  const { index } = useParams();
  const room = String(roomKey ?? warehouseIndexOverride ?? index ?? 'all');
  const isAllRooms = room === 'all';
  const warehouseIndex = isAllRooms ? 0 : Number(room);
  const indexValid = isAllRooms || (Number.isFinite(warehouseIndex) && warehouseIndex >= 1 && warehouseIndex <= 3);
  const locationName = (!isAllRooms && indexValid) ? CARPENTRY_WAREHOUSE_NAMES[warehouseIndex - 1] : '';
  const pageTitle = isAllRooms
    ? 'All storerooms'
    : (storeroomLabelForWarehouseIndex(warehouseIndex) || locationName);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [locationId, setLocationId] = useState('');
  const [storerooms, setStorerooms] = useState([]);
  const [rows, setRows] = useState([]);
  const [materialName, setMaterialName] = useState('');
  const [materialSku, setMaterialSku] = useState(() => generateRandomWarehouseSku16());
  const [createQty, setCreateQty] = useState('');
  const [createMinQty, setCreateMinQty] = useState('');
  const [createUom, setCreateUom] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [append, setAppend] = useState(null);
  const [createDefaults, setCreateDefaults] = useState(null);
  const [appendDefaults, setAppendDefaults] = useState(null);
  const [newVariants, setNewVariants] = useState([]);
  const appendPanel = useRef(null);
  useEffect(() => {
    if (append) appendPanel.current?.scrollIntoView({ block: 'start' });
  }, [append]);
  const [receiveDrafts, setReceiveDrafts] = useState({});
  const [stockBusyId, setStockBusyId] = useState('');
  const [stockSearch, setStockSearch] = useState('');
  const [stockPickId, setStockPickId] = useState('');
  const [stockPickQty, setStockPickQty] = useState('1');
  const [stockSearchRows, setStockSearchRows] = useState([]);
  const [stockSearchLoading, setStockSearchLoading] = useState(false);
  const [editingId, setEditingId] = useState('');
  const [editDraft, setEditDraft] = useState(null);
  const [notice, setNotice] = useState('');
  const [skuLinkHint, setSkuLinkHint] = useState('');
  const [skuLookupBusy, setSkuLookupBusy] = useState(false);
  const [createWithVariants, setCreateWithVariants] = useState(false);
  const createOperationIdRef = useRef('');
  const receiveOpIdRef = useRef({});
  const correctOpIdRef = useRef({});
  const [createQtyEntry, setCreateQtyEntry] = useState('direct');
  const [imageUploadNotice, setImageUploadNotice] = useState('');
  const [storeroomVariantDrafts, setStoreroomVariantDrafts] = useState(() => ([emptyStoreroomVariantDraft('')]));
  const [defaultCountryOfOrigin, setDefaultCountryOfOrigin] = useState('');
  const [countryFieldError, setCountryFieldError] = useState('');
  const [createPackaging, setCreatePackaging] = useState(() => emptyStoreroomPackaging());
  const [createBoxes, setCreateBoxes] = useState('');
  const [createPackets, setCreatePackets] = useState('');
  const [createLoose, setCreateLoose] = useState('');
  const [createQtyByLevel, setCreateQtyByLevel] = useState({});
  const [createVariable, setCreateVariable] = useState([]);
  const [createPhotoFile, setCreatePhotoFile] = useState(null);
  const [createPhotoPreview, setCreatePhotoPreview] = useState('');
  const [createDimLength, setCreateDimLength] = useState('');
  const [createDimWidth, setCreateDimWidth] = useState('');
  const [createDimHeight, setCreateDimHeight] = useState('');
  const [createDimUnit, setCreateDimUnit] = useState('mm');
  const [portalTab, setPortalTab] = useState('inventory');
  const [variantCollapsed, setVariantCollapsed] = useState({});
  const [receivePickId, setReceivePickId] = useState('');
  const [receiveSearch, setReceiveSearch] = useState('');
  const [labelSelected, setLabelSelected] = useState(() => new Set());
  const [groupEdit, setGroupEdit] = useState(null);
  const [savingParent, setSavingParent] = useState(false);
  const editorPanel = useRef(null);
  useEffect(() => {
    editorPanel.current?.scrollIntoView?.({ block: 'start' });
  }, [editingId, groupEdit?.id]);
  const groupPreview = groupEdit?.preview || editDraft?.preview;
  useEffect(() => () => {
    if (groupPreview) URL.revokeObjectURL(groupPreview);
  }, [groupPreview]);
  const [expandedProducts, setExpandedProducts] = useState(() => new Set());
  const [labelPage, setLabelPage] = useState(0);
  const [labelDialogItems, setLabelDialogItems] = useState(null);
  const [variantPicker, setVariantPicker] = useState(null);
  const { grant: mobileGrant } = useAuthProfileMobileGrant();
  const canPrintLabels = canManageCatalog(getCurrentUser())
    || isCatalogPageLabelPrintAllowed(mobileGrant, 'warehouse_storerooms', getCurrentUser()?.email);

  const { options: uomOptions, defaultUom, loading: uomLoading } = useMaterialUomOptions();

  useEffect(() => {
    if (defaultUom && !createUom) setCreateUom(defaultUom);
  }, [defaultUom, createUom]);

  const load = useCallback(async () => {
    if (!indexValid) return;
    setLoading(true);
    setError('');
    try {
      const { data: locs, error: locErr } = await db.from('locations').select('id, name, metadata');
      if (locErr) throw new Error(locErr.message || 'Failed to load locations');
      const rooms = listStoreroomLocations(locs || []);
      setStorerooms(rooms);
      const activeRoom = isAllRooms
        ? null
        : (rooms.find((r) => r.storeroom_index === warehouseIndex)
          || rooms.find((r) => String(r.name || '').trim() === locationName));
      if (!isAllRooms && !activeRoom?.id) {
        setError(`Location "${locationName}" not found. Run node scripts/seedCarpentryWarehouseLocations.js`);
        setRows([]);
        return;
      }
      setLocationId(String(activeRoom?.id || ''));
      const locIds = isAllRooms ? rooms.map((r) => r.id) : [activeRoom.id];
      const { data: inv, error: invErr } = await db
        .from('warehouse_assembly_inventory')
        .select('assembly_id, quantity, location_id, inventory_revision, physical_occupancy')
        .in('location_id', locIds);
      if (invErr) throw new Error(invErr.message || 'Failed to load stock');
      const invRows = inv || [];
      const ids = [...new Set(invRows.map((r) => r.assembly_id).filter(Boolean))];
      let assemblyById = new Map();
      if (ids.length) {
        const { data: assemblies, error: aErr } = await db
          .from('warehouse_assemblies')
          .select('id, name, family_sku, image_url, metadata, dim_length, dim_width, dim_height, dim_unit')
          .in('id', ids);
        if (aErr) throw new Error(aErr.message || 'Failed to load products');
        assemblyById = new Map((assemblies || []).map((a) => [String(a.id), a]));
      }
      const grouped = new Map();
      const groupIds = [...new Set([...assemblyById.values()].map(readProductGroupId).filter(Boolean))];
      const groups = new Map();
      if (groupIds.length) {
        const result = await db.from('warehouse_product_groups').select('id, name, image_url').in('id', groupIds);
        for (const group of result.data || []) groups.set(String(group.id), group);
        if (result.error) setError('Could not load parent images. ' + result.error.message);
      }
      invRows.forEach((r) => {
        const aid = String(r.assembly_id || '');
        const asm = assemblyById.get(aid);
        if (!aid || !asm || !isStoreroomMaterialAssembly(asm)) return;
        const prev = grouped.get(aid) || {
          assembly_id: aid,
          sku: asm.family_sku || '—',
          name: asm.name || aid,
          product_group_id: readProductGroupId(asm),
          group_image: groups.get(readProductGroupId(asm))?.image_url || '',
          parent_name: readParentProductName(asm, groups.get(readProductGroupId(asm))),
          dim_unit: asm.metadata?.storeroom?.dim_unit || asm.dim_unit || 'mm',
          variant_name: readVariantName(asm),
          default_uom: parseStoreroomMaterialMeta(asm).default_uom,
          min_qty: parseStoreroomMaterialMeta(asm).min_qty || 0,
          dim_length: asm.dim_length,
          dim_width: asm.dim_width,
          dim_height: asm.dim_height,
          country_of_origin: readCountryOfOrigin(asm),
          image_url: storeroomDisplayImageUrl(asm, groups.get(readProductGroupId(asm))?.image_url),
          packaging: packagingFromAssembly(asm),
          parent_image_url: String(groups.get(readProductGroupId(asm))?.image_url || asm.metadata?.parent_image_url || '').trim(),
          qty_by_location: {},
          occupancy_by_location: {},
          revision_by_location: {},
        };
        const lid = String(r.location_id || '');
        prev.qty_by_location[lid] = (prev.qty_by_location[lid] || 0) + (Number(r.quantity) || 0);
        prev.occupancy_by_location[lid] = r.physical_occupancy || null;
        prev.revision_by_location[lid] = r.inventory_revision || 0;
        grouped.set(aid, prev);
      });
      const tableRows = [...grouped.values()].map((row) => {
        const quantity = isAllRooms
          ? Object.values(row.qty_by_location).reduce((sum, n) => sum + (Number(n) || 0), 0)
          : (Number(row.qty_by_location[activeRoom.id]) || 0);
        return {
          ...row,
          quantity,
          location_id: isAllRooms ? undefined : String(activeRoom.id),
          physical_occupancy: isAllRooms ? null : (row.occupancy_by_location[String(activeRoom.id)] || null),
          inventory_revision: isAllRooms ? undefined : (row.revision_by_location[String(activeRoom.id)] || 0),
        };
      }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      setRows(tableRows);

    } catch (err) {
      setError(err?.message || 'Failed to load stock');
    } finally {
      setLoading(false);
    }
  }, [indexValid, isAllRooms, warehouseIndex, locationName]);

  useEffect(() => {
    if (indexValid) load();
  }, [indexValid, load]);

  useEffect(() => {
    setLabelSelected(new Set());
    setLabelPage(0);
    setExpandedProducts(new Set());
    setGroupEdit(null);
    setEditingId('');
    setEditDraft(null);
    setLabelDialogItems(null);
    setVariantPicker(null);
  }, [locationId, room]);

  useEffect(() => {
    const q = stockSearch.trim().toLowerCase();
    if (q.length < 2) {
      setStockSearchRows([]);
      return undefined;
    }
    let cancelled = false;
    setStockSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const { data, error: qErr } = await db
          .from('warehouse_assemblies')
          .select('id, name, family_sku, metadata')
          .order('name')
          .limit(500);
        if (qErr) throw new Error(qErr.message || 'Search failed');
        const filtered = (data || [])
          .filter((a) => isStoreroomMaterialAssembly(a))
          .filter((a) => String(a.name || '').toLowerCase().includes(q)
            || String(a.family_sku || '').toLowerCase().includes(q))
          .slice(0, 12);
        if (!cancelled) setStockSearchRows(filtered);
      } catch {
        if (!cancelled) setStockSearchRows([]);
      } finally {
        if (!cancelled) setStockSearchLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [stockSearch]);


  const receiveRowStock = async (row) => {
    if (!locationId || stockBusyId) return;
    const id = String(row.assembly_id);
    const draft = receiveDrafts[id] || {};
    const pkg = row.packaging;
    const recvPayload = packagingIsEnabled(pkg)
      ? (String(draft.quantity_entry || '') === 'direct'
        ? { quantity_entry: 'direct', quantity: draft.quantity }
        : {
          quantity_entry: 'packaging',
          boxes: draft.boxes,
          packets: draft.packets,
          loose: draft.loose,
          qty_by_level: draft.qty_by_level,
          variable_containers: draft.variable_containers,
        })
      : { quantity: draft.quantity };
    const draftKey = storeroomStockDraftKey('recv', id, locationId);
    const payloadFp = fingerprintStockOpPayload({
      ...recvPayload,
      expected_quantity: Number(row.quantity) || 0,
    });
    const stockOpId = takePendingStockOp(receiveOpIdRef.current, draftKey, payloadFp);
    let addQty = 0;
    try {
      addQty = packagingIsEnabled(pkg) && String(draft.quantity_entry || '') !== 'direct'
        ? unitsFromPackagingEntry(pkg, recvPayload)
        : Number(draft.quantity);
    } catch (err) {
      setError(err?.message || 'Invalid receive quantity');
      return;
    }
    if (!(addQty > 0)) {
      setError('Enter a quantity greater than zero.');
      return;
    }
    const current = Number(row.quantity) || 0;
    if (!window.confirm(`Current stock ${current}. Receive ${addQty}. Resulting stock ${current + addQty}. Continue?`)) {
      return;
    }
    setStockBusyId(`recv-${id}`);
    setError('');
    try {
      await postStoreroomReceive({
        assembly_id: id,
        location_id: locationId,
        expected_quantity: Number(row.quantity) || 0,
        stock_op_id: stockOpId,
        packaging: pkg,
        ...recvPayload,
      });
      clearPendingStockOp(receiveOpIdRef.current, draftKey);
      setReceiveDrafts((prev) => ({ ...prev, [id]: {} }));
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to receive stock');
    } finally {
      setStockBusyId('');
    }
  };

  const startEditRow = (row) => {
    const id = String(row.assembly_id);
    setNotice('');
    setError('');
    setGroupEdit(null);
    setEditingId(id);
    const original = {
      sku: row.sku === '—' ? '' : String(row.sku || ''),
      name: String((row.product_group_id && row.variant_name) || row.name || ''),
      dim_length: String(row.dim_length ?? ''),
      dim_width: String(row.dim_width ?? ''),
      dim_height: String(row.dim_height ?? ''),
      dim_unit: row.dim_unit || 'mm',
      uom: String(row.default_uom || defaultUom || ''),
      qty: String(row.quantity ?? ''),
      minQty: row.min_qty ? String(row.min_qty) : '',
      country_of_origin: row.country_of_origin || '',
      packaging: row.packaging || emptyStoreroomPackaging(),
    };
    setEditDraft({ ...original, original, row, id, image: row.image_url, file: null, preview: '',
      reason: '', quantityEntry: 'direct', boxes: '', packets: '', loose: '' });
  };

  const cancelEditRow = () => {
    setEditingId('');
    setEditDraft(null);
  };

  const saveEditRow = async (row) => {
    if (!locationId || !editDraft || editDraft.processing || stockBusyId) return;
    const id = String(row.assembly_id);
    setStockBusyId(`edit-${id}`);
    setError('');
    setNotice('');
    try {
      if (!editDraft.sku.trim()) throw new Error('Enter a SKU.');
      if (!stockEntryHasExplicitQuantity({ ...editDraft, quantity: editDraft.qty })) {
        throw new Error('Enter the current quantity, including zero.');
      }

      const packed = editDraft.quantityEntry === 'packaging';
      const qty = packed
        ? String(unitsFromPackagingEntry(editDraft.packaging, editDraft, { uom: editDraft.uom }))
        : editDraft.qty;
      const payload = storeroomEditPayload(id, locationId, { ...editDraft, qty });
      if (payload?.packaging) {
        assertStoreroomPackaging(payload.packaging);
        payload.packaging_op_id = editDraft.packagingOp;
      }
      let editCorrectDraftKey = '';
      if (payload?.quantity !== undefined) {
        if (!editDraft.reason.trim()) throw new Error('A reason is required for stock corrections.');
        payload.reason = editDraft.reason.trim();
        if (packed) {
          const { boxes, packets, loose, qty_by_level, variable_containers } = editDraft;
          Object.assign(payload, { quantity_entry: 'packaging', boxes, packets, loose, qty_by_level, variable_containers });
        }
        editCorrectDraftKey = storeroomStockDraftKey('correct-edit', id, locationId);
        payload.stock_op_id = takePendingStockOp(
          correctOpIdRef.current,
          editCorrectDraftKey,
          fingerprintStockOpPayload({
            quantity: payload.quantity,
            correct: true,
            expected_quantity: payload.expected_quantity,
          }),
        );
      }
      if (payload) await postStoreroomUpdateMaterial(payload);
      if (editCorrectDraftKey) {
        clearPendingStockOp(correctOpIdRef.current, editCorrectDraftKey);
      }
      if (editDraft.file) {
        try {
          await uploadWarehouseAssemblyImage(id, editDraft.file);
        } catch (err) {
          // Keep the selected file, but never resubmit a successful correction on photo retry.
          const { name, sku, uom, minQty, country_of_origin, packaging, dim_length, dim_width, dim_height, dim_unit } = editDraft;
          const original = { name, sku, uom, minQty, country_of_origin, packaging, dim_length, dim_width, dim_height, dim_unit, qty };
          setEditDraft(current => current?.id === id
            ? { ...current, original, qty, quantityEntry: 'direct', reason: '' } : current);
          if (payload) await load();
          setError((payload ? 'Details saved. ' : '') + 'Photo upload failed. Retry Save changes. ' + (err?.message || ''));
          return;
        }
      }
      if (payload || editDraft.file) setNotice('Changes saved.');
      cancelEditRow();
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to update material');
    } finally {
      setStockBusyId('');
    }
  };

  const deleteRow = async (row) => {
    if (!locationId) return;
    const id = String(row.assembly_id);
    const label = row.name || row.sku || id;
    if (!window.confirm(
      `Remove "${label}" from ${pageTitle}? The material record stays on file; only stock at this storeroom is cleared.`,
    )) return;
    setStockBusyId(`del-${id}`);
    setError('');
    try {
      await postStoreroomDeleteStock({
        assembly_id: id,
        location_id: locationId,
      });
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to remove material from storeroom');
    } finally {
      setStockBusyId('');
    }
  };

  const submitStockExisting = async (e) => {
    e.preventDefault();
    if (!locationId || !stockPickId) return;
    setStockBusyId(`pick-${stockPickId}`);
    setError('');
    try {
      const picked = rows.find((r) => String(r.assembly_id) === String(stockPickId));
      const displayed = Number(picked?.quantity) || 0;
      const draftKey = storeroomStockDraftKey('recv-existing', stockPickId, locationId);
      const payloadFp = fingerprintStockOpPayload({
        quantity: stockPickQty,
        expected_quantity: displayed,
      });
      const stockOpId = takePendingStockOp(receiveOpIdRef.current, draftKey, payloadFp);
      await postStoreroomReceive({
        assembly_id: stockPickId,
        location_id: locationId,
        quantity: stockPickQty,
        expected_quantity: displayed,
        stock_op_id: stockOpId,
      });
      clearPendingStockOp(receiveOpIdRef.current, draftKey);
      setStockSearch('');
      setStockPickId('');
      setStockPickQty('1');
      setStockSearchRows([]);
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to set stock');
    } finally {
      setStockBusyId('');
    }
  };

  const pickStockMaterial = (assembly) => {
    setStockPickId(String(assembly.id));
    setStockSearch(`${assembly.family_sku || ''} ${assembly.name || ''}`.trim());
    setStockSearchRows([]);
  };

  const regenerateSku = () => {
    setMaterialSku(generateRandomWarehouseSku16());
    setSkuLinkHint('');
  };

  const lookupSkuForCreateForm = useCallback(async (rawSku) => {
    const sku = normalizeWarehouseProductSku(rawSku);
    if (!sku || sku.length < 6) {
      setSkuLinkHint('');
      return;
    }
    setSkuLookupBusy(true);
    try {
      const hit = await postStoreroomLookupSku(sku);
      if (hit?.eligible && hit?.name) {
        setMaterialName(hit.name);
        if (hit.default_uom) setCreateUom((prev) => prev || hit.default_uom);
        setSkuLinkHint(
          `Same SKU as another storeroom — using “${hit.name}”. Saving adds opening qty here only.`,
        );
      } else if (hit?.found && !hit?.eligible) {
        setSkuLinkHint(
          'This SKU belongs to a warehouse product, not a storeroom material. Use a different SKU or add stock via “Stock at this storeroom”.',
        );
      } else {
        setSkuLinkHint('');
      }
    } catch {
      setSkuLinkHint('');
    } finally {
      setSkuLookupBusy(false);
    }
  }, []);

  const submitCreate = async (e, parent = null) => {
    e.preventDefault();
    if (createBusy) return;
    if (parent && (!parent.id || parent.location !== locationId || parent.room !== room)) {
      setError('Return to the original storeroom before adding variations.');
      return;
    }
    const productName = parent ? parent.name : materialName.trim();
    if (!locationId) {
      setError('Select a storeroom before saving. The form was not submitted.');
      return;
    }
    if (!productName) {
      setError('Enter a material name.');
      return;
    }
    setCreateBusy(true);
    setImageUploadNotice('');
    setNotice('');
    setError('');
    try {
      const skuTrim = materialSku.trim();
      if (parent || createWithVariants) {
        const variantRows = parent ? newVariants : storeroomVariantDrafts;
        if (variantRows.some((v) => !String(v.variant_name || '').trim())) {
          setError('Name each variation or remove empty rows.');
          return;
        }
        if (!variantRows.length) {
          setError('Add at least one variant with a name.');
          setCreateBusy(false);
          return;
        }
        const missingCountry = variantRows.some((v) => !String(v.country_of_origin || '').trim());
        if (missingCountry) {
          setCountryFieldError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
          setError('Each variation needs its own country of origin.');
          setCreateBusy(false);
          return;
        }
        const missingUom = variantRows.some((v) => !String(v.default_uom || '').trim());
        if (missingUom) {
          setError('Each variation needs its own base unit of measurement.');
          setCreateBusy(false);
          return;
        }
        const missingQty = variantRows.some((v) => !stockEntryHasExplicitQuantity({
          packaging: v.packaging,
          quantityEntry: packagingIsEnabled(v.packaging) ? (v.quantityEntry || 'packaging') : 'direct',
          quantity: v.quantity,
          boxes: v.boxes,
          packets: v.packets,
          loose: v.loose,
          qty_by_level: v.qty_by_level,
          variable_containers: v.variable_containers,
        }));
        if (missingQty) {
          setError('Enter an opening quantity for each variation. Zero is allowed if you type 0.');
          setCreateBusy(false);
          return;
        }
        setCountryFieldError('');
        if (!parent && !createOperationIdRef.current) {
          createOperationIdRef.current = generateProductCreateOperationId();
        }
        const result = await postStoreroomCreate({
          name: productName,
          ...(parent ? { product_group_id: parent.id, append_variants: true } : {}),
          location_id: locationId,
          require_country_of_origin: true,
          create_operation_id: parent ? parent.op : createOperationIdRef.current,
          variants: variantRows.map((v) => ({
            client_key: v.key,
            variant_name: String(v.variant_name).trim(),
            dim_length: v.dim_length,
            dim_width: v.dim_width,
            dim_height: v.dim_height,
            dim_unit: v.dim_unit || 'mm',
            default_uom: v.default_uom,
            min_qty: v.min_qty,
            family_sku: v.family_sku,
            country_of_origin: v.country_of_origin || '',
            ...buildStoreroomOpeningPayload({
              packaging: v.packaging,
              quantity: v.quantity,
              boxes: v.boxes,
              packets: v.packets,
              loose: v.loose,
              qty_by_level: v.qty_by_level,
              variable_containers: v.variable_containers,
              quantityEntry: packagingIsEnabled(v.packaging)
                ? (v.quantityEntry || 'packaging')
                : 'direct',
            }),
          })),
        });
        const photoFailures = [];
        if (!parent && createPhotoFile && result?.product_group_id) {
          try {
            await uploadWarehouseProductGroupImage(result.product_group_id, createPhotoFile);
          } catch (uploadErr) {
            photoFailures.push(`parent: ${uploadErr?.message || 'upload failed'}`);
          }
        }
        const savedVars = result?.variants || [];
        for (let i = 0; i < variantRows.length; i += 1) {
          const file = variantRows[i].photoFile;
          const aid = savedVars.find((s) => s.client_key === variantRows[i].key)?.assembly_id;
          if (file && !aid) {
            photoFailures.push(`${variantRows[i].variant_name || 'variant'}: missing saved id`);
          }
          if (file && aid) {
            try {
              await uploadWarehouseAssemblyImage(aid, file);
            } catch (uploadErr) {
              photoFailures.push(`${variantRows[i].variant_name || 'variant'}: ${uploadErr?.message || 'upload failed'}`);
            }
          }
        }
        if (photoFailures.length) {
          setImageUploadNotice(`Material saved. Photo upload incomplete (${photoFailures.join('; ')}). Retry from the row thumbnail — do not recreate the product.`);
        }
        if (parent) {
          setAppend(null);
          setNewVariants([]);
          setNotice(savedVars.length === 1
            ? `Added ${savedVars[0].variant_name} to ${parent.name}.`
            : `Added ${savedVars.length} variations to ${parent.name}.`);
          await load();
          return;
        }
        if (result?.linked_existing_storeroom_material) {
          setNotice(`Linked existing material “${result.name || materialName}” — stock updated at ${pageTitle}.`);
        }
      } else {
        if (!skuLinkHint && !String(defaultCountryOfOrigin || '').trim()) {
          setCountryFieldError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
          setError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
          setCreateBusy(false);
          return;
        }
        if (!stockEntryHasExplicitQuantity({
          packaging: createPackaging,
          quantityEntry: packagingIsEnabled(createPackaging) ? createQtyEntry : 'direct',
          quantity: createQty,
          boxes: createBoxes,
          packets: createPackets,
          loose: createLoose,
          qty_by_level: createQtyByLevel,
          variable_containers: createVariable,
        })) {
          setError('Enter an opening quantity. Zero is allowed if you type 0.');
          setCreateBusy(false);
          return;
        }
        setCountryFieldError('');
        if (!createOperationIdRef.current) {
          createOperationIdRef.current = generateProductCreateOperationId();
        }
        const result = await postStoreroomCreate({
          name: materialName.trim(),
          location_id: locationId,
          create_operation_id: createOperationIdRef.current,
          default_uom: createUom,
          min_qty: createMinQty,
          ...(skuTrim ? { family_sku: skuTrim } : { generate_sku: true }),
          country_of_origin: defaultCountryOfOrigin || '',
          require_country_of_origin: true,
          dim_length: createDimLength,
          dim_width: createDimWidth,
          dim_height: createDimHeight,
          dim_unit: createDimUnit,
          ...buildStoreroomOpeningPayload({
            packaging: createPackaging,
            quantity: createQty,
            boxes: createBoxes,
            packets: createPackets,
            loose: createLoose,
            qty_by_level: createQtyByLevel,
            variable_containers: createVariable,
            quantityEntry: packagingIsEnabled(createPackaging) ? createQtyEntry : 'direct',
          }),
        });
        if (createPhotoFile && result?.assembly_id) {
          try {
            await uploadWarehouseAssemblyImage(result.assembly_id, createPhotoFile);
          } catch (uploadErr) {
            setImageUploadNotice(`Material saved. Photo upload failed (${uploadErr?.message || 'upload failed'}). Retry from the row thumbnail — do not recreate the product.`);
          }
        }
        if (result?.linked_existing_storeroom_material) {
          setNotice(`Linked existing material “${result.name || materialName}” — stock updated at ${pageTitle}.`);
        }
      }
      setPortalTab('inventory');
      const reset = interactiveCreateDraftReset();
      setMaterialName('');
      setMaterialSku(generateRandomWarehouseSku16());
      setCreateQty('');
      setCreateMinQty('');
      setCreateUom(defaultUom || '');
      setSkuLinkHint('');
      setDefaultCountryOfOrigin(reset.defaultCountryOfOrigin);
      setCreateDefaults(null);
      setCreateWithVariants(reset.createWithVariants);
      setStoreroomVariantDrafts([emptyStoreroomVariantDraft('')]);
      setCountryFieldError('');
      createOperationIdRef.current = reset.createOperationId;
      setCreatePackaging(emptyStoreroomPackaging());
      setCreateBoxes('');
      setCreatePackets('');
      setCreateLoose('');
      setCreateQtyByLevel({});
      setCreateVariable([]);
      setCreatePhotoFile(null);
      setCreatePhotoPreview('');
      setCreateDimLength('');
      setCreateDimWidth('');
      setCreateDimHeight('');
      setCreateDimUnit('mm');
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to create material');
    } finally {
      setCreateBusy(false);
    }
  };

  const totalQty = useMemo(
    () => rows.reduce((sum, r) => sum + r.quantity, 0),
    [rows],
  );

  const uomLabelByCode = useMemo(() => {
    const map = new Map();
    (uomOptions || []).forEach((opt) => {
      if (opt?.value) map.set(String(opt.value), String(opt.label || opt.value));
    });
    return map;
  }, [uomOptions]);

  const formatUomLabel = (code) => {
    const key = String(code || '').trim();
    if (!key) return '—';
    return uomLabelByCode.get(key) || labelFromMaterialUomCode(key) || key;
  };

  const printableRows = useMemo(
    () => rows.filter((r) => rowHasPrintableSku(r)),
    [rows],
  );
  // Page by product. Only real SKU rows participate in stock and label operations.
  const products = useMemo(() => {
    const entries = new Map();
    for (const row of rows) {
      const groupId = row.product_group_id;
      const key = groupId ? 'group:' + groupId : 'item:' + row.assembly_id;
      if (!entries.has(key)) entries.set(key, { key, groupId, children: [] });
      entries.get(key).children.push(row);
    }
    const name = (entry) => entry.groupId
      ? entry.children.find((item) => item.parent_name)?.parent_name || 'Unnamed product'
      : entry.children[0].name;
    const grouped = Array.from(entries.values());
    grouped.forEach((entry) => entry.children.sort(compareVariants));
    return grouped.sort((a, b) => compareCatalogNames(name(a), name(b)));
  }, [rows]);
  const pageCount = Math.max(1, Math.ceil(products.length / STOREROOM_INV_PAGE_SIZE));
  useEffect(() => {
    setLabelPage((current) => Math.min(current, pageCount - 1));
  }, [pageCount]);
  const pageProducts = useMemo(() => {
    const start = labelPage * STOREROOM_INV_PAGE_SIZE;
    return products.slice(start, start + STOREROOM_INV_PAGE_SIZE);
  }, [products, labelPage]);
  const pageRows = useMemo(() => pageProducts.flatMap((product) => product.children), [pageProducts]);
  const displayRows = pageProducts.flatMap((product) => {
    if (!product.groupId) return product.children;
    if (!expandedProducts.has(product.groupId)) return [product];
    return [product, ...product.children.map((child, index) => ({
      ...child, lastVariation: index === product.children.length - 1,
    }))];
  });
  const pageIds = useMemo(
    () => pageRows.filter((r) => rowHasPrintableSku(r)).map((r) => String(r.assembly_id)),
    [pageRows],
  );
  const headerCheck = checkboxHeaderState(pageIds, labelSelected);
  const hiddenSelected = [...labelSelected].filter((id) => !pageIds.includes(id)).length;

  const beginAppend = (row) => {
    setError('');
    setAppendDefaults(null);
    setNewVariants([{ ...emptyStoreroomVariantDraft(row.country_of_origin), default_uom: row.default_uom }]);
    setAppend({ id: row.product_group_id, name: row.parent_name, location: locationId,
      room, country: row.country_of_origin, op: generateProductCreateOperationId() });
    setExpandedProducts((prev) => {
      const next = new Set(prev);
      next.add(row.product_group_id);
      return next;
    });
  };

  const saveParent = async (event) => {
    event.preventDefault();
    if (!groupEdit || groupEdit.processing || savingParent || !groupEdit.name.trim()) return;
    setSavingParent(true);
    setError('');
    setNotice('');
    try {
      const image = groupEdit.file ? await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the selected photo.'));
        reader.readAsDataURL(groupEdit.file);
      }) : undefined;
      await postCarpentryCatalog({
        op: 'edit-storeroom-group', group_id: groupEdit.id, name: groupEdit.name.trim(),
        previous_name: groupEdit.original, previous_image: groupEdit.image, image_base64: image,
      });
      setGroupEdit(null);
      await load();
      setNotice('Main product saved.');
    } catch (err) {
      setError(err?.message || 'Could not save the main product.');
    } finally {
      setSavingParent(false);
    }
  };

  const renderProductHeader = ({ key, groupId, children }) => {
    const first = children.find((item) => item.parent_name) || children[0];
    const ids = children.filter(rowHasPrintableSku).map((item) => String(item.assembly_id));
    const selection = checkboxHeaderState(ids, labelSelected);
    const expanded = expandedProducts.has(groupId);
    const totals = new Map();
    for (const item of children) {
      const unit = item.default_uom || '';
      totals.set(unit, (totals.get(unit) || 0) + item.quantity);
    }
    const units = Array.from(totals.keys());
    const toggle = (
      <button type="button" className="sr-variation-toggle" aria-expanded={expanded}
        aria-label={`${expanded ? 'Collapse' : 'Expand'} ${first.parent_name || 'product'} variations`}
        disabled={children.some((item) => String(item.assembly_id) === editingId)}
        onClick={() => setExpandedProducts((prev) => {
          const next = new Set(prev);
          if (next.has(groupId)) next.delete(groupId);
          else next.add(groupId);
          return next;
        })}>
        <span aria-hidden="true">{expanded ? '▾' : '▸'}</span>
        {children.length === 1 ? 'Variation' : 'Variations'} ({children.length})
      </button>
    );
    return (
      <tr key={key} className="sr-product-header">
        {canPrintLabels && (
          <td className="col-check">
            <input
              type="checkbox"
              aria-label={`Select all variants of ${first.parent_name || 'this product'}`}
              checked={selection.checked}
              ref={(el) => { if (el) el.indeterminate = selection.indeterminate; }}
              disabled={!ids.length}
              onChange={(event) => {
                const update = event.target.checked ? addBulkLabelIds : removeBulkLabelIds;
                setLabelSelected((prev) => update(prev, ids));
              }}
            />
          </td>
        )}
        <td className="col-sku">—</td>
        <td className="col-product col-material">
          <div className="sr-material-content">
            <WarehouseAssemblyThumbnail protectedPhoto groupPhoto
              assembly={{ id: groupId, image_url: first.parent_image_url }} canEdit={false} thumbSize="80px" />
            <div>
              <strong>{first.parent_name || 'Unnamed product'}</strong>
              {toggle}
            </div>
          </div>
        </td>
        <td className="col-uom">{units.length === 1 ? formatUomLabel(units[0]) : 'Mixed'}</td>
        <td className="col-qty">
          <span className="warehouse-field-hint">Total</span>
          {Array.from(totals, ([unit, qty]) => (
            <strong key={unit} className="sr-balance">
              {qty.toLocaleString()}{units.length > 1 ? ' ' + formatUomLabel(unit) : ''}
            </strong>
          ))}
        </td>
        <td className="col-min-qty" aria-label="Not applicable to product groups" />
        <td className="col-actions">
          <div className="kitwe-row-actions">
            {!isAllRooms && first.parent_name && canManageCatalog(getCurrentUser()) && (
              <>
              <button type="button" className="kitwe-btn-secondary kitwe-btn-compact"
                disabled={Boolean(groupEdit || append || stockBusyId || createBusy || editingId)}
                aria-label={`Edit main product ${first.parent_name}`}
                onClick={() => {
                  setError('');
                  setNotice('');
                  setGroupEdit({ id: groupId, name: first.parent_name, original: first.parent_name,
                    image: first.group_image, file: null, preview: '' });
                }}>Edit</button>
              <button type="button" className="kitwe-btn-secondary kitwe-btn-compact"
                disabled={Boolean(groupEdit || append || stockBusyId || createBusy || editingId)}
                onClick={() => beginAppend(first)}>Add variation</button>
              </>
            )}
          </div>
        </td>
      </tr>
    );
  };

  const variantsForParent = (row) => {
    const gid = String(row.product_group_id || '').trim();
    if (!gid) return [];
    return rows.filter((r) => String(r.product_group_id) === gid && rowHasPrintableSku(r) && String(r.assembly_id) !== String(row.assembly_id));
  };

  const openPrintItems = (list) => {
    const unique = [];
    const seen = new Set();
    (list || []).forEach((row) => {
      const id = String(row.assembly_id);
      if (!id || seen.has(id) || !rowHasPrintableSku(row)) return;
      seen.add(id);
      unique.push(row);
    });
    if (!unique.length) {
      setError('Select products that have their own SKU.');
      return;
    }
    setLabelDialogItems(orderLabelBatch(unique));
  };

  const openPrintForRow = (row) => {
    if (rowHasPrintableSku(row)) {
      openPrintItems([row]);
      return;
    }
    const variants = variantsForParent(row);
    if (!variants.length) {
      setError('This product has no SKU. Add a variation before printing.');
      return;
    }
    setVariantPicker({ parent: row, variants });
  };

  const goRoom = (next) => {
    if (typeof onRoomChange === 'function') onRoomChange(String(next));
  };

  const activeStoreroom = useMemo(
    () => storerooms.find((r) => r.storeroom_index === warehouseIndex) || null,
    [storerooms, warehouseIndex],
  );

  const footprintStockVolume = useMemo(() => sumStoreroomOccupiedVolume(rows), [rows]);

  const storeroomFootprintSummaries = useMemo(() => {
    if (!isAllRooms) return [];
    return storerooms.map((room) => {
      const locRows = rows.map((row) => ({
        ...row,
        quantity: Number(row.qty_by_location?.[room.id]) || 0,
      }));
      const totals = sumStoreroomOccupiedVolume(locRows);
      const dims = readWarehouseFootprintM(room);
      const cap = locationCapacitySummary({
        lengthM: dims.lengthM,
        widthM: dims.widthM,
        heightM: dims.heightM,
        occupiedM3: totals.occupiedM3,
        missingCount: totals.linesMissingDims,
        estimated: totals.estimated,
      });
      return {
        warehouse: { ...room, key: String(room.storeroom_index) },
        stockM3: totals.occupiedM3,
        stockM2: 0,
        capacityM3: cap.usableM3,
        utilization: cap.utilizationPct,
      };
    });
  }, [isAllRooms, storerooms, rows]);

  const handleStoreroomFootprintSaved = useCallback((locationId, metadata) => {
    const lid = String(locationId || '');
    setStorerooms((prev) => prev.map((r) => (String(r.id) === lid ? { ...r, metadata } : r)));
  }, []);

  const activeFootprint = !isAllRooms && activeStoreroom ? readWarehouseFootprintM(activeStoreroom) : {};
  const capacitySummary = locationCapacitySummary({
    lengthM: activeFootprint.lengthM,
    widthM: activeFootprint.widthM,
    heightM: activeFootprint.heightM,
    excludedM3: activeFootprint.excludedM3 || 0,
    occupiedM3: footprintStockVolume.occupiedM3,
    missingCount: footprintStockVolume.linesMissingDims,
    estimated: footprintStockVolume.estimated,
  });
  const capacityM3 = capacitySummary.usableM3;
  const utilizationPct = capacitySummary.utilizationPct;
  const volumeIncomplete = footprintStockVolume.linesMissingDims > 0;
  const utilTone = utilizationPct == null ? ''
    : utilizationPct >= 100 ? 'is-over'
      : utilizationPct >= 85 ? 'is-orange'
        : utilizationPct >= 70 ? 'is-amber'
          : 'is-ok';
  const receiveTarget = rows.find((r) => String(r.assembly_id) === String(receivePickId)) || null;
  const receiveFiltered = useMemo(() => {
    const q = receiveSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => String(r.name || '').toLowerCase().includes(q)
      || String(r.sku || '').toLowerCase().includes(q)
      || String(r.country_of_origin || '').toLowerCase().includes(q));
  }, [rows, receiveSearch]);
  const uomWord = formatUomLabel(createUom) || 'units';
  const duplicateVariantSettings = (row) => ({
    ...emptyStoreroomVariantDraft(row.country_of_origin || ''),
    localSettings: { ...row.localSettings },
    country_of_origin: row.country_of_origin || '',
    countryManual: true,
    default_uom: row.default_uom || '',
    packaging: variationDefaults(row).packaging,
    dim_length: row.dim_length,
    dim_width: row.dim_width,
    dim_height: row.dim_height,
    dim_unit: row.dim_unit || 'mm',
    min_qty: row.min_qty || '',
    boxes: row.boxes || '',
    packets: row.packets || '',
    loose: row.loose || '',
    quantity: row.quantity || '',
    qty_by_level: { ...(row.qty_by_level || {}) },
    variable_containers: [...(row.variable_containers || [])],
    quantityEntry: row.quantityEntry || 'direct',
  });

  const renderVariantFields = (draftRows, setDraftRows, country, shared, setShared, scope) => {
    const updateShared = changes => {
      const next = { ...shared, ...changes };
      setShared(next);
      setDraftRows(rows => rows.map(row => prefillVariation(row, next, changes)));
    };
    const toggleShared = enabled => {
      const next = enabled ? variationDefaults(draftRows[0]) : null;
      setShared(next);
      if (next) setDraftRows(rows => rows.map((row, index) => (
        prefillVariation(index === 0 ? { ...row, localSettings: {} } : row, next)
      )));
    };
    const dimsId = 'shared-unit-dims-' + scope;
    return (
    <div style={{ marginTop: 16 }}>
      <fieldset className="storeroom-variant-card" disabled={createBusy}>
        <legend>
          <label>
            <input type="checkbox" disabled={createBusy} checked={Boolean(shared)}
              onChange={e => toggleShared(e.target.checked)} />
            {' '}Use shared variation defaults
          </label>
        </legend>
        <p className="storeroom-help">
          Start with the first variation’s settings. Defaults fill unedited settings in this draft
          and new variations. Turning this off keeps values already entered.
        </p>
        {shared && (
          <>
            <div className="storeroom-create-grid">
              <div className="storeroom-field">
                <span>Country of origin</span>
                <CountryOfOriginSelect compact value={shared.country_of_origin}
                  onChange={code => updateShared({ country_of_origin: code })} />
              </div>
              <label className="storeroom-field">Base unit of measurement
                <select className="kitwe-form-control" value={shared.default_uom}
                  disabled={uomLoading || !uomOptions.length}
                  onChange={e => updateShared({ default_uom: e.target.value })}>
                  <option value="">Choose unit…</option>
                  {uomOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            </div>
            <strong>Individual unit dimensions</strong>
            <StoreroomDimRow id={dimsId} length={shared.dim_length} width={shared.dim_width}
              height={shared.dim_height} unit={shared.dim_unit} onChange={updateShared} />
            <strong>Package sizes and quantities</strong>
            <StoreroomPackagingFields showStock={false} showSections={false}
              packaging={shared.packaging} unitDimsAnchorId={dimsId}
              uomLabel={formatUomLabel(shared.default_uom) || 'units'}
              onChange={packaging => updateShared({ packaging })} />
            <p className="storeroom-help">
              Edit any variation below to override its defaults. Enter stock separately for each colour.
              Variations with stock entered keep their own packaging and base unit.
            </p>
          </>
        )}
      </fieldset>
      {draftRows.map((row, index) => {
        const collapsed = variantCollapsed[row.key];
        let vTotal = 0;
        try {
          vTotal = packagingIsEnabled(row.packaging)
            ? unitsFromPackagingEntry(row.packaging, row)
            : Number(row.quantity) || 0;
        } catch { vTotal = 0; }
        const vUomWord = formatUomLabel(row.default_uom) || 'units';
        const patchVar = (fields) => setDraftRows((prev) => prev.map((v, i) => (
          i === index ? editVariation(v, fields) : v
        )));
        return (
        <div key={row.key} className="storeroom-variant-card">
          <div className="storeroom-variant-card__head">
            <strong>Variation {index + 1}{row.variant_name ? ` — ${row.variant_name}` : ''}</strong>
            <div className="storeroom-variant-card__actions">
              <button type="button" className="kitwe-btn-secondary" onClick={() => setVariantCollapsed((p) => ({ ...p, [row.key]: !p[row.key] }))}>
                {collapsed ? 'Expand' : 'Collapse'}
              </button>
              <button type="button" className="kitwe-btn-secondary" onClick={() => setDraftRows((prev) => [...prev, duplicateVariantSettings(row)])}>
                Duplicate settings
              </button>
              {draftRows.length > 1 ? (
                <button type="button" className="kitwe-btn-secondary" onClick={() => setDraftRows((prev) => prev.filter((v) => v.key !== row.key))}>
                  Remove
                </button>
              ) : null}
            </div>
          </div>
          {collapsed ? (
            <div className="storeroom-variant-card__collapsed">
              {row.photoPreview ? <img src={row.photoPreview} alt="" /> : <span className="storeroom-variant-card__ph">▦</span>}
              <div>
                <div><strong>{row.variant_name || `Variation ${index + 1}`}</strong></div>
                <div><code>{row.family_sku}</code></div>
                <div>{formatCountryOfOriginDisplay(row.country_of_origin) || '—'}</div>
                <div>{vUomWord} · {vTotal.toLocaleString()} {vUomWord}</div>
              </div>
            </div>
          ) : (
          <div className="storeroom-variant-card__body">
            <StoreroomPhotoField
              size="hero"
              previewUrl={row.photoPreview}
              onFile={(file, url) => patchVar({ photoFile: file, photoPreview: url })}
              label="Variation photo"
            />
            <div>
          <div className="storeroom-field">
            <span>Variation name <span className="req">*</span></span>
            <input
              className="kitwe-form-control"
              value={row.variant_name}
              onChange={(e) => patchVar({ variant_name: e.target.value })}
            />
          </div>
          <div className="storeroom-field">
            <span>Country of origin <span className="req">*</span></span>
            <CountryOfOriginSelect
              compact
              value={row.country_of_origin}
              onChange={(code) => patchVar({ country_of_origin: code, countryManual: true })}
            />
          </div>
          <div className="storeroom-field">
            <span>Base unit of measurement <span className="req">*</span></span>
            <select
              className="kitwe-form-control"
              value={row.default_uom}
              onChange={(e) => patchVar({ default_uom: e.target.value })}
              disabled={uomLoading || !uomOptions.length}
            >
              <option value="">{uomLoading ? 'Loading…' : 'Choose unit…'}</option>
              {uomOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div className="storeroom-field">
            <span>SKU</span>
            <div className="storeroom-sku-row">
              <input className="kitwe-form-control" value={row.family_sku} readOnly />
              <button type="button" className="kitwe-btn-secondary" onClick={() => patchVar({ family_sku: generateRandomWarehouseSku16() })}>
                Generate SKU
              </button>
            </div>
          </div>
            </div>
            <StoreroomDimRow
              id={`storeroom-unit-dims-${row.key}`}
              length={row.dim_length}
              width={row.dim_width}
              height={row.dim_height}
              unit={row.dim_unit}
              onChange={patchVar}
            />
          <StoreroomPackagingFields
            unitDimsAnchorId={`storeroom-unit-dims-${row.key}`}
            packaging={row.packaging || emptyStoreroomPackaging()}
            uomLabel={vUomWord}
            remainingCapacityM3={capacitySummary.remainingM3}
            unitDims={{ length: row.dim_length, width: row.dim_width, height: row.dim_height, dim_unit: row.dim_unit }}
            quantityEntry={row.quantityEntry || (packagingIsEnabled(row.packaging) ? 'packaging' : 'direct')}
            onQuantityEntryChange={(mode) => patchVar({ quantityEntry: mode })}
            directQuantity={row.quantity}
            onChange={(pkg) => patchVar({
              packaging: pkg,
              quantityEntry: packagingIsEnabled(pkg) ? 'packaging' : 'direct',
            })}
            boxes={row.boxes || ''}
            packets={row.packets || ''}
            loose={row.loose || ''}
            qtyByLevel={row.qty_by_level}
            variableContainers={row.variable_containers}
            showStock
            onStockChange={(next) => patchVar({
              boxes: next.boxes,
              packets: next.packets,
              loose: next.loose,
              qty_by_level: next.qty_by_level,
              variable_containers: next.variable_containers,
              quantity: next.quantity != null ? next.quantity : next.loose,
            })}
          />
          <div className="storeroom-field">
            <span>Minimum stock alert</span>
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={0}
              value={row.min_qty}
              onChange={(e) => patchVar({ min_qty: e.target.value })}
            />
          </div>
          </div>
          )}
        </div>
        );
      })}
      <button
        type="button"
        className="kitwe-btn-secondary"
        onClick={() => setDraftRows((prev) => [
          ...prev,
          prefillVariation(emptyStoreroomVariantDraft(country), shared),
        ])}
      >
        Add variation
      </button>
      <p className="storeroom-help">Each variation gets its own SKU and photo. Opening quantity is for this storeroom only.</p>
    </div>
    );
  };

  if (!indexValid) {
    return <Navigate to="/warehouse-storerooms?room=all" replace />;
  }

  if (!isAllRooms && (groupEdit || editDraft)) {
    const draft = groupEdit || editDraft;
    const parent = Boolean(groupEdit);
    const variation = Boolean(draft.row?.product_group_id);
    const busy = savingParent || Boolean(stockBusyId) || Boolean(draft.processing);
    const dirtyParent = parent && (draft.name !== draft.original || Boolean(draft.file));
    const members = parent ? rows.filter(r => r.product_group_id === draft.id) : [];
    const patch = changes => (parent ? setGroupEdit : setEditDraft)(prev =>
      prev && prev.id === draft.id ? { ...prev, ...changes } : prev);
    const close = () => { setError(''); setGroupEdit(null); cancelEditRow(); };
    const title = parent ? 'Edit main product' : variation ? 'Edit variation' : 'Edit material';
    const enabled = packagingIsEnabled(draft.packaging);
    const correcting = !parent && (draft.quantityEntry === 'packaging' ||
      Number(draft.qty) !== Number(draft.original.qty));
    return (
      <div className="kitwe-catalog-page storeroom-portal storeroom-stock-page" ref={editorPanel}>
        <div className="sr-edit-bar">
          <h2 className="storeroom-portal__title">{title}</h2>
          <button type="button" disabled={busy} className="kitwe-btn-secondary" onClick={close}>Cancel</button>
        </div>
        <p className="storeroom-portal__lede">{pageTitle}{variation && ' · ' + draft.row.parent_name}</p>
        <form key={draft.id} className="storeroom-card kitwe-create-form"
          onSubmit={parent ? saveParent : event => { event.preventDefault(); saveEditRow(draft.row); }}>
          <fieldset className="sr-edit-body" disabled={busy}>
            <section className="storeroom-step">
              <h3 className="storeroom-step__title"><span>01</span>{variation ? 'Variation information' : 'Product information'}</h3>
              <div className="storeroom-create-grid">
                <div className="sr-edit-photo">
                  <StoreroomPhotoField label="New photo" disabled={busy} size="hero"
                    currentPhoto={draft.image ? (
                      <WarehouseAssemblyThumbnail protectedPhoto groupPhoto={parent} canEdit={false}
                        assembly={{ id: draft.id, image_url: draft.image }} thumbSize="144px" />
                    ) : null}
                    onProcessing={processing => patch({ processing })} onError={setError}
                    previewUrl={draft.preview} onFile={(file, preview) => patch({ file, preview })} />
                  {draft.file && <button type="button" className="storeroom-link-btn"
                    onClick={() => patch({ file: null, preview: '' })}>Undo replacement</button>}
                </div>
                <div>
                  <label className="storeroom-field">{variation ? 'Variation name' : 'Product name'}
                    <input required maxLength={250} className="kitwe-form-control" value={draft.name}
                      onChange={e => patch({ name: e.target.value })} />
                  </label>
                  {!parent && <>
                    <div className="storeroom-field"><span>Country of origin</span>
                      <CountryOfOriginSelect compact value={draft.country_of_origin}
                        onChange={code => patch({ country_of_origin: code })} />
                    </div>
                    <label className="storeroom-field">Base unit of measurement
                      <select className="kitwe-form-control" required value={draft.uom} disabled={uomLoading}
                        onChange={e => patch({ uom: e.target.value })}>
                        <option value="">Choose unit…</option>
                        {draft.uom && !uomLabelByCode.has(draft.uom) &&
                          <option value={draft.uom}>{formatUomLabel(draft.uom)}</option>}
                        {uomOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                      </select>
                    </label>
                    <label className="storeroom-field">SKU
                      <input required className="kitwe-form-control" value={draft.sku}
                        onChange={e => patch({ sku: e.target.value.toUpperCase() })} />
                    </label>
                  </>}
                </div>
              </div>
              {!parent && <StoreroomDimRow length={draft.dim_length} width={draft.dim_width}
                height={draft.dim_height} unit={draft.dim_unit} onChange={patch} />}
            </section>
            {parent ? (
              <section className="storeroom-step">
                <h3 className="storeroom-step__title"><span>02</span>Variations in this storeroom</h3>
                {dirtyParent && <p>Save the main product before editing or adding variations.</p>}
                {members.map(item => (
                  <div key={item.assembly_id} className="sr-edit-member">
                    <WarehouseAssemblyThumbnail protectedPhoto canEdit={false} thumbSize="48px"
                      assembly={{ id: item.assembly_id, image_url: item.image_url }} />
                    <div><strong>{item.variant_name || item.name}</strong>
                      <div className="storeroom-help">{item.sku} · {item.quantity} {formatUomLabel(item.default_uom)}</div>
                    </div>
                    <button type="button" className="kitwe-btn-secondary" disabled={Boolean(dirtyParent)}
                      onClick={() => startEditRow(item)}>Edit</button>
                  </div>
                ))}
                <button type="button" className="kitwe-btn-secondary" disabled={!members.length || Boolean(dirtyParent)}
                  onClick={() => { close(); beginAppend(members[0]); }}>Add variation</button>
              </section>
            ) : <>
              <StoreroomPackagingFields stockMode="edit" packaging={draft.packaging} uomLabel={formatUomLabel(draft.uom)}
                unitDims={{ length: draft.dim_length, width: draft.dim_width, height: draft.dim_height, dim_unit: draft.dim_unit }}
                onChange={packaging => patch({ packaging, packagingOp: generateProductCreateOperationId(), ...(!packagingIsEnabled(packaging) ? { quantityEntry: 'direct' } : {}) })}
                quantityEntry={draft.quantityEntry} onQuantityEntryChange={quantityEntry => patch({ quantityEntry })}
                directQuantity={draft.qty} boxes={draft.boxes} packets={draft.packets}
                loose={enabled ? draft.loose : draft.qty} qtyByLevel={draft.qty_by_level}
                variableContainers={draft.variable_containers}
                onStockChange={next => patch(next.quantity != null ? { qty: next.quantity } : next)} />
              {correcting && <label className="storeroom-field">
                Reason for changing the current balance ({draft.original.qty} {formatUomLabel(draft.original.uom)})
                <input className="kitwe-form-control" value={draft.reason}
                  onChange={e => patch({ reason: e.target.value })} />
              </label>}
              <label className="storeroom-field">Minimum stock alert
                <input className="kitwe-form-control kitwe-form-control--qty" type="number" min="0" step="1"
                  value={draft.minQty} onChange={e => patch({ minQty: e.target.value })} />
              </label>
            </>}
            {error && <p className="sr-edit-error" role="alert">{error}</p>}
            <div className="sr-edit-bar">
              <button className="storeroom-btn-primary" type="submit"
                disabled={!draft.name.trim() || (parent && !dirtyParent)}>{draft.processing ? 'Preparing photo…' : busy ? 'Saving…' : 'Save changes'}</button>
              <button className="kitwe-btn-secondary" type="button" onClick={close}>Cancel</button>
            </div>
          </fieldset>
        </form>
      </div>
    );
  }

  return (
    <div className={`kitwe-catalog-page storeroom-portal storeroom-stock-page${embedInHub ? ' storeroom-stock-page--hub' : ''}`}>
      {!embedInHub ? <BackToDashboard /> : null}
      {!embedInHub ? <h1 className="storeroom-portal__title">{pageTitle}</h1> : null}
      <p className="storeroom-portal__lede">
        Materials for this storeroom. Production deducts individual base units. Qty and minimum stock are per room.
      </p>
      {imageUploadNotice ? (
        <p className="storeroom-alert is-info" role="status">{imageUploadNotice}</p>
      ) : null}

      {embedInHub ? null : (
      <div className="catalog-location-chip-row" role="tablist" aria-label="Storeroom">
        <button
          type="button"
          role="tab"
          className={`catalog-location-chip${isAllRooms ? ' is-on' : ''}`}
          onClick={() => goRoom('all')}
          aria-selected={isAllRooms}
        >
          All
        </button>
        {storerooms.map((room) => {
          const selected = !isAllRooms && room.storeroom_index === warehouseIndex;
          return (
            <button
              key={room.id}
              type="button"
              role="tab"
              className={`catalog-location-chip${selected ? ' is-on' : ''}`}
              onClick={() => goRoom(String(room.storeroom_index))}
              aria-selected={selected}
            >
              {room.label}
            </button>
          );
        })}
      </div>
      )}

      {!loading && isAllRooms && storeroomFootprintSummaries.length > 0 ? (
        <FarmWarehouseFootprintAllSummary
          summaries={storeroomFootprintSummaries}
          onSelectWarehouse={(key) => goRoom(key)}
        />
      ) : null}

      {!loading && !isAllRooms && activeStoreroom?.id ? (
        <>
          <div className="storeroom-summary">
            <div className="storeroom-summary__card">
              <span className="storeroom-summary__label">Storeroom</span>
              <div className="storeroom-summary__value">{pageTitle}</div>
            </div>
            <div className="storeroom-summary__card">
              <span className="storeroom-summary__label">Products</span>
              <div className="storeroom-summary__value">{products.length}</div>
              <span className="storeroom-summary__note">{totalQty.toLocaleString()} base units on hand</span>
            </div>
            <div className="storeroom-summary__card">
              <span className="storeroom-summary__label">Total capacity</span>
              <div className="storeroom-summary__value">
                {capacitySummary.totalM3 != null ? `${formatWarehouseVolumeM3(capacitySummary.totalM3)} m³` : '—'}
              </div>
            </div>
            <div className="storeroom-summary__card">
              <span className="storeroom-summary__label">Occupied</span>
              <div className="storeroom-summary__value">
                {formatVolumeM3(footprintStockVolume.occupiedM3, { maxFractionDigits: 4 })} m³
              </div>
              {footprintStockVolume.estimated ? (
                <span className="storeroom-summary__note">Estimated occupied space</span>
              ) : null}
              {volumeIncomplete ? (
                <details className="storeroom-summary__note">
                  <summary>
                    Capacity estimate incomplete — {footprintStockVolume.linesMissingDims} products require dimensions.
                  </summary>
                  <ul>
                    {(footprintStockVolume.missingProducts || []).map((p) => (
                      <li key={p.id}>{p.name} {p.sku ? `(${p.sku})` : ''}</li>
                    ))}
                  </ul>
                </details>
              ) : null}
              {utilizationPct != null && capacityM3 > 0 ? (
                <>
                  <span className="storeroom-summary__note">
                    Remaining {formatWarehouseVolumeM3(capacitySummary.remainingM3)} m³ · Utilization {utilizationPct.toLocaleString('en-US', { maximumFractionDigits: 2 })}%
                    {capacitySummary.overCapacity ? ' — overcapacity' : ''}
                  </span>
                  <div className="storeroom-capacity-bar" role="meter" aria-valuenow={utilizationPct}>
                    <div className={`storeroom-capacity-bar__fill ${utilTone}`} style={{ width: `${Math.min(100, utilizationPct)}%` }} />
                  </div>
                </>
              ) : null}
            </div>
          </div>
          <details className="storeroom-dims">
            <summary>Edit storeroom dimensions</summary>
            <FarmWarehouseFootprintPanel
              warehouse={activeStoreroom}
              stockM3={footprintStockVolume.occupiedM3}
              stockM2={0}
              linesWithVolume={footprintStockVolume.linesWithVolume}
              linesMissingDims={footprintStockVolume.linesMissingDims}
              canEdit
              showStats={false}
              onSaved={handleStoreroomFootprintSaved}
              onError={(msg) => { if (msg) setError(msg); }}
            />
          </details>
        </>
      ) : null}

      {isAllRooms ? null : (
      <>
      <div className="storeroom-portal-tabs" role="tablist" aria-label="Storeroom sections">
        {[
          ['add', 'Add Material'],
          ['receive', 'Receive Stock'],
          ['inventory', 'Inventory'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            className={`storeroom-portal-tabs__btn${portalTab === id ? ' is-on' : ''}`}
            aria-selected={portalTab === id}
            onClick={() => setPortalTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="storeroom-stock-stack" hidden={portalTab !== 'add'}>
      <section className="kitwe-create-form storeroom-card">
        <h2 className="storeroom-card__title">Add material</h2>
        <form onSubmit={submitCreate}>
          <div className="storeroom-segment" role="group" aria-label="Product type">
            <button
              type="button"
              className={`storeroom-segment-btn${!createWithVariants ? ' is-on' : ''}`}
              aria-pressed={!createWithVariants}
              onClick={() => setCreateWithVariants(false)}
            >
              {!createWithVariants ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
              Without Variations
            </button>
            <button
              type="button"
              className={`storeroom-segment-btn${createWithVariants ? ' is-on' : ''}`}
              aria-pressed={createWithVariants}
              onClick={() => setCreateWithVariants(true)}
            >
              {createWithVariants ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
              With Variations
            </button>
          </div>
          <section className="storeroom-step">
            <h3 className="storeroom-step__title"><span>01</span> Product information</h3>
          <div className="storeroom-create-grid">
            <div>
              <StoreroomPhotoField
                size="hero"
                previewUrl={createPhotoPreview}
                onFile={(file, url) => {
                  setCreatePhotoFile(file);
                  setCreatePhotoPreview(url);
                }}
                label="Product photo"
              />
            </div>
            <div>
          <div className="storeroom-field">
            <span>Material name <span className="req">*</span></span>
            <input
              type="text"
              className="kitwe-form-control kitwe-form-control--product"
              value={materialName}
              onChange={(e) => setMaterialName(e.target.value)}
              required
              autoComplete="off"
            />
          </div>
          {!createWithVariants ? (
            <>
          <div className="storeroom-field">
            <span>Country of origin <span className="req">*</span></span>
            <CountryOfOriginSelect
              compact
              value={defaultCountryOfOrigin}
              error={countryFieldError}
              onChange={(code) => {
                setCountryFieldError('');
                setDefaultCountryOfOrigin(code);
              }}
            />
          </div>
          <div className="storeroom-field">
            <span>Base unit of measurement <span className="req">*</span></span>
            <select
              className="kitwe-form-control"
              value={createUom}
              onChange={(e) => setCreateUom(e.target.value)}
              required
              disabled={uomLoading || !uomOptions.length}
            >
              <option value="">{uomLoading ? 'Loading…' : 'Choose unit…'}</option>
              {uomOptions.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
            <div className="storeroom-field">
              <span>SKU <span className="opt">(optional — auto-generated)</span></span>
              <div className="storeroom-sku-row">
                <input
                  type="text"
                  className="kitwe-form-control"
                  value={materialSku}
                  onChange={(e) => {
                    setMaterialSku(e.target.value.toUpperCase());
                    setSkuLinkHint('');
                  }}
                  onBlur={() => lookupSkuForCreateForm(materialSku)}
                  autoComplete="off"
                />
                <button type="button" className="kitwe-btn-secondary" onClick={regenerateSku}>
                  Generate SKU
                </button>
              </div>
            </div>
            <StoreroomDimRow
              id="storeroom-unit-dims"
              length={createDimLength}
              width={createDimWidth}
              height={createDimHeight}
              unit={createDimUnit}
              onChange={(patch) => {
                if (patch.dim_length != null) setCreateDimLength(patch.dim_length);
                if (patch.dim_width != null) setCreateDimWidth(patch.dim_width);
                if (patch.dim_height != null) setCreateDimHeight(patch.dim_height);
                if (patch.dim_unit != null) setCreateDimUnit(patch.dim_unit);
              }}
            />
            <div className="storeroom-field">
              <span>Minimum stock alert <span className="opt">(optional)</span></span>
              <input
                type="number"
                min={0}
                step="1"
                className="kitwe-form-control kitwe-form-control--qty"
                value={createMinQty}
                onChange={(e) => setCreateMinQty(e.target.value)}
              />
            </div>
            </>
          ) : null}
          </div>
          </div>
          </section>
          {!createWithVariants ? (
            <StoreroomPackagingFields
              packaging={createPackaging}
              uomLabel={uomWord}
              remainingCapacityM3={capacitySummary.remainingM3}
              unitDims={{ length: createDimLength, width: createDimWidth, height: createDimHeight, dim_unit: createDimUnit }}
              quantityEntry={createQtyEntry}
              onQuantityEntryChange={(mode) => setCreateQtyEntry(mode)}
              directQuantity={createQty}
              onChange={(pkg) => {
                setCreatePackaging(pkg);
                if (packagingIsEnabled(pkg)) setCreateQtyEntry('packaging');
                else setCreateQtyEntry('direct');
              }}
              boxes={createBoxes}
              packets={createPackets}
              loose={createLoose}
              qtyByLevel={createQtyByLevel}
              variableContainers={createVariable}
              showStock
              onStockChange={(next) => {
                setCreateBoxes(next.boxes);
                setCreatePackets(next.packets);
                setCreateLoose(next.loose);
                setCreateQtyByLevel(next.qty_by_level || {});
                setCreateVariable(next.variable_containers || []);
                if (next.quantity != null) setCreateQty(next.quantity);
                else if (!packagingIsEnabled(createPackaging)) setCreateQty(next.loose);
              }}
            />
          ) : null}
          {createWithVariants && renderVariantFields(storeroomVariantDrafts, setStoreroomVariantDrafts, defaultCountryOfOrigin, createDefaults, setCreateDefaults, 'create')}
          {skuLookupBusy ? (
            <p className="storeroom-help">Looking up SKU…</p>
          ) : null}
          {skuLinkHint ? (
            <p className="storeroom-alert is-info">{skuLinkHint}</p>
          ) : null}
          {error && portalTab === 'add' && <p role="alert" className="storeroom-alert is-error">{error}</p>}
          <button
            type="submit"
            className="storeroom-btn-primary"
            disabled={createBusy || !locationId || !materialName.trim() || (!createWithVariants && !createUom)}
          >
            {createBusy ? 'Saving…' : 'Save material'}
          </button>
        </form>
      </section>

      <section className="kitwe-create-form storeroom-card">
        <h2 className="storeroom-card__title">Existing product at this storeroom</h2>
        <p className="storeroom-stock-card__hint">
          Search a material from another storeroom — same SKU, image, and UOM; qty is for this room.
        </p>
        <form onSubmit={submitStockExisting}>
          <div className="carpentry-add-search-wrap" style={{ marginBottom: 12 }}>
            <input
              className="kitwe-search-input carpentry-add-search-input"
              value={stockSearch}
              onChange={(e) => {
                setStockSearch(e.target.value);
                setStockPickId('');
              }}
              placeholder="Search material SKU or name…"
              autoComplete="off"
            />
            {stockSearch.trim().length >= 2 && !stockPickId ? (
              <ul className="carpentry-add-dropdown" role="listbox">
                {stockSearchLoading ? (
                  <li className="carpentry-add-dropdown__item">Searching…</li>
                ) : stockSearchRows.length ? stockSearchRows.map((a) => (
                  <li key={a.id} role="option" aria-selected={stockPickId === String(a.id)}>
                    <button
                      type="button"
                      className="carpentry-add-dropdown__item"
                      style={{ width: '100%', textAlign: 'left', border: 'none', background: 'transparent', cursor: 'pointer' }}
                      onClick={() => pickStockMaterial(a)}
                    >
                      <span className="carpentry-add-dropdown__sku">{a.family_sku || '—'}</span>
                      <span className="carpentry-add-dropdown__name">{a.name}</span>
                    </button>
                  </li>
                )) : (
                  <li className="carpentry-add-dropdown__item">No matching materials.</li>
                )}
              </ul>
            ) : null}
          </div>
          <div className="kitwe-component-row">
            <input
              type="number"
              min={0}
              step="any"
              className="kitwe-form-control kitwe-form-control--qty"
              value={stockPickQty}
              onChange={(e) => setStockPickQty(e.target.value)}
              placeholder="Qty on hand"
              required
            />
            <button
              type="submit"
              className="kitwe-btn-create-set"
              disabled={Boolean(stockBusyId) || !stockPickId || !locationId}
            >
              {stockBusyId.startsWith('pick-') ? 'Saving…' : 'Set stock'}
            </button>
          </div>
        </form>
      </section>
      </div>
      <div hidden={portalTab !== 'receive'}>
        {error && portalTab === 'receive' && <p role="alert" className="storeroom-alert is-error">{error}</p>}
        <section className="storeroom-card">
          <h2 className="storeroom-card__title">Receive stock</h2>
          <p className="storeroom-card__hint">Search this storeroom by name or SKU, then enter what arrived.</p>
          <div className="storeroom-field">
            <span>Find product</span>
            <input
              className="kitwe-search-input"
              value={receiveSearch}
              onChange={(e) => setReceiveSearch(e.target.value)}
              autoComplete="off"
            />
          </div>
          <ul className="carpentry-add-dropdown" style={{ position: 'relative', maxHeight: 220, overflow: 'auto' }}>
            {receiveFiltered.slice(0, 12).map((row) => (
              <li key={row.assembly_id}>
                <button
                  type="button"
                  className="carpentry-add-dropdown__item"
                  aria-pressed={receivePickId === String(row.assembly_id)}
                  onClick={() => setReceivePickId(String(row.assembly_id))}
                >
                  <span className="carpentry-add-dropdown__sku">{row.sku}</span>
                  <span className="carpentry-add-dropdown__name">{row.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {receiveTarget ? (() => {
            const id = String(receiveTarget.assembly_id);
            const draft = receiveDrafts[id] || {};
            const pkg = receiveTarget.packaging;
            let addQty = 0;
            try {
              addQty = packagingIsEnabled(pkg) && String(draft.quantity_entry || '') !== 'direct'
                ? unitsFromPackagingEntry(pkg, {
                  boxes: draft.boxes || 0,
                  packets: draft.packets || 0,
                  loose: draft.loose || 0,
                  qty_by_level: draft.qty_by_level,
                  variable_containers: draft.variable_containers,
                })
                : Number(draft.quantity) || 0;
            } catch { addQty = 0; }
            const current = Number(receiveTarget.quantity) || 0;
            const unitDims = {
              length: receiveTarget.dim_length,
              width: receiveTarget.dim_width,
              height: receiveTarget.dim_height,
              dim_unit: receiveTarget.dim_unit || 'mm',
            };
            const nowVol = estimatedOccupiedVolumeFromBaseQty(pkg, current, unitDims);
            const addVol = occupiedVolumeFromEntry(pkg, {
              boxes: draft.boxes || 0,
              packets: draft.packets || 0,
              loose: packagingIsEnabled(pkg) ? (draft.loose || 0) : addQty,
              qty_by_level: draft.qty_by_level,
              variable_containers: draft.variable_containers,
            }, unitDims);
            return (
              <div>
                <div className="storeroom-receive-pick">
                  <WarehouseAssemblyThumbnail
                    protectedPhoto
                    assembly={{ id, image_url: storeroomDisplayImageUrl(receiveTarget, receiveTarget.parent_image_url) }}
                    canEdit={false}
                    thumbSize="88px"
                  />
                  <div>
                    <strong>{receiveTarget.name}</strong>
                    <div className="storeroom-help">SKU {receiveTarget.sku} · {formatUomLabel(receiveTarget.default_uom)} · {pageTitle}</div>
                    {receiveTarget.packaging?.enabled ? (
                      <div className="storeroom-help">{formatStoreroomPackagingSummary(receiveTarget.packaging)}</div>
                    ) : null}
                  </div>
                </div>
                <StoreroomPackagingFields
                  packaging={pkg || emptyStoreroomPackaging()}
                  uomLabel={formatUomLabel(receiveTarget.default_uom)}
                  stockMode="receive"
                  configLocked
                  showSections={false}
                  showStock
                  remainingCapacityM3={capacitySummary.remainingM3}
                  quantityEntry={draft.quantity_entry || (packagingIsEnabled(pkg) ? 'packaging' : 'direct')}
                  onQuantityEntryChange={(mode) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], quantity_entry: mode } }))}
                  directQuantity={draft.quantity || ''}
                  boxes={draft.boxes || ''}
                  packets={draft.packets || ''}
                  loose={draft.loose || ''}
                  qtyByLevel={draft.qty_by_level}
                  variableContainers={draft.variable_containers}
                  onChange={() => {}}
                  onStockChange={(next) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], ...next } }))}
                />
                <div className="storeroom-receive-math">
                  <div><span>Current stock</span><strong>{current.toLocaleString()}</strong></div>
                  <div><span>Receiving</span><strong>+{addQty.toLocaleString()}</strong></div>
                  <div><span>New balance</span><strong>{(current + addQty).toLocaleString()}</strong></div>
                </div>
                <div className="storeroom-receive-math">
                  <div><span>Current space</span><strong>{formatVolumeM3(nowVol.occupiedM3)} m³</strong></div>
                  <div><span>Additional space</span><strong>{formatVolumeM3(addVol.occupiedM3)} m³</strong></div>
                  <div><span>Resulting space</span><strong>{formatVolumeM3((nowVol.occupiedM3 || 0) + (addVol.occupiedM3 || 0))} m³</strong></div>
                </div>
                <button
                  type="button"
                  className="storeroom-btn-primary"
                  disabled={stockBusyId === `recv-${id}` || !(addQty > 0)}
                  onClick={() => receiveRowStock(receiveTarget)}
                >
                  {stockBusyId === `recv-${id}` ? 'Receiving…' : 'Receive stock'}
                </button>
              </div>
            );
          })() : (
            <p className="storeroom-help">Select a product to receive stock.</p>
          )}
        </section>
      </div>
      </>
      )}

      <div hidden={!isAllRooms && portalTab !== 'inventory'}>
      <h2 className="storeroom-card__title">Inventory</h2>
      {loading ? <p>Loading…</p> : null}
      {error && (!append || isAllRooms) ? <p role="alert" className="storeroom-alert is-error">{error}</p> : null}
      {append && !isAllRooms && (
        <form className="storeroom-card sr-append" ref={appendPanel} onSubmit={(ev) => submitCreate(ev, append)}>
          <h3>Add variations to {append.name}</h3>
          <p>Existing variations and quantities will stay unchanged. Enter opening stock for new variations in {pageTitle} only.</p>
          <fieldset disabled={createBusy}>
            {renderVariantFields(newVariants, setNewVariants, append.country, appendDefaults, setAppendDefaults, 'append')}
            {error && <p role="alert" className="storeroom-alert is-error">{error}</p>}
            <button type="submit" className="storeroom-btn-primary">{createBusy ? 'Saving…' : 'Save new variations'}</button>
            <button type="button" className="kitwe-btn-secondary" onClick={() => {
              setAppend(null);
              setNewVariants([]);
              setError('');
            }}>Cancel</button>
          </fieldset>
        </form>
      )}
      {notice ? <p className="storeroom-alert is-ok">{notice}</p> : null}
      {!loading && !error ? (
        <p className="storeroom-help">
          <strong>{products.length}</strong> {products.length === 1 ? 'product' : 'products'} · <strong>{rows.length}</strong> {rows.length === 1 ? 'SKU' : 'SKUs'} · <strong>{totalQty.toLocaleString()}</strong> units total
        </p>
      ) : null}
      {canPrintLabels ? (
        <div className="warehouse-catalog-bulk-label-bar" style={{ marginBottom: 12 }}>
          <button
            type="button"
            className="kitwe-btn-secondary kitwe-btn-compact"
            disabled={!printableRows.length}
            onClick={() => {
              setLabelSelected(new Set(printableRows.map((r) => String(r.assembly_id))));
            }}
          >
            Select all filtered results ({printableRows.length})
          </button>
          <button
            type="button"
            className="kitwe-btn-secondary kitwe-btn-compact"
            disabled={labelSelected.size === 0}
            onClick={() => setLabelSelected(new Set())}
          >
            Clear all
          </button>
          <span className="warehouse-catalog-bulk-label-bar__meta">
            {labelSelected.size} selected
            {hiddenSelected ? ` · ${hiddenSelected} on other pages` : ''}
          </span>
          <button
            type="button"
            className="warehouse-catalog-action-btn warehouse-catalog-action-btn--primary"
            disabled={labelSelected.size === 0}
            onClick={() => {
              const selected = rows.filter((r) => labelSelected.has(String(r.assembly_id)));
              openPrintItems(selected);
            }}
          >
            Print selected ({labelSelected.size})
          </button>
        </div>
      ) : null}
      <div className="kitwe-catalog-table-wrap kitwe-catalog-table-wrap--storeroom">
        <table className="kitwe-catalog-table kitwe-catalog-table--storeroom storeroom-inv-table">
          <colgroup>
            {canPrintLabels ? <col className="kitwe-col-check" /> : null}
            <col className="kitwe-col-sku" />
            <col className="kitwe-col-product" />
            <col className="kitwe-col-uom" />
            <col className="kitwe-col-qty" />
            <col className="kitwe-col-min-qty" />
            <col className="kitwe-col-actions" />
          </colgroup>
          <thead>
            <tr>
              {canPrintLabels ? (
                <th className="col-check">
                  <input
                    type="checkbox"
                    checked={headerCheck.checked}
                    ref={(el) => {
                      if (el) el.indeterminate = headerCheck.indeterminate;
                    }}
                    disabled={!pageIds.length}
                    onChange={(e) => {
                      setLabelSelected((prev) => (
                        e.target.checked
                          ? addBulkLabelIds(prev, pageIds)
                          : removeBulkLabelIds(prev, pageIds)
                      ));
                    }}
                    aria-label="Select page"
                  />
                </th>
              ) : null}
              <th className="col-sku">SKU</th>
              <th className="col-product col-material">Material</th>
              <th className="col-uom">UOM</th>
              <th className="col-qty">Qty on hand</th>
              <th className="col-min-qty">Min qty</th>
              <th className="col-actions" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {displayRows.length ? displayRows.map((row) => {
              if (row.groupId) return renderProductHeader(row);
              const id = String(row.assembly_id);

              const rowLocked = Boolean(stockBusyId) && stockBusyId !== id && !stockBusyId.startsWith(`edit-${id}`);
              return (
                <tr key={row.assembly_id} className={row.product_group_id
                  ? (row.lastVariation ? 'sr-variant sr-variant-last' : 'sr-variant') : undefined}>
                  {canPrintLabels ? (
                    <td className="col-check">
                      {rowHasPrintableSku(row) ? (
                        <input
                          type="checkbox"
                          checked={labelSelected.has(id)}
                          onChange={(e) => {
                            setLabelSelected((prev) => (
                              e.target.checked ? addBulkLabelIds(prev, [id]) : removeBulkLabelIds(prev, [id])
                            ));
                          }}
                          aria-label={`Select ${row.sku}`}
                        />
                      ) : null}
                    </td>
                  ) : null}
                  <td className="col-sku">
                    {row.sku}
                  </td>
                  <td className="col-product col-material">
                    {<>
                        <div className="sr-material-content">
                          <WarehouseAssemblyThumbnail
                            protectedPhoto
                            assembly={{
                              id: row.assembly_id,
                              image_url: storeroomDisplayImageUrl(row, row.parent_image_url),
                            }}
                            canEdit={!isAllRooms}
                            onUpdated={() => load()}
                            onError={(msg) => setError(msg || 'Failed to save image')}
                            thumbSize={row.product_group_id ? '48px' : '80px'}
                          />
                          <div>
                        <div>{row.product_group_id && row.variant_name ? row.variant_name : row.name}</div>
                        {formatCountryOfOriginDisplay(row.country_of_origin) ? (
                          <div className="warehouse-field-hint">{formatCountryOfOriginDisplay(row.country_of_origin)}</div>
                        ) : null}
                        {row.packaging?.enabled ? (
                          <div className="warehouse-field-hint">{formatStoreroomPackagingSummary(row.packaging)}</div>
                        ) : null}
                          </div>
                          <details className="sr-dimensions">
                          <summary>{[row.dim_length, row.dim_width, row.dim_height].every((v) => Number(v) > 0)
                            ? `${row.dim_length} × ${row.dim_width} × ${row.dim_height} ${row.dim_unit}`
                            : 'Dimensions'}</summary>
                        <WarehouseAssemblyInlineSpecs
                          assembly={{ id: row.assembly_id, ...row }}
                          stockQty={row.quantity}
                          canEdit={!isAllRooms}
                          onUpdated={() => load()}
                          onError={(msg) => setError(msg || 'Failed to save dimensions')}
                        />
                          </details>
                        </div>
                      </>}
                  </td>
                  <td className="col-uom">
                    {formatUomLabel(row.default_uom)}
                  </td>
                  <td className="col-qty">
                    {isAllRooms ? (
                      <div className={`farm-warehouse-qty-lines${row.min_qty > 0 && row.quantity <= row.min_qty ? ' is-low-stock' : ''}`}>
                        {storerooms.map((room) => {
                          const qty = Math.max(0, Number(row.qty_by_location?.[room.id]) || 0);
                          if (qty <= 0) return null;
                          return (
                            <div key={room.id} className="farm-warehouse-qty-line is-positive">
                              {room.label} Qty {qty}
                            </div>
                          );
                        })}
                        <div className={`farm-warehouse-qty-line farm-warehouse-qty-total${row.quantity > 0 ? ' is-positive' : ' is-zero'}`}>
                          Total {row.quantity}
                        </div>
                      </div>
                    ) : <>
                      {(() => { const b = stockBadge(row.quantity, row.min_qty); return <span className={`storeroom-badge ${b.cls}`}>{b.label}</span>; })()}
                      <strong className="sr-balance">{Number(row.quantity).toLocaleString()}</strong>
                      {row.packaging?.enabled && <div className="warehouse-field-hint">
                        {formatOccupancyBreakdown(row.packaging, row.occupancy_by_location?.[locationId],
                          row.quantity, formatUomLabel(row.default_uom), {
                            inventoryRevision: row.revision_by_location?.[locationId],
                            unitDims: { length: row.dim_length, width: row.dim_width, height: row.dim_height, dim_unit: row.dim_unit },
                          })}
                      </div>}
                      </>}
                  </td>
                  <td className="col-min-qty">
                    {row.min_qty > 0 ? row.min_qty : '—'}
                  </td>
                  <td className="col-actions">
                    <div className="kitwe-row-actions">
                      {isAllRooms ? null : <>
                          {canPrintLabels ? (
                            <StoreroomLabelPrintIconButton
                              disabled={rowLocked || Boolean(editingId)}
                              onClick={() => openPrintForRow(row)}
                            />
                          ) : null}

                          <button
                            type="button"
                            className="kitwe-btn-secondary kitwe-btn-compact"
                            disabled={rowLocked || Boolean(editingId) || Boolean(append) || Boolean(groupEdit)}
                            onClick={() => startEditRow(row)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="kitwe-btn-secondary kitwe-btn-compact kitwe-btn-danger"
                            disabled={stockBusyId === `del-${id}` || rowLocked || Boolean(editingId) || Boolean(groupEdit)}
                            onClick={() => deleteRow(row)}
                          >
                            {stockBusyId === `del-${id}` ? '…' : 'Delete'}
                          </button>
                        </>}
                    </div>
                  </td>
                </tr>
              );
            }) : (
              <tr>
                <td colSpan={canPrintLabels ? 7 : 6} className="kitwe-empty-hint">
                  {loading ? '…' : 'No materials yet — create one above or set stock for an existing material.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {pageCount > 1 ? (
        <div className="warehouse-catalog-pager">
          <button type="button" disabled={labelPage <= 0} onClick={() => setLabelPage((p) => Math.max(0, p - 1))}>Previous</button>
          <span>Page {labelPage + 1} / {pageCount}</span>
          <button type="button" disabled={labelPage + 1 >= pageCount} onClick={() => setLabelPage((p) => p + 1)}>Next</button>
        </div>
      ) : null}
      </div>
      <StoreroomLabelPrintDialog
        open={Boolean(labelDialogItems)}
        items={labelDialogItems || []}
        locationId={locationId}
        locationName={pageTitle}
        rooms={storerooms}
        requireRoom={isAllRooms}
        onClose={() => setLabelDialogItems(null)}
      />
      <StoreroomVariantLabelPicker
        open={Boolean(variantPicker)}
        variants={variantPicker?.variants || []}
        onClose={() => setVariantPicker(null)}
        onPick={(v) => {
          setVariantPicker(null);
          openPrintItems([v]);
        }}
      />
    </div>
  );
}
