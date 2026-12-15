/**
 * Help & FAQ content for guests (seekers) and listers who are signed in or not.
 * Staff and field-agent material stays in the user manual (docs/MonKpa User Manual.docx).
 * An item with `feature` shows only while that switch is on.
 */
export type HelpAudience = 'seeker' | 'lister';
export type HelpItem = {
  id: string;
  audience: HelpAudience;
  topic: string;
  q: string;
  /** Paragraphs; a line starting "- " is a bullet. */
  a: string[];
  links?: Array<[label: string, to: string]>;
  feature?: string;
};

export const HELP: HelpItem[] = [
  // ---------- Finding a place ----------
  { id: 'what-is-monkpa', audience: 'seeker', topic: 'Getting started', q: 'What is MonKpa?', a: ['MonKpa lists empty rooms, apartments, houses, shops, offices, hotels, guest houses, restaurants and cook shops in Liberia. Every listing is checked by a person before it shows, and says when the owner last confirmed it is still free. You contact the owner yourself, by call or WhatsApp.', 'Searching is free and needs no account.'], links: [['Start searching', '/search']] },
  { id: 'sign-in', audience: 'seeker', topic: 'Getting started', q: 'How do I sign in?', a: ['Tap Account (or Sign in), type your Liberian mobile number, tick "I am 18 or older", and ask for a code. Type the 6-digit code from the SMS and tap Verify. The first time, add your name.', '- A code works once, for 5 minutes.', '- You can ask for a new code after 30 seconds, up to 5 an hour.', '- After 5 wrong codes the number is locked for 15 minutes.'], links: [['Sign in', '/sign-in']] },
  { id: 'no-code', audience: 'seeker', topic: 'Getting started', q: 'The sign-in code did not arrive', a: ['Wait 30 seconds, check you typed your full number (for example 0770 123 456), and ask again. SMS can be slow when the network is busy. MonKpa staff will never ask you for your code.'] },
  { id: 'low-data', audience: 'seeker', topic: 'Getting started', q: 'How do I save data?', a: ['Turn on Low data at the top of the screen. Photos stay hidden until you tap them, and MonKpa remembers your choice on that phone.'] },
  { id: 'search', audience: 'seeker', topic: 'Searching', q: 'How do I find a place in my area?', a: ['Open Search, type what you want and where, for example "room Red Light". Local spellings work: "Redlight" finds Red Light. Then narrow it down with the filters: type, price and currency, and details such as bedrooms, water or power.'], links: [['Open Search', '/search']] },
  { id: 'ask-search', audience: 'seeker', topic: 'Searching', q: 'Can I search in my own words?', a: ['Yes. Type a question in the Ask box on Search, for example "2 bedroom in Sinkor under $200". MonKpa turns it into filters and shows them so you can correct them. Results are always real listings.'], feature: 'ai_search', links: [['Open Search', '/search']] },
  { id: 'prices', audience: 'seeker', topic: 'Searching', q: 'Why does a price start with "≈"?', a: ['The owner set the price in the other currency (US$ or L$). MonKpa converts it with the rate its staff set, so you can compare. Agree the real amount with the owner.'] },
  { id: 'last-confirmed', audience: 'seeker', topic: 'Is it real?', q: 'What does "Last confirmed" mean?', a: ['It is when the owner last told MonKpa the place is still free. "Not recently confirmed" means they have not said so for a while (14 days for rooms and houses), so it may be gone. Ask before you travel.'] },
  { id: 'badges', audience: 'seeker', topic: 'Is it real?', q: 'What do Verified and MonKpa Certified mean?', a: ['- Verified: MonKpa called the lister and checked proof that they own or manage the place. It lasts 60 days.', '- MonKpa Certified: as Verified, and a MonKpa field agent visited the place. It lasts 90 days.', 'Badges are free; nobody can buy one. A listing without a badge was still checked before it showed.'], links: [['What the badges mean', '/verification']] },
  { id: 'map-circle', audience: 'seeker', topic: 'Is it real?', q: 'Why is there a circle on the map instead of a pin?', a: ['For rooms and houses the exact spot is shown within about 200 m, to protect the owner. Ask the owner for directions. Hotels, shops and restaurants show the exact spot.'] },
  { id: 'contact-owner', audience: 'seeker', topic: 'Contacting owners', q: 'How do I contact the owner?', a: ['Sign in, open the listing and tap Call or WhatsApp. The owner\'s number shows the first time you tap. MonKpa never shows your number to the owner.', 'You can see up to 30 numbers an hour and 100 a day. Everyone you contacted is in Account → Contact history.'], links: [['Contact history', '/contacts']] },
  { id: 'still-free', audience: 'seeker', topic: 'Contacting owners', q: 'How do I ask if a place is still free?', a: ['Tap "Ask the owner if it is still free" on the listing. The owner gets a message and answers with one tap. You can ask once a day per listing.'] },
  { id: 'chat', audience: 'seeker', topic: 'Contacting owners', q: 'Can I message the owner inside MonKpa?', a: ['Yes. Tap Message the owner on a listing. Your chats are in Account → Messages. Neither side\'s number is shown, and you can block or report anyone.'], feature: 'messaging', links: [['Messages', '/messages']] },
  { id: 'save', audience: 'seeker', topic: 'Contacting owners', q: 'How do I save a place for later?', a: ['Tap the heart on a listing. Saved places are under Saved. If a saved place is rented or hidden, it shows as unavailable.'], links: [['Saved', '/saved']] },
  { id: 'scam-signs', audience: 'seeker', topic: 'Safety', q: 'How do I avoid scams?', a: ['- Never pay a "viewing fee", transport money or a holding deposit before you see the place.', '- Visit in daylight and take someone with you.', '- Check with neighbours that the person showing it really manages it.', '- Ask for a signed receipt and a witness when you pay rent.', 'MonKpa never asks you to send money to a person.'], links: [['Safety Centre', '/safety']] },
  { id: 'report', audience: 'seeker', topic: 'Safety', q: 'How do I report a listing?', a: ['Open the listing, tap Report this listing at the bottom and choose a reason, for example "Scam or fake owner" or "Already taken". A scam report hides the listing at once until MonKpa decides. You are told the outcome.'] },
  { id: 'reviews', audience: 'seeker', topic: 'After you visit', q: 'Can I review a place?', a: ['Yes, if you contacted the owner at least a day ago and within the last 6 months. Rate it 1 to 5 stars on the listing page; you can edit it for 30 days. Your name shows short, for example "Kebeh S."'], feature: 'reviews' },
  { id: 'booking', audience: 'seeker', topic: 'After you visit', q: 'How do I book a hotel or guest house?', a: ['Tap Request to book on the hotel or guest house, choose dates and guests, and send. The owner answers within 24 hours. If a deposit is asked, pay it within 24 hours from the booking page to confirm. Cancel at least 48 hours before check-in to get the deposit back.'], feature: 'booking', links: [['My bookings', '/bookings']] },
  { id: 'dispute', audience: 'seeker', topic: 'After you visit', q: 'Something went wrong with a booking or payment', a: ['Open the booking or payment and choose Open a dispute (within 30 days). The other side answers within 3 days and MonKpa decides within 5 days.'], feature: 'disputes', links: [['Disputes', '/disputes']] },
  { id: 'offline', audience: 'seeker', topic: 'Getting started', q: 'Can I use MonKpa without a connection?', a: ['Searches and listings you opened recently still show when you lose connection, with a "You are offline" banner. They may be out of date, so check again when you are back online.'], feature: 'offline_cache' },
  { id: 'account-restricted', audience: 'seeker', topic: 'Your account', q: 'My account is restricted or suspended', a: ['Account shows the reason. Restricted accounts can still browse and update their listings. Tap "See why and appeal" (or the appeal on the sign-in screen if suspended) and explain within 14 days.'], links: [['Account', '/account']] },
  { id: 'notifications', audience: 'seeker', topic: 'Your account', q: 'How do I get notifications?', a: ['Open Account → Notifications and tap Turn on notifications, then allow them. On iPhone, first add MonKpa to your Home Screen. You can also add an email. MonKpa sends nothing between 10 pm and 6 am, and texts only for sign-in codes and the last reminder before a listing leaves search.'], links: [['Account', '/account']] },
  { id: 'feedback', audience: 'seeker', topic: 'Your account', q: 'How do I tell MonKpa about a problem or an idea?', a: ['Use Send feedback in the footer or in Account. Staff read every message.'], links: [['Send feedback', '/feedback']] },

  // ---------- Posting a place ----------
  { id: 'how-to-post', audience: 'lister', topic: 'Posting', q: 'How do I post a place?', a: ['Sign in and tap Post. Follow the seven steps: type, details and price, location, photos, contact, preview, submit. Your progress is saved as a draft. Posting is free during the first year.'], links: [['Post a listing', '/create-listing']] },
  { id: 'how-many', audience: 'lister', topic: 'Posting', q: 'How many listings can I have?', a: ['Up to 3 live at a time. Close one that is rented to post another. Approved property agents can keep more when the agent portal is open.'] },
  { id: 'pilot', audience: 'lister', topic: 'Posting', q: 'Why can I only post in Montserrado?', a: ['MonKpa is starting with a pilot in Montserrado County. Other counties will open later.'] },
  { id: 'missing-community', audience: 'lister', topic: 'Posting', q: 'My community is not in the list', a: ['In the Location step, add it by name. MonKpa staff check new names and may merge it with a spelling that already exists.'] },
  { id: 'photos', audience: 'lister', topic: 'Posting', q: 'What photos should I add?', a: ['Add 3 to 5 clear photos of the real place: inside, outside, and the bathroom or toilet. A short walkthrough video helps seekers and is needed for the Verified badge.', '- Photos made or edited with AI are refused.', '- Photos already used by another account are flagged.', '- Location data inside photos is removed on your phone.'] },
  { id: 'no-numbers', audience: 'lister', topic: 'Posting', q: 'Why was my phone number removed from the description?', a: ['Numbers and links are taken out of titles and descriptions. Seekers reach you through Call and WhatsApp on the listing, which MonKpa counts for your dashboard and protects from spam.'] },
  { id: 'review-time', audience: 'lister', topic: 'Review', q: 'How long does review take?', a: ['Usually the same day. On busy days your listing may wait "In line for review"; it is checked in order.'] },
  { id: 'rejected', audience: 'lister', topic: 'Review', q: 'My listing was rejected', a: ['Open My listings → Rejected to read the reason. Fix it, then submit again.'], links: [['My listings', '/my-listings']] },
  { id: 'edit-live', audience: 'lister', topic: 'Review', q: 'Why did my listing go back to review after I edited it?', a: ['Changing the price, place or photos of a live listing sends it back to review, so seekers can trust what they see. Other edits show at once.'] },
  { id: 'not-recently-confirmed', audience: 'lister', topic: 'Keeping it current', q: 'Why does my listing say "Not recently confirmed"?', a: ['You have not confirmed it is still free for 14 days (rooms and houses for rent). Tap "Yes, it is still available" in My listings or in the reminder. If you do not, it is hidden after 21 days and expires after 45. Sales, hotels and restaurants have longer times.'], links: [['My listings', '/my-listings']] },
  { id: 'rented', audience: 'lister', topic: 'Keeping it current', q: 'My place is rented. What do I do?', a: ['Open My listings and choose Close listing. Seekers stop calling and you free a slot for another listing.'], links: [['My listings', '/my-listings']] },
  { id: 'dashboard', audience: 'lister', topic: 'Keeping it current', q: 'How many people looked at my listing?', a: ['Open Account → Dashboard: views, numbers seen, calls, WhatsApp taps and saves for the last 30 days, and what needs your attention.'], links: [['Dashboard', '/dashboard']] },
  { id: 'get-verified', audience: 'lister', topic: 'Badges', q: 'How do I get the Verified badge?', a: ['On a live listing with 3 to 5 photos and a walkthrough video, tap "Get the Verified badge (free)". Send proof you own or manage the place (deed, lease, tax receipt or letter) and choose a call time. MonKpa calls you and decides. Your proof stays private and is deleted 90 days after the decision.'], links: [['What the badges mean', '/verification']] },
  { id: 'share', audience: 'lister', topic: 'Getting seekers', q: 'How do I share my listing?', a: ['Tap Share on a live listing and send the link by WhatsApp, Facebook or SMS. The preview shows the photo, title, price and community, never your number.'] },
  { id: 'pay-to-post', audience: 'lister', topic: 'Payments', q: 'Do I have to pay to post?', a: ['After the free period, each listing pays for its period before review: from US$2 for an empty room (30 days). Pay with Orange Money or MTN MoMo and approve on your phone. The Verified badge stays free.'], feature: 'paid_listings', links: [['My payments', '/account/payments']] },
  { id: 'promote', audience: 'lister', topic: 'Getting seekers', q: 'How do I promote my listing?', a: ['In My listings tap Promote on a live listing. Choose a Featured slot or a Sponsored banner for 7, 14 or 30 days and pay. Promotions show above search results in your community, labelled, and never change the order of results.'], feature: 'promotions', links: [['My promotions', '/promotions']] },
  { id: 'lister-chat', audience: 'lister', topic: 'Getting seekers', q: 'Where are messages from seekers?', a: ['Account → Messages. Reply there; you can block or report anyone.'], feature: 'messaging', links: [['Messages', '/messages']] },
  { id: 'lister-booking', audience: 'lister', topic: 'Getting seekers', q: 'How do I answer a booking request?', a: ['Open Account → Bookings → Requests for my places and Accept or Decline within 24 hours. A deposit, when asked, goes straight to your mobile-money number.'], feature: 'booking', links: [['Bookings', '/bookings?as=owner']] },
  { id: 'agent-portal', audience: 'lister', topic: 'Partners', q: 'I am a property agent with many listings', a: ['Apply at Account → Agent portal with your business details. Once approved you can keep more listings live and see all your leads in one place.'], feature: 'agent_portal', links: [['Agent portal', '/agent-portal']] },
  { id: 'bulk', audience: 'lister', topic: 'Partners', q: 'We are an NGO, school or government office with many places', a: ['Ask MonKpa for bulk upload. You fill a spreadsheet template and import up to 200 places at a time as drafts.'], feature: 'bulk_upload' },
  { id: 'helped-by-agent', audience: 'lister', topic: 'Posting', q: 'A MonKpa field agent listed my place. What do I do?', a: ['You get an SMS with a link. Open it and tap "Yes, this is my place. List it." (or withdraw it). The listing goes to review only after you agree. The link lasts 7 days.'] },
];

export const TOPIC_ORDER: Record<HelpAudience, string[]> = {
  seeker: ['Getting started', 'Searching', 'Is it real?', 'Contacting owners', 'Safety', 'After you visit', 'Your account'],
  lister: ['Posting', 'Review', 'Keeping it current', 'Badges', 'Getting seekers', 'Payments', 'Partners'],
};

/** Items visible with the switches that are on, optionally matching a search. */
export function visibleHelp(features: string[], query = ''): HelpItem[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  return HELP.filter((item) => !item.feature || features.includes(item.feature)).filter((item) => {
    if (!words.length) return true;
    const text = `${item.q} ${item.a.join(' ')} ${item.topic}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
