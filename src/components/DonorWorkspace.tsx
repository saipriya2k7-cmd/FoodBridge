import React, { useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  History,
  Inbox,
  LayoutDashboard,
  MapPin,
  PackageCheck,
  Pencil,
  Phone,
  PlusCircle,
  RotateCcw,
  Thermometer,
  Trash2,
  User,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import {
  FoodDonation,
  FoodRequest,
  UserPrivateContact,
  UserProfile,
  UserRoleCredentials,
} from '../types';
import { createSafeId, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { upgradeLegacyDonationForDisplay } from '../data/realisticPresets';
import { formatDateTime12h } from '../utils/timeFormat';
import { SidebarLayout, SidebarNavItem } from './SidebarLayout';
import { DonateFoodView } from './DonateFoodView';
import { EditDonationModal } from './EditDonationModal';
import { ProfilePage } from './ProfilePage';
import { FoodCategoryVisual } from './BowlIllustration';

const EDIT_WINDOW_MS = 15 * 60 * 1000;

function getEditRemainingSeconds(donation: FoodDonation, nowMs: number): number {
  if (donation.status !== 'available') return 0;
  const createdMs = donation.createdAt?.toMillis?.();
  if (!createdMs) return 15 * 60;
  return Math.max(0, Math.floor((createdMs + EDIT_WINDOW_MS - nowMs) / 1000));
}

export type DonorPage =
  | 'dashboard'
  | 'donate'
  | 'my-donations'
  | 'requests'
  | 'history'
  | 'profile';

interface DonorWorkspaceProps {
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

export function DonorWorkspace({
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
}: DonorWorkspaceProps) {
  const [activePage, setActivePage] = useState<DonorPage>('dashboard');
  const [myDonationsFilter, setMyDonationsFilter] = useState<'all' | 'available' | 'accepted' | 'completed' | 'removed'>('all');
  const [acceptTarget, setAcceptTarget] = useState<FoodRequest | null>(null);
  const [contactPhone, setContactPhone] = useState(privateContact?.phone || '');
  const [contactName, setContactName] = useState(profile.displayName);
  const [exactAddress, setExactAddress] = useState(privateContact?.fullAddress || '');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState('');
  const [lastRemovedDonation, setLastRemovedDonation] = useState<FoodDonation | null>(null);
  const [editTarget, setEditTarget] = useState<FoodDonation | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const rawMyDonations = useMemo(
    () => donations.filter((d) => d.donorId === profile.uid && d.status !== 'removed'),
    [donations, profile.uid]
  );

  const removedDonations = useMemo(
    () =>
      donations
        .filter((d) => d.donorId === profile.uid && d.status === 'removed')
        .map(upgradeLegacyDonationForDisplay),
    [donations, profile.uid]
  );

  const myDonations = useMemo(
    () => rawMyDonations.map(upgradeLegacyDonationForDisplay),
    [rawMyDonations]
  );

  const incomingRequests = useMemo(
    () => requests.filter((r) => r.donorId === profile.uid),
    [requests, profile.uid]
  );

  const pendingRequests = useMemo(
    () => incomingRequests.filter((r) => r.status === 'pending'),
    [incomingRequests]
  );

  const completedDonations = useMemo(
    () => myDonations.filter((d) => d.status === 'completed'),
    [myDonations]
  );

  const stats = useMemo(() => {
    const availableCount = myDonations.filter((d) => d.status === 'available').length;
    const scheduledCount = myDonations.filter((d) => d.status === 'accepted').length;
    const completedKg = completedDonations.reduce((acc, d) => acc + (Number(d.estimatedKg) || 0), 0);
    const totalKg = myDonations.reduce((acc, d) => acc + (Number(d.estimatedKg) || 0), 0);
    return {
      totalPosted: myDonations.length,
      availableCount,
      scheduledCount,
      completedCount: completedDonations.length,
      completedKg,
      totalKg,
    };
  }, [myDonations, completedDonations]);

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'donate', label: 'Donate Food', icon: <PlusCircle className="w-4 h-4" /> },
    {
      id: 'my-donations',
      label: 'My Donations',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: stats.availableCount,
    },
    {
      id: 'requests',
      label: 'Donation Requests',
      icon: <Inbox className="w-4 h-4" />,
      badge: pendingRequests.length,
    },
    { id: 'history', label: 'Donation History', icon: <History className="w-4 h-4" /> },
    { id: 'profile', label: 'Profile', icon: <User className="w-4 h-4" /> },
  ];

  const pageMeta: Record<DonorPage, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'Donor Dashboard',
      subtitle: 'Overview of your surplus food donations, incoming NGO requests, and rescue impact.',
    },
    donate: {
      title: 'Donate Food',
      subtitle: 'Post surplus food with preparation time, safe consumption window, and storage conditions.',
    },
    'my-donations': {
      title: 'My Donations',
      subtitle: 'Manage your active, scheduled, and completed food listings.',
    },
    requests: {
      title: 'Donation Requests',
      subtitle: 'Review NGO requests, approve pickups to share contact info, or mark pickups completed.',
    },
    history: {
      title: 'Donation History',
      subtitle: 'Completed food rescues and waste reduction history.',
    },
    profile: {
      title: 'Donor Profile',
      subtitle: 'Manage your personal, organization, and private pickup contact details.',
    },
  };

  function openAcceptDialog(req: FoodRequest) {
    setAcceptTarget(req);
    setContactPhone(privateContact?.phone || '');
    setContactName(profile.displayName);
    setExactAddress(privateContact?.fullAddress || req.pickupLocation);
  }

  async function handleConfirmAccept(e: React.FormEvent) {
    e.preventDefault();
    if (!acceptTarget) return;
    if (contactPhone.trim().length < 5 || !contactName.trim() || !exactAddress.trim()) return;

    setBusyId(acceptTarget.id);
    try {
      const batch = writeBatch(db);
      const notifId = createSafeId('ntf');

      batch.update(doc(db, 'foodRequests', acceptTarget.id), {
        status: 'accepted',
        donorContactPhone: contactPhone.trim().slice(0, 32),
        donorContactName: contactName.trim().slice(0, 100),
        pickupLocation: exactAddress.trim().slice(0, 240),
        updatedAt: serverTimestamp(),
      });

      batch.update(doc(db, 'donations', acceptTarget.donationId), {
        status: 'accepted',
        acceptedRequestId: acceptTarget.id,
        acceptedNgoId: acceptTarget.ngoId,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: acceptTarget.ngoId,
        senderId: profile.uid,
        title: 'Pickup Approved & Contact Shared',
        message: `${profile.organizationName} approved your request for "${acceptTarget.foodName}".`,
        type: 'approval',
        relatedId: acceptTarget.id,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setAcceptTarget(null);
      setBanner('Request accepted and pickup contact shared with the NGO.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `foodRequests/${acceptTarget.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectRequest(req: FoodRequest) {
    setBusyId(req.id);
    try {
      const batch = writeBatch(db);
      const notifId = createSafeId('ntf');

      batch.update(doc(db, 'foodRequests', req.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: req.ngoId,
        senderId: profile.uid,
        title: 'Request Declined',
        message: `Your request for "${req.foodName}" was declined by ${profile.organizationName}.`,
        type: 'rejection',
        relatedId: req.id,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setBanner('Request declined and NGO notified.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `foodRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCompletePickup(req: FoodRequest) {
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
        userId: req.ngoId,
        senderId: profile.uid,
        title: 'Donation Pickup Completed',
        message: `Pickup for "${req.foodName}" is complete. Thank you for helping reduce food waste!`,
        type: 'completed',
        relatedId: req.id,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setBanner('Pickup marked completed and added to your Donation History.');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `foodRequests/${req.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleWithdrawDonation(donation: FoodDonation) {
    if (donation.status !== 'available') return;
    setBusyId(donation.id);
    try {
      await updateDoc(doc(db, 'donations', donation.id), {
        status: 'removed',
        updatedAt: serverTimestamp(),
      });
      setLastRemovedDonation(donation);
      setBanner(`Deleted "${donation.foodName}".`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `donations/${donation.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRestoreDonation(donation: FoodDonation) {
    if (donation.status !== 'removed') return;
    setBusyId(donation.id);
    try {
      await updateDoc(doc(db, 'donations', donation.id), {
        status: 'available',
        updatedAt: serverTimestamp(),
      });
      if (lastRemovedDonation?.id === donation.id) {
        setLastRemovedDonation(null);
      }
      setBanner(`Restored "${donation.foodName}" back to Available listings.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `donations/${donation.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handlePermanentDelete(donation: FoodDonation) {
    if (donation.status !== 'removed') return;
    setBusyId(donation.id);
    try {
      await deleteDoc(doc(db, 'donations', donation.id));
      if (lastRemovedDonation?.id === donation.id) {
        setLastRemovedDonation(null);
      }
      setBanner(`Permanently deleted "${donation.foodName}".`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `donations/${donation.id}`);
    } finally {
      setBusyId(null);
    }
  }

  const filteredMyDonations = useMemo(() => {
    if (myDonationsFilter === 'removed') return removedDonations;
    if (myDonationsFilter === 'all') return myDonations;
    return myDonations.filter((d) => d.status === myDonationsFilter);
  }, [myDonations, removedDonations, myDonationsFilter]);

  return (
    <SidebarLayout
      profile={profile}
      navItems={navItems}
      activePage={activePage}
      onSelectPage={(id) => {
        setBanner('');
        setLastRemovedDonation(null);
        setActivePage(id as DonorPage);
      }}
      pageTitle={pageMeta[activePage].title}
      pageSubtitle={pageMeta[activePage].subtitle}
      unreadNotifications={unreadNotifications}
      onOpenNotifications={onOpenNotifications}
      onOpenRoleSwitch={onOpenRoleSwitch}
      onSignOut={onSignOut}
    >
      {banner && (
        <div className="mb-6 bg-emerald-50/90 backdrop-blur-md border border-emerald-200 text-emerald-900 rounded-2xl px-4 py-3 text-sm font-medium flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{banner}</span>
          </div>
          <div className="flex items-center gap-2">
            {lastRemovedDonation && (
              <button
                type="button"
                disabled={busyId === lastRemovedDonation.id}
                onClick={() => handleRestoreDonation({ ...lastRemovedDonation, status: 'removed' })}
                className="px-3 py-1 bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Undo / Restore
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setBanner('');
                setLastRemovedDonation(null);
              }}
              className="cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 1. DONOR DASHBOARD */}
      {activePage === 'dashboard' && (
        <div className="space-y-8">
          <div className="glass-hero rounded-3xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5 text-white">
            <div>
              <h2 className="font-display text-2xl font-extrabold">
                Welcome, {profile.displayName}
              </h2>
              <p className="text-sm text-white/95 mt-1">
                Post surplus meals quickly and coordinate safe pickups with verified local NGOs.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePage('donate')}
              className="px-5 py-3 bg-white/90 hover:bg-white text-[#1F1D1A] text-sm font-semibold rounded-xl shadow-md flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <PlusCircle className="w-4 h-4 text-[#EB8B3E]" />
              Donate Surplus Food
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Posted Donations</div>
                <div className="font-display text-3xl font-extrabold text-[#1F1D1A] tabular-nums mt-2">
                  {stats.totalPosted}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {stats.availableCount} currently available
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <ClipboardList className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Pending NGO Requests</div>
                <div className="font-display text-3xl font-extrabold text-[#EB8B3E] tabular-nums mt-2">
                  {pendingRequests.length}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {stats.scheduledCount} pickups scheduled
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <Inbox className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Completed Donations</div>
                <div className="font-display text-3xl font-extrabold text-emerald-700 tabular-nums mt-2">
                  {stats.completedCount}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {stats.completedKg} kg food rescued
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#E3F5EA]/85 border border-white/80 flex items-center justify-center text-emerald-700 shrink-0">
                <PackageCheck className="w-5 h-5" />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Incoming Requests Needing Action
                </h3>
                <button
                  type="button"
                  onClick={() => setActivePage('requests')}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {pendingRequests.length === 0 ? (
                <p className="text-sm text-[#5D554A]">
                  No pending NGO requests right now.
                </p>
              ) : (
                <div className="divide-y divide-white/60">
                  {pendingRequests.slice(0, 4).map((r) => (
                    <div key={r.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#1F1D1A] truncate">
                          {r.foodName}
                        </div>
                        <div className="text-xs text-[#5D554A] truncate">
                          {r.ngoOrg} · {r.requestedQuantity} {r.quantityUnit} ·{' '}
                          {r.ngoVerified ? 'Verified NGO' : 'Pending NGO'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActivePage('requests')}
                        className="px-3.5 py-1.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl shrink-0 cursor-pointer shadow-xs"
                      >
                        Review
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Your Recent Listings
                </h3>
                <button
                  type="button"
                  onClick={() => setActivePage('my-donations')}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  Manage all
                </button>
              </div>
              {myDonations.length === 0 ? (
                <p className="text-sm text-[#5D554A]">
                  You have not posted any food donations yet.
                </p>
              ) : (
                <div className="divide-y divide-white/60">
                  {myDonations.slice(0, 4).map((d) => (
                    <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <FoodCategoryVisual
                          category={d.category}
                          imageUrl={d.imageUrl}
                          foodName={d.foodName}
                          className="w-14 h-11 rounded-xl border border-white/80 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-[#1F1D1A] truncate">
                            {d.foodName}
                          </div>
                          <div className="text-xs text-[#5D554A] truncate">
                            {d.quantity} {d.quantityUnit} · {d.pickupDate} · {d.pickupTimeWindow}
                          </div>
                        </div>
                      </div>
                      <span className="text-xs font-semibold capitalize text-[#1F1D1A] shrink-0">
                        {d.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* 2. DONATE FOOD */}
      {activePage === 'donate' && (
        <DonateFoodView
          profile={profile}
          privateContact={privateContact}
          onDonationCreated={async () => {
            setBanner('Food donation published successfully!');
            setActivePage('my-donations');
          }}
        />
      )}

      {/* 3. MY DONATIONS */}
      {activePage === 'my-donations' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-1 p-1 glass-card rounded-xl">
              {(['all', 'available', 'accepted', 'completed', 'removed'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setMyDonationsFilter(f)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg capitalize cursor-pointer transition-all ${
                    myDonationsFilter === f
                      ? 'bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white shadow-sm'
                      : 'text-[#5D554A] hover:text-[#1F1D1A]'
                  }`}
                >
                  {f === 'removed' && removedDonations.length > 0
                    ? `Removed (${removedDonations.length})`
                    : f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActivePage('donate')}
              className="px-4 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm"
            >
              <PlusCircle className="w-4 h-4" />
              Post New Donation
            </button>
          </div>

          {loading ? (
            <div className="h-48 glass-card rounded-2xl animate-pulse" />
          ) : filteredMyDonations.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center space-y-3">
              <p className="font-display text-lg font-bold text-[#1F1D1A]">
                No donations found in this filter
              </p>
              <button
                type="button"
                onClick={() => setActivePage('donate')}
                className="px-4 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl cursor-pointer shadow-sm"
              >
                Donate Surplus Food
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {filteredMyDonations.map((d) => (
                <article
                  key={d.id}
                  className="glass-card rounded-2xl overflow-hidden flex flex-col justify-between transition-transform hover:-translate-y-0.5"
                >
                  <div>
                    <FoodCategoryVisual
                      category={d.category}
                      imageUrl={d.imageUrl}
                      foodName={d.foodName}
                      className="w-full h-40 border-b border-white/70"
                    />
                    <div className="p-5 space-y-2.5">
                      <div className="flex items-center justify-between text-xs text-[#5D554A]">
                        <span>
                          {d.category} · <strong className="text-[#1F1D1A] tabular-nums">{d.quantity} {d.quantityUnit}</strong>
                        </span>
                        <span className="font-bold capitalize text-[#EB8B3E]">{d.status}</span>
                      </div>
                      <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                        {d.foodName}
                      </h3>
                      <div className="pt-2 border-t border-white/70 text-xs text-[#3D372F] space-y-1.5">
                        <div className="flex items-center gap-1.5">
                          <Thermometer className="w-3.5 h-3.5 text-[#EB8B3E]" />
                          <span>{d.storageCondition}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-[#EB8B3E]" />
                          <span>Safe until: {formatDateTime12h(d.expiresAt)}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <CalendarClock className="w-3.5 h-3.5 text-[#EB8B3E]" />
                          <span>{d.pickupDate} · {d.pickupTimeWindow}</span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#5D554A]" />
                          <span className="truncate">{d.locationArea}, {d.city}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="px-5 py-3 bg-white/45 border-t border-white/75 flex items-center justify-between gap-2">
                    <span className="text-xs text-[#5D554A] tabular-nums">{d.estimatedKg} kg</span>
                    {d.status === 'available' ? (
                      <div className="flex items-center gap-3">
                        {(() => {
                          const remSecs = getEditRemainingSeconds(d, nowMs);
                          if (remSecs > 0) {
                            const remMins = Math.max(1, Math.ceil(remSecs / 60));
                            return (
                              <button
                                type="button"
                                disabled={busyId === d.id}
                                onClick={() => setEditTarget(d)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-[#B85B14] hover:underline cursor-pointer tabular-nums"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit ({remMins}m)
                              </button>
                            );
                          }
                          return (
                            <span className="text-[11px] text-[#78716C]">
                              Edit closed
                            </span>
                          );
                        })()}
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handleWithdrawDonation(d)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </div>
                    ) : d.status === 'removed' ? (
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handleRestoreDonation(d)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restore
                        </button>
                        <button
                          type="button"
                          disabled={busyId === d.id}
                          onClick={() => handlePermanentDelete(d)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Erase
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-medium text-emerald-700">
                        {d.status === 'accepted' ? 'Scheduled with NGO' : 'Completed'}
                      </span>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. DONATION REQUESTS */}
      {activePage === 'requests' && (
        <div className="space-y-4">
          {incomingRequests.length === 0 ? (
            <div className="glass-card rounded-2xl p-10 text-center">
              <p className="font-display text-lg font-bold text-[#1F1D1A]">
                No NGO requests yet
              </p>
              <p className="text-sm text-[#5D554A] mt-1">
                When an NGO requests one of your food donations, you can accept or decline it here.
              </p>
            </div>
          ) : (
            incomingRequests.map((req) => (
              <div
                key={req.id}
                className="glass-card rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5"
              >
                <div className="space-y-2 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5D554A]">
                    <span
                      className={`font-bold ${
                        req.status === 'pending'
                          ? 'text-[#EB8B3E]'
                          : req.status === 'accepted'
                            ? 'text-[#B85B14]'
                            : req.status === 'completed'
                              ? 'text-emerald-700'
                              : 'text-[#5D554A]'
                      }`}
                    >
                      {req.status === 'pending'
                        ? 'Pending Your Decision'
                        : req.status === 'accepted'
                          ? 'Approved — Awaiting Pickup'
                          : req.status}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-semibold text-[#1F1D1A]">
                      {req.requestedQuantity} {req.quantityUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>NGO: {req.ngoOrg}</span>
                    <span aria-hidden="true">·</span>
                    <span className={req.ngoVerified ? 'text-emerald-700 font-semibold' : 'text-[#B85B14] font-semibold'}>
                      {req.ngoVerified ? 'Verified NGO' : 'Pending NGO Verification'}
                    </span>
                  </div>

                  <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                    {req.foodName}
                  </h3>

                  {req.message && <p className="text-sm text-[#3D372F]">“{req.message}”</p>}

                  <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-[#3D372F]">
                    <span>Pickup Date: {req.pickupDate}</span>
                    <span>Proposed Time: {req.proposedPickupTime}</span>
                    <span className="flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5 text-[#EB8B3E]" />
                      NGO Phone: <span className="font-mono font-semibold">{req.ngoContactPhone}</span>
                    </span>
                  </div>

                  {(req.status === 'accepted' || req.status === 'completed') && (
                    <div className="p-3 bg-[#FCF69E]/45 border border-white/80 rounded-xl text-xs text-[#1F1D1A]">
                      <span className="font-semibold inline-flex items-center gap-1 mr-2">
                        <UserCheck className="w-3.5 h-3.5 text-emerald-700" />
                        Shared Pickup Details:
                      </span>
                      {req.donorContactName} ({req.donorContactPhone}) · {req.pickupLocation}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {req.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => openAcceptDialog(req)}
                        className="px-4 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-sm"
                      >
                        Accept &amp; Share Contact
                      </button>
                      <button
                        type="button"
                        disabled={busyId === req.id}
                        onClick={() => handleRejectRequest(req)}
                        className="px-4 py-2.5 bg-white/75 hover:bg-white border border-white text-[#1F1D1A] text-xs font-semibold rounded-xl flex items-center gap-1 cursor-pointer transition-colors"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </>
                  )}
                  {req.status === 'accepted' && (
                    <button
                      type="button"
                      disabled={busyId === req.id}
                      onClick={() => handleCompletePickup(req)}
                      className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-sm"
                    >
                      <PackageCheck className="w-3.5 h-3.5" />
                      Mark Completed
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 5. DONATION HISTORY */}
      {activePage === 'history' && (
        <div className="space-y-6">
          <div className="glass-card rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/70 flex items-center justify-between">
              <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
                Completed Donations ({completedDonations.length})
              </h2>
              <span className="text-xs font-mono font-semibold text-emerald-700 tabular-nums">
                Total Saved: {stats.completedKg} kg
              </span>
            </div>
            {completedDonations.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#5D554A]">
                No completed donations yet. Once an approved pickup is marked completed, it will appear here.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-white/45 border-b border-white/70 text-xs text-[#5D554A]">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Food Item</th>
                      <th className="py-3 px-4 font-semibold">Category</th>
                      <th className="py-3 px-4 font-semibold text-right">Quantity</th>
                      <th className="py-3 px-4 font-semibold text-right">Weight</th>
                      <th className="py-3 px-4 font-semibold">Pickup Date &amp; Window</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/60">
                    {completedDonations.map((d) => (
                      <tr key={d.id}>
                        <td className="py-3 px-4 font-semibold text-[#1F1D1A]">{d.foodName}</td>
                        <td className="py-3 px-4 text-xs text-[#5D554A]">{d.category}</td>
                        <td className="py-3 px-4 text-right tabular-nums font-mono text-xs">
                          {d.quantity} {d.quantityUnit}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-mono text-xs text-emerald-700 font-semibold">
                          {d.estimatedKg} kg
                        </td>
                        <td className="py-3 px-4 tabular-nums font-mono text-xs text-[#5D554A]">
                          {d.pickupDate} · {d.pickupTimeWindow}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. PROFILE */}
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

      {/* Accept & Share Contact Modal */}
      {acceptTarget && (
        <div className="fixed inset-0 z-50 bg-[#1F1D1A]/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="glass-card-strong rounded-3xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold text-[#1F1D1A]">
                  Approve Pickup &amp; Share Contact
                </h3>
                <p className="text-xs text-[#5D554A] mt-0.5">
                  {acceptTarget.ngoOrg} · {acceptTarget.foodName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAcceptTarget(null)}
                className="p-1.5 rounded-xl text-[#5D554A] hover:bg-white/70 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmAccept} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                  Contact Person Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                  Pickup Contact Phone *
                </label>
                <input
                  type="tel"
                  required
                  maxLength={32}
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                  Exact Pickup Address *
                </label>
                <textarea
                  rows={2}
                  required
                  maxLength={240}
                  value={exactAddress}
                  onChange={(e) => setExactAddress(e.target.value)}
                  className="w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAcceptTarget(null)}
                  className="px-4 py-2 text-sm font-semibold text-[#5D554A] hover:text-[#1F1D1A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === acceptTarget.id}
                  className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer"
                >
                  Confirm Approval
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {editTarget && (
        <EditDonationModal
          donation={editTarget}
          remainingSeconds={getEditRemainingSeconds(editTarget, nowMs)}
          onClose={() => setEditTarget(null)}
          onSaved={(updatedName) => {
            setEditTarget(null);
            setBanner(`Updated "${updatedName}" successfully.`);
          }}
        />
      )}
    </SidebarLayout>
  );
}
