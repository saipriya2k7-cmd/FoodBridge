/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User as FirebaseUser, onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Eye, EyeOff, Lock, Repeat, X } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  AppNotification,
  FoodDonation,
  FoodRequest,
  UserPrivateContact,
  UserProfile,
  UserRole,
  UserRoleCredentials,
} from './types';
import {
  getEffectiveRoles,
  getRoleDisplayLabel,
  getRoleHash,
  getRoleUsername,
  hashRolePassword,
  hasPendingRedirectAuth,
  saveLoginHint,
  verifyRolePassword,
} from './utils/roleAuth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthTemplateScreen } from './components/AuthTemplateScreen';
import { DonorWorkspace } from './components/DonorWorkspace';
import { NgoWorkspace } from './components/NgoWorkspace';
import { AdminWorkspace } from './components/AdminWorkspace';
import { playWrongPasswordSound } from './utils/sound';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { AppLogo } from './components/AppLogo';

function FoodBridgeApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateContact, setPrivateContact] = useState<UserPrivateContact | null>(null);
  const [roleCredentials, setRoleCredentials] = useState<UserRoleCredentials | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const [donations, setDonations] = useState<FoodDonation[]>([]);
  const [donorRequests, setDonorRequests] = useState<FoodRequest[]>([]);
  const [ngoRequests, setNgoRequests] = useState<FoodRequest[]>([]);
  const [adminRequests, setAdminRequests] = useState<FoodRequest[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Password-verified role switch modal for multi-role users
  const [roleSwitchOpen, setRoleSwitchOpen] = useState(false);
  const [targetSwitchRole, setTargetSwitchRole] = useState<UserRole>('ngo');
  const [switchPassword, setSwitchPassword] = useState('');
  const [showSwitchPassword, setShowSwitchPassword] = useState(false);
  const [saveSwitchLogin, setSaveSwitchLogin] = useState(true);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [switchError, setSwitchError] = useState('');
  const [runtimeError, setRuntimeError] = useState<Error | null>(null);
  const authFlowInProgressRef = useRef(hasPendingRedirectAuth());

  const reportAsyncFirestoreError = useCallback(
    (err: unknown, op: OperationType, path: string | null) => {
      try {
        handleFirestoreError(err, op, path);
      } catch (wrapped) {
        setRuntimeError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    },
    []
  );

  const loadUserProfile = useCallback(
    async (user: FirebaseUser | null) => {
      if (!user || auth.currentUser?.uid !== user.uid) {
        setProfile(null);
        setPrivateContact(null);
        setRoleCredentials(null);
        setProfileLoading(false);
        return;
      }
      setProfileLoading(true);
      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (auth.currentUser?.uid !== user.uid) {
          return;
        }
        if (!userSnap.exists()) {
          setProfile(null);
          setPrivateContact(null);
          setRoleCredentials(null);
          return;
        }

        const userData = userSnap.data() as UserProfile;
        let contactData: UserPrivateContact | null = null;
        let credsData: UserRoleCredentials | null = null;

        try {
          const [contactSnap, credsSnap] = await Promise.all([
            getDoc(doc(db, 'users', user.uid, 'private', 'contact')),
            getDoc(doc(db, 'users', user.uid, 'private', 'roleCredentials')),
          ]);
          if (auth.currentUser?.uid !== user.uid) {
            return;
          }
          contactData = contactSnap.exists()
            ? (contactSnap.data() as UserPrivateContact)
            : null;
          credsData = credsSnap.exists()
            ? (credsSnap.data() as UserRoleCredentials)
            : null;
        } catch (err) {
          if (auth.currentUser?.uid !== user.uid) {
            return;
          }
          reportAsyncFirestoreError(err, OperationType.GET, `users/${user.uid}/private`);
          return;
        }

        setPrivateContact(contactData);
        setRoleCredentials(credsData);
        setProfile(userData);
      } catch (err) {
        if (auth.currentUser?.uid !== user.uid) {
          return;
        }
        reportAsyncFirestoreError(err, OperationType.GET, `users/${user.uid}`);
      } finally {
        setProfileLoading(false);
      }
    },
    [reportAsyncFirestoreError]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setProfile(null);
        setPrivateContact(null);
        setRoleCredentials(null);
        setProfileLoading(false);
        return;
      }
      if (authFlowInProgressRef.current) {
        return;
      }
      void loadUserProfile(user);
    });
    return unsub;
  }, [loadUserProfile]);

  const uid = firebaseUser?.uid;
  const userEmail = firebaseUser?.email;
  const userRole = profile?.role;

  useEffect(() => {
    if (!authReady || !uid || !profile) {
      setDonations([]);
      setDonorRequests([]);
      setNgoRequests([]);
      setAdminRequests([]);
      setNotifications([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubs: (() => void)[] = [];

    // 1. Live Donations feed scoped by role
    const donationsQuery =
      userRole === 'admin'
        ? query(collection(db, 'donations'), limit(60))
        : userRole === 'donor'
          ? query(collection(db, 'donations'), where('donorId', '==', uid), limit(60))
          : query(
              collection(db, 'donations'),
              where('status', 'in', ['available', 'accepted', 'completed']),
              limit(60)
            );

    unsubs.push(
      onSnapshot(
        donationsQuery,
        (snap) => {
          const items = snap.docs.map((d) => d.data() as FoodDonation);
          items.sort(
            (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
          );
          setDonations(items);
          setDataLoading(false);
        },
        (err) => {
          if (!auth.currentUser) return;
          reportAsyncFirestoreError(err, OperationType.LIST, 'donations');
        }
      )
    );

    // 2. Live Food Requests feed strictly scoped by role
    if (userRole === 'admin') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'foodRequests'), limit(60)),
          (snap) => {
            const items = snap.docs.map((d) => d.data() as FoodRequest);
            items.sort(
              (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
            );
            setAdminRequests(items);
          },
          (err) => {
            if (!auth.currentUser) return;
            reportAsyncFirestoreError(err, OperationType.LIST, 'foodRequests');
          }
        )
      );
    } else if (userRole === 'donor') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'foodRequests'), where('donorId', '==', uid), limit(50)),
          (snap) => {
            setDonorRequests(snap.docs.map((d) => d.data() as FoodRequest));
          },
          (err) => {
            if (!auth.currentUser) return;
            reportAsyncFirestoreError(err, OperationType.LIST, 'foodRequests');
          }
        )
      );
    } else if (userRole === 'ngo') {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'foodRequests'), where('ngoId', '==', uid), limit(50)),
          (snap) => {
            setNgoRequests(snap.docs.map((d) => d.data() as FoodRequest));
          },
          (err) => {
            if (!auth.currentUser) return;
            reportAsyncFirestoreError(err, OperationType.LIST, 'foodRequests');
          }
        )
      );
    }

    // 3. Notifications feed scoped to userId
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', uid), limit(40)),
        (snap) => {
          const items = snap.docs.map((d) => d.data() as AppNotification);
          items.sort(
            (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
          );
          setNotifications(items);
        },
        (err) => {
          if (!auth.currentUser) return;
          reportAsyncFirestoreError(err, OperationType.LIST, 'notifications');
        }
      )
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, profile, userRole, reportAsyncFirestoreError]);

  const roleRequests = useMemo(() => {
    const source =
      userRole === 'admin'
        ? adminRequests
        : userRole === 'donor'
          ? donorRequests
          : ngoRequests;
    return [...source].sort(
      (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
    );
  }, [userRole, adminRequests, donorRequests, ngoRequests]);

  const roleNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (userRole === 'donor') {
        return (
          n.type === 'request' ||
          (n.type === 'completed' && n.title === 'Order Collected by NGO')
        );
      }
      if (userRole === 'ngo') {
        return (
          ['approval', 'rejection', 'verification'].includes(n.type) ||
          (n.type === 'completed' && n.title !== 'Order Collected by NGO')
        );
      }
      if (userRole === 'admin') return n.type === 'system';
      return false;
    });
  }, [notifications, userRole]);

  const unreadNotifications = useMemo(
    () => roleNotifications.filter((n) => !n.isRead).length,
    [roleNotifications]
  );

  const handleRefreshProfile = useCallback(async () => {
    await loadUserProfile(auth.currentUser);
  }, [loadUserProfile]);

  const handleSignOut = useCallback(async () => {
    setProfile(null);
    setPrivateContact(null);
    setRoleCredentials(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await signOut(auth);
  }, []);

  const openRoleSwitchModal = useCallback(() => {
    if (!profile) return;
    const available = getEffectiveRoles(profile).filter((r) => r !== profile.role);
    setTargetSwitchRole(available[0] || (profile.role === 'donor' ? 'ngo' : 'donor'));
    setSwitchPassword('');
    setSwitchError('');
    setRoleSwitchOpen(true);
  }, [profile]);

  async function handleConfirmRoleSwitch(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setSwitchError('');

    if (switchPassword.length < 4) {
      playWrongPasswordSound();
      setSwitchError('Wrong password! Enter at least 4 characters for the selected role.');
      return;
    }

    setSwitchBusy(true);
    try {
      const storedHash = getRoleHash(roleCredentials, targetSwitchRole);
      if (storedHash) {
        const ok = await verifyRolePassword(switchPassword, storedHash);
        if (!ok) {
          playWrongPasswordSound();
          setSwitchError(`Wrong password for ${getRoleDisplayLabel(targetSwitchRole)}.`);
          return;
        }
      } else {
        const otherRoles = (['donor', 'ngo', 'admin'] as UserRole[]).filter(
          (r) => r !== targetSwitchRole
        );
        for (const other of otherRoles) {
          const otherHash = getRoleHash(roleCredentials, other);
          if (otherHash && (await verifyRolePassword(switchPassword, otherHash))) {
            setSwitchError(
              `Please enter a different password than your ${getRoleDisplayLabel(other)} password.`
            );
            return;
          }
        }
        const newHash = await hashRolePassword(switchPassword);
        const roleUsername =
          getRoleUsername(roleCredentials, targetSwitchRole) ||
          profile.username ||
          profile.displayName;
        const credsRef = doc(db, 'users', profile.uid, 'private', 'roleCredentials');
        const credsBatch = writeBatch(db);
        const payload = {
          uid: profile.uid,
          donorHash: targetSwitchRole === 'donor' ? newHash : roleCredentials?.donorHash || '',
          ngoHash: targetSwitchRole === 'ngo' ? newHash : roleCredentials?.ngoHash || '',
          adminHash: targetSwitchRole === 'admin' ? newHash : roleCredentials?.adminHash || '',
          donorUsername:
            targetSwitchRole === 'donor'
              ? roleUsername.slice(0, 60)
              : roleCredentials?.donorUsername || '',
          ngoUsername:
            targetSwitchRole === 'ngo'
              ? roleUsername.slice(0, 60)
              : roleCredentials?.ngoUsername || '',
          adminUsername:
            targetSwitchRole === 'admin'
              ? roleUsername.slice(0, 60)
              : roleCredentials?.adminUsername || '',
          updatedAt: serverTimestamp(),
        };
        if (roleCredentials) {
          credsBatch.update(credsRef, {
            donorHash: payload.donorHash,
            ngoHash: payload.ngoHash,
            adminHash: payload.adminHash,
            donorUsername: payload.donorUsername,
            ngoUsername: payload.ngoUsername,
            adminUsername: payload.adminUsername,
            updatedAt: serverTimestamp(),
          });
        } else {
          credsBatch.set(credsRef, payload);
        }
        await credsBatch.commit();
      }

      const batch = writeBatch(db);
      const effectiveRoles = getEffectiveRoles(profile);
      const nextUsername =
        getRoleUsername(roleCredentials, targetSwitchRole) ||
        profile.username ||
        profile.displayName;

      batch.update(doc(db, 'users', profile.uid), {
        role: targetSwitchRole,
        roles: effectiveRoles,
        username: nextUsername.slice(0, 60),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      if (saveSwitchLogin) {
        saveLoginHint({
          username: nextUsername,
          role: targetSwitchRole,
          organizationName: profile.organizationName,
          displayName: profile.displayName,
        });
      }

      setRoleSwitchOpen(false);
      await handleRefreshProfile();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSwitchBusy(false);
    }
  }

  if (runtimeError) {
    throw runtimeError;
  }

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="glass-card-strong rounded-3xl px-9 py-8 text-center space-y-3">
          <AppLogo variant="badge" className="w-16 h-16 rounded-2xl mx-auto" />
          <div className="font-display text-2xl font-extrabold text-[#1F1D1A]">
            FoodBridge
          </div>
          <p className="text-sm text-[#5D554A]">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !profile) {
    return (
      <AuthTemplateScreen
        pendingFirebaseUser={firebaseUser}
        onAuthFlowChange={(active) => {
          authFlowInProgressRef.current = active;
        }}
        onRegistrationComplete={handleRefreshProfile}
      />
    );
  }

  if (!profile.isActive) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <div className="max-w-md w-full glass-card-strong rounded-3xl p-7 text-center space-y-4">
          <h1 className="font-display text-xl font-bold text-[#1F1D1A]">
            Account Suspended
          </h1>
          <p className="text-sm text-[#5D554A]">
            Your account ({profile.organizationName}) has been suspended by an administrator. Please contact{' '}
            <a href="mailto:support@foodbridge.org" className="underline text-[#1F1D1A]">
              support@foodbridge.org
            </a>
            .
          </p>
          <button
            type="button"
            onClick={handleSignOut}
            className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer transition-opacity hover:opacity-95"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const availableSwitchRoles =
    profile.role === 'admin'
      ? []
      : getEffectiveRoles(profile).filter((r) => r !== profile.role && r !== 'admin');

  return (
    <>
      {profile.role === 'donor' && (
        <DonorWorkspace
          profile={profile}
          userEmail={userEmail}
          privateContact={privateContact}
          roleCredentials={roleCredentials}
          donations={donations}
          requests={roleRequests}
          loading={dataLoading}
          unreadNotifications={unreadNotifications}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenRoleSwitch={availableSwitchRoles.length > 0 ? openRoleSwitchModal : undefined}
          onRefreshProfile={handleRefreshProfile}
          onSignOut={handleSignOut}
        />
      )}

      {profile.role === 'ngo' && (
        <NgoWorkspace
          profile={profile}
          userEmail={userEmail}
          privateContact={privateContact}
          roleCredentials={roleCredentials}
          donations={donations}
          requests={roleRequests}
          loading={dataLoading}
          unreadNotifications={unreadNotifications}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenRoleSwitch={availableSwitchRoles.length > 0 ? openRoleSwitchModal : undefined}
          onRefreshProfile={handleRefreshProfile}
          onSignOut={handleSignOut}
        />
      )}

      {profile.role === 'admin' && (
        <AdminWorkspace
          profile={profile}
          userEmail={userEmail}
          privateContact={privateContact}
          roleCredentials={roleCredentials}
          donations={donations}
          requests={roleRequests}
          unreadNotifications={unreadNotifications}
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenRoleSwitch={availableSwitchRoles.length > 0 ? openRoleSwitchModal : undefined}
          onRefreshProfile={handleRefreshProfile}
          onSignOut={handleSignOut}
        />
      )}

      <NotificationsDrawer
        open={notificationsOpen}
        role={profile.role}
        notifications={roleNotifications}
        onClose={() => setNotificationsOpen(false)}
        onMutated={async () => {}}
      />

      {/* Multi-Role Password-Protected Switch Modal */}
      {roleSwitchOpen && availableSwitchRoles.length > 0 && (
        <div className="fixed inset-0 z-50 bg-[#1F1D1A]/35 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="glass-card-strong rounded-3xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#FBEAD9] border border-white/80 flex items-center justify-center shrink-0">
                  <Repeat className="w-4 h-4 text-[#EB8B3E]" />
                </span>
                <div>
                  <h3 className="font-display text-lg font-bold text-[#1F1D1A]">
                    Switch Role Account
                  </h3>
                  <p className="text-xs text-[#5D554A]">
                    Enter the password for the role page you want to open.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRoleSwitchOpen(false)}
                className="p-1.5 rounded-xl text-[#5D554A] hover:bg-white/70 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {switchError && (
              <div className="bg-red-50/90 border border-red-300 text-red-900 rounded-xl px-3.5 py-2.5 text-xs font-medium">
                {switchError}
              </div>
            )}

            <form onSubmit={handleConfirmRoleSwitch} autoComplete="on" className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                  Target Role
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {availableSwitchRoles.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => {
                        setSwitchError('');
                        setTargetSwitchRole(r);
                      }}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                        targetSwitchRole === r
                          ? 'bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white border-transparent shadow-sm'
                          : 'bg-white/70 text-[#1F1D1A] border-white/90 hover:bg-white'
                      }`}
                    >
                      {getRoleDisplayLabel(r)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1">
                  {getRoleDisplayLabel(targetSwitchRole)} Password *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#6E6659] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type={showSwitchPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    minLength={4}
                    maxLength={80}
                    value={switchPassword}
                    onChange={(e) => setSwitchPassword(e.target.value)}
                    placeholder={`Enter ${getRoleDisplayLabel(targetSwitchRole)} password`}
                    className="w-full pl-9 pr-10 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSwitchPassword((p) => !p)}
                    aria-label={showSwitchPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6659] hover:text-[#1F1D1A] cursor-pointer"
                  >
                    {showSwitchPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-[#3D372F] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={saveSwitchLogin}
                  onChange={(e) => setSaveSwitchLogin(e.target.checked)}
                  className="accent-[#EB8B3E] rounded cursor-pointer"
                />
                <span>Save login details for {getRoleDisplayLabel(targetSwitchRole)}</span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRoleSwitchOpen(false)}
                  className="px-4 py-2 text-sm font-semibold text-[#5D554A] hover:text-[#1F1D1A] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={switchBusy}
                  className="px-5 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {switchBusy ? 'Verifying...' : 'Verify & Switch'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FoodBridgeApp />
    </ErrorBoundary>
  );
}
