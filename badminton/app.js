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
let selectedPlayer = localStorage.getItem('badminton.player') || '';

function selectPlayer(id) {
  selectedPlayer = id;
  localStorage.setItem('badminton.player', id);
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter(child => child != null));
  return node;
}

async function api(action, data = {}, shared = false) {
  const response = await fetch(shared ? endpoint + '_shared' : endpoint, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(shared ? { p_action: action, p_data: data } : { p_action: action, p_token: token, p_data: data })
  });
  const result = await response.json();
  if (result.expired) {
    clearLogin();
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
    const values = new FormData(e.currentTarget);
    const data = Object.fromEntries(values);
    if (values.has('attendees')) data.attendees = values.getAll('attendees');
    run(() => submit(data), submitButton);
  } }, fields, submitButton);
}

function renderLogin() {
  account.replaceChildren(button('Back to group', refresh, true));
  app.replaceChildren(el('section', { class: 'auth' },
    el('h1', {}, 'Admin sign in'),
    form('Sign in', async data => {
      const result = await api('login', data);
      token = result.token;
      sessionStorage.setItem('badminton.token', token);
      await refresh();
    }, field('Username', 'username', { autocomplete: 'username' }), pinField('PIN', 'current-password'))
  ));
}

async function refresh() {
  let result;
  if (token) {
    try { result = await api('dashboard'); }
    catch (error) { if (token) throw error; }
  }
  if (result?.temporary) {
    renderPin(true);
    return;
  }
  dashboard = result ?? { ...await api('dashboard', {}, true), me: null };
  if (!dashboard.players.some(player => player.id === selectedPlayer && player.active)) selectPlayer('');
  await render();
}

async function logout() {
  try { await api('logout'); }
  finally {
    clearLogin();
    await refresh();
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

function playerSelect(title, name, players = dashboard.players, attrs = {}) {
  return el('label', {}, title, el('select', { name, required: true, ...attrs },
    el('option', { value: '' }, 'Choose player'),
    players.map(player => el('option', { value: player.id, selected: Boolean(attrs.onchange) && player.id === selectedPlayer }, player.name))
  ));
}

function cents(value) {
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function amount() {
  return field('Court fee (€)', 'amount', { type: 'number', min: '0', max: '100000', step: '0.01', value: '0' });
}

function sessionForm(session) {
  const time = stamp => stamp ? localTime.format(new Date(stamp)).replace(' ', 'T') : '';
  return form(session ? 'Save changes' : 'Confirm court booking', data =>
    mutate('save_session', { ...data, session: session?.id }),
  field('Venue', 'venue', { value: session?.venue, maxlength: 160 }),
  el('div', { class: 'fields' },
    field('Starts (Finland time)', 'start', { type: 'datetime-local', value: time(session?.starts_at) }),
    field('Ends (Finland time)', 'end', { type: 'datetime-local', value: time(session?.ends_at) })),
    session ? null : el('label', { class: 'row choice' }, el('input', { type: 'checkbox', name: 'open_now', value: 'true' }), 'Open IN/OUT immediately'));
}

function sessionCard(session) {
  const info = id => session.attendance.find(row => row.player_id === id);
  const own = info(selectedPlayer)?.response;
  const future = Date.parse(session.starts_at) > Date.now();
  const scheduled = session.status === 'scheduled';
  const timing = session.rsvp_open ? 'RSVP open' : future && scheduled
    ? 'RSVP opens ' + displayTime.format(new Date(session.opens_at))
    : scheduled ? (session.ended ? 'Awaiting finalization' : 'In progress') : session.status;
  const card = el('section', {},
    el('h3', {}, session.venue),
    el('p', {}, displayTime.formatRange(new Date(session.starts_at), new Date(session.ends_at))),
    el('p', { class: 'muted' }, timing),
    selectedPlayer ? el('p', {}, 'Your RSVP · ' + (own === 'in' ? 'IN' : own === 'out' ? 'OUT' : 'Pending')) : null,
    el('p', {}, 'IN · ' + (session.attendance.filter(row => row.response === 'in').map(row => playerName(row.player_id)).join(', ') || 'None yet')),
    el('p', {}, 'OUT · ' + (session.attendance.filter(row => row.response === 'out').map(row => playerName(row.player_id)).join(', ') || 'None yet'))
  );
  if (session.status === 'completed') {
    const attended = session.attendance.filter(row => row.attended);
    card.append(el('p', {}, 'Played · ' + (attended.map(row => playerName(row.player_id)).join(', ') || 'No attendance recorded')));
  }
  if (session.rsvp_open) card.append(el('div', { class: 'row' },
    ...['in', 'out'].map(response => button(response.toUpperCase(), async () => {
      if (!selectedPlayer) throw new Error('Choose your name first.');
      await api('rsvp', { session: session.id, player: selectedPlayer, response }, true);
      await refresh();
    }, own !== response))
  ));

  if (session.expenses.length) card.append(el('ul', {}, session.expenses.map(expense => el('li', {},
    playerName(expense.payer_id) + ' paid ' + euro.format(expense.cents / 100) + (expense.description ? ' · ' + expense.description : '')
  ))));

  if (dashboard.me?.admin && scheduled) {
    const controls = el('details', {}, el('summary', {}, session.ended ? 'Confirm attendance and cost' : 'Manage booking'));
    if (future) {
      controls.append(sessionForm(session), button('Cancel booking', async () => {
        if (confirm('Cancel this session?')) await mutate('cancel', { session: session.id });
      }, true));
    }
    if (session.ended) {
      const players = dashboard.players.filter(player => player.active || info(player.id));
      controls.append(form('Confirm session and split cost', async data => {
        const attendees = data.attendees || [];
        const cost = cents(data.amount);
        if (!attendees.length) throw new Error('Select at least one player who attended.');
        if (cost && !data.player) throw new Error('Choose who paid the court fee.');
        await mutate('confirm_play', { session: session.id, attendees, player: data.player || null, cents: cost });
      },
      el('fieldset', {}, el('legend', {}, 'Who actually played?'), players.map(player =>
        el('label', { class: 'row choice' }, el('input', {
          type: 'checkbox', name: 'attendees', value: player.id,
          checked: info(player.id)?.attended || info(player.id)?.response === 'in'
        }), player.name))),
      amount(), playerSelect('Paid by', 'player', dashboard.players, { required: false })));
    }
    if (future || session.ended) card.append(controls);
  }
  return card;
}

function sessionsView() {
  const open = dashboard.sessions.filter(s => s.status === 'scheduled').sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const history = dashboard.sessions.filter(s => s.status !== 'scheduled');
  return [el('h2', {}, 'Scheduled sessions'),
    dashboard.me?.admin ? el('details', { class: 'card' }, el('summary', {}, 'New court booking'), sessionForm()) : null,
    dashboard.players.some(player => player.active) ? el('section', {}, playerSelect('Your name', 'player',
      dashboard.players.filter(player => player.active), { required: false, onchange: e => {
        selectPlayer(e.target.value);
        run(render);
      } })) : null,
    open.length ? open.map(sessionCard) : el('p', { class: 'card' }, 'No sessions scheduled.'),
    el('h2', {}, 'Recent history'),
    history.length ? history.map(sessionCard) : el('p', { class: 'card' }, 'No past sessions yet.')].flat().filter(Boolean);
}

function adminView() {
  return el('section', {}, el('h2', {}, 'Players'),
    form('Add player', data => mutate('add_player', data), field('Display name', 'name', { maxlength: 80 })),
    el('ul', {}, dashboard.players.filter(player => player.active).map(player => el('li', {},
      el('div', { class: 'row' }, player.name, player.id === dashboard.me.id ? null : button('Remove', async () => {
        if (confirm('Remove ' + player.name + ' from future RSVPs?')) await mutate('remove_player', { player: player.id });
      }, true))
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
  const report = await api('report', range, true);
  const money = value => euro.format(value / 100);
  return el('section', {}, el('h2', {}, 'Balances and settlements'),
    form('Show report', async data => { range = data; await render(); },
      el('div', { class: 'fields' },
        field('From', 'from', { type: 'date', value: range.from }),
        field('Through', 'to', { type: 'date', value: range.to }))),
    el('p', {}, 'Bookings · ' + report.bookings + '   |   Played · ' + report.played.length +
      '   |   Total court costs · ' + money(report.balances.reduce((sum, row) => sum + row.expense_paid_cents, 0))),
    table(['Player', 'Share', 'Paid for sessions', 'Sent', 'Received', 'Due', 'Owed back'], report.balances.map(row => [
      row.player_name, money(row.cost_cents), money(row.expense_paid_cents), money(row.transfer_sent_cents),
      money(row.transfer_received_cents), money(Math.max(0, -row.balance_cents)), money(Math.max(0, row.balance_cents))
    ])),
    el('h3', {}, 'Played sessions'),
    report.played.length ? table(['Date', 'Venue', 'Played'], report.played.map(session => [
      displayTime.format(new Date(session.starts_at)), session.venue, session.attendees.map(playerName).join(', ')
    ])) : el('p', {}, 'No confirmed play in this date range.'),
    el('h3', {}, 'Recorded transfers'),
    report.transfers.length ? table(['Date', 'From', 'To', 'Amount'], report.transfers.map(row => [
      localTime.format(new Date(row.paid_at)).slice(0, 10), playerName(row.sender_id), playerName(row.receiver_id), money(row.cents)
    ])) : el('p', {}, 'No transfers in this date range.'),

  );
}

async function render() {
  const tabs = [['sessions', 'Sessions'], ['finances', 'Finances']];
  if (dashboard.me?.admin) tabs.push(['admin', 'Players']);
  const content = tab === 'finances' ? await financesView() : tab === 'admin' ? adminView() : sessionsView();
  if (dashboard.me) {
    account.replaceChildren(el('span', {}, dashboard.me.name), button('Change PIN', () => renderPin(false), true), button('Sign out', logout, true));
  } else {
    account.replaceChildren(button('Admin sign in', renderLogin, true));
  }
  app.replaceChildren(el('h1', {}, 'Group dashboard'), el('nav', { 'aria-label': 'Dashboard' },
    tabs.map(([id, name]) => button(name, async () => {
      const previous = tab;
      tab = id;
      try { await refresh(); }
      catch (error) { tab = previous; throw error; }
    }, tab !== id))), ...[content].flat());
}

run(refresh);

// Refresh RSVP state when the next registration window changes.
setInterval(() => {
  if (!dashboard || tab !== 'sessions' || !app.querySelector('nav')) return;
  const now = Date.now();
  const changed = dashboard.sessions.some(s => s.status === 'scheduled' &&
    (s.rsvp_open !== (Date.parse(s.opens_at) <= now && now < Date.parse(s.starts_at)) ||
    s.ended !== (now >= Date.parse(s.ends_at))));
  if (changed && !document.activeElement?.matches('input, select')) run(refresh);
}, 15000);
