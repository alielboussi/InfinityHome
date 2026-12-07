import React from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { QuotationCreateView } from './Quotationer';
import HassanShowroomOrderForm from './components/HassanShowroomOrderForm';
import { isQuotationerOnlyExperience } from './accessControl';
import { HASSAN_WEB_ORDERS_PATH } from './mobile/ordersAppDashboardParity';

const readLocalUser = () => {
  try {
    const raw = localStorage.getItem('user');
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && (parsed.id || parsed.email)) return parsed;
  } catch {}
  return null;
};

export default function HassanOrderCreatePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const quoteId = searchParams.get('quoteId') || '';
  const user = React.useMemo(() => readLocalUser(), []);
  const isQuotationerOnly = isQuotationerOnlyExperience(user, '/orders/create', searchParams.toString());
  const kind = quoteId
    ? 'customer'
    : (() => {
      const raw = String(searchParams.get('kind') || '').toLowerCase();
      if (raw === 'showroom') return 'showroom';
      if (raw === 'customer') return 'customer';
      return null;
    })();
  const showroomSource = (() => {
    const raw = String(searchParams.get('showroomSource') || '').toLowerCase();
    if (raw === 'floor2' || raw === 'new') return raw;
    return null;
  })();

  const setKind = (next) => {
    if (quoteId) return;
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'showroom' || next === 'customer') nextParams.set('kind', next);
    else nextParams.delete('kind');
    nextParams.delete('showroomSource');
    setSearchParams(nextParams, { replace: true });
  };

  const setShowroomSource = (next) => {
    if (quoteId) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('kind', 'showroom');
    if (next === 'floor2' || next === 'new') nextParams.set('showroomSource', next);
    else nextParams.delete('showroomSource');
    setSearchParams(nextParams, { replace: true });
  };

  return (
    <div className="content quotes-page hassan-order-create-page" style={{ padding: 12, maxWidth: 1200, margin: '0 auto' }}>
      <div className="quotes-header page-header-row" style={{ marginBottom: 12 }}>
        <h2 className="quotes-title" style={{ margin: 0 }}>
          {quoteId ? 'Edit order' : 'New Orders'}
        </h2>
      </div>

      {!quoteId ? (
        <div className="hassan-order-kind-switch" role="tablist" aria-label="Order type">
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'customer'}
            className={`hassan-order-kind-switch__btn${kind === 'customer' ? ' active' : ''}`}
            onClick={() => setKind('customer')}
          >
            Customer order
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={kind === 'showroom'}
            className={`hassan-order-kind-switch__btn${kind === 'showroom' ? ' active' : ''}`}
            onClick={() => setKind('showroom')}
          >
            Showroom order
          </button>
        </div>
      ) : null}

      {kind === 'showroom' && !quoteId && !showroomSource ? (
        <div className="hassan-order-kind-prompt" role="status">
          <p style={{ marginTop: 0 }}>Choose how this showroom order starts:</p>
          <div className="hassan-order-kind-switch" role="tablist" aria-label="Showroom source">
            <button
              type="button"
              role="tab"
              className="hassan-order-kind-switch__btn"
              onClick={() => setShowroomSource('floor2')}
            >
              Floor 2 WIP
            </button>
            <button
              type="button"
              role="tab"
              className="hassan-order-kind-switch__btn"
              onClick={() => setShowroomSource('new')}
            >
              New product
            </button>
          </div>
        </div>
      ) : null}
      {kind === 'showroom' && !quoteId && showroomSource ? (
        <>
          <div className="hassan-order-kind-switch" role="tablist" aria-label="Showroom source">
            <button
              type="button"
              role="tab"
              aria-selected={showroomSource === 'floor2'}
              className={`hassan-order-kind-switch__btn${showroomSource === 'floor2' ? ' active' : ''}`}
              onClick={() => setShowroomSource('floor2')}
            >
              Floor 2 WIP
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={showroomSource === 'new'}
              className={`hassan-order-kind-switch__btn${showroomSource === 'new' ? ' active' : ''}`}
              onClick={() => setShowroomSource('new')}
            >
              New product
            </button>
          </div>
          <HassanShowroomOrderForm
            key={showroomSource}
            sourceMode={showroomSource}
            onDonePath={HASSAN_WEB_ORDERS_PATH}
          />
        </>
      ) : null}
      {kind === 'customer' ? (
        <QuotationCreateView
          key={`create-${quoteId || 'new'}`}
          quoteId={quoteId}
          hassanOrderCreateLayout={isQuotationerOnly}
          onBackHome={() => navigate(HASSAN_WEB_ORDERS_PATH)}
          onSaved={() => navigate(HASSAN_WEB_ORDERS_PATH)}
        />
      ) : null}
      {!quoteId && !kind ? (
        <div className="hassan-order-kind-prompt" role="status">
          Choose <strong>Customer order</strong> or <strong>Showroom order</strong> to continue.
        </div>
      ) : null}
    </div>
  );
}