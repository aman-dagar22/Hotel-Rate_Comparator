import { ActivityCancellationType, ApplicationFailure, CancellationScope, proxyActivities } from '@temporalio/workflow';
import type { Activities } from './activities';
import { allUnavailable, summarize } from './compare';
import { SUPPLIER_BUDGET_MS, type SearchInput, type SearchResult, type Supplier, type SupplierResult } from '../shared/types';

const { fetchHotels } = proxyActivities<Activities>({
  startToCloseTimeout: '6 seconds',
  scheduleToCloseTimeout: '7 seconds',
  heartbeatTimeout: '2 seconds',
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  retry: { maximumAttempts: 3, initialInterval: '200 milliseconds', backoffCoefficient: 2, maximumInterval: '1 second' },
});

export async function searchHotels(input: SearchInput): Promise<SearchResult> {
  const root = CancellationScope.current();
  async function collect(supplier: Supplier): Promise<SupplierResult> {
    // A separate deadline per supplier covers all attempts and retry delays.
    const scope = new CancellationScope({ cancellable: true, timeout: SUPPLIER_BUDGET_MS });
    try {
      const hotels = await scope.run(() => fetchHotels(supplier, input));
      return { supplier, status: hotels.length ? 'available' : 'empty', hotels };
    } catch {
      // Both activities settle before the root cancellation is rethrown below.
      return { supplier, status: scope.consideredCancelled ? 'timeout' : 'unavailable', hotels: [] };
    }
  }
  const results = await Promise.all([collect('A'), collect('B')]);
  if (root.consideredCancelled) await root.cancelRequested;
  if (allUnavailable(results)) {
    throw ApplicationFailure.nonRetryable('Both suppliers are unavailable. Please try again.', 'SUPPLIERS_UNAVAILABLE');
  }
  return summarize(results);
}
