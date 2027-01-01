const $ = (id) => document.getElementById(id);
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
const time = (date) =>
  new Date(date).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
const count = (value) => Number(value).toLocaleString();
const make = (tag, text) => {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
};
function message(text, error = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', error);
}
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
      make('p', 'Close this tab. Launch a new dashboard with a fresh staff grant.'),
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
function volume(minutes, asOf) {
  const now = Math.floor(Date.parse(asOf) / 60000);
  const end = Math.max(now, ...minutes.map((row) => Math.floor(Date.parse(row.bucket) / 60000)));
  const series = new Map(
    minutes.map((row) => [Math.floor(Date.parse(row.bucket) / 60000), Number(row.requests)]),
  );
  const peak = Math.max(0, ...series.values());
  const chart = $('chart');
  chart.replaceChildren();
  $('times').replaceChildren();
  if (!minutes.length) {
    chart.append(
      make('p', 'No counters received. Check metrics collection or wait for API traffic.'),
    );
    $('summary').textContent = 'No observations in this window.';
    return;
  }
  const peakAt = [...series.keys()].find((key) => series.get(key) === peak);
  const summary =
    'Peak of ' +
    count(peak) +
    ' at ' +
    time(peakAt * 60000) +
    ' · ' +
    series.size +
    ' reported minutes';
  $('summary').textContent = summary;
  for (let i = 0; i < 60; i++) {
    const minute = end - 59 + i;
    const requests = series.get(minute);
    const label = time(minute * 60000);
    if ([0, 15, 30, 45, 59].includes(i)) $('times').append(make('span', label));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('role', 'img');
    const description =
      label + ' · ' + (requests === undefined ? 'No report' : count(requests) + ' requests');
    svg.setAttribute('aria-label', description);
    const height = ((requests || 0) * 97) / Math.max(1, peak);
    const bar = document.createElementNS(svg.namespaceURI, 'rect');
    bar.setAttribute('width', '100%');
    bar.setAttribute('height', height + '%');
    bar.setAttribute('y', 100 - height + '%');
    bar.setAttribute('rx', '2');
    if (minute === peakAt) svg.classList.add('peak');
    svg.append(bar);
    svg.onpointerenter = () => ($('summary').textContent = description);
    chart.append(svg);
  }
  chart.onpointerleave = () => ($('summary').textContent = summary);
}
const tables = {
  users: 'Accounts',
  account_libraries: 'Libraries',
  library_words: 'Saved words',
  library_practice_sessions: 'Practice sessions',
  friendships: 'Friendships',
};
function overview({ minutes, estimates, asOf }) {
  const total = (field) => minutes.reduce((sum, row) => sum + Number(row[field]), 0);
  const n = total('requests');
  const failures = total('failures');
  $('updated').textContent = 'Last 60 minutes · Updated ' + time(asOf);
  $('requests').textContent = minutes.length ? count(n) : '—';
  $('mean').textContent = n ? count(Math.round(total('elapsed_ms') / n)) + ' ms' : '—';
  $('errors').textContent = minutes.length ? count(failures) : '—';
  $('rate').textContent = n ? ((100 * failures) / n).toFixed(2) + '% of requests' : 'HTTP 5xx';
  $('slow').textContent = minutes.length ? count(total('slow')) : '—';
  $('tables').replaceChildren();
  for (const [name, label] of Object.entries(tables)) {
    const row = estimates.find((item) => item.relname === name);
    $('tables').append(make('dt', label), make('dd', row ? count(row.estimated_rows) : '—'));
  }
  volume(minutes, asOf);
  if (total('dropped'))
    message(count(total('dropped')) + ' telemetry reports dropped in this window.', true);
  $('overview').hidden = false;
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
  if (!secret || expires <= Date.now()) expire();
  else {
    $('badge').textContent = 'Live until ' + time(expires);
    $('mode').textContent = 'Private workspace';
    $('detail').textContent = 'Actions are recorded against your support case.';
    setTimeout(expire, expires - Date.now());
    window.addEventListener('pagehide', expire);
    showPage('overview');
  }
}
