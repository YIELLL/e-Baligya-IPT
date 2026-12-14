import React from 'react';
import { clampQuantity } from './productPage.js';

const BUTTON = 'flex min-h-11 min-w-11 items-center justify-center text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent';

/** `value` is the text typed so far; `max` is the most that can be bought, or 0 to lock the control. */
export default function QuantityStepper({ value, max, label, onChange }) {
  const quantity = clampQuantity(value, max);
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center rounded-md border border-gray-200 bg-gray-50">
      <button type="button" onClick={() => onChange(String(quantity - 1))} disabled={quantity <= 1} aria-label="Decrease quantity" className={`${BUTTON} rounded-l-md`}>−</button>
      <input
        type="number"
        inputMode="numeric"
        min="1"
        max={max}
        value={value === '' && max > 0 ? '' : quantity}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => onChange(String(quantity || 1))}
        disabled={max <= 0}
        aria-label={label}
        className="tabular min-h-11 w-14 border-x border-gray-200 bg-white text-center text-sm font-semibold text-gray-800 [appearance:textfield] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-blue-600 disabled:cursor-not-allowed disabled:text-gray-400 [&::-webkit-inner-spin-button]:appearance-none"
      />
      <button type="button" onClick={() => onChange(String(quantity + 1))} disabled={quantity >= max} aria-label="Increase quantity" className={`${BUTTON} rounded-r-md`}>+</button>
    </div>
  );
}
