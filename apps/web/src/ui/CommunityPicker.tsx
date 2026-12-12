import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError, addCommunity, type Community } from '../api';
import { Icon } from './Icon';

/** Same folding as the API: lower case, accents and punctuation dropped. */
const fold = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');

type Props = {
  districtId: string;
  communities: Community[];
  value: string;
  onChange: (id: string) => void;
  /** A community the lister added (or an existing one the API matched); the caller adds it to its list. */
  onAdded: (community: Community) => void;
  label: string;
  disabled?: boolean;
  placeholder?: string;
};

/**
 * Community search for the listing form: type to filter by name or local spelling. When the
 * community is not in the list, the lister can add the exact name; it joins the list at once and
 * MonKpa staff check it later.
 */
export function CommunityPicker({ districtId, communities, value, onChange, onAdded, label, disabled, placeholder }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const selected = communities.find((item) => item.id === value);
  const [text, setText] = useState(selected?.name ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const [note, setNote] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Keep the text in step with the chosen community (for example after loading a draft).
  useEffect(() => {
    setText(selected?.name ?? '');
  }, [selected?.id, selected?.name]);
  useEffect(() => {
    setNote(null);
  }, [districtId]);

  // Close when tapping outside.
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const typed = text.trim();
  const matches = useMemo(() => {
    const q = fold(typed);
    if (!q || (selected && typed === selected.name)) return communities.slice(0, 50);
    return communities
      .map((item) => {
        const name = fold(item.name);
        const alias = item.aliases.find((a) => fold(a).includes(q));
        const score = name === q ? 4 : name.startsWith(q) ? 3 : name.includes(q) ? 2 : alias ? 1 : 0;
        return { item, score, alias: score === 1 ? alias : undefined };
      })
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
      .slice(0, 50)
      .map((row) => ({ ...row.item, matchedAlias: row.alias }));
  }, [communities, typed, selected]);

  const exact = communities.some((item) => fold(item.name) === fold(typed) || item.aliases.some((a) => fold(a) === fold(typed)));
  const canAdd = typed.length >= 2 && !exact && !(selected && typed === selected.name);
  const options = matches.length + (canAdd ? 1 : 0);

  const choose = (item: Community) => {
    onChange(item.id);
    setText(item.name);
    setOpen(false);
    setNote(null);
  };

  const add = async () => {
    setAdding(true);
    setNote(null);
    try {
      const result = await addCommunity(districtId, typed);
      onAdded(result.item);
      choose(result.item);
      setNote(
        result.existing
          ? { tone: 'ok', text: `“${result.item.name}” is already in the list, so we chose it.` }
          : { tone: 'ok', text: `“${result.item.name}” was added to the list. MonKpa will check the spelling.` },
      );
    } catch (error) {
      setNote({ tone: 'error', text: error instanceof ApiError ? error.message : 'The community could not be added. Try again.' });
    } finally {
      setAdding(false);
    }
  };

  const onKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActive((index) => Math.min(options - 1, index + 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (active < matches.length) choose(matches[active]);
      else if (canAdd) void add();
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div ref={box} className="relative flex flex-col gap-gutter-xs">
      <label htmlFor={id} className="font-label text-label-md text-light-on-surface-variant">
        {label}
      </label>
      <div className="relative flex items-center">
        <Icon name="search" className="absolute left-gutter-sm text-light-on-surface-variant text-[18px] pointer-events-none" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={text}
          placeholder={placeholder ?? 'Type to search, e.g. Red Light'}
          onFocus={() => setOpen(true)}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setActive(0);
            if (value) onChange('');
          }}
          onKeyDown={onKey}
          className="w-full min-h-[44px] pl-[38px] pr-[38px] rounded bg-light-surface-container-lowest border border-light-outline text-light-on-surface placeholder:text-light-on-surface-variant font-body text-body-md focus:border-light-primary focus:ring-2 focus:ring-light-primary/20 focus:outline-none transition-shadow disabled:bg-light-surface-container-low disabled:text-light-on-surface-variant"
        />
        {text && !disabled && (
          <button
            type="button"
            aria-label="Clear"
            onClick={() => {
              setText('');
              onChange('');
              setOpen(true);
            }}
            className="press absolute right-gutter-xs w-8 h-8 rounded-full flex items-center justify-center text-light-on-surface-variant hover:bg-light-surface-container-low"
          >
            <Icon name="close" className="text-[18px]" />
          </button>
        )}
      </div>

      {open && !disabled && (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-20 top-full mt-1 left-0 right-0 max-h-72 overflow-y-auto rounded-md bg-light-surface-container-lowest border border-light-outline-variant shadow-lift animate-fade-in"
        >
          {matches.map((item, index) => (
            <li
              key={item.id}
              role="option"
              aria-selected={item.id === value}
              onMouseDown={(event) => {
                event.preventDefault();
                choose(item);
              }}
              onMouseEnter={() => setActive(index)}
              className={`px-gutter-md py-gutter-sm cursor-pointer flex items-center justify-between gap-gutter-sm ${index === active ? 'bg-light-primary/5' : ''}`}
            >
              <span className="flex flex-col min-w-0">
                <span className="font-body text-body-md text-light-on-surface truncate">{item.name}</span>
                {item.matchedAlias && <span className="font-body text-body-sm text-light-on-surface-variant truncate">also “{item.matchedAlias}”</span>}
              </span>
              {item.addedByLister && <span className="shrink-0 font-label text-label-sm text-light-on-surface-variant">Added by a lister</span>}
              {item.id === value && <Icon name="check_circle" className="shrink-0 text-light-primary text-[18px]" />}
            </li>
          ))}
          {matches.length === 0 && !canAdd && (
            <li className="px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface-variant">{communities.length ? 'Type the community name.' : 'No communities listed yet. Type yours to add it.'}</li>
          )}
          {canAdd && (
            <li
              role="option"
              aria-selected={false}
              onMouseDown={(event) => {
                event.preventDefault();
                void add();
              }}
              onMouseEnter={() => setActive(matches.length)}
              className={`px-gutter-md py-gutter-sm cursor-pointer flex items-center gap-gutter-sm border-t border-light-outline-variant text-light-primary ${active === matches.length ? 'bg-light-primary/5' : ''}`}
            >
              <Icon name="add_circle" className="text-[20px] shrink-0" />
              <span className="font-label text-label-lg">{adding ? 'Adding…' : `Not in the list? Add “${typed}”`}</span>
            </li>
          )}
        </ul>
      )}

      {note && (
        <p role={note.tone === 'error' ? 'alert' : 'status'} className={`font-body text-body-sm animate-fade-in ${note.tone === 'error' ? 'text-light-error' : 'text-light-secondary'}`}>
          {note.text}
        </p>
      )}
    </div>
  );
}
