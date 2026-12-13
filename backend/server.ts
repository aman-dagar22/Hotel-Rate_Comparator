import { Client, Connection } from '@temporalio/client';
import { createApp } from './app';
import { PORT, TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } from './config';
import { TASK_QUEUE } from '../shared/types';
import type { searchHotels } from './workflows';

async function main() {
  const connection = await Connection.connect({ address: TEMPORAL_ADDRESS });
  const client = new Client({ connection, namespace: TEMPORAL_NAMESPACE });
  const app = createApp({ start: (input, id) => client.workflow.start<typeof searchHotels>('searchHotels', {
    args: [input], taskQueue: TASK_QUEUE, workflowId: `hotel-${id}`, workflowExecutionTimeout: '30 seconds',
  }) });
  const server = app.listen(PORT, () => console.log(`API and suppliers: http://localhost:${PORT}`));
  const shutdown = () => server.close(() => { void connection.close().catch(console.error); });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
main().catch(error => { console.error('API startup failed. Is Temporal running?', error); process.exitCode = 1; });
