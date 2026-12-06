import { useCallback, useState } from "react";
import {
  Activity,
  AppWindow,
  BarChart3,
  Monitor,
  Network,
  Plug,
  Power,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  ScrollText,
} from "lucide-react";
import { NAV_GROUPS } from "../../navigation.js";

// Same icon roles as the original sidebar, drawn with the lucide set that
// shadcn/ui components use. Sizes match the 20px rail icons.
const ICONS = {
  overview: Activity,
  saver: ShieldCheck,
  history: BarChart3,
  rules: SlidersHorizontal,
  activity: ScrollText,
  settings: Settings,
  plugins: Plug,
  applications: AppWindow,
  connections: Network,
  firewall: Shield,
  devices: Monitor,
};

function NavIcon({ name }) {
  const Icon = ICONS[name] || ICONS.rules;
  return (
    <span className="nav-icon">
      <Icon size={20} strokeWidth={1.7} aria-hidden="true" />
    </span>
  );
}

function matches(query, label) {
  return label.toLocaleLowerCase().includes(query);
}

function NavigationItem({ item, activePage, onNavigate, query }) {
  const isCurrent = item.route === activePage;
  const childMatches = (item.children || []).filter(
    (child) => !query || matches(query, child.label) || matches(query, item.label),
  );
  const showChildren =
    childMatches.length > 0 && (!query || isCurrent || item.id === "datasaver");
  const active =
    isCurrent || (item.children || []).some((child) => child.route === activePage);
  const disabled = !item.route;

  return (
    <li className="nav-entry">
      <button
        type="button"
        className={`nav-link${active ? " is-active" : ""}${disabled ? " is-unavailable" : ""}`}
        aria-current={isCurrent ? "page" : undefined}
        aria-disabled={disabled ? "true" : undefined}
        title={disabled ? `${item.label} is not available yet` : item.label}
        disabled={disabled}
        onClick={item.route ? () => onNavigate(item.route) : undefined}
      >
        <NavIcon name={item.icon} />
        <span className="nav-label">{item.label}</span>
        {disabled ? <span className="nav-unavailable">Soon</span> : null}
      </button>
      {showChildren ? (
        <ul className="nav-children" aria-label={`${item.label} pages`}>
          {childMatches.map((child) => (
            <li key={child.id}>
              <button
                type="button"
                className={`nav-child${activePage === child.route ? " is-active" : ""}`}
                aria-current={activePage === child.route ? "page" : undefined}
                onClick={() => onNavigate(child.route)}
              >
                {child.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

export function Sidebar({ paused, onTogglePause, activePage, onNavigate }) {
  const [filter, setFilter] = useState("");
  const query = filter.trim().toLocaleLowerCase();

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) =>
        !query ||
        matches(query, item.label) ||
        (item.children || []).some((child) => matches(query, child.label)),
    ),
  })).filter((group) => group.items.length > 0);

  const openOverview = useCallback(
    (event) => {
      event.preventDefault();
      onNavigate("overview");
    },
    [onNavigate],
  );

  const BrandIcon = ICONS.overview;

  return (
    <aside className="sidebar-rail">
      <a className="sidebar-brand" href="#overview" onClick={openOverview}>
        <span className="brand-logo" aria-hidden="true">
          <BrandIcon size={20} strokeWidth={1.7} />
        </span>
        <span className="brand-copy">
          <strong>Oasis</strong>
          <small>Network protection</small>
        </span>
      </a>

      <label className="nav-search">
        <span className="search-mark" aria-hidden="true">
          <Search size={16} strokeWidth={1.7} />
        </span>
        <input
          type="search"
          value={filter}
          placeholder="Find a setting"
          aria-label="Filter navigation"
          onChange={(event) => setFilter(event.currentTarget.value)}
        />
      </label>

      <nav className="sidebar-nav" aria-label="Primary navigation">
        {visibleGroups.length > 0 ? (
          visibleGroups.map((group) => (
            <section className="nav-group" key={group.label}>
              <h2 className="nav-group-title">{group.label}</h2>
              <ul className="nav-list">
                {group.items.map((item) => (
                  <NavigationItem
                    key={item.id}
                    item={item}
                    activePage={activePage}
                    onNavigate={onNavigate}
                    query={query}
                  />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <p className="nav-empty">No matching settings</p>
        )}
      </nav>

      <div className="sidebar-footer">
        <button
          type="button"
          className={`monitor-toggle${paused ? " is-paused" : ""}`}
          aria-pressed={paused}
          onClick={onTogglePause}
        >
          <span className="monitor-icon">
            <Power size={18} strokeWidth={1.7} aria-hidden="true" />
          </span>
          <span className="monitor-copy">
            <strong>{paused ? "Resume monitoring" : "Pause monitoring"}</strong>
            <small>{paused ? "Monitoring is paused" : "Monitoring is active"}</small>
          </span>
        </button>
      </div>
    </aside>
  );
}
