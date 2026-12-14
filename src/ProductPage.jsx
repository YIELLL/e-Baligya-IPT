import React, { useRef, useState } from 'react';
import QuantityStepper from './QuantityStepper.jsx';
import { ProductReviews, RatingSummary } from './Reviews.jsx';
import { FALLBACK_IMAGE, formatPeso, formatProductLocation } from './productDisplay.js';
import { clampQuantity, purchasableQuantity } from './productPage.js';

function ProductDetails({ product, inCart, onAdd, onContactSeller }) {
  const [draft, setDraft] = useState('1');
  const reviewsRef = useRef(null);
  const soldOut = product.stock <= 0;
  const available = purchasableQuantity(product.stock, inCart);
  const quantity = clampQuantity(draft, available);

  return (
    <>
      {/* Fills the screen below the header and back button, so reviews start out of view. The photo column narrows on short screens to keep the square photo visible. */}
      <div className="grid min-h-[calc(100dvh-13.0625rem)] content-start gap-6 md:min-h-[calc(100dvh-9.5625rem)] lg:grid-cols-[min(calc(50%-1.25rem),max(18rem,calc(100dvh-12rem)))_minmax(0,1fr)] lg:content-center lg:gap-10">
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white lg:self-start">
          <img src={product.image} alt={product.name} onError={(event) => { event.currentTarget.src = FALLBACK_IMAGE; }} className="aspect-square w-full bg-gray-100 object-cover" />
          <div className="h-[2px] bg-amber-100" />
        </div>

        <div>
          <div className="flex flex-wrap gap-2">
            {product.region && <span className="rounded bg-gray-900/75 px-2 py-0.5 text-2xs font-semibold uppercase tracking-wide text-white">{product.region} · {product.island}</span>}
            {product.badge && <span className="rounded border border-gray-200 px-2 py-0.5 text-2xs font-semibold text-gray-600">{product.badge}</span>}
          </div>
          <h1 className="mt-3 break-words font-serif text-3xl font-bold leading-tight text-gray-900 sm:text-4xl">{product.name}</h1>
          <p className="mt-2 text-sm font-medium text-gray-700">{product.maker}</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500">
            <i className="fa-solid fa-location-dot" aria-hidden="true"></i>{formatProductLocation(product)}
          </p>
          <div className="mt-3">
            <RatingSummary rating={product.rating} reviewCount={product.reviewCount} onOpen={() => reviewsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
          </div>
          <p className="mt-3 whitespace-pre-line break-words text-sm leading-relaxed text-gray-600">{product.description}</p>

          <div className="mt-6 border-t border-gray-200 pt-5">
            <p className="tabular text-2xl font-bold text-gray-900">{formatPeso(product.price)}</p>
            <div className="mt-4 flex gap-3">
              <QuantityStepper value={draft} max={available} label={`Quantity of ${product.name}`} onChange={setDraft} />
              <button type="button" onClick={() => onAdd(product, quantity)} disabled={available <= 0} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-blue-700">
                {!soldOut && <i className="fa-solid fa-plus" aria-hidden="true"></i>}
                {soldOut ? 'Out of stock' : 'Add to basket'}
              </button>
            </div>
            <p role="status" className="mt-2 text-xs">
              <span className={`font-medium ${soldOut ? 'text-red-600' : 'text-green-700'}`}>{soldOut ? 'Out of stock' : 'In stock'}</span>
              {!soldOut && available <= 0 && <span className="text-gray-600"> · All available stock is already in your basket.</span>}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => onContactSeller(product)} className="flex min-h-11 items-center gap-2 rounded-md border border-gray-200 bg-white px-4 py-2 text-xs font-semibold text-gray-700 transition hover:border-gray-300 hover:bg-gray-50">
                <i className="fa-solid fa-message text-gray-400" aria-hidden="true"></i>Contact seller
              </button>
              {soldOut && (
                <button type="button" onClick={() => onAdd(product)} className="flex min-h-11 items-center gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 transition hover:bg-red-100">
                  <i className="fa-solid fa-circle-exclamation" aria-hidden="true"></i>Alternate
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <section ref={reviewsRef} aria-labelledby="product-reviews-heading" className="mt-8 scroll-mt-32 rounded-lg border border-gray-200 bg-white p-4 sm:p-6 md:scroll-mt-20">
        <h2 id="product-reviews-heading" className="mb-4 text-lg font-semibold text-gray-900">Ratings and reviews</h2>
        <ProductReviews productId={product.id} />
      </section>
    </>
  );
}

/** `status` is the catalog's: 'loading', 'error' or 'ready'. */
export default function ProductPage({ product, status, inCart, onBack, onRetry, onAdd, onContactSeller }) {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <button type="button" onClick={onBack} className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-200 bg-white px-3 py-2 text-xs font-semibold text-gray-600 transition hover:border-gray-300 hover:bg-gray-50 hover:text-gray-900">
        <i className="fa-solid fa-arrow-left text-[10px]" aria-hidden="true"></i>Back to marketplace
      </button>

      {status === 'loading' ? (
        <div role="status" className="grid gap-6 lg:grid-cols-2 lg:gap-10">
          <span className="sr-only">Loading delicacies...</span>
          <div aria-hidden="true" className="aspect-square rounded-lg border border-gray-200 bg-gray-100 motion-safe:animate-pulse"></div>
          <div aria-hidden="true" className="h-80 rounded-lg border border-gray-200 bg-gray-100 motion-safe:animate-pulse"></div>
        </div>
      ) : status === 'error' ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-white px-6 py-16 text-center">
          <i className="fa-solid fa-triangle-exclamation mb-4 text-3xl text-red-400" aria-hidden="true"></i>
          <h1 className="text-base font-semibold text-gray-800">Delicacies could not be loaded</h1>
          <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500">Check your connection and that the marketplace server is running.</p>
          <button type="button" onClick={onRetry} className="mt-4 min-h-11 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">Try again</button>
        </div>
      ) : !product ? (
        <div className="rounded-lg border border-gray-200 bg-white px-6 py-16 text-center">
          <i className="fa-solid fa-magnifying-glass-location mb-4 text-3xl text-gray-300" aria-hidden="true"></i>
          <h1 className="text-base font-semibold text-gray-800">Product not found.</h1>
        </div>
      ) : (
        <ProductDetails key={product.id} product={product} inCart={inCart} onAdd={onAdd} onContactSeller={onContactSeller} />
      )}
    </main>
  );
}
