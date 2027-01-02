import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  removeWarehouseAssemblyImage,
  uploadWarehouseAssemblyImage,
} from '../services/warehouseCatalog';
import { extractStorageObjectPath, rewriteLegacyStorageUrl } from '../utils/storageImageUrl';
import { fileToSquareCatalogImage } from '../utils/squareCatalogImage';

const ZOOM_MAX_PX = 512;

function clampZoomPosition(rect, displayPx) {
  const margin = 12;
  const maxSize = Math.min(
    displayPx,
    window.innerWidth - margin * 2,
    window.innerHeight - margin * 2,
  );
  let left = rect.right + margin;
  let top = rect.top + rect.height / 2 - maxSize / 2;
  if (left + maxSize > window.innerWidth - margin) {
    left = rect.left - margin - maxSize;
  }
  if (left < margin) {
    left = Math.max(margin, (window.innerWidth - maxSize) / 2);
  }
  top = Math.max(margin, Math.min(top, window.innerHeight - maxSize - margin));
  return { left, top, size: maxSize };
}

export default function WarehouseAssemblyThumbnail({
  assembly,
  canEdit,
  onUpdated,
  onError,
  /** CSS length for square thumb, e.g. `40mm` */
  thumbSize,
  protectedPhoto = false,
  groupPhoto = false,
}) {
  const inputRef = useRef(null);
  const wrapRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(null);
  const rawUrl = assembly?.image_url ? String(assembly.image_url).trim() : '';
  const source = rawUrl
    ? rewriteLegacyStorageUrl(rawUrl, { bucket: 'productimages' })
    : '';

  const [photo, setPhoto] = useState(null);
  const [failed, setFailed] = useState('');
  const objectPath = protectedPhoto && source && !/^(blob:|data:)/i.test(source)
    ? extractStorageObjectPath(source, 'productimages') : '';
  const photoId = String(assembly?.id || '');
  const unavailable = Boolean(protectedPhoto && source && failed === source);
  const [retry, setRetry] = useState(0);
  const displayUrl = objectPath ? (photo?.source === source ? photo.url : '') : source;

  useEffect(() => {
    setZoom(null);
    setFailed('');
    setPhoto(null);
    if (!objectPath) return undefined;
    let disposed = false;
    let localUrl;
    let fallback;
    let finished = false;
    const deadline = setTimeout(() => {
      finished = true;
      if (!disposed) setFailed(source);
    }, 15000);
    const finish = (url) => {
      if (disposed || finished) return;
      finished = true;
      clearTimeout(deadline);
      clearTimeout(fallback);
      if (url) setPhoto({ source, url });
      else setFailed(source);
    };
    let remaining = photoId ? 2 : 1;
    const miss = () => {
      remaining -= 1;
      if (!remaining) finish('');
    };
    const storageRead = async () => {
      const [{ getBlob, getDownloadURL, ref }, { firebaseStorage }] = await Promise.all([
        import('firebase/storage'), import('../firebase.js'),
      ]);
      if (disposed || finished) return;
      const object = ref(firebaseStorage, 'productimages/' + objectPath);
      try {
        const blob = await getBlob(object);
        if (disposed || finished) return;
        localUrl = URL.createObjectURL(blob);
        finish(localUrl);
      } catch {
        if (disposed || finished) return;
        finish(await getDownloadURL(object));
      }
    };
    let started = false;
    const tryStorage = () => {
      if (started || finished || disposed) return;
      started = true;
      storageRead().catch(miss);
    };
    if (photoId) {
      // Let a slow portal request and the original signed-in Storage read compete.
      fallback = setTimeout(tryStorage, 1500);
      import('../services/carpentryCatalogApi').then(({ postCarpentryCatalog }) => {
        if (disposed || finished) return null;
        return postCarpentryCatalog({
          op: 'read-storeroom-photo',
          ...(groupPhoto ? { group_id: photoId } : { assembly_id: photoId }),
        });
      }).then((result) => {
        if (!result?.image_base64) throw new Error('No preview available');
        finish('data:image/jpeg;base64,' + result.image_base64);
      }).catch(() => {
        miss();
        tryStorage();
      });
    } else {
      tryStorage();
    }
    return () => {
      disposed = true;
      clearTimeout(fallback);
      clearTimeout(deadline);
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [objectPath, source, photoId, groupPhoto, retry]);

  const openPicker = () => {
    if (!canEdit || busy) return;
    inputRef.current?.click();
  };

  const onRemovePhoto = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (!canEdit || busy || !assembly?.id || !displayUrl) return;
    if (!window.confirm('Remove this product photo?')) return;
    setBusy(true);
    try {
      await removeWarehouseAssemblyImage(assembly.id);
      onUpdated?.(assembly.id, '');
    } catch (err) {
      onError?.(err?.message || 'Failed to remove image');
    } finally {
      setBusy(false);
    }
  };

  const onFileChange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !assembly?.id) return;
    setBusy(true);
    try {
      const squareFile = await fileToSquareCatalogImage(file, undefined, { fit: 'contain' });
      const url = await uploadWarehouseAssemblyImage(assembly.id, squareFile);
      onUpdated?.(assembly.id, url);
    } catch (err) {
      onError?.(err?.message || 'Failed to upload image');
    } finally {
      setBusy(false);
    }
  };

  const label = canEdit
    ? (displayUrl ? 'Change product photo' : 'Add product photo')
    : (displayUrl ? 'Product photo' : 'No photo');

  const showZoom = useCallback(() => {
    if (!displayUrl || !wrapRef.current) return;
    const rect = wrapRef.current.getBoundingClientRect();
    const displayPx = ZOOM_MAX_PX;
    setZoom({ ...clampZoomPosition(rect, displayPx), url: displayUrl, displayPx });
  }, [displayUrl]);

  const hideZoom = useCallback(() => {
    setZoom(null);
  }, []);

  // A read-only photo is content. Disabled button styling would dim it.
  const readOnlyPhoto = !canEdit && !unavailable && !busy && Boolean(displayUrl);
  const PhotoFrame = readOnlyPhoto ? 'span' : 'button';
  return (
    <>
      <div
        ref={wrapRef}
        className={`warehouse-assembly-thumb-wrap${displayUrl ? ' has-image' : ''}`}
        style={thumbSize
          ? {
            '--warehouse-assembly-thumb-size': thumbSize,
            width: thumbSize,
            minWidth: thumbSize,
            maxWidth: thumbSize,
          }
          : undefined}
        onMouseEnter={displayUrl ? showZoom : undefined}
        onMouseLeave={displayUrl ? hideZoom : undefined}
        onFocus={displayUrl ? showZoom : undefined}
        onBlur={displayUrl ? hideZoom : undefined}
      >
        <PhotoFrame
          type={readOnlyPhoto ? undefined : 'button'}
          role={readOnlyPhoto ? 'img' : undefined}
          tabIndex={readOnlyPhoto ? 0 : undefined}
          className={`warehouse-assembly-thumb${displayUrl ? ' has-image' : ''}${busy ? ' is-busy' : ''}`}
          onClick={readOnlyPhoto ? undefined : unavailable
            ? () => setRetry((value) => value + 1) : openPicker}
          disabled={readOnlyPhoto ? undefined : (!canEdit && !unavailable) || busy}
          aria-label={unavailable ? 'Retry photo' : label}
          title={unavailable ? 'Retry photo' : canEdit ? label : undefined}
        >
          {unavailable ? (
            <span className="sr-image-failed">Retry photo</span>
          ) : displayUrl ? (
            <img
              src={displayUrl}
              onError={protectedPhoto ? () => setFailed(source) : undefined}
              alt=""
              className="warehouse-assembly-thumb__img"
              style={{
                width: '100%',
                height: '100%',
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                objectPosition: 'center',
                padding: 0,
                margin: 0,
                background: '#ffffff',
                display: 'block',
              }}
            />
          ) : (
          <span className="warehouse-assembly-thumb__placeholder">
            <span className="warehouse-assembly-thumb__placeholder-icon" aria-hidden>▦</span>
            <span>{protectedPhoto && source ? 'Loading…' : canEdit ? 'Photo' : '—'}</span>
          </span>
        )}
          {busy ? <span className="warehouse-assembly-thumb__busy" aria-hidden>…</span> : null}
        </PhotoFrame>
        {canEdit && unavailable && (
          <button type="button" className="warehouse-assembly-thumb__remove" disabled={busy}
            onClick={openPicker}>Replace</button>
        )}
        {canEdit && displayUrl && !protectedPhoto ? (
          <button
            type="button"
            className="warehouse-assembly-thumb__remove"
            onClick={onRemovePhoto}
            disabled={busy}
          >
            Remove photo
          </button>
        ) : null}
      </div>
      {zoom && typeof document !== 'undefined'
        ? createPortal(
          <div
            className="warehouse-assembly-thumb-flyout"
            style={{
              position: 'fixed',
              left: zoom.left,
              top: zoom.top,
              width: zoom.displayPx,
              height: zoom.displayPx,
              zIndex: 10050,
            }}
            aria-hidden
          >
            <img
              src={zoom.url}
              alt=""
              className="warehouse-assembly-thumb-flyout__img"
              width={zoom.displayPx}
              height={zoom.displayPx}
              style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#ffffff' }}
            />
          </div>,
          document.body,
        )
        : null}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={onFileChange}
      />
    </>
  );
}
