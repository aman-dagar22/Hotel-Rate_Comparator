import express, { type ErrorRequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import { validateSearch, ValidationError } from '../shared/validation';
import type { SearchInput, SearchResult } from '../shared/types';
import { supplierRouter } from './suppliers';

export interface SearchHandle { result(): Promise<SearchResult>; cancel(): Promise<unknown> }
export interface SearchGateway { start(input: SearchInput, id: string): Promise<SearchHandle> }
interface ActiveSearch { handle?: SearchHandle; cancelled: boolean; cancellation?: Promise<unknown> }
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function cancel(job: ActiveSearch): Promise<unknown> {
  job.cancelled = true;
  if (!job.handle) return Promise.resolve();
  if (!job.cancellation) job.cancellation = job.handle.cancel().catch(error => {
    job.cancellation = undefined; // permit another cancellation attempt
    throw error;
  });
  return job.cancellation;
}
function failureType(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as { type?: string; cause?: unknown };
  return e.type || failureType(e.cause);
}
export function createApp(gateway: SearchGateway) {
  const app = express();
  const active = new Map<string, ActiveSearch>();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(supplierRouter());
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.post('/api/search-hotels', async (req, res) => {
    let input: SearchInput;
    try { input = validateSearch(req.body); }
    catch (error) {
      res.status(400).json({ error: error instanceof ValidationError ? error.message : 'Invalid input' }); return;
    }
    const id: unknown = req.body.requestId ?? randomUUID();
    if (typeof id !== 'string' || !uuidPattern.test(id)) { res.status(400).json({ error: 'Invalid request ID' }); return; }
    if (active.has(id)) { res.status(409).json({ error: 'Request ID already active' }); return; }
    const job: ActiveSearch = { cancelled: false };
    active.set(id, job);
    const onClose = () => {
      if (!res.writableEnded) void cancel(job).catch(error => console.error('Disconnect cancellation failed', error));
    };
    res.once('close', onClose);
    try {
      job.handle = await gateway.start(input, id);
      if (job.cancelled) await cancel(job);
      const result = await job.handle.result();
      if (!res.destroyed && !res.writableEnded) {
        if (job.cancelled) res.status(409).json({ error: 'Search cancelled' });
        else res.json({ ...result, requestId: id, message: result.best ? 'Best rate found' : 'No hotels found' });
      }
    } catch (error) {
      if (res.destroyed || res.writableEnded) return;
      if (job.cancelled) res.status(409).json({ error: 'Search cancelled' });
      else if (failureType(error) === 'SUPPLIERS_UNAVAILABLE') res.status(502).json({ error: 'Both suppliers are unavailable. Please try again.' });
      else { console.error('Search failed', error); res.status(503).json({ error: 'Search service unavailable. Please try again.' }); }
    } finally {
      active.delete(id);
      res.off('close', onClose);
    }
  });
  app.delete('/api/search-hotels/:id', async (req, res) => {
    const job = active.get(req.params.id);
    if (!job) { res.status(404).json({ error: 'No active search with that ID' }); return; }
    try { await cancel(job); res.status(202).json({ message: 'Cancellation requested' }); }
    catch (error) { console.error('Cancellation failed', error); res.status(503).json({ error: 'Unable to cancel search' }); }
  });
  const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) { next(error); return; }
    if (error.type === 'entity.parse.failed') res.status(400).json({ error: 'Invalid JSON' });
    else if (error.type === 'entity.too.large') res.status(413).json({ error: 'Request too large' });
    else { console.error(error); res.status(500).json({ error: 'Unexpected server error' }); }
  };
  app.use(errorHandler);
  return app;
}
