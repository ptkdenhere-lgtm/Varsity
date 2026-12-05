export type UniversityCode = 'UZ' | 'NUST' | 'MSU' | 'HIT' | 'CUT' | 'AU' | 'BUSE' | 'GZU';

export type RoomType = 'single' | 'twin' | 'shared3' | 'shared4';
export type PreferredRoomType = 'any' | RoomType;
export type GenderPolicy = 'female' | 'male' | 'mixed';
export type UserGender = 'female' | 'male' | 'other';
export type AccountRole = 'student' | 'landlord';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';
export type PaymentMethod = 'ecocash' | 'innbucks' | 'card' | 'bank';
export type BookingStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled';
export type CheckInStatus = 'pending_checkin' | 'active' | 'moved_out';
export type InteractionAction = 'view' | 'save' | 'book' | 'reject';
export type MessageKind = 'announcement' | 'chat';

export type ServiceKey =
  | 'wifi'
  | 'solar'
  | 'borehole'
  | 'security'
  | 'furnished'
  | 'kitchen'
  | 'laundry'
  | 'study';

export type NavTab = 'matches' | 'map' | 'bookings' | 'landlord' | 'admin';

export interface UniversityInfo {
  code: UniversityCode;
  name: string;
  city: string;
  lat: number;
  lng: number;
  popularSuburbs: string[];
}

export interface StudentPreferences {
  university: UniversityCode;
  budgetUsd: number;
  maxDistanceKm: number;
  gender: UserGender;
  preferredRoomType: PreferredRoomType;
  wantedServices: ServiceKey[];
}

export interface UserProfile extends StudentPreferences {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  nationalId: string;
  accountRole: AccountRole;
  landlordVerified: boolean;
  registered: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Listing {
  id: string;
  ownerId: string;
  landlordName: string;
  landlordPhone: string;
  landlordVerified: boolean;
  approvalStatus: ApprovalStatus;
  title: string;
  description: string;
  university: UniversityCode;
  suburb: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number;
  pricePerHeadUsd: number;
  depositUsd: number;
  roomType: RoomType;
  sharingCapacity: number;
  totalBeds: number;
  availableBeds: number;
  genderPolicy: GenderPolicy;
  services: ServiceKey[];
  nearbyPlaces: string[];
  photos: string[];
  houseRules: string;
  isStarterCatalog: boolean;
  isStarterPreview?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Booking {
  id: string;
  listingId: string;
  listingTitle: string;
  university: UniversityCode;
  suburb: string;
  studentId: string;
  studentName: string;
  studentPhone: string;
  studentNationalId: string;
  studentGender: UserGender;
  landlordId: string;
  monthlyRentUsd: number;
  depositUsd: number;
  paymentMethod: PaymentMethod;
  paymentRef: string;
  moveInDate: string;
  status: BookingStatus;
  roomLabel: string;
  checkInStatus: CheckInStatus;
  notes: string;
  isLocalPreview?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HouseMessage {
  id: string;
  listingId: string;
  senderId: string;
  senderName: string;
  senderRole: 'landlord' | 'student' | 'admin';
  kind: MessageKind;
  text: string;
  createdAt?: unknown;
  createdAtMs?: number;
}

export interface UserInteraction {
  id: string;
  userId: string;
  listingId: string;
  action: InteractionAction;
  weight: number;
  createdAtMs: number;
}

export interface MatchBreakdown {
  listing: Listing;
  score: number;
  contentScore: number;
  collabScore: number;
  feedbackDelta: number;
  alpha: number;
  featureMatches: {
    budgetFit: number;
    distanceFit: number;
    amenityFit: number;
    roomFit: number;
    trustFit: number;
  };
  reasons: string[];
  warnings: string[];
  peerNote: string;
  isSaved: boolean;
  isRejected: boolean;
  isBooked: boolean;
}
