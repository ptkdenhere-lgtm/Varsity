import React, {useMemo, useState} from 'react';
import {doc, serverTimestamp, updateDoc} from 'firebase/firestore';
import {CalendarCheck2, MessageSquare} from 'lucide-react';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {Booking, UserProfile} from '../types';
import {HouseChatPanel} from './HouseChatPanel';

interface StudentBookingsViewProps {
  userId: string | null;
  profile: UserProfile | null;
  bookings: Booking[];
  onRequireAuth: (reason: string) => void;
  onCancelLocalBooking: (bookingId: string) => void;
}

export const StudentBookingsView: React.FC<StudentBookingsViewProps> = ({
  userId,
  profile,
  bookings,
  onRequireAuth,
  onCancelLocalBooking,
}) => {
  const [selectedChatBookingId, setSelectedChatBookingId] = useState<string>('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const chatEligibleBookings = useMemo(
    () => bookings.filter((b) => b.status === 'confirmed' || (b.isLocalPreview && b.status === 'pending')),
    [bookings],
  );

  const activeChatBooking = useMemo(() => {
    if (selectedChatBookingId) {
      return (
        chatEligibleBookings.find((b) => b.id === selectedChatBookingId) ??
        chatEligibleBookings[0] ??
        null
      );
    }
    return chatEligibleBookings[0] ?? null;
  }, [chatEligibleBookings, selectedChatBookingId]);

  if (!userId || !profile?.registered) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
        <CalendarCheck2 className="w-9 h-9 text-[#0F5132] mx-auto mb-3" />
        <h2 className="text-xl font-bold text-slate-900">Your Bookings &amp; House Chat</h2>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Sign in and register with your Zimbabwe National ID to view your deposit reservations,
          room assignments, and private same-house resident chat.
        </p>
        <button
          type="button"
          onClick={() =>
            onRequireAuth('Sign in and complete National ID registration to view your bookings.')
          }
          className="mt-5 px-5 py-2.5 text-sm font-semibold bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26] transition-colors"
        >
          Sign In &amp; Register
        </button>
      </section>
    );
  }

  const handleCancel = async (booking: Booking) => {
    setError('');
    if (booking.isLocalPreview) {
      onCancelLocalBooking(booking.id);
      return;
    }
    setBusyId(booking.id);
    try {
      await updateDoc(doc(db, 'bookings', booking.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `bookings/${booking.id}`);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Could not cancel booking.');
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">My Bookings &amp; Resident Chat</h2>
        <p className="text-sm text-slate-600 mt-1">
          Registered National ID: <span className="font-mono text-slate-900">{profile.nationalId}</span>
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}

      {bookings.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900">No reservations yet</p>
          <p className="text-xs text-slate-500">
            Open any house in Matches or Campus Map to submit a refundable deposit reservation.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 font-semibold">
                  <th className="py-3 px-4">House</th>
                  <th className="py-3 px-4">Deposit &amp; Method</th>
                  <th className="py-3 px-4">Move-In</th>
                  <th className="py-3 px-4">Room / Check-In</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/60">
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">{b.listingTitle}</div>
                      <div className="text-slate-500 mt-0.5">
                        {b.university} · {b.suburb}
                        {b.isLocalPreview ? ' · Preview booking' : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums">
                      <div className="text-slate-900 font-semibold">${b.depositUsd} USD</div>
                      <div className="text-slate-500 uppercase">
                        {b.paymentMethod} · {b.paymentRef}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-700">
                      {b.moveInDate}
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      <div>{b.roomLabel || 'Awaiting assignment'}</div>
                      <div className="text-[11px] text-slate-500 capitalize">
                        {b.checkInStatus.replace('_', ' ')}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 capitalize font-semibold">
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
                    <td className="py-3.5 px-4 text-right space-x-2 whitespace-nowrap">
                      {(b.status === 'confirmed' || (b.isLocalPreview && b.status === 'pending')) && (
                        <button
                          type="button"
                          onClick={() => setSelectedChatBookingId(b.id)}
                          className="text-xs font-medium text-[#0F5132] hover:underline"
                        >
                          House chat
                        </button>
                      )}
                      {b.status === 'pending' && (
                        <button
                          type="button"
                          disabled={busyId === b.id}
                          onClick={() => void handleCancel(b)}
                          className="text-xs font-medium text-red-700 hover:underline disabled:opacity-40"
                        >
                          Cancel
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Same-house resident chat */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[#0F5132]" />
          <h3 className="text-base font-bold text-slate-900">Same-House Resident Updates &amp; Chat</h3>
        </div>
        {chatEligibleBookings.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-6 text-xs text-slate-600">
            Once your landlord confirms your deposit reservation, your private same-house chat and
            official house update feed (water, solar, gate notices) unlocks here automatically.
          </div>
        ) : (
          <div className="grid lg:grid-cols-12 gap-5">
            {chatEligibleBookings.length > 1 && (
              <div className="lg:col-span-4 space-y-2">
                {chatEligibleBookings.map((b) => {
                  const active = activeChatBooking?.id === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedChatBookingId(b.id)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors ${
                        active
                          ? 'bg-emerald-50/70 border-[#0F5132] text-slate-900'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-sm font-bold truncate">{b.listingTitle}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {b.roomLabel || 'Room pending'} · {b.university}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
            <div className={chatEligibleBookings.length > 1 ? 'lg:col-span-8' : 'lg:col-span-12'}>
              {activeChatBooking && (
                <HouseChatPanel
                  listingId={activeChatBooking.listingId}
                  listingTitle={activeChatBooking.listingTitle}
                  currentUserId={userId}
                  currentUserName={profile.displayName}
                  senderRole="student"
                  isLocalPreview={Boolean(activeChatBooking.isLocalPreview)}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
