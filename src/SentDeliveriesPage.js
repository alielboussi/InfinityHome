import React, { useCallback, useEffect, useMemo, useState } from 'react';
import BackToDashboard from './BackToDashboard';
import { canManageCatalog, getCurrentUser } from './accessControl';
import db from './dataClient';
import { warehouseDeliveryMobileOp } from './services/warehouseDeliveryMobileApi';
import {
  warehouseDeliverySessionRouteLabel,
} from './utils/warehouseDelivery';
import {
  buildWarehouseDeliveryNoteHtml,
  downloadWarehouseDeliveryNotePdf,
  renderWarehouseDeliveryNotePdfBlob,
} from './utils/warehouseDeliveryNotePrint';

const formatWhen = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return d.toLocaleString('en-GB', { timeZone: 'Africa/Lusaka' });
  } catch {
    return d.toLocaleString();
  }
};

function blobToPdfBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(String(reader.result || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, ''));
    };
    reader.onerror = () => reject(reader.error || new Error('PDF read failed'));
    reader.readAsDataURL(blob);
  });
}

function sentRouteLabel(session) {
  const flow = String(session?.metadata?.delivery_flow || session?.metadata?.document_kind || '').trim();
  if (flow === 'farm_delivery' || flow === 'farm_send') return 'Farm delivery';
  if (flow === 'floor2_farm' || flow === 'floor2_to_farm') return 'Floor 2 → Farm';
  if (flow === 'sold_delivery' || flow === 'order_delivery') return 'Customer order';
  return warehouseDeliverySessionRouteLabel(session);
}

export default function SentDeliveriesPage() {
  const user = getCurrentUser();
  const allowed = canManageCatalog(user);
  const [sessions, setSessions] = useState([]);
  const [entriesBySession, setEntriesBySession] = useState({});
  const [colorContext, setColorContext] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState('');
  const [pdfBusyId, setPdfBusyId] = useState('');
  const [printBusyId, setPrintBusyId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data: rows, error: sessErr } = await db
        .from('warehouse_delivery_sessions')
        .select('id, delivery_number, from_location, to_location, status, submitted_at, created_at, total_qty, metadata, created_by_name, created_by_email')
        .neq('status', 'draft')
        .neq('status', 'cancelled')
        .order('submitted_at', { ascending: false, nullsFirst: false })
        .limit(250);
      if (sessErr) throw sessErr;
      const list = (rows || []).filter((s) => s.submitted_at || s.status);
      setSessions(list);
      const ids = list.map((s) => s.id).filter(Boolean);
      if (!ids.length) {
        setEntriesBySession({});
        return;
      }
      const [
        { data: entries, error: entErr },
        { data: assemblies },
        { data: assemblyColors },
        { data: colors },
      ] = await Promise.all([
        db
          .from('warehouse_delivery_entries')
          .select('id, session_id, product_id, combo_id, kind, name, sku, quantity, original_quantity, edited_quantity, metadata')
          .in('session_id', ids)
          .order('created_at', { ascending: true }),
        db.from('warehouse_assemblies').select('id, name, has_color_variants, item_kind'),
        db.from('warehouse_assembly_colors').select('assembly_id, color_id'),
        db.from('warehouse_colors').select('id, name, name_key'),
      ]);
      if (entErr) throw entErr;
      const grouped = {};
      (entries || []).forEach((row) => {
        const key = String(row.session_id);
        if (!grouped[key]) grouped[key] = [];
        grouped[key].push(row);
      });
      setEntriesBySession(grouped);
      setColorContext({
        assemblies: assemblies || [],
        assemblyColors: assemblyColors || [],
        colors: colors || [],
      });
    } catch (err) {
      setError(err?.message || 'Failed to load sent deliveries.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (allowed) load();
  }, [allowed, load]);

  const filtered = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => {
      const hay = [
        s.delivery_number,
        s.status,
        s.created_by_name,
        s.created_by_email,
        s.metadata?.driver_name,
        sentRouteLabel(s),
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [sessions, search]);

  const handleSavePdf = async (session) => {
    if (!session?.id || pdfBusyId) return;
    setPdfBusyId(session.id);
    setError('');
    try {
      const entries = entriesBySession[String(session.id)] || [];
      const html = await buildWarehouseDeliveryNoteHtml({
        session,
        entries,
        copies: 1,
        assemblyColorContext: colorContext,
      });
      const base = session.delivery_number || session.id || 'delivery-note';
      await downloadWarehouseDeliveryNotePdf(html, `${base}-delivery-note.pdf`);
    } catch (err) {
      setError(err?.message || 'Failed to save delivery note PDF.');
    } finally {
      setPdfBusyId('');
    }
  };

  const handlePrintEpson = async (session) => {
    if (!session?.id || printBusyId) return;
    setPrintBusyId(session.id);
    setError('');
    try {
      const entries = entriesBySession[String(session.id)] || [];
      const html = await buildWarehouseDeliveryNoteHtml({
        session,
        entries,
        copies: 1,
        assemblyColorContext: colorContext,
      });
      const blob = await renderWarehouseDeliveryNotePdfBlob(html);
      const pdfBase64 = await blobToPdfBase64(blob);
      const dn = session.delivery_number || session.id || 'note';
      await warehouseDeliveryMobileOp('delivery-note-cloud-print', {
        pdf_base64: pdfBase64,
        pdf_filename: `Delivery_${String(dn).replace(/[^\w.-]+/g, '_')}.pdf`,
        delivery_number: String(dn),
        subject: `Delivery ${dn}`,
      });
    } catch (err) {
      setError(err?.message || 'Failed to send to Epson A4 printer.');
    } finally {
      setPrintBusyId('');
    }
  };

  if (!allowed) {
    return (
      <div className="kitwe-catalog-page">
        <BackToDashboard />
        <p>Catalog admin access is required to view sent deliveries.</p>
      </div>
    );
  }

  return (
    <div className="kitwe-catalog-page sent-deliveries-page" style={{ padding: 16, maxWidth: 1100, margin: '0 auto' }}>
      <BackToDashboard />
      <div className="page-header-row">
        <div>
          <h1 style={{ margin: 0, fontSize: 22 }}>Sent Deliveries</h1>
          <p style={{ color: 'var(--navy-muted, #64748B)', margin: '4px 0 0' }}>
            Deliveries submitted from the Delivery app. Save a PDF or print to the Epson A4 printer.
          </p>
        </div>
      </div>
      <div className="sent-deliveries-toolbar" style={{ marginBottom: 12 }}>
        <input
          type="search"
          placeholder="Search number, driver, route…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <button type="button" className="btn-tier-secondary" onClick={load} disabled={loading}>
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {error ? <div className="report-error" style={{ marginBottom: 12 }}>{error}</div> : null}
      {loading && sessions.length === 0 ? <p>Loading sent deliveries…</p> : null}
      {!loading && filtered.length === 0 ? <p>No sent deliveries found.</p> : null}
      <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
        {filtered.map((session) => {
          const sid = String(session.id);
          const open = expandedId === sid;
          const lines = entriesBySession[sid] || [];
          const meta = session.metadata || {};
          return (
            <li
              key={sid}
              style={{
                background: 'var(--navy-card, #fff)',
                border: '1px solid var(--navy-border-subtle, #E2E8F0)',
                borderRadius: 10,
                padding: 12,
                marginBottom: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setExpandedId(open ? '' : sid)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedId(open ? '' : sid);
                    }
                  }}
                  style={{
                    flex: '1 1 280px',
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <strong style={{ fontFamily: 'ui-monospace, monospace' }}>{session.delivery_number || sid}</strong>
                  <span style={{ marginLeft: 10, color: 'var(--navy-muted)' }}>{session.status}</span>
                  <div style={{ fontSize: 13, marginTop: 4, color: 'var(--navy-text)' }}>
                    {sentRouteLabel(session)}
                    {' · '}
                    {formatWhen(session.submitted_at || session.created_at)}
                    {' · '}
                    {meta.driver_name || session.created_by_name || '—'}
                    {session.total_qty != null ? ` · Qty ${session.total_qty}` : ''}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn-tier-secondary"
                    disabled={pdfBusyId === session.id}
                    onClick={() => handleSavePdf(session)}
                  >
                    {pdfBusyId === session.id ? 'Saving PDF…' : 'Save PDF'}
                  </button>
                  <button
                    type="button"
                    className="btn-tier-primary"
                    disabled={printBusyId === session.id}
                    onClick={() => handlePrintEpson(session)}
                  >
                    {printBusyId === session.id ? 'Printing…' : 'Print'}
                  </button>
                </div>
              </div>
              {open && lines.length > 0 ? (
                <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 14 }}>
                  {lines.map((line) => (
                    <li key={line.id}>
                      {line.name || line.metadata?.assembly_name || '—'}
                      {' · '}
                      {line.quantity}
                      {line.sku ? ` · ${line.sku}` : ''}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
