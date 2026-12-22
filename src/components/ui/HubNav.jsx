// Hub-wide navigation row, shown under the header on every page.
import { useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useSnapshots } from '../../hooks/hub.js';
import { teamIssues, teamErrorCount } from '../../../hub-core/team.js';
import { inboxRecords, INBOX_DBS } from '../../pages/items/inbox.js';
import { preloadRoute } from '../../routes.jsx';
import { cx } from './primitives.jsx';

// Header tabs (Hub simplification, Dec 2026): six sections, with the item page on Workspace › Items
// at the centre and the Ask box in the header doing most of the finding. Folded in:
//   Cockpit (quick capture, just logged) → Home › Capture
//   Brief (my day, latest movements)     → Triage › My day
//   Actions tracker                      → Registers › Actions
// Old URLs still work. Sections with `tabs` show them as a second row.
export const NAV = [
  {
    to: '/', label: 'Home', end: true, match: ['/cockpit'],
    tabs: [{ to: '/', label: 'Schedule', end: true }, { to: '/cockpit', label: 'Capture' }],
  },
  {
    to: '/triage', label: 'Triage', match: ['/triage', '/brief'],
    tabs: [{ to: '/triage', label: 'Positions', end: true }, { to: '/brief', label: 'My day' }, { to: '/triage/inbox', label: 'To file' }, { to: '/triage/lists', label: 'Old lists' }],
  },
  { to: '/workspace/items', label: 'Workspace', match: ['/workspace'] },
  { to: '/programme', label: 'Programme', match: ['/programme'] },
  {
    to: '/trackers/drawings', label: 'Registers', match: ['/trackers'],
    tabs: [
      { to: '/trackers/drawings', label: 'Drawings' },
      { to: '/trackers/actions', label: 'Actions' },
      { to: '/trackers/rfis', label: 'RFIs' },
      { to: '/trackers/variations', label: 'Variations' },
      { to: '/trackers/finishes-schedule', label: 'Finishes' },
    ],
  },
  { to: '/reports', label: 'Reports', match: ['/reports'] },
];

const inSection = (n, pathname) => (n.end && pathname === n.to) || (!n.end || n.match ? (n.match || [n.to]).some(p => pathname === p || pathname.startsWith(`${p}/`)) : false);

const linkCls = active => cx(
  'min-h-11 px-2.5 sm:px-3 inline-flex items-center gap-1 border-b-2 -mb-px font-mono text-[12px] uppercase tracking-[0.1em] no-underline whitespace-nowrap',
  active ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text-2',
);


// Triage carries a count of Team errors (to-dos or DTs missing what the Team
// page and DT emails need). Warnings and info don't count.
function useTeamErrorCount() {
  const { data } = useSnapshots(['todo', 'team', 'actions']);
  return teamErrorCount(teamIssues(data));
}

const subCls = active => cx(
  'min-h-11 px-3 inline-flex items-center border-b-2 -mb-px text-[14px] no-underline whitespace-nowrap',
  active ? 'border-accent text-text' : 'border-transparent text-muted hover:text-text-2',
);

// Records with no item: what the Triage inbox still has to link or file
function useInboxCount() {
  const { data } = useSnapshots(INBOX_DBS);
  return inboxRecords(data).length;
}

export function HubNav() {
  const teamErrors = useTeamErrorCount();
  const inbox = useInboxCount();
  const { pathname } = useLocation();
  const section = NAV.find(n => inSection(n, pathname));
  // On a phone the rows scroll sideways: keep the current tab in view
  const navRef = useRef(null);
  useEffect(() => {
    navRef.current?.querySelectorAll('[aria-current="page"]').forEach(el => el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' }));
  }, [pathname]);
  return (
    <nav ref={navRef} aria-label="Hub" className="border-t border-line">
      <div className="mx-auto max-w-[1920px] px-4 sm:px-6 flex items-stretch overflow-x-auto sm:overflow-visible">
        {NAV.map(n => (
          <NavLink key={n.to} to={n.to} className={() => linkCls(n === section)} aria-current={n === section ? 'page' : undefined}
            onMouseEnter={() => preloadRoute(n.to)} onFocus={() => preloadRoute(n.to)}>
            {n.label}
            {n.to === '/triage' && inbox > 0 && (
              <span className="ml-1 px-1 border border-accent/50 text-accent font-mono text-[10px] leading-4 tabular-nums" title={`${inbox} records still to file`}>{inbox}</span>
            )}
            {n.to === '/triage' && teamErrors > 0 && (
              <span className="ml-1 px-1 border border-danger/50 text-danger font-mono text-[10px] leading-4 tabular-nums" title={`${teamErrors} Team errors in Triage`}>{teamErrors}</span>
            )}
          </NavLink>
        ))}
      </div>
      {section?.tabs && (
        <div className="border-t border-line bg-bar">
          <div className="mx-auto max-w-[1920px] px-4 sm:px-6 flex items-stretch overflow-x-auto" role="navigation" aria-label={section.label}>
            {section.tabs.map(t => (
              <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => subCls(isActive)} onMouseEnter={() => preloadRoute(t.to)} onFocus={() => preloadRoute(t.to)}>
                {t.label}
              </NavLink>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}
