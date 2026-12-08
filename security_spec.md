# FoodBridge Security Specification

## 1. Data Invariants
1. **Role & Privilege Integrity**: Users cannot self-assign `role: 'admin'` or `verificationStatus: 'verified'` during registration or profile updates. Only verified Admins (bootstrapped runtime email with `email_verified == true` or `/admins/{uid}`) may verify NGOs, suspend users, or promote admins.
2. **PII Isolation**: User email, phone number, and street address are isolated in `/users/{userId}/private/contact` (readable only by owner or Admin). Public `/donations` never expose raw phone numbers or emails.
3. **Post-Approval Contact Sharing**: On `/foodRequests/{requestId}`, `donorContactPhone` and `donorContactName` MUST be empty (`""`) upon creation by the NGO and can ONLY be populated by the owning Donor when transitioning `status` from `'pending'` to `'accepted'`.
4. **Parent Existence & Ownership**: A `FoodRequest` or `DonationReport` cannot be created for a non-existent `donationId`. `donorId` and `ngoId` are immutable after creation.
5. **Terminal State Locking**: Once a `FoodDonation` reaches `'completed'` or `'removed'`, or a `FoodRequest` reaches `'rejected'`, `'completed'`, or `'cancelled'`, non-admins cannot mutate it.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads
1. **Self-Admin Registration**: `POST /users/{uid}` with `role: 'admin'` -> `PERMISSION_DENIED`.
2. **Self-NGO Verification**: `PATCH /users/{uid}` changing `verificationStatus: 'verified'` -> `PERMISSION_DENIED`.
3. **PII Harvesting**: `GET /users/{otherUid}/private/contact` by non-owner non-admin -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: `POST /donations/{id}` with extra ghost field `isFeatured: true` -> `PERMISSION_DENIED`.
5. **Identity Spoofing on Donation**: `POST /donations/{id}` with `donorId: 'other_uid'` -> `PERMISSION_DENIED`.
6. **Unauthenticated / Unverified Write**: `POST /donations/{id}` with `email_verified: false` -> `PERMISSION_DENIED`.
7. **ID Poisoning**: `POST /donations/invalid$$$id_over_128_chars` -> `PERMISSION_DENIED`.
8. **Pre-Approval Contact Injection**: NGO creating `/foodRequests/{id}` with `status: 'accepted'` or non-empty `donorContactPhone` -> `PERMISSION_DENIED`.
9. **State Shortcutting**: NGO attempting `PATCH /foodRequests/{id}` to `status: 'accepted'` -> `PERMISSION_DENIED`.
10. **Terminal State Mutation**: Donor attempting `PATCH /foodRequests/{id}` after `status == 'completed'` -> `PERMISSION_DENIED`.
11. **Timestamp Forgery**: `POST /donations/{id}` with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: Non-admin querying `/foodRequests` without `donorId == uid` or `ngoId == uid` -> `PERMISSION_DENIED`.
