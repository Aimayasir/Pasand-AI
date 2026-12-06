export function buildStoreSearchUrlClient(store, itemName) {
  if (!store || !store.enabled) return { url: null, isAffiliate: false };
  const encoded = encodeURIComponent(String(itemName || '').trim());
  const useAffiliate = Boolean(store.affiliateUrlTemplate && String(store.affiliateUrlTemplate).trim());
  const tpl = useAffiliate ? String(store.affiliateUrlTemplate) : String(store.searchUrlTemplate || '');
  if (!tpl) return { url: store.websiteUrl || null, isAffiliate: false };
  return {
    url: tpl.replace(/\{query\}/g, encoded),
    isAffiliate: useAffiliate,
  };
}

export function formatWhatsappPhone(raw = '') {
  const digits = String(raw || '').replace(/[^\d+]/g, '');
  if (!digits) return '';
  if (digits.startsWith('+')) return digits.slice(1);
  if (digits.startsWith('03') && digits.length === 11) {
    return `92${digits.slice(1)}`;
  }
  return digits;
}

export function formatKiryanaMessage(items = [], { shopName = '', language = 'en', city = '' } = {}) {
  const active = (items || []).filter((it) => !it.checked);
  const lines = active.map((it, idx) => {
    const qty = it.buyingUnit || it.quantity || '';
    return `${idx + 1}. ${it.itemName}${qty ? ` — ${qty}` : ''}`;
  });
  const body = lines.join('\n');

  if (language === 'ur') {
    const greeting = shopName ? `السلام علیکم ${shopName} بھائی،` : 'السلام علیکم،';
    const cityLine = city ? ` (${city})` : '';
    return `${greeting}\nبراہ کرم یہ سودا سلف${cityLine} بھجوا دیں:\n\n${body}\n\nشکریہ!`;
  }

  if (language === 'hinglish') {
    const greeting = shopName ? `Salam ${shopName} bhai,` : 'Salam bhai,';
    const cityLine = city ? ` (${city})` : '';
    return `${greeting}\nPlease yeh grocery order${cityLine} bhej dein:\n\n${body}\n\nShukriya!`;
  }

  const greeting = shopName ? `Assalam-o-Alaikum ${shopName},` : 'Assalam-o-Alaikum,';
  const cityLine = city ? ` (${city})` : '';
  return `${greeting}\nPlease prepare this grocery order${cityLine}:\n\n${body}\n\nThank you!`;
}
