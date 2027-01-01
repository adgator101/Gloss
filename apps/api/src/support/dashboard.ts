import { randomBytes } from 'node:crypto';
import { dashboard } from './http.ts';
import { openRunner } from './runner.ts';

async function launch() {
  if (!process.stdout.isTTY) throw Error();
  const runner = await openRunner();
  try {
    const expires = runner.expires();
    if (!Number.isFinite(expires) || expires <= Date.now()) throw Error();
    const secret = randomBytes(32).toString('hex');
    const server = dashboard(runner.run, { demo: false, secret, expires });
    function stop() {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
      void runner.close();
    }
    const timer = setTimeout(stop, expires - Date.now());
    server.once('error', () => {
      console.error('Private dashboard unavailable.');
      process.exitCode = 1;
      stop();
    });
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    server.listen(8790, '127.0.0.1', () => {
      console.log('Private launch link. Do not share or save.');
      console.log('http://127.0.0.1:8790/#' + secret);
    });
  } catch (error) {
    await runner.close();
    throw error;
  }
}
launch().catch(() => {
  console.error(
    'Dashboard unavailable. Use an interactive terminal and check the staff configuration.',
  );
  process.exitCode = 1;
});
