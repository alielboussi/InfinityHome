import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FaSearch } from 'react-icons/fa';
import {
  fetchLabelPrintDestinations,
  previewLabelSettings,
  saveLabelPrintAssignments,
} from '../services/warehouseProductionApi';
import { displayTemplateName } from '../utils/labelDesignerModel';
import { sampleForDestination } from '../utils/labelDestinationSamples';
import LabelFitPreview from './LabelFitPreview';

function faceMm(row) {
  return {
    w: Number(row.face?.widthMm || row.roll?.widthMm || 80),
    h: Number(row.face?.heightMm || row.roll?.heightMm || 68),
  };
}

export default function LabelPrintAssignmentsPanel({ onNotice, onError }) {
  const [catalog, setCatalog] = useState(null);
  const [q, setQ] = useState('');
  const [attention, setAttention] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [thumbs, setThumbs] = useState({});
  const pngByTemplate = React.useRef({});

  const load = useCallback(async () => {
    try {
      const data = await fetchLabelPrintDestinations();
      setCatalog(prev => JSON.stringify(prev) === JSON.stringify(data) ? prev : data);
      return data;
    } catch (err) {
      onError(err.message || 'Could not load print jobs.');
      return null;
    }
  }, [onError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onFocus = () => { load(); };
    window.addEventListener('focus', onFocus);
    const t = setInterval(load, 12000);
    return () => { window.removeEventListener('focus', onFocus); clearInterval(t); };
  }, [load]);

  const rows = useMemo(() => {
    const list = catalog?.destinations || [];
    return list.filter((row) => {
      if (attention && !/needs|paused|unverified|new|separate|no print/i.test(row.status)) return false;
      const hay = `${row.department} ${row.name} ${row.templateName}`.toLowerCase();
      return !q || hay.includes(q.toLowerCase());
    });
  }, [catalog, q, attention]);

  const grouped = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      if (!map.has(row.department)) map.set(row.department, []);
      map.get(row.department).push(row);
    });
    return [...map.entries()];
  }, [rows]);

  const destKey = (catalog?.destinations || []).map((row) => `${row.id}:${row.templateId || ''}:${row.templateRevision || ''}:${row.face?.widthMm || ''}x${row.face?.heightMm || ''}`).join('|');
  useEffect(() => { pngByTemplate.current = {}; }, [destKey]);

  const renderThumb = useCallback(async (row) => {
    if (row.status === 'No print route' || !row.templateId) return null;
    const templateId = row.templateId;
    const mm = faceMm(row);
    const cacheKey = `${row.id}:${templateId}:${row.templateRevision || 1}:${mm.w}x${mm.h}:${row.labelKind || ''}`;
    const cached = pngByTemplate.current[cacheKey];
    if (cached) {
      setThumbs((prev) => ({ ...prev, [row.id]: { status: 'ok', png: cached, w: mm.w, h: mm.h } }));
      return cached;
    }
    setThumbs((prev) => ({ ...prev, [row.id]: { ...(prev[row.id] || {}), status: 'loading' } }));
    try {
      const payload = await previewLabelSettings({
        template_id: templateId, sample: sampleForDestination(row),
      });
      const png = payload.png_base64;
      if (!png) throw new Error('Empty preview');
      const w = Number(payload.geometry?.widthMm || mm.w);
      const h = Number(payload.geometry?.heightMm || mm.h);
      pngByTemplate.current[cacheKey] = png;
      setThumbs((prev) => ({ ...prev, [row.id]: { status: 'ok', png, w, h } }));
      return png;
    } catch (err) {
      setThumbs((prev) => ({
        ...prev,
        [row.id]: { status: 'error', error: err.message || 'Preview failed' },
      }));
      return null;
    }
  }, []);

  useEffect(() => {
    const list = catalog?.destinations || [];
    let cancelled = false;
    (async () => {
      for (const row of list) {
        if (cancelled) return;
        await renderThumb(row);
      }
    })();
    return () => { cancelled = true; };
  }, [destKey, renderThumb, catalog]);

  async function showThumb(row) {
    const existing = thumbs[row.id];
    const png = existing?.png || await renderThumb(row);
    if (!png) return;
    const mm = faceMm(row);
    setPreview({
      row,
      png,
      w: mm.w,
      h: mm.h,
    });
  }

  async function previewChoice(row) {
    const id = drafts[row.id] || row.defaultTemplateId;
    const choice = catalog.templates.find(t => t.id === id);
    if (!choice) return onError('Layout unavailable. Refresh the list.');
    setBusy(true);
    try {
      const response = await previewLabelSettings({ template_id: id, sample: sampleForDestination(row) });
      if (!response.png_base64) throw new Error('Empty preview');
      setPreview({ row: { ...row, templateName: choice.name }, png: response.png_base64,
        w: choice.face.widthMm, h: choice.face.heightMm });
    } catch (err) {
      onError(err.message || 'Preview unavailable');
    } finally {
      setBusy(false);
    }
  }

  async function saveRow(row) {
    const template_id = drafts[row.id];
    if (template_id === undefined) return;
    setBusy(true);
    try {
      await saveLabelPrintAssignments({
        changes: [{ route_id: row.id, template_id: template_id || null, expected_updated_at: row.updatedAt }],
        expected_revision: catalog?.revision,
      });
      setDrafts((d) => {
        const next = { ...d };
        delete next[row.id];
        return next;
      });
      if (await load()) onNotice('Saved for ' + row.name + '. Future prints use this assignment.');
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function thumbCell(row) {
    if (row.status === 'No print route' || !row.templateId) return '—';
    const t = thumbs[row.id];
    if (t?.status === 'ok' && t.png) {
      return (
        <button type="button" className="wls-thumb-btn" onClick={() => showThumb(row)} aria-label={`Preview ${row.name}`}>
          <img alt="" src={`data:image/png;base64,${t.png}`} />
          <span className="wls-thumb-zoom" aria-hidden><FaSearch /></span>
        </button>
      );
    }
    if (t?.status === 'error') {
      return (
        <div>
          <div className="wls-thumb-status">Preview unavailable</div>
          <div className="wls-hint">{t.error}</div>
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => renderThumb(row)}>Retry</button>
        </div>
      );
    }
    return <div className="wls-thumb-status">Loading…</div>;
  }

  function editCell(row) {
    if (row.readOnly) return 'View only';
    return (
      <div className="wls-edit-cell">
        {drafts[row.id] === undefined ? (
          <button type="button" className="wls-btn wls-btn--secondary" onClick={() => setDrafts((d) => ({ ...d, [row.id]: row.source === 'assigned' ? row.templateId : '' }))}>
            Edit
          </button>
        ) : (
          <>
            <button type="button" className="wls-btn wls-btn--ghost" disabled={busy} onClick={() => previewChoice(row)}>Preview</button>
            <button type="button" className="wls-btn wls-btn--primary" disabled={busy} onClick={() => saveRow(row)}>Save</button>
            <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setDrafts((d) => { const n = { ...d }; delete n[row.id]; return n; })}>Cancel</button>
          </>
        )}
      </div>
    );
  }

  function templateCell(row) {
    return (
      <>
        <div className="wls-tmpl-name">{displayTemplateName(row.templateName)}</div>
        {row.labelKind === 'storeroom' && <div className="wls-hint">Sample product. Use Preview in Storerooms to see the selected item’s saved origin.</div>}
        {row.id === 'warehouse.kitwe.catalog.print' && <div className="wls-hint">Warehouse catalog jobs only. Kitwe retail tags use the separate price queue.</div>}
        {row.reason && <div className="wls-hint">{row.reason}</div>}
        {!row.readOnly && <div className="wls-hint">rev {row.templateRevision} · {row.source}</div>}
        {drafts[row.id] !== undefined ? (
          <select
            aria-label={'Layout for ' + row.name}
            disabled={busy}
            className="wls-inline-select"
            value={drafts[row.id] || ''}
            onChange={(e) => setDrafts((d) => ({ ...d, [row.id]: e.target.value }))}
          >
            <option value="">Use original layout</option>
            {(catalog.templates || []).filter(t => t.labelKind === row.labelKind
              && Math.abs(t.face?.widthMm - row.roll?.widthMm) <= 0.15
              && Math.abs(t.face?.heightMm - row.roll?.heightMm) <= 0.15).map((t) => (
              <option key={t.id} value={t.id}>{displayTemplateName(t.name)}</option>
            ))}
          </select>
        ) : null}
      </>
    );
  }

  return (
    <section className="wls-card wls-card--assign">
      <h2>Print assignments</h2>
      <p className="wls-hint">Click a label to enlarge it. Edit shows compatible saved templates. Saving changes future jobs for everyone using this printer.</p>
      <div className="wls-assign-tools">
        <input className="wls-search" placeholder="Search print jobs" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="wls-check">
          <input type="checkbox" checked={attention} onChange={(e) => setAttention(e.target.checked)} />
          Needs attention
        </label>
      </div>
      {!catalog && <p role="status">Loading print jobs…</p>}
      {catalog && !rows.length && <p>No matching jobs.</p>}
      <table className="wls-table wls-table--assign">
        <colgroup>
          <col style={{ width: '18%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '120px' }} />
          <col style={{ width: '22%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '12%' }} />
          <col style={{ width: '12%' }} />
        </colgroup>
        <thead>
          <tr>
            <th>Print job</th>
            <th>Printer</th>
            <th>Preview</th>
            <th>Current template</th>
            <th>Label size</th>
            <th>Status</th>
            <th>Edit</th>
          </tr>
        </thead>
        <tbody>
          {grouped.map(([dept, items]) => (
            <React.Fragment key={dept}>
              <tr className="wls-dept-row">
                <td colSpan={7}>{dept}</td>
              </tr>
              {items.map((row) => (
                <tr key={row.id}>
                  <td>{row.name}</td>
                  <td>{row.printerName}</td>
                  <td className="wls-thumb-cell">{thumbCell(row)}</td>
                  <td>{templateCell(row)}</td>
                  <td>{row.face ? `${row.face.widthMm} × ${row.face.heightMm} mm` : '—'}</td>
                  <td>
                    <span className={`wls-badge wls-badge--${/need|pause|new|separate|no print/i.test(row.status) ? 'incompatible' : 'active'}`}>
                      {row.status}
                    </span>
                  </td>
                  <td>{editCell(row)}</td>
                </tr>
              ))}
            </React.Fragment>
          ))}
        </tbody>
      </table>

      <div className="wls-assign-cards">
        {grouped.map(([dept, items]) => (
          <div key={dept}>
            <h3>{dept}</h3>
            {items.map((row) => (
              <article key={row.id} className="wls-assign-card">
                {thumbCell(row)}
                <div>
                  <strong>{row.name}</strong>
                  <div className="wls-hint">{row.printerName}</div>
                  {templateCell(row)}
                  <div className="wls-hint">{row.face ? `${row.face.widthMm} × ${row.face.heightMm} mm` : '—'} · {row.status}</div>
                  {editCell(row)}
                </div>
              </article>
            ))}
          </div>
        ))}
      </div>

      <LabelFitPreview
        open={Boolean(preview?.png)}
        onClose={() => setPreview(null)}
        pngBase64={preview?.png}
        title={preview?.row?.labelKind === 'storeroom' ? preview.row.name + ' · Sample' : preview?.row?.name}
        destination={preview?.row?.name}
        templateName={displayTemplateName(preview?.row?.templateName)}
        printerName={preview?.row?.printerName}
        widthMm={preview?.w || 80}
        heightMm={preview?.h || 68}
      />
    </section>
  );
}
