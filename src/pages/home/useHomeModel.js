// Shared by Home and its outputs (meeting agenda): the project picker and the
// release-schedule model for the chosen project.
import { useEffect, useMemo } from 'react';
import { useSnapshots } from '../../hooks/hub.js';
import { useProgrammeDates } from '../../hooks/programmeDates.js';
import { useBriefData } from '../brief/shared.jsx';
import { buildDrawingRevs } from '../../../hub-core/drawingRevs.js';
import { homeModel } from '../../../hub-core/home.js';

export const HOME_DBS = ['tasks', 'drawings', 'submissions', 'programme', 'projects', 'variations', 'rfis', 'actions', 'team', 'todo', 'clients'];
const LAST_PROJECT = 'hub.home.project';

export const rememberProject = v => { try { localStorage.setItem(LAST_PROJECT, v); } catch { /* storage off */ } };
const recall = () => { try { return localStorage.getItem(LAST_PROJECT) || ''; } catch { return ''; } };
const countOf = o => parseInt(o.label.match(/\((\d+)\)$/)?.[1], 10) || 0;

/** urlProject: the ?project= value, if any. One project at a time: the URL's, else the last used, else the one with most live items. */
export function useHomeModel(urlProject) {
  const { data: s, isPending } = useSnapshots(HOME_DBS);
  const dates = useProgrammeDates();
  const d = useBriefData('');
  const today = dates.today;

  const options = useMemo(() => d.projectOptions || [], [d.projectOptions]);
  const project = urlProject || recall() || [...options].sort((a, b) => countOf(b) - countOf(a))[0]?.value || '';
  useEffect(() => { if (project) rememberProject(project); }, [project]);
  const projectName = options.find(o => o.value === project)?.label.replace(/\s*\(\d+\)$/, '') || 'Project';

  const revs = useMemo(() => (dates.ctx ? buildDrawingRevs({
    drawings: s.drawings, submissions: s.submissions, programmeRows: s.programme, tasks: s.tasks,
    projects: s.projects, variations: s.variations, rfis: s.rfis, today,
  }) : new Map()), [dates.ctx, s.drawings, s.submissions, s.programme, s.tasks, s.projects, s.variations, s.rfis, today]);
  const model = useMemo(() => (dates.ctx && project ? homeModel({ ctx: dates.ctx, tasks: s.tasks, revs, actions: s.actions, team: s.team, projectId: project, today }) : null),
    [dates.ctx, project, s.tasks, revs, s.actions, s.team, today]);

  // The client company (we work as part of it): shown in place of DM / DT in client-facing outputs
  const projectRow = (s.projects || []).find(p => p.id === project);
  const clientName = (s.clients || []).find(c => (projectRow?.clientIds || []).includes(c.id))?.title || '';

  return { s, d, dates, today, options, project, projectName, clientName, model, revs, loading: isPending || dates.isPending || d.isPending };
}
