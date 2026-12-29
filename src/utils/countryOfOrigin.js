/** ISO 3166-1 alpha-2 countries (offline). Codes are stored uppercase. */
export const ISO_3166_1_ALPHA2_COUNTRIES = Object.freeze([
  ['AF', 'Afghanistan'], ['AX', 'Åland Islands'], ['AL', 'Albania'], ['DZ', 'Algeria'],
  ['AS', 'American Samoa'], ['AD', 'Andorra'], ['AO', 'Angola'], ['AI', 'Anguilla'],
  ['AQ', 'Antarctica'], ['AG', 'Antigua and Barbuda'], ['AR', 'Argentina'], ['AM', 'Armenia'],
  ['AW', 'Aruba'], ['AU', 'Australia'], ['AT', 'Austria'], ['AZ', 'Azerbaijan'],
  ['BS', 'Bahamas'], ['BH', 'Bahrain'], ['BD', 'Bangladesh'], ['BB', 'Barbados'],
  ['BY', 'Belarus'], ['BE', 'Belgium'], ['BZ', 'Belize'], ['BJ', 'Benin'],
  ['BM', 'Bermuda'], ['BT', 'Bhutan'], ['BO', 'Bolivia'], ['BQ', 'Bonaire, Sint Eustatius and Saba'],
  ['BA', 'Bosnia and Herzegovina'], ['BW', 'Botswana'], ['BV', 'Bouvet Island'], ['BR', 'Brazil'],
  ['IO', 'British Indian Ocean Territory'], ['BN', 'Brunei Darussalam'], ['BG', 'Bulgaria'],
  ['BF', 'Burkina Faso'], ['BI', 'Burundi'], ['CV', 'Cabo Verde'], ['KH', 'Cambodia'],
  ['CM', 'Cameroon'], ['CA', 'Canada'], ['KY', 'Cayman Islands'], ['CF', 'Central African Republic'],
  ['TD', 'Chad'], ['CL', 'Chile'], ['CN', 'China'], ['CX', 'Christmas Island'],
  ['CC', 'Cocos (Keeling) Islands'], ['CO', 'Colombia'], ['KM', 'Comoros'], ['CG', 'Congo'],
  ['CD', 'Congo, Democratic Republic of the'], ['CK', 'Cook Islands'], ['CR', 'Costa Rica'],
  ['CI', "Côte d'Ivoire"], ['HR', 'Croatia'], ['CU', 'Cuba'], ['CW', 'Curaçao'],
  ['CY', 'Cyprus'], ['CZ', 'Czechia'], ['DK', 'Denmark'], ['DJ', 'Djibouti'],
  ['DM', 'Dominica'], ['DO', 'Dominican Republic'], ['EC', 'Ecuador'], ['EG', 'Egypt'],
  ['SV', 'El Salvador'], ['GQ', 'Equatorial Guinea'], ['ER', 'Eritrea'], ['EE', 'Estonia'],
  ['SZ', 'Eswatini'], ['ET', 'Ethiopia'], ['FK', 'Falkland Islands'], ['FO', 'Faroe Islands'],
  ['FJ', 'Fiji'], ['FI', 'Finland'], ['FR', 'France'], ['GF', 'French Guiana'],
  ['PF', 'French Polynesia'], ['TF', 'French Southern Territories'], ['GA', 'Gabon'],
  ['GM', 'Gambia'], ['GE', 'Georgia'], ['DE', 'Germany'], ['GH', 'Ghana'],
  ['GI', 'Gibraltar'], ['GR', 'Greece'], ['GL', 'Greenland'], ['GD', 'Grenada'],
  ['GP', 'Guadeloupe'], ['GU', 'Guam'], ['GT', 'Guatemala'], ['GG', 'Guernsey'],
  ['GN', 'Guinea'], ['GW', 'Guinea-Bissau'], ['GY', 'Guyana'], ['HT', 'Haiti'],
  ['HM', 'Heard Island and McDonald Islands'], ['VA', 'Holy See'], ['HN', 'Honduras'],
  ['HK', 'Hong Kong'], ['HU', 'Hungary'], ['IS', 'Iceland'], ['IN', 'India'],
  ['ID', 'Indonesia'], ['IR', 'Iran'], ['IQ', 'Iraq'], ['IE', 'Ireland'],
  ['IM', 'Isle of Man'], ['IL', 'Israel'], ['IT', 'Italy'], ['JM', 'Jamaica'],
  ['JP', 'Japan'], ['JE', 'Jersey'], ['JO', 'Jordan'], ['KZ', 'Kazakhstan'],
  ['KE', 'Kenya'], ['KI', 'Kiribati'], ['KP', 'Korea, Democratic People\'s Republic of'],
  ['KR', 'Korea, Republic of'], ['KW', 'Kuwait'], ['KG', 'Kyrgyzstan'], ['LA', 'Lao People\'s Democratic Republic'],
  ['LV', 'Latvia'], ['LB', 'Lebanon'], ['LS', 'Lesotho'], ['LR', 'Liberia'],
  ['LY', 'Libya'], ['LI', 'Liechtenstein'], ['LT', 'Lithuania'], ['LU', 'Luxembourg'],
  ['MO', 'Macao'], ['MG', 'Madagascar'], ['MW', 'Malawi'], ['MY', 'Malaysia'],
  ['MV', 'Maldives'], ['ML', 'Mali'], ['MT', 'Malta'], ['MH', 'Marshall Islands'],
  ['MQ', 'Martinique'], ['MR', 'Mauritania'], ['MU', 'Mauritius'], ['YT', 'Mayotte'],
  ['MX', 'Mexico'], ['FM', 'Micronesia'], ['MD', 'Moldova'], ['MC', 'Monaco'],
  ['MN', 'Mongolia'], ['ME', 'Montenegro'], ['MS', 'Montserrat'], ['MA', 'Morocco'],
  ['MZ', 'Mozambique'], ['MM', 'Myanmar'], ['NA', 'Namibia'], ['NR', 'Nauru'],
  ['NP', 'Nepal'], ['NL', 'Netherlands'], ['NC', 'New Caledonia'], ['NZ', 'New Zealand'],
  ['NI', 'Nicaragua'], ['NE', 'Niger'], ['NG', 'Nigeria'], ['NU', 'Niue'],
  ['NF', 'Norfolk Island'], ['MK', 'North Macedonia'], ['MP', 'Northern Mariana Islands'],
  ['NO', 'Norway'], ['OM', 'Oman'], ['PK', 'Pakistan'], ['PW', 'Palau'],
  ['PS', 'Palestine, State of'], ['PA', 'Panama'], ['PG', 'Papua New Guinea'], ['PY', 'Paraguay'],
  ['PE', 'Peru'], ['PH', 'Philippines'], ['PN', 'Pitcairn'], ['PL', 'Poland'],
  ['PT', 'Portugal'], ['PR', 'Puerto Rico'], ['QA', 'Qatar'], ['RE', 'Réunion'],
  ['RO', 'Romania'], ['RU', 'Russian Federation'], ['RW', 'Rwanda'], ['BL', 'Saint Barthélemy'],
  ['SH', 'Saint Helena, Ascension and Tristan da Cunha'], ['KN', 'Saint Kitts and Nevis'],
  ['LC', 'Saint Lucia'], ['MF', 'Saint Martin'], ['PM', 'Saint Pierre and Miquelon'],
  ['VC', 'Saint Vincent and the Grenadines'], ['WS', 'Samoa'], ['SM', 'San Marino'],
  ['ST', 'Sao Tome and Principe'], ['SA', 'Saudi Arabia'], ['SN', 'Senegal'], ['RS', 'Serbia'],
  ['SC', 'Seychelles'], ['SL', 'Sierra Leone'], ['SG', 'Singapore'], ['SX', 'Sint Maarten'],
  ['SK', 'Slovakia'], ['SI', 'Slovenia'], ['SB', 'Solomon Islands'], ['SO', 'Somalia'],
  ['ZA', 'South Africa'], ['GS', 'South Georgia and the South Sandwich Islands'], ['SS', 'South Sudan'],
  ['ES', 'Spain'], ['LK', 'Sri Lanka'], ['SD', 'Sudan'], ['SR', 'Suriname'],
  ['SJ', 'Svalbard and Jan Mayen'], ['SE', 'Sweden'], ['CH', 'Switzerland'], ['SY', 'Syrian Arab Republic'],
  ['TW', 'Taiwan'], ['TJ', 'Tajikistan'], ['TZ', 'Tanzania'], ['TH', 'Thailand'],
  ['TL', 'Timor-Leste'], ['TG', 'Togo'], ['TK', 'Tokelau'], ['TO', 'Tonga'],
  ['TT', 'Trinidad and Tobago'], ['TN', 'Tunisia'], ['TR', 'Türkiye'], ['TM', 'Turkmenistan'],
  ['TC', 'Turks and Caicos Islands'], ['TV', 'Tuvalu'], ['UG', 'Uganda'], ['UA', 'Ukraine'],
  ['AE', 'United Arab Emirates'], ['GB', 'United Kingdom'], ['US', 'United States of America'],
  ['UM', 'United States Minor Outlying Islands'], ['UY', 'Uruguay'], ['UZ', 'Uzbekistan'],
  ['VU', 'Vanuatu'], ['VE', 'Venezuela'], ['VN', 'Viet Nam'], ['VG', 'Virgin Islands (British)'],
  ['VI', 'Virgin Islands (U.S.)'], ['WF', 'Wallis and Futuna'], ['EH', 'Western Sahara'],
  ['YE', 'Yemen'], ['ZM', 'Zambia'], ['ZW', 'Zimbabwe'],
].map(([code, name]) => Object.freeze({ code, name })));

const BY_CODE = new Map(ISO_3166_1_ALPHA2_COUNTRIES.map((row) => [row.code, row]));

export function normalizeCountryOfOrigin(value) {
  if (value == null) return '';
  const code = String(value).trim().toUpperCase();
  if (!code) return '';
  return BY_CODE.has(code) ? code : '';
}

export function assertCountryOfOrigin(value) {
  if (value == null || String(value).trim() === '') return '';
  const code = normalizeCountryOfOrigin(value);
  if (!code) {
    throw new Error('Country of origin must be a valid ISO 3166-1 alpha-2 code.');
  }
  return code;
}

export function countryOfOriginFromPayload(payload) {
  if (!payload || typeof payload !== 'object') return { present: false, value: undefined };
  if (Object.prototype.hasOwnProperty.call(payload, 'country_of_origin')) {
    return { present: true, value: payload.country_of_origin };
  }
  const meta = payload.metadata;
  if (meta && typeof meta === 'object' && Object.prototype.hasOwnProperty.call(meta, 'country_of_origin')) {
    return { present: true, value: meta.country_of_origin };
  }
  return { present: false, value: undefined };
}

export function applyCountryOfOriginToMetadata(meta, payload) {
  const next = meta && typeof meta === 'object' ? { ...meta } : {};
  const { present, value } = countryOfOriginFromPayload(payload);
  if (!present) return next;
  if (value == null || String(value).trim() === '') {
    delete next.country_of_origin;
    return next;
  }
  next.country_of_origin = assertCountryOfOrigin(value);
  return next;
}

export function readCountryOfOrigin(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  return normalizeCountryOfOrigin(meta.country_of_origin || row?.country_of_origin);
}

export function countryFlagEmoji(code) {
  const cc = normalizeCountryOfOrigin(code);
  if (!cc) return '';
  const A = 0x1F1E6;
  return String.fromCodePoint(
    A + cc.charCodeAt(0) - 65,
    A + cc.charCodeAt(1) - 65,
  );
}

export function countryOfOriginName(code) {
  const cc = normalizeCountryOfOrigin(code);
  return cc ? (BY_CODE.get(cc)?.name || cc) : '';
}

export function formatCountryOfOriginDisplay(code) {
  const cc = normalizeCountryOfOrigin(code);
  if (!cc) return '';
  const flag = countryFlagEmoji(cc);
  const name = countryOfOriginName(cc);
  return flag ? `${flag} ${name}` : name;
}

export function filterCountries(query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return ISO_3166_1_ALPHA2_COUNTRIES;
  return ISO_3166_1_ALPHA2_COUNTRIES.filter((row) => (
    row.code.toLowerCase().includes(q) || row.name.toLowerCase().includes(q)
  ));
}

export const COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE = 'Country of origin is required for new products.';

export function listCountryPayloadItems(payload) {
  const variants = Array.isArray(payload?.variants) ? payload.variants : [];
  return variants.length ? variants : (payload ? [payload] : []);
}

export function assertAllSubmittedCountriesValid(payload) {
  listCountryPayloadItems(payload).forEach((item) => {
    const { present, value } = countryOfOriginFromPayload(item);
    if (present) assertCountryOfOrigin(value);
  });
}

export function isInteractiveNewCreationRequest(payload) {
  return payload?.require_country_of_origin === true;
}

export function assertNewCreationCountriesRequired(payload, { existingSimple = false } = {}) {
  if (!isInteractiveNewCreationRequest(payload)) return;
  const variants = Array.isArray(payload?.variants) ? payload.variants : [];
  if (variants.length) {
    variants.forEach((variant) => {
      if (String(variant?.id || '').trim()) return;
      const { present, value } = countryOfOriginFromPayload(variant);
      if (!normalizeCountryOfOrigin(present ? value : '')) {
        throw new Error(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
      }
    });
    return;
  }
  if (existingSimple || String(payload?.id || payload?.assembly_id || '').trim()) return;
  const { present, value } = countryOfOriginFromPayload(payload);
  if (!normalizeCountryOfOrigin(present ? value : '')) {
    throw new Error(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
  }
}

/** Default-country inheritance: only empty, non-manual drafts. */
export function inheritDefaultCountryOfOrigin(drafts, defaultCode) {
  const code = defaultCode || '';
  return (Array.isArray(drafts) ? drafts : []).map((row) => (
    row && row.countryManual === true
      ? row
      : { ...row, country_of_origin: code }
  ));
}

export function interactiveCreateDraftReset() {
  return {
    defaultCountryOfOrigin: '',
    countryOfOrigin: '',
    createOperationId: '',
    createWithVariants: false,
  };
}
