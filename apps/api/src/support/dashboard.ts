import { randomBytes } from 'node:crypto';
import { localRunner } from './local.ts';
import { dashboard } from './http.ts';
import { dashboardMode, openRunner, SetupError } from './runner.ts';

async function launch() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || !['--live', '--local'].includes(args[0])))
    throw new SetupError('Usage: npm run ops:dashboard [-- --live]');
  const local = args.includes('--local');
  if (!local && dashboardMode(process.env, args.includes('--live')) === 'sample') {
    console.log(
      'Sample data only. For your private development database, run npm run ops:local. See docs/superadmin.md for setup.',
    );
    const { startDemo } = await import('./demo.ts');
    return startDemo();
  }
  if (!process.stdout.isTTY)
    throw new SetupError('Use a private interactive terminal for the dashboard launch link.');
  const runner = local ? await localRunner() : await openRunner();
  try {
    const expires = await runner.expires();
    const secret = randomBytes(32).toString('hex');
    const server = dashboard(runner.run, { demo: false, secret, expires, local });
    function stop() {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
      void runner.close();
    }
    const timer = setTimeout(stop, expires - Date.now());
    server.once('error', (error: NodeJS.ErrnoException) => {
      console.error(
        error.code === 'EADDRINUSE'
          ? 'Port 8790 is in use. Close the other live dashboard before launching another.'
          : 'Cannot start the private dashboard on 127.0.0.1 port 8790.',
      );
      process.exitCode = 1;
      stop();
    });
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    server.listen(8790, '127.0.0.1', () => {
      if (local) console.log('Local Gloss database. Session changes affect this workstation.');
      console.log('Open this one-time link within 60 seconds. Keep it private.');
      console.log('http://127.0.0.1:8790/#' + secret);
    });
  } catch (error) {
    await runner.close();
    throw error;
  }
}
launch().catch((error) => {
  console.error(error instanceof SetupError ? error.message : 'Dashboard startup failed.');
  console.error('See docs/superadmin.md for live setup. Use npm run ops:demo for fictional data.');
  process.exitCode = 1;
});
