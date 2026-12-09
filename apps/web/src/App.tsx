import { lazy, Suspense, useEffect } from 'react';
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
const CreateListing = lazy(() => import('./pages/CreateListing').then((module) => ({ default: module.CreateListing })));
const MyListingsPage = lazy(() => import('./pages/MyListings').then((module) => ({ default: module.MyListingsPage })));
const AdminPage = lazy(() => import('./pages/Admin').then((module) => ({ default: module.AdminPage })));

/** New screens open at the top, as separate pages do in the mockups. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Screens follow the Stitch mobile mockups (docs/implementation/UI-SPEC-ALIGNMENT.md). */
export default function App() {
  return (
    <AuthProvider>
      <AppState>
        <ScrollToTop />
        <Suspense fallback={<p className="p-gutter-md font-body text-body-md text-light-on-surface-variant">Loading…</p>}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/location" element={<SelectLocation />} />
          <Route path="/listing/:id" element={<ListingDetails />} />
          <Route path="/sign-in" element={<SignIn />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/saved" element={<SavedPage />} />
          <Route path="/contacts" element={<ContactHistoryPage />} />
          <Route path="/safety" element={<SafetyPage />} />
          <Route path="/verification" element={<VerificationInfoPage />} />
          <Route path="/create-listing" element={<CreateListing />} />
          <Route path="/my-listings" element={<MyListingsPage />} />
          <Route path="/my-listings/:id/edit" element={<CreateListing key="edit" />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </Suspense>
      </AppState>
    </AuthProvider>
  );
}
