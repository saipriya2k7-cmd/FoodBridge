import { Timestamp } from 'firebase/firestore';

export type UserRole = 'donor' | 'ngo' | 'admin';
export type VerificationStatus = 'not_applicable' | 'pending' | 'verified' | 'rejected';

export type FoodCategory =
  | 'Cooked Meals'
  | 'Bakery & Bread'
  | 'Fresh Produce'
  | 'Dairy & Refrigerated'
  | 'Packaged & Dry Goods'
  | 'Beverages';

export const FOOD_CATEGORIES: FoodCategory[] = [
  'Cooked Meals',
  'Bakery & Bread',
  'Fresh Produce',
  'Dairy & Refrigerated',
  'Packaged & Dry Goods',
  'Beverages',
];

export type QuantityUnit = 'meals' | 'kg' | 'boxes' | 'liters' | 'servings';
export const QUANTITY_UNITS: QuantityUnit[] = ['meals', 'kg', 'boxes', 'liters', 'servings'];

export type StorageCondition =
  | 'Room Temperature'
  | 'Refrigerated (2-4°C)'
  | 'Frozen (-18°C)'
  | 'Keep Hot (>60°C)';

export const STORAGE_CONDITIONS: StorageCondition[] = [
  'Room Temperature',
  'Refrigerated (2-4°C)',
  'Frozen (-18°C)',
  'Keep Hot (>60°C)',
];

export type DonationStatus = 'available' | 'accepted' | 'completed' | 'removed';
export type RequestStatus = 'pending' | 'accepted' | 'rejected' | 'completed' | 'cancelled';

export type ReportReason =
  | 'Expired or Unsafe Food'
  | 'Misleading Quantity'
  | 'Invalid Location'
  | 'Duplicate Listing'
  | 'Other';

export const REPORT_REASONS: ReportReason[] = [
  'Expired or Unsafe Food',
  'Misleading Quantity',
  'Invalid Location',
  'Duplicate Listing',
  'Other',
];

export type NotificationType =
  | 'request'
  | 'approval'
  | 'rejection'
  | 'completed'
  | 'verification'
  | 'system';

export interface UserProfile {
  uid: string;
  displayName: string;
  organizationName: string;
  role: UserRole;
  roles?: UserRole[];
  username?: string;
  photoUrl?: string;
  city: string;
  ngoRegistrationId: string;
  verificationStatus: VerificationStatus;
  isActive: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface UserPrivateContact {
  uid: string;
  email: string;
  phone: string;
  fullAddress: string;
  updatedAt: Timestamp;
}

export interface UserRoleCredentials {
  uid: string;
  donorHash: string;
  ngoHash: string;
  adminHash: string;
  donorUsername: string;
  ngoUsername: string;
  adminUsername: string;
  updatedAt: Timestamp;
}

export interface FoodDonation {
  id: string;
  donorId: string;
  donorName: string;
  donorOrg: string;
  foodName: string;
  description: string;
  category: FoodCategory;
  quantity: number;
  quantityUnit: QuantityUnit;
  estimatedKg: number;
  imageUrl: string;
  locationArea: string;
  city: string;
  preparedAt: string;
  expiresAt: string;
  storageCondition: StorageCondition;
  allergens: string;
  pickupDate: string;
  pickupTimeWindow: string;
  status: DonationStatus;
  acceptedRequestId: string;
  acceptedNgoId: string;
  reportCount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface FoodRequest {
  id: string;
  donationId: string;
  foodName: string;
  donorId: string;
  donorOrg: string;
  ngoId: string;
  ngoName: string;
  ngoOrg: string;
  ngoVerified: boolean;
  requestedQuantity: number;
  quantityUnit: QuantityUnit;
  message: string;
  proposedPickupTime: string;
  pickupLocation: string;
  pickupDate: string;
  pickupTimeWindow: string;
  donorContactPhone: string;
  donorContactName: string;
  ngoContactPhone: string;
  status: RequestStatus;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DonationReport {
  id: string;
  donationId: string;
  foodName: string;
  donorId: string;
  reporterId: string;
  reporterName: string;
  reason: ReportReason;
  details: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AppNotification {
  id: string;
  userId: string;
  senderId: string;
  title: string;
  message: string;
  type: NotificationType;
  relatedId: string;
  isRead: boolean;
  createdAt: Timestamp;
}

export interface AdminInvite {
  id: string;
  email: string;
  invitedByUid: string;
  createdAt: Timestamp;
}

export interface AdminSlot {
  adminUid: string;
  createdAt: Timestamp;
}

export type ContactHashRoleGroup = 'community' | 'admin';

export interface UsedContactHash {
  id: string;
  kind: 'email' | 'address';
  roleGroup: ContactHashRoleGroup;
  ownerUid: string;
  createdAt: Timestamp;
}
