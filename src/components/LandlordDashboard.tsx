import React, {useMemo, useState} from 'react';
import {
  addDoc,
  collection,
  doc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {Building2, ImagePlus, MessageSquare, Plus, Trash2, Users} from 'lucide-react';
import {
  haversineKm,
  ROOM_TYPE_LABELS,
  SERVICES_META,
  STARTER_PHOTO_PRESETS,
  UNIVERSITIES,
  UNIVERSITY_MAP,
} from '../data/zimbabweData';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {
  Booking,
  CheckInStatus,
  GenderPolicy,
  Listing,
  RoomType,
  ServiceKey,
  UniversityCode,
  UserProfile,
} from '../types';
import {LocationPinPicker} from './CampusMap';
import {HouseChatPanel} from './HouseChatPanel';
import {SafeImage} from './SafeImage';

interface LandlordDashboardProps {
  userId: string | null;
  profile: UserProfile | null;
  myListings: Listing[];
  incomingBookings: Booking[];
  onRequireAuth: (reason: string) => void;
  onRefreshListings: () => void;
}

const VALID_PHOTO_REGEX = /^(\/src\/assets\/images\/[a-zA-Z0-9_\-.]+|https:\/\/.{6,490})$/;

export const LandlordDashboard: React.FC<LandlordDashboardProps> = ({
  userId,
  profile,
  myListings,
  incomingBookings,
  onRequireAuth,
  onRefreshListings,
}) => {
  const [subTab, setSubTab] = useState<'tenants' | 'listings' | 'create' | 'chat'>('tenants');
  const [selectedChatListingId, setSelectedChatListingId] = useState<string>('');
  const [feedback, setFeedback] = useState<{type: 'ok' | 'err'; text: string} | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Room label drafts per booking
  const [roomDrafts, setRoomDrafts] = useState<Record<string, string>>({});

  // New listing form state
  const [title, setTitle] = useState('');
  const [university, setUniversity] = useState<UniversityCode>(profile?.university ?? 'UZ');
  const [suburb, setSuburb] = useState('');
  const [address, setAddress] = useState('');
  const [lat, setLat] = useState(UNIVERSITY_MAP[profile?.university ?? 'UZ'].lat + 0.0045);
  const [lng, setLng] = useState(UNIVERSITY_MAP[profile?.university ?? 'UZ'].lng + 0.004);
  const [distanceKm, setDistanceKm] = useState(0.65);
  const [pricePerHeadUsd, setPricePerHeadUsd] = useState(95);
  const [depositUsd, setDepositUsd] = useState(95);
  const [roomType, setRoomType] = useState<RoomType>('twin');
  const [totalBeds, setTotalBeds] = useState(10);
  const [availableBeds, setAvailableBeds] = useState(4);
  const [genderPolicy, setGenderPolicy] = useState<GenderPolicy>('mixed');
  const [services, setServices] = useState<ServiceKey[]>([
    'wifi',
    'solar',
    'borehole',
    'security',
    'furnished',
    'kitchen',
  ]);
  const [nearbyInput, setNearbyInput] = useState('Campus Main Gate (650m), Local Shops (400m)');
  const [description, setDescription] = useState('');
  const [houseRules, setHouseRules] = useState(
    'Quiet study hours after 22:00. Visitors sign in at the gate.',
  );
  const [photos, setPhotos] = useState<string[]>(
    STARTER_PHOTO_PRESETS.slice(0, 4).map((p) => p.url),
  );
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [creating, setCreating] = useState(false);

  const activeChatListing = useMemo(() => {
    if (selectedChatListingId) {
      return myListings.find((l) => l.id === selectedChatListingId) ?? myListings[0] ?? null;
    }
    return myListings[0] ?? null;
  }, [myListings, selectedChatListingId]);

  if (!userId || !profile?.registered) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-8 sm:p-12 text-center max-w-2xl mx-auto">
        <Building2 className="w-10 h-10 text-[#0F5132] mx-auto mb-3" />
        <h2 className="text-2xl font-bold text-slate-900">Landlord &amp; Tenant Console</h2>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Sign in and complete your National ID registration to publish verified student houses
          (4–8 photos), manage deposit bookings, assign room labels, and broadcast updates to your
          tenants.
        </p>
        <button
          type="button"
          onClick={() =>
            onRequireAuth('Sign in and register with your National ID to access the Landlord console.')
          }
          className="mt-6 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors"
        >
          Sign In to Landlord Portal
        </button>
      </section>
    );
  }

  const handleUniversityChange = (next: UniversityCode) => {
    setUniversity(next);
    const u = UNIVERSITY_MAP[next];
    const nextLat = Number((u.lat + 0.0045).toFixed(5));
    const nextLng = Number((u.lng + 0.004).toFixed(5));
    setLat(nextLat);
    setLng(nextLng);
    setDistanceKm(haversineKm(nextLat, nextLng, u.lat, u.lng));
  };

  const toggleService = (key: ServiceKey) => {
    setServices((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key].slice(0, 8),
    );
  };

  const togglePresetPhoto = (url: string) => {
    setPhotos((prev) => {
      if (prev.includes(url)) {
        return prev.filter((p) => p !== url);
      }
      if (prev.length >= 8) return prev;
      return [...prev, url];
    });
  };

  const addCustomPhoto = () => {
    const clean = customPhotoUrl.trim();
    if (!VALID_PHOTO_REGEX.test(clean)) {
      setFeedback({type: 'err', text: 'Photo URL must start with https:// and be under 500 characters.'});
      return;
    }
    if (photos.length >= 8) {
      setFeedback({type: 'err', text: 'Maximum 8 photos allowed per listing.'});
      return;
    }
    if (!photos.includes(clean)) {
      setPhotos((prev) => [...prev, clean]);
    }
    setCustomPhotoUrl('');
    setFeedback(null);
  };

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (photos.length < 4 || photos.length > 8) {
      setFeedback({
        type: 'err',
        text: `Landlords must attach between 4 and 8 photos (currently ${photos.length}).`,
      });
      return;
    }
    if (title.trim().length < 4 || description.trim().length < 12) {
      setFeedback({
        type: 'err',
        text: 'Provide a descriptive title (min 4 chars) and property description (min 12 chars).',
      });
      return;
    }
    if (availableBeds > totalBeds) {
      setFeedback({type: 'err', text: 'Available beds cannot exceed total beds.'});
      return;
    }

    setCreating(true);
    try {
      const nearbyPlaces = nearbyInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);

      await addDoc(collection(db, 'listings'), {
        ownerId: userId,
        landlordName: profile.displayName.slice(0, 80),
        landlordPhone: profile.phone.slice(0, 24),
        landlordVerified: Boolean(profile.landlordVerified),
        approvalStatus: 'pending',
        title: title.trim().slice(0, 100),
        description: description.trim().slice(0, 1000),
        university,
        suburb: suburb.trim().slice(0, 60),
        address: address.trim().slice(0, 160),
        lat,
        lng,
        distanceKm: Math.max(0.05, Math.min(25, Number(distanceKm))),
        pricePerHeadUsd: Math.max(20, Math.min(800, Number(pricePerHeadUsd))),
        depositUsd: Math.max(0, Math.min(1200, Number(depositUsd))),
        roomType,
        sharingCapacity: ROOM_TYPE_LABELS[roomType].capacity,
        totalBeds: Math.max(1, Math.min(200, Number(totalBeds))),
        availableBeds: Math.max(0, Math.min(Number(totalBeds), Number(availableBeds))),
        genderPolicy,
        services: services.slice(0, 8),
        nearbyPlaces: nearbyPlaces.length > 0 ? nearbyPlaces : [`${university} Campus Gate`],
        photos: photos.slice(0, 8),
        houseRules: houseRules.trim().slice(0, 500),
        isStarterCatalog: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setTitle('');
      setSuburb('');
      setAddress('');
      setDescription('');
      setFeedback({
        type: 'ok',
        text: 'Listing submitted for admin verification. Once approved, students will see it in ML matches.',
      });
      setSubTab('listings');
      onRefreshListings();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'listings');
      } catch (wrapped) {
        setFeedback({
          type: 'err',
          text: wrapped instanceof Error ? wrapped.message : 'Failed to create listing.',
        });
      }
    } finally {
      setCreating(false);
    }
  };

  const handleAdjustBeds = async (listing: Listing, delta: number) => {
    const next = Math.max(0, Math.min(listing.totalBeds, listing.availableBeds + delta));
    if (next === listing.availableBeds) return;
    setBusyId(listing.id);
    try {
      await updateDoc(doc(db, 'listings', listing.id), {
        availableBeds: next,
        updatedAt: serverTimestamp(),
      });
      onRefreshListings();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
      } catch (wrapped) {
        setFeedback({type: 'err', text: wrapped instanceof Error ? wrapped.message : 'Update failed.'});
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleBookingDecision = async (booking: Booking, nextStatus: 'confirmed' | 'declined') => {
    setBusyId(booking.id);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      const bookingRef = doc(db, 'bookings', booking.id);
      const memberRef = doc(db, 'houseMembers', `${booking.listingId}_${booking.studentId}`);
      const listing = myListings.find((l) => l.id === booking.listingId);

      batch.update(bookingRef, {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      if (nextStatus === 'confirmed') {
        // Atomically decrement availableBeds when moving from pending -> confirmed
        if (listing && booking.status === 'pending' && listing.availableBeds > 0) {
          batch.update(doc(db, 'listings', booking.listingId), {
            availableBeds: increment(-1),
            updatedAt: serverTimestamp(),
          });
        }
        // Grant/activate same-house resident chat membership
        batch.set(
          memberRef,
          {
            listingId: booking.listingId,
            userId: booking.studentId,
            landlordId: booking.landlordId,
            bookingId: booking.id,
            displayName: booking.studentName,
            roomLabel: booking.roomLabel || 'Unassigned',
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          {merge: true},
        );
      } else if (nextStatus === 'declined') {
        if (listing && booking.status === 'confirmed' && listing.availableBeds < listing.totalBeds) {
          batch.update(doc(db, 'listings', booking.listingId), {
            availableBeds: increment(1),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();
      setFeedback({
        type: 'ok',
        text:
          nextStatus === 'confirmed'
            ? `Confirmed ${booking.studentName}'s deposit, synced bed inventory, and enabled house chat.`
            : `Declined ${booking.studentName}'s request.`,
      });
      onRefreshListings();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
      } catch (wrapped) {
        setFeedback({type: 'err', text: wrapped instanceof Error ? wrapped.message : 'Decision failed.'});
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveRoomAndStatus = async (booking: Booking, checkInStatus: CheckInStatus) => {
    const label = (roomDrafts[booking.id] ?? booking.roomLabel ?? '').trim().slice(0, 32);
    setBusyId(booking.id);
    setFeedback(null);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'bookings', booking.id), {
        roomLabel: label,
        checkInStatus,
        updatedAt: serverTimestamp(),
      });
      if (booking.status === 'confirmed') {
        batch.update(doc(db, 'houseMembers', `${booking.listingId}_${booking.studentId}`), {
          roomLabel: label || 'Unassigned',
          active: checkInStatus !== 'moved_out',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFeedback({type: 'ok', text: `Updated room assignment for ${booking.studentName}.`});
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
      } catch (wrapped) {
        setFeedback({type: 'err', text: wrapped instanceof Error ? wrapped.message : 'Could not update tenant.'});
      }
    } finally {
      setBusyId(null);
    }
  };

  const confirmedCount = incomingBookings.filter((b) => b.status === 'confirmed').length;
  const pendingCount = incomingBookings.filter((b) => b.status === 'pending').length;
  const openBedsTotal = myListings.reduce((sum, l) => sum + l.availableBeds, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Landlord Dashboard</h2>
          <p className="text-sm text-slate-600 mt-1">
            {profile.displayName} ·{' '}
            <span className={profile.landlordVerified ? 'text-[#0F5132] font-medium' : 'text-amber-700'}>
              {profile.landlordVerified ? 'Verified Host' : 'Verification Pending'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('tenants')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'tenants' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Tenants ({incomingBookings.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('listings')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'listings' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            Properties ({myListings.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'chat' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            House Updates &amp; Chat
          </button>
          <button
            type="button"
            onClick={() => setSubTab('create')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
              subTab === 'create'
                ? 'bg-[#0F5132] text-white'
                : 'text-[#0F5132] hover:bg-emerald-50'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Add Property
          </button>
        </div>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Listed Properties</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {myListings.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Open Beds</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {openBedsTotal}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Pending Deposits</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {pendingCount}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Confirmed Tenants</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0F5132]">
            {confirmedCount}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Tenants & Bookings Console */}
      {subTab === 'tenants' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {incomingBookings.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">No tenant reservations yet</p>
              <p className="text-xs text-slate-500">
                Publish a property with 4–8 photos to start receiving verified student deposit
                requests.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 font-semibold">
                    <th className="py-3 px-4">Student &amp; National ID</th>
                    <th className="py-3 px-4">House</th>
                    <th className="py-3 px-4">Deposit &amp; Ref</th>
                    <th className="py-3 px-4">Room Assignment</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {incomingBookings.map((b) => {
                    const isBusy = busyId === b.id;
                    const draft = roomDrafts[b.id] ?? b.roomLabel ?? '';
                    return (
                      <tr key={b.id} className="hover:bg-slate-50/60">
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">{b.studentName}</div>
                          <div className="text-slate-500 font-mono tabular-nums mt-0.5">
                            {b.studentNationalId} · {b.studentPhone}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-900">{b.listingTitle}</div>
                          <div className="text-slate-500 mt-0.5">
                            Move-in: <span className="font-mono">{b.moveInDate}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-mono tabular-nums">
                          <div className="text-slate-900 font-semibold">${b.depositUsd} USD</div>
                          <div className="text-slate-500 uppercase">
                            {b.paymentMethod} · {b.paymentRef}
                          </div>
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="text"
                              maxLength={32}
                              value={draft}
                              onChange={(e) =>
                                setRoomDrafts((prev) => ({...prev, [b.id]: e.target.value}))
                              }
                              placeholder="e.g. Room 2B"
                              className="w-24 px-2 py-1 text-xs border border-slate-200 rounded-md bg-white"
                            />
                            <select
                              value={b.checkInStatus}
                              disabled={isBusy || b.status !== 'confirmed'}
                              onChange={(e) =>
                                void handleSaveRoomAndStatus(b, e.target.value as CheckInStatus)
                              }
                              className="px-2 py-1 text-xs border border-slate-200 rounded-md bg-white disabled:opacity-50"
                            >
                              <option value="pending_checkin">Pending check-in</option>
                              <option value="active">Active resident</option>
                              <option value="moved_out">Moved out</option>
                            </select>
                            {b.status === 'confirmed' && draft !== b.roomLabel && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSaveRoomAndStatus(b, b.checkInStatus)}
                                className="px-2 py-1 text-[11px] font-medium bg-slate-900 text-white rounded-md"
                              >
                                Save
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 capitalize font-medium">
                          <span
                            className={
                              b.status === 'confirmed'
                                ? 'text-[#0F5132]'
                                : b.status === 'pending'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }
                          >
                            {b.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap space-x-2">
                          {b.status === 'pending' ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleBookingDecision(b, 'confirmed')}
                                className="px-2.5 py-1 text-xs font-semibold bg-[#0F5132] text-white rounded-md hover:bg-[#0B3D26] disabled:opacity-50"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleBookingDecision(b, 'declined')}
                                className="px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50 disabled:opacity-50"
                              >
                                Decline
                              </button>
                            </>
                          ) : b.status === 'confirmed' ? (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChatListingId(b.listingId);
                                setSubTab('chat');
                              }}
                              className="text-xs font-medium text-[#0F5132] hover:underline"
                            >
                              Open chat
                            </button>
                          ) : (
                            <span className="text-slate-400">Closed</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Own listings management */}
      {subTab === 'listings' && (
        <div className="space-y-4">
          {myListings.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">You have not listed any houses yet</p>
              <button
                type="button"
                onClick={() => setSubTab('create')}
                className="px-4 py-2 text-xs font-semibold bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26]"
              >
                Create Your First Listing
              </button>
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-5">
              {myListings.map((l) => (
                <div
                  key={l.id}
                  className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                >
                  <div className="aspect-[16/9] bg-slate-100">
                    <SafeImage
                      src={l.photos[0] ?? ''}
                      alt={l.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>
                          {l.university} · {l.suburb} · {l.photos.length} photos
                        </span>
                        <span
                          className={`font-semibold capitalize ${
                            l.approvalStatus === 'approved'
                              ? 'text-[#0F5132]'
                              : l.approvalStatus === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }`}
                        >
                          {l.approvalStatus}
                        </span>
                      </div>
                      <h3 className="mt-1 text-base font-bold text-slate-900">{l.title}</h3>
                      <p className="mt-1 text-xs text-slate-600 font-mono tabular-nums">
                        ${l.pricePerHeadUsd}/head · Deposit ${l.depositUsd} · {l.distanceKm.toFixed(2)} km
                      </p>
                    </div>
                    <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                      <span className="text-xs font-mono tabular-nums text-slate-700">
                        Beds open: <strong>{l.availableBeds}</strong> / {l.totalBeds}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === l.id || l.availableBeds <= 0}
                          onClick={() => void handleAdjustBeds(l, -1)}
                          className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40"
                        >
                          -1 Bed
                        </button>
                        <button
                          type="button"
                          disabled={busyId === l.id || l.availableBeds >= l.totalBeds}
                          onClick={() => void handleAdjustBeds(l, 1)}
                          className="px-2.5 py-1 text-xs font-medium border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-40"
                        >
                          +1 Bed
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChatListingId(l.id);
                            setSubTab('chat');
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-[#0F5132] border border-emerald-200 rounded-md hover:bg-emerald-50"
                        >
                          Chat
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* House Updates & Chat */}
      {subTab === 'chat' && (
        <div className="space-y-4">
          {myListings.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-600">
              Publish a property first to broadcast official House Updates and chat with tenants.
            </div>
          ) : (
            <div className="grid lg:grid-cols-12 gap-5">
              <div className="lg:col-span-4 space-y-2">
                <p className="text-xs font-semibold text-slate-500 px-1">Select House Channel</p>
                {myListings.map((l) => {
                  const active = activeChatListing?.id === l.id;
                  const residentCount = incomingBookings.filter(
                    (b) => b.listingId === l.id && b.status === 'confirmed',
                  ).length;
                  return (
                    <button
                      key={l.id}
                      type="button"
                      onClick={() => setSelectedChatListingId(l.id)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                        active
                          ? 'bg-emerald-50/70 border-[#0F5132] text-slate-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-sm font-bold truncate">{l.title}</div>
                      <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                        {l.university} · {residentCount} active tenants
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="lg:col-span-8">
                {activeChatListing && (
                  <HouseChatPanel
                    listingId={activeChatListing.id}
                    listingTitle={activeChatListing.title}
                    currentUserId={userId}
                    currentUserName={profile.displayName}
                    senderRole="landlord"
                  />
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Listing Form (4-8 Photos Strictly Enforced) */}
      {subTab === 'create' && (
        <form
          onSubmit={(e) => void handleCreateListing(e)}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-6"
        >
          <div>
            <h3 className="text-lg font-bold text-slate-900">Publish Student Accommodation</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Listings require between 4 and 8 photos and undergo admin verification before going live.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Property Title</label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={100}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Msasa Park Scholars Residence"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nearest University
              </label>
              <select
                value={university}
                onChange={(e) => handleUniversityChange(e.target.value as UniversityCode)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {UNIVERSITIES.map((u) => (
                  <option key={u.code} value={u.code}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Suburb</label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={suburb}
                onChange={(e) => setSuburb(e.target.value)}
                placeholder={`e.g. ${UNIVERSITY_MAP[university].popularSuburbs[0]}`}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Street Address</label>
              <input
                type="text"
                required
                minLength={4}
                maxLength={160}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="House number, street, city"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {/* Interactive Pin Picker */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Pin Property Location (auto-calculates distance to {university})
            </label>
            <LocationPinPicker
              university={university}
              lat={lat}
              lng={lng}
              onChange={(nextLat, nextLng, dist) => {
                setLat(nextLat);
                setLng(nextLng);
                setDistanceKm(dist);
              }}
            />
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Rent / Head ($)</label>
              <input
                type="number"
                required
                min={20}
                max={800}
                value={pricePerHeadUsd}
                onChange={(e) => setPricePerHeadUsd(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Deposit ($)</label>
              <input
                type="number"
                required
                min={0}
                max={1200}
                value={depositUsd}
                onChange={(e) => setDepositUsd(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Distance (km)</label>
              <input
                type="number"
                step="0.05"
                min={0.05}
                max={25}
                value={distanceKm}
                onChange={(e) => setDistanceKm(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Room Type</label>
              <select
                value={roomType}
                onChange={(e) => setRoomType(e.target.value as RoomType)}
                className="w-full px-2.5 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="single">Single (1)</option>
                <option value="twin">Twin (2)</option>
                <option value="shared3">Triple (3)</option>
                <option value="shared4">Quad (4)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Total Beds</label>
              <input
                type="number"
                required
                min={1}
                max={200}
                value={totalBeds}
                onChange={(e) => setTotalBeds(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Open Beds</label>
              <input
                type="number"
                required
                min={0}
                max={totalBeds}
                value={availableBeds}
                onChange={(e) => setAvailableBeds(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Gender Policy</label>
              <select
                value={genderPolicy}
                onChange={(e) => setGenderPolicy(e.target.value as GenderPolicy)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="mixed">Mixed (All students)</option>
                <option value="female">Female only</option>
                <option value="male">Male only</option>
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nearby Places (comma separated, up to 6)
              </label>
              <input
                type="text"
                value={nearbyInput}
                onChange={(e) => setNearbyInput(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Included Utilities &amp; Services
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SERVICES_META.map((s) => {
                const active = services.includes(s.key);
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => toggleService(s.key)}
                    className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-[#0F5132] text-white border-[#0F5132]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {s.short}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Strict 4-8 Photo Selector */}
          <div className="pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-900">
                  Property Photos (Minimum 4, Maximum 8 required)
                </label>
                <p className="text-[11px] text-slate-500">
                  Select architectural presets below or paste verified https:// image URLs.
                </p>
              </div>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  photos.length >= 4 && photos.length <= 8 ? 'text-[#0F5132]' : 'text-red-700'
                }`}
              >
                {photos.length} / 8 photos
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
              {STARTER_PHOTO_PRESETS.map((preset) => {
                const selected = photos.includes(preset.url);
                return (
                  <button
                    key={preset.url}
                    type="button"
                    onClick={() => togglePresetPhoto(preset.url)}
                    className={`text-left rounded-lg overflow-hidden border-2 transition-colors ${
                      selected ? 'border-[#0F5132]' : 'border-slate-200 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div className="aspect-[4/3]">
                      <SafeImage src={preset.url} alt={preset.label} className="w-full h-full object-cover" />
                    </div>
                    <div className="px-1.5 py-1 text-[10px] font-medium truncate bg-white text-slate-700">
                      {preset.label}
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex gap-2">
              <input
                type="url"
                value={customPhotoUrl}
                onChange={(e) => setCustomPhotoUrl(e.target.value)}
                placeholder="https://example.com/room-photo.jpg"
                className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={addCustomPhoto}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-100 text-slate-900 rounded-lg hover:bg-slate-200 whitespace-nowrap"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                Add URL
              </button>
            </div>

            {photos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {photos.map((url, idx) => (
                  <div
                    key={`${url}-${idx}`}
                    className="relative w-20 h-14 rounded-md overflow-hidden border border-slate-200"
                  >
                    <SafeImage src={url} alt={`Selected ${idx + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label={`Remove photo ${idx + 1}`}
                      className="absolute top-0.5 right-0.5 p-0.5 bg-slate-900/75 text-white rounded-sm hover:bg-red-700"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={3}
                required
                minLength={12}
                maxLength={1000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe room layout, solar inverter capacity, borehole reliability, transport links..."
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">House Rules</label>
              <textarea
                rows={3}
                maxLength={500}
                value={houseRules}
                onChange={(e) => setHouseRules(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setSubTab('listings')}
              className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating || photos.length < 4 || photos.length > 8}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors disabled:opacity-50"
            >
              {creating ? 'Publishing...' : 'Submit for Verification'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
