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
    players.map(player => el('option', { value: player.id }, player.name))
  ));
}

function cents(value) {
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function amount(label, name = 'amount', optional = false) {
  return field(label + ' (€)', name, {
    type: 'number', min: optional ? '0' : '0.01', max: '100000', step: '0.01', value: optional ? '0' : null
  });
}

function expenseForm(session) {
  return form('Add expense', data => mutate('add_expense', { ...data, session: session.id, cents: cents(data.amount) }),
    el('label', {}, 'Expense type', el('select', { name: 'kind' },
      el('option', { value: 'court' }, 'Court'),
      el('option', { value: 'shuttle' }, 'Shuttlecocks'))),
    amount('Amount'), playerSelect('Paid by', 'player'));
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
  const future = Date.parse(session.starts_at) > Date.now();
  const scheduled = session.status === 'scheduled';
  const timing = session.rsvp_open ? 'RSVP open' : future && scheduled
    ? 'RSVP opens ' + displayTime.format(new Date(session.opens_at))
    : scheduled ? (session.ended ? 'Awaiting finalization' : 'In progress') : session.status;
  const card = el('section', {},
    el('h3', {}, session.venue),
    el('p', {}, displayTime.formatRange(new Date(session.starts_at), new Date(session.ends_at))),
    el('p', { class: 'muted' }, timing)
  );
  if (scheduled && !session.ended) {
    const players = dashboard.players.filter(player => player.active);
    const voted = response => players.filter(player => info(player.id)?.response === response);
    const inPlayers = voted('in');
    const outPlayers = voted('out');
    card.append(el('div', { class: 'voting' },
      el('h4', {}, 'Will you play?'),
      el('p', { class: 'vote-summary', role: 'status' },
        inPlayers.length + ' playing · ' + outPlayers.length + ' out · ' +
        (players.length - inPlayers.length - outPlayers.length) + ' waiting'),
      el('p', {}, 'IN: ' + (inPlayers.map(player => player.name).join(', ') || 'None yet')),
      el('p', {}, 'OUT: ' + (outPlayers.map(player => player.name).join(', ') || 'None yet')),
      ...players.map(player => el('div', { class: 'vote-row' }, el('strong', {}, player.name),
        ...['in', 'out'].map(response => {
          const selected = info(player.id)?.response === response;
          return el('button', {
            type: 'button', class: selected ? 'vote selected-' + response : 'vote secondary',
            'aria-label': player.name + ' ' + response.toUpperCase(),
            'aria-pressed': String(selected), disabled: !session.rsvp_open,
            onclick: event => run(async () => {
              await api('rsvp', { session: session.id, player: player.id, response }, true);
              await refresh();
            }, event.currentTarget)
          }, response.toUpperCase());
        })))
    ));
  }
  if (session.status === 'completed') {
    const attended = session.attendance.filter(row => row.attended);
    card.append(el('p', {}, 'Played · ' + (attended.map(row => playerName(row.player_id)).join(', ') || 'No attendance recorded')));
    if (session.shares?.length) card.append(el('details', {}, el('summary', {}, 'Cost per player'),
      el('ul', {}, session.shares.map(share => el('li', {},
        playerName(share.player_id) + ' · ' + euro.format(share.cents / 100))))));
  }
  if (session.expenses.length) card.append(el('ul', { class: 'expenses' }, session.expenses.map(expense => el('li', {},
    (expense.kind === 'shuttle' ? 'Shuttlecocks' : 'Court') + ' · ' + euro.format(expense.cents / 100) + ' · ' + playerName(expense.payer_id),
    dashboard.me?.admin && scheduled ? button('Remove', async () => {
      if (confirm('Remove this expense?')) await mutate('remove_expense', { session: session.id, expense: expense.id });
    }, true) : null
  ))));

  if (dashboard.me?.admin && scheduled) {
    const controls = el('details', {}, el('summary', {}, session.ended ? 'Confirm attendance and cost' : 'Manage booking'));
    if (future) {
      controls.append(sessionForm(session), button('Cancel booking', async () => {
        if (confirm('Cancel this session?')) await mutate('cancel', { session: session.id });
      }, true));
    }
    if (future && !session.rsvp_open) controls.append(button('Open voting now', () => mutate('open', { session: session.id }), true));
    controls.append(expenseForm(session));
    if (session.ended) {
      const players = dashboard.players.filter(player => player.active || info(player.id));
      controls.append(form('Confirm session and split cost', async data => {
        const attendees = data.attendees || [];
        const cost = cents(data.amount);
        const shuttleCost = cents(data.shuttle_amount);
        if (!attendees.length) throw new Error('Select at least one player who attended.');
        if (cost && !data.player) throw new Error('Choose who paid the court fee.');
        if (shuttleCost && !data.shuttle_player) throw new Error('Choose who paid for the shuttlecocks.');
        await mutate('confirm_play', {
          session: session.id, attendees, player: data.player || null, cents: cost,
          shuttle_player: data.shuttle_player || null, shuttle_cents: shuttleCost
        });
      },
      el('fieldset', {}, el('legend', {}, 'Who actually played?'), players.map(player =>
        el('label', { class: 'row choice' }, el('input', {
          type: 'checkbox', name: 'attendees', value: player.id,
          checked: info(player.id)?.attended || info(player.id)?.response === 'in'
        }), player.name))),
      el('div', { class: 'fields' }, amount('Extra court fee', 'amount', true),
        playerSelect('Court paid by', 'player', dashboard.players, { required: false })),
      el('div', { class: 'fields' }, amount('Extra shuttlecock cost', 'shuttle_amount', true),
        playerSelect('Shuttlecocks paid by', 'shuttle_player', dashboard.players, { required: false }))));
    }
    card.append(controls);
  }
  return card;
}

function sessionsView() {
  const open = dashboard.sessions.filter(s => s.status === 'scheduled').sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const history = dashboard.sessions.filter(s => s.status !== 'scheduled');
  return [el('h2', {}, 'Scheduled sessions'),
    dashboard.me?.admin ? el('details', { class: 'card' }, el('summary', {}, 'New court booking'), sessionForm()) : null,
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
  const signed = value => (value > 0 ? '+' : value < 0 ? '−' : '') + money(Math.abs(value));
  const [year, month] = today.split('-').map(Number);
  const preset = (label, months) => button(label, async () => {
    range = { from: new Date(Date.UTC(year, month - months, 1)).toISOString().slice(0, 10), to: today };
    await render();
  }, true);
  return el('section', {}, el('h2', {}, 'Balances and settlements'),
    el('div', { class: 'row' }, preset('This month', 1), preset('Last 2 months', 2), preset('Last 3 months', 3)),
    form('Show report', async data => { range = data; await render(); },
      el('div', { class: 'fields' },
        field('From', 'from', { type: 'date', value: range.from }),
        field('Through', 'to', { type: 'date', value: range.to }))),
    el('p', {}, 'Bookings · ' + report.bookings + '   |   Played · ' + report.played.length +
      '   |   Court · ' + money(report.balances.reduce((sum, row) => sum + row.court_paid_cents, 0)) +
      '   |   Shuttlecocks · ' + money(report.balances.reduce((sum, row) => sum + row.shuttle_paid_cents, 0))),
    el('p', { class: 'muted' }, '+ is owed back to the player. − is what the player still owes. Recorded settlement payments are included.'),
    table(['Player', 'Balance', 'Days played', 'Court paid', 'Shuttlecocks paid', 'Total paid', 'Cost share'], report.balances.map(row => [
      row.player_name, el('strong', { class: row.balance_cents < 0 ? 'negative' : 'positive' }, signed(row.balance_cents)),
      row.days_played, money(row.court_paid_cents), money(row.shuttle_paid_cents),
      money(row.expense_paid_cents), money(row.cost_cents)
    ])),
    el('h3', {}, 'Played sessions'),
    report.played.length ? table(['Date', 'Venue', 'Played'], report.played.map(session => [
      displayTime.format(new Date(session.starts_at)), session.venue, session.attendees.map(playerName).join(', ')
    ])) : el('p', {}, 'No confirmed play in this date range.'),
    el('h3', {}, 'Recorded transfers'),
    report.transfers.length ? table(['Date', 'From', 'To', 'Amount'], report.transfers.map(row => [
      localTime.format(new Date(row.paid_at)).slice(0, 10), playerName(row.sender_id), playerName(row.receiver_id), money(row.cents)
    ])) : el('p', {}, 'No transfers in this date range.'),
    dashboard.me?.admin ? el('details', {}, el('summary', {}, 'Record settlement payment'),
      form('Record payment', data => mutate('transfer', { ...data, cents: cents(data.amount) }),
        playerSelect('Paid by', 'sender'), playerSelect('Paid to', 'receiver'),
        field('Date', 'date', { type: 'date', value: today, max: today }), amount('Amount'))) : null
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
