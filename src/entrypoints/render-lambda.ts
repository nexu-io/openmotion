import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import { z } from 'zod';
import { parseConfig } from '../infra/config.ts';
import { RENDER_WAKE_MESSAGE } from '../infra/render-lambda-queue.ts';
import { InvocationRenderWorker, startWorkerRuntime } from '../workers/worker.ts';

const wakeEvent = z.object({ Records: z.array(z.object({
  eventSource: z.literal('aws:sqs'), body: z.literal(RENDER_WAKE_MESSAGE),
})).length(1) });
const renderSecret = z.object({ DATABASE_URL: z.string().min(1), REDIS_URL: z.string().min(1) });

export async function handler(event: unknown, context: { awsRequestId: string }) {
  wakeEvent.parse(event);
  const secretId = process.env.RENDER_RUNTIME_SECRET_ARN;
  if (!secretId) throw new Error('Missing render runtime secret ARN');
  const secrets = new SecretsManagerClient({});
  try {
    const { SecretString } = await secrets.send(new GetSecretValueCommand({ SecretId: secretId }));
    const credentials = renderSecret.parse(JSON.parse(SecretString ?? '{}'));
    const config = parseConfig({ ...process.env, ...credentials, WORKER_ROLE: 'render' });
    const runtime = await startWorkerRuntime({ config, workerId: `lambda-${context.awsRequestId}`,
      singleRenderInvocation: true, installSignals: false });
    try {
      const [worker] = runtime.workers;
      if (!(worker instanceof InvocationRenderWorker)) throw new Error('Expected single-invocation render worker');
      await worker.processOne();
    } finally {
      await runtime.close();
    }
  } finally {
    secrets.destroy();
  }
}
