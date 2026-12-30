import React, { useRef, useState } from 'react';
import { fileToSquareCatalogImage } from '../utils/squareCatalogImage';

export default function StoreroomPhotoField({
  previewUrl,
  onFile,
  label = 'Photo',
  disabled = false,
  size = 'compact',
}) {
  const inputRef = useRef(null);
  const [dragOn, setDragOn] = useState(false);
  const [enlarge, setEnlarge] = useState(false);

  const takeFile = async (file) => {
    if (!file || disabled) return;
    const square = await fileToSquareCatalogImage(file, undefined, { fit: 'contain', preserveCanvas: true });
    const url = URL.createObjectURL(square);
    onFile?.(square, url);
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
      <div className="storeroom-photo-field__actions">
        <button
          type="button"
          className="kitwe-btn-secondary"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
        >
          {previewUrl ? 'Replace image' : 'Choose image'}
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
          onClick={() => setEnlarge(false)}
          onKeyDown={(e) => { if (e.key === 'Escape') setEnlarge(false); }}
        >
          <img src={previewUrl} alt="" />
        </div>
      ) : null}
    </div>
  );
}
