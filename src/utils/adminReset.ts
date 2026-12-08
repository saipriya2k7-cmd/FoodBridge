import { User as FirebaseUser, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  DocumentReference,
  getDoc,
  getDocs,
  limit,
  query,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AdminSlot, UsedContactHash, UserPrivateContact, UserRoleCredentials } from '../types';
import {
  clearAllSavedLoginHints,
  emailToInviteId,
  getAddressHashId,
  getEmailHashId,
  removeSavedLoginHint,
} from './roleAuth';

export async function releaseAdminAccountForUser(
  user: FirebaseUser,
  options?: { signOutAfter?: boolean }
): Promise<void> {
  const cleanEmail = (user.email || '').trim().toLowerCase();
  const inviteId = cleanEmail ? emailToInviteId(cleanEmail) : '';
  const emailHashId = cleanEmail ? await getEmailHashId(cleanEmail) : '';

  const adminRef = doc(db, 'admins', user.uid);
  const slotRef = doc(db, 'appConfig', 'adminSlot');
  const userRef = doc(db, 'users', user.uid);
  const contactRef = doc(db, 'users', user.uid, 'private', 'contact');
  const credsRef = doc(db, 'users', user.uid, 'private', 'roleCredentials');
  const inviteRef = inviteId ? doc(db, 'adminInvites', inviteId) : null;
  const emailHashRef = emailHashId ? doc(db, 'usedContactHashes', emailHashId) : null;

  try {
    const [adminSnap, slotSnap, userSnap, contactSnap, credsSnap, inviteSnap, emailHashSnap] =
      await Promise.all([
        getDoc(adminRef),
        getDoc(slotRef),
        getDoc(userRef),
        getDoc(contactRef),
        getDoc(credsRef),
        inviteRef ? getDoc(inviteRef) : Promise.resolve(null),
        emailHashRef ? getDoc(emailHashRef) : Promise.resolve(null),
      ]);

    const existingAddress = contactSnap.exists()
      ? String((contactSnap.data() as UserPrivateContact).fullAddress || '').trim()
      : '';
    const addrHashId = existingAddress ? await getAddressHashId(existingAddress) : '';
    const addrHashRef = addrHashId ? doc(db, 'usedContactHashes', addrHashId) : null;
    const addrHashSnap = addrHashRef ? await getDoc(addrHashRef) : null;

    const userIsAdmin = adminSnap.exists();
    const batch = writeBatch(db);
    let hasWrites = false;

    if (
      slotSnap.exists() &&
      (userIsAdmin || (slotSnap.data() as AdminSlot).adminUid === user.uid)
    ) {
      batch.delete(slotRef);
      hasWrites = true;
    }

    if (inviteRef && inviteSnap?.exists()) {
      batch.delete(inviteRef);
      hasWrites = true;
    }

    if (
      emailHashRef &&
      emailHashSnap?.exists() &&
      (userIsAdmin || (emailHashSnap.data() as UsedContactHash).ownerUid === user.uid)
    ) {
      batch.delete(emailHashRef);
      hasWrites = true;
    }

    if (
      addrHashRef &&
      addrHashSnap?.exists() &&
      (userIsAdmin || (addrHashSnap.data() as UsedContactHash).ownerUid === user.uid)
    ) {
      batch.delete(addrHashRef);
      hasWrites = true;
    }

    if (contactSnap.exists()) {
      batch.delete(contactRef);
      hasWrites = true;
    }

    if (credsSnap.exists()) {
      const creds = credsSnap.data() as UserRoleCredentials;
      if (creds.adminUsername) {
        removeSavedLoginHint(`admin:${creds.adminUsername.trim().toLowerCase()}`);
      }
      batch.delete(credsRef);
      hasWrites = true;
    }

    if (userSnap.exists() && (userIsAdmin || userSnap.data()?.role === 'admin')) {
      batch.delete(userRef);
      hasWrites = true;
    }

    if (adminSnap.exists()) {
      batch.delete(adminRef);
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }

    if (options?.signOutAfter) {
      await signOut(auth);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${user.uid}`);
  }
}

export async function resetAllAccountsForAdmin(adminUid: string): Promise<void> {
  try {
    const [usersSnap, hashesSnap, invitesSnap, adminsSnap, slotSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), limit(200))),
      getDocs(query(collection(db, 'usedContactHashes'), limit(400))),
      getDocs(query(collection(db, 'adminInvites'), limit(200))),
      getDocs(query(collection(db, 'admins'), limit(100))),
      getDoc(doc(db, 'appConfig', 'adminSlot')),
    ]);

    const firstRefs: DocumentReference[] = [];
    usersSnap.docs.forEach((uDoc) => {
      firstRefs.push(doc(db, 'users', uDoc.id, 'private', 'contact'));
      firstRefs.push(doc(db, 'users', uDoc.id, 'private', 'roleCredentials'));
      firstRefs.push(uDoc.ref);
    });
    hashesSnap.docs.forEach((hDoc) => firstRefs.push(hDoc.ref));
    invitesSnap.docs.forEach((iDoc) => firstRefs.push(iDoc.ref));

    const finalRefs: DocumentReference[] = [];
    if (slotSnap.exists()) {
      finalRefs.push(doc(db, 'appConfig', 'adminSlot'));
    }
    adminsSnap.docs.forEach((aDoc) => {
      if (aDoc.id !== adminUid) {
        finalRefs.push(aDoc.ref);
      }
    });
    // Delete the active admin's record very last so isAdmin() holds across earlier chunks
    if (adminsSnap.docs.some((d) => d.id === adminUid)) {
      finalRefs.push(doc(db, 'admins', adminUid));
    }

    const allRefs = [...firstRefs, ...finalRefs];
    const chunkSize = 350;
    for (let i = 0; i < allRefs.length; i += chunkSize) {
      const chunk = allRefs.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      chunk.forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    clearAllSavedLoginHints();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'users');
  }
}

export async function deleteSingleUserAccount(targetUid: string): Promise<void> {
  try {
    const userRef = doc(db, 'users', targetUid);
    const contactRef = doc(db, 'users', targetUid, 'private', 'contact');
    const credsRef = doc(db, 'users', targetUid, 'private', 'roleCredentials');
    const adminRef = doc(db, 'admins', targetUid);
    const slotRef = doc(db, 'appConfig', 'adminSlot');

    const [userSnap, contactSnap, credsSnap, adminSnap, slotSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(contactRef),
      getDoc(credsRef),
      getDoc(adminRef),
      getDoc(slotRef),
    ]);

    const email = contactSnap.exists()
      ? String((contactSnap.data() as UserPrivateContact).email || '').trim()
      : '';
    const fullAddress = contactSnap.exists()
      ? String((contactSnap.data() as UserPrivateContact).fullAddress || '').trim()
      : '';

    const inviteId = email ? emailToInviteId(email) : '';
    const [emailHashId, addrHashId] = await Promise.all([
      email ? getEmailHashId(email) : Promise.resolve(''),
      fullAddress ? getAddressHashId(fullAddress) : Promise.resolve(''),
    ]);

    const [inviteSnap, emailHashSnap, addrHashSnap] = await Promise.all([
      inviteId ? getDoc(doc(db, 'adminInvites', inviteId)) : Promise.resolve(null),
      emailHashId ? getDoc(doc(db, 'usedContactHashes', emailHashId)) : Promise.resolve(null),
      addrHashId ? getDoc(doc(db, 'usedContactHashes', addrHashId)) : Promise.resolve(null),
    ]);

    const batch = writeBatch(db);
    let hasWrites = false;

    if (slotSnap.exists() && (slotSnap.data() as AdminSlot).adminUid === targetUid) {
      batch.delete(slotRef);
      hasWrites = true;
    }
    if (inviteId && inviteSnap?.exists()) {
      batch.delete(doc(db, 'adminInvites', inviteId));
      hasWrites = true;
    }
    if (emailHashId && emailHashSnap?.exists()) {
      batch.delete(doc(db, 'usedContactHashes', emailHashId));
      hasWrites = true;
    }
    if (addrHashId && addrHashSnap?.exists()) {
      batch.delete(doc(db, 'usedContactHashes', addrHashId));
      hasWrites = true;
    }
    if (contactSnap.exists()) {
      batch.delete(contactRef);
      hasWrites = true;
    }
    if (credsSnap.exists()) {
      batch.delete(credsRef);
      hasWrites = true;
    }
    if (userSnap.exists()) {
      batch.delete(userRef);
      hasWrites = true;
    }
    if (adminSnap.exists()) {
      batch.delete(adminRef);
      hasWrites = true;
    }

    if (hasWrites) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${targetUid}`);
  }
}
