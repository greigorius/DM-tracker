// Reports › Project summary: one line per live item — where it is, what's next and when, on or
// off programme, its position and blocker (from Inbox › Current position) and who has it.
// The "Item positions and blockers" list as a table, with a Copy table pop-out for email.
import { useNavigate, useOutletContext } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { SkeletonRows } from '../../components/ui/index.js';
import { ToolbarButton } from '../../components/ui/table.jsx';
import { TablePopup, SectionsView } from '../../components/TablePopup.jsx';
import { useStored } from '../brief/shared.jsx';
import { projectSummary } from '../../../hub-core/meeting-reports.js';
import { useReportData, PickProject, PositionsNote, chip, ukDay } from './shared.jsx';

const GROUPS = [['blocked', 'Blocked first'], ['programme', 'Off programme first'], ['with', 'By who has it'], ['none', 'A–Z']];

function Controls({ group, setGroup, blockedOnly, setBlockedOnly, outside, setOutside, customer }) {
  return (
    <>
      {GROUPS.map(([k, l]) => <button key={k} type="button" aria-pressed={group === k} onClick={() => setGroup(k)} className={chip(group === k)}>{l}</button>)}
      <span className="mx-1 w-px h-6 bg-line" />
      <button type="button" aria-pressed={blockedOnly} onClick={() => setBlockedOnly(!blockedOnly)} className={chip(blockedOnly)}>Blocked only</button>
      <button type="button" aria-pressed={outside} onClick={() => setOutside(!outside)} className={chip(outside)} title="Show items with the DM or DTs as sitting with the customer company">With = {customer || 'customer'}</button>
    </>
  );
}

export default function ProjectSummaryPage() {
  const { project } = useOutletContext();
  const nav = useNavigate();
  const r = useReportData(project);
  const [group, setGroup] = useStored('hub.reports.summary.group', 'blocked');
  const [blk, setBlk] = useStored('hub.reports.summary.blocked', '');
  const [out, setOut] = useStored('hub.reports.summary.outside', '1');
  const [popup, setPopup] = useState(false);
  if (!project) return <PickProject />;
  if (r.isPending || !r.d) return <SkeletonRows rows={10} />;
  const opts = { group, blockedOnly: blk === '1', outside: out === '1' };
  const sections = projectSummary(r.d, opts);
  const ctl = { group, setGroup, blockedOnly: blk === '1', setBlockedOnly: v => setBlk(v ? '1' : ''), outside: out === '1', setOutside: v => setOut(v ? '1' : ''), customer: r.customer };
  const name = r.project?.title || 'Project';
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Controls {...ctl} />
        <ToolbarButton className="ml-auto" onClick={() => setPopup(true)}><Copy size={14} aria-hidden="true" /> Copy table…</ToolbarButton>
      </div>
      <PositionsNote positions={r.positions} />
      <SectionsView sections={sections} onRow={row => nav(`/?item=${row._id}`)} />
      {popup && (
        <TablePopup sections={sections} label="Project summary" heading={name} subtitle={ukDay(r.today)} storeKey="summary"
          intro={`Hi all,\n\nPlease see below each item's current position and blockers on ${name}.`}
          extra={<Controls {...ctl} />} onClose={() => setPopup(false)} />
      )}
    </div>
  );
}
