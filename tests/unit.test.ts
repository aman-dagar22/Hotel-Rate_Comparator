import { test } from 'node:test';
import assert from 'node:assert/strict';
import { allUnavailable, summarize } from '../backend/compare';
import { mockPlan } from '../backend/mock-data';
import { validateSearch } from '../shared/validation';
import type { SearchInput, Supplier, SupplierResult, Scenario } from '../shared/types';
const input: SearchInput = { city: 'Delhi', checkIn: '2027-01-01', checkOut: '2027-01-03', scenario: 'a-cheaper' };
function result(supplier: Supplier, scenario: Scenario, attempt = 1): SupplierResult {
  const plan = mockPlan(supplier, { ...input, scenario }, attempt);
  return { supplier, hotels: plan.hotels, status: plan.status !== 200 ? 'unavailable' : plan.hotels.length ? 'available' : 'empty' };
}
for (const [scenario, expected] of [['a-cheaper','A'], ['b-cheaper','B'], ['tie','A'], ['a-fails','B'], ['a-empty','B']] as const) {
  test(scenario, () => { const found = summarize([result('B', scenario), result('A', scenario)]); assert.equal(found.best?.supplier, expected); assert.equal(found.best?.hotelId, 'central'); });
}
test('both fail: distinguish unavailable from empty', () => {
  const results = [result('A','both-fail'), result('B','both-fail')]; assert.equal(allUnavailable(results), true); assert.equal(summarize(results).best, null);
});
test('both empty: no hotels found, not an outage', () => {
  const results = [result('A','both-empty'), result('B','both-empty')]; assert.equal(allUnavailable(results), false); assert.equal(summarize(results).best, null);
});
test('slow supplier: compare available B result', () => {
  assert.ok(mockPlan('A', {...input, scenario:'a-slow'}, 1).delayMs > 5000);
  const found = summarize([{supplier:'A', status:'timeout', hotels:[]}, result('B','a-slow')]); assert.equal(found.best?.supplier,'B');
});
test('retry mock fails exactly twice and succeeds on third attempt', () => {
  assert.equal(result('A','a-retry',1).status,'unavailable'); assert.equal(result('A','a-retry',2).status,'unavailable'); assert.equal(result('A','a-retry',3).status,'available');
  assert.equal(summarize([result('A','a-retry',3),result('B','a-retry')]).best?.supplier,'A');
});
test('cancel scenario keeps both mock suppliers pending past deadline', () => {
  for (const supplier of ['A','B'] as const) assert.ok(mockPlan(supplier,{...input,scenario:'cancel'},1).delayMs > 5000);
});
test('same supplier price ties use hotel ID', () => {
  const found = summarize([{supplier:'A',status:'available',hotels:[{hotelId:'z',name:'Z',price:100},{hotelId:'a',name:'A',price:100}]}]); assert.equal(found.best?.hotelId,'a');
});
test('validate dates, city, scenario, and defaults', () => {
  assert.equal(validateSearch({...input,city:' Delhi ',scenario:undefined}).city,'Delhi');
  assert.equal(validateSearch({...input,scenario:undefined}).scenario,'a-cheaper');
  for (const bad of [{city:' '},{city:123},{checkIn:'2027-02-30'},{checkOut:input.checkIn},{checkOut:'2026-01-01'},{scenario:'invalid'}]) assert.throws(() => validateSearch({...input,...bad}));
});
