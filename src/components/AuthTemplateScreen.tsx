import React, { useEffect, useRef, useState } from 'react';
import {
  User as FirebaseUser,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Eye, EyeOff, ShieldCheck, Trash2 } from 'lucide-react';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  UsedContactHash,
  UserProfile,
  UserRole,
  UserRoleCredentials,
} from '../types';
import {
  clearAllSavedLoginHints,
  consumePendingRedirectAuth,
  emailToInviteId,
  getEffectiveRoles,
  getEmailHashId,
  getRoleDisplayLabel,
  getRoleHash,
  getRoleUsername,
  getSavedLoginHints,
  hashRolePassword,
  isStandaloneDisplayMode,
  removeSavedLoginHint,
  SavedLoginHint,
  saveLoginHint,
  savePendingRedirectAuth,
  verifyRolePassword,
} from '../utils/roleAuth';
import { playWrongPasswordSound } from '../utils/sound';
import { releaseAdminAccountForUser } from '../utils/adminReset';
import { AppLogo } from './AppLogo';

interface AuthTemplateScreenProps {
  pendingFirebaseUser: FirebaseUser | null;
  onAuthFlowChange: (active: boolean) => void;
  onRegistrationComplete: () => Promise<void>;
}

export function AuthTemplateScreen({
  pendingFirebaseUser,
  onAuthFlowChange,
  onRegistrationComplete,
}: AuthTemplateScreenProps) {
  const [mode, setMode] = useState<'login' | 'signup'>(
    pendingFirebaseUser ? 'signup' : 'login'
  );
  const [role, setRole] = useState<UserRole>('donor');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [saveLoginDetails, setSaveLoginDetails] = useState(true);
  const [savedLogins, setSavedLogins] = useState<SavedLoginHint[]>(() => getSavedLoginHints());
  const [savedMenuOpen, setSavedMenuOpen] = useState(false);

  // Registration fields
  const [displayName, setDisplayName] = useState(
    pendingFirebaseUser?.displayName || ''
  );
  const [organizationName, setOrganizationName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [ngoRegistrationId, setNgoRegistrationId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [wrongPasswordHighlight, setWrongPasswordHighlight] = useState(false);
  const [releasableAdminUser, setReleasableAdminUser] = useState<FirebaseUser | null>(null);
  const [releasingAdmin, setReleasingAdmin] = useState(false);
  const redirectHandledRef = useRef(false);

  function formatFirebaseAuthError(error: unknown, fallback: string): string | null {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const msg = error instanceof Error ? error.message : String(error || fallback);
    if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
      return null;
    }
    if (code === 'auth/unauthorized-domain' || msg.includes('unauthorized-domain')) {
      const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
      return `This domain (${host}) is not authorized for Google Sign-In in Firebase yet. Add it in Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    if (
      code === 'auth/invalid-action-code' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      msg.toLowerCase().includes('requested action is invalid')
    ) {
      return 'Google Sign-In cannot complete inside this mobile Home Screen or embedded browser window. Please open the app link directly in Chrome or Safari and ensure your domain is in Firebase Authorized Domains.';
    }
    return msg || fallback;
  }

  function shouldFallbackToRedirect(error: unknown): boolean {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code || '')
        : '';
    const msg = error instanceof Error ? error.message.toLowerCase() : '';
    return (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment' ||
      msg.includes('popup-blocked') ||
      msg.includes('requested action is invalid')
    );
  }

  React.useEffect(() => {
    if (pendingFirebaseUser) {
      setMode('signup');
      setDisplayName((prev) => prev || pendingFirebaseUser.displayName || '');
    } else {
      setReleasableAdminUser(null);
    }
  }, [pendingFirebaseUser]);

  useEffect(() => {
    if (redirectHandledRef.current) return;
    redirectHandledRef.current = true;

    const pending = consumePendingRedirectAuth();
    let cancelled = false;

    async function handleReturningRedirect() {
      if (pending) {
        setMode(pending.mode);
        setRole(pending.role);
        setUsername(pending.username);
        setPassword(pending.password);
        setSaveLoginDetails(pending.saveLoginDetails);
        if (pending.mode === 'signup') {
          setDisplayName(pending.displayName);
          setOrganizationName(pending.organizationName);
          setPhone(pending.phone);
          setCity(pending.city);
          setFullAddress(pending.fullAddress);
          setNgoRegistrationId(pending.ngoRegistrationId);
        }
        setSubmitting(true);
        onAuthFlowChange(true);
      }

      try {
        const result = await getRedirectResult(auth);
        if (cancelled) return;

        if (result?.user && pending) {
          if (pending.mode === 'login') {
            await completeLoginWithFirebaseUser(
              result.user,
              pending.username,
              pending.password,
              pending.role,
              pending.saveLoginDetails
            );
          } else {
            await saveProfileAndCredentials(
              result.user,
              pending.role,
              pending.username,
              pending.password,
              {
                displayName: pending.displayName,
                organizationName: pending.organizationName,
                phone: pending.phone,
                city: pending.city,
                fullAddress: pending.fullAddress,
                ngoRegistrationId: pending.ngoRegistrationId,
                saveLoginDetails: pending.saveLoginDetails,
              }
            );
          }
          return;
        }

        if (pending) {
          onAuthFlowChange(false);
          if (auth.currentUser) {
            await onRegistrationComplete();
          } else {
            setErrorMsg(
              'Phone Home Screen mode blocked Google Sign-In cookies. Please open this app URL directly in Chrome or Safari to sign in.'
            );
          }
        }
      } catch (error) {
        if (cancelled) return;
        onAuthFlowChange(false);
        const formatted = formatFirebaseAuthError(error, 'Sign-in could not complete.');
        if (formatted) setErrorMsg(formatted);
      } finally {
        if (!cancelled && pending) {
          onAuthFlowChange(false);
          setSubmitting(false);
        }
      }
    }

    void handleReturningRedirect();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const roleSavedLogins = savedLogins.filter((hint) => hint.role === role);

  function handleSelectSavedLogin(hint: SavedLoginHint) {
    setErrorMsg('');
    setWrongPasswordHighlight(false);
    setRole(hint.role);
    setUsername(hint.username);
    setSavedMenuOpen(false);
    setMode('login');
  }

  function handleDeleteSavedLogin(id: string) {
    setSavedLogins(removeSavedLoginHint(id));
  }

  async function checkAdminEligibility(user: FirebaseUser) {
    const lowerEmail = (user.email || '').trim().toLowerCase();
    const inviteId = lowerEmail ? emailToInviteId(lowerEmail) : '';
    const [adminSnap, slotSnap, inviteSnap] = await Promise.all([
      getDoc(doc(db, 'admins', user.uid)),
      getDoc(doc(db, 'appConfig', 'adminSlot')),
      inviteId && user.emailVerified
        ? getDoc(doc(db, 'adminInvites', inviteId))
        : Promise.resolve(null),
    ]);
    const isInvitedAdmin =
      Boolean(inviteSnap?.exists()) &&
      String(inviteSnap?.data()?.email || '').toLowerCase() === lowerEmail;
    const slotClaimed = slotSnap.exists();
    const isSlotOwner =
      slotClaimed && String(slotSnap.data()?.adminUid || '') === user.uid;
    const isReservedAdmin =
      adminSnap.exists() || isInvitedAdmin || isSlotOwner;
    const isAuthorizedForNewAdmin =
      Boolean(user.emailVerified) &&
      (adminSnap.exists() || isInvitedAdmin || !slotClaimed);
    return {
      adminSnap,
      slotSnap,
      slotClaimed,
      isSlotOwner,
      isInvitedAdmin,
      isReservedAdmin,
      isAuthorizedForNewAdmin,
    };
  }

  async function handleReleaseStaleAdmin() {
    if (!releasableAdminUser) return;
    setReleasingAdmin(true);
    setErrorMsg('');
    setStatusMsg('');
    onAuthFlowChange(true);
    try {
      const targetUser = releasableAdminUser;
      await releaseAdminAccountForUser(targetUser, { signOutAfter: false });
      setReleasableAdminUser(null);

      const cleanUsername = username.trim();
      const hasSignupFields =
        mode === 'signup' &&
        cleanUsername.length >= 1 &&
        password.length >= 4 &&
        displayName.trim().length >= 1 &&
        organizationName.trim().length >= 1 &&
        phone.trim().length >= 5 &&
        city.trim().length >= 1 &&
        fullAddress.trim().length >= 2 &&
        (role !== 'ngo' || ngoRegistrationId.trim().length >= 1);

      if (hasSignupFields && role !== 'admin') {
        await saveProfileAndCredentials(targetUser, role, cleanUsername, password);
        return;
      }

      setMode('signup');
      setDisplayName((prev) => prev || targetUser.displayName || '');
      setStatusMsg(
        `Removed Admin access from ${targetUser.email}. Complete the ${getRoleDisplayLabel(role)} form below and click Save & Continue.`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not remove Admin access.';
      setErrorMsg(msg);
    } finally {
      onAuthFlowChange(false);
      setReleasingAdmin(false);
    }
  }

  async function saveProfileAndCredentials(
    user: FirebaseUser,
    targetRole: UserRole,
    cleanUsername: string,
    rawPassword: string,
    overrides?: {
      displayName?: string;
      organizationName?: string;
      phone?: string;
      city?: string;
      fullAddress?: string;
      ngoRegistrationId?: string;
      saveLoginDetails?: boolean;
    }
  ) {
    const rawDisplayName = overrides?.displayName ?? displayName;
    const rawOrgName = overrides?.organizationName ?? organizationName;
    const rawPhone = overrides?.phone ?? phone;
    const rawCity = overrides?.city ?? city;
    const rawAddress = overrides?.fullAddress ?? fullAddress;
    const rawNgoId = overrides?.ngoRegistrationId ?? ngoRegistrationId;
    const shouldSaveLogin = overrides?.saveLoginDetails ?? saveLoginDetails;

    const cleanName = (rawDisplayName || user.displayName || cleanUsername || 'Community Member')
      .trim()
      .slice(0, 100);
    const cleanOrg = (rawOrgName || cleanName).trim().slice(0, 140);
    const cleanPhone = (rawPhone || '0000000000').trim().slice(0, 32);
    const cleanCity = (rawCity || 'Local City').trim().slice(0, 80);
    const cleanAddress = (rawAddress || cleanCity).trim().slice(0, 240);
    const cleanEmail = (user.email || '').trim().slice(0, 160);
    const cleanNgoId = targetRole === 'ngo' ? rawNgoId.trim().slice(0, 80) : '';

    const [adminAuth, emailHashId] = await Promise.all([
      checkAdminEligibility(user),
      getEmailHashId(cleanEmail),
    ]);

    const userRef = doc(db, 'users', user.uid);
    const contactRef = doc(db, 'users', user.uid, 'private', 'contact');
    const credsRef = doc(db, 'users', user.uid, 'private', 'roleCredentials');
    const adminRef = doc(db, 'admins', user.uid);
    const slotRef = doc(db, 'appConfig', 'adminSlot');

    const [userSnap, contactSnap, credsSnap, emailHashSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(contactRef),
      getDoc(credsRef),
      emailHashId ? getDoc(doc(db, 'usedContactHashes', emailHashId)) : Promise.resolve(null),
    ]);

    const emailHashData = emailHashSnap?.exists()
      ? (emailHashSnap.data() as UsedContactHash)
      : null;

    if (targetRole === 'admin') {
      if (!adminAuth.isAuthorizedForNewAdmin) {
        await signOut(auth);
        setErrorMsg(
          'An Admin account already exists under another email. Sign in with that Admin email or ask the Admin to authorize your separate email.'
        );
        return;
      }
      if (emailHashData?.roleGroup === 'community') {
        await signOut(auth);
        setErrorMsg(
          'This email is already used by a Food Donor or NGO account. Admin must use a different email address.'
        );
        return;
      }
    } else {
      if (adminAuth.isReservedAdmin || emailHashData?.roleGroup === 'admin') {
        const canReleaseSelf =
          adminAuth.adminSnap.exists() ||
          adminAuth.isInvitedAdmin ||
          adminAuth.isSlotOwner ||
          (userSnap.exists() && (userSnap.data() as UserProfile).role === 'admin') ||
          emailHashData?.ownerUid === user.uid;
        if (canReleaseSelf) {
          setReleasableAdminUser(user);
          setErrorMsg(
            `${cleanEmail || 'This email'} currently has an Admin record from an earlier session, so it cannot be used for ${getRoleDisplayLabel(targetRole)} yet.`
          );
        } else {
          await signOut(auth);
          setErrorMsg(
            'Admin email addresses cannot be used for Food Donor or NGO accounts. Please sign in with a different email address.'
          );
        }
        return;
      }
    }

    if (userSnap.exists()) {
      const existingProfile = userSnap.data() as UserProfile;
      const existingRoles = getEffectiveRoles(existingProfile);

      if (
        targetRole === 'admin' &&
        (existingProfile.role !== 'admin' ||
          existingRoles.includes('donor') ||
          existingRoles.includes('ngo'))
      ) {
        await signOut(auth);
        setErrorMsg(
          'This email is already registered as a Food Donor or NGO. Admin must use a different email address.'
        );
        return;
      }

      if (
        targetRole !== 'admin' &&
        (existingProfile.role === 'admin' || existingRoles.includes('admin'))
      ) {
        setReleasableAdminUser(user);
        setErrorMsg(
          `${cleanEmail || 'This email'} currently has an Admin record from an earlier session, so it cannot be used for ${getRoleDisplayLabel(targetRole)} yet.`
        );
        return;
      }
    }

    const assignedRole: UserRole = targetRole;
    const existingCreds = credsSnap.exists()
      ? (credsSnap.data() as UserRoleCredentials)
      : null;

    // Ensure distinct password per role when playing multiple roles (Donor & NGO)
    if (existingCreds && assignedRole !== 'admin') {
      const otherRoles: UserRole[] = (['donor', 'ngo'] as UserRole[]).filter(
        (r) => r !== assignedRole
      );
      for (const other of otherRoles) {
        const otherHash = getRoleHash(existingCreds, other);
        if (otherHash && (await verifyRolePassword(rawPassword, otherHash))) {
          if (!pendingFirebaseUser) {
            await signOut(auth);
          }
          setErrorMsg(
            `Please choose a different password for ${getRoleDisplayLabel(assignedRole)} than your ${getRoleDisplayLabel(other)} password.`
          );
          return;
        }
      }
    }

    const newRoleHash = await hashRolePassword(rawPassword);
    const batch = writeBatch(db);

    if (userSnap.exists()) {
      const existingProfile = userSnap.data() as UserProfile;
      const mergedRoles: UserRole[] =
        assignedRole === 'admin'
          ? ['admin']
          : (Array.from(
              new Set(
                [...getEffectiveRoles(existingProfile).filter((r) => r !== 'admin'), assignedRole]
              )
            ).slice(0, 2) as UserRole[]);

      const nextVerification =
        assignedRole === 'admin'
          ? 'not_applicable'
          : existingProfile.verificationStatus === 'verified'
            ? 'verified'
            : existingProfile.verificationStatus === 'rejected'
              ? 'rejected'
              : assignedRole === 'ngo' || mergedRoles.includes('ngo')
                ? 'pending'
                : 'not_applicable';

      batch.update(userRef, {
        displayName: cleanName,
        organizationName: cleanOrg,
        role: assignedRole,
        roles: mergedRoles,
        username: cleanUsername.slice(0, 60),
        city: cleanCity,
        ngoRegistrationId:
          assignedRole === 'admin'
            ? ''
            : cleanNgoId || existingProfile.ngoRegistrationId || '',
        verificationStatus: nextVerification,
        updatedAt: serverTimestamp(),
      });
    } else {
      const verificationStatus =
        assignedRole === 'ngo' ? 'pending' : 'not_applicable';
      batch.set(userRef, {
        uid: user.uid,
        displayName: cleanName,
        organizationName: cleanOrg,
        role: assignedRole,
        roles: [assignedRole],
        username: cleanUsername.slice(0, 60),
        city: cleanCity,
        ngoRegistrationId: cleanNgoId,
        verificationStatus,
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (contactSnap.exists()) {
      batch.update(contactRef, {
        email: cleanEmail,
        phone: cleanPhone,
        fullAddress: cleanAddress,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(contactRef, {
        uid: user.uid,
        email: cleanEmail,
        phone: cleanPhone,
        fullAddress: cleanAddress,
        updatedAt: serverTimestamp(),
      });
    }

    const nextCredsPayload =
      assignedRole === 'admin'
        ? {
            uid: user.uid,
            donorHash: '',
            ngoHash: '',
            adminHash: newRoleHash,
            donorUsername: '',
            ngoUsername: '',
            adminUsername: cleanUsername.slice(0, 60),
            updatedAt: serverTimestamp(),
          }
        : {
            uid: user.uid,
            donorHash: assignedRole === 'donor' ? newRoleHash : existingCreds?.donorHash || '',
            ngoHash: assignedRole === 'ngo' ? newRoleHash : existingCreds?.ngoHash || '',
            adminHash: '',
            donorUsername:
              assignedRole === 'donor'
                ? cleanUsername.slice(0, 60)
                : existingCreds?.donorUsername || '',
            ngoUsername:
              assignedRole === 'ngo'
                ? cleanUsername.slice(0, 60)
                : existingCreds?.ngoUsername || '',
            adminUsername: '',
            updatedAt: serverTimestamp(),
          };

    if (credsSnap.exists()) {
      batch.update(credsRef, {
        donorHash: nextCredsPayload.donorHash,
        ngoHash: nextCredsPayload.ngoHash,
        adminHash: nextCredsPayload.adminHash,
        donorUsername: nextCredsPayload.donorUsername,
        ngoUsername: nextCredsPayload.ngoUsername,
        adminUsername: nextCredsPayload.adminUsername,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(credsRef, nextCredsPayload);
    }

    if (assignedRole === 'admin') {
      if (!adminAuth.slotSnap.exists()) {
        batch.set(slotRef, {
          adminUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      if (!adminAuth.adminSnap.exists()) {
        batch.set(adminRef, {
          uid: user.uid,
          email: cleanEmail,
          createdAt: serverTimestamp(),
        });
      }
    }

    const targetRoleGroup = assignedRole === 'admin' ? 'admin' : 'community';
    if (emailHashId && !emailHashSnap?.exists()) {
      batch.set(doc(db, 'usedContactHashes', emailHashId), {
        id: emailHashId,
        kind: 'email',
        roleGroup: targetRoleGroup,
        ownerUid: user.uid,
        createdAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (shouldSaveLogin) {
        setSavedLogins(
          saveLoginHint({
            username: cleanUsername,
            role: assignedRole,
            organizationName: cleanOrg,
            displayName: cleanName,
          })
        );
      }
      onAuthFlowChange(false);
      await onRegistrationComplete();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
    }
  }

  async function completeLoginWithFirebaseUser(
    user: FirebaseUser,
    cleanUsername: string,
    rawPassword: string,
    targetRole: UserRole,
    shouldSaveLogin: boolean
  ) {
    const cleanEmail = (user.email || '').trim();
    const emailHashId = await getEmailHashId(cleanEmail);

    const [adminAuth, emailHashSnap] = await Promise.all([
      checkAdminEligibility(user),
      emailHashId ? getDoc(doc(db, 'usedContactHashes', emailHashId)) : Promise.resolve(null),
    ]);
    const emailHashData = emailHashSnap?.exists()
      ? (emailHashSnap.data() as UsedContactHash)
      : null;

    if (targetRole === 'admin') {
      if (!adminAuth.isAuthorizedForNewAdmin) {
        await signOut(auth);
        setErrorMsg(
          'An Admin account already exists under another email. Sign in with that Admin email or ask the Admin to authorize your separate email.'
        );
        return;
      }
      if (emailHashData?.roleGroup === 'community') {
        await signOut(auth);
        setErrorMsg(
          'This email is already used by a Food Donor or NGO account. Admin must login with a different email address.'
        );
        return;
      }
    } else {
      if (adminAuth.isReservedAdmin || emailHashData?.roleGroup === 'admin') {
        const canReleaseSelf =
          adminAuth.adminSnap.exists() ||
          adminAuth.isInvitedAdmin ||
          adminAuth.isSlotOwner ||
          emailHashData?.ownerUid === user.uid;
        if (canReleaseSelf) {
          setReleasableAdminUser(user);
          setErrorMsg(
            `${cleanEmail || 'This email'} currently has an Admin record from an earlier session, so it cannot be used for ${getRoleDisplayLabel(targetRole)} yet.`
          );
        } else {
          await signOut(auth);
          setErrorMsg(
            'Admin email addresses cannot be used for Food Donor or NGO login. Please sign in with a different email address.'
          );
        }
        return;
      }
    }

    const userRef = doc(db, 'users', user.uid);
    const credsRef = doc(db, 'users', user.uid, 'private', 'roleCredentials');
    const [userSnap, credsSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(credsRef),
    ]);

    if (!userSnap.exists()) {
      setMode('signup');
      setDisplayName(user.displayName || cleanUsername);
      setErrorMsg('No account profile found yet. Complete Sign up below to activate your role.');
      return;
    }

    const existingProfile = userSnap.data() as UserProfile;
    const existingRoles = getEffectiveRoles(existingProfile);

    if (
      targetRole === 'admin' &&
      (existingProfile.role !== 'admin' ||
        existingRoles.includes('donor') ||
        existingRoles.includes('ngo'))
    ) {
      await signOut(auth);
      setErrorMsg(
        'This email is already registered as a Food Donor or NGO. Admin must login with a different email address.'
      );
      return;
    }

    if (
      targetRole !== 'admin' &&
      (existingProfile.role === 'admin' || existingRoles.includes('admin'))
    ) {
      setReleasableAdminUser(user);
      setErrorMsg(
        `${cleanEmail || 'This email'} currently has an Admin record from an earlier session, so it cannot be used for ${getRoleDisplayLabel(targetRole)} yet.`
      );
      return;
    }

    if (targetRole !== 'admin' && !existingRoles.includes(targetRole)) {
      await signOut(auth);
      setMode('signup');
      setErrorMsg(
        `Your account does not have a ${getRoleDisplayLabel(targetRole)} login yet. Use Sign up to add ${getRoleDisplayLabel(targetRole)} with its own password.`
      );
      return;
    }

    const creds = credsSnap.exists()
      ? (credsSnap.data() as UserRoleCredentials)
      : null;
    const storedRoleHash = getRoleHash(creds, targetRole);
    const storedRoleUsername = getRoleUsername(creds, targetRole);

    if (storedRoleHash) {
      const passwordMatches = await verifyRolePassword(rawPassword, storedRoleHash);
      const usernameMatches =
        !storedRoleUsername ||
        storedRoleUsername.toLowerCase() === cleanUsername.toLowerCase();

      if (!usernameMatches) {
        await signOut(auth);
        playWrongPasswordSound();
        setErrorMsg(
          `Wrong username for ${getRoleDisplayLabel(targetRole)}. Please check your username and try again.`
        );
        return;
      }

      if (!passwordMatches) {
        await signOut(auth);
        playWrongPasswordSound();
        setWrongPasswordHighlight(true);
        setErrorMsg(
          `Wrong password for ${getRoleDisplayLabel(targetRole)}. Please enter the correct password.`
        );
        return;
      }
    } else {
      // First-time password setup for an existing role account
      if (creds && targetRole !== 'admin') {
        const otherRoles: UserRole[] = (['donor', 'ngo'] as UserRole[]).filter(
          (r) => r !== targetRole
        );
        for (const other of otherRoles) {
          const otherHash = getRoleHash(creds, other);
          if (otherHash && (await verifyRolePassword(rawPassword, otherHash))) {
            await signOut(auth);
            setErrorMsg(
              `Please use a different password for ${getRoleDisplayLabel(targetRole)} than your ${getRoleDisplayLabel(other)} password.`
            );
            return;
          }
        }
      }

      const newHash = await hashRolePassword(rawPassword);
      const batch = writeBatch(db);
      const credsPayload =
        targetRole === 'admin'
          ? {
              uid: user.uid,
              donorHash: '',
              ngoHash: '',
              adminHash: newHash,
              donorUsername: '',
              ngoUsername: '',
              adminUsername: cleanUsername.slice(0, 60),
              updatedAt: serverTimestamp(),
            }
          : {
              uid: user.uid,
              donorHash: targetRole === 'donor' ? newHash : creds?.donorHash || '',
              ngoHash: targetRole === 'ngo' ? newHash : creds?.ngoHash || '',
              adminHash: '',
              donorUsername:
                targetRole === 'donor' ? cleanUsername.slice(0, 60) : creds?.donorUsername || '',
              ngoUsername:
                targetRole === 'ngo' ? cleanUsername.slice(0, 60) : creds?.ngoUsername || '',
              adminUsername: '',
              updatedAt: serverTimestamp(),
            };
      if (credsSnap.exists()) {
        batch.update(credsRef, {
          donorHash: credsPayload.donorHash,
          ngoHash: credsPayload.ngoHash,
          adminHash: credsPayload.adminHash,
          donorUsername: credsPayload.donorUsername,
          ngoUsername: credsPayload.ngoUsername,
          adminUsername: credsPayload.adminUsername,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(credsRef, credsPayload);
      }
      await batch.commit();
    }

    const needsProfileUpdate =
      existingProfile.role !== targetRole ||
      existingProfile.username !== cleanUsername ||
      (targetRole === 'admin' &&
        (existingRoles.includes('donor') ||
          existingRoles.includes('ngo') ||
          !adminAuth.adminSnap.exists() ||
          !adminAuth.slotSnap.exists()));
    const needsEmailHash = Boolean(emailHashId && !emailHashSnap?.exists());

    if (needsProfileUpdate || needsEmailHash) {
      const batch = writeBatch(db);
      if (needsProfileUpdate) {
        const nextRoles: UserRole[] =
          targetRole === 'admin'
            ? ['admin']
            : (Array.from(
                new Set([...existingRoles.filter((r) => r !== 'admin'), targetRole])
              ).slice(0, 2) as UserRole[]);
        batch.update(userRef, {
          role: targetRole,
          roles: nextRoles,
          username: cleanUsername.slice(0, 60),
          verificationStatus:
            targetRole === 'admin' ? 'not_applicable' : existingProfile.verificationStatus,
          updatedAt: serverTimestamp(),
        });
        if (targetRole === 'admin' && !adminAuth.adminSnap.exists()) {
          batch.set(doc(db, 'admins', user.uid), {
            uid: user.uid,
            email: cleanEmail.slice(0, 160),
            createdAt: serverTimestamp(),
          });
        }
        if (targetRole === 'admin' && !adminAuth.slotSnap.exists()) {
          batch.set(doc(db, 'appConfig', 'adminSlot'), {
            adminUid: user.uid,
            createdAt: serverTimestamp(),
          });
        }
      }
      const targetRoleGroup = targetRole === 'admin' ? 'admin' : 'community';
      if (needsEmailHash && emailHashId) {
        batch.set(doc(db, 'usedContactHashes', emailHashId), {
          id: emailHashId,
          kind: 'email',
          roleGroup: targetRoleGroup,
          ownerUid: user.uid,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    if (shouldSaveLogin) {
      setSavedLogins(
        saveLoginHint({
          username: cleanUsername,
          role: targetRole,
          organizationName: existingProfile.organizationName,
          displayName: existingProfile.displayName,
        })
      );
    }

    onAuthFlowChange(false);
    await onRegistrationComplete();
  }

  async function startGoogleSignInRedirect(pendingMode: 'login' | 'signup') {
    savePendingRedirectAuth({
      mode: pendingMode,
      role,
      username: username.trim(),
      password,
      saveLoginDetails,
      displayName,
      organizationName,
      phone,
      city,
      fullAddress,
      ngoRegistrationId,
    });
    await signInWithRedirect(auth, googleProvider);
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setWrongPasswordHighlight(false);

    const cleanUsername = username.trim();
    if (!cleanUsername || password.length < 4) {
      playWrongPasswordSound();
      setWrongPasswordHighlight(true);
      setErrorMsg('Wrong password or username! Password must be at least 4 characters.');
      return;
    }

    setSubmitting(true);
    onAuthFlowChange(true);
    let navigatingForRedirect = false;
    try {
      if (isStandaloneDisplayMode()) {
        navigatingForRedirect = true;
        await startGoogleSignInRedirect('login');
        return;
      }

      let cred;
      try {
        cred = await signInWithPopup(auth, googleProvider);
      } catch (popupErr) {
        if (shouldFallbackToRedirect(popupErr)) {
          navigatingForRedirect = true;
          await startGoogleSignInRedirect('login');
          return;
        }
        throw popupErr;
      }

      await completeLoginWithFirebaseUser(
        cred.user,
        cleanUsername,
        password,
        role,
        saveLoginDetails
      );
    } catch (error) {
      navigatingForRedirect = false;
      const formatted = formatFirebaseAuthError(error, 'Sign-in failed.');
      if (formatted) setErrorMsg(formatted);
    } finally {
      if (!navigatingForRedirect) {
        onAuthFlowChange(false);
        setSubmitting(false);
      }
    }
  }

  async function handleSignUpSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const cleanUsername = username.trim();
    if (!cleanUsername || password.length < 4) {
      setErrorMsg('Please enter a username and a role password (at least 4 characters).');
      return;
    }

    if (
      !displayName.trim() ||
      !organizationName.trim() ||
      phone.trim().length < 5 ||
      !city.trim() ||
      fullAddress.trim().length < 2
    ) {
      setErrorMsg(
        'Please complete all required fields (phone must be at least 5 characters and address at least 2 characters).'
      );
      return;
    }
    if (role === 'ngo' && !ngoRegistrationId.trim()) {
      setErrorMsg('Please provide your NGO registration ID for admin verification.');
      return;
    }

    setSubmitting(true);
    onAuthFlowChange(true);
    let navigatingForRedirect = false;
    try {
      let currentUser = pendingFirebaseUser || auth.currentUser;
      if (!currentUser) {
        if (isStandaloneDisplayMode()) {
          navigatingForRedirect = true;
          await startGoogleSignInRedirect('signup');
          return;
        }
        try {
          const cred = await signInWithPopup(auth, googleProvider);
          currentUser = cred.user;
        } catch (popupErr) {
          if (shouldFallbackToRedirect(popupErr)) {
            navigatingForRedirect = true;
            await startGoogleSignInRedirect('signup');
            return;
          }
          throw popupErr;
        }
      }
      if (!currentUser) {
        throw new Error('Authentication was cancelled.');
      }

      await saveProfileAndCredentials(currentUser, role, cleanUsername, password);
    } catch (error) {
      navigatingForRedirect = false;
      const formatted = formatFirebaseAuthError(error, 'Registration failed.');
      if (formatted) setErrorMsg(formatted);
    } finally {
      if (!navigatingForRedirect) {
        onAuthFlowChange(false);
        setSubmitting(false);
      }
    }
  }

  const roleSelector = (
    <div className="grid grid-cols-3 gap-1.5 bg-white/75 p-1 rounded-lg border border-black/15">
      <button
        type="button"
        onClick={() => {
          setErrorMsg('');
          setWrongPasswordHighlight(false);
          setRole('donor');
          setUsername('');
          setPassword('');
          setSavedMenuOpen(false);
        }}
        className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          role === 'donor'
            ? 'bg-[#1A1A1A] text-white shadow-sm'
            : 'text-[#1A1A1A] hover:bg-black/5'
        }`}
      >
        Food Donor
      </button>
      <button
        type="button"
        onClick={() => {
          setErrorMsg('');
          setWrongPasswordHighlight(false);
          setRole('ngo');
          setUsername('');
          setPassword('');
          setSavedMenuOpen(false);
        }}
        className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
          role === 'ngo'
            ? 'bg-[#1A1A1A] text-white shadow-sm'
            : 'text-[#1A1A1A] hover:bg-black/5'
        }`}
      >
        NGO / Charity
      </button>
      <button
        type="button"
        onClick={() => {
          setErrorMsg('');
          setStatusMsg('');
          setWrongPasswordHighlight(false);
          if (releasableAdminUser) {
            setReleasableAdminUser(null);
            void signOut(auth);
          }
          setRole('admin');
          setUsername('');
          setPassword('');
          setSavedMenuOpen(false);
        }}
        className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap flex items-center justify-center gap-1 ${
          role === 'admin'
            ? 'bg-[#1A1A1A] text-white shadow-sm'
            : 'text-[#1A1A1A] hover:bg-black/5'
        }`}
      >
        <ShieldCheck className="w-3.5 h-3.5" />
        Admin
      </button>
    </div>
  );

  const inputCls =
    'w-full bg-white rounded-md px-3.5 py-2.5 text-sm text-[#1A1A1A] placeholder:text-[#8A8178] border border-black/25 shadow-inner focus:outline-none focus:ring-2 focus:ring-[#F65D5D]/50';

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F4F0] text-[#1A1A1A]">
      {/* Main Reference Layout Canvas */}
      <div className="flex-1 relative overflow-hidden bg-[#F3A06E] flex flex-col justify-between">
        {/* Diagonal Repeating "DONATE FOOD" Watermark Pattern */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none select-none"
          aria-hidden="true"
        >
          <defs>
            <pattern
              id="donate-food-watermark"
              width="240"
              height="120"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-28)"
            >
              <text
                x="0"
                y="45"
                fill="#FFFFFF"
                fillOpacity="0.22"
                fontFamily="Outfit, sans-serif"
                fontWeight="800"
                fontSize="24"
                letterSpacing="2"
              >
                DONATE FOOD
              </text>
              <text
                x="120"
                y="105"
                fill="#FFFFFF"
                fillOpacity="0.22"
                fontFamily="Outfit, sans-serif"
                fontWeight="800"
                fontSize="24"
                letterSpacing="2"
              >
                DONATE FOOD
              </text>
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#donate-food-watermark)" />
        </svg>

        {/* Curved Butter-Yellow Brand Backdrop (sweeping quarter-ellipse anchored top-left, matching reference) */}
        <div
          aria-hidden="true"
          className="absolute top-0 left-0 w-[94%] h-[230px] sm:w-[56%] sm:h-[78%] sm:max-h-[620px] bg-[#FCF69E] rounded-br-[100%]"
        />

        {/* Content Grid */}
        <div className="relative z-10 flex-1 grid grid-cols-1 sm:grid-cols-12 items-center w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 gap-6 sm:gap-6">
          {/* Left Showcase Panel nested inside the curved yellow backdrop */}
          <div className="sm:col-span-6 flex flex-col items-center justify-center text-center pt-1 pb-8 sm:pt-0 sm:pb-24 sm:pr-16">
            <AppLogo variant="showcase" className="w-28 h-24 sm:w-36 sm:h-28 md:w-44 md:h-36" />
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#1A1A1A] mt-2">
              FoodBridge
            </h1>
          </div>

          {/* Right Form Panel over Peach Watermark */}
          <div className="sm:col-span-6 flex flex-col items-center justify-center sm:pl-4 md:pl-8">
            <div className="w-full max-w-sm space-y-4">
              {/* Top Login / Sign up Toggle matching reference image */}
              <div className="flex items-center justify-center gap-10 pb-1">
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setMode('login');
                  }}
                  className={`font-display text-lg font-extrabold transition-colors cursor-pointer pb-1 border-b-2 ${
                    mode === 'login'
                      ? 'text-[#1A1A1A] border-[#1A1A1A]'
                      : 'text-[#3F2312]/80 border-transparent hover:text-[#1A1A1A]'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setMode('signup');
                  }}
                  className={`font-display text-lg font-extrabold transition-colors cursor-pointer pb-1 border-b-2 ${
                    mode === 'signup'
                      ? 'text-[#1A1A1A] border-[#1A1A1A]'
                      : 'text-[#3F2312]/80 border-transparent hover:text-[#1A1A1A]'
                  }`}
                >
                  Sign up
                </button>
              </div>

              {pendingFirebaseUser && (
                <div className="bg-[#FCF69E] border border-black/20 rounded-md px-3.5 py-2.5 text-xs text-[#1A1A1A] flex items-center justify-between gap-2 shadow-sm">
                  <div className="flex items-center gap-2 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="truncate">
                      Signed in as <strong>{pendingFirebaseUser.email}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReleasableAdminUser(null);
                      setErrorMsg('');
                      setStatusMsg('');
                      void signOut(auth);
                    }}
                    className="font-bold underline shrink-0 cursor-pointer"
                  >
                    Switch
                  </button>
                </div>
              )}

              {statusMsg && (
                <div className="bg-emerald-50 border-2 border-emerald-600 text-emerald-900 rounded-md px-3.5 py-2.5 text-xs font-bold shadow-sm flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{statusMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  className="bg-white border-2 border-red-600 text-red-900 rounded-md px-3.5 py-2.5 text-xs font-bold shadow-sm space-y-2"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                  {releasableAdminUser && role !== 'admin' && (
                    <button
                      type="button"
                      disabled={releasingAdmin}
                      onClick={handleReleaseStaleAdmin}
                      className="w-full py-2 px-3 bg-[#1A1A1A] hover:bg-[#333333] disabled:opacity-60 text-white text-xs font-semibold rounded cursor-pointer transition-colors"
                    >
                      {releasingAdmin
                        ? 'Removing Admin access...'
                        : `Remove Admin Access from ${releasableAdminUser.email} & Continue`}
                    </button>
                  )}
                </div>
              )}

              {mode === 'login' && !pendingFirebaseUser ? (
                <form onSubmit={handleLoginSubmit} autoComplete="on" className="space-y-3.5">
                  {roleSelector}

                  {role === 'admin' && (
                    <p className="text-[11px] font-medium text-[#3F2312] text-center">
                      Admin must sign in with a different email address from Food Donor &amp; NGO accounts.
                    </p>
                  )}

                  {roleSavedLogins.length > 0 && (
                    <div className="bg-white/85 rounded-md border border-black/20 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setSavedMenuOpen((prev) => !prev)}
                        aria-expanded={savedMenuOpen}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs font-bold text-[#1A1A1A] hover:bg-white cursor-pointer"
                      >
                        <span>
                          Saved {getRoleDisplayLabel(role)} Logins ({roleSavedLogins.length})
                        </span>
                        {savedMenuOpen ? (
                          <ChevronUp className="w-4 h-4 text-[#3F2312] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#3F2312] shrink-0" />
                        )}
                      </button>
                      {savedMenuOpen && (
                        <div className="border-t border-black/10 divide-y divide-black/10 max-h-36 overflow-y-auto bg-white">
                          {roleSavedLogins.map((hint) => (
                            <div
                              key={hint.id}
                              className="flex items-center justify-between gap-2 px-3 py-2 text-xs hover:bg-[#FCF69E]/45"
                            >
                              <button
                                type="button"
                                onClick={() => handleSelectSavedLogin(hint)}
                                className="flex-1 text-left truncate cursor-pointer font-semibold text-[#1A1A1A] hover:text-[#D94747]"
                              >
                                {hint.username}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSavedLogin(hint.id)}
                                aria-label={`Remove saved login ${hint.username}`}
                                className="text-[#78716C] hover:text-red-700 cursor-pointer shrink-0"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                          <div className="px-3 py-1.5 bg-[#F5F4F0]/80 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setSavedLogins(clearAllSavedLoginHints());
                                setSavedMenuOpen(false);
                              }}
                              className="text-[11px] font-semibold text-red-700 hover:underline cursor-pointer"
                            >
                              Clear all saved logins
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <input
                      type="text"
                      name="username"
                      autoComplete="username"
                      required
                      maxLength={60}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Username"
                      aria-label="Username"
                      className={inputCls}
                    />
                  </div>

                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      autoComplete="current-password"
                      required
                      minLength={4}
                      maxLength={80}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (wrongPasswordHighlight) setWrongPasswordHighlight(false);
                      }}
                      placeholder="Password"
                      aria-label="Password"
                      className={`${inputCls} pr-10 ${
                        wrongPasswordHighlight
                          ? 'border-red-600 ring-2 ring-red-500/40 bg-red-50/40'
                          : ''
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6659] hover:text-[#1A1A1A] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-medium text-[#2D180A] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveLoginDetails}
                      onChange={(e) => setSaveLoginDetails(e.target.checked)}
                      className="rounded border-black/30 accent-[#F65D5D] cursor-pointer"
                    />
                    <span>Save login details for this role</span>
                  </label>

                  <div className="pt-1 flex justify-center">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="min-w-[160px] py-2.5 px-8 bg-[#F65D5D] hover:bg-[#E04D4D] disabled:opacity-60 text-white font-semibold text-sm rounded-md border border-black/20 shadow-sm transition-colors cursor-pointer"
                    >
                      {submitting ? 'Signing in...' : 'Login'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleSignUpSubmit} autoComplete="on" className="space-y-2.5">
                  {roleSelector}

                  <p className="text-[11px] font-medium text-[#3F2312] text-center">
                    {role === 'admin'
                      ? 'Admin must use a different email address from Food Donor & NGO accounts.'
                      : 'Donor & NGO can share an email, with a distinct password per role.'}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      name="username"
                      autoComplete="username"
                      required
                      maxLength={60}
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="Username *"
                      className={inputCls}
                    />
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        name="password"
                        autoComplete="new-password"
                        required
                        minLength={4}
                        maxLength={80}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={`${role === 'ngo' ? 'NGO' : role === 'admin' ? 'Admin' : 'Donor'} Password *`}
                        className={`${inputCls} pr-9`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6659] hover:text-[#1A1A1A] cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Full Name *"
                      className={inputCls}
                    />
                    <input
                      type="text"
                      required
                      maxLength={140}
                      value={organizationName}
                      onChange={(e) => setOrganizationName(e.target.value)}
                      placeholder={
                        role === 'ngo' ? 'NGO / Shelter Name *' : 'Organization / Donor Name *'
                      }
                      className={inputCls}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="tel"
                      required
                      maxLength={32}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Contact Phone *"
                      className={inputCls}
                    />
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="City *"
                      className={inputCls}
                    />
                  </div>

                  <input
                    type="text"
                    required
                    maxLength={240}
                    value={fullAddress}
                    onChange={(e) => setFullAddress(e.target.value)}
                    placeholder="Street Address *"
                    className={inputCls}
                  />

                  {role === 'ngo' && (
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={ngoRegistrationId}
                      onChange={(e) => setNgoRegistrationId(e.target.value)}
                      placeholder="NGO Registration / Trust ID *"
                      className={inputCls}
                    />
                  )}

                  <label className="flex items-center gap-2 text-xs font-medium text-[#2D180A] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={saveLoginDetails}
                      onChange={(e) => setSaveLoginDetails(e.target.checked)}
                      className="rounded border-black/30 accent-[#F65D5D] cursor-pointer"
                    />
                    <span>Save login details for this role</span>
                  </label>

                  <div className="pt-1 flex justify-center">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="min-w-[180px] py-2.5 px-8 bg-[#F65D5D] hover:bg-[#E04D4D] disabled:opacity-60 text-white font-semibold text-sm rounded-md border border-black/20 shadow-sm transition-colors cursor-pointer"
                    >
                      {submitting
                        ? 'Saving...'
                        : pendingFirebaseUser
                          ? 'Save & Continue'
                          : 'Sign up'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>

        {/* Peach Canvas Bottom Contact Line matching reference photo */}
        <div className="relative z-10 pb-3 pt-2 px-4 text-center">
          <p className="text-xs sm:text-sm font-semibold text-[#1A1A1A]">
            For Queries Mailto{' '}
            <a href="mailto:support@foodbridge.org" className="underline">
              support@foodbridge.org
            </a>{' '}
            or Dial +1-800-FOOD-AID
          </p>
        </div>
      </div>

      {/* Bottom White Tagline Strip */}
      <footer className="bg-[#F5F4F0] border-t border-black/10 px-6 py-2.5 text-center">
        <p className="font-display text-xs sm:text-sm font-bold text-[#1A1A1A]">
          You Donate We Serve!
        </p>
      </footer>
    </div>
  );
}
