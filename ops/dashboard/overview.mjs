import { $, time, count, make, message } from './ui.mjs';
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
export function overview({ minutes, estimates, asOf }) {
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
