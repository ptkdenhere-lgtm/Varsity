import React from 'react';
import {Check, Minus, X} from 'lucide-react';
import {ROOM_TYPE_LABELS, SERVICES_META} from '../data/zimbabweData';
import {MatchBreakdown} from '../types';
import {SafeImage} from './SafeImage';

interface ComparisonModalProps {
  items: MatchBreakdown[];
  open: boolean;
  onClose: () => void;
  onRemove: (listingId: string) => void;
  onInspect: (match: MatchBreakdown) => void;
}

export const ComparisonModal: React.FC<ComparisonModalProps> = ({
  items,
  open,
  onClose,
  onRemove,
  onInspect,
}) => {
  if (!open || items.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compare-modal-title"
    >
      <div className="w-full max-w-5xl bg-white border border-slate-200 rounded-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 id="compare-modal-title" className="text-lg font-bold text-slate-900">
              Side-by-Side House Comparison
            </h2>
            <p className="text-xs text-slate-500">
              Comparing {items.length} of up to 3 shortlisted properties
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="p-1.5 text-slate-400 hover:text-slate-800 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-auto p-6">
          <table className="w-full text-sm border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-slate-200 align-top">
                <th className="w-44 py-3 pr-4 text-left text-xs font-semibold text-slate-500">
                  Property
                </th>
                {items.map((m) => (
                  <th key={m.listing.id} className="p-3 text-left font-normal w-1/3">
                    <div className="aspect-[16/10] rounded-lg overflow-hidden mb-2.5 bg-slate-100">
                      <SafeImage
                        src={m.listing.photos[0] ?? ''}
                        alt={m.listing.title}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 leading-snug">
                          {m.listing.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {m.listing.university} · {m.listing.suburb}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onRemove(m.listing.id)}
                        className="text-xs text-slate-400 hover:text-red-700 shrink-0"
                        aria-label={`Remove ${m.listing.title}`}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">ML Match Score</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 font-mono font-bold text-[#0F5132] text-sm tabular-nums">
                    {m.score}% <span className="font-normal text-xs text-slate-500">(C:{m.contentScore} / P:{m.collabScore})</span>
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Monthly Rent / Head</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 font-mono font-semibold text-slate-900 tabular-nums">
                    ${m.listing.pricePerHeadUsd} USD
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Deposit</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 font-mono text-slate-700 tabular-nums">
                    ${m.listing.depositUsd} USD
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Distance to Gate</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 font-mono text-slate-700 tabular-nums">
                    {m.listing.distanceKm.toFixed(2)} km
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Room Sharing</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 text-slate-700">
                    {ROOM_TYPE_LABELS[m.listing.roomType].label}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Gender Policy</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 text-slate-700 capitalize">
                    {m.listing.genderPolicy}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Available Beds</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 font-mono text-slate-700 tabular-nums">
                    {m.listing.availableBeds} / {m.listing.totalBeds}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-600">Landlord Status</td>
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-3 text-slate-700">
                    {m.listing.landlordVerified ? (
                      <span className="text-[#0F5132] font-medium">Verified</span>
                    ) : (
                      <span className="text-amber-700">Pending</span>
                    )}
                  </td>
                ))}
              </tr>
              {SERVICES_META.map((s) => (
                <tr key={s.key}>
                  <td className="py-2.5 pr-4 text-slate-600">{s.label}</td>
                  {items.map((m) => {
                    const has = m.listing.services.includes(s.key);
                    return (
                      <td key={m.listing.id} className="px-3 py-2.5">
                        {has ? (
                          <Check className="w-4 h-4 text-[#0F5132]" />
                        ) : (
                          <Minus className="w-4 h-4 text-slate-300" />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td className="py-4 pr-4" />
                {items.map((m) => (
                  <td key={m.listing.id} className="px-3 py-4">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onInspect(m);
                      }}
                      className="w-full py-2 px-3 text-xs font-semibold bg-[#0F5132] text-white rounded-lg hover:bg-[#0B3D26] transition-colors"
                    >
                      Inspect &amp; Book
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
