let stage = 'unlock';
async function control(selector) {
  for (let i = 0; i < 140; i++) {
    const el = document.querySelector(selector);
    if (el) return el;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error(stage);
}
try {
  const input = await control('.door input[name=secret]');
  input.value = 'red oak yellow maple';
  input.form.requestSubmit();
  stage = 'settings';
  (await control('[aria-label=Settings]')).click();
  stage = 'toggle';
  (await control('input[role=switch]')).click();
  location.hash = 'saved';
} catch {
  location.hash = 'failed-' + stage;
}
