/**
 * AI Pipeline Benchmark
 *
 * Measures retrieval latency and embedding throughput against a running API.
 *
 * Usage:
 *   API_URL=http://localhost:3000/api JWT_TOKEN=<jwt> pnpm ts-node scripts/benchmark.ts
 *
 * Optional env vars:
 *   CHAT_RUNS  — number of /chat/ask requests  (default: 10)
 *   EMB_BATCH  — number of suggest-tags probes (default: 20)
 *
 * Outputs p50 / p95 / p99 latencies and embedding throughput.
 */

const API_URL   = process.env['API_URL']   ?? 'http://localhost:3000/api';
const JWT_TOKEN = process.env['JWT_TOKEN'] ?? '';
const CHAT_RUNS = Number(process.env['CHAT_RUNS']   ?? 10);
const EMB_BATCH = Number(process.env['EMB_BATCH']   ?? 20);

const SAMPLE_QUERIES = [
  'What tasks are blocked?',
  'Show me high priority items',
  'Which tasks are overdue?',
  'What did the team complete this week?',
  'List all tasks assigned to me',
];

async function post(path: string, body: unknown): Promise<{ latencyMs: number; ok: boolean }> {
  const start = Date.now();
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(JWT_TOKEN ? { Authorization: `Bearer ${JWT_TOKEN}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const latencyMs = Date.now() - start;
  // Drain the response body (SSE or JSON) to get accurate end-to-end latency
  await res.text();
  return { latencyMs, ok: res.ok };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)];
}

function printTable(label: string, latencies: number[]) {
  const sorted = [...latencies].sort((a, b) => a - b);
  const avg = Math.round(sorted.reduce((s, v) => s + v, 0) / sorted.length);
  console.log(`\n── ${label} (n=${sorted.length}) ──`);
  console.log(`  avg : ${avg} ms`);
  console.log(`  min : ${sorted[0]} ms`);
  console.log(`  p50 : ${percentile(sorted, 50)} ms`);
  console.log(`  p95 : ${percentile(sorted, 95)} ms`);
  console.log(`  p99 : ${percentile(sorted, 99)} ms`);
  console.log(`  max : ${sorted[sorted.length - 1]} ms`);
}

async function benchmarkChat() {
  console.log(`\nRunning ${CHAT_RUNS} chat/ask requests…`);
  const latencies: number[] = [];
  const errors: number[] = [];

  for (let i = 0; i < CHAT_RUNS; i++) {
    const query = SAMPLE_QUERIES[i % SAMPLE_QUERIES.length];
    const { latencyMs, ok } = await post('/chat/ask', { message: query });
    if (ok) latencies.push(latencyMs);
    else    errors.push(i);
    process.stdout.write(ok ? '.' : 'E');
  }
  console.log();
  if (errors.length) console.warn(`  ⚠ ${errors.length} requests failed`);
  printTable('chat/ask end-to-end (includes LLM streaming)', latencies);
}

async function benchmarkEmbeddings() {
  // Use the task list to find real task IDs, then trigger embedding via tag-suggestions
  // (which internally calls the embedding model) as a proxy for embedding throughput.
  console.log(`\nRunning ${EMB_BATCH} embedding probe requests (GET /tasks/suggest-tags)…`);
  const latencies: number[] = [];
  const titles = [
    'Fix authentication bug',
    'Update dashboard UI',
    'Write unit tests',
    'Deploy to staging',
    'Review pull requests',
  ];

  for (let i = 0; i < EMB_BATCH; i++) {
    const title = encodeURIComponent(titles[i % titles.length]);
    const start = Date.now();
    const res = await fetch(`${API_URL}/tasks/suggest-tags?title=${title}`, {
      headers: JWT_TOKEN ? { Authorization: `Bearer ${JWT_TOKEN}` } : {},
    });
    const ms = Date.now() - start;
    await res.text();
    if (res.ok) latencies.push(ms);
    process.stdout.write(res.ok ? '.' : 'E');
  }
  console.log();
  printTable('Embedding + LLM tagging (suggest-tags)', latencies);

  const throughput = latencies.length > 0
    ? (1000 / (latencies.reduce((s, v) => s + v, 0) / latencies.length)).toFixed(2)
    : '0';
  console.log(`  throughput: ~${throughput} req/s`);
}

async function benchmarkRetrieval() {
  // Hit the admin metrics endpoint to get server-side latency percentiles from LlmLog
  console.log('\nFetching server-side retrieval latency from /admin/ai/metrics…');
  const start = Date.now();
  const res = await fetch(`${API_URL}/admin/ai/metrics`, {
    headers: JWT_TOKEN ? { Authorization: `Bearer ${JWT_TOKEN}` } : {},
  });
  const roundTrip = Date.now() - start;

  if (!res.ok) {
    console.warn('  ⚠ Could not fetch metrics (requires ADMIN/OWNER role)');
    return;
  }

  const json = await res.json() as {
    data: {
      retrievalLatency: {
        avgMs: number; minMs: number; maxMs: number;
        p50Ms: number; p95Ms: number; p99Ms: number; sampleSize: number;
      };
      tokens: { avgInput: number; avgOutput: number; totalUsed: number };
      guardrails: { injectionAttempts: number };
      taggingAccuracy: { total: number; acceptanceRate: number };
    }
  };

  const m = json.data;
  console.log('\n── Server-side vector retrieval latency (from LlmLog) ──');
  console.log(`  sample : ${m.retrievalLatency.sampleSize} interactions`);
  console.log(`  avg    : ${m.retrievalLatency.avgMs} ms`);
  console.log(`  min    : ${m.retrievalLatency.minMs} ms`);
  console.log(`  p50    : ${m.retrievalLatency.p50Ms} ms`);
  console.log(`  p95    : ${m.retrievalLatency.p95Ms} ms`);
  console.log(`  p99    : ${m.retrievalLatency.p99Ms} ms`);
  console.log(`  max    : ${m.retrievalLatency.maxMs} ms`);
  console.log(`\n── Token usage ──`);
  console.log(`  avg input  : ${m.tokens.avgInput} tokens`);
  console.log(`  avg output : ${m.tokens.avgOutput} tokens`);
  console.log(`  total used : ${m.tokens.totalUsed.toLocaleString()} tokens`);
  console.log(`\n── Guardrails ──`);
  console.log(`  injection attempts blocked : ${m.guardrails.injectionAttempts}`);
  console.log(`\n── Auto-tagging accuracy ──`);
  console.log(`  acceptance rate : ${m.taggingAccuracy.acceptanceRate}% (n=${m.taggingAccuracy.total})`);
  console.log(`\n  metrics endpoint round-trip: ${roundTrip} ms`);
}

(async () => {
  if (!JWT_TOKEN) {
    console.error('Set JWT_TOKEN env var to an OWNER/ADMIN access token.');
    process.exit(1);
  }

  console.log('='.repeat(55));
  console.log(' AI_TM Performance Benchmark');
  console.log(`  API: ${API_URL}`);
  console.log('='.repeat(55));

  await benchmarkRetrieval();
  await benchmarkChat();
  await benchmarkEmbeddings();

  console.log('\n' + '='.repeat(55));
  console.log(' Benchmark complete.');
  console.log('='.repeat(55));
})();
