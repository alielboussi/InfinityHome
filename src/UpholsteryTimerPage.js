import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchUpholsteryProductionJobs,
  fetchUpholsteryQuoteOrders,
} from './services/warehouseProductionApi';
import {
  JobMaterialsDetailRow,
  JobMaterialsExpandButton,
} from './components/JobMaterialsExpandPanel';
import { useStoreroomLocationLabels } from './hooks/useStoreroomLocationLabels';
import { materialLinesFromJob } from './utils/productionJobMaterialLines';

import { formatProductionElapsed } from './utils/formatProductionElapsed';
import { formatQuoteOrderTimer } from './utils/quoteOrderElapsed';
import { applyPortalSnapshot, cacheSet, PORTAL_SWR_TTL_MS } from './utils/staleCache';

const UPHOLSTERY_JOBS_CACHE_KEY = 'production:upholstery-jobs:v1';


function statusLabel(status) {
  const map = {
    ready: 'Ready',
    running: 'Running',
    paused: 'Paused',
    completed: 'Completed',
  };
  return map[String(status || '').toLowerCase()] || status || '—';
}

function quoteOrderStatus(order) {
  if (order?.completed_at || order?.run_completed_at) return 'Completed';
  if (order?.accepted_at || order?.run_started_at) return 'In Production';
  return 'Awaiting Accept';
}

function formatLineExtra(line) {
  const parts = [];
  if (line?.leather_code) parts.push(`Leather: ${line.leather_code}`);
  if (line?.foam_type) parts.push(`Foam: ${line.foam_type}`);
  if (line?.color_code) parts.push(`Color: ${line.color_code}`);
  if (line?.wood) parts.push(`Wood: ${line.wood}`);
  const l = line?.length_cm;
  const w = line?.width_cm;
  const h = line?.height_cm;
  if (l != null || w != null || h != null) {
    parts.push(`${l ?? '—'}×${w ?? '—'}×${h ?? '—'} cm`);
  }
  if (Array.isArray(line?.included_accessories) && line.included_accessories.length) {
    parts.push(`Accessories: ${line.included_accessories.join(', ')}`);
  }
  if (line?.description) parts.push(`"${line.description}"`);
  return parts.join(' · ');
}

export default function UpholsteryTimerPage() {
  const [jobs, setJobs] = useState([]);
  const [quoteOrders, setQuoteOrders] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [expandedJobId, setExpandedJobId] = useState('');
  const storeroomLabels = useStoreroomLocationLabels();

  const load = useCallback(async () => {
    applyPortalSnapshot(UPHOLSTERY_JOBS_CACHE_KEY, (snap) => {
      if (Array.isArray(snap?.jobs)) setJobs(snap.jobs);
      if (Array.isArray(snap?.quoteOrders)) setQuoteOrders(snap.quoteOrders);
    }, setLoading);
    try {
      const [list, quotes] = await Promise.all([
        fetchUpholsteryProductionJobs({ activeOnly: false }),
        fetchUpholsteryQuoteOrders({ limit: 150 }),
      ]);
      const nextJobs = Array.isArray(list) ? list : [];
      const nextQuotes = Array.isArray(quotes) ? quotes : [];
      setJobs(nextJobs);
      setQuoteOrders(nextQuotes);
      setError('');
      cacheSet(UPHOLSTERY_JOBS_CACHE_KEY, { jobs: nextJobs, quoteOrders: nextQuotes }, PORTAL_SWR_TTL_MS);
    } catch (err) {
      setError(err?.message || 'Failed to load jobs');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 8000);
    return () => clearInterval(id);
  }, [load]);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
      setJobs((prev) => prev.map((j) => {
        if (j.status !== 'running' || !j.timer_started_at) return j;
        const base = Number(j.accumulated_ms) || 0;
        const extra = Date.now() - new Date(j.timer_started_at).getTime();
        return { ...j, elapsed_ms: base + Math.max(0, extra) };
      }));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const sortedQuoteOrders = useMemo(
    () => [...quoteOrders].sort((a, b) =>
      String(b.sent_to_production_at || '').localeCompare(String(a.sent_to_production_at || '')),
    ),
    [quoteOrders],
  );

  const showMultiUnitColumns = useMemo(
    () => jobs.some((j) => Math.max(1, Number(j.product_qty) || 1) > 1),
    [jobs],
  );

  const manufactureJobColSpan = showMultiUnitColumns ? 8 : 6;

  return (
    <div className="kitwe-catalog-page" style={{ padding: '16px 20px', maxWidth: 1100 }}>
      <h1 style={{ marginTop: 16 }}>Upholstery Jobs</h1>
      <p style={{ color: 'var(--text-muted, #64748b)', maxWidth: 720 }}>
        Upholstery production jobs from the mobile app and quotation orders sent by Hassan Awad.
      </p>
      {error ? <p className="notice notice--error">{error}</p> : null}
      {loading && !jobs.length && !sortedQuoteOrders.length ? <p>Loading…</p> : null}

      <h2 style={{ fontSize: 18, marginTop: 24, marginBottom: 8 }}>
        Hassan Awad Quotation Orders ({sortedQuoteOrders.length})
      </h2>
      {!loading && !sortedQuoteOrders.length ? (
        <p style={{ color: 'var(--text-muted, #64748b)' }}>No upholstery quotation orders sent yet.</p>
      ) : null}
      {sortedQuoteOrders.length ? (
        <table className="kitwe-catalog-table" style={{ marginTop: 12, marginBottom: 28 }}>
          <thead>
            <tr>
              <th>Quote / Customer</th>
              <th>Items &amp; Specs</th>
              <th>Status</th>
              <th>Timer</th>
              <th>Sent</th>
              <th>Accepted</th>
              <th>Completed</th>
            </tr>
          </thead>
          <tbody>
            {sortedQuoteOrders.map((order) => {
              const lines = Array.isArray(order.lines) ? order.lines : [];
              return (
                <tr key={`quote-${order.quote_id}`}>
                  <td>
                    <strong>{order.quote_number || order.quote_id}</strong>
                    {order.showroom_order ? (
                      <span className="quotation-customer-order-badge" style={{ marginLeft: 8 }}>Showroom Order</span>
                    ) : null}
                    {order.customer_order ? (
                      <span className="quotation-customer-order-badge" style={{ marginLeft: 8 }}>Customer Order</span>
                    ) : null}
                    {order.customer_name ? (
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{order.customer_name}</div>
                    ) : (order.showroom_order && lines[0]?.name ? (
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{lines[0].name}</div>
                    ) : null)}
                    {order.customer_phone ? (
                      <div style={{ fontSize: 12, color: 'var(--kitwe-muted, #64748b)' }}>{order.customer_phone}</div>
                    ) : null}
                    {!order.accepted_at && order.floor2_ready === false && Array.isArray(order.floor2_shortfalls) && order.floor2_shortfalls.length ? (
                      <div style={{
                        marginTop: 8,
                        padding: '8px 10px',
                        borderRadius: 8,
                        background: '#fef3c7',
                        border: '1px solid #f59e0b',
                        fontSize: 12,
                        color: '#92400e',
                      }}
                      >
                        <strong>Floor 2 WIP short</strong>
                        {order.floor2_shortfalls.map((gap) => (
                          <div key={gap.assembly_id}>
                            {gap.name}: need {gap.need}, have {gap.have} — add Floor 2 materials before Accept.
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    {lines.length ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {lines.map((line, idx) => {
                          const extra = formatLineExtra(line);
                          return (
                            <div key={line.id || idx} style={{ fontSize: 13 }}>
                              {(line.line_image_url || (Array.isArray(line.line_image_urls) && line.line_image_urls[0])) ? (
                                <img
                                  src={line.line_image_url || line.line_image_urls[0]}
                                  alt=""
                                  style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 6, marginBottom: 4 }}
                                />
                              ) : null}
                              <strong>{line.name || 'Item'}</strong> × {line.quantity || 1}
                              {extra ? (
                                <div style={{ fontSize: 12, color: 'var(--kitwe-muted, #64748b)' }}>
                                  {extra}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : '—'}
                  </td>
                  <td>{quoteOrderStatus(order)}</td>
                  <td style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {formatQuoteOrderTimer(order, nowMs)}
                  </td>
                  <td>{order.sent_to_production_at ? new Date(order.sent_to_production_at).toLocaleString() : '—'}</td>
                  <td>{order.accepted_at ? new Date(order.accepted_at).toLocaleString() : '—'}</td>
                  <td>{order.completed_at ? new Date(order.completed_at).toLocaleString() : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}

      <h2 style={{ fontSize: 18, marginTop: 24, marginBottom: 8 }}>
        Workshop Floor Manufacture Jobs ({jobs.length})
      </h2>
      {!loading && !jobs.length && !error ? (
        <p style={{ color: 'var(--text-muted, #64748b)' }}>No workshop floor upholstery jobs yet.</p>
      ) : null}
      {jobs.length ? (
        <table className="kitwe-catalog-table kitwe-catalog-table--production-jobs" style={{ marginTop: 12 }}>
          <colgroup>
            <col className="col-materials" />
            <col className="col-product" />
            <col className="col-sku" />
            {showMultiUnitColumns ? (
              <>
                <col className="col-qty" />
                <col className="col-units" />
              </>
            ) : null}
            <col className="col-status" />
            <col className="col-timer" />
            <col className="col-started" />
          </colgroup>
          <thead>
            <tr>
              <th className="col-materials">Materials</th>
              <th className="col-product">Product</th>
              <th className="col-sku">SKU</th>
              {showMultiUnitColumns ? (
                <>
                  <th className="col-qty">Qty</th>
                  <th className="col-units">Units checked</th>
                </>
              ) : null}
              <th className="col-status">Status</th>
              <th className="col-timer">Timer</th>
              <th className="col-started">Started</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map((job) => {
              const qty = Math.max(1, Number(job.product_qty) || 1);
              const checked = Number(job.units_checked) || 0;
              const jobKey = String(job.job_id || job.id);
              const matLines = materialLinesFromJob(job);
              const open = expandedJobId === jobKey;
              return (
                <React.Fragment key={jobKey}>
                  <tr>
                    <td className="col-materials">
                      <JobMaterialsExpandButton
                        open={open}
                        count={matLines.length}
                        onClick={() => setExpandedJobId((prev) => (prev === jobKey ? '' : jobKey))}
                      />
                    </td>
                    <td className="col-product">{job.finished_name || job.raw_name || '—'}</td>
                    <td className="col-sku">{job.finished_sku || '—'}</td>
                    {showMultiUnitColumns ? (
                      <>
                        <td className="col-qty">{qty}</td>
                        <td className="col-units">{checked} / {qty}</td>
                      </>
                    ) : null}
                    <td className="col-status">{statusLabel(job.status)}</td>
                    <td className="col-timer" style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                      {formatProductionElapsed(job.elapsed_ms)}
                    </td>
                    <td className="col-started">
                      {job.started_at ? new Date(job.started_at).toLocaleString() : '—'}
                    </td>
                  </tr>
                  {open ? (
                    <JobMaterialsDetailRow
                      job={job}
                      colSpan={manufactureJobColSpan}
                      labelByLocationId={storeroomLabels}
                    />
                  ) : null}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      ) : null}
    </div>
  );
}
