import React, { useEffect, useId, useRef, useState } from 'react';
import { apiRequest } from './api.js';

const SCORES = [['taste', 'Taste'], ['packaging', 'Packaging'], ['freshness', 'Freshness']];
const COMMENT_LIMIT = 1000;

const reviewDate = new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', year: 'numeric' });
const countLabel = (count) => `${count} ${count === 1 ? 'review' : 'reviews'}`;

export function RatingSummary({ rating, reviewCount, onOpen }) {
  if (!reviewCount) return null;
  return (
    <button type="button" onClick={onOpen} aria-label={`Rated ${rating.toFixed(1)} out of 5 from ${countLabel(reviewCount)}. Read reviews`} className="-my-2 inline-flex min-h-11 items-center gap-1 rounded text-xs text-amber-600 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600">
      <i className="fa-solid fa-star text-[10px]" aria-hidden="true"></i>
      <span className="tabular font-semibold">{rating.toFixed(1)}</span>
      <span className="text-gray-500">({countLabel(reviewCount)})</span>
    </button>
  );
}

function StarField({ field, label, value, error, onChange, inputRef }) {
  const id = useId();
  return (
    <fieldset aria-describedby={error ? `${id}-error` : undefined}>
      <legend className="text-xs font-semibold text-gray-700">{label} <span className="font-normal text-gray-500">· {value ? `${value} / 5` : 'not rated'}</span></legend>
      <div className="mt-1 flex gap-1">
        {[1, 2, 3, 4, 5].map((score) => (
          <label key={score} className="relative cursor-pointer">
            <input ref={score === 1 ? inputRef : undefined} type="radio" name={`${id}-${field}`} value={score} checked={value === score} onChange={() => onChange(score)} className="peer sr-only" />
            <span aria-hidden="true" className={`grid h-11 w-11 place-items-center rounded-md text-xl peer-focus-visible:ring-2 peer-focus-visible:ring-blue-600 hover:bg-amber-50 ${score <= value ? 'text-amber-500' : 'text-gray-400'}`}>
              <i className={`${score <= value ? 'fa-solid' : 'fa-regular'} fa-star`}></i>
            </span>
            <span className="sr-only">{score} out of 5</span>
          </label>
        ))}
      </div>
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
    </fieldset>
  );
}

/** `initial` is the customer's saved review, if any. `onSubmit` may reject with the message to show. */
export function ReviewForm({ initial, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => ({
    taste: initial?.taste || 0,
    packaging: initial?.packaging || 0,
    freshness: initial?.freshness || 0,
    comment: initial?.comment || ''
  }));
  const [errors, setErrors] = useState({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const firstStars = useRef({});

  const submit = async (event) => {
    event.preventDefault();
    const missing = SCORES.filter(([field]) => !values[field]);
    setErrors(Object.fromEntries(missing.map(([field, label]) => [field, `Choose a ${label.toLowerCase()} score.`])));
    if (missing.length) {
      firstStars.current[missing[0][0]]?.focus();
      return;
    }
    setSaveError('');
    setSaving(true);
    try {
      await onSubmit(values);
    } catch (error) {
      setSaveError(error.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <p className="text-xs text-gray-500">Your feedback helps the local maker improve quality and freshness.</p>
      {SCORES.map(([field, label]) => (
        <StarField key={field} field={field} label={label} value={values[field]} error={errors[field]}
          inputRef={(element) => { firstStars.current[field] = element; }}
          onChange={(score) => {
            setValues((current) => ({ ...current, [field]: score }));
            setErrors((current) => ({ ...current, [field]: '' }));
          }} />
      ))}
      <label className="block text-xs font-semibold text-gray-700">Review (optional)
        <textarea rows="3" maxLength={COMMENT_LIMIT} value={values.comment} onChange={(event) => setValues((current) => ({ ...current, comment: event.target.value }))} placeholder="Share your experience..." className="mt-1 w-full rounded-md border border-gray-200 px-3 py-2 text-sm font-normal focus:outline-none focus:ring-2 focus:ring-blue-100" />
        <span className="tabular block text-right text-[10px] font-normal text-gray-500">{values.comment.length} / {COMMENT_LIMIT.toLocaleString('en-PH')}</span>
      </label>
      {saveError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{saveError}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="min-h-11 flex-1 rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">Cancel</button>
        <button type="submit" disabled={saving} className="min-h-11 flex-1 rounded-md bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60">{saving ? 'Sending...' : initial ? 'Save changes' : 'Submit review'}</button>
      </div>
    </form>
  );
}

export function ProductReviews({ productId }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ loading: true });

  useEffect(() => {
    let cancelled = false;
    setState({ loading: true });
    apiRequest(`/products/${encodeURIComponent(productId)}/reviews`)
      .then((data) => { if (!cancelled) setState({ data }); })
      .catch((error) => { if (!cancelled) setState({ error: error.message }); });
    return () => { cancelled = true; };
  }, [productId, attempt]);

  if (state.loading) return <p role="status" className="py-6 text-center text-sm text-gray-500">Loading reviews...</p>;
  if (state.error) {
    return (
      <div role="alert" className="py-6 text-center">
        <p className="text-sm text-red-600">{state.error}</p>
        <button type="button" onClick={() => setAttempt((count) => count + 1)} className="mt-3 min-h-11 rounded-md border border-gray-200 px-4 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50">Try again</button>
      </div>
    );
  }

  const { summary, reviews } = state.data;
  if (!reviews.length) return <p className="py-6 text-center text-sm text-gray-500">No reviews yet.</p>;

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-gray-50 p-4">
        <p className="text-sm text-gray-600"><strong className="tabular text-2xl text-gray-900">{summary.rating.toFixed(1)}</strong> out of 5 · {countLabel(summary.reviewCount)}</p>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
          {SCORES.map(([field, label]) => (
            <div key={field}><dt className="text-gray-500">{label}</dt><dd className="tabular font-semibold text-gray-900">{summary[field].toFixed(1)}</dd></div>
          ))}
        </dl>
      </div>
      <ul className="divide-y divide-gray-100">
        {reviews.map((review) => (
          <li key={review.id} className="py-3 first:pt-0">
            <div className="flex items-baseline justify-between gap-3">
              <strong className="text-sm text-gray-900">{review.reviewer}</strong>
              <span className="shrink-0 text-xs text-gray-500">{reviewDate.format(new Date(review.createdAt))}</span>
            </div>
            <p className="mt-1 text-xs text-amber-700">{SCORES.map(([field, label]) => `${label} ${review[field]}`).join(' · ')}</p>
            {review.comment && <p className="mt-1 whitespace-pre-line break-words text-sm text-gray-700">{review.comment}</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}
