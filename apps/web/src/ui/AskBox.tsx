/**
 * AI search (feature.ai_search): ask in plain words. The question becomes ordinary filters (shown
 * back as chips); the results are the normal search over real listings.
 */
import { useState, type FormEvent } from 'react';
import type { SetURLSearchParams } from 'react-router-dom';
import { ApiError, askSearch, type AskAnswer } from '../api';
import { Icon } from './Icon';
import { useFeature } from './pilot';

const ASK_KEYS = ['q', 'category', 'bedrooms', 'priceMin', 'priceMax', 'currency', 'dealType', 'waterSource', 'power', 'kitchen', 'bathroomType', 'communityId', 'districtId', 'countyId', 'furnished', 'hasFence', 'verifiedOnly', 'cursor'];

export function AskBox({ setParams }: { setParams: SetURLSearchParams }) {
  const on = useFeature('ai_search');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AskAnswer | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!on) return null;
  const ask = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await askSearch(question);
      setAnswer(result);
      setParams((current) => {
        const next = new URLSearchParams(current);
        for (const key of ASK_KEYS) next.delete(key);
        // Nothing understood: search the words themselves.
        const params = result.matched ? result.params : { q: result.question };
        for (const [key, value] of Object.entries(params)) next.set(key, value);
        if (!next.get('category')) next.set('category', 'all');
        return next;
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="flex flex-col gap-gutter-xs p-gutter-sm rounded-md border border-light-outline-variant bg-light-surface-container-lowest" aria-label="Ask in your own words" data-ask>
      <form onSubmit={(event) => void ask(event)} className="flex gap-gutter-xs">
        <input name="ask" value={question} onChange={(event) => setQuestion(event.target.value)} placeholder="Ask in your own words: 2 bedroom in Sinkor under $200" className="flex-1 min-h-[44px] px-gutter-sm rounded border border-light-outline font-body text-body-md" />
        <button type="submit" disabled={busy || question.trim().length < 3} className="press min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md inline-flex items-center gap-gutter-xs disabled:opacity-50">
          <Icon name="smart_toy" className="text-[18px]" /> Ask
        </button>
      </form>
      {error && <p role="alert" className="font-body text-body-sm text-light-error">{error}</p>}
      {answer && (
        <div className="flex flex-wrap items-center gap-gutter-xs font-body text-body-sm" data-ask-answer>
          {answer.matched ? (
            <>
              <span className="text-light-on-surface-variant">Searching for:</span>
              {answer.labels.map((label) => (
                <span key={label} className="px-gutter-xs py-0.5 rounded-full bg-light-primary-container text-light-on-primary-container font-label text-label-sm">{label}</span>
              ))}
            </>
          ) : (
            <span className="text-light-on-surface-variant">No filters understood, so these are listings that use your words.</span>
          )}
          {answer.ignored.length > 0 && <span className="text-light-on-surface-variant">Not used: {answer.ignored.join(', ')}</span>}
        </div>
      )}
      <p className="font-body text-body-sm text-light-on-surface-variant">Results are real listings only. Change any filter below if we read you wrong.</p>
    </section>
  );
}
