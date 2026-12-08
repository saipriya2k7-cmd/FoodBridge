import React, { useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Camera, CheckCircle2, Eye, EyeOff, KeyRound, Repeat, ShieldCheck, Trash2 } from 'lucide-react';
import {
  UserPrivateContact,
  UserProfile,
  UserRoleCredentials,
} from '../types';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  getEffectiveRoles,
  getEmailHashId,
  getRoleDisplayLabel,
  getRoleHash,
  getRoleUsername,
  hashRolePassword,
  saveLoginHint,
  verifyRolePassword,
} from '../utils/roleAuth';

interface ProfilePageProps {
  profile: UserProfile;
  userEmail: string | null | undefined;
  privateContact: UserPrivateContact | null;
  roleCredentials: UserRoleCredentials | null;
  onUpdated: () => Promise<void>;
  onOpenRoleSwitch?: () => void;
}

export function ProfilePage({
  profile,
  userEmail,
  privateContact,
  roleCredentials,
  onUpdated,
  onOpenRoleSwitch,
}: ProfilePageProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [organizationName, setOrganizationName] = useState(profile.organizationName);
  const [city, setCity] = useState(profile.city);
  const [ngoRegistrationId, setNgoRegistrationId] = useState(profile.ngoRegistrationId);
  const [phone, setPhone] = useState(privateContact?.phone || '');
  const [fullAddress, setFullAddress] = useState(privateContact?.fullAddress || '');
  const [photoUrl, setPhotoUrl] = useState(profile.photoUrl || '');
  const [photoError, setPhotoError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  // Manage per-role password state
  const effectiveRoles = getEffectiveRoles(profile);
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleError, setRoleError] = useState('');
  const [roleSuccess, setRoleSuccess] = useState('');

  // Update password for active role
  const [updateUsername, setUpdateUsername] = useState(
    getRoleUsername(roleCredentials, profile.role) || profile.username || profile.displayName
  );
  const [updatePassword, setUpdatePassword] = useState('');
  const [showUpdatePwd, setShowUpdatePwd] = useState(false);

  function handlePhotoFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoError('');
    if (!file.type.startsWith('image/')) {
      setPhotoError('Please choose an image file (PNG, JPG, or WebP).');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 128;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setPhotoError('Unable to process image in this browser.');
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

        let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (dataUrl.length > 24000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.5);
        }
        if (dataUrl.length > 24500) {
          setPhotoError('Image could not be compressed small enough. Try another photo.');
          return;
        }
        setPhotoUrl(dataUrl);
      };
      img.onerror = () => setPhotoError('Could not read the selected image.');
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaved(false);
    setPhotoError('');
    try {
      const cleanPhoto = photoUrl.trim().slice(0, 25000);
      const cleanEmail = (privateContact?.email || userEmail || '').trim().slice(0, 160);
      const cleanAddress = fullAddress.trim().slice(0, 240);
      const myRoleGroup = profile.role === 'admin' ? 'admin' : 'community';

      const emailHashId = cleanEmail ? await getEmailHashId(cleanEmail) : '';
      const emailHashSnap = emailHashId
        ? await getDoc(doc(db, 'usedContactHashes', emailHashId))
        : null;

      const batch = writeBatch(db);
      batch.update(doc(db, 'users', profile.uid), {
        displayName: displayName.trim().slice(0, 100),
        organizationName: organizationName.trim().slice(0, 140),
        city: city.trim().slice(0, 80),
        ngoRegistrationId: ngoRegistrationId.trim().slice(0, 80),
        photoUrl: cleanPhoto,
        updatedAt: serverTimestamp(),
      });

      if (privateContact) {
        batch.update(doc(db, 'users', profile.uid, 'private', 'contact'), {
          email: cleanEmail,
          phone: phone.trim().slice(0, 32),
          fullAddress: cleanAddress,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'users', profile.uid, 'private', 'contact'), {
          uid: profile.uid,
          email: cleanEmail,
          phone: phone.trim().slice(0, 32),
          fullAddress: cleanAddress,
          updatedAt: serverTimestamp(),
        });
      }

      if (emailHashId && !emailHashSnap?.exists()) {
        batch.set(doc(db, 'usedContactHashes', emailHashId), {
          id: emailHashId,
          kind: 'email',
          roleGroup: myRoleGroup,
          ownerUid: profile.uid,
          createdAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setSaved(true);
      await onUpdated();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateCurrentRolePassword(e: React.FormEvent) {
    e.preventDefault();
    setRoleError('');
    setRoleSuccess('');

    const cleanUser = updateUsername.trim();
    if (!cleanUser || updatePassword.length < 4) {
      setRoleError('Enter a username and a new password (at least 4 characters).');
      return;
    }

    setRoleBusy(true);
    try {
      for (const other of effectiveRoles.filter((r) => r !== profile.role)) {
        const otherHash = getRoleHash(roleCredentials, other);
        if (otherHash && (await verifyRolePassword(updatePassword, otherHash))) {
          setRoleError(
            `Please choose a password different from your ${getRoleDisplayLabel(other)} password.`
          );
          return;
        }
      }

      const newHash = await hashRolePassword(updatePassword);
      const credsRef = doc(db, 'users', profile.uid, 'private', 'roleCredentials');
      const batch = writeBatch(db);
      const payload = {
        uid: profile.uid,
        donorHash: profile.role === 'donor' ? newHash : roleCredentials?.donorHash || '',
        ngoHash: profile.role === 'ngo' ? newHash : roleCredentials?.ngoHash || '',
        adminHash: profile.role === 'admin' ? newHash : roleCredentials?.adminHash || '',
        donorUsername:
          profile.role === 'donor'
            ? cleanUser.slice(0, 60)
            : roleCredentials?.donorUsername || '',
        ngoUsername:
          profile.role === 'ngo'
            ? cleanUser.slice(0, 60)
            : roleCredentials?.ngoUsername || '',
        adminUsername:
          profile.role === 'admin'
            ? cleanUser.slice(0, 60)
            : roleCredentials?.adminUsername || '',
        updatedAt: serverTimestamp(),
      };

      if (roleCredentials) {
        batch.update(credsRef, {
          donorHash: payload.donorHash,
          ngoHash: payload.ngoHash,
          adminHash: payload.adminHash,
          donorUsername: payload.donorUsername,
          ngoUsername: payload.ngoUsername,
          adminUsername: payload.adminUsername,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(credsRef, payload);
      }
      batch.update(doc(db, 'users', profile.uid), {
        username: cleanUser.slice(0, 60),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      saveLoginHint({
        username: cleanUser,
        role: profile.role,
        organizationName: profile.organizationName,
        displayName: profile.displayName,
      });
      setUpdatePassword('');
      setRoleSuccess(`Updated and saved login details for ${getRoleDisplayLabel(profile.role)}.`);
      await onUpdated();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${profile.uid}/private/roleCredentials`);
    } finally {
      setRoleBusy(false);
    }
  }

  const inputCls =
    'w-full px-3.5 py-2.5 glass-input rounded-xl text-sm text-[#1F1D1A] focus:outline-none focus:ring-2 focus:ring-[#EB8B3E]/40';

  return (
    <div className="max-w-3xl space-y-6">
      {/* Main Profile Card */}
      <div className="glass-card rounded-3xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-white/70">
          <div>
            <h2 className="font-display text-xl font-bold text-[#1F1D1A]">
              {profile.role === 'ngo'
                ? 'NGO Organization Details'
                : profile.role === 'admin'
                  ? 'Administrator Profile'
                  : 'Personal & Pickup Contact Details'}
            </h2>
            <p className="text-sm text-[#5D554A] mt-1">
              Phone numbers and full street addresses stay private until a pickup request is approved.
            </p>
          </div>
          <div className="text-xs font-semibold px-3.5 py-1.5 bg-[#FCF69E]/75 border border-white/80 text-[#1F1D1A] rounded-xl whitespace-nowrap self-start">
            Active Role: <span className="uppercase text-[#B85B14]">{profile.role}</span>
          </div>
        </div>

        {saved && (
          <div className="bg-emerald-50/90 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-sm font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>Your profile and contact information have been updated.</span>
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-4">
          {/* Profile Photo Picker */}
          <div className="bg-white/55 border border-white/85 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              {photoUrl ? (
                <img
                  src={photoUrl}
                  alt={displayName || profile.displayName}
                  referrerPolicy="no-referrer"
                  className="w-16 h-16 rounded-2xl object-cover border border-white/90 shadow-sm bg-white shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-[#FCF69E] to-[#F3A06E] border border-white/90 shadow-sm flex items-center justify-center font-display text-lg font-extrabold text-[#1F1D1A] shrink-0">
                  {(displayName || profile.displayName || 'FB')
                    .split(' ')
                    .map((p) => p[0])
                    .join('')
                    .slice(0, 2)
                    .toUpperCase()}
                </div>
              )}
              <div>
                <div className="text-sm font-bold text-[#1F1D1A]">Profile Photo</div>
                <p className="text-xs text-[#5D554A] mt-0.5">
                  Upload a square photo, then click Save Profile Changes below.
                </p>
                {photoError && (
                  <p className="text-xs font-medium text-red-700 mt-1">{photoError}</p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePhotoFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 bg-white/85 hover:bg-white border border-white rounded-xl text-xs font-semibold text-[#1F1D1A] shadow-xs flex items-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 text-[#EB8B3E]" />
                Change Photo
              </button>
              {photoUrl && (
                <button
                  type="button"
                  onClick={() => setPhotoUrl('')}
                  className="px-3 py-2 bg-white/70 hover:bg-red-50 border border-white rounded-xl text-xs font-semibold text-red-700 flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                Contact Person Name *
              </label>
              <input
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                {profile.role === 'ngo' ? 'NGO / Shelter Name *' : 'Organization / Donor Name *'}
              </label>
              <input
                type="text"
                required
                maxLength={140}
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                Email Address (Read-only)
              </label>
              <input
                type="email"
                disabled
                value={privateContact?.email || userEmail || ''}
                className="w-full px-3.5 py-2.5 bg-white/40 border border-white/60 rounded-xl text-sm text-[#5D554A]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                Private Phone Number *
              </label>
              <input
                type="tel"
                required
                maxLength={32}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className={inputCls}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                City *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={inputCls}
              />
            </div>

            {(profile.role === 'ngo' || effectiveRoles.includes('ngo')) && (
              <div>
                <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
                  NGO Registration / Trust ID
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={ngoRegistrationId}
                  onChange={(e) => setNgoRegistrationId(e.target.value)}
                  className={inputCls}
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#1F1D1A] mb-1.5">
              Full Pickup / Dispatch Address *
            </label>
            <input
              type="text"
              required
              maxLength={240}
              value={fullAddress}
              onChange={(e) => setFullAddress(e.target.value)}
              className={inputCls}
            />
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2.5 bg-gradient-to-r from-[#EB8B3E] to-[#F65D5D] text-white text-sm font-semibold rounded-xl shadow-sm hover:opacity-95 transition-opacity cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </div>
        </form>
      </div>

      {/* Current Role Login Security Card */}
      <div className="glass-card rounded-3xl p-6 sm:p-8 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/70">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-xl bg-[#FBEAD9] border border-white/80 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5 text-[#EB8B3E]" />
            </span>
            <div>
              <h2 className="font-display text-lg font-bold text-[#1F1D1A]">
                {getRoleDisplayLabel(profile.role)} Login Credentials
              </h2>
              <p className="text-xs text-[#5D554A] mt-0.5">
                Manage the username and password for this {getRoleDisplayLabel(profile.role)} workspace.
              </p>
            </div>
          </div>

          {effectiveRoles.length > 1 && onOpenRoleSwitch && (
            <button
              type="button"
              onClick={onOpenRoleSwitch}
              className="px-4 py-2 bg-white/80 hover:bg-white border border-white text-xs font-semibold text-[#1F1D1A] rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Repeat className="w-3.5 h-3.5 text-[#EB8B3E]" />
              Switch Role Page
            </button>
          )}
        </div>

        <div className="bg-white/60 border border-white/85 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-[#1F1D1A]">
              {getRoleDisplayLabel(profile.role)}
            </div>
            <div className="text-xs text-[#5D554A] truncate">
              Username:{' '}
              <span className="font-semibold text-[#1F1D1A]">
                {getRoleUsername(roleCredentials, profile.role) || profile.username || profile.displayName}
              </span>
            </div>
          </div>
          <span
            className={`text-[11px] font-semibold flex items-center gap-1 shrink-0 ${
              getRoleHash(roleCredentials, profile.role) ? 'text-emerald-700' : 'text-[#B85B14]'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {getRoleHash(roleCredentials, profile.role) ? 'Password Set' : 'Not Set'}
          </span>
        </div>

        {roleError && (
          <div className="bg-red-50/90 border border-red-200 text-red-900 rounded-xl px-4 py-3 text-xs font-medium">
            {roleError}
          </div>
        )}

        {roleSuccess && (
          <div className="bg-emerald-50/90 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-3 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{roleSuccess}</span>
          </div>
        )}

        {/* Update Current Role Password */}
        <form onSubmit={handleUpdateCurrentRolePassword} autoComplete="on" className="bg-white/50 border border-white/80 rounded-2xl p-4 space-y-3">
          <h3 className="font-display text-sm font-bold text-[#1F1D1A]">
            Update {getRoleDisplayLabel(profile.role)} Login Credentials
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              autoComplete="username"
              required
              maxLength={60}
              value={updateUsername}
              onChange={(e) => setUpdateUsername(e.target.value)}
              placeholder="Role Username"
              className={inputCls}
            />
            <div className="relative">
              <input
                type={showUpdatePwd ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={4}
                maxLength={80}
                value={updatePassword}
                onChange={(e) => setUpdatePassword(e.target.value)}
                placeholder="New Role Password"
                className={`${inputCls} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowUpdatePwd((p) => !p)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6E6659] cursor-pointer"
              >
                {showUpdatePwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={roleBusy}
              className="px-4 py-2 bg-[#1F1D1A] hover:bg-[#34302B] text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-60"
            >
              Save {getRoleDisplayLabel(profile.role)} Password
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
