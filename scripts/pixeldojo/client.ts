/** PixelDojo v1 transport. Only the API receives credentials. */
type ApiResult = {
  jobId?: string;
  status?: string;
  error?: string | {message?: string};
  message?: string;
  url?: string;
  output?: {video?: string; images?: string[]};
};

export class PixelDojo {
  private readonly key: string;
  private readonly send: typeof fetch;

  constructor(key: string, send: typeof fetch = fetch) {
    if (!key.trim()) throw new Error('Set PIXELDOJO_API_KEY');
    this.key = key.trim();
    this.send = send;
  }

  private async api(path: string, body?: BodyInit, token?: string): Promise<ApiResult> {
    const headers = new Headers({Authorization: 'Bearer ' + this.key});
    if (token) {
      headers.set('Idempotency-Key', token);
      headers.set('Content-Type', 'application/json');
    }
    const request = () => this.send('https://pixeldojo.ai/api/v1/' + path, {
      method: body ? 'POST' : 'GET', headers, body, redirect: 'error', signal: AbortSignal.timeout(120000),
    });
    // A dropped upload or status check can be retried. Never replay a paid submission.
    const response = await request().catch(async (error: unknown) => {
      if (token || !(error instanceof TypeError)) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
      return request();
    });
    const text = await response.text();
    let data: ApiResult | undefined;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
    } catch {
      // Proxies can return HTML or an empty body instead of the API error envelope.
    }
    const status = data?.status ?? '';
    if (!response.ok || !data || ['failed', 'cancelled', 'canceled', 'expired'].includes(status)) {
      const detail = typeof data?.error === 'string' ? data.error : data?.error?.message;
      const reason = detail || data?.message || (data ? status : text);
      const excerpt = String(reason).replaceAll(this.key, '[redacted]')
        .replace(/https?:\/\/\S+/gi, '[URL]').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 240);
      throw new Error('PixelDojo HTTP ' + response.status + ': ' + (excerpt || 'Empty or invalid response'));
    }
    return data;
  }

  async upload(file: File): Promise<string> {
    const form = new FormData();
    form.set('file', file);
    const {url} = await this.api('upload', form);
    if (!url?.startsWith('https://')) throw new Error('Missing PixelDojo upload URL');
    return url;
  }

  async submit(model: string, params: Record<string, unknown>) {
    const job = await this.api('models/' + encodeURIComponent(model) + '/run',
      JSON.stringify(params), crypto.randomUUID());
    if (!job.jobId || !/^job_[a-zA-Z0-9_-]+$/.test(job.jobId)) throw new Error('Missing PixelDojo job ID');
    return job.jobId;
  }

  async wait(id: string) {
    const deadline = Date.now() + 5400000;
    while (Date.now() < deadline) {
      const job = await this.api('jobs/' + encodeURIComponent(id));
      if (job.jobId !== id) throw new Error('Unexpected PixelDojo job ID');
      if (job.status === 'completed') {
        const url = job.output?.video ?? job.output?.images?.[0];
        if (!url?.startsWith('https://') || url.length > 2048) throw new Error('Invalid PixelDojo output URL');
        return { url, video: Boolean(job.output?.video) };
      }
      await new Promise(resolve => setTimeout(resolve, 3000));
    }
    throw new Error('Timed out waiting for PixelDojo job ' + id);
  }
}
