import type { Hotel, SearchInput, Supplier } from '../shared/types';
export interface MockPlan { delayMs: number; status: number; hotels: Hotel[] }
export function mockPlan(supplier: Supplier, input: SearchInput, attempt: number): MockPlan {
  let delayMs = supplier === 'A' ? 180 : 300;
  let status = 200;
  let price = supplier === 'A' ? 3200 : 3900;
  let empty = false;
  switch (input.scenario) {
    case 'b-cheaper': price = supplier === 'A' ? 4100 : 2800; break;
    case 'tie': price = 3000; break;
    case 'a-fails': if (supplier === 'A') status = 503; break;
    case 'both-fail': status = 503; break;
    case 'a-empty': if (supplier === 'A') empty = true; break;
    case 'both-empty': empty = true; break;
    case 'a-slow': if (supplier === 'A') delayMs = 9000; break;
    case 'a-retry': if (supplier === 'A' && attempt <= 2) status = 503; break;
    case 'cancel': delayMs = 12000; break;
  }
  const city = input.city;
  const hotels = empty || status !== 200 ? [] : [
    { hotelId: 'grand', name: `${city} Grand Hotel`, price: price + 850 },
    { hotelId: 'central', name: `${city} Central Suites`, price },
    { hotelId: 'garden', name: `${city} Garden Inn`, price: price + 450 },
  ];
  return { delayMs, status, hotels };
}
