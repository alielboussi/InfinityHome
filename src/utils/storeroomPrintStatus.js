export function labelErrorText(value, fallback = 'No confirmation received.') {
  if (typeof value === 'string') {
    const message = value.trim();
    return message && !message.includes('[object Object]') ? message : fallback;
  }
  if (!value || typeof value !== 'object') return fallback;
  for (const key of ['message', 'error', 'detail', 'details', 'code']) {
    if (value[key] && value[key] !== value) {
      const message = labelErrorText(value[key], '');
      if (message) return message;
    }
  }
  return fallback;
}

// One request per SKU. Keep the copy count in a single printer job.
export async function dispatchStoreroomRows(rows, send, onProgress) {
  const results = rows.map(row => ({ ...row, status: 'unsent' }));
  for (const [index, row] of rows.entries()) {
    let result;
    try {
      const response = await send(row);
      const item = response?.results?.[0];
      if (response?.results?.length !== 1 || item?.assembly_id !== row.assembly_id
          || !['sent', 'queued', 'failed', 'unknown'].includes(item?.status)) {
        throw new Error(labelErrorText(response?.error));
      }
      result = { ...row, status: item.status, job_id: item.job_id,
        error: item.error ? labelErrorText(item.error) : '' };
    } catch (err) {
      result = { ...row, status: 'unknown', error: labelErrorText(err) };
    }
    results[index] = result;
    onProgress(results.slice());
    if (result.status === 'unknown') break;
  }
  return results;
}
