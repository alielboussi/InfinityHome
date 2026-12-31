import React, { useRef, useState } from 'react';
import { fileToSquareCatalogImage } from '../utils/squareCatalogImage';

export default function StoreroomPhotoField({
  previewUrl,
  currentPhoto,
  onProcessing,
  onError,
  onFile,
  label = 'Photo',
  disabled = false,
  size = 'compact',
}) {
  const inputRef = useRef(null);
  const [dragOn, setDragOn] = useState(false);
  const [enlarge, setEnlarge] = useState(false);
  const [zoom, setZoom] = useState(1);

  const takeFile = async (file) => {
    if (!file || disabled) return;
    onProcessing?.(true);
    try {
      const square = await fileToSquareCatalogImage(file, undefined, { fit: 'contain', preserveCanvas: true });
      const url = URL.createObjectURL(square);
      onFile?.(square, url);
    } catch (err) {
      onError?.(err?.message || 'Could not prepare this image.');
    } finally {
      onProcessing?.(false);
    }
  };

  const hero = size === 'hero';

  return (
    <div
      className={`storeroom-photo-field${hero ? ' storeroom-photo-field--hero' : ''}${dragOn ? ' is-drag' : ''}`}
      onDragOver={(e) => { e.preventDefault(); setDragOn(true); }}
      onDragLeave={() => setDragOn(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOn(false);
        takeFile(e.dataTransfer?.files?.[0]).catch(() => {});
      }}
    >
      {!previewUrl && currentPhoto ? currentPhoto : (
      <button
        type="button"
        className="storeroom-photo-field__thumb"
        onClick={() => (previewUrl ? setEnlarge(true) : inputRef.current?.click())}
        disabled={disabled}
        aria-label={previewUrl ? 'Enlarge photo' : label}
      >
        {previewUrl ? <img src={previewUrl} alt="" /> : (
          <span>
            <span aria-hidden>▦</span>
            <br />
            {label}
          </span>
        )}
      </button>
      )}
      <div className="storeroom-photo-field__actions">
        <button
          type="button"
          className="kitwe-btn-secondary"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          {previewUrl || currentPhoto ? 'Replace image' : 'Choose image'}
        </button>
        {previewUrl ? (
          <button type="button" className="kitwe-btn-secondary" onClick={() => setEnlarge(true)}>
            Enlarge
          </button>
        ) : null}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          takeFile(file).catch(() => {});
        }}
      />
      {enlarge && previewUrl ? (
        <div
          className="storeroom-lightbox"
          role="dialog"
          tabIndex={-1}
          onClick={() => { setEnlarge(false); setZoom(1); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { setEnlarge(false); setZoom(1); } }}
        >
          <div className="storeroom-lightbox__tools" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="kitwe-btn-secondary" onClick={() => setZoom((z) => Math.min(4, z + 0.25))}>Zoom in</button>
            <button type="button" className="kitwe-btn-secondary" onClick={() => setZoom((z) => Math.max(1, z - 0.25))}>Zoom out</button>
            <button type="button" className="kitwe-btn-secondary" onClick={() => { setEnlarge(false); setZoom(1); }}>Close</button>
          </div>
          <img
            src={previewUrl}
            alt=""
            style={{ transform: `scale(${zoom})`, transformOrigin: 'center center', background: '#ffffff' }}
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      ) : null}
    </div>
  );
}
