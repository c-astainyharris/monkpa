/**
 * Agent portal (feature.agent_portal; off at launch) for property agents: apply, then a lead
 * dashboard across all their listings. Seekers' numbers are never shown, only a stable label.
 */
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ApiError, agentLeadsCsvUrl, applyAgentPortal, decideAgentApplication, getAgentApplications, getAgentLeads, getAgentPortal, type AgentApplication, type AgentLeads, type AgentProfile } from '../api';
import { useAuth } from '../auth';
import { BackHeader, Page, StatusCard } from '../ui/Shell';
import { whenLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';

const problem = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export function AgentPortalPage() {
  const { user, loading } = useAuth();
  const on = useFeature('agent_portal');
  const [me, setMe] = useState<{ agent: AgentProfile | null; liveListings: number; cap: number; agentCap: number } | null>(null);
  const [leads, setLeads] = useState<AgentLeads | null>(null);
  const [days, setDays] = useState(30);
  const [form, setForm] = useState({ businessName: '', licenceNo: '', officeAddress: '' });
  const [error, setError] = useState('');
  const load = useCallback(() => getAgentPortal().then(setMe).catch(() => setMe(null)), []);
  useEffect(() => {
    if (user && on) void load();
  }, [user, on, load]);
  useEffect(() => {
    if (me?.agent?.status === 'approved') getAgentLeads(days).then(setLeads).catch(() => setLeads(null));
  }, [me, days]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/agent-portal" replace />;
  const apply = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      await applyAgentPortal({ businessName: form.businessName, officeAddress: form.officeAddress, ...(form.licenceNo.trim() ? { licenceNo: form.licenceNo.trim() } : {}) });
      void load();
    } catch (e) {
      setError(problem(e, 'Not sent.'));
    }
  };
  const field = 'min-h-[48px] px-gutter-sm rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md';
  const agent = me?.agent;
  return (
    <Page bottom={0}>
      <BackHeader title="Agent portal" fallback="/account" />
      <main className="flex-1 w-full max-w-5xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {!on && <StatusCard icon="storefront" title="The agent portal is not open yet" />}
        {on && me && (!agent || agent.status === 'rejected') && (
          <form onSubmit={(event) => void apply(event)} className="max-w-xl flex flex-col gap-gutter-sm" data-agent-apply>
            <p className="font-body text-body-md">For property agents who manage many listings. Once approved you can keep up to {me.agentCap} listings live and see your leads in one place.</p>
            {agent?.status === 'rejected' && <p role="alert" className="font-body text-body-md text-light-error">Your last application was not approved: {agent.note}</p>}
            <label className="flex flex-col gap-1"><span className="font-label text-label-md">Business name</span><input name="businessName" value={form.businessName} onChange={(event) => setForm({ ...form, businessName: event.target.value })} className={field} /></label>
            <label className="flex flex-col gap-1"><span className="font-label text-label-md">Licence or registration number (if you have one)</span><input name="licenceNo" value={form.licenceNo} onChange={(event) => setForm({ ...form, licenceNo: event.target.value })} className={field} /></label>
            <label className="flex flex-col gap-1"><span className="font-label text-label-md">Office address</span><input name="officeAddress" value={form.officeAddress} onChange={(event) => setForm({ ...form, officeAddress: event.target.value })} className={field} /></label>
            {error && <p role="alert" className="font-body text-body-md text-light-error">{error}</p>}
            <button type="submit" className="min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg">Apply</button>
          </form>
        )}
        {agent?.status === 'pending' && <StatusCard icon="storefront" title="Application being checked">MonKpa checks your business details and calls you. This usually takes a few days.</StatusCard>}
        {agent?.status === 'revoked' && <StatusCard icon="error" title="Agent access removed">{agent.note}</StatusCard>}
        {agent?.status === 'approved' && leads && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
              <h2 className="font-headline text-headline-sm">{agent.businessName}</h2>
              <div className="flex gap-gutter-xs items-center">
                {[7, 30, 90].map((value) => (
                  <button key={value} type="button" aria-pressed={days === value} onClick={() => setDays(value)} className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${days === value ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low'}`}>{value} days</button>
                ))}
                <a href={agentLeadsCsvUrl(days)} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md inline-flex items-center">Download CSV</a>
              </div>
            </div>
            <section className="grid grid-cols-2 md:grid-cols-5 gap-gutter-sm" aria-label="Totals" data-agent-totals>
              {[
                ['Live listings', `${leads.totals.live} / ${me?.cap}`],
                ['People interested', leads.totals.people],
                ['Leads', leads.totals.leads],
                ['Views', leads.totals.views],
                ['Unanswered “still available?”', leads.totals.unansweredAvailability],
              ].map(([label, value]) => (
                <div key={String(label)} className="p-gutter-sm rounded-md border border-light-outline-variant bg-light-surface-container-lowest flex flex-col">
                  <span className="font-headline text-headline-md tabular-nums">{value}</span>
                  <span className="font-body text-body-sm text-light-on-surface-variant">{label}</span>
                </div>
              ))}
            </section>
            <section className="overflow-x-auto rounded-md border border-light-outline-variant bg-light-surface-container-lowest" aria-label="Listings">
              <table className="w-full text-left font-body text-body-sm" data-agent-listings>
                <thead><tr className="text-light-on-surface-variant">{['Listing', 'People', 'Views', 'Saves', 'Numbers seen', 'Calls', 'WhatsApp', 'Chats', 'Still available?', 'Bookings'].map((h) => <th key={h} className="p-gutter-xs">{h}</th>)}</tr></thead>
                <tbody>
                  {leads.listings.map((row) => (
                    <tr key={row.id} className="border-t border-light-outline-variant">
                      <td className="p-gutter-xs"><Link to={`/my-listings/${row.id}/analytics`} className="text-light-primary">{row.title}</Link><span className="block text-light-on-surface-variant">{row.community}</span></td>
                      {[row.people, row.views, row.saves, row.reveals, row.calls, row.whatsapp, row.messages, row.availability, row.bookings].map((value, index) => <td key={index} className="p-gutter-xs tabular-nums">{value}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            <section className="flex flex-col gap-gutter-xs" aria-label="Recent leads">
              <h3 className="font-title text-title-md">Recent leads</h3>
              {leads.recent.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">No leads in this period.</p>}
              <ul className="flex flex-col gap-1" data-agent-recent>
                {leads.recent.map((lead, index) => (
                  <li key={index} className="font-body text-body-sm flex flex-wrap gap-x-gutter-xs">
                    <span className="text-light-on-surface-variant">{whenLabel(lead.at)}</span>
                    <span className="font-label text-label-md">{lead.seeker}</span>
                    <span>{lead.label.toLowerCase()} on</span>
                    <span>{lead.listing}</span>
                  </li>
                ))}
              </ul>
              <p className="font-body text-body-sm text-light-on-surface-variant">MonKpa never shows a seeker's number. The same person keeps the same label, so you can see repeat interest.</p>
            </section>
          </>
        )}
      </main>
    </Page>
  );
}

/** Admins: property-agent applications. */
export function AgentApplicationsSection() {
  const on = useFeature('agent_portal');
  const toast = useToast();
  const [items, setItems] = useState<AgentApplication[] | null>(null);
  const [tab, setTab] = useState<'pending' | 'approved'>('pending');
  const load = useCallback(() => getAgentApplications(tab).then((result) => setItems(result.items)).catch(() => setItems(null)), [tab]);
  useEffect(() => {
    if (on) void load();
  }, [on, load]);
  if (!on || items === null) return null;
  const decide = async (item: AgentApplication, outcome: 'approve' | 'reject' | 'revoke') => {
    const note = outcome === 'approve' ? '' : window.prompt(outcome === 'reject' ? 'Why is the application not approved? The applicant sees this.' : 'Why is agent access removed? The agent sees this.') ?? '';
    if (outcome !== 'approve' && note.trim().length < 3) return;
    try {
      await decideAgentApplication(item.userId, outcome, note.trim() || undefined);
      toast(outcome === 'approve' ? 'Approved' : outcome === 'reject' ? 'Not approved' : 'Access removed');
      void load();
    } catch (e) {
      toast(problem(e, 'Not saved.'));
    }
  };
  return (
    <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md flex flex-col" aria-label="Agent applications">
      <div className="p-gutter-md border-b border-light-outline-variant flex flex-wrap justify-between gap-gutter-sm">
        <div className="flex flex-col">
          <h2 className="font-title text-title-lg">Property agents</h2>
          <span className="font-body text-body-sm text-light-on-surface-variant">Call the agent and check the business before approving. Approved agents may keep more listings live.</span>
        </div>
        <div className="flex gap-gutter-xs" role="tablist">
          {(['pending', 'approved'] as const).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={`min-h-[36px] px-gutter-sm rounded font-label text-label-md ${tab === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low'}`}>{key === 'pending' ? 'Waiting' : 'Approved'}</button>
          ))}
        </div>
      </div>
      <div className="p-gutter-md flex flex-col gap-gutter-sm">
        {items.length === 0 && <p className="font-body text-body-sm text-light-on-surface-variant">{tab === 'pending' ? 'No applications waiting.' : 'No approved agents.'}</p>}
        {items.map((item) => (
          <article key={item.userId} data-agent-application={item.userId} className="p-gutter-sm rounded border border-light-outline-variant flex flex-col gap-1">
            <span className="font-label text-label-md">{item.businessName} · {item.name} · {item.phone}</span>
            <span className="font-body text-body-sm text-light-on-surface-variant">{item.officeAddress}{item.licenceNo ? ` · licence ${item.licenceNo}` : ''} · {item.listings} listings · applied {whenLabel(item.appliedAt)}</span>
            <div className="flex gap-gutter-xs">
              {tab === 'pending' ? (
                <>
                  <button type="button" onClick={() => void decide(item, 'approve')} className="min-h-[36px] px-gutter-sm rounded bg-light-primary text-light-on-primary font-label text-label-md">Approve</button>
                  <button type="button" onClick={() => void decide(item, 'reject')} className="min-h-[36px] px-gutter-sm rounded border border-light-outline font-label text-label-md">Not approved</button>
                </>
              ) : (
                <button type="button" onClick={() => void decide(item, 'revoke')} className="min-h-[36px] px-gutter-sm rounded border border-light-error text-light-error font-label text-label-md">Remove access</button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
