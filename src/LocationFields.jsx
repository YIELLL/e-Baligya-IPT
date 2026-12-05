import React, { useEffect, useState } from 'react';
import { apiRequest } from './api.js';

const DEFAULT_LABELS = { province: 'Province', city: 'City / Municipality', barangay: 'Barangay' };
const barangayKey = (name) => String(name || '').trim().toLowerCase().replace(/\s+\(pob\.\)$/, '');

// Loads one dropdown's choices; an empty path means its parent has not been chosen yet.
function useLocationList(path, key, onError) {
  const [state, setState] = useState({ path: '', items: [], loading: false });

  useEffect(() => {
    if (!path) return undefined;
    let cancelled = false;
    setState({ path, items: [], loading: true });
    apiRequest(path)
      .then((payload) => {
        if (!cancelled) setState({ path, items: payload[key] || [], loading: false });
      })
      .catch((error) => {
        if (cancelled) return;
        setState({ path, items: [], loading: false });
        onError(error.message);
      });
    return () => { cancelled = true; };
  }, [path, key, onError]);

  if (!path) return { items: [], loading: false };
  return state.path === path ? state : { items: [], loading: true };
}

function LocationSelect({ label, value, list, disabled, loadingText, placeholder, labelClass, selectClass, allowUnlisted, matches, onSelect }) {
  const saved = list.items.find((item) => matches(item, value));
  const unlisted = allowUnlisted && value && !saved;
  return (
    <label className={labelClass}>{label}
      <select required value={value} disabled={disabled || list.loading || (!list.items.length && !unlisted)} onChange={(event) => onSelect(event.target.value)} className={selectClass}>
        <option value="">{list.loading ? loadingText : placeholder}</option>
        {unlisted && <option value={value}>{list.loading ? value : `${value} (saved, not in official list)`}</option>}
        {list.items.map((item) => <option key={item} value={item === saved ? value : item}>{item}</option>)}
      </select>
    </label>
  );
}

const isSameName = (item, value) => item === value;
const isSameBarangay = (item, value) => Boolean(value) && barangayKey(item) === barangayKey(value);

/**
 * Province, city and barangay dropdowns filled from the server. `allowUnlisted` keeps showing a
 * saved value that is missing from the official list.
 */
export default function LocationFields({ address, onChange, compact = false, labels = DEFAULT_LABELS, allowUnlisted = false }) {
  const [error, setError] = useState('');
  const labelClass = compact ? 'block text-[10px] font-semibold text-gray-600' : 'block text-xs font-semibold text-gray-700';
  const selectClass = `mt-1 w-full rounded-md border border-gray-200 bg-white px-3 font-normal text-gray-900 focus:border-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:bg-gray-100 disabled:text-gray-400 ${compact ? 'py-2 text-xs' : 'min-h-11 py-2 text-sm'}`;

  const provinces = useLocationList('/locations', 'provinces', setError);
  // A saved value that is not listed has no choices underneath it to ask for.
  const isListed = (list, value) => value && (!allowUnlisted || list.items.includes(value));
  const provinceQuery = `/locations?province=${encodeURIComponent(address.province)}`;
  const cities = useLocationList(isListed(provinces, address.province) ? provinceQuery : '', 'municipalities', setError);
  const barangays = useLocationList(
    isListed(provinces, address.province) && isListed(cities, address.city)
      ? `${provinceQuery}&municipality=${encodeURIComponent(address.city)}`
      : '',
    'barangays',
    setError
  );

  const choose = (changes) => {
    setError('');
    onChange((current) => ({ ...current, ...changes }));
  };
  const shared = { labelClass, selectClass, allowUnlisted };

  return (
    <>
      <LocationSelect {...shared} label={labels.province} value={address.province} list={provinces} matches={isSameName}
        loadingText="Loading provinces..." placeholder="Select province"
        onSelect={(province) => choose({ province, city: '', barangay: '' })} />
      <LocationSelect {...shared} label={labels.city} value={address.city} list={cities} matches={isSameName}
        disabled={!address.province} loadingText="Loading cities..." placeholder="Select city / municipality"
        onSelect={(city) => choose({ city, barangay: '' })} />
      <LocationSelect {...shared} label={labels.barangay} value={address.barangay} list={barangays} matches={isSameBarangay}
        disabled={!address.city} loadingText="Loading barangays..." placeholder="Select barangay"
        onSelect={(barangay) => choose({ barangay })} />
      {error && <p role="alert" className="col-span-full text-xs text-red-600">{error}</p>}
    </>
  );
}
