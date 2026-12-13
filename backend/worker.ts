import { NativeConnection, Worker } from '@temporalio/worker';
import { createActivities } from './activities';
import { SUPPLIER_BASE_URL, TEMPORAL_ADDRESS, TEMPORAL_NAMESPACE } from './config';
import { TASK_QUEUE } from '../shared/types';

async function main() {
  const connection = await NativeConnection.connect({ address: TEMPORAL_ADDRESS });
  try {
    const worker = await Worker.create({ connection, namespace: TEMPORAL_NAMESPACE, taskQueue: TASK_QUEUE,
      workflowsPath: require.resolve('./workflows'), activities: createActivities(SUPPLIER_BASE_URL),
      maxHeartbeatThrottleInterval: '500 milliseconds',
    });
    console.log(`Temporal worker listening on ${TASK_QUEUE}`);
    await worker.run();
  } finally { await connection.close(); }
}
main().catch(error => { console.error('Worker failed. Is Temporal running?', error); process.exitCode = 1; });
