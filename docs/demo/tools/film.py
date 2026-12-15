"""Drive the real MonKpa app and save each demo step: screenshot, caption, tap point.

Phone beats: 390 x 844 viewport at 2x. Desktop beats: 1440 x 900 at 1x.
A "pan" beat holds a full-page capture (fixed bars hidden) plus the header and bottom bar
cut from a normal capture, so the compositor can scroll smoothly.
"""
import asyncio, json, os, re, subprocess
from playwright.async_api import async_playwright

OUT = '/home/claude/demo/shots'
os.makedirs(OUT, exist_ok=True)
WEB = 'http://localhost:5173'
PHOTOS = '/home/claude/work/monkpa/apps/api/prisma/data/sample-photos'
beats = []


def sql(q):
    return subprocess.run(['mysql', '-uroot', '-N', 'monkpa', '-e', q], check=True, capture_output=True, text=True).stdout.strip()


def code():
    return re.findall(r'\[otp\][^\n]*?: (\d{6})', open('/tmp/api.log').read())[-1]


class Rec:
    def __init__(self, pg, kind):
        self.pg, self.kind, self.n = pg, kind, 0

    async def _name(self):
        self.n += 1
        return f'{OUT}/{len(beats):02d}_{self.kind}'

    async def box(self, loc):
        await loc.scroll_into_view_if_needed()
        await self.pg.wait_for_timeout(250)
        b = await loc.bounding_box()
        return [b['x'] + b['width'] / 2, b['y'] + b['height'] / 2] if b else None

    async def shot(self, cap, tap=None, dur=3.6, wait=0):
        """A still of the current screen; `tap` (a locator) gets a tap marker at the end."""
        if wait:
            await self.pg.wait_for_timeout(wait)
        t = await self.box(tap) if tap is not None else None
        path = await self._name() + '.jpg'
        await self.pg.screenshot(path=path, type='jpeg', quality=92)
        beats.append({'kind': self.kind, 'img': path, 'tap': t, 'dur': dur, **cap})

    async def pan(self, cap, to=None, tap=None, dur=6.0):
        """Scroll from the current top to `to` (css px, or the tap element) while showing it."""
        pg = self.pg
        # Load lazy photos all the way down, then go back.
        h = await pg.evaluate('document.documentElement.scrollHeight')
        for y in range(0, h, 500):
            await pg.evaluate(f'window.scrollTo(0,{y})'); await pg.wait_for_timeout(120)
        await pg.evaluate('window.scrollTo(0,0)'); await pg.wait_for_timeout(600)
        base = await self._name()
        await pg.screenshot(path=base + '_top.jpg', type='jpeg', quality=92)
        bars = await pg.evaluate('''() => {
            const vh = innerHeight; let header = 0, nav = 0;
            for (const el of document.querySelectorAll('body *')) {
              const s = getComputedStyle(el); if (s.position !== 'fixed' && s.position !== 'sticky') continue;
              const r = el.getBoundingClientRect(); if (r.width < innerWidth * 0.9 || r.height < 30) continue;
              if (r.top <= 1 && r.height < 140) header = Math.max(header, r.bottom);
              else if (r.bottom >= vh - 1 && r.height < 120 && s.position === 'fixed') { nav = Math.max(nav, vh - r.top); el.dataset.filmHidden = '1'; el.style.visibility = 'hidden'; }
            }
            return {header, nav};
        }''')
        await pg.screenshot(path=base + '_page.jpg', type='jpeg', quality=92, full_page=True)
        await pg.evaluate("document.querySelectorAll('[data-film-hidden]').forEach(el => { el.style.visibility = ''; delete el.dataset.filmHidden; })")
        page_h = await pg.evaluate('document.documentElement.scrollHeight')
        vh = await pg.evaluate('innerHeight')
        if tap is not None and to is None:
            b = await tap.bounding_box()
            y_abs = b['y'] + await pg.evaluate('scrollY')
            to = y_abs - vh * 0.55
        to = max(0, min(to if to is not None else page_h - vh, page_h - vh))
        await pg.evaluate(f'window.scrollTo(0,{to})'); await pg.wait_for_timeout(500)
        t = None
        if tap is not None:
            b = await tap.bounding_box()
            t = [b['x'] + b['width'] / 2, b['y'] + b['height'] / 2]
        beats.append({'kind': self.kind, 'img': base + '_page.jpg', 'top': base + '_top.jpg', 'pan': [0, to], 'bars': bars, 'tap': t, 'dur': dur, **cap})


def C(chapter, title, body):
    return {'chapter': chapter, 'title': title, 'body': body}


async def sign_in_form(pg, phone, name=None):
    sql("UPDATE OtpChallenge SET createdAt = createdAt - INTERVAL 120 SECOND")
    await pg.fill('input[type=tel]', phone); await pg.check('input[type=checkbox]')


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2)
        # Calls and WhatsApp open other apps; keep the page here while filming.
        await ctx.add_init_script("window.open = () => null; document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href^=\"tel:\"], a[href*=\"wa.me\"]'); if (a) e.preventDefault(); }, true);")
        pg = await ctx.new_page()
        r = Rec(pg, 'phone')
        dup = sql("select id from Listing where title like 'Self-contained%'")
        F = 'Finding a place'

        # ---------- Seeker ----------
        await pg.goto(WEB + '/'); await pg.wait_for_timeout(2500)
        await r.shot(C(F, 'Find a room in the community you want', 'MonKpa opens in the phone browser. No app download, and Low data mode saves credit.'), dur=4.2)
        await r.pan(C(F, 'Browse by place or community', 'Empty rooms, apartments, houses, shops and hotels, with the rooms confirmed most recently first.'), to=1500, dur=6.5)
        await pg.evaluate('window.scrollTo(0,0)'); await pg.wait_for_timeout(400)
        btn = pg.locator('button:visible:has-text("Search rooms")').first
        await r.shot(C(F, 'Search your area', 'Pick a county and community, or type a place like Red Light, ELWA or Sinkor.'), tap=btn, dur=3.6)
        await btn.click(); await pg.wait_for_timeout(2500)
        await r.shot(C(F, 'See what is free right now', 'Every result shows the price, the badge and the day the owner last confirmed it is still free.'), dur=4.4)
        flt = pg.locator('button:visible:has-text("Filters")').first
        await r.shot(C(F, 'Narrow it down', 'Filter by price, bathroom, water, electricity and more.'), tap=flt, dur=2.6)
        await flt.click(); await pg.wait_for_timeout(1200)
        await r.shot(C(F, 'Filters made for Liberia', 'Pipe or well water, LEC, solar or generator, shared or private bathroom, months in advance.'), dur=4.2)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(600)
        if await pg.locator('div[role=dialog]').count():
            close = pg.locator('div[role=dialog] button[aria-label*="Close"], div[role=dialog] button:has-text("Close")').first
            if await close.count(): await close.click(); await pg.wait_for_timeout(500)
        card = pg.locator(f'a[href="/listing/{dup}"]').first
        await r.shot(C(F, 'Open a room', 'Tap a room to see all its photos and details.'), tap=card, dur=2.6)
        await card.click(); await pg.wait_for_timeout(2500)
        await r.shot(C(F, 'Real photos, clear price', 'Prices in US$ with the Liberian dollar amount beside them, and the exact day it was last confirmed.'), dur=4.4)
        thumb = pg.locator('main button:has(img) >> nth=1')
        if await thumb.count():
            await r.shot(C(F, 'Look around the place', 'Inside, outside and the bathroom: 3 to 5 real photos on every listing.'), tap=thumb, dur=2.8)
            await thumb.click(); await pg.wait_for_timeout(1200)
            await r.shot(C(F, 'Look around the place', 'Photos made or edited with AI are refused, and reused photos are flagged.'), dur=3.4)
        await r.pan(C(F, 'Know before you go', 'Water, electricity, kitchen, fence and advance. A badge shows exactly what MonKpa checked.'), tap=pg.locator('text=What MonKpa checked').first, dur=6.5)
        await pg.evaluate('window.scrollTo(0,0)'); await pg.wait_for_timeout(500)
        call = pg.locator('button:visible:has-text("Call owner")').first
        await r.shot(C(F, 'Call the owner directly', 'No agent in the middle. Sign in once with your phone number to see it.'), tap=call, dur=3.4)
        await call.click(); await pg.wait_for_timeout(1500)
        await sign_in_form(pg, '0886 555 210')
        send = pg.locator('button[type=submit]:visible').first
        await r.shot(C('Signing in', 'Sign in with your phone', 'Enter your Liberian number and confirm you are 18 or older. No password to remember.'), tap=send, dur=4.0)
        await send.click(); await pg.wait_for_timeout(1500)
        await pg.fill('input[autocomplete=one-time-code]', code()); await pg.wait_for_timeout(300)
        ver = pg.locator('button:visible:has-text("Verify")').first
        await r.shot(C('Signing in', 'Type the 6-digit code', 'MonKpa sends the code by SMS. Each code works once and only for a few minutes.'), tap=ver, dur=3.6)
        await ver.click(); await pg.wait_for_timeout(1800)
        if await pg.locator('input[autocomplete=name]').count():
            await pg.fill('input[autocomplete=name]', 'Fatu Kamara'); await pg.wait_for_timeout(200)
            sv = pg.locator('button:visible:has-text("Save profile")').first
            await r.shot(C('Signing in', 'Add your name', 'Owners see who is calling. Your number is never shown on a listing.'), tap=sv, dur=3.2)
            await sv.click(); await pg.wait_for_timeout(2200)
        await pg.wait_for_timeout(800)
        await r.shot(C(F, 'The number is yours', 'Call or WhatsApp the owner. MonKpa keeps a list of the owners you contacted.'), dur=4.0)
        heart = pg.locator('button[aria-label="Save to favourites"]:visible').first
        if await heart.count():
            await r.shot(C(F, 'Save it for later', 'Tap the heart to keep rooms you like and compare them.'), tap=heart, dur=2.8)
            await heart.click(); await pg.wait_for_timeout(1200)
        await pg.goto(WEB + '/saved'); await pg.wait_for_timeout(2200)
        await r.shot(C(F, 'Your saved rooms', 'Saved rooms stay on your account, on any phone you sign in with.'), dur=3.6)
        await pg.goto(WEB + '/account'); await pg.wait_for_timeout(1200)
        out = pg.locator('button:visible:has-text("Sign out")').first
        if await out.count(): await out.click(); await pg.wait_for_timeout(1200)

        # ---------- Lister ----------
        L = 'Posting a place'
        await pg.goto(WEB + '/sign-in?next=/create-listing'); await pg.wait_for_timeout(1200)
        await sign_in_form(pg, '0886 111 222')
        await pg.click('button[type=submit]'); await pg.wait_for_timeout(1500)
        await pg.fill('input[autocomplete=one-time-code]', code()); await pg.click('button:visible:has-text("Verify")'); await pg.wait_for_timeout(1800)
        if await pg.locator('input[autocomplete=name]').count():
            await pg.fill('input[autocomplete=name]', 'Moses Tarnue'); await pg.click('button:visible:has-text("Save profile")'); await pg.wait_for_timeout(2000)
        if '/create-listing' not in pg.url:
            await pg.goto(WEB + '/create-listing'); await pg.wait_for_timeout(1500)
        nxt = pg.locator('button:visible:has-text("Next step")').first
        await r.shot(C(L, 'Post a place in 7 steps', 'Owners sign in and tap Post. Posting is free during the first year. Step 1: the type of place.'), tap=nxt, dur=4.2, wait=800)
        await nxt.click(); await pg.wait_for_timeout(700)
        await pg.fill('main input[type=text] >> nth=0', 'Clean single room near Red Light market')
        Lb = lambda t: pg.locator('main label', has=pg.locator(f'span:text-is("{t}")')).locator('select, input')
        await Lb('Rent').fill('30'); await pg.wait_for_timeout(300)
        await Lb('Type of room').select_option('single_room'); await Lb('Bathroom').select_option('shared'); await Lb('Water source').select_option('well'); await Lb('Electricity').select_option('lec')
        await Lb('Kitchen (optional)').select_option('shared'); await Lb('Fence or gate (optional)').select_option('yes'); await Lb('Furnished (optional)').select_option('no'); await Lb('Months of rent paid in advance (optional)').select_option('3')
        await pg.fill('textarea', 'Freshly painted room in a fenced compound with well water and an LEC line. Five minutes from the main road and the market.')
        await pg.evaluate('window.scrollTo(0,0)'); await pg.wait_for_timeout(300)
        await r.pan(C(L, 'Details and price', 'Title, rent and the room details seekers ask about. MonKpa shows the price in both currencies.'), tap=pg.locator('button:visible:has-text("Next step")').first, dur=6.0)
        await pg.locator('button:visible:has-text("Next step")').first.click(); await pg.wait_for_timeout(1500)
        await pg.select_option('main select >> nth=0', label='Greater Monrovia'); await pg.wait_for_timeout(700)
        await pg.fill('input[role=combobox]', 'Red Light'); await pg.click('li[role=option]:has-text("Red Light")'); await pg.wait_for_timeout(500)
        await pg.click('button:visible:has-text("Adjust pin")'); await pg.wait_for_timeout(300)
        await pg.fill('input[step="0.000001"] >> nth=0', '6.2853'); await pg.fill('input[step="0.000001"] >> nth=1', '-10.7058')
        await pg.evaluate('window.scrollTo(0,0)'); await pg.wait_for_timeout(300)
        await r.shot(C(L, 'Where it is', 'County, district and community from the official list. Seekers see the pin within about 200 m, never the exact door.'), dur=4.6)
        await pg.click('button:visible:has-text("Save draft")'); await pg.wait_for_timeout(1800)
        await pg.set_input_files('input[type=file][multiple]', [f'{PHOTOS}/red-light-sitting-room.jpg', f'{PHOTOS}/red-light-outside.jpg', f'{PHOTOS}/duport-bathroom.jpg'])
        await pg.wait_for_timeout(5000)
        await pg.evaluate('window.scrollTo(0,0)'); await pg.wait_for_timeout(300)
        await r.pan(C(L, 'Add 3 to 5 real photos', 'Inside, outside and the bathroom. Location data inside photos is removed on the phone before upload.'), tap=pg.locator('button:visible:has-text("Next step")').first, dur=5.5)
        await pg.locator('button:visible:has-text("Next step")').first.click(); await pg.wait_for_timeout(800)
        await r.shot(C(L, 'How seekers reach you', 'Calls and WhatsApp go to your confirmed number. You choose which to show.'), dur=3.6)
        await pg.locator('button:visible:has-text("Next step")').first.click(); await pg.wait_for_timeout(1500)
        await r.pan(C(L, 'Check it before it goes out', 'The preview shows the listing exactly as seekers will see it.'), tap=pg.locator('button:visible:has-text("Submit for review")').first, dur=6.0)
        await pg.locator('button:visible:has-text("Submit for review")').first.click(); await pg.wait_for_timeout(2000)
        await r.shot(C(L, 'Sent for review', 'MonKpa checks every new listing before it appears in search, to keep scams out.'), dur=3.8)
        await pg.goto(WEB + '/my-listings'); await pg.wait_for_timeout(2000)
        lid = sql("select id from Listing where title like 'Clean single room near Red Light%' limit 1")
        await r.shot(C(L, 'Your listings', 'See each listing\'s status. Confirm it is still free every 14 days with one tap, or it leaves search.'), dur=4.4)

        # ---------- Trust ----------
        T = 'Trust and safety'
        await pg.goto(WEB + '/verification'); await pg.wait_for_timeout(1500)
        await r.pan(C(T, 'Verified and Certified badges', 'Verified: MonKpa checked photos, video and ownership papers. Certified: a team member visited the place.'), dur=5.5)
        await pg.goto(WEB + '/safety'); await pg.wait_for_timeout(1500)
        await r.shot(C(T, 'Safety Centre', 'Never pay before you see the place and meet the owner. Report a listing in two taps.'), dur=4.0)
        await pg.goto(WEB + '/help'); await pg.wait_for_timeout(1500)
        q = pg.locator('details[data-help-item] summary').nth(1)
        await r.shot(C(T, 'Help & FAQ', 'Answers for people looking for a place and for owners, searchable on any phone.'), tap=q, dur=3.4)
        await q.click(); await pg.wait_for_timeout(700)
        await r.shot(C(T, 'Help & FAQ', 'Each answer links straight to the right screen.'), dur=3.2)
        await b.close()

        # ---------- Admin (desktop) ----------
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        dctx = await b.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        dp = await dctx.new_page()
        d = Rec(dp, 'desk')
        A = 'Running MonKpa'
        await dp.goto(WEB + '/'); await dp.wait_for_timeout(2500)
        await d.shot(C(A, 'Works on every screen', 'The same MonKpa on phones, tablets and computers.'), dur=4.0)
        await dp.goto(WEB + '/sign-in?next=/admin'); await dp.wait_for_timeout(1000)
        await sign_in_form(dp, '0770 000 001')
        await dp.click('button[type=submit]'); await dp.wait_for_timeout(1500)
        await dp.fill('input[autocomplete=one-time-code]', code()); await dp.click('button:visible:has-text("Verify")'); await dp.wait_for_timeout(1800)
        if await dp.locator('input[autocomplete=name]').count():
            await dp.fill('input[autocomplete=name]', 'Founder'); await dp.click('button:visible:has-text("Save profile")'); await dp.wait_for_timeout(1500)
        sql("INSERT IGNORE INTO UserRole (userId, roleId) SELECT u.id, r.id FROM User u, Role r WHERE u.phoneE164='+231770000001' AND r.`key`='super_admin'")
        await dp.goto(WEB + '/admin'); await dp.wait_for_timeout(2000)
        import sys; sys.path.insert(0, '/home/claude/scripts')
        from mfa_ui import pass_mfa
        await pass_mfa(dp, 'admin'); await dp.wait_for_timeout(1500)
        rev = dp.locator('td button:visible:has-text("Review")').first
        await d.shot(C(A, 'The review queue', 'Staff sign in with a phone code plus an authenticator app, then review new listings in order.'), tap=rev, dur=4.6)
        await rev.click(); await dp.wait_for_timeout(1500)
        ap = dp.locator('div[role=dialog] button:visible:has-text("Approve")').first
        await d.shot(C(A, 'Check and approve', 'Photos, details, AI and duplicate-photo checks side by side. Approve, ask for changes, or reject.'), tap=ap, dur=4.8)
        await ap.click(); await dp.wait_for_timeout(400)
        cf = dp.locator('button:visible:has-text("Confirm approve")').first
        await cf.click(); await dp.wait_for_timeout(1800)
        await d.shot(C(A, 'Live in search', 'The owner gets a message, and the room appears in search right away.'), dur=3.6)
        st = dp.locator('nav[aria-label="Admin navigation"] >> text=Settings').first
        if await st.count():
            await st.click(); await dp.wait_for_timeout(2000)
            await d.pan(C(A, 'Settings and feature switches', 'Chat, reviews, payments, booking and more are built and switched on when ready. Every change is audited.'), dur=6.5)
        await b.close()
        print('listing', lid)
    json.dump(beats, open('/home/claude/demo/beats.json', 'w'), indent=1)
    print(len(beats), 'beats', round(sum(x['dur'] for x in beats), 1), 's')

asyncio.run(main())
