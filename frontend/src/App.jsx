import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import SiteLayout from './components/Layout'
import DashLayout from './components/DashLayout'
import AuthModal from './components/AuthModal'
import { PageLoader } from './components/ui'
import Home from './pages/Home'
import Search from './pages/Search'
import Property from './pages/Property'
import Checkout from './pages/Checkout'
import HostLanding from './pages/HostLanding'
import { Bookings, Favorites, Notifications, Profile, StaticPage, Support } from './pages/Account'
import { HostHome, HostProperties } from './pages/host/HostPages'
import { HostBookings } from './pages/host/HostBookings'
import PropertyWizard from './pages/host/PropertyWizard'
import ListingFlow from './pages/host/ListingFlow'
import { HostCalendar } from './pages/host/HostCalendar'
import { HostInbox, HostReports, HostServices } from './pages/host/HostMore'
import { ProviderBookings, ProviderEarnings, ProviderHome, ProviderServices } from './pages/provider/ProviderPages'
import { AdminCatalog, AdminNotifications, AdminOffers, AdminServices, AdminSettings } from './pages/admin/AdminPages'
import { AdminHome } from './pages/admin/AdminDashboard'
import { AdminBookings } from './pages/admin/AdminBookings'
import { AdminPolicies } from './pages/admin/AdminPolicies'
import { AdminFinance } from './pages/admin/AdminFinance'
import { AdminClaims } from './pages/admin/AdminClaims'
import { AdminChatSafety } from './pages/admin/AdminChatSafety'
import { AdminAudit, AdminReviews } from './pages/admin/AdminModeration'
import { AdminTickets } from './pages/admin/AdminSupport'
import { AdminUsers, AdminVerifications } from './pages/admin/AdminAccounts'
import { AdminProperties } from './pages/admin/AdminListings'
import { Claims, Verification } from './pages/UserCenter'
import { Messages } from './pages/Messages'
import ContactHost from './pages/ContactHost'
import PaymentResult, { PaymentDemo } from './pages/PaymentResult'
import { AdminPayments } from './pages/admin/AdminPayments'
import { useAuth } from './lib/store'

const hostLinks = [
  ['/host', 'layout-dashboard', 'الرئيسية', 'Overview'],
  ['/host/properties', 'building-2', 'أماكني', 'Properties'],
  ['/host/calendar', 'calendar-days', 'التقويم والأسعار', 'Calendar & pricing'],
  ['/host/bookings', 'calendar-check', 'الحجوزات', 'Bookings'],
  ['/host/services', 'sparkles', 'اطلب خدمات', 'Services'],
  ['/host/reports', 'bar-chart-3', 'تقاريري', 'Reports'],
  ['/host/inbox', 'message-square', 'رسائل الضيوف', 'Guests'],
  ['/host/claims', 'shield-alert', 'طلبات التعويض', 'Claims'],
  ['/host/support', 'life-buoy', 'الدعم والمساعدة', 'Support'],
  ['/profile', 'settings', 'إعدادات حسابي', 'Account'],
]
const providerLinks = [
  ['/provider', 'layout-dashboard', 'الرئيسية', 'Home'],
  ['/provider/bookings', 'calendar-check', 'الحجوزات', 'Bookings'],
  ['/provider/services', 'wrench', 'خدماتي', 'My services'],
  ['/provider/earnings', 'wallet', 'أرباحي', 'Earnings'],
  ['/provider/support', 'life-buoy', 'الدعم والمساعدة', 'Support'],
  ['/profile', 'settings', 'الإعدادات', 'Settings'],
]
const adminLinks = [
  ['/admin', 'layout-dashboard', 'الرئيسية', 'Overview'],
  ['/admin/tickets', 'life-buoy', 'الدعم', 'Support'],
  ['/admin/users', 'users', 'الحسابات', 'Accounts'],
  ['/admin/verifications', 'badge-check', 'توثيق الهوية', 'ID verification'],
  ['/admin/properties', 'building-2', 'مراجعة الوحدات', 'Listing review'],
  ['/admin/bookings', 'calendar-check', 'الحجوزات', 'Bookings'],
  ['/admin/finance', 'wallet', 'الحسابات المالية', 'Finance'],
  ['/admin/payments', 'credit-card', 'بوابات الدفع', 'Payment gateways'],
  ['/admin/claims', 'shield-alert', 'التعويضات', 'Compensation'],
  ['/admin/chat-safety', 'message-square-warning', 'أمان المحادثات', 'Chat safety'],
  ['/admin/reviews', 'star', 'التقييمات', 'Reviews'],
  ['/admin/policies', 'file-x', 'سياسات الإلغاء', 'Cancellation policies'],
  ['/admin/services', 'wrench', 'خدماتي', 'Services'],
  ['/admin/offers', 'tag', 'العروض المميزة', 'Offers'],
  ['/admin/notifications', 'megaphone', 'إدارة الإشعارات', 'Notifications'],
  ['/admin/catalog', 'list-checks', 'القوائم والتصنيفات', 'Catalog'],
  ['/admin/audit', 'scroll-text', 'سجل العمليات', 'Audit log'],
  ['/admin/settings', 'settings', 'الإعدادات', 'Settings'],
]

function RequireUser({ children }) {
  const { user, requireAuth } = useAuth()
  useEffect(() => { if (!user) requireAuth({ mode: 'login' }) }, [user]) // eslint-disable-line react-hooks/exhaustive-deps
  return user ? children : <PageLoader />
}

export default function App() {
  return (
    <>
      <Routes>
        <Route element={<SiteLayout />}>
          <Route index element={<Home />} />
          <Route path="search" element={<Search />} />
          <Route path="property/:id" element={<Property />} />
          <Route path="contact-host/:id" element={<ContactHost />} />
          <Route path="host-with-us" element={<HostLanding />} />
          <Route path="checkout/:id" element={<RequireUser><Checkout /></RequireUser>} />
          <Route path="payment/demo/:id" element={<RequireUser><PaymentDemo /></RequireUser>} />
          <Route path="payment/:id" element={<RequireUser><PaymentResult /></RequireUser>} />
          <Route path="bookings" element={<RequireUser><Bookings /></RequireUser>} />
          <Route path="favorites" element={<RequireUser><Favorites /></RequireUser>} />
          <Route path="profile" element={<RequireUser><Profile /></RequireUser>} />
          <Route path="notifications" element={<RequireUser><Notifications /></RequireUser>} />
          <Route path="support" element={<RequireUser><Support /></RequireUser>} />
          <Route path="verification" element={<RequireUser><Verification /></RequireUser>} />
          <Route path="claims" element={<RequireUser><Claims /></RequireUser>} />
          <Route path="messages" element={<RequireUser><Messages /></RequireUser>} />
          {['about', 'terms', 'privacy', 'faq'].map((k) => <Route key={k} path={k} element={<StaticPage kind={k} />} />)}
        </Route>

        <Route path="host/properties/new" element={<RequireUser><ListingFlow /></RequireUser>} />
        <Route path="host" element={<DashLayout roles={['Host']} links={hostLinks} title="المضيف · Host" />}>
          <Route index element={<HostHome />} />
          <Route path="properties" element={<HostProperties />} />
          <Route path="properties/:id" element={<PropertyWizard />} />
          <Route path="bookings" element={<HostBookings />} />
          <Route path="services" element={<HostServices />} />
          <Route path="reports" element={<HostReports />} />
          <Route path="inbox" element={<HostInbox />} />
          <Route path="claims" element={<Claims host />} />
          <Route path="support" element={<Support />} />
          <Route path="calendar" element={<HostCalendar />} />
        </Route>

        <Route path="provider" element={<DashLayout roles={['Provider', 'Admin']} links={providerLinks} title="مقدم الخدمة · Provider" />}>
          <Route index element={<ProviderHome />} />
          <Route path="bookings" element={<ProviderBookings />} />
          <Route path="services" element={<ProviderServices />} />
          <Route path="earnings" element={<ProviderEarnings />} />
          <Route path="support" element={<Support />} />
        </Route>

        <Route path="admin" element={<DashLayout roles={['Admin']} links={adminLinks} title="الإدارة · Admin" />}>
          <Route index element={<AdminHome />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="verifications" element={<AdminVerifications />} />
          <Route path="properties" element={<AdminProperties />} />
          <Route path="bookings" element={<AdminBookings />} />
          <Route path="finance" element={<AdminFinance />} />
          <Route path="payments" element={<AdminPayments />} />
          <Route path="claims" element={<AdminClaims />} />
          <Route path="chat-safety" element={<AdminChatSafety />} />
          <Route path="reviews" element={<AdminReviews />} />
          <Route path="policies" element={<AdminPolicies />} />
          <Route path="audit" element={<AdminAudit />} />
          <Route path="services" element={<AdminServices />} />
          <Route path="offers" element={<AdminOffers />} />
          <Route path="notifications" element={<AdminNotifications />} />
          <Route path="tickets" element={<AdminTickets />} />
          <Route path="catalog" element={<AdminCatalog />} />
          <Route path="settings" element={<AdminSettings />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AuthModal />
    </>
  )
}
