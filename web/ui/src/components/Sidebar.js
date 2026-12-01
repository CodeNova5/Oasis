import { useState } from 'preact/hooks';
import { html } from 'htm/preact';
import { NAV_GROUPS } from '../navigation.js';

function Icon({ children, size = 20 }) {
  return html`
    <svg
      width=${size}
      height=${size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      ${children}
    </svg>
  `;
}

const icons = {
  overview: html`<${Icon}>
    <path d="M3 12h3l2.5-6 4 12 3-6H21" />
  <//>`,
  saver: html`<${Icon}>
    <path d="M12 3 5 6v5.4c0 4.2 2.8 7.4 7 8.6 4.2-1.2 7-4.4 7-8.6V6z" />
    <path d="M9.4 11.9l1.8 1.8 3.4-3.6" />
  <//>`,
  history: html`<${Icon}>
    <path d="M4 20V11" />
    <path d="M10 20V4" />
    <path d="M16 20v-6" />
    <path d="M22 20H2" />
  <//>`,
  rules: html`<${Icon}>
    <path d="M4 7h10" /><circle cx="17" cy="7" r="3" />
    <path d="M20 17H10" /><circle cx="7" cy="17" r="3" />
  <//>`,
  activity: html`<${Icon}>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M8 8h8M8 12h8M8 16h5" />
  <//>`,
  settings: html`<${Icon}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  <//>`,
  plugins: html`<${Icon}>
    <path d="M12 22v-5" />
    <path d="M9 8V2M15 8V2" />
    <path d="M18 8v4a6 6 0 0 1-12 0V8z" />
  <//>`,
  power: html`<${Icon} size=${18}>
    <path d="M18.4 6.6a9 9 0 1 1-12.8 0" />
    <path d="M12 2v10" />
  <//>`,
  search: html`<${Icon} size=${16}>
    <circle cx="10.8" cy="10.8" r="6.3" />
    <path d="m16 16 4 4" />
  <//>`,
  gauge: html`<${Icon}>
    <path d="M4.9 19a9 9 0 1 1 14.2 0" />
    <path d="M12 13l4-4" />
  <//>`,
  down: html`<${Icon}>
    <path d="M12 4v16" /><path d="M6 14l6 6 6-6" />
  <//>`,
  up: html`<${Icon}>
    <path d="M12 20V4" /><path d="M6 10l6-6 6 6" />
  <//>`,
  applications: html`<${Icon}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M8 8h8M8 12h5" />
  <//>`,
  connections: html`<${Icon}>
    <circle cx="6" cy="12" r="3" /><circle cx="18" cy="6" r="3" />
    <circle cx="18" cy="18" r="3" /><path d="m9 11 6-4M9 13l6 4" />
  <//>`,
  firewall: html`<${Icon}>
    <path d="M12 3 5 6v5.4c0 4.2 2.8 7.4 7 8.6 4.2-1.2 7-4.4 7-8.6V6z" />
    <path d="M9 10h6M9 13h6" />
  <//>`,
  devices: html`<${Icon}>
    <rect x="3" y="4" width="13" height="11" rx="1.5" />
    <path d="M7 20h5M9.5 15v5M19 8h2v12h-6v-2" />
  <//>`,
};

function NavIcon({ name }) {
  return html`
    <span class="nav-icon">${icons[name] || icons.rules}</span>
  `;
}

function matches(query, label) {
  return label.toLocaleLowerCase().includes(query);
}

function NavigationItem({ item, activePage, onNavigate, query }) {
  const isCurrent = item.route === activePage;
  const childMatches = (item.children || []).filter((child) => (
    !query || matches(query, child.label) || matches(query, item.label)
  ));
  const showChildren = childMatches.length > 0 && (!query || isCurrent || item.id === 'datasaver');
  const active = isCurrent || (item.children || []).some((child) => child.route === activePage);
  const disabled = !item.route;

  return html`
    <li class="nav-entry">
      <button
        type="button"
        class=${`nav-link${active ? ' is-active' : ''}${disabled ? ' is-unavailable' : ''}`}
        aria-current=${isCurrent ? 'page' : undefined}
        aria-disabled=${disabled ? 'true' : undefined}
        title=${disabled ? `${item.label} is not available yet` : item.label}
        disabled=${disabled}
        onClick=${item.route ? () => onNavigate(item.route) : undefined}
      >
        <${NavIcon} name=${item.icon} />
        <span class="nav-label">${item.label}</span>
        ${disabled ? html`<span class="nav-unavailable">Soon</span>` : null}
      </button>
      ${showChildren
        ? html`<ul class="nav-children" aria-label=${`${item.label} pages`}>
            ${childMatches.map((child) => html`
              <li key=${child.id}>
                <button
                  type="button"
                  class=${`nav-child${activePage === child.route ? ' is-active' : ''}`}
                  aria-current=${activePage === child.route ? 'page' : undefined}
                  onClick=${() => onNavigate(child.route)}
                >
                  ${child.label}
                </button>
              </li>
            `)}
          </ul>`
        : null}
    </li>
  `;
}

export function Sidebar({ paused, onTogglePause, activePage, onNavigate }) {
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLocaleLowerCase();
  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => (
      !query
      || matches(query, item.label)
      || (item.children || []).some((child) => matches(query, child.label))
    )),
  })).filter((group) => group.items.length > 0);

  return html`
    <aside class="sidebar-rail">
      <a class="sidebar-brand" href="#overview" onClick=${(event) => {
        event.preventDefault();
        onNavigate('overview');
      }}>
        <span class="brand-logo" aria-hidden="true">${icons.overview}</span>
        <span class="brand-copy">
          <strong>Oasis</strong>
          <small>Network protection</small>
        </span>
      </a>

      <label class="nav-search">
        <span class="search-mark" aria-hidden="true">${icons.search}</span>
        <input
          type="search"
          value=${filter}
          placeholder="Find a setting"
          aria-label="Filter navigation"
          onInput=${(event) => setFilter(event.currentTarget.value)}
        />
      </label>

      <nav class="sidebar-nav" aria-label="Primary navigation">
        ${visibleGroups.length > 0
          ? visibleGroups.map((group) => html`
              <section class="nav-group" key=${group.label}>
                <h2 class="nav-group-title">${group.label}</h2>
                <ul class="nav-list">
                  ${group.items.map((item) => html`
                    <${NavigationItem}
                      key=${item.id}
                      item=${item}
                      activePage=${activePage}
                      onNavigate=${onNavigate}
                      query=${query}
                    />
                  `)}
                </ul>
              </section>
            `)
          : html`<p class="nav-empty">No matching settings</p>`}
      </nav>

      <div class="sidebar-footer">
        <button
          type="button"
          class=${`monitor-toggle${paused ? ' is-paused' : ''}`}
          aria-pressed=${paused}
          onClick=${onTogglePause}
        >
          <span class="monitor-icon">${icons.power}</span>
          <span class="monitor-copy">
            <strong>${paused ? 'Resume monitoring' : 'Pause monitoring'}</strong>
            <small>${paused ? 'Monitoring is paused' : 'Monitoring is active'}</small>
          </span>
        </button>
      </div>
    </aside>
  `;
}
