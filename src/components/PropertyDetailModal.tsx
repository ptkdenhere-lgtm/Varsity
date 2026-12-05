import React, {useState} from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Lock,
  ShieldCheck,
  ThumbsDown,
  X,
} from 'lucide-react';
import {
  PAYMENT_METHOD_LABELS,
  ROOM_TYPE_LABELS,
  SERVICES_META,
  ZIM_NATIONAL_ID_REGEX,
} from '../data/zimbabweData';
import {MatchBreakdown, PaymentMethod, UserProfile} from '../types';
import {MiniListingMap} from './CampusMap';
import {SafeImage} from './SafeImage';

interface PropertyDetailModalProps {
  match: MatchBreakdown | null;
  onClose: () => void;
  isSignedIn: boolean;
  emailVerified: boolean;
  profile: UserProfile | null;
  onRequireRegistration: (reason: string) => void;
  onToggleSave: (listingId: string) => void;
  onReject: (listingId: string) => void;
  onSubmitBooking: (payload: {
    listingId: string;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    moveInDate: string;
    notes: string;
  }) => Promise<void>;
}

export const PropertyDetailModal: React.FC<PropertyDetailModalProps> = ({
  match,
  onClose,
  isSignedIn,
  emailVerified,
  profile,
  onRequireRegistration,
  onToggleSave,
  onReject,
  onSubmitBooking,
}) => {
  const [photoIdx, setPhotoIdx] = useState(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('ecocash');
  const [paymentRef, setPaymentRef] = useState('');
  const [moveInDate, setMoveInDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [notes, setNotes] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState('');
  const [bookingDone, setBookingDone] = useState(false);

  if (!match) return null;

  const {listing, score, contentScore, collabScore, feedbackDelta, alpha, reasons, warnings, peerNote} =
    match;
  const photos = listing.photos.length > 0 ? listing.photos : [''];
  const currentIdx = Math.min(photoIdx, photos.length - 1);

  const isRegisteredWithNationalId = Boolean(
    isSignedIn &&
      emailVerified &&
      profile?.registered &&
      ZIM_NATIONAL_ID_REGEX.test(profile.nationalId || ''),
  );

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError('');
    if (!isRegisteredWithNationalId) {
      onRequireRegistration(
        'You must be signed in and registered with a valid Zimbabwe National ID before booking a house.',
      );
      return;
    }
    if (paymentRef.trim().length < 3) {
      setBookingError('Enter your deposit transaction reference or wallet number (min 3 characters).');
      return;
    }
    setBookingBusy(true);
    try {
      await onSubmitBooking({
        listingId: listing.id,
        paymentMethod,
        paymentRef: paymentRef.trim(),
        moveInDate,
        notes: notes.trim(),
      });
      setBookingDone(true);
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'Booking submission failed.');
    } finally {
      setBookingBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="property-modal-title"
    >
      <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 shrink-0">
          <div className="min-w-0">
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{listing.university}</span>
              <span aria-hidden="true">·</span>
              <span>{listing.suburb}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{listing.distanceKm.toFixed(2)} km to gate</span>
              {listing.landlordVerified && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1 text-[#0F5132] font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Verified Landlord
                  </span>
                </>
              )}
            </div>
            <h2 id="property-modal-title" className="mt-0.5 text-xl font-bold text-slate-900 truncate">
              {listing.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onToggleSave(listing.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                match.isSaved
                  ? 'bg-[#0F5132] text-white border-[#0F5132]'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              {match.isSaved ? 'Saved' : 'Save'}
            </button>
            <button
              type="button"
              onClick={() => {
                onReject(listing.id);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-600 hover:text-red-700 hover:border-red-200 transition-colors"
            >
              <ThumbsDown className="w-3.5 h-3.5" />
              Not for me
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close property details"
              className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable two-column PDP */}
        <div className="flex-1 overflow-y-auto p-6 grid lg:grid-cols-12 gap-8">
          {/* Left column: gallery + details + ML breakdown + mini-map */}
          <div className="lg:col-span-7 space-y-6">
            {/* Multi-photo carousel (4-8 photos) */}
            <div className="space-y-2.5">
              <div className="relative aspect-[16/10] bg-slate-100 rounded-xl overflow-hidden">
                <SafeImage
                  src={photos[currentIdx]}
                  alt={`${listing.title} photo ${currentIdx + 1}`}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" />
                <div className="absolute bottom-3 right-3 text-xs font-mono tabular-nums text-white bg-black/55 px-2.5 py-1 rounded-md">
                  {currentIdx + 1} / {photos.length}
                </div>
                {photos.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPhotoIdx((i) => (i - 1 + photos.length) % photos.length)}
                      aria-label="Previous photo"
                      className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center shadow-md"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPhotoIdx((i) => (i + 1) % photos.length)}
                      aria-label="Next photo"
                      className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 hover:bg-white text-slate-900 flex items-center justify-center shadow-md"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {photos.map((url, idx) => (
                  <button
                    key={`${url}-${idx}`}
                    type="button"
                    onClick={() => setPhotoIdx(idx)}
                    className={`aspect-[4/3] rounded-lg overflow-hidden border-2 transition-colors ${
                      idx === currentIdx ? 'border-[#0F5132]' : 'border-transparent opacity-75 hover:opacity-100'
                    }`}
                  >
                    <SafeImage src={url} alt={`Thumbnail ${idx + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>

            {/* Description */}
            <div>
              <h3 className="text-base font-bold text-slate-900">About this residence</h3>
              <p className="mt-2 text-sm text-slate-600 leading-relaxed">{listing.description}</p>
              <p className="mt-2 text-xs text-slate-500">
                Address: <span className="text-slate-700 font-medium">{listing.address}</span>
                <span className="mx-2">·</span>
                Landlord: <span className="text-slate-700 font-medium">{listing.landlordName}</span>
                <span className="mx-2">·</span>
                <span className="font-mono">{listing.landlordPhone}</span>
              </p>
            </div>

            {/* ML Explainability Panel */}
            <div className="pt-5 border-t border-slate-200 space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">Match Score Breakdown</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hybrid blend: α = {alpha.toFixed(2)} content / {(1 - alpha).toFixed(2)} collaborative
                  </p>
                </div>
                <span className="text-2xl font-bold font-mono tabular-nums text-[#0F5132]">
                  {score}%
                </span>
              </div>

              <div className="grid sm:grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="flex justify-between mb-1 text-slate-600">
                    <span>Content similarity</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {contentScore}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-[#0F5132]" style={{width: `${contentScore}%`}} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1 text-slate-600">
                    <span>Peer cohort (collab)</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {collabScore}%
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-slate-700" style={{width: `${collabScore}%`}} />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between mb-1 text-slate-600">
                    <span>Feedback adjustment</span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {feedbackDelta >= 0 ? `+${feedbackDelta}` : feedbackDelta} pts
                    </span>
                  </div>
                  <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${feedbackDelta >= 0 ? 'bg-emerald-600' : 'bg-amber-600'}`}
                      style={{width: `${Math.min(100, Math.abs(feedbackDelta) * 4)}%`}}
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-sm text-slate-700">
                {reasons.map((r) => (
                  <div key={r} className="flex items-start gap-2">
                    <Check className="w-4 h-4 text-[#0F5132] shrink-0 mt-0.5" />
                    <span>{r}</span>
                  </div>
                ))}
                {warnings.map((w) => (
                  <div key={w} className="text-xs text-amber-800 pl-6">
                    Note: {w}
                  </div>
                ))}
                <p className="text-xs text-slate-500 pt-1">{peerNote}</p>
              </div>
            </div>

            {/* Services & Nearby */}
            <div className="pt-5 border-t border-slate-200 grid sm:grid-cols-2 gap-6">
              <div>
                <h3 className="text-sm font-bold text-slate-900 mb-2.5">Included Utilities &amp; Services</h3>
                <ul className="space-y-1.5 text-sm text-slate-700">
                  {SERVICES_META.map((s) => {
                    const has = listing.services.includes(s.key);
                    return (
                      <li
                        key={s.key}
                        className={`flex items-center justify-between text-xs py-1 border-b border-slate-100 ${
                          has ? 'text-slate-900' : 'text-slate-400 line-through'
                        }`}
                      >
                        <span>{s.label}</span>
                        <span className="font-mono">{has ? 'Yes' : 'No'}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 mb-2.5">Nearby Places</h3>
                  <ul className="space-y-1.5 text-xs text-slate-600">
                    {listing.nearbyPlaces.map((p) => (
                      <li key={p} className="py-1 border-b border-slate-100">
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
                {listing.houseRules && (
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 mb-1.5">House Rules</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{listing.houseRules}</p>
                  </div>
                )}
              </div>
            </div>

            {/* Proximity mini-map */}
            <div className="pt-5 border-t border-slate-200">
              <MiniListingMap
                university={listing.university}
                lat={listing.lat}
                lng={listing.lng}
                title={listing.title}
                distanceKm={listing.distanceKm}
              />
            </div>
          </div>

          {/* Right column: Contiguous booking & deposit module */}
          <div className="lg:col-span-5">
            <div className="lg:sticky lg:top-0 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-5">
              <div className="flex items-baseline justify-between pb-4 border-b border-slate-200">
                <div>
                  <span className="text-3xl font-bold font-mono tabular-nums text-slate-900">
                    ${listing.pricePerHeadUsd}
                  </span>
                  <span className="text-sm text-slate-500"> / head / month</span>
                </div>
                <div className="text-right text-xs text-slate-600 font-mono tabular-nums">
                  {listing.availableBeds} of {listing.totalBeds} beds open
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-y-2.5 text-xs">
                <dt className="text-slate-500">Refundable Deposit</dt>
                <dd className="text-right font-mono font-semibold text-slate-900 tabular-nums">
                  ${listing.depositUsd} USD
                </dd>
                <dt className="text-slate-500">Room Setup</dt>
                <dd className="text-right font-medium text-slate-900">
                  {ROOM_TYPE_LABELS[listing.roomType].label}
                </dd>
                <dt className="text-slate-500">Gender Policy</dt>
                <dd className="text-right font-medium text-slate-900 capitalize">
                  {listing.genderPolicy}
                </dd>
                <dt className="text-slate-500">Agent Fee</dt>
                <dd className="text-right font-mono font-semibold text-[#0F5132]">$0 (Direct)</dd>
              </dl>

              {bookingDone ? (
                <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-2">
                  <p className="text-sm font-bold text-[#0F5132]">Deposit reservation submitted</p>
                  <p className="text-xs text-emerald-900 leading-relaxed">
                    Your National ID and payment reference have been logged. Open the{' '}
                    <strong>Bookings</strong> tab to track confirmation and access the same-house
                    resident chat.
                  </p>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 w-full py-2 text-xs font-semibold bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26]"
                  >
                    Close
                  </button>
                </div>
              ) : !isRegisteredWithNationalId ? (
                <div className="p-4 rounded-lg bg-white border border-slate-200 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Lock className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Registration required to book
                      </p>
                      <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                        Sign in and complete your profile with your Zimbabwe National ID
                        (XX-XXXXXXX-X-XX) before reserving a bed. Both the app and database rules
                        block unregistered bookings.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onRequireRegistration(
                        'Register your full name, phone, and Zimbabwe National ID to reserve a bed.',
                      )
                    }
                    className="w-full py-2.5 px-4 text-sm font-semibold bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26] transition-colors"
                  >
                    {isSignedIn ? 'Complete National ID Registration' : 'Sign In & Register'}
                  </button>
                </div>
              ) : listing.availableBeds <= 0 ? (
                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  All beds at this house are currently occupied. Save it to track future openings.
                </div>
              ) : (
                <form onSubmit={(e) => void handleBook(e)} className="space-y-3.5 pt-2 border-t border-slate-200">
                  <div className="text-xs text-slate-600">
                    Booking as <strong className="text-slate-900">{profile?.displayName}</strong> · ID{' '}
                    <span className="font-mono text-slate-900">{profile?.nationalId}</span>
                  </div>

                  {bookingError && (
                    <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                      {bookingError}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Preferred Move-In Date
                    </label>
                    <input
                      type="date"
                      required
                      value={moveInDate}
                      onChange={(e) => setMoveInDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Deposit Payment Method (${listing.depositUsd} USD)
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((method) => (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={`px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors ${
                            paymentMethod === method
                              ? 'bg-[#0F5132] text-white border-[#0F5132]'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {PAYMENT_METHOD_LABELS[method].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Payment Reference / Wallet Number
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={80}
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      placeholder={PAYMENT_METHOD_LABELS[paymentMethod].hint}
                      className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Note to Landlord (optional)
                    </label>
                    <textarea
                      rows={2}
                      maxLength={300}
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Roommate preference, arrival time, program of study..."
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 resize-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={bookingBusy}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors disabled:opacity-60"
                  >
                    {bookingBusy
                      ? 'Submitting Reservation...'
                      : `Reserve Bed · $${listing.depositUsd} Deposit`}
                  </button>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Confirming your reservation unlocks the private resident chat and landlord
                    update feed for this house.
                  </p>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
