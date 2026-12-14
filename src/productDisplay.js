export const FALLBACK_IMAGE = 'https://placehold.co/600x400/0b132b/fbbf24?text=E-Baligya+Pasalubong';

export const formatPeso = (amount, decimals = 0) =>
  `₱${Number(amount).toLocaleString('en-PH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  })}`;

export const formatProductLocation = (product) => [
  product.barangay ? `Brgy. ${product.barangay}` : '',
  product.city,
  product.province
].filter(Boolean).join(', ') || product.region;
