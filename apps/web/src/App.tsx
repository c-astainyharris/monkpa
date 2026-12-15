import { OfflineBanner } from './ui/offline';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from './auth';
import { SignIn } from './SignIn';
import { AccountPage } from './pages/Account';
import { Home } from './pages/Home';
import { NotFoundPage, SafetyPage, VerificationInfoPage } from './pages/Info';
import { ListingDetails } from './pages/ListingDetails';
import { ContactHistoryPage, SavedPage } from './pages/Saved';
import { SearchPage } from './pages/Search';
import { SelectLocation } from './pages/SelectLocation';
import { AppState } from './ui/state';

// Lister and staff screens load only when opened, keeping the seeker's first download small
// (spec: JavaScript under 120 KB compressed).
const CreateListing = lazy(() =>
  import('./pages/CreateListing').then((module) => ({
    default: module.CreateListing,
  })),
);
const MyListingsPage = lazy(() =>
  import('./pages/MyListings').then((module) => ({
    default: module.MyListingsPage,
  })),
);
const FeedbackPage = lazy(() => import('./pages/Feedback').then((module) => ({ default: module.FeedbackPage })));
const ConfirmPage = lazy(() => import('./pages/Confirm').then((module) => ({ default: module.ConfirmPage })));
const MessagesPage = lazy(() => import('./pages/Messages').then((module) => ({ default: module.MessagesPage })));
const NewChatPage = lazy(() => import('./pages/Messages').then((module) => ({ default: module.NewChatPage })));
const ChatPage = lazy(() => import('./pages/Messages').then((module) => ({ default: module.ChatPage })));
const PayListingPage = lazy(() => import('./pages/Payments').then((module) => ({ default: module.PayListingPage })));
const MyPaymentsPage = lazy(() => import('./pages/Payments').then((module) => ({ default: module.MyPaymentsPage })));
const BookPage = lazy(() => import('./pages/Bookings').then((module) => ({ default: module.BookPage })));
const BookingsPage = lazy(() => import('./pages/Bookings').then((module) => ({ default: module.BookingsPage })));
const BookingPage = lazy(() => import('./pages/Bookings').then((module) => ({ default: module.BookingPage })));
const PromotePage = lazy(() => import('./pages/Promotions').then((module) => ({ default: module.PromotePage })));
const MyPromotionsPage = lazy(() => import('./pages/Promotions').then((module) => ({ default: module.MyPromotionsPage })));
const AgentPortalPage = lazy(() => import('./pages/AgentPortal').then((module) => ({ default: module.AgentPortalPage })));
const DisputesPage = lazy(() => import('./pages/Disputes').then((module) => ({ default: module.DisputesPage })));
const DisputePage = lazy(() => import('./pages/Disputes').then((module) => ({ default: module.DisputePage })));
const OpenDisputePage = lazy(() => import('./pages/Disputes').then((module) => ({ default: module.OpenDisputePage })));
const BulkPage = lazy(() => import('./pages/Bulk').then((module) => ({ default: module.BulkPage })));
const HelpPage = lazy(() => import('./pages/Help').then((module) => ({ default: module.HelpPage })));
const TermsPage = lazy(() => import('./pages/Legal').then((module) => ({ default: module.TermsPage })));
const PrivacyPage = lazy(() => import('./pages/Legal').then((module) => ({ default: module.PrivacyPage })));
const OwnerConfirmPage = lazy(() => import('./pages/OwnerConfirm').then((module) => ({ default: module.OwnerConfirmPage })));
const VerificationRequestPage = lazy(() => import('./pages/Verification').then((module) => ({ default: module.VerificationRequestPage })));
const DashboardPage = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.DashboardPage })));
const ListingAnalyticsPage = lazy(() => import('./pages/Dashboard').then((module) => ({ default: module.ListingAnalyticsPage })));
const AdminPage = lazy(() => import('./pages/Admin').then((module) => ({ default: module.AdminPage })));

/** New screens open at the top, as separate pages do in the mockups. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** A short fade when moving to another page (opacity only, so fixed bars stay in place). */
function PageFade({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return (
    <div key={pathname} className="animate-fade-in">
      {children}
    </div>
  );
}

function PageLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center" role="status" aria-label="Loading">
      <span className="w-8 h-8 rounded-full border-2 border-light-outline-variant border-t-light-primary animate-spin" />
    </div>
  );
}

/** Screens follow the Stitch mobile mockups (docs/implementation/UI-SPEC-ALIGNMENT.md). */
export default function App() {
  return (
    <AuthProvider>
      <AppState>
        <ScrollToTop />
        <OfflineBanner />
        <Suspense fallback={<PageLoading />}>
          <PageFade>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/location" element={<SelectLocation />} />
              <Route path="/listing/:id" element={<ListingDetails />} />
              {/* REQ-SEO-001: the shareable address; the server adds the WhatsApp preview tags. */}
              <Route path="/l/:county/:community/:slug" element={<ListingDetails />} />
              <Route path="/l/:slug" element={<ListingDetails />} />
              <Route path="/sign-in" element={<SignIn />} />
              <Route path="/account" element={<AccountPage />} />
              <Route path="/saved" element={<SavedPage />} />
              <Route path="/contacts" element={<ContactHistoryPage />} />
              <Route path="/safety" element={<SafetyPage />} />
              <Route path="/verification" element={<VerificationInfoPage />} />
              <Route path="/create-listing" element={<CreateListing />} />
              <Route path="/my-listings" element={<MyListingsPage />} />
              <Route path="/my-listings/:id/edit" element={<CreateListing key="edit" />} />
              <Route path="/my-listings/:id/verify" element={<VerificationRequestPage />} />
              <Route path="/my-listings/:id/analytics" element={<ListingAnalyticsPage />} />
              <Route path="/dashboard" element={<DashboardPage />} />
              <Route path="/admin" element={<AdminPage />} />
            <Route path="/confirm/:token" element={<ConfirmPage />} />
            {/* Field agents: the owner confirms a listing made for them (SMS link). */}
            <Route path="/owner-confirm/:token" element={<OwnerConfirmPage />} />
            {/* In-app chat (feature.messaging): the pages say "not available" while it is off. */}
            <Route path="/messages" element={<MessagesPage />} />
            <Route path="/messages/new" element={<NewChatPage />} />
            <Route path="/messages/:id" element={<ChatPage />} />
            <Route path="/my-listings/:id/pay" element={<PayListingPage />} />
            <Route path="/account/payments" element={<MyPaymentsPage />} />
            <Route path="/book/:listingId" element={<BookPage />} />
            <Route path="/bookings" element={<BookingsPage />} />
            <Route path="/bookings/:id" element={<BookingPage />} />
            <Route path="/my-listings/:id/promote" element={<PromotePage />} />
            <Route path="/promotions" element={<MyPromotionsPage />} />
            <Route path="/agent-portal" element={<AgentPortalPage />} />
            <Route path="/disputes" element={<DisputesPage />} />
            <Route path="/disputes/new" element={<OpenDisputePage />} />
            <Route path="/disputes/:id" element={<DisputePage />} />
            <Route path="/bulk" element={<BulkPage />} />
            <Route path="/feedback" element={<FeedbackPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="/terms" element={<TermsPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </PageFade>
        </Suspense>
      </AppState>
    </AuthProvider>
  );
}
