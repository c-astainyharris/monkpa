import { Link } from "react-router-dom";
import { Icon, type IconName } from "../ui/Icon";
import {
  BackHeader,
  BottomNav,
  Page,
  SiteFooter,
  StatusCard,
} from "../ui/Shell";

const RULES: Array<{
  icon: IconName;
  title: string;
  text: string;
  danger?: boolean;
}> = [
  {
    icon: "visibility",
    title: "1. Never pay before viewing",
    text: 'Do not send Mobile Money for "viewing fees", "transport", or "holding deposits" before seeing the room inside.',
  },
  {
    icon: "handshake",
    title: "2. Meet the owner in person",
    text: "Visit during daytime, bring a friend or family member, and meet at the property itself.",
  },
  {
    icon: "payments",
    title: "3. Be careful with advance rent",
    text: "Ask for a signed receipt and witness when paying advance rent.",
  },
  {
    icon: "fact_check",
    title: "4. Verify ownership or authorization",
    text: "Confirm with neighbours or the community caretaker that the person renting the room manages the property.",
  },
  {
    icon: "flag",
    title: "5. Report suspicious listings",
    text: 'Tap "Report this listing" on any room if the owner asks for money upfront or the room is already rented.',
    danger: true,
  },
];

/** Safety Centre (safety_centre mockup). */
export function SafetyPage() {
  return (
    <Page>
      <BackHeader title="Safety Centre" />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md">
        <div
          role="alert"
          className="p-gutter-md rounded-md bg-warning-container border border-warning/30 text-on-warning-container flex items-start gap-gutter-sm"
        >
          <Icon name="shield" className="text-warning text-[24px] shrink-0" />
          <div className="flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-md">Golden rule on MonKpa</h2>
            <p className="font-body text-body-md">
              Never pay before you see the room and meet the owner. MonKpa never
              asks you to send money.
            </p>
          </div>
        </div>
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-lg text-light-on-surface">
            How to protect yourself
          </h2>
          {RULES.map((rule) => (
            <div key={rule.title} className="flex items-start gap-gutter-sm">
              <Icon
                name={rule.icon}
                className={`${rule.danger ? "text-light-error" : "text-light-primary"} text-[20px] shrink-0`}
              />
              <div className="flex flex-col">
                <span className="font-title text-title-md text-light-on-surface">
                  {rule.title}
                </span>
                <span className="font-body text-body-sm text-light-on-surface-variant">
                  {rule.text}
                </span>
              </div>
            </div>
          ))}
        </section>
        <Link
          to="/verification"
          className="bg-light-surface-container-low border border-light-outline-variant rounded-md p-gutter-md flex items-center justify-between hover:border-light-primary"
        >
          <div className="flex items-center gap-gutter-sm">
            <Icon
              name="verified"
              className="text-light-secondary text-[22px]"
            />
            <div className="flex flex-col">
              <span className="font-title text-title-md text-light-on-surface">
                Understand verification badges
              </span>
              <span className="font-body text-body-sm text-light-on-surface-variant">
                Phone Confirmed, Verified &amp; MonKpa Certified
              </span>
            </div>
          </div>
          <Icon
            name="chevron_right"
            className="text-light-on-surface-variant text-[20px]"
          />
        </Link>
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
          <h2 className="font-title text-title-md text-light-on-surface">
            Reporting rental fraud
          </h2>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            Use “Report this listing” on the room page. A scam report hides the
            listing from search at once, and MonKpa reviews scam reports the
            same day and other reports within 24 hours.
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant">
            If you have already lost money, also report it to the Liberia
            National Police.
          </p>
        </section>
        <Link to="/help" className="press self-start inline-flex items-center gap-gutter-xs min-h-[44px] px-gutter-md rounded border border-light-outline font-label text-label-md text-light-primary">
          <Icon name="help" className="text-[20px]" /> More answers in Help &amp; FAQ
        </Link>
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}

/** Verification badges (verification_info mockup). Validity: Verified 60 days, Certified 90 days. */
export function VerificationInfoPage() {
  return (
    <Page>
      <BackHeader title="Verification badges" />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto flex flex-col gap-gutter-md px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg pb-gutter-md">
        <p className="font-body text-body-md text-light-on-surface-variant">
          MonKpa uses three clear trust levels so you know exactly what was
          checked before you travel to view a room. Every badge shows its date.
        </p>
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-xs">
          <div className="flex items-center justify-between">
            <span className="px-gutter-sm py-0.5 rounded-sm bg-light-surface-container-low text-light-on-surface font-label text-label-md">
              Phone Confirmed
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Level 1
            </span>
          </div>
          <p className="font-body text-body-md text-light-on-surface-variant mt-gutter-xs">
            The lister&apos;s +231 phone number ownership was confirmed through
            an SMS OTP code.
          </p>
        </section>
        <section className="bg-light-surface-container-lowest border border-light-outline-variant rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-sm bg-success-container text-on-success-container font-label text-label-md">
              <Icon name="verified" className="text-[16px]" />
              <span>Verified</span>
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Level 2
            </span>
          </div>
          <ul className="flex flex-col gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
            {[
              "Property photographs & walkthrough video reviewed",
              "Admin verification call completed",
              "Ownership or management evidence checked",
            ].map((text) => (
              <li key={text} className="flex items-center gap-gutter-xs">
                <Icon
                  name="check_circle"
                  className="text-light-secondary text-[16px]"
                />
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <p className="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs border-t border-light-outline-variant">
            Lasts 60 days. Example: Verified 01 Dec 2026 · Expires 30 Jan 2027
          </p>
        </section>
        <section className="bg-light-surface-container-lowest border border-light-primary rounded-md p-gutter-md flex flex-col gap-gutter-sm">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-0.5 rounded-sm bg-light-primary text-light-on-primary font-label text-label-md">
              <Icon name="workspace_premium" className="text-[16px]" />
              <span>MonKpa Certified</span>
            </span>
            <span className="font-body text-body-sm text-light-on-surface-variant">
              Level 3
            </span>
          </div>
          <ul className="flex flex-col gap-gutter-xs font-body text-body-sm text-light-on-surface-variant">
            {[
              "In-person site visit completed by MonKpa team",
              "Property location & community checked",
              "Photos matched against the actual property",
            ].map((text) => (
              <li key={text} className="flex items-center gap-gutter-xs">
                <Icon
                  name="check_circle"
                  className="text-light-primary text-[16px]"
                />
                <span>{text}</span>
              </li>
            ))}
          </ul>
          <p className="font-body text-body-sm text-light-on-surface-variant pt-gutter-xs border-t border-light-outline-variant">
            Lasts 90 days. Example: Certified 04 Dec 2026 · Expires 04 Mar 2027
          </p>
        </section>
        <div
          role="alert"
          className="p-gutter-md rounded-md bg-warning-container border border-warning/30 text-on-warning-container flex items-start gap-gutter-sm"
        >
          <Icon name="shield" className="text-warning text-[22px] shrink-0" />
          <div className="flex flex-col gap-gutter-xs">
            <span className="font-title text-title-md">Important rule</span>
            <span className="font-body text-body-sm">
              Verification is not a guarantee of safety, and payment can never
              purchase verification. Always inspect the room and meet the owner
              in person before paying.
            </span>
          </div>
        </div>
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}

export function NotFoundPage() {
  return (
    <Page>
      <BackHeader title="Page not found" />
      <main className="page-enter flex-1 w-full md:max-w-3xl md:mx-auto px-gutter-md md:px-gutter-lg pt-gutter-md md:pt-gutter-lg">
        <StatusCard
          icon="search_off"
          title="This page does not exist"
          action={
            <Link
              to="/"
              className="font-label text-label-md text-light-primary"
            >
              Go to the home page
            </Link>
          }
        />
      </main>
      <SiteFooter />
      <BottomNav />
    </Page>
  );
}
