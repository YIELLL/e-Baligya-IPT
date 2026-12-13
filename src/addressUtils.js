export const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
export const completeGmailAddress = (email) => {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || /\s/.test(normalized)) return normalized;

  const atIndex = normalized.indexOf('@');
  if (atIndex < 0) return `${normalized}@gmail.com`;

  const localPart = normalized.slice(0, atIndex);
  const typedSuffix = normalized.slice(atIndex);
  const gmailSuffix = '@gmail.com';
  return localPart && gmailSuffix.startsWith(typedSuffix)
    ? `${localPart}${gmailSuffix}`
    : normalized;
};
export const getGmailSuffixSuggestion = (email) => {
  const value = String(email || '');
  if (!value || /\s/.test(value)) return '';

  const atIndex = value.indexOf('@');
  const localPart = atIndex < 0 ? value : value.slice(0, atIndex);
  const typedSuffix = atIndex < 0 ? '' : value.slice(atIndex).toLowerCase();
  const gmailSuffix = '@gmail.com';
  if (!localPart || !gmailSuffix.startsWith(typedSuffix)) return '';

  return gmailSuffix.slice(typedSuffix.length);
};
export const isValidPhilippinePhone = (phone) => {
  const digits = String(phone || '').replace(/\D/g, '');
  return /^09\d{9}$/.test(digits) || /^639\d{9}$/.test(digits);
};
// Whether the street address agrees with the selected place is checked by the server.
export const validateDeliveryAddress = ({ name, phone, email, address, barangay, city, province }) => {
  if (![name, phone, email, address, barangay, city, province].every((value) => String(value || '').trim())) {
    return 'Complete the recipient name, phone, email, street address, barangay, city, and province.';
  }
  if (!isValidPhilippinePhone(phone)) {
    return 'Enter a valid Philippine mobile number, such as 0917 123 4567.';
  }
  if (!isValidEmail(email)) {
    return 'Enter a valid email address for this delivery contact.';
  }
  return '';
};
