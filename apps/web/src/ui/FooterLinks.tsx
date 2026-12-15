/**
 * Footer and social links, set by the super admin in Admin → Settings & Audit → "Footer and
 * social links". Only filled-in links show; with none set, these parts render nothing.
 * Platforms are named in text (no brand logos are bundled).
 */
import { Link } from 'react-router-dom';
import { Icon } from './Icon';
import { useFooterLinks } from './pilot';

export const SOCIAL: Array<[key: string, label: string]> = [
  ['social.facebook', 'Facebook'],
  ['social.whatsapp', 'WhatsApp'],
  ['social.instagram', 'Instagram'],
  ['social.tiktok', 'TikTok'],
  ['social.x', 'X'],
  ['social.youtube', 'YouTube'],
  ['social.linkedin', 'LinkedIn'],
];
/** [setting, label, page inside MonKpa used when the setting is empty]. */
export const COMPANY: Array<[key: string, label: string, builtIn?: string]> = [
  ['footer.about_url', 'About MonKpa'],
  ['footer.help_url', 'Help & FAQ', '/help'],
  ['footer.blog_url', 'News'],
  ['footer.terms_url', 'Terms of use', '/terms'],
  ['footer.privacy_url', 'Privacy policy', '/privacy'],
];

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

/** "Follow us": one pill per platform the super admin filled in. */
export function SocialLinks({ className = '' }: { className?: string }) {
  const links = useFooterLinks();
  const items = SOCIAL.filter(([key]) => links[key]);
  if (!items.length) return null;
  return (
    <nav aria-label="MonKpa on social media" className={`flex flex-col gap-gutter-xs ${className}`} data-social-links>
      <span className="font-label text-label-md text-light-on-surface">Follow MonKpa</span>
      <ul className="flex flex-wrap gap-gutter-xs">
        {items.map(([key, label]) => (
          <li key={key}>
            <a href={links[key]} {...external} data-social={key.slice(7)} className="press inline-flex items-center gap-1 min-h-[36px] px-gutter-sm rounded-full border border-light-outline-variant bg-light-surface-container-lowest font-label text-label-md text-light-on-surface hover:border-light-primary hover:text-light-primary">
              {label}
              <Icon name="open_in_new" className="text-[14px]" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * About, help, terms, privacy, news and contact. Help, Terms and Privacy always show: MonKpa's
 * own pages, or the addresses the super admin set instead.
 */
export function CompanyLinks({ heading = true, className = '', linkClass }: { heading?: boolean; className?: string; linkClass: string }) {
  const links = useFooterLinks();
  const items = COMPANY.filter(([key, , builtIn]) => links[key] || builtIn);
  const email = links['footer.contact_email'];
  const phone = links['footer.contact_phone'];
  return (
    <nav aria-label="About MonKpa" className={className} data-company-links>
      {heading && <span className="font-title text-title-md text-light-on-surface">MonKpa</span>}
      {items.map(([key, label, builtIn]) =>
        links[key] ? (
          <a key={key} href={links[key]} {...external} className={linkClass}>
            {label}
          </a>
        ) : (
          <Link key={key} to={builtIn!} className={linkClass}>
            {label}
          </Link>
        ),
      )}
      {email && (
        <a href={`mailto:${email}`} className={`${linkClass} inline-flex items-center gap-1`} data-contact-email>
          <Icon name="mail" className="text-[16px]" /> {email}
        </a>
      )}
      {phone && (
        <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className={`${linkClass} inline-flex items-center gap-1`} data-contact-phone>
          <Icon name="call" className="text-[16px]" /> {phone}
        </a>
      )}
    </nav>
  );
}
