import { jsPDF } from 'jspdf';
import {
  STOREROOM_LABEL_FACE_WIDTH_MM,
  STOREROOM_LABEL_FACE_HEIGHT_MM,
} from './storeroomLabelV2';

export function buildStoreroomLabelPdfFromPreviews(labels = []) {
  const pages = [];
  (labels || []).forEach((row) => {
    const b64 = String(row.png_base64 || row.pngBase64 || '').trim();
    if (!b64) return;
    const copies = Math.max(1, Math.floor(Number(row.copies) || 1));
    for (let i = 0; i < copies; i += 1) pages.push(b64);
  });
  if (!pages.length) throw new Error('Label preview image is missing.');
  const doc = new jsPDF({
    unit: 'mm',
    format: [STOREROOM_LABEL_FACE_WIDTH_MM, STOREROOM_LABEL_FACE_HEIGHT_MM],
    orientation: 'landscape',
  });
  doc.setProperties({ title: 'Storeroom label' });
  pages.forEach((b64, i) => {
    if (i > 0) {
      doc.addPage(
        [STOREROOM_LABEL_FACE_WIDTH_MM, STOREROOM_LABEL_FACE_HEIGHT_MM],
        'landscape',
      );
    }
    doc.addImage(
      `data:image/png;base64,${b64}`,
      'PNG',
      0,
      0,
      STOREROOM_LABEL_FACE_WIDTH_MM,
      STOREROOM_LABEL_FACE_HEIGHT_MM,
    );
  });
  return doc.output('blob');
}

export function downloadStoreroomLabelPdf(labels, filename = 'storeroom-labels.pdf') {
  const blob = buildStoreroomLabelPdfFromPreviews(labels);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  return blob;
}
