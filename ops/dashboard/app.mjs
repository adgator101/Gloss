import { $, time, count, make, message } from './ui.mjs';
import { overview } from './overview.mjs';
const local = document.documentElement.dataset.mode === 'local';
const sample = document.documentElement.dataset.mode === 'sample';
let secret = location.hash.slice(1);
history.replaceState(null, '', '/');
const headings = {
  overview: 'Service overview',
  sessions: 'Account sessions',
  trace: 'Error lookup',
};
const navigation = document.querySelectorAll('nav button');
const timestamp = (date) =>
  new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function clearResults() {
  $('devices').replaceChildren();
  $('report').replaceChildren();
  $('overview').hidden = true;
  message('');
}
let expired = false;
function expire() {
  expired = true;
  secret = '';
  document.querySelector('dialog').close('cancel');
  document
    .querySelector('main')
    .replaceChildren(
      make('h1', 'Session ended'),
      make(
        'p',
        'This link is single-use. Close this tab and launch the dashboard again from your terminal.',
      ),
    );
  navigation.forEach((button) => (button.disabled = true));
}

async function run(input, render) {
  if (expired || !$('case').reportValidity()) return;
  clearResults();
  const controls = document.querySelectorAll('button,input');
  controls.forEach((control) => (control.disabled = true));
  message('Checking…');
  const changing = input.action.startsWith('revoke');
  try {
    const response = await fetch('/run', {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        'Content-Type': 'application/json',
        ...(!sample ? { Authorization: 'Bearer ' + secret } : {}),
      },
      body: JSON.stringify({ ticket: $('case').value, input }),
    });
    if (expired) return;
    if (response.status === 403)
      return message('Access denied. Check your case, staff permissions and launch link.', true);
    if (response.status === 429)
      return message('Too many operations. Wait one minute before trying again.', true);
    if (!response.ok) throw Error();
    const result = await response.json();
    if (expired) return;
    message('');
    render(result);
  } catch {
    if (!expired)
      message(
        changing
          ? 'Could not confirm the change. Check sessions and the audit trail before repeating it.'
          : 'Operation unavailable. Check the private runner and try again.',
        true,
      );
  } finally {
    if (!expired) controls.forEach((control) => (control.disabled = false));
  }
}
function showPage(page) {
  clearResults();
  navigation.forEach((button) => {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  document.querySelector('h1').textContent = headings[page];
  document.querySelector('h1').focus();
  $('sessions').hidden = page !== 'sessions';
  $('trace').hidden = page !== 'trace';
  $('refresh').hidden = page !== 'overview';
  if (page === 'overview') {
    if ($('case').validity.valid) refresh();
    else message('Enter your support case and choose Refresh to load service data.');
  }
}
function refresh() {
  return run({ action: 'health' }, overview);
}
function revoke(owner, device) {
  const button = make('button', device ? 'Revoke' : 'Revoke all');
  button.className = 'danger';
  button.onclick = () => {
    const dialog = document.querySelector('dialog');
    $('target').textContent =
      'Account ' +
      owner +
      ' · ' +
      (device
        ? 'Sign out ' + device.kind + ' session ' + device.id + '?'
        : 'Sign out every device and cancel pending connections, including any outside this list?');
    dialog.onclose = () => {
      if (expired || dialog.returnValue !== 'confirm') return;
      const command = device
        ? { action: 'revoke', owner, device: device.id }
        : { action: 'revoke-all', owner };
      run(command, ({ revoked }) =>
        message(
          'Revoked ' +
            count(revoked) +
            (revoked === 1 ? ' access grant.' : ' access grants.') +
            ' Find sessions again to verify.',
        ),
      );
    };
    dialog.returnValue = 'cancel';
    dialog.showModal();
  };
  return button;
}
function sessions(owner, devices) {
  if (!devices.length) return message('No active sessions found for this support ID.');
  const header = make('div', '');
  header.className = 'row';
  header.append(make('h2', 'Active sessions (' + devices.length + ')'), revoke(owner));
  $('devices').append(header);
  for (const device of devices) {
    const article = make('article', '');
    article.className = 'row';
    const info = make('div', '');
    info.append(
      make('h2', device.kind + ' · ' + device.id.slice(0, 8)),
      make(
        'p',
        'Started ' + timestamp(device.created_at) + ' · Expires ' + timestamp(device.expires_at),
      ),
    );
    article.append(info, revoke(owner, device));
    $('devices').append(article);
  }
}
function report(result) {
  if (!result) return message('No recent report for this reference.');
  const fields = {
    reference: 'Reference',
    time: 'Recorded',
    surface: 'Client',
    kind: 'Type',
    method: 'Method',
    route: 'Route',
    status: 'HTTP status',
    durationMs: 'Duration (ms)',
  };
  const article = make('article', '');
  const list = make('dl', '');
  for (const [field, label] of Object.entries(fields)) {
    if (field in result)
      list.append(
        make('dt', label),
        make('dd', field === 'time' ? timestamp(result[field]) : result[field]),
      );
  }
  article.append(make('h2', 'Error details'), list);
  $('report').append(article);
}
$('refresh').onclick = refresh;
navigation.forEach((button) => (button.onclick = () => showPage(button.dataset.page)));
document.querySelectorAll('input').forEach((input) => (input.oninput = clearResults));
$('case').addEventListener('input', () => {
  if (!sample) $('owner').value = $('reference').value = '';
});
$('case').onkeydown = (e) => {
  if (e.key === 'Enter' && !$('refresh').hidden) refresh();
};
$('owner').form.onsubmit = (event) => {
  event.preventDefault();
  const owner = $('owner').value.toLowerCase();
  run({ action: 'sessions', owner }, (devices) => sessions(owner, devices));
};
$('reference').form.onsubmit = (event) => {
  event.preventDefault();
  run({ action: 'trace', reference: $('reference').value }, report);
};
if (sample) {
  $('badge').textContent = 'Sample data';
  $('mode').textContent = 'Practice workspace';
  $('detail').textContent = 'Fictional accounts only. Restart the demo to reset sessions.';
  $('case').value = 'CASE-42';
  $('owner').value = 'd1f4b14a-2c8f-46a8-a158-c44413a22e87';
  $('reference').value = 'abcdef0123456789abcd';
  refresh();
} else {
  const expires = Number(document.documentElement.dataset.expires);
  if (secret && expires > Date.now()) {
    try {
      const response = await fetch('/launch', {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
      });
      secret = response.ok ? (await response.json()).session : '';
    } catch {
      secret = '';
    }
  }
  if (!secret || expires <= Date.now()) expire();
  else {
    $('badge').textContent = (local ? 'Local database until ' : 'Live until ') + time(expires);
    if (local) {
      document.querySelector('[data-page=trace]').remove();
      $('case').value = 'CASE-' + Date.now().toString().slice(-10);
    }
    $('mode').textContent = local ? 'This workstation' : 'Private workspace';
    $('detail').textContent = 'Actions are recorded against your support case.';
    setTimeout(expire, expires - Date.now());
    window.addEventListener('pagehide', expire);
    showPage('overview');
  }
}
