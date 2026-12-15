/**
 * Help & FAQ for guests and listers: search, two tabs, questions that open on tap.
 * /help?tab=lister opens the lister tab; /help#<id> opens one answer.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { BackHeader, BottomNav, Page, SiteFooter } from '../ui/Shell';
import { loadConfig } from '../ui/pilot';
import { TOPIC_ORDER, visibleHelp, type HelpAudience, type HelpItem } from '../ui/helpContent';

function Answer({ item, open }: { item: HelpItem; open: boolean }) {
  return (
    <details id={item.id} open={open} data-help-item={item.id} className="group rounded-md border border-light-outline-variant bg-light-surface-container-lowest">
      <summary className="list-none cursor-pointer select-none flex items-center justify-between gap-gutter-sm px-gutter-md py-gutter-sm min-h-[48px] font-title text-title-md text-light-on-surface">
        <span>{item.q}</span>
        <Icon name="expand_more" className="text-[22px] text-light-on-surface-variant transition-transform group-open:rotate-180 shrink-0" />
      </summary>
      <div className="px-gutter-md pb-gutter-md flex flex-col gap-gutter-xs font-body text-body-md text-light-on-surface-variant">
        {(() => {
          const out: JSX.Element[] = [];
          let bullets: string[] = [];
          const flush = () => {
            if (bullets.length) out.push(<ul key={`u${out.length}`} className="list-disc pl-gutter-md flex flex-col gap-1">{bullets.map((b) => <li key={b}>{b}</li>)}</ul>);
            bullets = [];
          };
          item.a.forEach((line) => {
            if (line.startsWith('- ')) bullets.push(line.slice(2));
            else {
              flush();
              out.push(<p key={`p${out.length}`}>{line}</p>);
            }
          });
          flush();
          return out;
        })()}
        {item.links && (
          <div className="flex flex-wrap gap-gutter-xs pt-gutter-xs">
            {item.links.map(([label, to]) => (
              <Link key={to} to={to} className="press inline-flex items-center gap-1 min-h-[36px] px-gutter-sm rounded-full bg-light-primary/10 text-light-primary font-label text-label-md">
                {label}
                <Icon name="chevron_right" className="text-[16px]" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </details>
  );
}

export function HelpPage() {
  const [params, setParams] = useSearchParams();
  const { hash } = useLocation();
  const [features, setFeatures] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const openId = hash.replace('#', '');
  const items = useMemo(() => visibleHelp(features, query), [features, query]);
  const fromHash = items.find((item) => item.id === openId)?.audience;
  const tab: HelpAudience = params.get('tab') === 'lister' || (!params.get('tab') && fromHash === 'lister') ? 'lister' : 'seeker';

  useEffect(() => {
    loadConfig().then((config) => setFeatures(config.features));
  }, []);
  useEffect(() => {
    if (openId) document.getElementById(openId)?.scrollIntoView({ block: 'start' });
  }, [openId, items.length]);

  const searching = query.trim().length > 1;
  const shown = searching ? items : items.filter((item) => item.audience === tab);
  const groups = (searching ? [...TOPIC_ORDER.seeker, ...TOPIC_ORDER.lister] : TOPIC_ORDER[tab])
    .map((topic) => [topic, shown.filter((item) => item.topic === topic)] as const)
    .filter(([, list]) => list.length);

  return (
    <Page>
      <BackHeader title="Help & FAQ" />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md" data-help>
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-sm text-light-on-surface">How can we help?</h1>
          <label className="relative">
            <span className="sr-only">Search help</span>
            <Icon name="search" className="absolute left-gutter-sm top-1/2 -translate-y-1/2 text-[20px] text-light-on-surface-variant" />
            <input name="helpSearch" type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search, for example: badge, scam, photos" className="w-full min-h-[48px] pl-[44px] pr-gutter-sm rounded-full border border-light-outline bg-light-surface-container-lowest font-body text-body-lg" />
          </label>
        </div>
        {!searching && (
          <div role="tablist" className="grid grid-cols-2 gap-gutter-xs">
            {(['seeker', 'lister'] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setParams(key === 'lister' ? { tab: 'lister' } : {}, { replace: true })}
                className={`press min-h-[48px] rounded font-label text-label-lg inline-flex items-center justify-center gap-gutter-xs ${tab === key ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-low text-light-on-surface-variant'}`}
              >
                <Icon name={key === 'seeker' ? 'search' : 'add_home'} className="text-[20px]" />
                {key === 'seeker' ? 'Finding a place' : 'Posting a place'}
              </button>
            ))}
          </div>
        )}
        {searching && <p className="font-body text-body-md text-light-on-surface-variant" data-help-count>{shown.length ? `${shown.length} answer${shown.length > 1 ? 's' : ''} for “${query.trim()}”` : `No answers for “${query.trim()}”. Try another word, or send us feedback.`}</p>}
        {groups.map(([topic, list]) => (
          <section key={topic} className="flex flex-col gap-gutter-xs" aria-label={topic}>
            <h2 className="font-label text-label-lg text-light-on-surface-variant uppercase tracking-wide">{topic}</h2>
            {list.map((item) => <Answer key={item.id} item={item} open={item.id === openId || (searching && shown.length <= 3)} />)}
          </section>
        ))}
        <section className="p-gutter-md rounded-md bg-light-surface-container-low flex flex-col gap-gutter-xs">
          <h2 className="font-title text-title-md text-light-on-surface">Still need help?</h2>
          <p className="font-body text-body-md text-light-on-surface-variant">Tell us what happened and MonKpa staff will look at it.</p>
          <div className="flex flex-wrap gap-gutter-xs">
            <Link to="/feedback?from=/help" className="press min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md inline-flex items-center">Send feedback</Link>
            <Link to="/safety" className="press min-h-[44px] px-gutter-md rounded border border-light-outline font-label text-label-md inline-flex items-center">Safety Centre</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}
