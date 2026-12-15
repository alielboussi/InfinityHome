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
  return /^ok$/i.test(String(text || '').trim());
}

export function assertProductionCompletionConfirmText(body, { optional = false } = {}) {
  const text = readCompletionConfirmText(body);
  if (!text && optional) return '';
  if (!isValidCompletionConfirmText(text)) {
    throw new Error('Type OK to confirm this completion.');
  }
  return text;
}