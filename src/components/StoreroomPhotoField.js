import React, { useRef, useState } from 'react';
import { fileToSquareCatalogImage } from '../utils/squareCatalogImage';

export default function StoreroomPhotoField({
  previewUrl,
  onFile,
  label = 'Photo',
  disabled = false,
}) {
  const inputRef = useRef(null);
  const [dragOn, setDragOn] = useState(false);

  const takeFile = async (file) => {
    if (!file || disabled) return;
    const square = await fileToSquareCatalogImage(file, undefined, { fit: 'contain' });
    const url = URL.createObjectURL(square);
    onFile?.(square, url);
  };

  return (
    <div
      className={`storeroom-photo-field${dragOn ? ' is-drag' : ''}`}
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
        onClick={() => inputRef.current?.click()}
        disabled={disabled}
      >
        {previewUrl ? <img src={previewUrl} alt="" /> : <span>{label}</span>}
      </button>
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
    </div>
  );
}
