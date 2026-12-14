import { useEffect, useRef, useState } from 'react';
import { productIdFromHash } from './productPage.js';

/** Keeps the product view and the `#product/<id>` address in step. */
export function useProductRoute(view, setView) {
  const [productId, setProductId] = useState(() => productIdFromHash(window.location.hash));
  const viewRef = useRef(view);
  const shopPosition = useRef(0);
  const openedFromShop = useRef(false);
  const restorePosition = useRef(false);
  viewRef.current = view;

  useEffect(() => {
    const followAddress = () => {
      const id = productIdFromHash(window.location.hash);
      if (id) {
        setProductId(id);
        setView('product');
      } else if (viewRef.current === 'product') {
        restorePosition.current = openedFromShop.current;
        setView('shop');
      }
    };
    window.addEventListener('hashchange', followAddress);
    followAddress();
    return () => window.removeEventListener('hashchange', followAddress);
  }, [setView]);

  useEffect(() => {
    if (view === 'product') {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    if (view === 'shop' && restorePosition.current) {
      restorePosition.current = false;
      window.scrollTo({ top: shopPosition.current, behavior: 'instant' });
    }
    // Leaving by a button also drops the product address, so a refresh stays on the new view.
    if (productIdFromHash(window.location.hash)) {
      window.history.pushState(null, '', window.location.pathname + window.location.search);
    }
  }, [view, productId]);

  const rememberShopPosition = (event) => {
    // Opening in a new tab leaves this one where it is.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    shopPosition.current = window.scrollY;
    openedFromShop.current = true;
  };

  const closeProduct = () => {
    if (openedFromShop.current) window.history.back();
    else setView('shop');
  };

  return { productId, rememberShopPosition, closeProduct };
}
