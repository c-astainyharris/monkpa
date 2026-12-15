/**
 * Terms of use and Privacy policy, in plain language.
 *
 * STARTING DRAFT: written from how MonKpa works today. Have a Liberian lawyer review both before
 * a public launch. If the approved versions live elsewhere, the super admin can point the footer
 * at them (Settings & Audit → Footer and social links → Terms of use / Privacy policy).
 */
import { Link } from 'react-router-dom';
import { BackHeader, BottomNav, Page, SiteFooter } from '../ui/Shell';
import { useFooterLinks } from '../ui/pilot';

const UPDATED = '14 December 2026';

type Section = { title: string; body: string[] };

function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: Section[] }) {
  const links = useFooterLinks();
  const email = links['footer.contact_email'];
  return (
    <Page>
      <BackHeader title={title} />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-lg" data-legal>
        <div className="flex flex-col gap-gutter-xs">
          <h1 className="font-headline text-headline-sm text-light-on-surface">{title}</h1>
          <p className="font-body text-body-sm text-light-on-surface-variant">Last updated {UPDATED}</p>
          <p className="font-body text-body-md text-light-on-surface">{intro}</p>
        </div>
        <nav aria-label="On this page" className="p-gutter-sm rounded-md bg-light-surface-container-low">
          <ol className="list-decimal pl-gutter-md grid md:grid-cols-2 gap-x-gutter-md gap-y-1 font-body text-body-sm">
            {sections.map((s, i) => (
              <li key={s.title}>
                <a href={`#s${i + 1}`} className="text-light-primary">{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>
        {sections.map((s, i) => (
          <section key={s.title} id={`s${i + 1}`} className="flex flex-col gap-gutter-xs scroll-mt-gutter-lg">
            <h2 className="font-title text-title-lg text-light-on-surface">{i + 1}. {s.title}</h2>
            {s.body.map((line, j) =>
              line.startsWith('- ') ? (
                <ul key={j} className="list-disc pl-gutter-md font-body text-body-md text-light-on-surface-variant"><li>{line.slice(2)}</li></ul>
              ) : (
                <p key={j} className="font-body text-body-md text-light-on-surface-variant">{line}</p>
              ),
            )}
          </section>
        ))}
        <p className="font-body text-body-md text-light-on-surface-variant">
          Questions? <Link to="/feedback" className="text-light-primary">Send us a message</Link>
          {email ? <> or write to <a href={`mailto:${email}`} className="text-light-primary">{email}</a></> : null}. See also <Link to="/help" className="text-light-primary">Help &amp; FAQ</Link>.
        </p>
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}

const TERMS: Section[] = [
  { title: 'Who can use MonKpa', body: ['MonKpa is an online listing service for rooms, homes, shops, offices, hotels, guest houses, restaurants and cook shops in Liberia. By using it you agree to these terms. You must be 18 or older to sign in, and you may hold one account, tied to a mobile number you use.'] },
  { title: 'What MonKpa does, and does not do', body: ['MonKpa shows listings and puts seekers in touch with listers. MonKpa is not the owner, landlord, agent or caretaker of any place, and is not a party to any rental, sale or stay you agree.', 'Every listing is checked by MonKpa staff before it shows, and badges mean what the badge page says. Still, MonKpa cannot promise that a place is available, safe or exactly as described. See the place, meet the person and check their right to rent it before you pay anything.'] },
  { title: 'Your account', body: ['Keep your sign-in code to yourself; MonKpa staff will never ask for it. You are responsible for what is done with your account. Tell us at once if you think someone else is using it.'] },
  { title: 'Rules for listers', body: ['- List only places you own or manage, or that the owner asked you to list.', '- Describe the place, price and location truthfully, and keep the availability current.', '- Use your own photos of the real place. Photos made or edited with artificial intelligence, or copied from others, are not allowed.', '- Do not put phone numbers, links or payment requests in titles or descriptions.', '- Never ask a seeker for a viewing fee, transport money or any payment before they have seen the place.', 'MonKpa may limit how many listings you keep live, review any change, and refuse or remove a listing that breaks these rules.'] },
  { title: 'Rules for everyone', body: ['- No fake listings, scams, or attempts to take money for places you cannot rent.', '- No harassment, threats, hate or discrimination, including refusing people because of their tribe, religion, sex or disability.', '- Use an owner\'s number only to ask about that place. No spam or sales messages.', '- Do not copy listings or data from MonKpa with automated tools, or try to break or overload the service.'] },
  { title: 'Content you post', body: ['You keep the rights to the photos and words you post. You allow MonKpa to show, resize and share them on MonKpa and in links to your listing, for as long as the listing is on MonKpa and for its records afterwards. You confirm you have the right to post them.'] },
  { title: 'Reports, decisions and appeals', body: ['Anyone can report a listing or account. MonKpa may hold, remove or edit listings, and restrict or suspend accounts, to keep people safe. You are told the reason. You can appeal within 14 days from Account or the sign-in screen, and an admin reviews it.'] },
  { title: 'Fees and payments', body: ['Searching is free. Posting is free during the first year. Later, posting, promotions or booking deposits may cost money; the price is always shown before you pay. Payments go through mobile-money providers such as Orange Money and MTN MoMo; MonKpa does not hold your money. Refunds follow the rules shown at the time of payment, and the disputes process when it is open.', 'Badges are always free and cannot be bought.'] },
  { title: 'Responsibility', body: ['MonKpa provides the service as it is. As far as the law allows, MonKpa is not responsible for losses from dealings between seekers and listers, from a listing being wrong or unavailable, or from the service being down. Nothing in these terms takes away rights you have under the laws of Liberia.'] },
  { title: 'Changes and law', body: ['MonKpa may update these terms and will show the date of the latest version here; important changes are announced in the app. These terms are governed by the laws of the Republic of Liberia.'] },
];

const PRIVACY: Section[] = [
  { title: 'What we collect', body: ['- Your mobile number and name; an email if you add one.', '- What you post: listing details, photos and video, the map pin and your contact preferences. Location data inside photos is removed on your phone before upload.', '- Proof of ownership you send for a badge, kept private.', '- What you do on MonKpa: listings you view, save, contact or report, questions you ask owners, and feedback.', '- Technical details: your internet address and browser, to keep the service safe, and a notification address if you turn on notifications.', '- When those features are on: chat messages, bookings, reviews and payment records.'] },
  { title: 'How we use it', body: ['To run MonKpa: sign you in, show and review listings, connect seekers and listers, send the notifications you choose, give listers counts of views and contacts, prevent scams and abuse, handle reports and appeals, and improve the service. We do not sell your personal information.'] },
  { title: 'Who can see what', body: ['- Anyone can see a live listing, but not the lister\'s number. A signed-in user sees the number only when they tap Call or WhatsApp, and that is recorded.', '- A seeker\'s number is never shown to a lister by MonKpa.', '- Ownership proof is seen only by the super admin; every view is logged.', '- Staff see what they need for their role, and their actions are recorded in an audit log.', '- Service providers handle data for us only to deliver the service: the SMS provider for codes, the email service, the photo hosting service and, when payments are on, the mobile-money provider.', '- We share information with authorities only when the law requires it or to protect someone from serious harm.'] },
  { title: 'How long we keep it', body: ['- Sign-in sessions end after 30 days without use.', '- Ownership proof is deleted 90 days after the badge decision.', '- Chat messages are kept 24 months, then deleted.', '- Listings, reports and staff decisions are kept as long as needed for safety and legal reasons.', '- When your account is deleted, your name and contact details are removed; records needed for safety or the law are kept without them where possible.'] },
  { title: 'Your choices', body: ['You can edit or close your listings, turn notifications on or off, remove your email, and use low-data mode. To see the information we hold about you, correct it, or delete your account, send us a message; we answer within 30 days.'] },
  { title: 'Security', body: ['Sign-in codes are stored only in scrambled form and expire in 5 minutes. Staff use two-step sign-in, and private files open only through short-lived links. No system is perfectly safe; tell us at once if you see something wrong.'] },
  { title: 'Children', body: ['MonKpa is for people aged 18 and older. We remove accounts we learn belong to younger people.'] },
  { title: 'Changes', body: ['We will show the date of the latest version here and announce important changes in the app.'] },
];

export function TermsPage() {
  return <LegalPage title="Terms of use" intro="These terms explain the rules for using MonKpa, for people looking for a place and for people listing one." sections={TERMS} />;
}

export function PrivacyPage() {
  return <LegalPage title="Privacy policy" intro="This policy explains what information MonKpa collects, why, who can see it and the choices you have." sections={PRIVACY} />;
}
