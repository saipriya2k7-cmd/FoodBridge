import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Flag,
  History,
  LayoutDashboard,
  MapPin,
  Search,
  Send,
  ShoppingBasket,
  Thermometer,
  Truck,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import {
  FOOD_CATEGORIES,
  FoodDonation,
  FoodRequest,
  REPORT_REASONS,
  ReportReason,
  UserPrivateContact,
  UserProfile,
  UserRoleCredentials,
} from '../types';
import { createSafeId, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { upgradeLegacyDonationForDisplay } from '../data/realisticPresets';
import {
  formatDateTime12h,
  formatSingle12hValue,
  Meridiem,
  parseSingle12hValue,
} from '../utils/timeFormat';
import { SidebarLayout, SidebarNavItem } from './SidebarLayout';
import { ProfilePage } from './ProfilePage';
import { FoodCategoryVisual } from './BowlIllustration';

export type NgoPage =
  | 'dashboard'
  | 'available'
  | 'search'
  | 'requests'
  | 'pickups'
  | 'history'
  | 'profile';

interface NgoWorkspaceProps {
  profile: UserProfile;
  userEmail: string | null | undefined;
  privateContact: UserPrivateContact | null;
  roleCredentials: UserRoleCredentials | null;
  donations: FoodDonation[];
  requests: FoodRequest[];
  loading: boolean;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onOpenRoleSwitch?: () => void;
  onRefreshProfile: () => Promise<void>;
  onSignOut: () => void;
}

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_STEP = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];

function getSafetyStatus(expiresAt: string): {
  label: string;
  tone: 'fresh' | 'soon' | 'expired';
} {
  const exp = new Date(expiresAt).getTime();
  if (Number.isNaN(exp)) return { label: 'Check expiry', tone: 'fresh' };
  const diffHours = (exp - Date.now()) / (1000 * 60 * 60);
  if (diffHours <= 0) return { label: 'Expired', tone: 'expired' };
  if (diffHours <= 4) return { label: `Urgent (${Math.ceil(diffHours)}h left)`, tone: 'soon' };
  return { label: `Safe (${Math.round(diffHours)}h left)`, tone: 'fresh' };
}

export function NgoWorkspace({
  profile,
  userEmail,
  privateContact,
  roleCredentials,
  donations,
  requests,
  loading,
  unreadNotifications,
  onOpenNotifications,
  onOpenRoleSwitch,
  onRefreshProfile,
  onSignOut,
}: NgoWorkspaceProps) {
  const [activePage, setActivePage] = useState<NgoPage>('dashboard');

  // Search & Filter states (Storage condition filter removed per user preference)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedCity, setSelectedCity] = useState('All');

  // Request status tab
  const [requestStatusTab, setRequestStatusTab] = useState<
    'all' | 'pending' | 'accepted' | 'completed' | 'rejected'
  >('all');

  // Request modal (with 12-hour Proposed Pickup Time)
  const [requestTarget, setRequestTarget] = useState<FoodDonation | null>(null);
  const [requestedQty, setRequestedQty] = useState<number>(1);
  const [propHour, setPropHour] = useState(3);
  const [propMinute, setPropMinute] = useState(0);
  const [propMeridiem, setPropMeridiem] = useState<Meridiem>('PM');
  const [ngoPhone, setNgoPhone] = useState(privateContact?.phone || '');
  const [requestMsg, setRequestMsg] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);

  // Report modal
  const [reportTarget, setReportTarget] = useState<FoodDonation | null>(null);
  const [reportReason, setReportReason] = useState<ReportReason>('Expired or Unsafe Food');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState('');

  const availableDonations = useMemo(
    () =>
      donations
        .filter((d) => d.status === 'available')
        .map(upgradeLegacyDonationForDisplay),
    [donations]
  );

  const myRequests = useMemo(
    () => requests.filter((r) => r.ngoId === profile.uid),
    [requests, profile.uid]
  );

  const approvedPickups = useMemo(
    () => myRequests.filter((r) => r.status === 'accepted'),
    [myRequests]
  );

  const completedHistory = useMemo(
    () => myRequests.filter((r) => r.status === 'completed'),
    [myRequests]
  );

  const locationOptions = useMemo(() => {
    const presetLocations = [
      'Bengaluru',
      'Indiranagar',
      'Koramangala',
      'Jayanagar',
      'HSR Layout',
      'Whitefield',
      'Electronic City',
      'Malleshwaram',
      'Mumbai',
      'Delhi',
      'Hyderabad',
      'Chennai',
      'Pune',
      'Kolkata',
      'Ahmedabad',
      'Jaipur',
    ];
    const set = new Set<string>(presetLocations);
    availableDonations.forEach((d) => {
      if (d.city) set.add(d.city.trim());
      if (d.locationArea) set.add(d.locationArea.trim());
    });
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [availableDonations]);

  const filteredSearchDonations = useMemo(() => {
    return availableDonations.filter((d) => {
      if (selectedCategory !== 'All' && d.category !== selectedCategory) return false;
      if (selectedCity !== 'All') {
        const locHay = `${d.city} ${d.locationArea}`.toLowerCase();
        if (!locHay.includes(selectedCity.toLowerCase())) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${d.foodName} ${d.description} ${d.donorOrg} ${d.locationArea} ${d.city}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [availableDonations, selectedCategory, selectedCity, searchQuery]);

  const filteredRequests = useMemo(() => {
    if (requestStatusTab === 'all') return myRequests;
    return myRequests.filter((r) => r.status === requestStatusTab);
  }, [myRequests, requestStatusTab]);

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'available',
      label: 'Available Food',
      icon: <ShoppingBasket className="w-4 h-4" />,
      badge: availableDonations.length,
    },
    { id: 'search', label: 'Search & Filter', icon: <Search className="w-4 h-4" /> },
    {
      id: 'requests',
      label: 'My Requests',
      icon: <Send className="w-4 h-4" />,
      badge: myRequests.filter((r) => r.status === 'pending').length,
    },
    {
      id: 'pickups',
      label: 'Pickup Details',
      icon: <Truck className="w-4 h-4" />,
      badge: approvedPickups.length,
    },
    { id: 'history', label: 'Donation History', icon: <History className="w-4 h-4" /> },
    { id: 'profile', label: 'Profile', icon: <User className="w-4 h-4" /> },
  ];

  const pageMeta: Record<NgoPage, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'NGO Dashboard',
      subtitle: 'Overview of your food requests, approved pickups, and received donations.',
    },
    available: {
      title: 'Available Food',
      subtitle: 'Browse surplus food donations nearby with preparation and expiry safety details.',
    },
    search: {
      title: 'Search & Filter Food',
      subtitle: 'Find food donations by category and location.',
    },
    requests: {
      title: 'My Requests',
      subtitle: 'Track pending, accepted, and rejected requests submitted by your organization.',
    },
    pickups: {
      title: 'Pickup Details',
      subtitle: 'View approved pickup locations, time windows, and donor contact details.',
    },
    history: {
      title: 'Donation History',
      subtitle: 'Review all previously received and completed food donations.',
    },
    profile: {
      title: 'NGO Profile',
      subtitle: 'Manage your NGO organization details, registration ID, and pickup contact info.',
    },
  };

  function openRequestModal(donation: FoodDonation) {
    setRequestTarget(donation);
    setRequestedQty(donation.quantity);
    const parsedTime = parseSingle12hValue(donation.pickupTimeWindow);
    setPropHour(parsedTime.hour12);
    setPropMinute((Math.round(parsedTime.minute / 5) * 5) % 60);
    setPropMeridiem(parsedTime.meridiem);
    setNgoPhone(privateContact?.phone || '');
    setRequestMsg('');
  }

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!requestTarget) return;
    if (ngoPhone.trim().length < 5) return;

    const proposedPickupTime = formatSingle12hValue(propHour, propMinute, propMeridiem);

    setSubmittingRequest(true);
    try {
      const reqId = createSafeId('req');
      const notifId = createSafeId('ntf');
      const batch = writeBatch(db);

      batch.set(doc(db, 'foodRequests', reqId), {
        id: reqId,
        donationId: requestTarget.id,
        foodName: requestTarget.foodName,
        donorId: requestTarget.donorId,
        donorOrg: requestTarget.donorOrg,
        ngoId: profile.uid,
        ngoName: profile.displayName,
        ngoOrg: profile.organizationName,
        ngoVerified: profile.verificationStatus === 'verified',
        requestedQuantity: Math.min(Math.max(1, requestedQty), requestTarget.quantity),
        quantityUnit: requestTarget.quantityUnit,
        message: requestMsg.trim().slice(0, 400),
        proposedPickupTime: proposedPickupTime.slice(0, 80),
        pickupLocation: `${requestTarget.locationArea}, ${requestTarget.city}`.slice(0, 240),
        pickupDate: requestTarget.pickupDate,
        pickupTimeWindow: requestTarget.pickupTimeWindow,
        donorContactPhone: '',
        donorContactName: '',
        ngoContactPhone: ngoPhone.trim().slice(0, 32),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: requestTarget.donorId,
        senderId: profile.uid,
        title: 'New Food Request Received',
        message: `${profile.organizationName} requested ${requestedQty} ${requestTarget.quantityUnit} of "${requestTarget.foodName}".`,
        type: 'request',
        relatedId: reqId,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setRequestTarget(null);
      setBanner('Food request sent! Check My Requests for status updates.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'foodRequests');
    } finally {
      setSubmittingRequest(false);
    }
  }

  async function handleCancelRequest(req: FoodRequest) {
    setBusyId(req.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'foodRequests', req.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setBanner('Request cancelled.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `foodRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkCollected(req: FoodRequest) {
    setBusyId(req.id);
    try {
      const batch = writeBatch(db);
      const notifId = createSafeId('ntf');

      batch.update(doc(db, 'foodRequests', req.id), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'donations', req.donationId), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: req.donorId,
        senderId: profile.uid,
        title: 'Order Collected by NGO',
        message: `${profile.organizationName} collected "${req.foodName}" and marked the pickup completed.`,
        type: 'completed',
        relatedId: req.id,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setBanner(`Marked "${req.foodName}" as collected and moved it to Donation History.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `foodRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!reportTarget) return;
    setSubmittingReport(true);
    try {
      const repId = createSafeId('rep');
      const batch = writeBatch(db);
      batch.set(doc(db, 'reports', repId), {
        id: repId,
        donationId: reportTarget.id,
        foodName: reportTarget.foodName,
        donorId: reportTarget.donorId,
        reporterId: profile.uid,
        reporterName: profile.organizationName,
        reason: reportReason,
        details: reportDetails.trim().slice(0, 400),
        status: 'open',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setReportTarget(null);
      setReportDetails('');
      setBanner('Listing reported to Admin moderation queue.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'reports');
    } finally {
      setSubmittingReport(false);
    }
  }

  function renderDonationCard(donation: FoodDonation) {
    const safety = getSafetyStatus(donation.expiresAt);
    const alreadyRequested = myRequests.some(
      (r) => r.donationId === donation.id && ['pending', 'accepted'].includes(r.status)
    );

    return (
      <article
        key={donation.id}
        className="glass-card rounded-2xl overflow-hidden flex flex-col justify-between transition-transform hover:-translate-y-0.5"
      >
        <div>
          <FoodCategoryVisual
            category={donation.category}
            imageUrl={donation.imageUrl}
            foodName={donation.foodName}
            className="w-full h-44 border-b border-white/70"
          />
          <div className="p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 text-xs text-[#5D554A]">
              <span className="truncate">
                {donation.category} ·{' '}
                <strong className="text-[#1F1D1A] tabular-nums">
                  {donation.quantity} {donation.quantityUnit}
                </strong>{' '}
                ({donation.estimatedKg} kg)
              </span>
              <span
                className={`font-semibold whitespace-nowrap shrink-0 ${
                  safety.tone === 'expired'
                    ? 'text-red-700'
                    : safety.tone === 'soon'
                      ? 'text-[#B85B14]'
                      : 'text-emerald-700'
                }`}
              >
                {safety.label}
              </span>
            </div>

            <div>
              <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                {donation.foodName}
              </h3>
              <p className="text-xs text-[#5D554A] mt-0.5">
                Donor: {donation.donorOrg}
              </p>
              {donation.description && (
                <p className="text-sm text-[#3D372F] mt-2 line-clamp-2">{donation.description}</p>
              )}
            </div>

            <div className="pt-3 border-t border-white/70 space-y-1 text-xs text-[#3D372F]">
              <div className="flex items-center justify-between">
                <span className="text-[#5D554A]">Prepared:</span>
                <span className="font-mono tabular-nums">{formatDateTime12h(donation.preparedAt)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#5D554A]">Safe until:</span>
                <span className="font-mono tabular-nums">{formatDateTime12h(donation.expiresAt)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1 text-[#5D554A]">
                  <Thermometer className="w-3.5 h-3.5 text-[#EB8B3E]" />
                  Storage:
                </span>
                <span className="font-semibold text-[#1F1D1A]">{donation.storageCondition}</span>
              </div>
            </div>

            <div className="pt-3 border-t border-white/70 space-y-1.5 text-xs text-[#3D372F]">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-[#EB8B3E]" />
                <span className="truncate">{donation.locationArea}, {donation.city}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 text-[#EB8B3E]" />
                <span>{donation.pickupDate} · {donation.pickupTimeWindow}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-white/45 border-t border-white/75 flex items-center justify-between gap-2">
          {alreadyRequested ? (
            <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1">
              <ClipboardCheck className="w-3.5 h-3.5" />
              Request Submitted
            </span>
          ) : (
            <button
              type="button"
              onClick={() => openRequestModal(donation)}
              className="flex-1 py-2.5 px-4 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl shadow-sm cursor-pointer hover:opacity-95 transition-opacity"
            >
              Request Food
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setReportTarget(donation);
              setReportDetails('');
            }}
            aria-label={`Report ${donation.foodName}`}
            className="p-2 text-[#5D554A] hover:text-[#EB8B3E] rounded-xl cursor-pointer transition-colors"
          >
            <Flag className="w-4 h-4" />
          </button>
        </div>
      </article>
    );
  }

  const selectMiniCls =
    'px-2.5 py-2 glass-input rounded-xl text-xs font-semibold text-[#1F1D1A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40';

  return (
    <SidebarLayout
      profile={profile}
      navItems={navItems}
      activePage={activePage}
      onSelectPage={(id) => {
        setBanner('');
        setActivePage(id as NgoPage);
      }}
      pageTitle={pageMeta[activePage].title}
      pageSubtitle={pageMeta[activePage].subtitle}
      unreadNotifications={unreadNotifications}
      onOpenNotifications={onOpenNotifications}
      onOpenRoleSwitch={onOpenRoleSwitch}
      onSignOut={onSignOut}
    >
      {profile.verificationStatus === 'pending' && (
        <div className="mb-6 bg-[#FCF69E]/65 backdrop-blur-md border border-white/85 rounded-2xl px-4 py-3 text-sm text-[#1F1D1A] flex items-center gap-2.5 shadow-xs">
          <AlertTriangle className="w-4 h-4 text-[#B85B14] shrink-0" />
          <span>
            Your NGO verification is pending Admin approval. You can still browse and request food; Donors see your verification status.
          </span>
        </div>
      )}

      {banner && (
        <div className="mb-6 bg-emerald-50/90 backdrop-blur-md border border-emerald-200 text-emerald-900 rounded-2xl px-4 py-3 text-sm font-medium flex items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{banner}</span>
          </div>
          <button type="button" onClick={() => setBanner('')} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1. NGO DASHBOARD */}
      {activePage === 'dashboard' && (
        <div className="space-y-8">
          <div className="glass-hero rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 text-white">
            <div>
              <h2 className="font-display text-2xl font-extrabold">
                Welcome, {profile.displayName}
              </h2>
              <p className="text-sm text-white/95 mt-1">
                {availableDonations.length} surplus food donations are currently available for pickup.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePage('available')}
              className="px-5 py-3 bg-white/90 hover:bg-white text-[#1F1D1A] text-sm font-semibold rounded-xl shadow-md whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Browse Available Food
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Available Nearby</div>
                <div className="font-display text-3xl font-extrabold text-[#1F1D1A] tabular-nums mt-2">
                  {availableDonations.length}
                </div>
                <div className="text-xs text-[#5D554A] mt-1">Active donor listings</div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <ShoppingBasket className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">My Total Requests</div>
                <div className="font-display text-3xl font-extrabold text-[#1F1D1A] tabular-nums mt-2">
                  {myRequests.length}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {myRequests.filter((r) => r.status === 'pending').length} pending approval
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <Send className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Approved Pickups</div>
                <div className="font-display text-3xl font-extrabold text-[#EB8B3E] tabular-nums mt-2">
                  {approvedPickups.length}
                </div>
                <div className="text-xs text-[#5D554A] mt-1">Ready for collection</div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <Truck className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Received Donations</div>
                <div className="font-display text-3xl font-extrabold text-emerald-700 tabular-nums mt-2">
                  {completedHistory.length}
                </div>
                <div className="text-xs text-[#5D554A] mt-1">Completed pickups</div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#E3F5EA]/85 border border-white/80 flex items-center justify-center text-emerald-700 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Scheduled Pickups
                </h3>
                <button
                  type="button"
                  onClick={() => setActivePage('pickups')}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  Open Pickup Details
                </button>
              </div>
              {approvedPickups.length === 0 ? (
                <p className="text-sm text-[#5D554A]">No scheduled pickups at the moment.</p>
              ) : (
                <div className="divide-y divide-white/60">
                  {approvedPickups.slice(0, 4).map((p) => (
                    <div key={p.id} className="py-3 space-y-1">
                      <div className="text-sm font-bold text-[#1F1D1A]">{p.foodName}</div>
                      <div className="text-xs text-[#5D554A]">
                        {p.pickupDate} · {p.pickupTimeWindow} · {p.donorContactName} ({p.donorContactPhone})
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Recent Requests
                </h3>
                <button
                  type="button"
                  onClick={() => setActivePage('requests')}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {myRequests.length === 0 ? (
                <p className="text-sm text-[#5D554A]">You have not requested any food yet.</p>
              ) : (
                <div className="divide-y divide-white/60">
                  {myRequests.slice(0, 4).map((r) => (
                    <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#1F1D1A] truncate">{r.foodName}</div>
                        <div className="text-xs text-[#5D554A] truncate">
                          {r.donorOrg} · {r.requestedQuantity} {r.quantityUnit}
                        </div>
                      </div>
                      <span className="text-xs font-semibold capitalize text-[#EB8B3E]">
                        {r.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* 2. AVAILABLE FOOD */}
      {activePage === 'available' && (
        <div className="space-y-6">
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-96 glass-card rounded-2xl animate-pulse" />
              ))}
            </div>
          ) : availableDonations.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center">
              <p className="font-display text-lg font-bold text-[#1F1D1A]">
                No food donations available right now
              </p>
              <p className="text-sm text-[#5D554A] mt-1">
                New listings posted by Donors will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {availableDonations.map(renderDonationCard)}
            </div>
          )}
        </div>
      )}

      {/* 3. SEARCH & FILTER */}
      {activePage === 'search' && (
        <div className="space-y-6">
          <div className="glass-card rounded-2xl p-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#5D554A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search food name, donor, area..."
                  className="w-full pl-10 pr-4 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] placeholder:text-[#5D554A]/70 focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                />
              </div>
              <select
                value={selectedCity}
                onChange={(e) => setSelectedCity(e.target.value)}
                aria-label="Filter by location"
                className="px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
              >
                {locationOptions.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc === 'All' ? 'All Locations' : loc}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {['All', ...FOOD_CATEGORIES].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-xl cursor-pointer transition-all ${
                    selectedCategory === cat
                      ? 'bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white shadow-sm'
                      : 'bg-white/70 border border-white/90 text-[#3D372F] hover:bg-white hover:text-[#1F1D1A]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {filteredSearchDonations.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center space-y-3">
              <p className="font-display text-lg font-bold text-[#1F1D1A]">
                No food matches your search filters
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('All');
                  setSelectedCity('All');
                }}
                className="px-4 py-2.5 bg-white/80 hover:bg-white border border-white text-sm font-semibold text-[#1F1D1A] rounded-xl cursor-pointer shadow-xs"
              >
                Reset Search &amp; Filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredSearchDonations.map(renderDonationCard)}
            </div>
          )}
        </div>
      )}

      {/* 4. MY REQUESTS */}
      {activePage === 'requests' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-1 p-1 glass-card rounded-xl w-fit">
            {(['all', 'pending', 'accepted', 'completed', 'rejected'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setRequestStatusTab(t)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg capitalize cursor-pointer transition-all ${
                  requestStatusTab === t
                    ? 'bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white shadow-sm'
                    : 'text-[#5D554A] hover:text-[#1F1D1A]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {filteredRequests.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center">
              <p className="font-display text-lg font-bold text-[#1F1D1A]">No requests found</p>
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRequests.map((req) => (
                <div
                  key={req.id}
                  className="glass-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5">
                    <div className="text-xs text-[#5D554A]">
                      <strong
                        className={
                          req.status === 'accepted'
                            ? 'text-emerald-700'
                            : req.status === 'rejected'
                              ? 'text-red-700'
                              : req.status === 'pending'
                                ? 'text-[#EB8B3E]'
                                : 'text-[#5D554A]'
                        }
                      >
                        {req.status.toUpperCase()}
                      </strong>{' '}
                      · {req.requestedQuantity} {req.quantityUnit} · Donor: {req.donorOrg}
                    </div>
                    <h3 className="font-display text-lg font-bold text-[#1F1D1A]">{req.foodName}</h3>
                    <div className="text-xs text-[#3D372F]">
                      Pickup: {req.pickupDate} · Proposed: {req.proposedPickupTime} · Area: {req.pickupLocation}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {req.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleCancelRequest(req)}
                        className="px-4 py-2.5 bg-white/75 hover:bg-white border border-white text-xs font-semibold text-[#1F1D1A] rounded-xl cursor-pointer shadow-xs"
                      >
                        Cancel Request
                      </button>
                    )}
                    {req.status === 'accepted' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleMarkCollected(req)}
                          className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {busyId === req.id ? 'Updating...' : 'Mark Collected'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActivePage('pickups')}
                          className="px-4 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-sm"
                        >
                          View Pickup Details
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. PICKUP DETAILS */}
      {activePage === 'pickups' && (
        <div className="space-y-4">
          {approvedPickups.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center">
              <p className="font-display text-lg font-bold text-[#1F1D1A]">
                No approved pickups scheduled
              </p>
              <p className="text-sm text-[#5D554A] mt-1">
                Exact donor contact details and pickup addresses appear here once a Donor approves your request.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {approvedPickups.map((p) => (
                <div
                  key={p.id}
                  className="glass-card rounded-2xl p-6 space-y-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="text-xs font-semibold text-emerald-700">
                        Approved for Pickup
                      </span>
                      <h3 className="font-display text-xl font-bold text-[#1F1D1A] mt-0.5">
                        {p.foodName}
                      </h3>
                      <p className="text-xs text-[#5D554A]">
                        {p.donorOrg} · {p.requestedQuantity} {p.quantityUnit}
                      </p>
                    </div>
                  </div>

                  <div className="p-4 bg-[#FCF69E]/45 border border-white/80 rounded-2xl space-y-2.5 text-xs text-[#1F1D1A]">
                    <div className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-[#EB8B3E] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold block">Pickup Location</span>
                        <span>{p.pickupLocation}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <CalendarClock className="w-4 h-4 text-[#EB8B3E] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold block">Date &amp; Time Window</span>
                        <span>{p.pickupDate} · {p.pickupTimeWindow}</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2.5">
                      <UserCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold block">Donor Contact</span>
                        <span>
                          {p.donorContactName} ·{' '}
                          <span className="font-mono font-bold">{p.donorContactPhone}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => handleMarkCollected(p)}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      {busyId === p.id ? 'Marking Collected...' : 'Mark Collected'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. DONATION HISTORY */}
      {activePage === 'history' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/70">
            <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
              Previously Received Donations ({completedHistory.length})
            </h2>
          </div>
          {completedHistory.length === 0 ? (
            <div className="p-10 text-center text-sm text-[#5D554A]">
              No completed food rescues recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/45 border-b border-white/70 text-xs text-[#5D554A]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Food Item</th>
                    <th className="py-3 px-4 font-semibold">Donor Organization</th>
                    <th className="py-3 px-4 font-semibold text-right">Quantity</th>
                    <th className="py-3 px-4 font-semibold">Pickup Date &amp; Time</th>
                    <th className="py-3 px-4 font-semibold">Location</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/60">
                  {completedHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-3 px-4 font-semibold text-[#1F1D1A]">{h.foodName}</td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">{h.donorOrg}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-mono text-xs">
                        {h.requestedQuantity} {h.quantityUnit}
                      </td>
                      <td className="py-3 px-4 tabular-nums font-mono text-xs text-[#5D554A]">
                        {h.pickupDate} · {h.pickupTimeWindow}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">{h.pickupLocation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 7. PROFILE */}
      {activePage === 'profile' && (
        <ProfilePage
          profile={profile}
          userEmail={userEmail}
          privateContact={privateContact}
          roleCredentials={roleCredentials}
          onUpdated={onRefreshProfile}
          onOpenRoleSwitch={onOpenRoleSwitch}
        />
      )}

      {/* Request Food Modal (12-Hour Proposed Time Picker) */}
      {requestTarget && (
        <div className="fixed inset-0 z-50 bg-[#1F1D1A]/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="glass-card-strong rounded-3xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-[#1F1D1A]">
                  Request Food Donation
                </h3>
                <p className="text-xs text-[#5D554A] mt-0.5">
                  {requestTarget.foodName} · {requestTarget.donorOrg}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRequestTarget(null)}
                className="p-1.5 rounded-xl text-[#5D554A] hover:bg-white/70 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitRequest} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                    Quantity ({requestTarget.quantityUnit})
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={requestTarget.quantity}
                    required
                    value={requestedQty}
                    onChange={(e) => setRequestedQty(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                    NGO Contact Phone
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={32}
                    value={ngoPhone}
                    onChange={(e) => setNgoPhone(e.target.value)}
                    className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                  Proposed Pickup Time (12-Hour)
                </label>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Proposed pickup hour"
                    value={propHour}
                    onChange={(e) => setPropHour(Number(e.target.value))}
                    className={selectMiniCls}
                  >
                    {HOURS_12.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                  <span className="font-bold text-xs text-[#5D554A]">:</span>
                  <select
                    aria-label="Proposed pickup minute"
                    value={propMinute}
                    onChange={(e) => setPropMinute(Number(e.target.value))}
                    className={selectMiniCls}
                  >
                    {MINUTES_STEP.map((m) => (
                      <option key={m} value={m}>
                        {String(m).padStart(2, '0')}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Proposed pickup AM or PM"
                    value={propMeridiem}
                    onChange={(e) => setPropMeridiem(e.target.value as Meridiem)}
                    className={selectMiniCls}
                  >
                    <option value="AM">AM</option>
                    <option value="PM">PM</option>
                  </select>
                  <span className="text-[11px] text-[#5D554A] ml-1">
                    Window: {requestTarget.pickupTimeWindow}
                  </span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                  Pickup / Distribution Note
                </label>
                <textarea
                  rows={3}
                  maxLength={400}
                  value={requestMsg}
                  onChange={(e) => setRequestMsg(e.target.value)}
                  placeholder="Share volunteer details or container capacity..."
                  className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRequestTarget(null)}
                  className="px-4 py-2 text-sm font-semibold text-[#5D554A] hover:text-[#1F1D1A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingRequest}
                  className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer"
                >
                  {submittingRequest ? 'Sending...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-[#1F1D1A]/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="glass-card-strong rounded-3xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-[#1F1D1A]">
                  Report Food Listing
                </h3>
                <p className="text-xs text-[#5D554A] mt-0.5">{reportTarget.foodName}</p>
              </div>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="p-1.5 rounded-xl text-[#5D554A] hover:bg-white/70 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitReport} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">Reason</label>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value as ReportReason)}
                  className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">Details</label>
                <textarea
                  rows={3}
                  required
                  maxLength={400}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReportTarget(null)}
                  className="px-4 py-2 text-sm font-semibold text-[#5D554A] hover:text-[#1F1D1A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingReport}
                  className="px-5 py-2.5 bg-[#1F1D1A] hover:bg-[#332F2A] text-white text-sm font-semibold rounded-xl cursor-pointer shadow-sm"
                >
                  {submittingReport ? 'Submitting...' : 'Submit Report'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </SidebarLayout>
  );
}
