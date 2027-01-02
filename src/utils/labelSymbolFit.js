/** Shared Code 128 / QR fit attempts for designer and native print (203 dpi → 8 dpmm). */

export const LABEL_NATIVE_DPMM = 8;

export function mmToDots(mm, dpmm = LABEL_NATIVE_DPMM) {
  return Math.round(Number(mm) * Number(dpmm));
}

export function dotsToMm(dots, dpmm = LABEL_NATIVE_DPMM) {
  return Number(dots) / Number(dpmm);
}

export function code128FitAttempts(maxWidthDots, maxHeightDots) {
  const attempts = [];
  for (let scale = 4; scale >= 1; scale -= 1) {
    for (const pad of [10, 6, 4, 2]) {
      attempts.push({
        scale,
        height: Math.max(4, Math.min(11, Math.floor(maxHeightDots / Math.max(1, scale)))),
        paddingwidth: pad,
        paddingheight: 0,
      });
    }
  }
  return attempts;
}

export function qrFitAttempts() {
  const attempts = [];
  for (let scale = 6; scale >= 2; scale -= 1) {
    attempts.push({
      scale,
      eclevel: 'M',
      paddingwidth: 4,
      paddingheight: 4,
    });
  }
  return attempts;
}
