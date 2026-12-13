import { SCENARIOS, type Scenario, type SearchInput } from './types';

export class ValidationError extends Error {}
export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
export function validateSearch(body: unknown): SearchInput {
  if (!body || typeof body !== 'object') throw new ValidationError('Search details are required.');
  const { city, checkIn, checkOut, scenario = 'a-cheaper' } = body as Record<string, unknown>;
  if (typeof city !== 'string' || !city.trim() || city.trim().length > 80) {
    throw new ValidationError('Enter a city between 1 and 80 characters.');
  }
  if (!isDate(checkIn) || !isDate(checkOut)) throw new ValidationError('Enter valid check-in and check-out dates.');
  if (checkOut <= checkIn) throw new ValidationError('Check-out must be after check-in.');
  if (!SCENARIOS.some(([key]) => key === scenario)) throw new ValidationError('Unknown demo scenario.');
  return { city: city.trim(), checkIn, checkOut, scenario: scenario as Scenario };
}
