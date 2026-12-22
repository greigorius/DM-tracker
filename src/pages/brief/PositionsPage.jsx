// Triage (/triage): item positions and blockers for the project picked in the toolbar.
// Old links (Cockpit cards, Brief KPIs) carry ?tab= / ?filter= for the tabbed lists: they go there.
import { Navigate, useLocation, useOutletContext, useSearchParams } from 'react-router-dom';
import { Positions } from './Positions.jsx';

export default function PositionsPage() {
  const { project } = useOutletContext();
  const [params] = useSearchParams();
  const { search } = useLocation();
  if (params.get('tab') || params.get('filter')) return <Navigate to={`/triage/lists${search}`} replace />;
  return <Positions project={project || ''} />;
}
