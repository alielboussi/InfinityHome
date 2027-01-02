import React, { useCallback, useState } from 'react';
import LabelPrintAssignmentsPanel from './components/LabelPrintAssignmentsPanel';
import './warehouse-label-settings.css';

export default function WarehouseLabelSettingsPage() {
  const [notice, setNotice] = useState(null);
  const success = useCallback(message => setNotice({ message }), []);
  const failure = useCallback(message => setNotice({ message, failed: true }), []);
  return (
    <main className="warehouse-label-settings">
      <h1>Label settings</h1>
      <p className="wls-lead">Warehouse printer · 80 × 68 mm · 3 mm gap</p>
      {notice && <p className="wls-card" role={notice.failed ? 'alert' : 'status'}>{notice.message}</p>}
      <LabelPrintAssignmentsPanel onNotice={success} onError={failure} />
    </main>
  );
}
