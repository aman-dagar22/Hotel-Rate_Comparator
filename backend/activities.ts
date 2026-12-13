import { Context } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';
import type { Hotel, SearchInput, Supplier } from '../shared/types';

function isHotel(value: unknown): value is Hotel {
  if (!value || typeof value !== 'object') return false;
  const h = value as Partial<Hotel>;
  return typeof h.hotelId === 'string' && h.hotelId.length > 0 && typeof h.name === 'string' && h.name.length > 0
    && typeof h.price === 'number' && Number.isFinite(h.price) && h.price >= 0;
}
export function createActivities(baseUrl: string) {
  return {
    async fetchHotels(supplier: Supplier, input: SearchInput): Promise<Hotel[]> {
      const ctx = Context.current();
      const url = new URL(`/supplier${supplier}/hotels`, baseUrl);
      url.search = new URLSearchParams({ ...input }).toString();
      ctx.heartbeat();
      const heartbeat = setInterval(() => ctx.heartbeat(), 250);
      try {
        const response = await fetch(url, { signal: ctx.cancellationSignal, headers: { 'x-attempt': String(ctx.info.attempt) } });
        if (!response.ok) {
          if (response.status >= 400 && response.status < 500 && response.status !== 429) {
            throw ApplicationFailure.nonRetryable(`Supplier ${supplier}: HTTP ${response.status}`, 'SUPPLIER_BAD_REQUEST');
          }
          throw new Error(`Supplier ${supplier}: HTTP ${response.status}`);
        }
        const hotels: unknown = await response.json();
        if (!Array.isArray(hotels) || !hotels.every(isHotel)) {
          throw ApplicationFailure.nonRetryable(`Supplier ${supplier}: invalid response`, 'SUPPLIER_INVALID_RESPONSE');
        }
        return hotels;
      } catch (error) {
        // Preserve Temporal cancellation rather than converting it to a retryable network error.
        if (ctx.cancellationSignal.aborted) throw ctx.cancellationSignal.reason;
        throw error;
      } finally {
        clearInterval(heartbeat);
      }
    },
  };
}
export type Activities = ReturnType<typeof createActivities>;
