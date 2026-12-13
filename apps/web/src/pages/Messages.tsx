import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ApiError,
  blockChat,
  getChat,
  getChats,
  getListing,
  markChatRead,
  reportChatMessage,
  sendChatMessage,
  startChat,
  type ChatMessage,
  type ChatSummary,
  type ChatThread,
  type Listing,
} from '../api';
import { useAuth } from '../auth';
import { Icon } from '../ui/Icon';
import { BackHeader, BottomNav, Page, SafetyAlert, Sheet, StatusCard, TopBar } from '../ui/Shell';
import { priceLabel, whenLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';
import { useToast } from '../ui/state';
import { subscribeChat } from '../ui/chatSocket';

/**
 * In-app chat (feature.messaging; off at launch). Every chat belongs to one listing. Names are
 * shown, never phone numbers. Shown only when the switch is on.
 */

const problem = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);
const REFRESH_MS = 20_000;

/** Wrong address or switched off: the page says chat is not available. */
function ChatOff() {
  return (
    <Page>
      <BackHeader title="Messages" fallback="/account" />
      <main className="flex-1 w-full max-w-lg mx-auto px-gutter-md py-gutter-xl">
        <StatusCard icon="chat" title="Messages are not available">
          Contact owners by Call or WhatsApp from the listing page.
        </StatusCard>
      </main>
    </Page>
  );
}

/** Reload on a timer, on focus, and when the socket says something changed. */
function useLive(reload: () => void, conversationId?: string) {
  useEffect(() => {
    const timer = window.setInterval(reload, REFRESH_MS);
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    const unsubscribe = subscribeChat((_event, id) => {
      if (!conversationId || id === conversationId) reload();
    });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      unsubscribe();
    };
  }, [reload, conversationId]);
}

export function MessagesPage() {
  const { user, loading } = useAuth();
  const on = useFeature('messaging');
  const [items, setItems] = useState<ChatSummary[] | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    getChats()
      .then((result) => setItems(result.items))
      .catch((e) => setError(problem(e, 'Your messages could not load.')));
  }, []);
  useEffect(() => {
    if (user && on) reload();
  }, [user, on, reload]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/messages" replace />;
  if (!on) return <ChatOff />;
  return (
    <Page>
      <div className="hidden md:block">
        <TopBar />
      </div>
      <LiveInbox reload={reload} />
      <main className="page-enter flex-1 w-full md:max-w-site md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md">
        <h1 className="font-headline text-headline-lg-mobile text-light-on-surface">Messages</h1>
        {error && <StatusCard icon="error" title="Messages could not load">{error}</StatusCard>}
        {items === null && !error && <p className="font-body text-body-md text-light-on-surface-variant">Loading…</p>}
        {items?.length === 0 && (
          <StatusCard icon="chat" title="No messages yet">
            Open a listing and tap Message to ask the owner a question.
          </StatusCard>
        )}
        <ul className="flex flex-col divide-y divide-light-outline-variant bg-light-surface-container-lowest border border-light-outline-variant rounded-md overflow-hidden" data-inbox>
          {items?.map((chat) => (
            <li key={chat.id}>
              <Link to={`/messages/${chat.id}`} data-chat={chat.id} className="flex items-center gap-gutter-sm p-gutter-sm hover:bg-light-surface-container-low">
                <span className="w-14 h-14 rounded overflow-hidden bg-light-surface-container-high shrink-0">{chat.listing?.coverUrl && <img src={chat.listing.coverUrl} alt="" className="w-full h-full object-cover" />}</span>
                <span className="flex flex-col min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-gutter-xs">
                    <span className={`font-title text-title-md truncate ${chat.unread ? 'text-light-on-surface' : 'text-light-on-surface-variant'}`}>{chat.otherName}</span>
                    {chat.last && <span className="font-body text-body-sm text-light-on-surface-variant shrink-0">{whenLabel(chat.last.createdAt)}</span>}
                  </span>
                  <span className="font-body text-body-sm text-light-on-surface-variant truncate">{chat.listing?.title ?? 'Listing removed'}</span>
                  <span className={`font-body text-body-sm truncate ${chat.unread ? 'text-light-on-surface font-medium' : 'text-light-on-surface-variant'}`}>
                    {chat.last ? `${chat.last.mine ? 'You: ' : ''}${chat.last.text}` : ''}
                  </span>
                </span>
                {chat.unread > 0 && (
                  <span className="min-w-[22px] h-[22px] px-1 rounded-full bg-light-primary text-light-on-primary font-label text-label-sm flex items-center justify-center" aria-label={`${chat.unread} unread`}>
                    {chat.unread}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </main>
      <BottomNav />
    </Page>
  );
}

function LiveInbox({ reload }: { reload: () => void }) {
  useLive(reload);
  return null;
}

/** /messages/new?listing=<id>: the first message about a listing. */
export function NewChatPage() {
  const { user, loading } = useAuth();
  const on = useFeature('messaging');
  const [params] = useSearchParams();
  const listingId = params.get('listing') ?? '';
  const navigate = useNavigate();
  const [listing, setListing] = useState<Listing | null>(null);
  const [body, setBody] = useState('Hello, is this place still available? When can I come and see it?');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (listingId) getListing(listingId).then((result) => setListing(result.item)).catch(() => setError('This listing is not available.'));
  }, [listingId]);
  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=${encodeURIComponent(`/messages/new?listing=${listingId}`)}`} replace />;
  if (!on) return <ChatOff />;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await startChat(listingId, body);
      navigate(`/messages/${result.id}`, { replace: true });
    } catch (e) {
      setError(problem(e, 'Your message was not sent. Try again.'));
      setBusy(false);
    }
  };
  return (
    <Page bottom={0}>
      <BackHeader title="New message" fallback={`/listing/${listingId}`} />
      <main className="flex-1 w-full max-w-lg mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {listing && (
          <p className="font-body text-body-md text-light-on-surface">
            About <strong>{listing.title}</strong> · {priceLabel(listing.priceAmountMinor, listing.currency, listing.pricePeriod)}
          </p>
        )}
        <form onSubmit={submit} className="flex flex-col gap-gutter-sm" aria-label="First message">
          <label className="flex flex-col gap-gutter-xs">
            <span className="font-label text-label-md text-light-on-surface">Your message to the owner</span>
            <textarea required rows={5} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} name="message" className="px-gutter-sm py-gutter-xs rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface" />
          </label>
          <p className="font-body text-body-sm text-light-on-surface-variant">The owner sees your name, not your phone number.</p>
          {error && <p role="alert" className="p-gutter-sm rounded bg-light-error-container text-light-on-error-container font-body text-body-sm">{error}</p>}
          <button type="submit" disabled={busy || !body.trim() || !listingId} className="press min-h-[48px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
            {busy ? 'Sending…' : 'Send'}
          </button>
        </form>
        <SafetyAlert>Never pay before you see the place and meet the owner. MonKpa never asks you to send money.</SafetyAlert>
      </main>
    </Page>
  );
}

export function ChatPage() {
  const { id = '' } = useParams();
  const { user, loading } = useAuth();
  const on = useFeature('messaging');
  const toast = useToast();
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [older, setOlder] = useState<ChatMessage[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [reporting, setReporting] = useState<ChatMessage | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const lastCount = useRef(0);

  const reload = useCallback(() => {
    getChat(id)
      .then((result) => {
        setThread(result);
        setHasMore((current) => current || result.hasMore);
        void markChatRead(id).catch(() => undefined);
      })
      .catch((e) => setError(problem(e, 'This chat could not load.')));
  }, [id]);
  useEffect(() => {
    if (user && on) reload();
  }, [user, on, reload]);
  useEffect(() => {
    const count = thread?.messages.length ?? 0;
    if (count > lastCount.current) bottom.current?.scrollIntoView({ block: 'end' });
    lastCount.current = count;
  }, [thread]);

  if (loading) return null;
  if (!user) return <Navigate to={`/sign-in?next=/messages/${id}`} replace />;
  if (!on) return <ChatOff />;

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!body.trim()) return;
    setSending(true);
    try {
      await sendChatMessage(id, body);
      setBody('');
      reload();
    } catch (e) {
      toast(problem(e, 'Not sent. Try again.'));
    } finally {
      setSending(false);
    }
  };
  const loadEarlier = async () => {
    const first = (older[0] ?? thread?.messages[0])?.id;
    if (!first) return;
    const page = await getChat(id, first);
    setOlder((current) => [...page.messages, ...current]);
    setHasMore(page.hasMore);
  };
  const toggleBlock = async () => {
    if (!thread) return;
    const block = !thread.item.blockedByMe;
    if (block && !window.confirm(`Block ${thread.item.otherName}? They will not be able to write to you in this chat.`)) return;
    try {
      await blockChat(id, block);
      toast(block ? 'Blocked' : 'Unblocked');
      reload();
    } catch (e) {
      toast(problem(e, 'That did not work.'));
    }
  };

  const messages = [...older, ...(thread?.messages ?? [])];
  const item = thread?.item;
  return (
    <Page bottom={0}>
      <LiveThread reload={reload} id={id} />
      <BackHeader
        title={item?.otherName ?? 'Chat'}
        fallback="/messages"
        actions={
          item && (
            <button type="button" onClick={() => void toggleBlock()} className="font-label text-label-md text-light-on-surface-variant min-h-[36px] px-gutter-sm" disabled={item.blocked && !item.blockedByMe}>
              {item.blockedByMe ? 'Unblock' : 'Block'}
            </button>
          )
        }
      />
      <main className="flex-1 w-full max-w-2xl mx-auto px-gutter-md py-gutter-sm flex flex-col gap-gutter-sm">
        {error && <StatusCard icon="error" title="Chat could not load">{error}</StatusCard>}
        {item?.listing && (
          <Link to={`/listing/${item.listing.id}`} className="flex items-center gap-gutter-sm p-gutter-sm rounded border border-light-outline-variant bg-light-surface-container-lowest" data-chat-listing>
            <span className="w-12 h-12 rounded overflow-hidden bg-light-surface-container-high shrink-0">{item.listing.coverUrl && <img src={item.listing.coverUrl} alt="" className="w-full h-full object-cover" />}</span>
            <span className="flex flex-col min-w-0">
              <span className="font-title text-title-md text-light-on-surface truncate">{item.listing.title}</span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                {priceLabel(item.listing.priceAmountMinor, item.listing.currency, item.listing.pricePeriod)}
                {item.listing.status !== 'active' && item.listing.status !== 'needs_confirmation' ? ' · no longer available' : ''}
              </span>
            </span>
          </Link>
        )}
        {hasMore && (
          <button type="button" onClick={() => void loadEarlier()} className="self-center font-label text-label-md text-light-primary min-h-[36px]">
            Load earlier messages
          </button>
        )}
        <ol className="flex flex-col gap-gutter-xs" data-messages>
          {messages.map((message) => (
            <li key={message.id} data-message={message.id} className={`flex flex-col max-w-[85%] ${message.mine ? 'self-end items-end' : 'self-start items-start'}`}>
              {message.warning && (
                <span role="alert" className="mb-1 px-gutter-sm py-1 rounded bg-light-error-container text-light-on-error-container font-body text-body-sm flex items-center gap-gutter-xs">
                  <Icon name="warning" className="text-[16px]" /> {message.warning}
                </span>
              )}
              <span
                className={`px-gutter-sm py-gutter-xs rounded-lg font-body text-body-md whitespace-pre-line break-words ${
                  message.removed ? 'italic text-light-on-surface-variant bg-light-surface-container-low' : message.mine ? 'bg-light-primary text-light-on-primary' : 'bg-light-surface-container-high text-light-on-surface'
                }`}
              >
                {message.removed ? 'Removed by MonKpa' : message.body}
              </span>
              <span className="flex items-center gap-gutter-xs font-body text-[11px] text-light-on-surface-variant mt-0.5">
                {whenLabel(message.createdAt)}
                {!message.mine && !message.removed && (
                  <button type="button" onClick={() => setReporting(message)} className="underline" aria-label="Report this message">
                    Report
                  </button>
                )}
              </span>
            </li>
          ))}
        </ol>
        <div ref={bottom} />
      </main>
      <div className="sticky bottom-0 bg-light-surface-container-lowest border-t border-light-outline-variant">
        {item && !item.canSend ? (
          <p className="max-w-2xl mx-auto px-gutter-md py-gutter-sm font-body text-body-sm text-light-on-surface-variant" data-chat-closed>
            {item.blocked ? (item.blockedByMe ? 'You blocked this chat.' : 'You cannot write in this chat.') : 'This listing is no longer available, so the chat is closed.'}
          </p>
        ) : (
          <form onSubmit={send} className="max-w-2xl mx-auto px-gutter-md py-gutter-sm flex items-end gap-gutter-sm" aria-label="Write a message">
            <textarea
              rows={1}
              maxLength={2000}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(min-width: 768px)').matches) {
                  e.preventDefault();
                  void send(e as unknown as FormEvent);
                }
              }}
              placeholder="Write a message"
              aria-label="Message"
              className="flex-1 min-h-[44px] max-h-40 px-gutter-sm py-2 rounded border border-light-outline bg-light-surface-container-lowest font-body text-body-md text-light-on-surface"
            />
            <button type="submit" disabled={sending || !body.trim()} aria-label="Send" className="press w-11 h-11 rounded-full bg-light-primary text-light-on-primary flex items-center justify-center disabled:opacity-50">
              <Icon name="send" className="text-[20px]" />
            </button>
          </form>
        )}
      </div>
      {reporting && <ReportSheet message={reporting} onClose={() => setReporting(null)} />}
    </Page>
  );
}

function LiveThread({ reload, id }: { reload: () => void; id: string }) {
  useLive(reload, id);
  return null;
}

function ReportSheet({ message, onClose }: { message: ChatMessage; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState<'scam' | 'harassment' | 'spam' | 'other'>('scam');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await reportChatMessage(message.id, reason, note.trim() || undefined);
      toast('Reported. MonKpa checks it within 12 hours.');
      onClose();
    } catch (e) {
      toast(problem(e, 'Not reported. Try again.'));
      setBusy(false);
    }
  };
  return (
    <Sheet title="Report this message" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-gutter-sm">
        <p className="font-body text-body-sm text-light-on-surface-variant">“{message.body}”</p>
        {(
          [
            ['scam', 'Asking for money or a scam'],
            ['harassment', 'Rude, threatening or harassing'],
            ['spam', 'Spam or advertising'],
            ['other', 'Something else'],
          ] as const
        ).map(([key, label]) => (
          <label key={key} className="flex items-center gap-gutter-xs font-body text-body-md text-light-on-surface min-h-[36px]">
            <input type="radio" name="reportReason" checked={reason === key} onChange={() => setReason(key)} />
            {label}
          </label>
        ))}
        <textarea rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything to add (optional)" className="px-gutter-sm py-gutter-xs rounded border border-light-outline font-body text-body-md" />
        <button type="submit" disabled={busy} className="press min-h-[44px] rounded bg-light-primary text-light-on-primary font-label text-label-lg disabled:opacity-60">
          {busy ? 'Sending…' : 'Report'}
        </button>
      </form>
    </Sheet>
  );
}
