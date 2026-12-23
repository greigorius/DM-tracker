// Write routes: Notion writes that patch the snapshot, plus sync-now.
import { createAction, createCoordinationItem, createSupplier, taskToAction, createMeeting, createRfi, createVariation, updateItem, updateRecord, trashRecord, actionToTask, mergeDuplicate, dismissDuplicate } from './write.js';
import { runSync, triggerFullRebuild } from './sync.js';
import { getViews, saveViews } from './views.js';
import { previewTeamEmails, sendTeamEmails } from './team-email.js';
import { getBicPlan, applyBic } from './item-bic-sync.js';
import { getDuePlan, applyDue } from './due-dates-sync.js';
import { getStatusPlan, applyStatus } from './item-status-sync.js';
import { updateProgrammeItem, updateProgrammeProject } from './programme/sync.js';
import { applyItemProgramme, previewItemProgramme } from './programme/dates-write.js';
import { issueBaseline } from './programme/baseline-write.js';
import { getPositions, startPositions, decide, editLine } from './positions.js';
import { getHours, startHours } from './hours.js';
import { startAsk, getAsk } from './ask.js';

export const writeRoutes = [
  ['POST', /^\/api\/actions\/?$/, ({ body }) => createAction(body)],
  ['POST', /^\/api\/rfis\/?$/, ({ body }) => createRfi(body)],
  ['POST', /^\/api\/variations\/?$/, ({ body }) => createVariation(body)],
  ['POST', /^\/api\/todo\/([^/]+)\/to-action\/?$/, ({ body, params }) => taskToAction(params[0], body)],
  ['POST', /^\/api\/actions\/([^/]+)\/to-task\/?$/, ({ body, params }) => actionToTask(params[0], body)],
  ['POST', /^\/api\/meetings\/?$/, ({ body }) => createMeeting(body)],
  ['POST', /^\/api\/suppliers\/?$/, ({ body }) => createSupplier(body)],
  ['POST', /^\/api\/items\/coordination\/?$/, ({ body }) => createCoordinationItem(body)],
  ['PATCH', /^\/api\/items\/([^/]+)\/?$/, ({ body, params }) => updateItem(params[0], body)],
  ['PATCH', /^\/api\/records\/([a-z]+)\/([^/]+)\/?$/, ({ body, params }) => updateRecord(params[0], params[1], body)],
  ['POST', /^\/api\/records\/([a-z]+)\/([^/]+)\/trash\/?$/, ({ params }) => trashRecord(params[0], params[1])],
  ['POST', /^\/api\/records\/([a-z]+)\/([^/]+)\/restore\/?$/, ({ params }) => trashRecord(params[0], params[1], true)],
  ['POST', /^\/api\/duplicates\/merge\/?$/, ({ body }) => mergeDuplicate(body)],
  ['POST', /^\/api\/duplicates\/dismiss\/?$/, ({ body }) => dismissDuplicate(body)],
  // Saved register views (Registers → Views menu)
  ['GET', /^\/api\/views\/?$/, () => getViews()],
  ['POST', /^\/api\/views\/?$/, ({ body }) => saveViews(body)],
  ['POST', /^\/api\/team\/email\/preview\/?$/, ({ body }) => previewTeamEmails(body)],
  ['POST', /^\/api\/team\/email\/send\/?$/, ({ body }) => sendTeamEmails(body)],
  ['GET', /^\/api\/item-bic\/plan\/?$/, () => getBicPlan()],
  ['GET', /^\/api\/due-dates\/plan\/?$/, () => getDuePlan()],
  ['POST', /^\/api\/due-dates\/apply\/?$/, ({ body }) => applyDue({ keys: body?.keys, deadline: Date.now() + 8000 })],
  ['POST', /^\/api\/item-bic\/apply\/?$/, ({ body }) => applyBic({ ids: body?.ids, deadline: Date.now() + 8000 })],
  // Derived Item Status (same rules as the item-status functions): review and apply from Triage
  ['GET', /^\/api\/item-status\/plan\/?$/, () => getStatusPlan()],
  ['POST', /^\/api\/item-status\/apply\/?$/, ({ body }) => applyStatus({ ids: body?.ids, deadline: Date.now() + 8000 })],
  // Programme (Scheduling Tool engine): Adj dates to write, apply, and item / project inputs
  ['PATCH', /^\/api\/programme\/items\/([^/]+)\/?$/, ({ body, params }) => updateProgrammeItem(params[0], body)],
  ['PATCH', /^\/api\/programme\/projects\/([^/]+)\/?$/, ({ body, params }) => updateProgrammeProject(params[0], body)],
  // Programme Dates (new engine): Items page editor — preview and apply one item's draft
  ['POST', /^\/api\/programme\/dates\/items\/([^/]+)\/preview\/?$/, ({ body, params }) => previewItemProgramme(params[0], body)],
  ['POST', /^\/api\/programme\/dates\/items\/([^/]+)\/?$/, ({ body, params }) => applyItemProgramme(params[0], body)],
  // Issue Baseline (Workspace › Items): the dates shown become the baseline; loops until remaining = 0
  ['POST', /^\/api\/programme\/baseline\/?$/, ({ body }) => issueBaseline({ itemIds: body?.itemIds, ref: body?.ref, deadline: Date.now() + 6000 })],
  // Triage › Positions: each live item's position and blocker, from Notion and the meeting notes (Claude)
  ['GET', /^\/api\/positions\/?$/, ({ query }) => getPositions(query.get('project'))],
  ['POST', /^\/api\/positions\/run\/?$/, ({ body }) => startPositions(body?.projectId)],
  ['POST', /^\/api\/positions\/decide\/?$/, ({ body }) => decide(body)],
  ['POST', /^\/api\/positions\/edit\/?$/, ({ body }) => editLine(body)],
  ['GET', /^\/api\/hours\/?$/, ({ query }) => getHours(query.get('project'))],
  ['POST', /^\/api\/hours\/refresh\/?$/, ({ body }) => startHours(body?.projectId, { full: !!body?.full })],
  ['POST', /^\/api\/ask\/?$/, ({ body }) => startAsk(body)],
  ['GET', /^\/api\/ask\/([0-9a-f-]{36})\/?$/, ({ params }) => getAsk(params[0])],
  // Interactive refresh: incremental only, short budget. Full rebuilds run in the background function.
  // DBs that need a full rebuild (first deploy, mapper change) are handed to the background job.
  ['POST', /^\/api\/sync-now\/?$/, async ({ query }) => {
    const run = await runSync({ budgetMs: Number(query.get('budget')) || 8000, allowFull: false });
    if (run.needsFull?.length) run.rebuilding = await triggerFullRebuild();
    return run;
  }],
];
