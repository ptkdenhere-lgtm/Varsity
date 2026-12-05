import React, {useState} from 'react';
import {doc, serverTimestamp, updateDoc, writeBatch} from 'firebase/firestore';
import {Database, ShieldCheck} from 'lucide-react';
import {BOOTSTRAPPED_ADMIN_EMAIL, STARTER_LISTINGS} from '../data/zimbabweData';
import {db, handleFirestoreError, OperationType} from '../lib/firebase';
import {ApprovalStatus, Listing, UserProfile} from '../types';

interface AdminDashboardProps {
  isAdmin: boolean;
  userId: string | null;
  allListings: Listing[];
  allUsers: UserProfile[];
  onRefresh: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  isAdmin,
  userId,
  allListings,
  allUsers,
  onRefresh,
}) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [notice, setNotice] = useState<{type: 'ok' | 'err'; text: string} | null>(null);

  if (!isAdmin) {
    return (
      <section className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
        <ShieldCheck className="w-9 h-9 text-slate-400 mx-auto mb-3" />
        <h2 className="text-xl font-bold text-slate-900">Administrator Access Only</h2>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          Sign in with the verified platform admin account ({BOOTSTRAPPED_ADMIN_EMAIL}) or an
          authorized <span className="font-mono text-xs">/admins</span> record to review listings,
          verify landlords, and inspect registered National IDs.
        </p>
      </section>
    );
  }

  const handleListingStatus = async (listing: Listing, approvalStatus: ApprovalStatus) => {
    setBusyId(listing.id);
    setNotice(null);
    try {
      await updateDoc(doc(db, 'listings', listing.id), {
        approvalStatus,
        updatedAt: serverTimestamp(),
      });
      setNotice({type: 'ok', text: `${listing.title} marked as ${approvalStatus}.`});
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `listings/${listing.id}`);
      } catch (wrapped) {
        setNotice({type: 'err', text: wrapped instanceof Error ? wrapped.message : 'Update failed.'});
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleHostVerified = async (user: UserProfile) => {
    setBusyId(user.uid);
    setNotice(null);
    try {
      const next = !user.landlordVerified;
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', user.uid), {
        landlordVerified: next,
        updatedAt: serverTimestamp(),
      });
      // Sync verification badge across this landlord's live listings
      allListings
        .filter((l) => l.ownerId === user.uid && !l.isStarterPreview)
        .forEach((l) => {
          batch.update(doc(db, 'listings', l.id), {
            landlordVerified: next,
            updatedAt: serverTimestamp(),
          });
        });
      await batch.commit();
      setNotice({
        type: 'ok',
        text: `${user.displayName} is now ${next ? 'verified' : 'unverified'}.`,
      });
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      } catch (wrapped) {
        setNotice({type: 'err', text: wrapped instanceof Error ? wrapped.message : 'Update failed.'});
      }
    } finally {
      setBusyId(null);
    }
  };

  const handlePublishStarterCatalog = async () => {
    if (!userId) return;
    setSeeding(true);
    setNotice(null);
    try {
      const existingIds = new Set(allListings.map((l) => l.id));
      const toPublish = STARTER_LISTINGS.filter((s) => !existingIds.has(s.id)).slice(0, 10);
      if (toPublish.length === 0) {
        setNotice({type: 'ok', text: 'Starter Zimbabwe listings are already published in Firestore.'});
        return;
      }
      const batch = writeBatch(db);
      toPublish.forEach((s) => {
        const {id, isStarterPreview: _ignored, ...rest} = s;
        batch.set(doc(db, 'listings', id), {
          ...rest,
          ownerId: userId,
          approvalStatus: 'approved',
          landlordVerified: true,
          isStarterCatalog: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      setNotice({
        type: 'ok',
        text: `Published ${toPublish.length} verified Zimbabwe starter listings into Firestore with live booking and house chat support.`,
      });
      onRefresh();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'listings');
      } catch (wrapped) {
        setNotice({type: 'err', text: wrapped instanceof Error ? wrapped.message : 'Seeding failed.'});
      }
    } finally {
      setSeeding(false);
    }
  };

  const pendingListings = allListings.filter((l) => l.approvalStatus === 'pending');

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Trust &amp; Verification Admin</h2>
          <p className="text-sm text-slate-600 mt-1">
            Approve property listings, verify landlords, and audit National ID registrations.
          </p>
        </div>

        <button
          type="button"
          disabled={seeding}
          onClick={() => void handlePublishStarterCatalog()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26] transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Database className="w-4 h-4" />
          {seeding ? 'Publishing...' : 'Publish Starter Zimbabwe Listings'}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Live Firestore Listings</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {allListings.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Pending Review</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700">
            {pendingListings.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Registered Accounts</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900">
            {allUsers.length}
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Verified Landlords</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-[#0F5132]">
            {allUsers.filter((u) => u.landlordVerified).length}
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3.5 rounded-lg border text-xs ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Property moderation queue */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-900">Property Verification Queue</h3>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {allListings.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No Firestore listings yet. Click <strong>Publish Starter Zimbabwe Listings</strong>{' '}
              above to populate the live database.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[700px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 font-semibold">
                    <th className="py-3 px-4">Property</th>
                    <th className="py-3 px-4">Landlord</th>
                    <th className="py-3 px-4">Rent / Beds</th>
                    <th className="py-3 px-4">Photos</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {allListings.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{l.title}</div>
                        <div className="text-slate-500">
                          {l.university} · {l.suburb} · {l.distanceKm.toFixed(2)} km
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="text-slate-900">{l.landlordName}</div>
                        <div className="text-slate-500 font-mono">{l.landlordPhone}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        ${l.pricePerHeadUsd}/mo · {l.availableBeds}/{l.totalBeds} beds
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-700">
                        {l.photos.length}
                      </td>
                      <td className="py-3 px-4 capitalize font-semibold">
                        <span
                          className={
                            l.approvalStatus === 'approved'
                              ? 'text-[#0F5132]'
                              : l.approvalStatus === 'pending'
                                ? 'text-amber-700'
                                : 'text-red-700'
                          }
                        >
                          {l.approvalStatus}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                        {l.approvalStatus !== 'approved' && (
                          <button
                            type="button"
                            disabled={busyId === l.id}
                            onClick={() => void handleListingStatus(l, 'approved')}
                            className="px-2.5 py-1 text-xs font-semibold bg-[#0F5132] text-white rounded-md hover:bg-[#0B3D26]"
                          >
                            Approve
                          </button>
                        )}
                        {l.approvalStatus !== 'rejected' && (
                          <button
                            type="button"
                            disabled={busyId === l.id}
                            onClick={() => void handleListingStatus(l, 'rejected')}
                            className="px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded-md hover:bg-red-50"
                          >
                            Reject
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Registered Accounts & National IDs */}
      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-900">Registered Accounts &amp; National IDs</h3>
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {allUsers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No registered user profiles yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[700px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 font-semibold">
                    <th className="py-3 px-4">Full Name &amp; Email</th>
                    <th className="py-3 px-4">National ID</th>
                    <th className="py-3 px-4">Role / Campus</th>
                    <th className="py-3 px-4">Phone</th>
                    <th className="py-3 px-4">Host Trust</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {allUsers.map((u) => (
                    <tr key={u.uid} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{u.displayName}</div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-900">
                        {u.nationalId}
                      </td>
                      <td className="py-3 px-4 capitalize text-slate-700">
                        {u.accountRole} · {u.university}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600">{u.phone}</td>
                      <td className="py-3 px-4">
                        <span
                          className={
                            u.landlordVerified ? 'text-[#0F5132] font-semibold' : 'text-slate-500'
                          }
                        >
                          {u.landlordVerified ? 'Verified Host' : 'Standard'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          disabled={busyId === u.uid}
                          onClick={() => void handleToggleHostVerified(u)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                            u.landlordVerified
                              ? 'border-amber-200 text-amber-800 hover:bg-amber-50'
                              : 'border-emerald-200 text-[#0F5132] hover:bg-emerald-50'
                          }`}
                        >
                          {u.landlordVerified ? 'Revoke' : 'Verify Host'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
