'use strict';

const endpoint = 'https://mqxvqjwmlaogkueyufgx.supabase.co/rest/v1/rpc/badminton';
const key = 'sb_publishable_9o8PKywFX9SVVTFVFBBH0Q_FFdm300q';
const app = document.querySelector('#app');
const account = document.querySelector('#account');
const notice = document.querySelector('#notice');
const zone = 'Europe/Helsinki';
const localTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit'
});
const displayTime = new Intl.DateTimeFormat('en-FI', {
  timeZone: zone, dateStyle: 'medium', timeStyle: 'short'
});
const euro = new Intl.NumberFormat('en-FI', { style: 'currency', currency: 'EUR' });
let token = sessionStorage.getItem('badminton.token');
let dashboard;
let tab = 'sessions';
let range;
let busy = false;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child != null));
  return node;
}

async function api(action, data = {}) {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_action: action, p_token: token, p_data: data })
  });
  const result = await response.json();
  if (result.expired) {
    clearLogin();
    renderLogin();
  }
  if (!response.ok || result.error) throw new Error(result.error || result.message || 'Request failed.');
  return result;
}

function clearLogin() {
  token = null;
  dashboard = null;
  tab = 'sessions';
  range = null;
  sessionStorage.removeItem('badminton.token');
}

async function run(fn, trigger) {
  if (busy) return;
  busy = true;
  if (trigger) trigger.disabled = true;
  notice.textContent = '';
  try { await fn(); }
  catch (error) { notice.textContent = error.message; }
  finally {
    busy = false;
    if (trigger) trigger.disabled = false;
  }
}

function button(label, fn, secondary = false) {
  return el('button', { type: 'button', class: secondary ? 'secondary' : '', onclick: e => run(fn, e.currentTarget) }, label);
}

function field(title, name, attrs = {}) {
  return el('label', {}, title, el('input', { name, required: true, ...attrs }));
}

function pinField(title, autocomplete = 'new-password') {
  return field(title, 'pin', { type: 'password', inputmode: 'numeric', pattern: '[0-9]{8,12}', autocomplete });
}

function form(label, submit, ...fields) {
  const submitButton = el('button', { type: 'submit' }, label);
  return el('form', { onsubmit: e => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    run(() => submit(data), submitButton);
  } }, fields, submitButton);
}

function renderLogin() {
  account.replaceChildren();
  app.replaceChildren(el('section', { class: 'auth' },
    el('h1', {}, 'Sign in'),
    el('p', { class: 'muted' }, 'Use the username and personal PIN from your group admin.'),
    form('Sign in', async data => {
      const result = await api('login', data);
      token = result.token;
      sessionStorage.setItem('badminton.token', token);
      await refresh();
    }, field('Username', 'username', { autocomplete: 'username' }), pinField('PIN', 'current-password'))
  ));
}

async function refresh() {
  const result = await api('dashboard');
  if (result.temporary) {
    renderPin(true);
    return;
  }
  dashboard = result;
  await render();
}

async function logout() {
  try { await api('logout'); }
  finally {
    clearLogin();
    renderLogin();
  }
}

function renderPin(temporary) {
  account.replaceChildren(button('Sign out', logout, true));
  app.replaceChildren(el('section', { class: 'auth' },
    el('h1', {}, temporary ? 'Set your PIN' : 'Change PIN'),
    el('p', {}, 'Choose 8 to 12 digits.'),
    form('Save PIN', async data => { await api('change_pin', data); await refresh(); }, pinField('New PIN')),
    temporary ? null : button('Back', render, true)
  ));
}

async function mutate(action, data) {
  await api(action, data);
  await refresh();
}

function playerName(id) {
  return dashboard.players.find(player => player.id === id)?.name || 'Unknown player';
}

function playerSelect(title, name, players = dashboard.players) {
  return el('label', {}, title, el('select', { name, required: true },
    el('option', { value: '' }, 'Choose player'),
    players.map(player => el('option', { value: player.id }, player.name))
  ));
}

function cents(value) {
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function amount() {
  return field('Amount (€)', 'amount', { type: 'number', min: '0.01', max: '100000', step: '0.01' });
}

function sessionForm(session) {
  const time = stamp => stamp ? localTime.format(new Date(stamp)).replace(' ', 'T') : '';
  return form(session ? 'Save changes' : 'Create session', data =>
    mutate('save_session', { ...data, session: session?.id }),
  field('Venue', 'venue', { value: session?.venue, maxlength: 160 }),
  el('div', { class: 'fields' },
    field('Starts (Finland time)', 'start', { type: 'datetime-local', value: time(session?.starts_at) }),
    field('Ends (Finland time)', 'end', { type: 'datetime-local', value: time(session?.ends_at) })));
}

function sessionCard(session) {
  const info = id => session.attendance.find(row => row.player_id === id);
  const own = info(dashboard.me.id)?.response;
  const future = Date.parse(session.starts_at) > Date.now();
  const scheduled = session.status === 'scheduled';
  const timing = session.rsvp_open ? 'RSVP open' : future && scheduled
    ? 'RSVP opens ' + displayTime.format(new Date(session.opens_at))
    : scheduled ? (session.ended ? 'Awaiting finalization' : 'In progress') : session.status;
  const card = el('section', {},
    el('h3', {}, session.venue),
    el('p', {}, displayTime.formatRange(new Date(session.starts_at), new Date(session.ends_at))),
    el('p', { class: 'muted' }, timing),
    el('p', {}, 'Your RSVP · ' + (own === 'in' ? 'IN' : own === 'out' ? 'OUT' : 'Pending')),
    el('p', {}, 'IN · ' + (session.attendance.filter(row => row.response === 'in').map(row => playerName(row.player_id)).join(', ') || 'None yet'))
  );
  if (session.rsvp_open) card.append(el('div', { class: 'row' },
    ...['in', 'out'].map(response => button(response.toUpperCase(),
      () => mutate('rsvp', { session: session.id, response }), own !== response))
  ));

  if (session.expenses.length) card.append(el('ul', {}, session.expenses.map(expense => el('li', {},
    playerName(expense.payer_id) + ' paid ' + euro.format(expense.cents / 100) + (expense.description ? ' · ' + expense.description : ''),
    dashboard.me.admin && scheduled ? el('span', { class: 'row' }, button('Remove expense', async () => {
      if (confirm('Remove this expense?')) await mutate('remove_expense', { session: session.id, expense: expense.id });
    }, true)) : null
  ))));

  if (dashboard.me.admin && scheduled) {
    const controls = el('details', {}, el('summary', {}, 'Manage session'));
    if (future) {
      controls.append(sessionForm(session));
      if (!session.rsvp_open) controls.append(button('Open RSVP now', () => mutate('open', { session: session.id }), true));
    }
    controls.append(form('Record expense', data => mutate('expense', { ...data, session: session.id, cents: cents(data.amount) }),
      playerSelect('Paid by', 'player'), amount(), field('Description', 'description', { maxlength: 160, required: false })));
    if (session.ended) {
      const attendees = dashboard.players.filter(player => player.active || info(player.id));
      controls.append(el('h3', {}, 'Actual attendance'), el('ul', {}, attendees.map(player => el('li', {},
        el('div', { class: 'row' }, player.name,
          button(info(player.id)?.attended ? 'Attended ✓' : 'Mark attended', () =>
            mutate('attendance', { session: session.id, player: player.id, attended: !info(player.id)?.attended }),
          !info(player.id)?.attended))
      ))), button('Finalize and split expenses', async () => {
        if (confirm('Finalize this session using the marked attendance and recorded expenses?'))
          await mutate('finalize', { session: session.id });
      }));
    }
    controls.append(el('div', { class: 'row' }, button('Cancel session', async () => {
      if (confirm('Cancel this session?')) await mutate('cancel', { session: session.id });
    }, true)));
    controls.open = session.rsvp_open || session.ended;
    card.append(controls);
  }
  return card;
}

function sessionsView() {
  const open = dashboard.sessions.filter(s => s.status === 'scheduled').sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const history = dashboard.sessions.filter(s => s.status !== 'scheduled');
  return [el('h2', {}, 'Scheduled sessions'),
    dashboard.me.admin ? el('details', { class: 'card' }, el('summary', {}, 'Create session'), sessionForm()) : null,
    open.length ? open.map(sessionCard) : el('p', { class: 'card' }, 'No sessions scheduled.'),
    el('h2', {}, 'Recent history'),
    history.length ? history.map(sessionCard) : el('p', { class: 'card' }, 'No past sessions yet.')].flat().filter(Boolean);
}

function adminView() {
  return el('section', {}, el('h2', {}, 'Players'),
    form('Add player', data => mutate('add_player', data),
      field('Display name', 'name', { maxlength: 80 }),
      field('Username', 'username', { pattern: '[a-z0-9][a-z0-9._\\-]{1,39}', maxlength: 40 }),
      pinField('Temporary PIN')),
    el('p', { class: 'muted' }, 'Share the username and temporary PIN privately. The player chooses a new PIN on first login.'),
    el('ul', {}, dashboard.players.map(player => el('li', {},
      player.name + (player.username ? ' · ' + player.username : ''),
      player.id !== dashboard.me.id && player.username ? el('details', {}, el('summary', {}, 'Reset PIN'),
        form('Reset PIN', data => mutate('reset_pin', { ...data, player: player.id }), pinField('New temporary PIN'))) : null
    )))
  );
}

function table(headers, rows) {
  return el('div', { class: 'scroll' }, el('table', {},
    el('thead', {}, el('tr', {}, headers.map(title => el('th', { scope: 'col' }, title)))),
    el('tbody', {}, rows.map(row => el('tr', {}, row.map(cell => el('td', {}, cell)))))
  ));
}

async function financesView() {
  const today = localTime.format(new Date()).slice(0, 10);
  range ??= { from: today.slice(0, 8) + '01', to: today };
  const report = await api('report', range);
  const money = value => euro.format(value / 100);
  return el('section', {}, el('h2', {}, 'Balances and settlements'),
    form('Show report', async data => { range = data; await render(); },
      el('div', { class: 'fields' },
        field('From', 'from', { type: 'date', value: range.from }),
        field('Through', 'to', { type: 'date', value: range.to }))),
    el('p', { class: 'muted' }, 'A positive balance is due back to the player. A negative balance is due from the player.'),
    table(['Player', 'Share', 'Paid for sessions', 'Sent', 'Received', 'Balance'], report.balances.map(row => [
      row.player_name, money(row.cost_cents), money(row.expense_paid_cents), money(row.transfer_sent_cents),
      money(row.transfer_received_cents), money(row.balance_cents)
    ])),
    el('h3', {}, 'Recorded transfers'),
    report.transfers.length ? table(['Date', 'From', 'To', 'Amount'], report.transfers.map(row => [
      localTime.format(new Date(row.paid_at)).slice(0, 10), playerName(row.sender_id), playerName(row.receiver_id), money(row.cents)
    ])) : el('p', {}, 'No transfers in this date range.'),
    dashboard.me.admin ? el('details', {}, el('summary', {}, 'Record a transfer'),
      form('Record transfer', data => mutate('transfer', { ...data, cents: cents(data.amount) }),
        playerSelect('From', 'sender'), playerSelect('To', 'receiver'),
        field('Date', 'date', { type: 'date', value: today, max: today }), amount())) : null
  );
}

async function render() {
  const tabs = [['sessions', 'Sessions'], ['finances', 'Finances']];
  if (dashboard.me.admin) tabs.push(['admin', 'Players']);
  const content = tab === 'finances' ? await financesView() : tab === 'admin' ? adminView() : sessionsView();
  account.replaceChildren(el('span', {}, dashboard.me.name), button('Change PIN', () => renderPin(false), true), button('Sign out', logout, true));
  app.replaceChildren(el('h1', {}, 'Group dashboard'), el('nav', { 'aria-label': 'Dashboard' },
    tabs.map(([id, name]) => button(name, async () => {
      const previous = tab;
      tab = id;
      try { await refresh(); }
      catch (error) { tab = previous; throw error; }
    }, tab !== id))), ...[content].flat());
}

if (token) run(refresh);
else renderLogin();

// Refresh RSVP state when the next registration window changes.
setInterval(() => {
  if (!token || !dashboard || tab !== 'sessions' || !app.querySelector('nav')) return;
  const now = Date.now();
  const changed = dashboard.sessions.some(s => s.status === 'scheduled' &&
    (s.rsvp_open !== (Date.parse(s.opens_at) <= now && now < Date.parse(s.starts_at)) ||
    s.ended !== (now >= Date.parse(s.ends_at))));
  if (changed && !app.contains(document.activeElement)) run(refresh);
}, 15000);
