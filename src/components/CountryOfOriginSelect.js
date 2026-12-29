import React, { useMemo, useState } from 'react';
import {
  countryFlagEmoji,
  countryOfOriginName,
  filterCountries,
  formatCountryOfOriginDisplay,
  normalizeCountryOfOrigin,
} from '../utils/countryOfOrigin';

export default function CountryOfOriginSelect({
  id,
  value,
  onChange,
  compact = false,
  placeholder = 'Country of origin',
  error = '',
}) {
  const code = normalizeCountryOfOrigin(value);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const options = useMemo(() => filterCountries(query), [query]);
  const label = code ? formatCountryOfOriginDisplay(code) : '';

  return (
    <div className={`country-origin-select${compact ? ' country-origin-select--compact' : ''}`}>
      <input
        id={id}
        className="kitwe-form-control country-origin-select__input"
        value={open ? query : (label || '')}
        placeholder={placeholder}
        autoComplete="off"
        onFocus={() => {
          setQuery('');
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onBlur={() => {
          setTimeout(() => setOpen(false), 120);
        }}
      />
      {code && !open ? (
        <button
          type="button"
          className="country-origin-select__clear"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onChange('')}
          aria-label="Clear country of origin"
        >
          ×
        </button>
      ) : null}
      {open ? (
        <div className="country-origin-select__menu" role="listbox">
          {options.slice(0, 80).map((row) => (
            <button
              key={row.code}
              type="button"
              className="country-origin-select__option"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange(row.code);
                setOpen(false);
                setQuery('');
              }}
            >
              <span>{countryFlagEmoji(row.code) || row.code}</span>
              <span>{row.name}</span>
              <span className="country-origin-select__code">{row.code}</span>
            </button>
          ))}
          {!options.length ? (
            <div className="country-origin-select__empty">No matching country</div>
          ) : null}
        </div>
      ) : null}
      {code && !countryFlagEmoji(code) ? (
        <span className="warehouse-field-hint">{countryOfOriginName(code)}</span>
      ) : null}
      {error ? <span className="warehouse-field-hint country-origin-select__error">{error}</span> : null}
    </div>
  );
}
