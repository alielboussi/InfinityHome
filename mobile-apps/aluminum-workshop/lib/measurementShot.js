import { sectionTotalM2 } from './aluminumMeasurementCalc';

export function annotationByKind(annotations, kind) {
  return (annotations || []).find((a) => String(a.kind || '').toLowerCase() === kind) || null;
}

export function shotAreaM2(shot) {
  const anns = shot?.annotations || [];
  const width = annotationByKind(anns, 'width');
  const height = annotationByKind(anns, 'height');
  if (!width || !height) return 0;
  try {
    return sectionTotalM2({
      width: width.originalValue,
      widthUnit: width.originalUnit || 'cm',
      height: height.originalValue,
      heightUnit: height.originalUnit || 'cm',
      quantity: Math.max(1, Number(shot.quantity) || 1),
    }).sectionTotalM2;
  } catch {
    return 0;
  }
}

export function shotsToSections(shots) {
  return (shots || []).map((shot, idx) => {
    const anns = shot.annotations || [];
    const width = annotationByKind(anns, 'width');
    const height = annotationByKind(anns, 'height');
    const area = shotAreaM2(shot);
    return {
      id: shot.id || `sec-${idx}`,
      label: `Photo ${idx + 1}`,
      image_id: shot.id,
      width: width?.originalValue,
      width_unit: width?.originalUnit || 'cm',
      height: height?.originalValue,
      height_unit: height?.originalUnit || 'cm',
      quantity: Math.max(1, Number(shot.quantity) || 1),
      section_total_m2: area,
      net_area_m2: area,
    };
  }).filter((row) => Number(row.section_total_m2) > 0);
}
