// Inbox › Current position (/inbox/position): where each item stands and what's blocking it, for the
// project picked in the toolbar, worked out by Claude from Notion and the meeting notes.
import { useOutletContext } from 'react-router-dom';
import { Positions } from './Positions.jsx';

export default function PositionsPage() {
  const { project } = useOutletContext();
  return <Positions project={project || ''} />;
}
