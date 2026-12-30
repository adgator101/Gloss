import { execFileSync } from 'node:child_process';
const target = process.argv[2];
const env = { ...process.env };
if (target === 'production') {
  if (
    !env.GLOSS_STUDIO_ORIGIN?.startsWith('https://') ||
    env.GLOSS_OFFLINE_TEST ||
    env.GLOSS_TEST_DATABASE ||
    env.GLOSS_LOCAL_BUILD
  ) {
    throw new Error(
      'Set the real HTTPS GLOSS_STUDIO_ORIGIN and unset test flags before building a release.',
    );
  }
} else if (target === 'test') {
  delete env.GLOSS_OFFLINE_TEST;
  env.GLOSS_STUDIO_ORIGIN = 'http://127.0.0.1:4396';
  env.GLOSS_TEST_DATABASE = '1';
} else if (target === 'local') {
  delete env.GLOSS_OFFLINE_TEST;
  delete env.GLOSS_TEST_DATABASE;
  env.GLOSS_LOCAL_BUILD = '1';
  env.GLOSS_STUDIO_ORIGIN = 'http://localhost:5173';
} else throw new Error('Specify production, local or test.');
const run = (script) => execFileSync('npm', ['run', script], { stdio: 'inherit', env });
for (const script of ['build:firefox', 'build:web', 'build:landing', 'check:security']) run(script);
if (target === 'test') run('test:postgres');
