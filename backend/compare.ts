import type { Offer, SearchResult, SupplierResult } from '../shared/types';

// Deterministic order: price, supplier A before B, then hotel ID.
export function compareOffers(a: Offer, b: Offer): number {
  return a.price - b.price || (a.supplier < b.supplier ? -1 : a.supplier > b.supplier ? 1 : 0)
    || (a.hotelId < b.hotelId ? -1 : a.hotelId > b.hotelId ? 1 : 0);
}
export function summarize(results: SupplierResult[]): SearchResult {
  const offers = results.flatMap(({ supplier, hotels }) => hotels.map(hotel => ({ ...hotel, supplier })));
  offers.sort(compareOffers);
  return {
    best: offers[0] ?? null,
    suppliers: results.map(({ supplier, status, hotels }) => ({ supplier, status, count: hotels.length })),
    currency: 'INR',
  };
}
export function allUnavailable(results: SupplierResult[]): boolean {
  return results.every(({ status }) => status === 'unavailable' || status === 'timeout');
}
