import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Flag,
  LayoutDashboard,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminInvite,
  DonationReport,
  FoodDonation,
  FoodRequest,
  UsedContactHash,
  UserPrivateContact,
  UserProfile,
  UserRoleCredentials,
} from '../types';
import { createSafeId, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  LEGACY_SAMPLE_PRESET_MAP,
  upgradeLegacyDonationForDisplay,
} from '../data/realisticPresets';
import { emailToInviteId, getEffectiveRoles, getEmailHashId } from '../utils/roleAuth';
import { SidebarLayout, SidebarNavItem } from './SidebarLayout';
import { ProfilePage } from './ProfilePage';

export type AdminPage =
  | 'dashboard'
  | 'donors'
  | 'ngos'
  | 'donations'
  | 'requests'
  | 'reports'
  | 'profile';

interface AdminWorkspaceProps {
  profile: UserProfile;
  userEmail: string | null | undefined;
  privateContact: UserPrivateContact | null;
  roleCredentials: UserRoleCredentials | null;
  donations: FoodDonation[];
  requests: FoodRequest[];
  unreadNotifications: number;
  onOpenNotifications: () => void;
  onOpenRoleSwitch?: () => void;
  onRefreshProfile: () => Promise<void>;
  onSignOut: () => void;
}

export function AdminWorkspace({
  profile,
  userEmail,
  privateContact,
  roleCredentials,
  donations,
  requests,
  unreadNotifications,
  onOpenNotifications,
  onOpenRoleSwitch,
  onRefreshProfile,
  onSignOut,
}: AdminWorkspaceProps) {
  const [activePage, setActivePage] = useState<AdminPage>('dashboard');
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [reportsList, setReportsList] = useState<DonationReport[]>([]);
  const [adminInvites, setAdminInvites] = useState<AdminInvite[]>([]);
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [inviteError, setInviteError] = useState('');
  const [loadingAdmin, setLoadingAdmin] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState('');
  const [donationLocationFilter, setDonationLocationFilter] = useState('All');
  const [donationLocationQuery, setDonationLocationQuery] = useState('');
  const migratedLegacyRef = useRef(false);

  async function loadAdminData() {
    setLoadingAdmin(true);
    try {
      const [usersSnap, reportsSnap, invitesSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(100))),
        getDocs(query(collection(db, 'reports'), limit(100))),
        getDocs(query(collection(db, 'adminInvites'), limit(50))),
      ]);
      setUsersList(usersSnap.docs.map((d) => d.data() as UserProfile));
      setReportsList(reportsSnap.docs.map((d) => d.data() as DonationReport));
      setAdminInvites(invitesSnap.docs.map((d) => d.data() as AdminInvite));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'admin_collections');
    } finally {
      setLoadingAdmin(false);
    }
  }

  useEffect(() => {
    loadAdminData();
  }, []);

  useEffect(() => {
    if (migratedLegacyRef.current || donations.length === 0) return;
    const legacyItems = donations.filter(
      (d) => !d.imageUrl && Boolean(LEGACY_SAMPLE_PRESET_MAP[d.foodName])
    );
    if (legacyItems.length === 0) return;
    migratedLegacyRef.current = true;

    const batch = writeBatch(db);
    legacyItems.forEach((d) => {
      const preset = LEGACY_SAMPLE_PRESET_MAP[d.foodName];
      batch.update(doc(db, 'donations', d.id), {
        foodName: preset.foodName,
        description: preset.description,
        category: preset.category,
        quantity: preset.quantity,
        quantityUnit: preset.quantityUnit,
        estimatedKg: preset.estimatedKg,
        imageUrl: preset.imageUrl,
        storageCondition: preset.storageCondition,
        allergens: preset.allergens,
        updatedAt: serverTimestamp(),
      });
    });
    batch.commit().catch((err) => {
      handleFirestoreError(err, OperationType.UPDATE, 'donations');
    });
  }, [donations]);

  const donors = useMemo(
    () => usersList.filter((u) => getEffectiveRoles(u).includes('donor')),
    [usersList]
  );
  const ngos = useMemo(
    () => usersList.filter((u) => getEffectiveRoles(u).includes('ngo')),
    [usersList]
  );
  const pendingNgos = useMemo(
    () => ngos.filter((n) => n.verificationStatus === 'pending'),
    [ngos]
  );
  const openReports = useMemo(
    () => reportsList.filter((r) => r.status === 'open'),
    [reportsList]
  );

  const displayDonations = useMemo(
    () => donations.map(upgradeLegacyDonationForDisplay),
    [donations]
  );

  const donationLocationOptions = useMemo(() => {
    const set = new Set<string>();
    displayDonations.forEach((d) => {
      if (d.city) set.add(d.city.trim());
      if (d.locationArea) set.add(d.locationArea.trim());
    });
    return ['All', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [displayDonations]);

  const filteredDonations = useMemo(() => {
    const q = donationLocationQuery.trim().toLowerCase();
    return displayDonations.filter((d) => {
      const locHay = `${d.city} ${d.locationArea}`.toLowerCase();
      if (
        donationLocationFilter !== 'All' &&
        !locHay.includes(donationLocationFilter.toLowerCase())
      ) {
        return false;
      }
      if (q && !locHay.includes(q)) {
        return false;
      }
      return true;
    });
  }, [displayDonations, donationLocationFilter, donationLocationQuery]);

  const stats = useMemo(() => {
    const activeDonations = displayDonations.filter((d) => d.status !== 'removed');
    const completedRequests = requests.filter((r) => r.status === 'completed');
    const wasteReducedKg = activeDonations
      .filter((d) => d.status === 'completed' || d.status === 'accepted')
      .reduce((acc, d) => acc + (Number(d.estimatedKg) || 0), 0);
    return {
      totalUsers: usersList.length,
      totalDonors: donors.length,
      totalNgos: ngos.length,
      totalDonations: activeDonations.length,
      completedRequestsCount: completedRequests.length,
      wasteReducedKg,
    };
  }, [usersList, donors, ngos, displayDonations, requests]);

  const navItems: SidebarNavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    {
      id: 'donors',
      label: 'Manage Donors',
      icon: <Users className="w-4 h-4" />,
      badge: donors.length,
    },
    {
      id: 'ngos',
      label: 'Manage NGOs',
      icon: <Building2 className="w-4 h-4" />,
      badge: pendingNgos.length,
    },
    {
      id: 'donations',
      label: 'Manage Donations',
      icon: <Package className="w-4 h-4" />,
    },
    {
      id: 'requests',
      label: 'Manage Requests',
      icon: <ClipboardList className="w-4 h-4" />,
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: <Flag className="w-4 h-4" />,
      badge: openReports.length,
    },
    { id: 'profile', label: 'Profile', icon: <User className="w-4 h-4" /> },
  ];

  const pageMeta: Record<AdminPage, { title: string; subtitle: string }> = {
    dashboard: {
      title: 'Admin Dashboard',
      subtitle: 'Platform-wide totals for users, food donations, completed requests, and moderation queues.',
    },
    donors: {
      title: 'Manage Donors',
      subtitle: 'View and moderate registered surplus food donor accounts.',
    },
    ngos: {
      title: 'Manage NGOs',
      subtitle: 'Verify NGO registration IDs and manage partner organization accounts.',
    },
    donations: {
      title: 'Manage Donations',
      subtitle: 'Inspect all food donation listings and remove inappropriate entries.',
    },
    requests: {
      title: 'Manage Requests',
      subtitle: 'Monitor NGO food requests and pickup statuses across the platform.',
    },
    reports: {
      title: 'Reports & Complaints',
      subtitle: 'Review flagged food listings and resolve or dismiss community reports.',
    },
    profile: {
      title: 'Admin Profile',
      subtitle: 'Manage administrator contact details and per-role credentials.',
    },
  };

  async function handleVerifyNgo(targetUser: UserProfile, nextStatus: 'verified' | 'rejected') {
    setBusyId(targetUser.uid);
    try {
      const batch = writeBatch(db);
      const notifId = createSafeId('ntf');

      batch.update(doc(db, 'users', targetUser.uid), {
        verificationStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'notifications', notifId), {
        id: notifId,
        userId: targetUser.uid,
        senderId: profile.uid,
        title: nextStatus === 'verified' ? 'NGO Account Verified' : 'NGO Verification Update',
        message:
          nextStatus === 'verified'
            ? `Congratulations! ${targetUser.organizationName} is now a Verified NGO on FoodBridge.`
            : `Your NGO verification for ${targetUser.organizationName} was declined.`,
        type: 'verification',
        relatedId: targetUser.uid,
        isRead: false,
        createdAt: serverTimestamp(),
      });

      await batch.commit();
      setBanner(`Updated verification status for ${targetUser.organizationName}.`);
      await loadAdminData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleUserActive(targetUser: UserProfile) {
    if (targetUser.uid === profile.uid) return;
    setBusyId(targetUser.uid);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', targetUser.uid), {
        isActive: !targetUser.isActive,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setBanner(
        `${targetUser.organizationName} is now ${!targetUser.isActive ? 'active' : 'suspended'}.`
      );
      await loadAdminData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUser.uid}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleRemoveDonation(donation: FoodDonation) {
    setBusyId(donation.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'donations', donation.id), {
        status: 'removed',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setBanner(`Removed listing "${donation.foodName}".`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `donations/${donation.id}`);
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolveReport(report: DonationReport, removeDonation: boolean) {
    setBusyId(report.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'reports', report.id), {
        status: removeDonation ? 'resolved' : 'dismissed',
        updatedAt: serverTimestamp(),
      });
      if (removeDonation) {
        batch.update(doc(db, 'donations', report.donationId), {
          status: 'removed',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setBanner(
        removeDonation
          ? `Removed listing "${report.foodName}" and resolved report.`
          : `Dismissed report on "${report.foodName}".`
      );
      await loadAdminData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reports/${report.id}`);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <SidebarLayout
      profile={profile}
      navItems={navItems}
      activePage={activePage}
      onSelectPage={(id) => {
        setBanner('');
        setActivePage(id as AdminPage);
      }}
      pageTitle={pageMeta[activePage].title}
      pageSubtitle={pageMeta[activePage].subtitle}
      unreadNotifications={unreadNotifications}
      onOpenNotifications={onOpenNotifications}
      onOpenRoleSwitch={onOpenRoleSwitch}
      onSignOut={onSignOut}
    >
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

      {/* 1. ADMIN DASHBOARD */}
      {activePage === 'dashboard' && (
        <div className="space-y-8">
          <div className="glass-hero rounded-3xl p-6 sm:p-8 text-white">
            <h2 className="font-display text-2xl font-extrabold">
              Welcome, {profile.displayName}
            </h2>
            <p className="text-sm text-white/95 mt-1">
              Monitor platform donations, verify NGO partners, and review reported listings.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Total Users</div>
                <div className="font-display text-3xl font-extrabold text-[#1F1D1A] tabular-nums mt-2">
                  {stats.totalUsers}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {stats.totalDonors} Donors · {stats.totalNgos} NGOs
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <Users className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Total Donations</div>
                <div className="font-display text-3xl font-extrabold text-[#1F1D1A] tabular-nums mt-2">
                  {stats.totalDonations}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {stats.wasteReducedKg} kg rescued
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <Package className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Completed Requests</div>
                <div className="font-display text-3xl font-extrabold text-emerald-700 tabular-nums mt-2">
                  {stats.completedRequestsCount}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  Out of {requests.length} total requests
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#E3F5EA]/85 border border-white/80 flex items-center justify-center text-emerald-700 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </span>
            </div>

            <div className="glass-card rounded-2xl p-5 flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#5D554A]">Action Needed</div>
                <div className="font-display text-3xl font-extrabold text-[#EB8B3E] tabular-nums mt-2">
                  {pendingNgos.length + openReports.length}
                </div>
                <div className="text-xs text-[#5D554A] mt-1 tabular-nums">
                  {pendingNgos.length} NGOs · {openReports.length} Reports
                </div>
              </div>
              <span className="w-10 h-10 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Pending NGO Verifications
                </h2>
                <button
                  type="button"
                  onClick={() => setActivePage('ngos')}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  Open Manage NGOs
                </button>
              </div>
              {pendingNgos.length === 0 ? (
                <p className="text-sm text-[#5D554A]">All NGO applications are reviewed.</p>
              ) : (
                <div className="divide-y divide-white/60">
                  {pendingNgos.slice(0, 4).map((n) => (
                    <div key={n.uid} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#1F1D1A] truncate">
                          {n.organizationName}
                        </div>
                        <div className="text-xs text-[#5D554A] truncate">
                          Reg ID: {n.ngoRegistrationId} · {n.city}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleVerifyNgo(n, 'verified')}
                        className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl shrink-0 cursor-pointer shadow-xs"
                      >
                        Verify
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Open Reports
                </h2>
                <button
                  type="button"
                  onClick={() => setActivePage('reports')}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  Open Reports
                </button>
              </div>
              {openReports.length === 0 ? (
                <p className="text-sm text-[#5D554A]">No open complaints or reported listings.</p>
              ) : (
                <div className="divide-y divide-white/60">
                  {openReports.slice(0, 4).map((rep) => (
                    <div key={rep.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#1F1D1A] truncate">
                          {rep.foodName}
                        </div>
                        <div className="text-xs text-[#EB8B3E] truncate">{rep.reason}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActivePage('reports')}
                        className="px-3.5 py-1.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl shrink-0 cursor-pointer shadow-xs"
                      >
                        Review
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* 2. MANAGE DONORS */}
      {activePage === 'donors' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/70 flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
              Donor Accounts ({donors.length})
            </h2>
          </div>
          {loadingAdmin ? (
            <div className="p-8 text-sm text-[#5D554A]">Loading donor accounts...</div>
          ) : donors.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5D554A]">No donors registered yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/45 border-b border-white/70 text-xs text-[#5D554A]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Organization / Name</th>
                    <th className="py-3 px-4 font-semibold">City</th>
                    <th className="py-3 px-4 font-semibold">Account Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/60">
                  {donors.map((d) => (
                    <tr key={d.uid}>
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#1F1D1A]">{d.organizationName}</div>
                        <div className="text-xs text-[#5D554A]">{d.displayName}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">{d.city}</td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span className={d.isActive ? 'text-emerald-700' : 'text-red-700'}>
                          {d.isActive ? 'Active' : 'Suspended'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={busyId === d.uid}
                          onClick={() => handleToggleUserActive(d)}
                          className="text-xs font-semibold underline text-[#EB8B3E] hover:text-[#D9782D] cursor-pointer"
                        >
                          {d.isActive ? 'Suspend' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 3. MANAGE NGOS */}
      {activePage === 'ngos' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/70 flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </span>
            <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
              NGO Accounts &amp; Verification ({ngos.length})
            </h2>
          </div>
          {loadingAdmin ? (
            <div className="p-8 text-sm text-[#5D554A]">Loading NGO accounts...</div>
          ) : ngos.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5D554A]">No NGOs registered yet.</div>
          ) : (
            <div className="divide-y divide-white/60">
              {ngos.map((ngo) => (
                <div
                  key={ngo.uid}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="text-xs text-[#5D554A]">
                      Reg ID: <span className="font-mono font-semibold text-[#1F1D1A]">{ngo.ngoRegistrationId || 'N/A'}</span> · {ngo.city} ·{' '}
                      <span className={ngo.isActive ? 'text-emerald-700 font-semibold' : 'text-red-700 font-semibold'}>
                        {ngo.isActive ? 'Active' : 'Suspended'}
                      </span>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#1F1D1A]">
                      {ngo.organizationName}
                    </h3>
                    <p className="text-xs text-[#5D554A]">
                      Coordinator: {ngo.displayName} · Verification:{' '}
                      <strong
                        className={
                          ngo.verificationStatus === 'verified'
                            ? 'text-emerald-700'
                            : ngo.verificationStatus === 'rejected'
                              ? 'text-red-700'
                              : 'text-[#B85B14]'
                        }
                      >
                        {ngo.verificationStatus}
                      </strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {ngo.verificationStatus !== 'verified' && (
                      <button
                        type="button"
                        disabled={busyId === ngo.uid}
                        onClick={() => handleVerifyNgo(ngo, 'verified')}
                        className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Verify NGO
                      </button>
                    )}
                    {ngo.verificationStatus !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busyId === ngo.uid}
                        onClick={() => handleVerifyNgo(ngo, 'rejected')}
                        className="px-3.5 py-2 bg-white/75 hover:bg-white border border-white text-[#1F1D1A] text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyId === ngo.uid}
                      onClick={() => handleToggleUserActive(ngo)}
                      className="px-3 py-2 text-xs font-semibold underline text-[#5D554A] hover:text-[#1F1D1A] cursor-pointer"
                    >
                      {ngo.isActive ? 'Suspend' : 'Activate'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. MANAGE DONATIONS */}
      {activePage === 'donations' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/70 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
                All Platform Donations (
                {filteredDonations.length === displayDonations.length
                  ? displayDonations.length
                  : `${filteredDonations.length} of ${displayDonations.length}`}
                )
              </h2>
              {(donationLocationFilter !== 'All' || donationLocationQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setDonationLocationFilter('All');
                    setDonationLocationQuery('');
                  }}
                  className="text-xs font-semibold text-[#EB8B3E] hover:text-[#D9782D] hover:underline cursor-pointer"
                >
                  Reset Location Filter
                </button>
              )}
            </div>

            {displayDonations.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#5D554A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={donationLocationQuery}
                    onChange={(e) => setDonationLocationQuery(e.target.value)}
                    placeholder="Filter by city or area..."
                    aria-label="Filter donations by city or area"
                    className="w-full pl-10 pr-4 py-2 glass-input rounded-xl text-sm text-[#1F1D1A] placeholder:text-[#5D554A]/70 focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                  />
                </div>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-[#5D554A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <select
                    value={donationLocationFilter}
                    onChange={(e) => setDonationLocationFilter(e.target.value)}
                    aria-label="Select donation location"
                    className="w-full pl-10 pr-4 py-2 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                  >
                    {donationLocationOptions.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc === 'All' ? 'All Locations' : loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
          {displayDonations.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5D554A]">No donations posted yet.</div>
          ) : filteredDonations.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-[#5D554A]">
                No donations match the selected location filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setDonationLocationFilter('All');
                  setDonationLocationQuery('');
                }}
                className="px-4 py-2 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-xs"
              >
                Show All Locations
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/45 border-b border-white/70 text-xs text-[#5D554A]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Food Listing</th>
                    <th className="py-3 px-4 font-semibold">Donor</th>
                    <th className="py-3 px-4 font-semibold">Location</th>
                    <th className="py-3 px-4 font-semibold text-right">Amount</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/60">
                  {filteredDonations.map((d) => (
                    <tr key={d.id}>
                      <td className="py-3 px-4 font-semibold text-[#1F1D1A]">{d.foodName}</td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">{d.donorOrg}</td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">
                        {d.locationArea ? `${d.locationArea}, ${d.city}` : d.city}
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums font-mono text-xs">
                        {d.quantity} {d.quantityUnit}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold capitalize">{d.status}</td>
                      <td className="py-3 px-4 text-right">
                        {d.status !== 'removed' ? (
                          <button
                            type="button"
                            disabled={busyId === d.id}
                            onClick={() => handleRemoveDonation(d)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Remove
                          </button>
                        ) : (
                          <span className="text-xs text-[#5D554A]">Removed</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 5. MANAGE REQUESTS */}
      {activePage === 'requests' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/70">
            <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
              All Donation Requests ({requests.length})
            </h2>
          </div>
          {requests.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5D554A]">No requests submitted yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-white/45 border-b border-white/70 text-xs text-[#5D554A]">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Food Item</th>
                    <th className="py-3 px-4 font-semibold">Donor</th>
                    <th className="py-3 px-4 font-semibold">Requesting NGO</th>
                    <th className="py-3 px-4 font-semibold text-right">Requested</th>
                    <th className="py-3 px-4 font-semibold">Pickup Date &amp; Time</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/60">
                  {requests.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-semibold text-[#1F1D1A]">{r.foodName}</td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">{r.donorOrg}</td>
                      <td className="py-3 px-4 text-xs text-[#5D554A]">{r.ngoOrg}</td>
                      <td className="py-3 px-4 text-right tabular-nums font-mono text-xs">
                        {r.requestedQuantity} {r.quantityUnit}
                      </td>
                      <td className="py-3 px-4 tabular-nums font-mono text-xs text-[#5D554A]">
                        {r.pickupDate} · {r.proposedPickupTime}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold capitalize">{r.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* 6. REPORTS */}
      {activePage === 'reports' && (
        <div className="glass-card rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/70 flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
              <Flag className="w-4 h-4" />
            </span>
            <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
              Reported Listings &amp; Complaints ({reportsList.length})
            </h2>
          </div>
          {loadingAdmin ? (
            <div className="p-8 text-sm text-[#5D554A]">Loading reports...</div>
          ) : reportsList.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#5D554A]">
              No reported listings to review.
            </div>
          ) : (
            <div className="divide-y divide-white/60">
              {reportsList.map((rep) => (
                <div
                  key={rep.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="text-xs text-[#5D554A]">
                      <strong className="text-[#EB8B3E]">{rep.reason}</strong> · Reported by {rep.reporterName} · Status: <strong className="text-[#1F1D1A]">{rep.status}</strong>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#1F1D1A]">
                      {rep.foodName}
                    </h3>
                    <p className="text-xs text-[#3D372F]">{rep.details}</p>
                  </div>
                  {rep.status === 'open' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => handleResolveReport(rep, true)}
                        className="px-3.5 py-2 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl cursor-pointer shadow-xs"
                      >
                        Remove Listing &amp; Resolve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === rep.id}
                        onClick={() => handleResolveReport(rep, false)}
                        className="px-3.5 py-2 bg-white/75 hover:bg-white border border-white text-[#1F1D1A] text-xs font-semibold rounded-xl cursor-pointer shadow-xs"
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 7. PROFILE */}
      {activePage === 'profile' && (
        <div className="space-y-6">
          <ProfilePage
            profile={profile}
            userEmail={userEmail}
            privateContact={privateContact}
            roleCredentials={roleCredentials}
            onUpdated={onRefreshProfile}
            onOpenRoleSwitch={onOpenRoleSwitch}
          />

          <div className="max-w-3xl glass-card rounded-3xl p-6 sm:p-8 space-y-4">
            <div className="flex items-start gap-3">
              <span className="w-9 h-9 rounded-xl bg-[#FBEAD9]/85 border border-white/80 flex items-center justify-center text-[#EB8B3E] shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </span>
              <div>
                <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                  Dedicated Admin Email Access
                </h3>
                <p className="text-xs text-[#5D554A] mt-0.5">
                  Admin logins must use a separate email address from Food Donor and NGO accounts. You can authorize additional dedicated Admin Gmail addresses below.
                </p>
              </div>
            </div>

            {inviteError && (
              <div className="bg-red-50/90 border border-red-300 text-red-900 rounded-xl px-3.5 py-2 text-xs font-medium">
                {inviteError}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setInviteError('');
                const cleanEmail = newAdminEmail.trim().toLowerCase();
                if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
                  setInviteError('Please enter a valid email address.');
                  return;
                }
                const currentAdminEmail = (userEmail || privateContact?.email || '')
                  .trim()
                  .toLowerCase();
                if (currentAdminEmail && cleanEmail === currentAdminEmail) {
                  setInviteError(`${cleanEmail} is already your active Admin email.`);
                  return;
                }
                const inviteId = emailToInviteId(cleanEmail);
                setBusyId(inviteId);
                try {
                  const emailHashId = await getEmailHashId(cleanEmail);
                  const emailHashSnap = emailHashId
                    ? await getDoc(doc(db, 'usedContactHashes', emailHashId))
                    : null;
                  if (
                    emailHashSnap?.exists() &&
                    (emailHashSnap.data() as UsedContactHash).roleGroup === 'community'
                  ) {
                    setInviteError(
                      'This email is already used by a Food Donor or NGO account. Admin must use a different email address.'
                    );
                    return;
                  }

                  await setDoc(doc(db, 'adminInvites', inviteId), {
                    id: inviteId,
                    email: cleanEmail.slice(0, 160),
                    invitedByUid: profile.uid,
                    createdAt: serverTimestamp(),
                  });
                  setNewAdminEmail('');
                  setBanner(`Authorized ${cleanEmail} for Admin login.`);
                  await loadAdminData();
                } catch (error) {
                  handleFirestoreError(error, OperationType.WRITE, `adminInvites/${inviteId}`);
                } finally {
                  setBusyId(null);
                }
              }}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="email"
                required
                maxLength={160}
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="Enter a separate Admin Google email (not Donor/NGO)"
                className="flex-1 px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
              />
              <button
                type="submit"
                disabled={busyId !== null}
                className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-xs font-semibold rounded-xl shadow-sm cursor-pointer disabled:opacity-60 shrink-0"
              >
                Authorize Admin Email
              </button>
            </form>

            <div className="divide-y divide-white/60 border-t border-white/70 pt-2">
              <div className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-semibold text-[#1F1D1A]">
                    {userEmail || privateContact?.email || profile.displayName}
                  </span>
                  <span className="ml-2 text-[#5D554A]">(Current Admin)</span>
                </div>
                <span className="font-semibold text-emerald-700">Active</span>
              </div>
              {adminInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <span className="font-semibold text-[#1F1D1A]">{inv.email}</span>
                  <button
                    type="button"
                    disabled={busyId === inv.id}
                    onClick={async () => {
                      setBusyId(inv.id);
                      try {
                        await deleteDoc(doc(db, 'adminInvites', inv.id));
                        setBanner(`Removed Admin authorization for ${inv.email}.`);
                        await loadAdminData();
                      } catch (error) {
                        handleFirestoreError(error, OperationType.DELETE, `adminInvites/${inv.id}`);
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="text-red-700 font-semibold hover:underline cursor-pointer"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </SidebarLayout>
  );
}
