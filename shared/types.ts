export const SCENARIOS = [
  ['a-cheaper', 'Supplier A cheaper'], ['b-cheaper', 'Supplier B cheaper'],
  ['tie', 'Same rate (A wins)'], ['a-fails', 'Supplier A fails'],
  ['both-fail', 'Both suppliers fail'], ['a-empty', 'Supplier A empty'],
  ['both-empty', 'Both suppliers empty'], ['a-slow', 'Supplier A exceeds 5 seconds'],
  ['a-retry', 'Supplier A fails twice, then succeeds'], ['cancel', 'Long requests (try Cancel)'],
] as const;
export type Scenario = typeof SCENARIOS[number][0];
export type Supplier = 'A' | 'B';
export interface SearchInput { city: string; checkIn: string; checkOut: string; scenario: Scenario }
export interface Hotel { hotelId: string; name: string; price: number }
export interface Offer extends Hotel { supplier: Supplier }
export type SupplierStatus = 'available' | 'empty' | 'unavailable' | 'timeout';
export interface SupplierResult { supplier: Supplier; status: SupplierStatus; hotels: Hotel[] }
export interface SearchResult {
  best: Offer | null;
  suppliers: { supplier: Supplier; status: SupplierStatus; count: number }[];
  currency: 'INR';
}
export const TASK_QUEUE = 'hotel-rate-search';
export const SUPPLIER_BUDGET_MS = 5000;
