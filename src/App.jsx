import { Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { ROUTES, pages } from './routes.jsx';

const { briefLayout: BriefLayout, dailyBrief: DailyBrief, brief: BriefPage, positions: PositionsPage, inboxTriage: InboxTriagePage, projectSummary: ProjectSummaryPage, agendas: AgendasPage, time: TimePage } = pages;
import { SkeletonRows } from './components/ui/index.js';

function PageFallback() {
  return (
    <div className="hub">
      <div className="bg-bar border-b border-line h-16" />
      <div className="mx-auto max-w-[1920px] px-4 sm:px-6 py-6"><SkeletonRows rows={8} /></div>
    </div>
  );
}

function KeepQuery({ to }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

// Timeline became the Programme page's Table tab
function TimelineRedirect() {
  const { projectId } = useParams();
  return <Navigate to={`/programme/${projectId}?tab=table`} replace />;
}

// The project and client pages were retired (Nov 2026): every tab has a project filter
function ProjectRedirect() {
  const { projectId } = useParams();
  return <Navigate to={`/programme/${projectId}`} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route element={<BriefLayout title="Inbox" subtitle="Sort every loose note, action and record onto its item" />}>
            <Route path="/inbox" element={<InboxTriagePage />} />
          </Route>
          <Route element={<BriefLayout title="Current position" subtitle="Where each item stands and what's blocking it, from Notion and the meeting notes" />}>
            <Route path="/inbox/position" element={<PositionsPage />} />
          </Route>
          <Route element={<BriefLayout title="Reports" subtitle="What needs you, and the latest movements across the Hub" />}>
            <Route path="/reports" element={<BriefPage />} />
            <Route path="/brief/classic" element={<DailyBrief />} />
          </Route>
          <Route element={<BriefLayout title="Project summary" subtitle="Each item's position, blocker and programme, ready to copy into an email" />}>
            <Route path="/reports/summary" element={<ProjectSummaryPage />} />
          </Route>
          <Route element={<BriefLayout title="Agendas" subtitle="The project's open records, cut for the meeting you're in" />}>
            <Route path="/reports/agendas" element={<AgendasPage />} />
          </Route>
          <Route element={<BriefLayout title="Time" subtitle="Hours against allocation, and where the programme is moving" />}>
            <Route path="/reports/time" element={<TimePage />} />
          </Route>
          {ROUTES.map(([path, Page]) => <Route key={path} path={path} element={<Page />} />)}

          {/* Old paths (Hub simplification, Dec 2026: Home · Inbox · Trackers · Registers · Reports) */}
          <Route path="/cockpit" element={<KeepQuery to="/" />} />
          <Route path="/brief" element={<KeepQuery to="/reports" />} />
          <Route path="/brief/triage" element={<Navigate to="/inbox" replace />} />
          <Route path="/triage" element={<Navigate to="/inbox" replace />} />
          <Route path="/triage/inbox" element={<Navigate to="/inbox" replace />} />
          <Route path="/triage/lists" element={<Navigate to="/inbox" replace />} />
          <Route path="/trackers/actions" element={<KeepQuery to="/trackers" />} />
          <Route path="/trackers/drawings" element={<KeepQuery to="/registers/drawings" />} />
          <Route path="/trackers/rfis" element={<KeepQuery to="/registers/rfis" />} />
          <Route path="/trackers/variations" element={<KeepQuery to="/registers/variations" />} />
          <Route path="/trackers/finishes-schedule" element={<KeepQuery to="/registers/finishes" />} />
          <Route path="/drawings" element={<KeepQuery to="/registers/drawings" />} />
          <Route path="/registers" element={<Navigate to="/registers/drawings" replace />} />
          <Route path="/workspace" element={<Navigate to="/" replace />} />
          <Route path="/workspace/items" element={<KeepQuery to="/" />} />
          <Route path="/workspace/projects" element={<Navigate to="/" replace />} />
          <Route path="/workspace/team" element={<Navigate to="/trackers/team" replace />} />
          <Route path="/workspace/suppliers" element={<Navigate to="/trackers/suppliers" replace />} />
          <Route path="/trackers/item-schedule" element={<KeepQuery to="/" />} />
          <Route path="/trackers/task-schedule" element={<Navigate to="/trackers/team" replace />} />
          <Route path="/trackers/tasks" element={<Navigate to="/trackers/team" replace />} />
          <Route path="/tasks" element={<Navigate to="/trackers/team" replace />} />
          <Route path="/team" element={<Navigate to="/trackers/team" replace />} />
          <Route path="/timeline" element={<Navigate to="/programme?tab=table" replace />} />
          <Route path="/timeline/:projectId" element={<TimelineRedirect />} />
          <Route path="/project/:projectId" element={<ProjectRedirect />} />
          <Route path="/client/:clientId" element={<Navigate to="/programme" replace />} />
          <Route path="/scheduling" element={<Navigate to="/programme" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
