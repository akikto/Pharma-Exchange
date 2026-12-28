export interface User {
  id: string;
  email?: string | null;
  phone?: string | null;
  firstName: string;
  lastName: string;
  role: 'USER' | 'ADMIN';
  language?: string;
  theme?: string;
  notificationPrefs?: {
    buyRequests?: boolean;
    orders?: boolean;
    chat?: boolean;
    promotions?: boolean;
  };
  authProvider?: string;
  hasPassword?: boolean;
  pharmacy?: {
    id: string;
    name: string;
    country?: string | null;
    currency?: string | null;
    verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
    rating: number;
    _count?: { listings: number };
  } | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: Pagination;
}

export interface Medicine {
  id: string;
  name: string;
  genericName?: string;
  brandName?: string;
  company: string;
  dosageForm: string;
  strength?: string;
  packSize: string;
  category: string;
  composition?: string;
  imageUrl?: string;
  isActive?: boolean;
  scheduleClass?: string | null;
  indications?: string | null;
  dosageInstructions?: string | null;
  sideEffects?: string | null;
}

export interface Pharmacy {
  id: string;
  name: string;
  city: string;
  district?: string;
  country?: string | null;
  /** Listing prices of this pharmacy are in this currency. */
  currency?: string | null;
  rating: number;
  ratingCount?: number;
  verificationStatus: string;
  userId?: string;
  logoUrl?: string;
  latitude?: number;
  longitude?: number;
  user?: { id: string; phone?: string | null };
}

export interface PharmacyProfile extends Pharmacy {
  address: string;
  postalCode?: string | null;
  description?: string | null;
  licenseNumber: string;
  dealsCompleted: number;
  owner?: { id: string; name: string; phone?: string | null } | null;
  createdAt: string;
}

export type DocumentType = 'PHARMACY_LICENSE' | 'GST_CERTIFICATE' | 'PAN_CARD' | 'OTHER';

/** The signed-in user's own pharmacy, including private verification details. */
export interface MyPharmacy extends Pharmacy {
  address: string;
  postalCode?: string | null;
  description?: string | null;
  licenseNumber: string;
  verificationStatus: 'PENDING' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED';
  rejectionReason?: string | null;
  documents: { id: string; type: DocumentType; fileUrl: string; fileName: string }[];
}

export interface Listing {
  id: string;
  batchNumber: string;
  mfgDate: string;
  expiryDate: string;
  sellingPrice: string | number;
  /** Sent only to the seller who owns the listing. */
  purchasePrice?: string | number;
  discountPercent: number;
  finalPrice: string | number;
  availableQty: number;
  moq: number;
  unit: string;
  lowStockThreshold?: number | null;
  status: string;
  imageUrl?: string;
  deliveryMode?: ItemDeliveryMode;
  estimatedDeliveryDays?: number | null;
  medicine: Medicine;
  pharmacy: Pharmacy;
  distanceKm?: number | null;
}

export type ItemDeliveryMode = 'BUYER_PICKUP' | 'SELLER_DELIVERS';

export interface CartItem {
  id: string;
  quantity: number;
  listing: Listing;
}

export interface BuyRequest {
  id: string;
  requestNumber: string;
  status: string;
  totalAmount: string | number;
  currency?: string | null;
  note?: string;
  sellerNote?: string;
  createdAt: string;
  expiresAt?: string | null;
  items: { id: string; quantity: number; unitPrice: string; subtotal: string; listing: Listing }[];
  buyer?: { id: string; firstName: string; lastName: string };
  seller?: Pharmacy;
  order?: { id: string; orderNumber: string; status: string };
}

export interface Order {
  id: string;
  orderNumber: string;
  status: string;
  paymentStatus: string;
  paymentMethod?: 'COD' | 'RAZORPAY' | null;
  totalAmount: string | number;
  currency?: string | null;
  createdAt: string;
  items: { id: string; listingId?: string; medicineName: string; quantity: number; unitPrice: string; subtotal: string; listing?: Pick<Listing, 'estimatedDeliveryDays' | 'deliveryMode'> }[];
  seller?: Pharmacy;
  buyer?: { id: string; firstName: string; lastName: string; email?: string; phone?: string };
  statusHistory?: { status: string; note?: string; createdAt: string }[];
}

export interface Conversation {
  id: string;
  orderId?: string | null;
  buyRequestId?: string | null;
  listingId?: string | null;
  updatedAt: string;
  members: { user: { id: string; firstName: string; lastName: string } }[];
  messages: Message[];
}

export interface Message {
  id: string;
  content: string;
  type: 'TEXT' | 'IMAGE' | 'VOICE' | 'SYSTEM';
  mediaUrl?: string;
  isRead: boolean;
  createdAt: string;
  sender: { id: string; firstName: string; lastName: string };
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  data?: Record<string, string>;
  createdAt: string;
}

export interface SellerAnalytics {
  todaySales: number;
  currency?: string | null;
  orderCount: number;
  pendingBuyRequests: number;
  activeListings: number;
  shortExpiryAlert: number;
  rating: number;
  recentOrders: { id: string; orderNumber: string; status: string; totalAmount: string; currency?: string | null; createdAt: string }[];
}

export type AppMode = 'buyer' | 'seller';
