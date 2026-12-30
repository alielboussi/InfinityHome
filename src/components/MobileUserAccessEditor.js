import React, { useEffect, useState } from 'react';
import { firebaseGetAccessToken } from '../utils/firebaseAuthApi';
import { apiUrl, withApiHeaders } from '../utils/apiUrl';
import {
  buildMobileScreenAccessRow,
  defaultMobileAccessGrant,
  CATALOG_LABEL_PRINT_PAGE_IDS,
  getMobilePermissionMatrixScreens,
  isCatalogLocationStockCorrectAllowed,
  isCatalogLocationStockIncreaseAllowed,
  isCatalogPageLabelPrintAllowed,
  isMobileScreenAccessAllowed,
  sanitizeMobileAccessGrantForUser,
  USER_ACCESS_CATALOG_APP_LABEL,
} from '../mobile/mobileAccessManifest';

async function saveMobileAccess(uid, mobile_access, mobile_display_name, login_enabled) {
  const token = await firebaseGetAccessToken();
  if (!token) throw new Error('Authentication required');
  const response = await fetch(apiUrl('/api/login-access'), {
    method: 'POST',
    headers: withApiHeaders({
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }),
    body: JSON.stringify({
      uid,
      login_enabled: login_enabled !== false,
      mobile_access,
      mobile_display_name,
    }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) {
    throw new Error(payload?.error || `Save failed (${response.status})`);
  }
  return payload.user;
}

function normalizeGrant(raw) {
  return sanitizeMobileAccessGrantForUser(raw || defaultMobileAccessGrant(), '');
}

export default function MobileUserAccessEditor({ userRow, onClose, onSaved }) {
  const [grant, setGrant] = useState(() => normalizeGrant(userRow?.mobile_access));
  const [appDisplayName, setAppDisplayName] = useState(() => userRow?.mobile_display_name || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    setGrant(normalizeGrant(userRow?.mobile_access));
    setAppDisplayName(userRow?.mobile_display_name || '');
    setError('');
    setToast('');
  }, [userRow?.id, userRow?.mobile_access, userRow?.mobile_display_name]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const setPageLabelPrint = (screenId, allowed) => {
    setGrant((prev) => {
      if (screenId === 'warehouse_products') {
        return {
          ...prev,
          warehouse_catalog_label_print: allowed ? 'allow' : 'deny',
        };
      }
      const next = {
        ...(prev.location_label_print || {}),
        [screenId]: allowed ? 'allow' : 'deny',
      };
      if (screenId === 'warehouse_storerooms') {
        ['warehouse_storeroom_1', 'warehouse_storeroom_2', 'warehouse_storeroom_3'].forEach((id) => {
          next[id] = allowed ? 'allow' : 'deny';
        });
      }
      return { ...prev, location_label_print: next };
    });
  };

  const setStoreroomStockFlag = (field, allowed) => {
    setGrant((prev) => {
      const next = {
        ...(prev[field] || {}),
        warehouse_storerooms: allowed ? 'allow' : 'deny',
      };
      ['warehouse_storeroom_1', 'warehouse_storeroom_2', 'warehouse_storeroom_3'].forEach((id) => {
        next[id] = allowed ? 'allow' : 'deny';
      });
      return { ...prev, [field]: next };
    });
  };

  const setScreenAccess = (screenId, allowed) => {
    setGrant((prev) => {
      const screens = {
        ...prev.screens,
        [screenId]: buildMobileScreenAccessRow(allowed),
      };
      if (screenId === 'warehouse_storerooms') {
        ['warehouse_storeroom_1', 'warehouse_storeroom_2', 'warehouse_storeroom_3'].forEach((id) => {
          screens[id] = buildMobileScreenAccessRow(allowed);
        });
      }
      return { ...prev, screens };
    });
  };

  const handleSave = async () => {
    setBusy(true);
    setError('');
    try {
      const payload = sanitizeMobileAccessGrantForUser(grant, userRow.email);
      const updated = await saveMobileAccess(
        userRow.id,
        payload,
        appDisplayName,
        userRow.login_enabled,
      );
      onSaved?.(updated);
      setToast(`${USER_ACCESS_CATALOG_APP_LABEL} access saved.`);
    } catch (err) {
      setError(err?.message || 'Failed to save mobile access');
    } finally {
      setBusy(false);
    }
  };

  if (!userRow) return null;

  const displayName = userRow.display_name || userRow.email || 'User';
  const matrixScreens = getMobilePermissionMatrixScreens(userRow.email);

  return (
    <div className="mobile-access-panel" role="dialog" aria-labelledby="mobile-access-title">
      <div className="mobile-access-panel__head">
        <div>
          <h3 id="mobile-access-title" className="mobile-access-panel__title">
            {USER_ACCESS_CATALOG_APP_LABEL} — {displayName}
          </h3>
          <p className="mobile-access-panel__hint">
            Users always open the <strong>dashboard</strong> first. <strong>Yes</strong> adds a button for that screen;
            <strong> No</strong> blocks it entirely. <strong>Print Labels</strong> enables Zebra print on Floors, Warehouses, Storerooms, and Packets.
          </p>
        </div>
        <div className="mobile-access-panel__head-actions">
          <button
            type="button"
            className="product-form-btn product-form-btn--primary"
            disabled={busy}
            onClick={handleSave}
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="report-link mobile-access-panel__close" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {error ? <div className="report-error mobile-access-panel__error">{error}</div> : null}

      <div className="mobile-access-panel__section">
        <label className="mobile-access-name-label" htmlFor="mobile-app-display-name">
          Name in app
        </label>
        <input
          id="mobile-app-display-name"
          type="text"
          className="mobile-access-name-input"
          placeholder="Shown on warehouse app dashboard (e.g. Ali)"
          value={appDisplayName}
          onChange={(e) => setAppDisplayName(e.target.value)}
        />
        <p className="mobile-access-panel__hint" style={{ marginTop: 8, marginBottom: 0 }}>
          This name appears on the mobile sign-in dashboard instead of the email address.
        </p>
      </div>

      {matrixScreens.length > 0 ? (
        <div className="mobile-access-panel__section">
          <table className="mobile-access-matrix mobile-access-matrix--yesno">
            <thead>
              <tr>
                <th className="mobile-access-matrix__screen-col">Page</th>
                <th className="mobile-access-matrix__access-col">Access</th>
                <th className="mobile-access-matrix__access-col">Print Labels</th>
                <th className="mobile-access-matrix__access-col">Receive stock</th>
                <th className="mobile-access-matrix__access-col">Correct stock</th>
              </tr>
            </thead>
            <tbody>
              {matrixScreens.map((screen) => {
                const allowed = isMobileScreenAccessAllowed(grant, screen.id);
                const canTogglePrint = CATALOG_LABEL_PRINT_PAGE_IDS.includes(screen.id);
                const printAllowed = isCatalogPageLabelPrintAllowed(grant, screen.id, '');
                const isStorerooms = screen.id === 'warehouse_storerooms';
                const receiveAllowed = isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storerooms', '');
                const correctAllowed = isCatalogLocationStockCorrectAllowed(grant, 'warehouse_storerooms', '');
                return (
                  <tr key={screen.id}>
                    <td className="mobile-access-matrix__screen-col" title={screen.description}>
                      {screen.label}
                    </td>
                    <td className="mobile-access-matrix__access-col">
                      <select
                        className="mobile-access-yesno"
                        value={allowed ? 'yes' : 'no'}
                        onChange={(e) => setScreenAccess(screen.id, e.target.value === 'yes')}
                        aria-label={`${screen.label} access`}
                      >
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </td>
                    <td className="mobile-access-matrix__access-col">
                      {canTogglePrint ? (
                        <select
                          className="mobile-access-yesno"
                          value={printAllowed ? 'yes' : 'no'}
                          onChange={(e) => setPageLabelPrint(screen.id, e.target.value === 'yes')}
                          aria-label={`${screen.label} print Zebra labels`}
                        >
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      ) : (
                        <span style={{ color: 'var(--br-subtle, #64748b)' }}>—</span>
                      )}
                    </td>
                    <td className="mobile-access-matrix__access-col">
                      {isStorerooms ? (
                        <select
                          className="mobile-access-yesno"
                          value={receiveAllowed ? 'yes' : 'no'}
                          onChange={(e) => setStoreroomStockFlag('location_stock_increase', e.target.value === 'yes')}
                          aria-label={`${screen.label} receive stock`}
                        >
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      ) : (
                        <span style={{ color: 'var(--br-subtle, #64748b)' }}>—</span>
                      )}
                    </td>
                    <td className="mobile-access-matrix__access-col">
                      {isStorerooms ? (
                        <select
                          className="mobile-access-yesno"
                          value={correctAllowed ? 'yes' : 'no'}
                          onChange={(e) => setStoreroomStockFlag('location_stock_correct', e.target.value === 'yes')}
                          aria-label={`${screen.label} correct stock`}
                        >
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                        </select>
                      ) : (
                        <span style={{ color: 'var(--br-subtle, #64748b)' }}>—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {toast ? (
        <div className="stock-periods-toast" role="status" aria-live="polite">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
