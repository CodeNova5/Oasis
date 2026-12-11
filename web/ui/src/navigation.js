export const APP_ROUTES = {
  overview: {
    title: 'Overview',
    section: 'overview',
    breadcrumbs: ['Home', 'Overview'],
  },
  datasaver: {
    title: 'Data Saver',
    section: 'datasaver',
    view: 'overview',
    breadcrumbs: ['Protection', 'Data Saver'],
  },
  'datasaver-decisions': {
    title: 'Interventions',
    section: 'datasaver',
    view: 'decisions',
    breadcrumbs: ['Protection', 'Data Saver', 'Interventions'],
  },
  'datasaver-intervention': {
    title: 'Intervention',
    section: 'datasaver',
    view: 'intervention',
    breadcrumbs: ['Protection', 'Data Saver', 'Interventions'],
  },
  traffic: {
    title: 'Traffic history',
    section: 'traffic',
    breadcrumbs: ['Network', 'Traffic history'],
  },
  applications: {
    title: 'Applications',
    section: 'applications',
    breadcrumbs: ['Network', 'Applications'],
  },
  'application-detail': {
    title: 'Application',
    section: 'application-detail',
    breadcrumbs: ['Network', 'Applications'],
  },
};

export const NAV_GROUPS = [
  {
    label: 'Home',
    items: [{ id: 'overview', label: 'Overview', icon: 'overview', route: 'overview' }],
  },
  {
    label: 'Network',
    items: [
      { id: 'traffic', label: 'Traffic history', icon: 'history', route: 'traffic' },
      { id: 'applications', label: 'Applications', icon: 'applications', route: 'applications' },
      { id: 'connections', label: 'Connections', icon: 'connections' },
    ],
  },
  {
    label: 'Protection',
    items: [
      {
        id: 'datasaver',
        label: 'Data Saver',
        icon: 'saver',
        route: 'datasaver',
        children: [
          { id: 'datasaver-overview', label: 'Overview', route: 'datasaver' },
          { id: 'datasaver-decisions', label: 'Interventions', route: 'datasaver-decisions' },
        ],
      },
      { id: 'firewall', label: 'Firewall', icon: 'firewall' },
      { id: 'rules', label: 'Rules', icon: 'rules' },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'activity', label: 'Activity log', icon: 'activity' },
      { id: 'hardware', label: 'Hardware & devices', icon: 'devices' },
      { id: 'plugins', label: 'Plugins', icon: 'plugins' },
      { id: 'settings', label: 'Settings', icon: 'settings' },
    ],
  },
];