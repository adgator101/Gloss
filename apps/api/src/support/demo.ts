import { operation } from './access.ts';
import { dashboard } from './http.ts';

const owner = 'd1f4b14a-2c8f-46a8-a158-c44413a22e87';
const reference = 'abcdef0123456789abcd';
function minutesAgo(minutes: number) {
  return new Date(Date.now() - minutes * 60000).toISOString();
}

function overview() {
  const counts = {
    users: 1842,
    account_libraries: 1621,
    friendships: 967,
    library_words: 48620,
    library_practice_sessions: 7243,
  };
  const minutes = Array.from({ length: 60 }, (_, i) => {
    const requests = Math.round(
      185 +
        60 * Math.sin(i * 0.31) +
        26 * Math.cos(i * 0.88) +
        120 * Math.exp(-((i - 46) ** 2) / 10) +
        15 * Math.cos(i * 2.1),
    );
    return {
      bucket: minutesAgo(59 - i),
      requests,
      failures: i % 8 === 0 ? 1 : 0,
      slow: i % 5 === 1 ? 2 : 0,
      elapsed_ms: requests * (70 + (i % 10)),
      dropped: 0,
    };
  });
  return {
    database: 'reachable',
    asOf: minutesAgo(0),
    minutes,
    estimates: Object.entries(counts).map(([relname, estimated_rows]) => ({
      relname,
      estimated_rows,
    })),
  };
}
export function demoDashboard() {
  let devices = ['web', 'extension', 'web'].map((kind, i) => ({
    id: crypto.randomUUID(),
    kind,
    created_at: minutesAgo(i * 720 + 22),
    expires_at: minutesAgo(i * 720 - 43200),
  }));
  return dashboard(
    async (ticket, input) => {
      if (!/^CASE-[0-9]{1,12}$/.test(ticket)) throw Error('Staff authorization denied.');
      const command = operation.parse(input);
      if (command.action === 'health') return overview();
      if (command.action === 'trace')
        return command.reference === reference
          ? {
              reference,
              time: minutesAgo(3),
              method: 'POST',
              route: '/v1/library',
              status: 503,
              durationMs: 1048,
            }
          : null;
      const found = command.owner === owner;
      if (command.action === 'sessions') return found ? devices : [];
      const before = devices.length;
      if (found)
        devices = devices.filter(
          (device) => command.action === 'revoke' && device.id !== command.device,
        );
      return { revoked: before - devices.length };
    },
    { demo: true },
  );
}
const preview = 'http://127.0.0.1:8789';

async function isPreviewRunning() {
  try {
    const response = await fetch(preview, { redirect: 'error', signal: AbortSignal.timeout(1500) });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/html'))
      return false;
    const html = await response.text();
    return (
      html.includes('data-mode="sample"') && html.includes('<title>Gloss · Operations</title>')
    );
  } catch {
    return false;
  }
}

export function startDemo() {
  const server = demoDashboard();
  server.once('error', async (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE' && (await isPreviewRunning())) {
      console.log('Sample dashboard already running · ' + preview);
      return;
    }
    console.error('Cannot start the sample dashboard. Check local port 8789.');
    process.exitCode = 1;
  });
  server.listen(8789, '127.0.0.1', () => console.log('Sample data only · ' + preview));
}

if (import.meta.main) startDemo();
