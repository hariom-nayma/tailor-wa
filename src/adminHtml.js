function renderAdminPage() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Rolex Tailors — Gateway & Trial Admin</title>
  <style>
    :root { --bg:#0f1224; --card:#181d36; --border:#2a3158; --primary:#5b4ae6; --gold:#d4a147; --text:#eef1ff; --muted:#9aa3c7; --green:#22c55e; --red:#ef4444; }
    * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 24px; }
    .wrap { max-width: 1100px; margin: 0 auto; display: grid; gap: 18px; }
    .header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
    h1 { margin: 0; font-size: 22px; }
    .sub { color: var(--muted); font-size: 13px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 14px; padding: 18px; }
    .card h2 { margin: 0 0 12px; font-size: 16px; display: flex; align-items: center; justify-content: space-between; }
    label { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
    input { background: #101428; color: var(--text); border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; font-size: 13px; }
    button { background: var(--primary); color: #fff; border: none; border-radius: 8px; padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer; }
    button.sec { background: #262e54; }
    button.danger { background: #991b1b; }
    button.ok { background: #15803d; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .badge { padding: 3px 9px; border-radius: 12px; font-size: 11px; font-weight: 700; }
    .badge.ok { background: rgba(34,197,94,.16); color: var(--green); }
    .badge.err { background: rgba(239,68,68,.16); color: var(--red); }
    .badge.warn { background: rgba(212,161,71,.18); color: var(--gold); }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { text-align: left; padding: 9px 8px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .5px; }
    pre.qr { background: #0b0e1c; padding: 10px; border-radius: 8px; overflow-x: auto; font-size: 11px; color: var(--gold); }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="header">
      <div>
        <h1>Rolex Tailors — Cloud Control Panel</h1>
        <div class="sub">Manage 7-day client demo expiry, device licenses & WhatsApp delivery logs</div>
      </div>
      <div class="row">
        <button class="sec" onclick="refreshAll()">Refresh</button>
      </div>
    </div>

    <div class="grid">
      <div class="card">
        <h2>WhatsApp Gateway <span id="waBadge" class="badge warn">...</span></h2>
        <div id="waInfo" class="sub" style="margin-bottom:12px;">Checking status...</div>
        <div class="row">
          <button onclick="waAction('/connect')">Connect / Pair</button>
          <button class="danger" onclick="waAction('/logout')">Logout</button>
          <button class="sec" onclick="copySessionBackup()">Copy Session Backup</button>
        </div>
        <div id="qrBox" style="margin-top:14px; display:none;">
          <label>Scan with WhatsApp → Linked Devices</label>
          <div style="margin-top:6px;">
            <img id="qrImg" alt="WhatsApp QR Code" style="background:#fff; padding:8px; border-radius:12px; width:220px; height:220px; display:block;" />
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Default Trial Expiry</h2>
        <p class="sub" style="margin-top:0;">New demo installs automatically receive this expiry date.</p>
        <div class="row">
          <div>
            <label>Default Expiry Date (YYYY-MM-DD)</label>
            <input type="date" id="defaultExpiry" />
          </div>
          <button style="margin-top:18px;" onclick="saveDefaultExpiry()">Save Default</button>
        </div>
        <div style="margin-top:14px; padding-top:12px; border-top:1px solid #1e293b;">
          <label style="display:flex; align-items:center; gap:8px; cursor:pointer; color:#e2e8f0; font-size:13px;">
            <input type="checkbox" id="showTrialBanner" onchange="toggleTrialBanner(this.checked)" style="width:16px; height:16px; accent-color:#3b82f6;" />
            Show "Demo Trial • X day(s) remaining" header in demo apps
          </label>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>Client Demo Devices</h2>
      <table>
        <thead>
          <tr>
            <th>Install ID</th>
            <th>Status</th>
            <th>Expires At</th>
            <th>Last Seen</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody id="devicesBody"></tbody>
      </table>
    </div>

    <div class="card">
      <h2>WhatsApp Message Logs (Recent)</h2>
      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Type</th>
            <th>Phone</th>
            <th>Status</th>
            <th>Preview / Error</th>
          </tr>
        </thead>
        <tbody id="logsBody"></tbody>
      </table>
    </div>
  </div>

  <script>
    async function api(url, opts) {
      const res = await fetch(url, opts);
      if (!res.ok) throw new Error(await res.text());
      return res.json();
    }

    async function waAction(path) {
      await api(path, { method: 'POST' });
      setTimeout(refreshAll, 800);
    }

    async function copySessionBackup() {
      try {
        const data = await api('/admin/api/session-backup');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(data.token);
          alert('Session backup copied! Paste it into Railway Variable WA_SESSION_B64 so redeploys stay logged in.');
        } else {
          prompt('Copy this WA_SESSION_B64 value:', data.token);
        }
      } catch (e) {
        alert('Connect WhatsApp first before copying session backup.');
      }
    }

    async function saveDefaultExpiry() {
      const val = document.getElementById('defaultExpiry').value;
      await api('/admin/api/default-expiry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultExpiry: val }),
      });
      refreshAll();
    }

    async function toggleTrialBanner(show) {
      await api('/admin/api/trial-banner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ showTrialBanner: Boolean(show) }),
      });
      refreshAll();
    }

    async function updateLicense(installId, patch) {
      await api('/admin/api/license', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ installId, ...patch }),
      });
      refreshAll();
    }

    function formatIST(iso) {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return String(iso);
      return d.toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      }) + ' IST';
    }

    let pollTimer = null;

    async function refreshAll() {
      const data = await api('/admin/api/state');
      const wa = data.wa || await api('/status');

      const badge = document.getElementById('waBadge');
      badge.textContent = wa.status;
      badge.className = 'badge ' + (wa.status === 'connected' ? 'ok' : (wa.status === 'qr_required' ? 'warn' : 'err'));
      document.getElementById('waInfo').textContent =
        wa.phone ? ('Connected number: ' + wa.phone) : (wa.message || 'Not connected');

      const qrBox = document.getElementById('qrBox');
      if (wa.qrDataUrl) {
        qrBox.style.display = 'block';
        document.getElementById('qrImg').src = wa.qrDataUrl;
      } else {
        qrBox.style.display = 'none';
      }

      if (wa.status === 'connecting' || wa.status === 'qr_required') {
        if (!pollTimer) pollTimer = setInterval(refreshAll, 3000);
      } else if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }

      document.getElementById('defaultExpiry').value = data.defaultExpiry || '';
      document.getElementById('showTrialBanner').checked = data.showTrialBanner !== false;

      const dBody = document.getElementById('devicesBody');
      const entries = Object.entries(data.licenses || {});
      dBody.innerHTML = entries.length === 0
        ? '<tr><td colspan="5" class="sub">No devices registered yet.</td></tr>'
        : entries.map(([id, rec]) => {
            const st = !rec.active ? '<span class="badge err">Revoked</span>'
              : (rec.unlimited ? '<span class="badge ok">Paid / Unlimited</span>' : '<span class="badge warn">Trial</span>');
            return \`<tr>
              <td><b>\${id}</b><div class="sub">\${rec.note || ''}</div></td>
              <td>\${st}</td>
              <td><input type="date" id="exp-\${id}" value="\${rec.expiresAt || ''}" /></td>
              <td class="sub">\${formatIST(rec.lastSeen)}</td>
              <td class="row">
                <button class="sec" onclick="updateLicense('\${id}', { expiresAt: document.getElementById('exp-\${id}').value, active: true })">Set Date</button>
                <button class="ok" onclick="updateLicense('\${id}', { unlimited: true, active: true, note: 'Paid' })">Mark Paid</button>
                <button class="danger" onclick="updateLicense('\${id}', { active: \${!rec.active} })">\${rec.active ? 'Revoke' : 'Enable'}</button>
              </td>
            </tr>\`;
          }).join('');

      const lBody = document.getElementById('logsBody');
      const logs = data.logs || [];
      lBody.innerHTML = logs.length === 0
        ? '<tr><td colspan="5" class="sub">No WhatsApp messages logged yet.</td></tr>'
        : logs.slice(0, 50).map((l) => \`<tr>
            <td class="sub">\${formatIST(l.timestamp)}</td>
            <td>\${l.type || 'text'}</td>
            <td>\${l.phone || ''}</td>
            <td><span class="badge \${l.status === 'sent' ? 'ok' : 'err'}">\${l.status}</span></td>
            <td>\${l.error ? ('<span style="color:#f87171">' + l.error + '</span>') : (l.preview || '')}</td>
          </tr>\`).join('');
    }

    refreshAll();
  </script>
</body>
</html>`;
}

module.exports = { renderAdminPage };
