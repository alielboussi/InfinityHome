import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { firebaseGetAccessToken } from './utils/firebaseAuthApi';
import { apiUrl, withApiHeaders } from './utils/apiUrl';
import { formatAreaM2, formatDimensionLabel } from './utils/aluminumMeasurementCalc';

async function measurementOp(op, body = {}) {
  const token = await firebaseGetAccessToken();
  if (!token) throw new Error('Sign in required');
  const response = await fetch(apiUrl('/api/warehouse-mobile'), {
    method: 'POST',
    headers: withApiHeaders({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({ op, ...body }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || `Request failed (${response.status})`);
  }
  return payload;
}

function dimText(value, unit) {
  try {
    return formatDimensionLabel(value, unit, 'cm');
  } catch {
    return `${value} ${unit || 'cm'}`;
  }
}

function workshopKind(row) {
  const raw = String(row?.workshop || row?.route || row?.department || 'aluminum').toLowerCase();
  return raw.includes('carpent') ? 'carpentry' : 'aluminum';
}

function WorkshopBadge({ kind }) {
  const carpentry = kind === 'carpentry';
  return (
    <span
      style={{
        display: 'inline-block',
        fontSize: 11,
        fontWeight: 800,
        letterSpacing: 0.3,
        textTransform: 'uppercase',
        padding: '3px 8px',
        borderRadius: 999,
        background: carpentry ? '#ffedd5' : '#e0f2fe',
        color: carpentry ? '#9a3412' : '#0369a1',
      }}
    >
      {carpentry ? 'Carpentry' : 'Aluminum'}
    </span>
  );
}

export function AnnotatedPhoto({ img }) {
  const anns = img.annotations || [];
  return (
    <div style={{ position: 'relative', marginBottom: 16, display: 'inline-block', maxWidth: '100%' }}>
      {img.url || img.originalImageReference ? (
        <img
          alt=""
          src={img.url || img.originalImageReference}
          style={{ display: 'block', maxWidth: '100%', border: '1px solid #ccc' }}
        />
      ) : null}
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}
      >
        {anns.map((ann) => (
          <line
            key={ann.id}
            x1={(ann.start?.x || 0) * 100}
            y1={(ann.start?.y || 0) * 100}
            x2={(ann.end?.x || 0) * 100}
            y2={(ann.end?.y || 0) * 100}
            stroke="#38bdf8"
            strokeWidth="1.4"
          />
        ))}
        {anns.map((ann) => (
          <text
            key={`${ann.id}-t`}
            x={(((ann.start?.x || 0) + (ann.end?.x || 0)) / 2) * 100}
            y={(((ann.start?.y || 0) + (ann.end?.y || 0)) / 2) * 100}
            fill="#fff"
            stroke="#0b1220"
            strokeWidth="0.4"
            fontSize="4"
            fontWeight="700"
            textAnchor="middle"
          >
            {`${String(ann.kind || '').toUpperCase()} ${ann.originalValue ?? ann.measurement?.originalValue ?? ''} cm`}
          </text>
        ))}
      </svg>
    </div>
  );
}

export default function AluminumMeasurementsPage({
  listBasePath = '/aluminum-measurements',
  pageTitle = 'On Site Measurements',
} = {}) {
  const navigate = useNavigate();
  const { sessionId } = useParams();
  const [sessions, setSessions] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const payload = await measurementOp('aluminum-measurement-list', { submitted_only: true, limit: 200 });
      const aluminum = (payload.sessions || []).map((row) => ({ ...row, workshop: row.workshop || 'aluminum' }));
      setSessions(aluminum);
    } catch (err) {
      setError(err?.message || 'Failed to load measurements');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const open = useMemo(
    () => sessions.find((s) => String(s.id) === String(sessionId)),
    [sessions, sessionId],
  );

  if (sessionId) {
    return (
      <div className="page-pad" style={{ padding: 20, maxWidth: 900 }}>
        <button type="button" className="btn" onClick={() => navigate(listBasePath)} style={{ marginBottom: 12 }}>
          ← Back
        </button>
        {busy && !open ? <p>Loading…</p> : null}
        {error ? <p style={{ color: '#b91c1c' }}>{error}</p> : null}
        {!busy && !open ? <p>Measurement not found.</p> : null}
        {open ? (
          <div>
            <WorkshopBadge kind={workshopKind(open)} />
            <h1 style={{ marginTop: 8 }}>{open.project_reference || open.title || 'Project'}</h1>
            <p>Submitted by: {open.created_by_alias || '—'}</p>
            <p>Submitted: {open.submitted_at || '—'}</p>
            {open.notes ? (
              <div style={{ whiteSpace: 'pre-wrap', background: '#f8fafc', border: '1px solid #e2e8f0', padding: 12, marginBottom: 16 }}>
                <strong>Notes</strong>
                <div>{open.notes}</div>
              </div>
            ) : null}
            {(open.images || []).map((img) => (
              <div key={img.id || img.url}>
                <AnnotatedPhoto img={img} />
              </div>
            ))}
            {(open.sections || []).map((sec) => (
              <div key={sec.id || sec.label} style={{ borderTop: '1px solid #eee', paddingTop: 8 }}>
                <strong>{sec.label || 'Section'}</strong>
                {' · '}
                {dimText(sec.width, sec.width_unit || sec.widthUnit)}
                {' × '}
                {dimText(sec.height, sec.height_unit || sec.heightUnit)}
                {' × '}
                {sec.quantity}
                {' = '}
                {formatAreaM2(sec.section_total_m2)} m²
              </div>
            ))}
            <h3>Total project area: {formatAreaM2(open.total_area_m2)} m²</h3>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="page-pad" style={{ padding: 20, maxWidth: 1100 }}>
      <h1 style={{ marginTop: 0 }}>{pageTitle}</h1>
      <div style={{ marginBottom: 16 }}>
        <button type="button" className="btn" onClick={load} disabled={busy}>Refresh</button>
      </div>
      {error ? <p style={{ color: '#b91c1c' }}>{error}</p> : null}
      {busy && !sessions.length ? <p>Loading…</p> : null}
      {!busy && !sessions.length ? <p>No submitted measurements yet.</p> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
        {sessions.map((row) => {
          const kind = workshopKind(row);
          const thumb = (row.images || []).find((img) => img.url || img.originalImageReference);
          const thumbUrl = thumb?.url || thumb?.originalImageReference || '';
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => navigate(`${listBasePath}/${row.id}`)}
              style={{
                textAlign: 'left',
                padding: 12,
                border: '1px solid #ddd',
                background: '#fff',
                cursor: 'pointer',
                borderRadius: 12,
              }}
            >
              <WorkshopBadge kind={kind} />
              {thumbUrl ? (
                <img
                  alt=""
                  src={thumbUrl}
                  style={{ width: '100%', height: 120, objectFit: 'cover', borderRadius: 8, marginTop: 8, background: '#eee' }}
                />
              ) : (
                <div style={{ height: 120, borderRadius: 8, marginTop: 8, background: '#f1f5f9' }} />
              )}
              <strong style={{ display: 'block', marginTop: 8 }}>
                {row.project_reference || row.title || row.id}
              </strong>
              <div style={{ fontSize: 12, color: '#555' }}>
                {row.created_by_alias || '—'} · {String(row.submitted_at || '').slice(0, 16)}
              </div>
              <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{formatAreaM2(row.total_area_m2)} m²</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function OnSiteMeasurementsListPage() {
  return (
    <AluminumMeasurementsPage
      listBasePath="/on-site-measurements"
      pageTitle="On Site Measurements"
    />
  );
}
