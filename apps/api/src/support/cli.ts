import { openRunner } from './runner.ts';
async function main() {
  const runner = await openRunner();
  try {
    const [ticket, action, owner, device, ...extra] = process.argv.slice(2);
    const input = {
      action,
      ...(owner ? (action === 'trace' ? { reference: owner } : { owner }) : {}),
      ...(device ? { device } : {}),
      ...(extra.length ? { invalid: true } : {}),
    };
    const result = await runner.run(ticket ?? '', input);
    console.log(JSON.stringify(result));
  } finally {
    await runner.close();
  }
}
main().catch(() => {
  console.error(
    'Operation unavailable or denied. Check the staff grant and audit trail before retrying.',
  );
  process.exitCode = 1;
});
