// Route table with code splitting. The Cockpit is eager; every other page is
// a lazy chunk that can be preloaded on hover (preloadRoute).

import { lazy } from 'react';

const lazyPage = loader => Object.assign(lazy(loader), { preload: loader });

export const pages = {
  briefLayout: lazyPage(() => import('./pages/brief/BriefLayout.jsx')),
  dailyBrief: lazyPage(() => import('./pages/brief/DailyBrief.jsx')),
  brief: lazyPage(() => import('./pages/brief/BriefPage.jsx')),
  triage: lazyPage(() => import('./pages/brief/TriagePage.jsx')),
  inbox: lazyPage(() => import('./pages/items/InboxPage.jsx')),
  positions: lazyPage(() => import('./pages/brief/PositionsPage.jsx')),
  projectSummary: lazyPage(() => import('./pages/reports/ProjectSummaryPage.jsx')),
  agendas: lazyPage(() => import('./pages/reports/AgendasPage.jsx')),
  time: lazyPage(() => import('./pages/reports/TimePage.jsx')),
  inboxTriage: lazyPage(() => import('./pages/brief/InboxTriagePage.jsx')),
  trackers: lazyPage(() => import('./pages/trackers/TrackersPage.jsx')),
  tasks: lazyPage(() => import('./pages/TasksPage.jsx')),
  actions: lazyPage(() => import('./pages/actions/ActionsPage.jsx')),
  team: lazyPage(() => import('./pages/team/TeamPage.jsx')),
  programme: lazyPage(() => import('./pages/programme/ProgrammePage.jsx')),
  itemSchedule: lazyPage(() => import('./pages/items/ItemTrackerPage.jsx')),
  teamLens: lazyPage(() => import('./pages/workspace/TeamLens.jsx')),
  projectsLens: lazyPage(() => import('./pages/workspace/ProjectsLens.jsx')),
  suppliersLens: lazyPage(() => import('./pages/workspace/SuppliersLens.jsx')),
  rfis: lazyPage(() => import('./pages/RFIsPage.jsx')),
  variations: lazyPage(() => import('./pages/VariationsPage.jsx')),
  finishes: lazyPage(() => import('./pages/FinishesPage.jsx')),
  drawings: lazyPage(() => import('./pages/DrawingsPage.jsx')),
  reports: lazyPage(() => import('./pages/ReportsPage.jsx')),
  home: lazyPage(() => import('./pages/home/HomePage.jsx')),
};

// path → page, used by App and by preloadRoute
export const ROUTES = [
  ['/', pages.home],
  ['/trackers', pages.trackers],
  ['/trackers/team', pages.trackers],
  ['/trackers/suppliers', pages.trackers],
  ['/trackers/external', pages.trackers],
  ['/registers/drawings', pages.drawings],
  ['/registers/rfis', pages.rfis],
  ['/registers/variations', pages.variations],
  ['/registers/finishes', pages.finishes],
  ['/programme', pages.programme],
  ['/programme/:projectId', pages.programme],
  ['/reports/more', pages.reports],
];


export function preloadRoute(path) {
  const layout = () => pages.briefLayout.preload().catch(() => {});
  if (path === '/inbox') { layout(); pages.inboxTriage.preload().catch(() => {}); return; }
  if (path === '/inbox/position') { layout(); pages.positions.preload().catch(() => {}); return; }
  if (path === '/reports') { layout(); pages.brief.preload().catch(() => {}); return; }
  if (path === '/reports/summary') { layout(); pages.projectSummary.preload().catch(() => {}); return; }
  if (path === '/reports/agendas') { layout(); pages.agendas.preload().catch(() => {}); return; }
  if (path === '/reports/time') { layout(); pages.time.preload().catch(() => {}); return; }
  const hit = ROUTES.find(([p]) => p === path);
  hit?.[1].preload?.().catch(() => {});
}
