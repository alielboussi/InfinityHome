/** Packet carton L×W×H (cm) from columns or metadata. */

function numOrNull(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function coercePacketMetadata(meta) {
  if (!meta) return {};
  if (typeof meta === 'string') {
    try {
      const parsed = JSON.parse(meta);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  if (typeof meta === 'object' && !Array.isArray(meta)) return { ...meta };
  return {};
}

export function readPacketDimensions(packet) {
  const meta = coercePacketMetadata(packet?.metadata);
  return {
    dim_length: numOrNull(packet?.dim_length ?? meta.dim_length),
    dim_width: numOrNull(packet?.dim_width ?? meta.dim_width),
    dim_height: numOrNull(packet?.dim_height ?? meta.dim_height),
  };
}

export function flattenPacketDimensions(packet) {
  if (!packet || typeof packet !== 'object') return packet;
  return { ...packet, ...readPacketDimensions(packet) };
}

export function dimsHostFromQuoteLine(line) {
  const meta = coercePacketMetadata(line?.metadata);
  return {
    dim_length: numOrNull(
      line?.dim_length ?? line?.dim_l_cm ?? meta.dim_length ?? meta.dim_l_cm,
    ),
    dim_width: numOrNull(
      line?.dim_width ?? line?.dim_w_cm ?? meta.dim_width ?? meta.dim_w_cm,
    ),
    dim_height: numOrNull(
      line?.dim_height ?? line?.dim_h_cm ?? meta.dim_height ?? meta.dim_h_cm,
    ),
  };
}

export function firstLinkedPacketWithDims(pktList) {
  for (const packet of pktList || []) {
    const flat = flattenPacketDimensions(packet);
    const d = readPacketDimensions(flat);
    if (d.dim_length != null && d.dim_width != null && d.dim_height != null) return flat;
  }
  return pktList?.[0] ? flattenPacketDimensions(pktList[0]) : null;
}

export function packetDimPatchFromBody(body, existing = {}) {
  const dim_length = numOrNull(body?.dim_length ?? body?.dimLength);
  const dim_width = numOrNull(body?.dim_width ?? body?.dimWidth);
  const dim_height = numOrNull(body?.dim_height ?? body?.dimHeight);
  const metadata = {
    ...coercePacketMetadata(existing.metadata),
    dim_length,
    dim_width,
    dim_height,
  };
  const patch = { metadata };
  if (Object.prototype.hasOwnProperty.call(existing, 'dim_length')) {
    patch.dim_length = dim_length;
    patch.dim_width = dim_width;
    patch.dim_height = dim_height;
  }
  return { patch, dim_length, dim_width, dim_height };
}
