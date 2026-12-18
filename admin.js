(function () {
  const $ = (id) => document.getElementById(id);
  const KEY = 'ss_admin_token';
  let token = sessionStorage.getItem(KEY);
  let data = null;

  async function call(body) {
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
      body: JSON.stringify(body),
    });
    let j = {}; try { j = await res.json(); } catch {}
    if (res.status === 401 && body.action !== 'login') { signOut(); throw new Error('Session expired – please sign in again.'); }
    if (!res.ok) throw new Error(j.error || 'Something went wrong.');
    return j;
  }

  function flash(text, ok) { const m = $('dash-msg'); m.textContent = text || ''; m.className = 'msg' + (ok ? ' ok' : ''); }
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function signOut() {
    token = null; sessionStorage.removeItem(KEY);
    $('dash').classList.add('hidden'); $('login-view').classList.remove('hidden');
  }

  $('admin-login').addEventListener('submit', async (e) => {
    e.preventDefault(); $('login-msg').textContent = '';
    try {
      const r = await call({ action: 'login', password: $('pw').value });
      token = r.token; sessionStorage.setItem(KEY, token); $('pw').value = '';
      await load();
    } catch (err) { $('login-msg').textContent = err.message; }
  });

  async function load() {
    data = await call({ action: 'overview' });
    $('login-view').classList.add('hidden'); $('dash').classList.remove('hidden');
    render();
  }

  function render() {
    const d = data;
    const badge = $('status-badge'); badge.textContent = d.status; badge.className = 'badge ' + d.status;
    $('s-total').textContent = d.total; $('s-spun').textContent = `${d.spunCount}/${d.total}`;
    $('s-booked').textContent = d.bookedNames.length; $('s-free').textContent = d.availableNames.length;
    const locked = d.spunCount > 0;

    $('rows').innerHTML = d.participants.map((p, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><input class="name-input" data-id="${p.id}" value="${esc(p.name)}" ${locked ? 'disabled' : ''} maxlength="40"></td>
        <td><span class="code">${esc(p.code)}</span></td>
        <td>${p.hasSpun ? '✅ Yes' : '⏳ No'}</td>
        <td>${p.assignedName ? '🎁 <b>' + esc(p.assignedName) + '</b>' : '—'}</td>
        <td style="white-space:nowrap">
          <button class="btn small ghost" data-newcode="${p.id}" title="Generate a new code">New code</button>
          <button class="btn small ghost" data-remove="${p.id}" ${locked ? 'disabled' : ''}>Remove</button>
        </td>
      </tr>`).join('') || '<tr><td colspan="6">No participants yet.</td></tr>';

    $('booked-chips').innerHTML = d.bookedNames.map((n) => `<span class="chip booked">🔒 ${esc(n)}</span>`).join('') || '<span class="chip">None yet</span>';
    $('free-chips').innerHTML = d.availableNames.map((n) => `<span class="chip free">${esc(n)}</span>`).join('') || '<span class="chip">None left</span>';
    $('add-form').classList.toggle('hidden', locked);
  }

  async function act(body, okText) {
    flash('');
    try { data = await call(body); render(); if (okText) flash(okText, true); }
    catch (err) { flash(err.message); }
  }

  document.querySelectorAll('[data-status]').forEach((b) =>
    b.addEventListener('click', () => act({ action: 'status', status: b.dataset.status }, b.dataset.status === 'open' ? 'Game started – participants can spin now.' : 'Game closed.')));

  $('reset-btn').addEventListener('click', () => {
    if (confirm('Reset the ENTIRE game? All spins and assignments will be erased and everyone can spin again.')) act({ action: 'reset' }, 'Game reset. Back to setup – press Start game when ready.');
  });
  $('refresh-btn').addEventListener('click', () => act({ action: 'overview' }));
  $('logout-btn').addEventListener('click', signOut);

  $('add-form').addEventListener('submit', (e) => {
    e.preventDefault(); const v = $('new-name').value.trim(); if (!v) return;
    $('new-name').value = ''; act({ action: 'add', name: v }, `Added ${v}.`);
  });

  $('rows').addEventListener('change', (e) => {
    if (e.target.classList.contains('name-input')) act({ action: 'rename', id: e.target.dataset.id, name: e.target.value }, 'Name updated.');
  });
  $('rows').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.newcode && confirm('Generate a new access code for this person? The old one stops working.')) act({ action: 'newcode', id: b.dataset.newcode }, 'New code generated.');
    if (b.dataset.remove && confirm('Remove this participant?')) act({ action: 'remove', id: b.dataset.remove }, 'Participant removed.');
  });

  setInterval(() => { if (token && !$('dash').classList.contains('hidden')) call({ action: 'overview' }).then((d) => { data = d; render(); }).catch(() => {}); }, 8000);

  if (token) load().catch(signOut);
})();
