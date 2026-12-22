// Inbox › Triage (/inbox): everything still to sort, top to bottom.
//   1. To triage: loose notes and actions, and what the meeting notes suggest, one line each
//      (TriageQueue.jsx): item, who, due, tick to file or bin it.
//   2. Other records still missing something: RFIs, variations, to-dos, and actions on an item
//      without a ball in court or due (InboxPage, the old "To file").
import { useOutletContext } from 'react-router-dom';
import { usePositions } from '../../hooks/hub.js';
import { TriageQueue } from './TriageQueue.jsx';
import InboxPage from '../items/InboxPage.jsx';

export default function InboxTriagePage() {
  const { project } = useOutletContext();
  const { data: doc } = usePositions(project || '');
  return (
    <div className="flex flex-col gap-6">
      <TriageQueue doc={doc || null} project={project || ''} />
      <section className="flex flex-col gap-3">
        <h2 className="m-0 text-[15px] font-semibold text-text">Other records missing something</h2>
        <InboxPage withoutLoose />
      </section>
    </div>
  );
}
