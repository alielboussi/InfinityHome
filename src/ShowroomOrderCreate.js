import React from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import BackToDashboard from './BackToDashboard';
import HassanShowroomOrderForm from './components/HassanShowroomOrderForm';
import { isQuotationerOnlyExperience } from './accessControl';

const readLocalUser = () => {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export default function ShowroomOrderCreate() {
  const user = readLocalUser();
  const [searchParams, setSearchParams] = useSearchParams();
  const hassanOnly = isQuotationerOnlyExperience(user, '/showroom-orders/create', '');
  if (hassanOnly) {
    const source = String(searchParams.get('showroomSource') || '').trim();
    const q = source === 'floor2' || source === 'new'
      ? `?kind=showroom&showroomSource=${source}`
      : '?kind=showroom';
    return <Navigate to={`/orders/create${q}`} replace />;
  }

  const showroomSource = (() => {
    const raw = String(searchParams.get('showroomSource') || '').toLowerCase();
    if (raw === 'floor2' || raw === 'new') return raw;
    return null;
  })();

  const setSource = (next) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'floor2' || next === 'new') nextParams.set('showroomSource', next);
    else nextParams.delete('showroomSource');
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="content quotes-page showroom-order-create-page" style={{ padding: 12, maxWidth: 1100, margin: '0 auto' }}>
      <div className="quotes-header page-header-row" style={{ marginBottom: 12 }}>
        <BackToDashboard />
        <h2 className="quotes-title" style={{ margin: 0 }}>Showroom Orders</h2>
      </div>
      {!showroomSource ? (
        <div className="hassan-order-kind-prompt">
          <p style={{ marginTop: 0 }}>Choose Floor 2 WIP or New product.</p>
          <div className="hassan-order-kind-switch">
            <button type="button" className="hassan-order-kind-switch__btn" onClick={() => setSource('floor2')}>Floor 2 WIP</button>
            <button type="button" className="hassan-order-kind-switch__btn" onClick={() => setSource('new')}>New product</button>
          </div>
        </div>
      ) : (
        <>
          <div className="hassan-order-kind-switch">
            <button type="button" className={`hassan-order-kind-switch__btn${showroomSource === 'floor2' ? ' active' : ''}`} onClick={() => setSource('floor2')}>Floor 2 WIP</button>
            <button type="button" className={`hassan-order-kind-switch__btn${showroomSource === 'new' ? ' active' : ''}`} onClick={() => setSource('new')}>New product</button>
          </div>
          <HassanShowroomOrderForm key={showroomSource} sourceMode={showroomSource} onDonePath="/showroom-orders" />
        </>
      )}
    </div>
  );
}