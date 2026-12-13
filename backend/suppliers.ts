import { Router } from 'express';
import { validateSearch } from '../shared/validation';
import { mockPlan } from './mock-data';
import type { Supplier } from '../shared/types';

export function supplierRouter() {
  const router = Router();
  for (const supplier of ['A', 'B'] as const satisfies readonly Supplier[]) {
    router.get(`/supplier${supplier}/hotels`, (req, res) => {
      try {
        const input = validateSearch(req.query);
        const attempt = Math.max(1, Number(req.get('x-attempt') || '1') || 1);
        const plan = mockPlan(supplier, input, attempt);
        const timer = setTimeout(() => {
          if (plan.status !== 200) res.status(plan.status).json({ error: `Supplier ${supplier} temporarily unavailable` });
          else res.json(plan.hotels);
        }, plan.delayMs);
        // Abort the simulated supplier work when the activity disconnects.
        res.once('close', () => clearTimeout(timer));
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid input' });
      }
    });
  }
  return router;
}
