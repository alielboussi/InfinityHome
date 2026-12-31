import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  FaCheckCircle,
  FaCopy,
  FaDownload,
  FaExpand,
  FaPrint,
  FaSearchPlus,
  FaSearchMinus,
  FaTrashAlt,
  FaUndo,
  FaUpload,
} from 'react-icons/fa';
import BackToDashboard from './BackToDashboard';
import { canManageCatalog, getCurrentUser } from './accessControl';
import LabelLayoutDesigner from './components/LabelLayoutDesigner';
import LabelFitPreview, { LabelFitStage } from './components/LabelFitPreview';
import LabelPrintAssignmentsPanel from './components/LabelPrintAssignmentsPanel';
import {
  activateLabelSettings,
  deleteLabelRollProfile,
  deleteLabelTemplate,
  duplicateLabelTemplate,
  fetchLabelSettingsLibrary,
  fetchProductionCatalog,
  getLabelTemplate,
  importLabelTemplate,
  previewLabelSettings,
  printLabelSettingsTest,
  restoreLabelTemplate,
  saveLabelRollProfile,
  saveLabelTemplateRevision,
} from './services/warehouseProductionApi';
import {
  CLASSIC_TEMPLATE_ID,
  exportTemplateJson,
  fitTemplateToRoll,
  templateCompatibleWithRoll,
} from './utils/labelTemplateContract';
import { displayTemplateName, LABEL_SAMPLE_DEFAULT } from './utils/labelDesignerModel';
import './warehouse-label-settings.css';

const ADD_SIZE = '__add_size__';
const SAMPLE_DEFAULT = LABEL_SAMPLE_DEFAULT;

function downloadJson(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function friendlyError(err) {
  const raw = String(err?.message || err || 'Something went wrong.');
  const line = raw.split('\n')[0].replace(/\s+at\s+.+$/, '').trim();
  if (/JSON is not parseable|Unexpected token/i.test(line)) {
    return 'This file is not a valid label template. Please choose a .json template file.';
  }
  if (/file too large/i.test(line)) return 'This file is too large to import.';
  if (/must be "infinityhome\.label"|unsupported version/i.test(line)) {
    return 'This file is not an Infinity Home label template.';
  }
  if (/does not match roll/i.test(line)) {
    return 'This layout does not match the selected label size. Use Fit to label size to create a matching copy.';
  }
  if (/System roll|original label size cannot/i.test(line)) {
    return 'The original label size is protected and cannot be changed or deleted.';
  }
  if (/currently loaded on the printer/i.test(line)) {
    return 'Choose a different size before deleting the one loaded on the printer.';
  }
  if (/offset test template must not be activated/i.test(line)) {
    return 'This test layout cannot be set as the live label.';
  }
  if (/Import Classic under a new name/i.test(line)) {
    return 'The original Classic layout is already in the library. Import a copy under a new name if you need a draft.';
  }
  if (/Label settings are unavailable|Failed to fetch|network/i.test(line)) {
    return 'Label settings are unavailable. Check that the local application is running.';
  }
  return line.replace(/^[$\w.[\]-]+\s*:\s*/, '') || 'Something went wrong. Please try again.';
}

function mmPair(w, h) {
  if (w == null || h == null) return '—';
  return `${Number(w)} × ${Number(h)} mm`;
}

function rollsMatchFace(roll, face) {
  if (!roll || !face) return false;
  return Math.abs(Number(roll.widthMm) - Number(face.widthMm)) <= 0.15
    && Math.abs(Number(roll.heightMm) - Number(face.heightMm)) <= 0.15;
}

function printerLabel(id) {
  const raw = String(id || '').trim();
  if (!raw || raw === 'default-zebra') return 'Warehouse printer';
  return raw;
}

export default function WarehouseLabelSettingsPage() {
  const user = getCurrentUser();
  const admin = canManageCatalog(user);
  const fileRef = useRef(null);
  const [lib, setLib] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [selectedRoll, setSelectedRoll] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(CLASSIC_TEMPLATE_ID);
  const [preview, setPreview] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [addingSize, setAddingSize] = useState(false);
  const [editingSize, setEditingSize] = useState(false);
  const [rollName, setRollName] = useState('');
  const [widthMm, setWidthMm] = useState('80');
  const [heightMm, setHeightMm] = useState('68');
  const [gapMm, setGapMm] = useState('3');
  const [confirm, setConfirm] = useState(null);
  const [sizeOffer, setSizeOffer] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [products, setProducts] = useState([]);
  const [sampleKey, setSampleKey] = useState('sample');
  const [duplicateName, setDuplicateName] = useState('');
  const [pageTab, setPageTab] = useState('designs');
  const [designerOpen, setDesignerOpen] = useState(false);
  const [designerTemplate, setDesignerTemplate] = useState(null);
  const [followActive, setFollowActive] = useState(true);

  const load = useCallback(async () => {
    setError('');
    try {
      const data = await fetchLabelSettingsLibrary();
      setLib(data);
      return data;
    } catch (err) {
      setError(friendlyError(err));
      setLib(null);
      return null;
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    let cancelled = false;
    fetchProductionCatalog()
      .then((payload) => {
        if (cancelled) return;
        const rows = (payload?.assemblies || payload?.products || [])
          .filter((row) => row?.family_sku || row?.sku)
          .slice(0, 80)
          .map((row) => ({
            id: String(row.id),
            name: String(row.name || 'Product'),
            sku: String(row.family_sku || row.sku || ''),
            variant: String(row.metadata?.variant || row.variation_name || ''),
            uom: String(row.metadata?.storeroom?.uom || row.defaultUom || 'pcs'),
          }))
          .filter((row) => row.sku);
        setProducts(rows);
      })
      .catch(() => { if (!cancelled) setProducts([]); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!lib || !followActive) return;
    setSelectedRoll(lib.printer?.roll_id || (lib.rolls || [])[0]?.id || '');
    setSelectedTemplate(lib.printer?.assignments?.storeroom || CLASSIC_TEMPLATE_ID);
  }, [lib, followActive]);

  const rolls = lib?.rolls || [];
  const templates = lib?.templates || [];
  const draftRoll = useMemo(
    () => (lib?.rolls || []).find((r) => r.id === selectedRoll) || null,
    [lib, selectedRoll],
  );
  const draftTemplateMeta = useMemo(
    () => (lib?.templates || []).find((t) => t.id === selectedTemplate) || null,
    [lib, selectedTemplate],
  );
  const activeRoll = useMemo(
    () => (lib?.rolls || []).find((r) => r.id === lib?.printer?.roll_id) || null,
    [lib],
  );
  const activeTemplate = useMemo(
    () => (lib?.templates || []).find((t) => t.id === lib?.printer?.assignments?.storeroom) || null,
    [lib],
  );

  const sample = useMemo(() => {
    if (sampleKey === 'sample') return SAMPLE_DEFAULT;
    const row = products.find((p) => p.id === sampleKey);
    if (!row) return SAMPLE_DEFAULT;
    return {
      sku: row.sku,
      product_name: row.name,
      variation_name: row.variant,
      room_name: 'Storeroom 1',
      defaultUom: row.uom,
    };
  }, [sampleKey, products]);

  const compatibility = useMemo(() => {
    const face = draftTemplateMeta?.face;
    if (!draftRoll || !face) return { ok: true };
    return templateCompatibleWithRoll(
      {
        format: 'infinityhome.label',
        schemaVersion: 1,
        name: draftTemplateMeta.name,
        labelKind: 'storeroom',
        face,
        recommendedGapMm: draftTemplateMeta.recommendedGapMm ?? 3,
        safeInsetMm: 2,
        elements: [{ id: 'compat', type: 'rect', box: { xMm: 1, yMm: 1, widthMm: 10, heightMm: 10 } }],
      },
      draftRoll,
    );
  }, [draftRoll, draftTemplateMeta]);

  const isActivePair = Boolean(
    lib?.printer
    && selectedRoll === lib.printer.roll_id
    && selectedTemplate === lib.printer.assignments?.storeroom,
  );

  const previewGen = useRef(0);
  const refreshPreview = useCallback(async ({ fit = false } = {}) => {
    if (!selectedTemplate) return;
    const gen = previewGen.current + 1;
    previewGen.current = gen;
    try {
      const tmpl = await getLabelTemplate(selectedTemplate);
      const face = tmpl.template?.face || {};
      const roll = fit
        ? (draftRoll || {
          name: 'draft',
          widthMm: Number(widthMm),
          heightMm: Number(heightMm),
          gapMm: Number(gapMm),
        })
        : {
          name: 'preview',
          widthMm: Number(face.widthMm || 80),
          heightMm: Number(face.heightMm || 68),
          gapMm: Number(tmpl.template?.recommendedGapMm ?? 3),
        };
      const payload = await previewLabelSettings({
        template: tmpl.template,
        roll,
        fit_to_roll: fit,
        skip_qr: false,
        sample,
      });
      if (gen !== previewGen.current) return;
      setError('');
      setPreview(payload);
    } catch (err) {
      if (gen !== previewGen.current) return;
      setPreview(null);
      setError(friendlyError(err));
    }
  }, [selectedTemplate, draftRoll, widthMm, heightMm, gapMm, sample]);

  useEffect(() => {
    if (!selectedTemplate) return undefined;
    const timer = setTimeout(() => {
      refreshPreview();
    }, 280);
    return () => clearTimeout(timer);
  }, [selectedTemplate, selectedRoll, sampleKey, refreshPreview]);

  if (!admin) return <Navigate to="/dashboard" replace />;

  function populateFromRoll(roll) {
    if (!roll) return;
    setRollName(roll.system ? '' : roll.name);
    setWidthMm(String(roll.widthMm));
    setHeightMm(String(roll.heightMm));
    setGapMm(String(roll.gapMm));
  }

  function onPickSize(value) {
    if (value === ADD_SIZE) {
      setAddingSize(true);
      setEditingSize(false);
      setRollName('');
      setWidthMm(draftRoll ? String(draftRoll.widthMm) : '80');
      setHeightMm(draftRoll ? String(draftRoll.heightMm) : '68');
      setGapMm(draftRoll ? String(draftRoll.gapMm) : '3');
      return;
    }
    setAddingSize(false);
    setEditingSize(false);
    setFollowActive(false);
    setSelectedRoll(value);
    const roll = rolls.find((r) => r.id === value);
    populateFromRoll(roll);
  }

  async function saveSize(ev) {
    ev.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const body = {
        name: rollName,
        widthMm: Number(widthMm),
        heightMm: Number(heightMm),
        gapMm: Number(gapMm),
      };
      if (editingSize && draftRoll && !draftRoll.system) body.id = draftRoll.id;
      const saved = await saveLabelRollProfile(body);
      setAddingSize(false);
      setEditingSize(false);
      const data = await load();
      const id = saved?.id || data?.rolls?.find((r) => r.name === body.name)?.id;
      if (id) setSelectedRoll(id);
      setNotice(editingSize ? 'Label size updated.' : 'Label size saved.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  function cancelSizeForm() {
    setAddingSize(false);
    setEditingSize(false);
    populateFromRoll(draftRoll);
  }

  async function removeSize() {
    if (!draftRoll || draftRoll.system) return;
    setBusy(true);
    setError('');
    try {
      await deleteLabelRollProfile(draftRoll.id);
      const data = await load();
      setSelectedRoll(data?.printer?.roll_id || data?.rolls?.[0]?.id || '');
      setNotice('Label size removed.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  async function importParsedTemplate(parsed) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await importLabelTemplate(parsed);
      const data = await load();
      setFollowActive(false);
      setSelectedTemplate(result.id);
      const face = result.template?.face || parsed.face;
      const gap = result.template?.recommendedGapMm ?? parsed.recommendedGapMm ?? 3;
      const match = (data?.rolls || []).find((r) => rollsMatchFace(r, face));
      if (match) {
        setSizeOffer({
          kind: 'select',
          roll: match,
          face,
          gap,
          message: `A saved size already matches this layout (${mmPair(face.widthMm, face.heightMm)}). Use it?`,
        });
      } else if (face?.widthMm && face?.heightMm) {
        setSizeOffer({
          kind: 'create',
          face,
          gap,
          message: 'No saved size matches this layout. Create a matching label size?',
        });
      }
      setNotice(`Imported “${result.template?.name || 'template'}” as a draft. It is not live until you set it as active.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onPickFile(file) {
    if (!file) return;
    if (!/\.json$/i.test(file.name)) {
      setError('Please choose a .json label template file.');
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError('This file could not be read as a label template.');
      return;
    }
    await importParsedTemplate(parsed);
  }

  async function onExport() {
    setBusy(true);
    setError('');
    try {
      const tmpl = await getLabelTemplate(selectedTemplate);
      downloadJson(`${String(tmpl.template.name).replace(/[^\w]+/g, '-')}.json`, exportTemplateJson(tmpl.template));
      setNotice('Template file downloaded. You can import this file later.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onDuplicateConfirm() {
    const name = String(duplicateName || '').trim();
    if (!name) return;
    setBusy(true);
    setError('');
    try {
      const row = await duplicateLabelTemplate(selectedTemplate, name);
      setSelectedTemplate(row.id);
      await load();
      setNotice(`Created draft “${name}”.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
      setConfirm(null);
      setDuplicateName('');
    }
  }

  async function onFit() {
    setBusy(true);
    setError('');
    try {
      const tmpl = await getLabelTemplate(selectedTemplate);
      const roll = draftRoll;
      if (!roll) throw new Error('Choose a label size first.');
      const fitted = fitTemplateToRoll(tmpl.template, roll);
      const result = await importLabelTemplate(fitted);
      setSelectedTemplate(result.id);
      await load();
      setNotice(`Created a fitted draft for ${mmPair(roll.widthMm, roll.heightMm)}. The original layout is unchanged.`);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onTestPrint() {
    setBusy(true);
    setError('');
    try {
      if (!selectedTemplate) throw new Error('Choose a template before printing a test label.');
      if (!selectedRoll) throw new Error('Choose a label size before printing a test label.');
      const result = await printLabelSettingsTest({
        template_id: selectedTemplate,
        roll_id: selectedRoll,
        sample,
      });
      const jobId = String(result?.job_id || '').trim();
      const channel = String(result?.channel || '').trim();
      const accepted = result?.status === 'sent' && jobId && (channel === 'mock-printer' || channel === 'zebra-weblink');
      if (!accepted) {
        throw new Error(result?.error || 'Printer did not confirm the test job. The draft was not activated.');
      }
      setNotice(
        result.mock || channel === 'mock-printer'
          ? `Test print accepted (mock, 1 copy). Job ${jobId}. The live printer assignment was not changed.`
          : `Test print sent (1 copy) via ${channel}. The live printer assignment was not changed.`,
      );
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }

  async function onActivate() {
    setBusy(true);
    setError('');
    try {
      await activateLabelSettings({
        roll_id: selectedRoll,
        template_id: selectedTemplate,
        expected_revision: lib?.printer?.revision,
      });
      setFollowActive(true);
      await load();
      setNotice('This printer now uses the selected size and template.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  }

  async function acceptSizeOffer() {
    if (!sizeOffer) return;
    if (sizeOffer.kind === 'select' && sizeOffer.roll) {
      setSelectedRoll(sizeOffer.roll.id);
      populateFromRoll(sizeOffer.roll);
      setSizeOffer(null);
      setNotice(`Using saved size “${sizeOffer.roll.name}”. The printer was not changed.`);
      return;
    }
    setBusy(true);
    try {
      const saved = await saveLabelRollProfile({
        name: `${sizeOffer.face.widthMm} × ${sizeOffer.face.heightMm} mm`,
        widthMm: Number(sizeOffer.face.widthMm),
        heightMm: Number(sizeOffer.face.heightMm),
        gapMm: Number(sizeOffer.gap ?? 3),
      });
      const data = await load();
      const id = saved?.id || data?.rolls?.find((r) => r.widthMm === sizeOffer.face.widthMm)?.id;
      if (id) setSelectedRoll(id);
      setNotice('Matching label size created. The printer was not changed.');
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
      setSizeOffer(null);
    }
  }

  const showSizeForm = addingSize || editingSize;
  const statusKind = !compatibility.ok ? 'incompatible' : (isActivePair ? 'active' : 'draft');

  return (
    <div className="warehouse-label-settings">
      <BackToDashboard />
      <header className="wls-header">
        <h1>Label Settings</h1>
        <p className="wls-lead">Choose the label size, layouts and which jobs use them.</p>
        <div className="wls-tabs" role="tablist">
          <button type="button" className={`wls-tab${pageTab === 'designs' ? ' is-on' : ''}`} onClick={() => setPageTab('designs')}>Sizes and templates</button>
          <button type="button" className={`wls-tab${pageTab === 'assignments' ? ' is-on' : ''}`} onClick={() => setPageTab('assignments')}>Print assignments</button>
        </div>
      </header>

      <section className="wls-summary" aria-label="Active configuration">
        <div>
          <span>Active printer</span>
          <strong>{printerLabel(lib?.printer_id)}</strong>
        </div>
        <div>
          <span>Active label size</span>
          <strong>{activeRoll ? mmPair(activeRoll.widthMm, activeRoll.heightMm) : '—'}</strong>
        </div>
        <div>
          <span>Active template</span>
          <strong>{displayTemplateName(activeTemplate?.name) || '—'}</strong>
        </div>
        <div>
          <span>Gap between labels</span>
          <strong>{activeRoll ? `${activeRoll.gapMm} mm` : '—'}</strong>
        </div>
      </section>

      {notice ? (
        <p className="wls-banner wls-banner--ok" role="status">
          <FaCheckCircle aria-hidden /> {notice}
        </p>
      ) : null}
      {error ? <p className="wls-banner wls-banner--error" role="alert">{error}</p> : null}

      {pageTab === 'assignments' ? (
        <LabelPrintAssignmentsPanel
          templates={templates}
          rolls={rolls}
          onNotice={setNotice}
          onError={(msg) => setError(friendlyError(msg))}
          onEditLayout={async (id) => {
            const tmpl = await getLabelTemplate(id);
            setDesignerTemplate(tmpl.template);
            setSelectedTemplate(id);
            setDesignerOpen(true);
            setPageTab('designs');
          }}
        />
      ) : null}

      {pageTab === 'designs' ? (
      <div className="wls-grid">
        <div className="wls-col">
          <section className="wls-card">
            <h2>Label size</h2>
            <label className="wls-field">
              Saved label sizes
              <select
                value={addingSize ? ADD_SIZE : selectedRoll}
                onChange={(e) => onPickSize(e.target.value)}
                disabled={busy}
              >
                {rolls.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} — {mmPair(r.widthMm, r.heightMm)}, gap {r.gapMm} mm
                    {r.system ? ' (original)' : ''}
                  </option>
                ))}
                <option value={ADD_SIZE}>Add new size</option>
              </select>
            </label>
            {!showSizeForm && draftRoll ? (
              <p className="wls-hint">
                {mmPair(draftRoll.widthMm, draftRoll.heightMm)} · {draftRoll.gapMm} mm gap
              </p>
            ) : null}
            {!showSizeForm && draftRoll && !draftRoll.system ? (
              <div className="wls-actions">
                <button
                  type="button"
                  className="wls-btn wls-btn--secondary"
                  disabled={busy}
                  onClick={() => { setEditingSize(true); populateFromRoll(draftRoll); }}
                >
                  Edit size
                </button>
                <button
                  type="button"
                  className="wls-btn wls-btn--danger"
                  disabled={busy}
                  onClick={() => setConfirm({
                    title: 'Delete this label size?',
                    body: `“${draftRoll.name}” will be removed. The original size stays in the list.`,
                    action: removeSize,
                  })}
                >
                  <FaTrashAlt aria-hidden /> Delete
                </button>
              </div>
            ) : null}
            {showSizeForm ? (
              <form className="wls-size-form" onSubmit={saveSize}>
                <label className="wls-field">
                  Size name
                  <input value={rollName} onChange={(e) => setRollName(e.target.value)} required disabled={busy} />
                </label>
                <div className="wls-size-row">
                  <label className="wls-field">
                    Width (mm)
                    <input inputMode="decimal" value={widthMm} onChange={(e) => setWidthMm(e.target.value)} disabled={busy} />
                  </label>
                  <label className="wls-field">
                    Height (mm)
                    <input inputMode="decimal" value={heightMm} onChange={(e) => setHeightMm(e.target.value)} disabled={busy} />
                  </label>
                  <label className="wls-field">
                    Gap (mm)
                    <input inputMode="decimal" value={gapMm} onChange={(e) => setGapMm(e.target.value)} disabled={busy} />
                  </label>
                </div>
                <div className="wls-actions">
                  <button type="submit" className="wls-btn wls-btn--primary" disabled={busy}>Save size</button>
                  <button type="button" className="wls-btn wls-btn--secondary" disabled={busy} onClick={cancelSizeForm}>Cancel</button>
                </div>
              </form>
            ) : null}
          </section>

          <section className="wls-card">
            <h2>Label template</h2>
            <label className="wls-field">
              Template
              <select
                value={selectedTemplate}
                onChange={(e) => {
                  setFollowActive(false);
                  setSelectedTemplate(e.target.value);
                }}
                disabled={busy}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {displayTemplateName(t.name)}{t.system ? ' (original)' : ''}{t.testOnly ? ' (test)' : ''}
                  </option>
                ))}
              </select>
            </label>
            {draftTemplateMeta?.face ? (
              <p className="wls-hint">
                {draftTemplateMeta.name} · {mmPair(draftTemplateMeta.face.widthMm, draftTemplateMeta.face.heightMm)}
                {compatibility.ok
                  ? ' · matches selected size'
                  : ' · does not match selected size'}
              </p>
            ) : null}

            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              className="wls-file"
              disabled={busy}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                onPickFile(file);
              }}
            />

            <div
              className={`wls-drop${dragging ? ' is-drag' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                onPickFile(e.dataTransfer.files?.[0]);
              }}
            >
              <p>Drop a template file here, or import from your computer.</p>
              <div className="wls-actions">
                <button
                  type="button"
                  className="wls-btn wls-btn--primary"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <FaUpload aria-hidden /> Import template
                </button>
                <button type="button" className="wls-btn wls-btn--secondary" disabled={busy} onClick={onExport}>
                  <FaDownload aria-hidden /> Export template
                </button>
                <button
                  type="button"
                  className="wls-btn wls-btn--secondary"
                  disabled={busy}
                  onClick={() => {
                    setDuplicateName(`${displayTemplateName(draftTemplateMeta?.name || 'Template')} copy`);
                    setConfirm({ title: 'Duplicate template', kind: 'duplicate' });
                  }}
                >
                  <FaCopy aria-hidden /> Duplicate template
                </button>
                <button
                  type="button"
                  className="wls-btn wls-btn--secondary"
                  disabled={busy}
                  onClick={() => {
                    setFollowActive(false);
                    setSelectedTemplate(CLASSIC_TEMPLATE_ID);
                    const classicRoll = (lib?.rolls || []).find((r) => r.system) || (lib?.rolls || [])[0];
                    if (classicRoll) setSelectedRoll(classicRoll.id);
                    setNotice('Original Classic 80 × 68 mm is selected. Set as active to load it on the printer.');
                  }}
                >
                  <FaUndo aria-hidden /> Restore original
                </button>
                <button
                  type="button"
                  className="wls-btn wls-btn--secondary"
                  disabled={busy}
                  onClick={async () => {
                    const tmpl = await getLabelTemplate(selectedTemplate);
                    setDesignerTemplate(tmpl.template);
                    setDesignerOpen(true);
                  }}
                >
                  Edit layout
                </button>
                <button
                  type="button"
                  className="wls-btn wls-btn--secondary"
                  disabled={busy}
                  onClick={async () => {
                    const base = await getLabelTemplate(CLASSIC_TEMPLATE_ID);
                    setDesignerTemplate({ ...base.template, id: undefined, name: 'New design', system: false });
                    setDesignerOpen(true);
                  }}
                >
                  New design
                </button>
                <button
                  type="button"
                  className="wls-btn wls-btn--danger"
                  disabled={busy || draftTemplateMeta?.system || isActivePair}
                  onClick={() => setConfirm({
                    title: 'Delete this template?',
                    body: draftTemplateMeta?.system
                      ? 'The original cannot be deleted.'
                      : `“${draftTemplateMeta?.name}” will move to Deleted items.`,
                    action: async () => {
                      setBusy(true);
                      try {
                        await deleteLabelTemplate(selectedTemplate);
                        const data = await load();
                        setSelectedTemplate(data?.printer?.assignments?.storeroom || CLASSIC_TEMPLATE_ID);
                        setNotice('Template moved to Deleted items.');
                      } catch (err) {
                        setError(friendlyError(err));
                      } finally {
                        setBusy(false);
                        setConfirm(null);
                      }
                    },
                  })}
                >
                  <FaTrashAlt aria-hidden /> Delete template
                </button>
              </div>
            </div>
          </section>
        </div>

        <div className="wls-col">
          <section className="wls-card">
            <div className="wls-card-head">
              <h2>Live label preview</h2>
              <span className={`wls-badge wls-badge--${statusKind}`}>
                {statusKind === 'active' ? 'Active' : statusKind === 'incompatible' ? 'Incompatible' : 'Draft'}
              </span>
            </div>
            <label className="wls-field">
              Preview product
              <select value={sampleKey} onChange={(e) => setSampleKey(e.target.value)} disabled={busy}>
                <option value="sample">Sample — Gate hinge pin</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>
                ))}
              </select>
            </label>
            <div className="wls-preview-stage">
              <div className="wls-preview-frame">
                <LabelFitStage
                  pngSrc={preview?.png_base64 ? `data:image/png;base64,${preview.png_base64}` : ''}
                  widthMm={Number(draftTemplateMeta?.face?.widthMm || preview?.geometry?.widthMm || 80)}
                  heightMm={Number(draftTemplateMeta?.face?.heightMm || preview?.geometry?.heightMm || 68)}
                  userZoom={zoom}
                  pan={zoom > 1}
                />
              </div>
            </div>
            <p className="wls-preview-meta">
              {preview?.geometry
                ? `${preview.geometry.widthMm} × ${preview.geometry.heightMm} mm`
                : draftTemplateMeta?.face
                  ? mmPair(draftTemplateMeta.face.widthMm, draftTemplateMeta.face.heightMm)
                  : '—'}
            </p>
            <div className="wls-actions">
              <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}>
                <FaSearchMinus aria-hidden /> Zoom out
              </button>
              <span className="wls-zoom-readout">{Math.round(zoom * 100)}%</span>
              <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))))}>
                <FaSearchPlus aria-hidden /> Zoom in
              </button>
              <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom(1)}>
                Fit to screen
              </button>
              <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setFullscreen(true)}>
                <FaExpand aria-hidden /> Full screen
              </button>
              <button
                type="button"
                className="wls-btn wls-btn--secondary"
                onClick={async () => {
                  const tmpl = await getLabelTemplate(selectedTemplate);
                  setDesignerTemplate(tmpl.template);
                  setDesignerOpen(true);
                }}
              >
                Edit layout
              </button>
            </div>
            {!compatibility.ok ? (
              <div className="wls-warn">
                <p>This layout does not match the selected label size.</p>
                <button type="button" className="wls-btn wls-btn--secondary" disabled={busy} onClick={onFit}>
                  Fit to label size
                </button>
              </div>
            ) : null}
          </section>

          <section className="wls-card">
            <h2>Test print &amp; activation</h2>
            <div className="wls-actions wls-actions--main">
              <button type="button" className="wls-btn wls-btn--secondary" disabled={busy} onClick={onTestPrint}>
                <FaPrint aria-hidden /> Print test label
              </button>
              <button
                type="button"
                className="wls-btn wls-btn--primary"
                disabled={busy || !compatibility.ok}
                onClick={() => setConfirm({
                  title: 'Set as active?',
                  body: `Printer: ${printerLabel(lib?.printer_id)}\nSize: ${draftRoll ? mmPair(draftRoll.widthMm, draftRoll.heightMm) : '—'}\nTemplate: ${draftTemplateMeta?.name || '—'}\n\nStoreroom labels on this printer will use this size and template.`,
                  action: onActivate,
                })}
              >
                Set as active
              </button>
            </div>
          </section>
        </div>
      </div>
      ) : null}

      {(lib?.deleted || []).length ? (
        <section className="wls-card">
          <h2>Deleted items</h2>
          {(lib.deleted || []).map((row) => (
            <div key={row.id} className="wls-actions">
              <span>{row.name}</span>
              <button type="button" className="wls-btn wls-btn--secondary" onClick={async () => {
                await restoreLabelTemplate(row.id);
                await load();
                setNotice('Template restored as a draft.');
              }}>Restore</button>
            </div>
          ))}
        </section>
      ) : null}

      {designerOpen && designerTemplate ? (
        <LabelLayoutDesigner
          template={designerTemplate}
          roll={draftRoll}
          sample={sample}
          pngBase64={preview?.png_base64}
          onCancel={() => setDesignerOpen(false)}
          onSaveDraft={async (tmpl) => {
            const saved = await saveLabelTemplateRevision({ template_id: selectedTemplate, template: tmpl, as_new: false });
            setSelectedTemplate(saved.id || selectedTemplate);
            setDesignerOpen(false);
            await load();
            setNotice('Draft layout saved.');
          }}
          onSaveNew={async (tmpl) => {
            const saved = await saveLabelTemplateRevision({ template: { ...tmpl, name: `${tmpl.name} revision` }, as_new: true });
            setSelectedTemplate(saved.id);
            setDesignerOpen(false);
            await load();
            setNotice('Saved as a new template.');
          }}
        />
      ) : null}

      <LabelFitPreview
        open={fullscreen}
        onClose={() => setFullscreen(false)}
        pngBase64={preview?.png_base64}
        title={displayTemplateName(draftTemplateMeta?.name)}
        destination="Live label preview"
        templateName={displayTemplateName(draftTemplateMeta?.name)}
        printerName={printerLabel(lib?.printer_id)}
        widthMm={Number(draftTemplateMeta?.face?.widthMm || preview?.geometry?.widthMm || 80)}
        heightMm={Number(draftTemplateMeta?.face?.heightMm || preview?.geometry?.heightMm || 68)}
      />

      {sizeOffer ? (
        <div className="wls-modal" role="dialog" aria-modal="true">
          <div className="wls-modal__panel">
            <h3>{sizeOffer.kind === 'create' ? 'Create matching label size' : 'Use matching size'}</h3>
            <p>{sizeOffer.message}</p>
            {sizeOffer.kind === 'create' ? (
              <p className="wls-hint">
                Width {sizeOffer.face.widthMm} mm · Height {sizeOffer.face.heightMm} mm · Gap {sizeOffer.gap} mm
              </p>
            ) : null}
            <div className="wls-actions">
              <button type="button" className="wls-btn wls-btn--primary" disabled={busy} onClick={acceptSizeOffer}>
                {sizeOffer.kind === 'create' ? 'Create matching label size' : 'Use this size'}
              </button>
              <button type="button" className="wls-btn wls-btn--secondary" onClick={() => setSizeOffer(null)}>Not now</button>
            </div>
          </div>
        </div>
      ) : null}

      {confirm ? (
        <div className="wls-modal" role="dialog" aria-modal="true">
          <div className="wls-modal__panel">
            <h3>{confirm.title}</h3>
            {confirm.kind === 'duplicate' ? (
              <label className="wls-field">
                Name
                <input value={duplicateName} onChange={(e) => setDuplicateName(e.target.value)} />
              </label>
            ) : (
              <p className="wls-confirm-body">{confirm.body}</p>
            )}
            <div className="wls-actions">
              <button
                type="button"
                className="wls-btn wls-btn--primary"
                disabled={busy}
                onClick={() => (confirm.kind === 'duplicate' ? onDuplicateConfirm() : confirm.action())}
              >
                Confirm
              </button>
              <button type="button" className="wls-btn wls-btn--secondary" onClick={() => { setConfirm(null); setDuplicateName(''); }}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
