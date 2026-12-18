const getUser = () => JSON.parse(localStorage.getItem('hypeup_user') || 'null');

function logout() {
  localStorage.removeItem('hypeup_user');
  location.href = '/index.html';
}

async function api(url, opts = {}) {
  const res = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || data.message || 'Request failed');
  return data;
}

// Crisp monochrome SVG icons (no emojis)
const ICONS = {
  dashboard: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>',
  concerts: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  tickets: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/></svg>',
  manage: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  venues: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/></svg>',
  checkin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="m9 12 2 2 4-4"/></svg>',
  logout: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  sidebar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/></svg>'
};

// Motion.dev (https://motion.dev/) lightweight animation helper
let motionLib = null;
async function getMotion() {
  if (motionLib) return motionLib;
  try {
    motionLib = await import('https://cdn.jsdelivr.net/npm/motion@11/+esm');
  } catch {
    motionLib = null;
  }
  return motionLib;
}

async function animateGroup(selector, opts = {}) {
  const m = await getMotion();
  const els = document.querySelectorAll(selector);
  if (!m || !els.length) return;
  m.animate(
    els,
    { opacity: [0, 1], y: [opts.y ?? 12, 0], scale: [opts.scale ?? 0.985, 1] },
    { duration: opts.duration ?? 0.35, delay: m.stagger(opts.stagger ?? 0.045), easing: [0.22, 1, 0.36, 1] }
  );
}

async function initMotionPage() {
  const m = await getMotion();
  if (!m) return;
  const navLinks = document.querySelectorAll('aside .nav-link');
  if (navLinks.length) {
    m.animate(navLinks, { opacity: [0, 1], x: [-8, 0] }, { duration: 0.28, delay: m.stagger(0.03), easing: 'ease-out' });
  }
  const topbar = document.getElementById('topbar');
  if (topbar) {
    m.animate(topbar, { opacity: [0, 1], y: [-6, 0] }, { duration: 0.3, easing: 'ease-out' });
  }
  animateGroup('.kpi, .card, .auth-box');
}

function toast(msg, type = 'ok') {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'toast-wrap';
    document.body.appendChild(wrap);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  wrap.appendChild(el);
  getMotion().then(m => m && m.animate(el, { opacity: [0, 1], y: [10, 0], scale: [0.95, 1] }, { duration: 0.24, easing: [0.22, 1, 0.36, 1] }));
  setTimeout(() => el.remove(), 3200);
}

function showModal({ title, html, confirmText = 'Confirm', danger = false, onConfirm }) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal-box">
      <h3>${title}</h3>
      <div class="muted" style="margin-bottom:16px">${html}</div>
      <div class="row" style="justify-content:flex-end">
        <button class="sec" id="modalCancel">Cancel</button>
        <button class="${danger ? 'danger' : 'accent'}" id="modalOk">${confirmText}</button>
      </div>
    </div>`;
  document.body.appendChild(backdrop);
  getMotion().then(m => {
    if (!m) return;
    m.animate(backdrop, { opacity: [0, 1] }, { duration: 0.18 });
    m.animate(backdrop.querySelector('.modal-box'), { opacity: [0, 1], scale: [0.94, 1], y: [8, 0] }, { duration: 0.24, easing: [0.22, 1, 0.36, 1] });
  });
  backdrop.querySelector('#modalCancel').onclick = () => backdrop.remove();
  backdrop.onclick = (e) => { if (e.target === backdrop) backdrop.remove(); };
  backdrop.querySelector('#modalOk').onclick = async () => {
    await onConfirm();
    backdrop.remove();
  };
}

function initLayout(activePage, title, subtitle = '', allowedRoles = null) {
  const user = getUser();
  if (!user) return (location.href = '/index.html');
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    location.href = user.role === 'customer' ? '/customer-dashboard.html' : '/dashboard.html';
    return;
  }

  const navByRole = {
    customer: [
      ['customer-dashboard.html', 'Dashboard', ICONS.dashboard],
      ['concerts.html', 'Concerts', ICONS.concerts],
      ['tickets.html', 'My Tickets', ICONS.tickets]
    ],
    organizer: [
      ['dashboard.html', 'Dashboard', ICONS.dashboard],
      ['manage-concerts.html', 'Manage Concerts', ICONS.manage],
      ['venues-artists.html', 'Venues & Artists', ICONS.venues]
    ],
    staff: [
      ['dashboard.html', 'Dashboard', ICONS.dashboard],
      ['checkin.html', 'Staff Check-In', ICONS.checkin]
    ]
  };
  const nav = navByRole[user.role] || navByRole.customer;

  const initials = user.full_name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

  const aside = document.createElement('aside');
  if (localStorage.getItem('hypeup_sidebar_collapsed') === '1') aside.classList.add('collapsed');
  aside.innerHTML = `
    <div>
      <div class="brand">
        <div class="brand-left"><img src="/img/logo.png" alt="HYPE UP" class="brand-text" style="height:64px; width:auto; object-fit:contain" /></div>
        <button class="icon-btn" id="sidebarToggle" title="Toggle sidebar">${ICONS.sidebar}</button>
      </div>
      <div class="nav-group">
        ${nav.map(([href, label, icon]) => `
          <a class="nav-link ${activePage === href ? 'active' : ''}" href="/${href}" title="${label}">
            ${icon}<span>${label}</span>
          </a>`).join('')}
      </div>
    </div>
    <div class="user-panel" title="${user.full_name} (${user.role})">
      <div class="avatar">${initials}</div>
      <div class="user-meta">
        <div class="user-name">${user.full_name}</div>
        <div class="user-role">${user.role}</div>
      </div>
      <button class="icon-btn" title="Sign out" onclick="logout()">${ICONS.logout}</button>
    </div>`;
  document.body.prepend(aside);

  aside.querySelector('#sidebarToggle').onclick = () => {
    aside.classList.toggle('collapsed');
    localStorage.setItem('hypeup_sidebar_collapsed', aside.classList.contains('collapsed') ? '1' : '0');
  };

  const topbar = document.getElementById('topbar');
  if (topbar) {
    topbar.innerHTML = `
      <div>
        <h2>${title}</h2>
        ${subtitle ? `<div class="topbar-sub">${subtitle}</div>` : ''}
      </div>
      <div id="topbarActions" class="row" style="margin:0"></div>`;
  }
  initMotionPage();
}

document.addEventListener('DOMContentLoaded', () => {
  if (document.body.classList.contains('auth-body')) initMotionPage();
});
