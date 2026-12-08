/** Typed OK safeguard for production completions (PRODUCTION_WORKFLOW_REFACTOR). */

export function readCompletionConfirmText(body = {}) {
  return String(
    body.confirm_text
    || body.confirmText
    || body.confirm_ok
    || body.confirmOk
    || '',
  ).trim();
}

export function isValidCompletionConfirmText(text) {
  return String(text || '').trim() === 'OK';
}

export function assertProductionCompletionConfirmText(body) {
  const text = readCompletionConfirmText(body);
  if (!isValidCompletionConfirmText(text)) {
    throw new Error('Type OK to confirm this completion.');
  }
  return text;
}