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
import { addAssemblySpaceToTotals } from './utils/warehouseAssemblySpecs';
import {
  formatWarehouseVolumeM3,
  readWarehouseFootprintCapacityM3,
  warehouseUtilizationPercent,
} from './utils/farmWarehouseFootprint';
import { parseStoreroomMaterialMeta } from './utils/productionPortalCatalog';
import { generateRandomWarehouseSku16 } from './utils/warehouseRandomSku';
import { useMaterialUomOptions } from './hooks/useMaterialUomOptions';
import { labelFromMaterialUomCode } from './constants/carpentryUom';
import {
  postStoreroomCreate,
  postStoreroomDeleteStock,
  postStoreroomLookupSku,
  postStoreroomReceive,
  postStoreroomSetStock,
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
import CountryOfOriginSelect from './components/CountryOfOriginSelect';
import StoreroomPackagingFields from './components/StoreroomPackagingFields';
import StoreroomPhotoField from './components/StoreroomPhotoField';
import WarehouseAssemblyThumbnail from './components/WarehouseAssemblyThumbnail';
import {
  breakdownFromBaseUnits,
  buildStoreroomOpeningPayload,
  emptyStoreroomPackaging,
  formatStoreroomPackagingSummary,
  packagingFromAssembly,
  packagingIsEnabled,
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
  inheritDefaultCountryOfOrigin,
  interactiveCreateDraftReset,
  readCountryOfOrigin,
} from './utils/countryOfOrigin';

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
    quantity: '0',
    dim_length: '',
    dim_width: '',
    dim_height: '',
    country_of_origin: defaultCountry || '',
    countryManual: false,
    packaging: emptyStoreroomPackaging(),
    boxes: '0',
    packets: '0',
    loose: '0',
    photoFile: null,
    photoPreview: '',
  };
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
  const [createQty, setCreateQty] = useState('1');
  const [createMinQty, setCreateMinQty] = useState('');
  const [createUom, setCreateUom] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [qtyDrafts, setQtyDrafts] = useState({});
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
  const [storeroomVariantDrafts, setStoreroomVariantDrafts] = useState(() => ([{
    key: generateVariantClientKey(),
    variant_name: '',
    quantity: '0',
    dim_length: '',
    dim_width: '',
    dim_height: '',
    country_of_origin: '',
    countryManual: false,
  }]));
  const [defaultCountryOfOrigin, setDefaultCountryOfOrigin] = useState('');
  const [countryFieldError, setCountryFieldError] = useState('');
  const [createPackaging, setCreatePackaging] = useState(() => emptyStoreroomPackaging());
  const [createBoxes, setCreateBoxes] = useState('0');
  const [createPackets, setCreatePackets] = useState('0');
  const [createLoose, setCreateLoose] = useState('0');
  const [createPhotoFile, setCreatePhotoFile] = useState(null);
  const [createPhotoPreview, setCreatePhotoPreview] = useState('');
  const [portalTab, setPortalTab] = useState('inventory');
  const [variantCollapsed, setVariantCollapsed] = useState({});
  const [receivePickId, setReceivePickId] = useState('');
  const [receiveSearch, setReceiveSearch] = useState('');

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
        .select('assembly_id, quantity, location_id')
        .in('location_id', locIds);
      if (invErr) throw new Error(invErr.message || 'Failed to load stock');
      const invRows = inv || [];
      const ids = [...new Set(invRows.map((r) => r.assembly_id).filter(Boolean))];
      let assemblyById = new Map();
      if (ids.length) {
        const { data: assemblies, error: aErr } = await db
          .from('warehouse_assemblies')
          .select('id, name, family_sku, metadata, dim_length, dim_width, dim_height')
          .in('id', ids);
        if (aErr) throw new Error(aErr.message || 'Failed to load products');
        assemblyById = new Map((assemblies || []).map((a) => [String(a.id), a]));
      }
      const grouped = new Map();
      invRows.forEach((r) => {
        const aid = String(r.assembly_id || '');
        const asm = assemblyById.get(aid);
        if (!aid || !asm || !isStoreroomMaterialAssembly(asm)) return;
        const prev = grouped.get(aid) || {
          assembly_id: aid,
          sku: asm.family_sku || '—',
          name: asm.name || aid,
          default_uom: parseStoreroomMaterialMeta(asm).default_uom,
          min_qty: parseStoreroomMaterialMeta(asm).min_qty || 0,
          dim_length: asm.dim_length,
          dim_width: asm.dim_width,
          dim_height: asm.dim_height,
          country_of_origin: readCountryOfOrigin(asm),
          image_url: storeroomDisplayImageUrl(asm),
          packaging: packagingFromAssembly(asm),
          parent_image_url: String(asm.metadata?.parent_image_url || '').trim(),
          qty_by_location: {},
        };
        const lid = String(r.location_id || '');
        prev.qty_by_location[lid] = (prev.qty_by_location[lid] || 0) + (Number(r.quantity) || 0);
        grouped.set(aid, prev);
      });
      const tableRows = [...grouped.values()].map((row) => {
        const quantity = isAllRooms
          ? Object.values(row.qty_by_location).reduce((sum, n) => sum + (Number(n) || 0), 0)
          : (Number(row.qty_by_location[activeRoom.id]) || 0);
        return { ...row, quantity };
      }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
      setRows(tableRows);
      const drafts = {};
      tableRows.forEach((row) => {
        drafts[String(row.assembly_id)] = String(row.quantity);
      });
      setQtyDrafts(drafts);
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

  const saveRowQty = async (assemblyId) => {
    if (!locationId) return;
    const row = rows.find((r) => String(r.assembly_id) === String(assemblyId));
    const displayed = Number(row?.quantity) || 0;
    const rawNext = qtyDrafts[assemblyId];
    if (rawNext === '' || rawNext == null) {
      setError('Enter a valid stock quantity.');
      return;
    }
    const nextQty = Number(rawNext);
    if (!Number.isFinite(nextQty) || nextQty < 0) {
      setError('Enter a valid stock quantity.');
      return;
    }
    const reason = window.prompt('Reason for this stock correction (required):');
    if (reason == null) return;
    if (!String(reason).trim()) {
      setError('A reason is required for stock corrections.');
      return;
    }
    const draftKey = storeroomStockDraftKey('correct', assemblyId, locationId);
    const payloadFp = fingerprintStockOpPayload({
      quantity: nextQty,
      correct: true,
      expected_quantity: displayed,
    });
    const stockOpId = takePendingStockOp(correctOpIdRef.current, draftKey, payloadFp);
    setStockBusyId(String(assemblyId));
    setError('');
    try {
      await postStoreroomSetStock({
        assembly_id: assemblyId,
        location_id: locationId,
        quantity: nextQty,
        expected_quantity: displayed,
        reason: String(reason).trim(),
        stock_op_id: stockOpId,
      });
      clearPendingStockOp(correctOpIdRef.current, draftKey);
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to update stock');
    } finally {
      setStockBusyId('');
    }
  };

  const receiveRowStock = async (row) => {
    if (!locationId || stockBusyId) return;
    const id = String(row.assembly_id);
    const draft = receiveDrafts[id] || {};
    const pkg = row.packaging;
    const recvPayload = packagingIsEnabled(pkg)
      ? { boxes: draft.boxes || 0, packets: draft.packets || 0, loose: draft.loose || 0 }
      : { quantity: draft.quantity };
    const draftKey = storeroomStockDraftKey('recv', id, locationId);
    const payloadFp = fingerprintStockOpPayload({
      ...recvPayload,
      expected_quantity: Number(row.quantity) || 0,
    });
    const stockOpId = takePendingStockOp(receiveOpIdRef.current, draftKey, payloadFp);
    let addQty = 0;
    try {
      addQty = packagingIsEnabled(pkg)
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
    setEditingId(id);
    const original = {
      sku: row.sku === '—' ? '' : String(row.sku || ''),
      name: String(row.name || ''),
      uom: String(row.default_uom || defaultUom || ''),
      qty: String(qtyDrafts[id] ?? row.quantity ?? ''),
      minQty: row.min_qty ? String(row.min_qty) : '',
      country_of_origin: row.country_of_origin || '',
      packaging: row.packaging || emptyStoreroomPackaging(),
    };
    setEditDraft({ ...original, original });
  };

  const cancelEditRow = () => {
    setEditingId('');
    setEditDraft(null);
  };

  const saveEditRow = async (row) => {
    if (!locationId || !editDraft) return;
    const id = String(row.assembly_id);
    setStockBusyId(`edit-${id}`);
    setError('');
    setNotice('');
    try {
      const payload = storeroomEditPayload(id, locationId, editDraft);
      if (!payload) {
        cancelEditRow();
        return;
      }
      let editCorrectDraftKey = '';
      if (payload.quantity !== undefined) {
        const reason = window.prompt('Reason for this stock correction (required):');
        if (reason == null) return;
        if (!String(reason).trim()) {
          setError('A reason is required for stock corrections.');
          return;
        }
        payload.reason = String(reason).trim();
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
      const result = await postStoreroomUpdateMaterial(payload);
      if (editCorrectDraftKey) {
        clearPendingStockOp(correctOpIdRef.current, editCorrectDraftKey);
      }
      const count = result?.updated_assembly_ids?.length || 1;
      if (count > 1) {
        setNotice(`Saved. Name, SKU, and UOM were updated on ${count} material records with the same SKU.`);
      }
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

  const submitCreate = async (e) => {
    e.preventDefault();
    if (!locationId || !materialName.trim()) return;
    setCreateBusy(true);
    setError('');
    try {
      const skuTrim = materialSku.trim();
      if (createWithVariants) {
        const variantRows = storeroomVariantDrafts.filter((v) => String(v.variant_name || '').trim());
        if (!variantRows.length) {
          setError('Add at least one variant with a name.');
          setCreateBusy(false);
          return;
        }
        const missingCountry = variantRows.some((v) => !String(v.country_of_origin || '').trim());
        if (missingCountry) {
          setCountryFieldError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
          setError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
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
          quantity: createQty,
          default_uom: createUom,
          min_qty: createMinQty,
          require_country_of_origin: true,
          create_operation_id: createOperationIdRef.current,
          variants: variantRows.map((v) => ({
            client_key: v.key,
            variant_name: String(v.variant_name).trim(),
            dim_length: v.dim_length,
            dim_width: v.dim_width,
            dim_height: v.dim_height,
            default_uom: createUom,
            country_of_origin: v.country_of_origin || '',
            ...buildStoreroomOpeningPayload({
              packaging: v.packaging,
              quantity: v.quantity,
              boxes: v.boxes,
              packets: v.packets,
              loose: v.loose,
              quantityEntry: packagingIsEnabled(v.packaging) ? 'packaging' : 'direct',
            }),
          })),
        });
        const photoFailures = [];
        if (createPhotoFile && result?.product_group_id) {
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
          ...buildStoreroomOpeningPayload({
            packaging: createPackaging,
            quantity: createQty,
            boxes: createBoxes,
            packets: createPackets,
            loose: createLoose,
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
      const reset = interactiveCreateDraftReset();
      setMaterialName('');
      setMaterialSku(generateRandomWarehouseSku16());
      setCreateQty('1');
      setCreateMinQty('');
      setCreateUom(defaultUom || '');
      setSkuLinkHint('');
      setDefaultCountryOfOrigin(reset.defaultCountryOfOrigin);
      setCreateWithVariants(reset.createWithVariants);
      setStoreroomVariantDrafts([emptyStoreroomVariantDraft('')]);
      setCountryFieldError('');
      createOperationIdRef.current = reset.createOperationId;
      setCreatePackaging(emptyStoreroomPackaging());
      setCreateBoxes('0');
      setCreatePackets('0');
      setCreateLoose('0');
      setCreatePhotoFile(null);
      setCreatePhotoPreview('');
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

  const goRoom = (next) => {
    if (typeof onRoomChange === 'function') onRoomChange(String(next));
  };

  const activeStoreroom = useMemo(
    () => storerooms.find((r) => r.storeroom_index === warehouseIndex) || null,
    [storerooms, warehouseIndex],
  );

  const footprintStockVolume = useMemo(() => {
    const totals = { stockM3: 0, stockM2: 0, linesMissingDims: 0, linesWithVolume: 0 };
    rows.forEach((row) => {
      const qty = Math.max(0, Number(row.quantity) || 0);
      if (qty <= 0) return;
      addAssemblySpaceToTotals(totals, row, qty);
    });
    return totals;
  }, [rows]);

  const storeroomFootprintSummaries = useMemo(() => {
    if (!isAllRooms) return [];
    return storerooms.map((room) => {
      const totals = { stockM3: 0, stockM2: 0, linesWithVolume: 0, linesMissingDims: 0 };
      rows.forEach((row) => {
        const qty = Math.max(0, Number(row.qty_by_location?.[room.id]) || 0);
        if (qty <= 0) return;
        addAssemblySpaceToTotals(totals, row, qty);
      });
      const capacityM3 = readWarehouseFootprintCapacityM3(room);
      return {
        warehouse: { ...room, key: String(room.storeroom_index) },
        stockM3: totals.stockM3,
        stockM2: totals.stockM2,
        capacityM3,
        utilization: warehouseUtilizationPercent(totals.stockM3, capacityM3),
      };
    });
  }, [isAllRooms, storerooms, rows]);

  const handleStoreroomFootprintSaved = useCallback((locationId, metadata) => {
    const lid = String(locationId || '');
    setStorerooms((prev) => prev.map((r) => (String(r.id) === lid ? { ...r, metadata } : r)));
  }, []);

  const capacityM3 = !isAllRooms ? readWarehouseFootprintCapacityM3(activeStoreroom) : null;
  const utilizationPct = warehouseUtilizationPercent(footprintStockVolume.stockM3, capacityM3);
  const volumeIncomplete = footprintStockVolume.linesMissingDims > 0;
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
    ...emptyStoreroomVariantDraft(row.country_of_origin || defaultCountryOfOrigin),
    packaging: { ...(row.packaging || emptyStoreroomPackaging()) },
    dim_length: row.dim_length,
    dim_width: row.dim_width,
    dim_height: row.dim_height,
    boxes: '0',
    packets: '0',
    loose: '0',
    quantity: '0',
  });

  if (!indexValid) {
    return <Navigate to="/warehouse-storerooms?room=all" replace />;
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
              <span className="storeroom-summary__label">Materials</span>
              <div className="storeroom-summary__value">{rows.length}</div>
              <span className="storeroom-summary__note">{totalQty.toLocaleString()} base units on hand</span>
            </div>
            <div className="storeroom-summary__card">
              <span className="storeroom-summary__label">Capacity</span>
              <div className="storeroom-summary__value">
                {capacityM3 != null ? `${formatWarehouseVolumeM3(capacityM3)} m³` : '—'}
              </div>
            </div>
            <div className="storeroom-summary__card">
              <span className="storeroom-summary__label">Stock volume</span>
              <div className="storeroom-summary__value">
                {formatWarehouseVolumeM3(footprintStockVolume.stockM3)} m³
              </div>
              {volumeIncomplete ? (
                <span className="storeroom-summary__note">
                  {footprintStockVolume.linesMissingDims} item{footprintStockVolume.linesMissingDims === 1 ? '' : 's'} missing dimensions — not included
                </span>
              ) : null}
              {utilizationPct != null && capacityM3 > 0 ? (
                <>
                  <span className="storeroom-summary__note">Utilization {utilizationPct.toLocaleString('en-US', { maximumFractionDigits: 1 })}%</span>
                  <div className="storeroom-summary__bar" role="meter" aria-valuenow={Math.min(100, utilizationPct)}>
                    <div className={`storeroom-summary__bar-fill${utilizationPct > 100 ? ' is-over' : ''}`} style={{ width: `${Math.min(100, utilizationPct)}%` }} />
                  </div>
                </>
              ) : null}
            </div>
          </div>
          <details className="storeroom-dims">
            <summary>Edit storeroom dimensions</summary>
            <FarmWarehouseFootprintPanel
              warehouse={activeStoreroom}
              stockM3={footprintStockVolume.stockM3}
              stockM2={footprintStockVolume.stockM2}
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
            <button type="button" className={!createWithVariants ? 'is-on' : ''} onClick={() => setCreateWithVariants(false)}>
              Single product
            </button>
            <button type="button" className={createWithVariants ? 'is-on' : ''} onClick={() => setCreateWithVariants(true)}>
              Product with variations
            </button>
          </div>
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
          <div className="storeroom-field">
            <span>Country of origin <span className="req">*</span></span>
            <CountryOfOriginSelect
              compact
              value={defaultCountryOfOrigin}
              error={countryFieldError}
              onChange={(code) => {
                setCountryFieldError('');
                setDefaultCountryOfOrigin(code);
                if (createWithVariants) {
                  setStoreroomVariantDrafts((prev) => inheritDefaultCountryOfOrigin(prev, code));
                }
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
            <p className="storeroom-help">
              Production departments deduct stock using the individual base unit.
              Packaging (boxes/packets) is only for counting.
            </p>
          </div>
          {!createWithVariants ? (
            <>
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
                  Regenerate SKU
                </button>
              </div>
            </div>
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
            <StoreroomPackagingFields
              packaging={createPackaging}
              uomLabel={uomWord}
              quantityEntry={createQtyEntry}
              onQuantityEntryChange={(mode) => setCreateQtyEntry(mode)}
              onChange={(pkg) => {
                setCreatePackaging(pkg);
                if (packagingIsEnabled(pkg)) setCreateQtyEntry('packaging');
                else setCreateQtyEntry('direct');
              }}
              boxes={createBoxes}
              packets={createPackets}
              loose={createLoose}
              showStock={packagingIsEnabled(createPackaging) && createQtyEntry === 'packaging'}
              onStockChange={({ boxes, packets, loose }) => {
                setCreateBoxes(boxes);
                setCreatePackets(packets);
                setCreateLoose(loose);
              }}
            />
            </>
          ) : null}
          </div>
          </div>
          {createWithVariants ? (
            <div style={{ marginTop: 16 }}>
              {storeroomVariantDrafts.map((row, index) => {
                const collapsed = variantCollapsed[row.key];
                let vTotal = 0;
                try {
                  vTotal = packagingIsEnabled(row.packaging)
                    ? unitsFromPackagingEntry(row.packaging, row)
                    : Number(row.quantity) || 0;
                } catch { vTotal = 0; }
                return (
                <div key={row.key} className="storeroom-variant-card">
                  <div className="storeroom-variant-card__head">
                    <strong>{row.variant_name || `Variation ${index + 1}`}</strong>
                    <span className="storeroom-help" style={{ margin: 0 }}>{vTotal.toLocaleString()} {uomWord}</span>
                    <div className="storeroom-variant-card__actions">
                      <button type="button" className="kitwe-btn-secondary" onClick={() => setVariantCollapsed((p) => ({ ...p, [row.key]: !p[row.key] }))}>
                        {collapsed ? 'Expand' : 'Collapse'}
                      </button>
                      <button type="button" className="kitwe-btn-secondary" onClick={() => setStoreroomVariantDrafts((prev) => [...prev, duplicateVariantSettings(row)])}>
                        Duplicate settings
                      </button>
                      {storeroomVariantDrafts.length > 1 ? (
                        <button type="button" className="kitwe-btn-secondary" onClick={() => setStoreroomVariantDrafts((prev) => prev.filter((v) => v.key !== row.key))}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {collapsed ? null : (
                  <div className="storeroom-create-grid">
                    <StoreroomPhotoField
                      previewUrl={row.photoPreview}
                      onFile={(file, url) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (
                        i === index ? { ...v, photoFile: file, photoPreview: url } : v
                      )))}
                      label="Variation photo"
                    />
                    <div>
                  <div className="storeroom-field">
                    <span>Variation name <span className="req">*</span></span>
                    <input
                      className="kitwe-form-control"
                      value={row.variant_name}
                      onChange={(e) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (
                        i === index ? { ...v, variant_name: e.target.value } : v
                      )))}
                    />
                  </div>
                  <div className="storeroom-field">
                    <span>Country of origin <span className="req">*</span></span>
                    <CountryOfOriginSelect
                      compact
                      value={row.country_of_origin}
                      onChange={(code) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (
                        i === index ? { ...v, country_of_origin: code, countryManual: true } : v
                      )))}
                    />
                  </div>
                  <div className="kitwe-component-row" style={{ gap: 8 }}>
                    <div className="storeroom-field"><span>Length</span><input className="kitwe-form-control" value={row.dim_length} onChange={(e) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (i === index ? { ...v, dim_length: e.target.value } : v)))} /></div>
                    <div className="storeroom-field"><span>Width</span><input className="kitwe-form-control" value={row.dim_width} onChange={(e) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (i === index ? { ...v, dim_width: e.target.value } : v)))} /></div>
                    <div className="storeroom-field"><span>Height</span><input className="kitwe-form-control" value={row.dim_height} onChange={(e) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (i === index ? { ...v, dim_height: e.target.value } : v)))} /></div>
                  </div>
                  {!packagingIsEnabled(row.packaging) ? (
                  <div className="storeroom-field">
                    <span>Opening quantity</span>
                    <input
                      className="kitwe-form-control kitwe-form-control--qty"
                      type="number"
                      min={0}
                      step="any"
                      value={row.quantity}
                      onChange={(e) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (
                        i === index ? { ...v, quantity: e.target.value } : v
                      )))}
                    />
                  </div>
                  ) : null}
                  <StoreroomPackagingFields
                    packaging={row.packaging || emptyStoreroomPackaging()}
                    uomLabel={uomWord}
                    onChange={(pkg) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, packaging: pkg } : v
                    )))}
                    boxes={row.boxes || '0'}
                    packets={row.packets || '0'}
                    loose={row.loose || '0'}
                    showStock={packagingIsEnabled(row.packaging)}
                    onStockChange={({ boxes, packets, loose }) => setStoreroomVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, boxes, packets, loose } : v
                    )))}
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
                onClick={() => setStoreroomVariantDrafts((prev) => [
                  ...prev,
                  emptyStoreroomVariantDraft(defaultCountryOfOrigin),
                ])}
              >
                Add variation
              </button>
              <p className="storeroom-help">Each variation gets its own SKU and photo. Opening quantity is for this storeroom only.</p>
            </div>
          ) : null}
          {!createWithVariants && (!packagingIsEnabled(createPackaging) || createQtyEntry === 'direct') ? (
            <div className="storeroom-field">
              <span>Opening quantity <span className="opt">(this storeroom)</span></span>
              <input
                type="number"
                min={0}
                step="any"
                className="kitwe-form-control kitwe-form-control--qty"
                value={createQty}
                onChange={(e) => setCreateQty(e.target.value)}
                required={!packagingIsEnabled(createPackaging) || createQtyEntry === 'direct'}
              />
            </div>
          ) : null}
          {skuLookupBusy ? (
            <p className="storeroom-help">Looking up SKU…</p>
          ) : null}
          {skuLinkHint ? (
            <p className="storeroom-alert is-info">{skuLinkHint}</p>
          ) : null}
          <button
            type="submit"
            className="storeroom-btn-primary"
            disabled={createBusy || !locationId || !materialName.trim() || !createUom}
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
                  style={{ width: '100%', textAlign: 'left', border: 'none', background: receivePickId === String(row.assembly_id) ? '#e8eef6' : 'transparent', cursor: 'pointer' }}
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
              addQty = packagingIsEnabled(pkg)
                ? unitsFromPackagingEntry(pkg, { boxes: draft.boxes || 0, packets: draft.packets || 0, loose: draft.loose || 0 })
                : Number(draft.quantity) || 0;
            } catch { addQty = 0; }
            const current = Number(receiveTarget.quantity) || 0;
            return (
              <div>
                <div className="storeroom-receive-pick">
                  <WarehouseAssemblyThumbnail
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
                {packagingIsEnabled(pkg) ? (
                  <StoreroomPackagingFields
                    packaging={pkg}
                    uomLabel={formatUomLabel(receiveTarget.default_uom)}
                    stockMode="receive"
                    configLocked
                    showStock
                    boxes={draft.boxes || '0'}
                    packets={draft.packets || '0'}
                    loose={draft.loose || '0'}
                    onChange={() => {}}
                    onStockChange={({ boxes, packets, loose }) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], boxes, packets, loose } }))}
                  />
                ) : (
                  <div className="storeroom-field">
                    <span>Units to receive</span>
                    <input
                      className="kitwe-form-control kitwe-form-control--qty"
                      type="number"
                      min={0}
                      step="any"
                      value={draft.quantity || ''}
                      onChange={(e) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], quantity: e.target.value } }))}
                    />
                  </div>
                )}
                <div className="storeroom-receive-math">
                  <div><span>Current stock</span><strong>{current.toLocaleString()}</strong></div>
                  <div><span>Receiving</span><strong>+{addQty.toLocaleString()}</strong></div>
                  <div><span>New balance</span><strong>{(current + addQty).toLocaleString()}</strong></div>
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
      {error ? <p className="storeroom-alert is-error">{error}</p> : null}
      {notice ? <p className="storeroom-alert is-ok">{notice}</p> : null}
      {!loading && !error ? (
        <p className="storeroom-help">
          <strong>{rows.length}</strong> materials · <strong>{totalQty.toLocaleString()}</strong> units total
        </p>
      ) : null}
      <div className="kitwe-catalog-table-wrap kitwe-catalog-table-wrap--storeroom">
        <table className="kitwe-catalog-table kitwe-catalog-table--storeroom storeroom-inv-table">
          <colgroup>
            <col className="kitwe-col-sku" />
            <col className="kitwe-col-product" />
            <col className="kitwe-col-uom" />
            <col className="kitwe-col-qty" />
            <col className="kitwe-col-min-qty" />
            <col className="kitwe-col-actions" />
          </colgroup>
          <thead>
            <tr>
              <th className="col-sku">SKU</th>
              <th className="col-product col-material">Material</th>
              <th className="col-uom">UOM</th>
              <th className="col-qty">Qty on hand</th>
              <th className="col-min-qty">Min qty</th>
              <th className="col-actions" aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {rows.length ? rows.map((row) => {
              const id = String(row.assembly_id);
              const busy = stockBusyId === id;
              const isEditing = editingId === id && editDraft;
              const rowLocked = Boolean(stockBusyId) && stockBusyId !== id && !stockBusyId.startsWith(`edit-${id}`);
              return (
                <tr key={row.assembly_id}>
                  <td className="col-sku">
                    {isEditing ? (
                      <input
                        type="text"
                        className="kitwe-form-control"
                        value={editDraft.sku}
                        onChange={(e) => setEditDraft((d) => ({ ...d, sku: e.target.value.toUpperCase() }))}
                        autoComplete="off"
                      />
                    ) : (
                      row.sku
                    )}
                  </td>
                  <td className="col-product col-material">
                    {isEditing ? (
                      <>
                      <input
                        type="text"
                        className="kitwe-form-control kitwe-form-control--product"
                        value={editDraft.name}
                        onChange={(e) => setEditDraft((d) => ({ ...d, name: e.target.value }))}
                        autoComplete="off"
                      />
                      <div style={{ marginTop: 8 }}>
                        <CountryOfOriginSelect
                          compact
                          value={editDraft.country_of_origin}
                          onChange={(code) => setEditDraft((d) => ({ ...d, country_of_origin: code }))}
                        />
                      </div>
                      <StoreroomPackagingFields
                        packaging={editDraft.packaging}
                        onChange={(packaging) => setEditDraft((d) => ({ ...d, packaging }))}
                        showStock={false}
                      />
                      </>
                    ) : (
                      <>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                          <WarehouseAssemblyThumbnail
                            assembly={{
                              id: row.assembly_id,
                              image_url: storeroomDisplayImageUrl(row, row.parent_image_url),
                            }}
                            canEdit={!isAllRooms}
                            onUpdated={() => load()}
                            onError={(msg) => setError(msg || 'Failed to save image')}
                            thumbSize="80px"
                          />
                          <div>
                        <div>{row.name}</div>
                        {formatCountryOfOriginDisplay(row.country_of_origin) ? (
                          <div className="warehouse-field-hint">{formatCountryOfOriginDisplay(row.country_of_origin)}</div>
                        ) : null}
                        {row.packaging?.enabled ? (
                          <div className="warehouse-field-hint">{formatStoreroomPackagingSummary(row.packaging)}</div>
                        ) : null}
                          </div>
                        </div>
                        <WarehouseAssemblyInlineSpecs
                          assembly={{ id: row.assembly_id, ...row }}
                          stockQty={row.quantity}
                          canEdit={!isAllRooms}
                          onUpdated={() => load()}
                          onError={(msg) => setError(msg || 'Failed to save dimensions')}
                        />
                      </>
                    )}
                  </td>
                  <td className="col-uom">
                    {isEditing ? (
                      <select
                        className="kitwe-form-control"
                        value={editDraft.uom}
                        onChange={(e) => setEditDraft((d) => ({ ...d, uom: e.target.value }))}
                        disabled={uomLoading || !uomOptions.length}
                      >
                        {uomOptions.map((o) => (
                          <option key={o.value} value={o.value}>{o.label}</option>
                        ))}
                      </select>
                    ) : (
                      formatUomLabel(row.default_uom)
                    )}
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
                    ) : isEditing ? (
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className="kitwe-form-control kitwe-form-control--qty"
                        value={editDraft.qty}
                        onChange={(e) => setEditDraft((d) => ({ ...d, qty: e.target.value }))}
                      />
                    ) : (
                      <>
                      {(() => { const b = stockBadge(row.quantity, row.min_qty); return <span className={`storeroom-badge ${b.cls}`}>{b.label}</span>; })()}
                      <input
                        type="number"
                        min={0}
                        step="any"
                        className={`kitwe-form-control kitwe-form-control--qty${row.min_qty > 0 && row.quantity <= row.min_qty ? ' is-low-stock' : ''}`}
                        value={qtyDrafts[id] ?? String(row.quantity)}
                        onChange={(e) => setQtyDrafts((prev) => ({ ...prev, [id]: e.target.value }))}
                        disabled={Boolean(editingId)}
                      />
                      {row.packaging?.enabled ? (() => {
                        const br = breakdownFromBaseUnits(row.quantity, row.packaging);
                        return (
                          <div className="warehouse-field-hint">
                            {br.boxes} boxes · {br.packets} packets · {br.loose} loose
                          </div>
                        );
                      })() : null}
                      <div className="warehouse-field-hint" style={{ marginTop: 6 }}>
                        Receive
                        {row.packaging?.enabled ? (
                          <>
                            <input className="kitwe-form-control kitwe-form-control--qty" placeholder="Boxes" value={receiveDrafts[id]?.boxes || ''} onChange={(e) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], boxes: e.target.value } }))} />
                            <input className="kitwe-form-control kitwe-form-control--qty" placeholder="Packets" value={receiveDrafts[id]?.packets || ''} onChange={(e) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], packets: e.target.value } }))} />
                            <input className="kitwe-form-control kitwe-form-control--qty" placeholder="Loose" value={receiveDrafts[id]?.loose || ''} onChange={(e) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], loose: e.target.value } }))} />
                          </>
                        ) : (
                          <input className="kitwe-form-control kitwe-form-control--qty" placeholder="Add units" value={receiveDrafts[id]?.quantity || ''} onChange={(e) => setReceiveDrafts((p) => ({ ...p, [id]: { ...p[id], quantity: e.target.value } }))} />
                        )}
                        <button type="button" className="kitwe-btn-secondary kitwe-btn-compact" disabled={stockBusyId === `recv-${id}` || Boolean(editingId)} onClick={() => receiveRowStock(row)}>
                          {stockBusyId === `recv-${id}` ? '…' : 'Receive'}
                        </button>
                      </div>
                      </>
                    )}
                  </td>
                  <td className="col-min-qty">
                    {isEditing ? (
                      <input
                        type="number"
                        min={0}
                        step="1"
                        className="kitwe-form-control kitwe-form-control--qty"
                        value={editDraft.minQty}
                        onChange={(e) => setEditDraft((d) => ({ ...d, minQty: e.target.value }))}
                        title="Alert when total on-hand reaches this qty"
                      />
                    ) : (
                      row.min_qty > 0 ? row.min_qty : '—'
                    )}
                  </td>
                  <td className="col-actions">
                    <div className="kitwe-row-actions">
                      {isAllRooms ? null : isEditing ? (
                        <>
                          <button
                            type="button"
                            className="kitwe-btn-secondary kitwe-btn-compact"
                            disabled={stockBusyId === `edit-${id}`}
                            onClick={() => saveEditRow(row)}
                          >
                            {stockBusyId === `edit-${id}` ? '…' : 'Save'}
                          </button>
                          <button
                            type="button"
                            className="kitwe-btn-secondary kitwe-btn-compact"
                            disabled={Boolean(stockBusyId)}
                            onClick={cancelEditRow}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="storeroom-btn-correct"
                            disabled={busy || rowLocked || Boolean(editingId)}
                            onClick={() => saveRowQty(id)}
                          >
                            {busy ? '…' : 'Correct stock'}
                          </button>
                          <button
                            type="button"
                            className="kitwe-btn-secondary kitwe-btn-compact"
                            disabled={rowLocked || Boolean(editingId)}
                            onClick={() => startEditRow(row)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="kitwe-btn-secondary kitwe-btn-compact kitwe-btn-danger"
                            disabled={stockBusyId === `del-${id}` || rowLocked || Boolean(editingId)}
                            onClick={() => deleteRow(row)}
                          >
                            {stockBusyId === `del-${id}` ? '…' : 'Delete'}
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            }) : (
              <tr>
                <td colSpan={6} className="kitwe-empty-hint">
                  {loading ? '…' : 'No materials yet — create one above or set stock for an existing material.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      </div>
    </div>
  );
}
