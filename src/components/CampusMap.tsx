import React, {useEffect, useRef, useState} from 'react';
import L from 'leaflet';
import {Crosshair, Navigation} from 'lucide-react';
import {haversineKm, UNIVERSITIES, UNIVERSITY_MAP} from '../data/zimbabweData';
import {MatchBreakdown, UniversityCode} from '../types';
import {SafeImage} from './SafeImage';

interface CampusMapProps {
  matches: MatchBreakdown[];
  activeUniversity: UniversityCode;
  maxDistanceKm: number;
  onSelectUniversity?: (code: UniversityCode) => void;
  onInspectListing: (match: MatchBreakdown) => void;
  heightClass?: string;
  compact?: boolean;
}

export const CampusMap: React.FC<CampusMapProps> = ({
  matches,
  activeUniversity,
  maxDistanceKm,
  onSelectUniversity,
  onInspectListing,
  heightClass = 'h-[560px]',
  compact = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<MatchBreakdown | null>(null);
  const [gpsStatus, setGpsStatus] = useState<string>('');
  const [userCoords, setUserCoords] = useState<{lat: number; lng: number} | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const uni = UNIVERSITY_MAP[activeUniversity];
    const map = L.map(containerRef.current, {
      center: [uni.lat, uni.lng],
      zoom: 14,
      scrollWheelZoom: !compact,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [compact]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const uni = UNIVERSITY_MAP[activeUniversity];
    map.setView([uni.lat, uni.lng], compact ? 13 : 14, {animate: true});
    setSelectedMatch(null);
  }, [activeUniversity, compact]);

  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    const uni = UNIVERSITY_MAP[activeUniversity];

    // Student preferred max-distance radius ring
    L.circle([uni.lat, uni.lng], {
      radius: maxDistanceKm * 1000,
      color: '#0F5132',
      weight: 1.5,
      dashArray: '6 6',
      fillColor: '#0F5132',
      fillOpacity: 0.06,
    }).addTo(group);

    // Campus gate anchor marker
    const campusIcon = L.divIcon({
      className: 'vn-marker-pin',
      html: `<div style="background:#0F172A;color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;padding:4px 8px;border-radius:6px;white-space:nowrap;border:2px solid #FFFFFF;box-shadow:0 2px 8px rgba(15,23,42,0.28);transform:translate(-50%,-50%);">${uni.code} Campus</div>`,
      iconSize: [0, 0],
    });
    L.marker([uni.lat, uni.lng], {icon: campusIcon, zIndexOffset: 500})
      .bindTooltip(`${uni.name} (${uni.city})`, {direction: 'top'})
      .addTo(group);

    // Property price + ML match markers
    matches.forEach((m) => {
      const {listing, score} = m;
      const isSelected = selectedMatch?.listing.id === listing.id;
      const bg = isSelected ? '#0F172A' : score >= 82 ? '#0F5132' : '#334155';
      const icon = L.divIcon({
        className: 'vn-marker-pin',
        html: `<div style="background:${bg};color:#FFFFFF;font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:600;padding:4px 8px;border-radius:6px;white-space:nowrap;border:1.5px solid #FFFFFF;box-shadow:0 2px 8px rgba(15,23,42,0.22);transform:translate(-50%,-50%);cursor:pointer;">$${listing.pricePerHeadUsd} · ${score}%</div>`,
        iconSize: [0, 0],
      });
      const marker = L.marker([listing.lat, listing.lng], {
        icon,
        zIndexOffset: isSelected ? 450 : score,
      });
      marker.on('click', () => {
        setSelectedMatch(m);
      });
      marker.addTo(group);
    });

    if (userCoords) {
      L.circleMarker([userCoords.lat, userCoords.lng], {
        radius: 7,
        color: '#FFFFFF',
        weight: 2,
        fillColor: '#2563EB',
        fillOpacity: 1,
      })
        .bindTooltip('Your current location', {direction: 'top'})
        .addTo(group);
    }
  }, [matches, activeUniversity, maxDistanceKm, selectedMatch, userCoords]);

  const handleLocateMe = () => {
    if (!navigator.geolocation) {
      setGpsStatus('Geolocation is not supported in this browser.');
      return;
    }
    setGpsStatus('Locating...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const coords = {lat: pos.coords.latitude, lng: pos.coords.longitude};
        setUserCoords(coords);
        mapRef.current?.setView([coords.lat, coords.lng], 14, {animate: true});
        const uni = UNIVERSITY_MAP[activeUniversity];
        const dist = haversineKm(coords.lat, coords.lng, uni.lat, uni.lng);
        setGpsStatus(`${dist.toFixed(1)} km from ${uni.code}`);
      },
      () => {
        setGpsStatus('Location access denied.');
      },
      {enableHighAccuracy: true, timeout: 8000},
    );
  };

  const activeCampus = UNIVERSITY_MAP[activeUniversity];
  const visibleCount = matches.filter((m) => m.listing.university === activeUniversity).length;

  return (
    <div className="space-y-4">
      {!compact && onSelectUniversity && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {UNIVERSITIES.map((u) => (
              <button
                key={u.code}
                type="button"
                onClick={() => onSelectUniversity(u.code)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  activeUniversity === u.code
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u.code}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            {gpsStatus && <span className="text-xs text-slate-600 font-mono tabular-nums">{gpsStatus}</span>}
            <button
              type="button"
              onClick={handleLocateMe}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Crosshair className="w-3.5 h-3.5" />
              My Location
            </button>
          </div>
        </div>
      )}

      <div className="relative bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div ref={containerRef} className={`w-full ${heightClass}`} />

        <div className="absolute top-3 left-14 z-[400] bg-white/95 backdrop-blur-xs border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-700 pointer-events-none">
          <span className="font-semibold text-slate-900">{activeCampus.name}</span>
          <span className="mx-1.5 text-slate-400">·</span>
          <span className="font-mono tabular-nums">{maxDistanceKm} km ring</span>
          <span className="mx-1.5 text-slate-400">·</span>
          <span className="font-mono tabular-nums">{visibleCount} houses near campus</span>
        </div>

        {selectedMatch && (
          <div className="absolute bottom-4 left-4 right-4 sm:right-auto sm:w-96 z-[400] bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
            <div className="flex gap-3 p-3">
              <div className="w-24 h-24 rounded-lg overflow-hidden shrink-0">
                <SafeImage
                  src={selectedMatch.listing.photos[0] ?? ''}
                  alt={selectedMatch.listing.title}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate">
                      {selectedMatch.listing.university} · {selectedMatch.listing.suburb}
                    </span>
                    <span className="font-mono font-semibold text-[#0F5132] tabular-nums shrink-0">
                      {selectedMatch.score}% match
                    </span>
                  </div>
                  <h4 className="mt-0.5 text-sm font-bold text-slate-900 truncate">
                    {selectedMatch.listing.title}
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-600 font-mono tabular-nums">
                    ${selectedMatch.listing.pricePerHeadUsd}/head · {selectedMatch.listing.distanceKm.toFixed(2)} km · {selectedMatch.listing.availableBeds} beds open
                  </p>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInspectListing(selectedMatch)}
                    className="px-3 py-1.5 text-xs font-medium bg-[#0F5132] text-white rounded-md hover:bg-[#0B3D26] transition-colors whitespace-nowrap"
                  >
                    Inspect & Book
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedMatch(null)}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface MiniListingMapProps {
  university: UniversityCode;
  lat: number;
  lng: number;
  title: string;
  distanceKm: number;
}

export const MiniListingMap: React.FC<MiniListingMapProps> = ({
  university,
  lat,
  lng,
  title,
  distanceKm,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!ref.current) return;
    const uni = UNIVERSITY_MAP[university];
    const map = L.map(ref.current, {
      center: [(lat + uni.lat) / 2, (lng + uni.lng) / 2],
      zoom: 14,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const campusIcon = L.divIcon({
      className: 'vn-marker-pin',
      html: `<div style="background:#0F172A;color:#fff;font-size:10px;font-weight:600;padding:3px 6px;border-radius:4px;border:1.5px solid #fff;transform:translate(-50%,-50%);white-space:nowrap;">${uni.code}</div>`,
      iconSize: [0, 0],
    });
    const houseIcon = L.divIcon({
      className: 'vn-marker-pin',
      html: `<div style="background:#0F5132;color:#fff;font-size:10px;font-weight:600;padding:3px 6px;border-radius:4px;border:1.5px solid #fff;transform:translate(-50%,-50%);white-space:nowrap;">House</div>`,
      iconSize: [0, 0],
    });

    L.marker([uni.lat, uni.lng], {icon: campusIcon}).addTo(map);
    L.marker([lat, lng], {icon: houseIcon}).bindTooltip(title).addTo(map);
    L.polyline(
      [
        [uni.lat, uni.lng],
        [lat, lng],
      ],
      {color: '#0F5132', weight: 2, dashArray: '5 5'},
    ).addTo(map);

    const bounds = L.latLngBounds([
      [uni.lat, uni.lng],
      [lat, lng],
    ]);
    map.fitBounds(bounds, {padding: [36, 36], maxZoom: 15});

    return () => {
      map.remove();
    };
  }, [university, lat, lng, title]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-slate-600">
        <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
          <Navigation className="w-3.5 h-3.5 text-[#0F5132]" />
          Campus proximity ({university})
        </span>
        <span className="font-mono tabular-nums">{distanceKm.toFixed(2)} km direct</span>
      </div>
      <div ref={ref} className="w-full h-44 rounded-lg overflow-hidden border border-slate-200" />
    </div>
  );
};

interface LocationPinPickerProps {
  university: UniversityCode;
  lat: number;
  lng: number;
  onChange: (lat: number, lng: number, distanceKm: number) => void;
}

export const LocationPinPicker: React.FC<LocationPinPickerProps> = ({
  university,
  lat,
  lng,
  onChange,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!ref.current || mapRef.current) return;
    const map = L.map(ref.current, {
      center: [lat, lng],
      zoom: 14,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    const houseIcon = L.divIcon({
      className: 'vn-marker-pin',
      html: `<div style="background:#0F5132;color:#fff;font-size:11px;font-weight:600;padding:4px 8px;border-radius:6px;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,0.28);transform:translate(-50%,-50%);white-space:nowrap;">Property Pin</div>`,
      iconSize: [0, 0],
    });

    const marker = L.marker([lat, lng], {icon: houseIcon, draggable: true}).addTo(map);
    marker.on('dragend', () => {
      const p = marker.getLatLng();
      const uni = UNIVERSITY_MAP[university];
      onChangeRef.current(
        Number(p.lat.toFixed(5)),
        Number(p.lng.toFixed(5)),
        haversineKm(p.lat, p.lng, uni.lat, uni.lng),
      );
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      const uni = UNIVERSITY_MAP[university];
      onChangeRef.current(
        Number(e.latlng.lat.toFixed(5)),
        Number(e.latlng.lng.toFixed(5)),
        haversineKm(e.latlng.lat, e.latlng.lng, uni.lat, uni.lng),
      );
    });

    mapRef.current = map;
    markerRef.current = marker;

    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    markerRef.current?.setLatLng([lat, lng]);
    mapRef.current?.panTo([lat, lng]);
  }, [lat, lng]);

  return (
    <div className="space-y-1.5">
      <div ref={ref} className="w-full h-56 rounded-lg overflow-hidden border border-slate-200" />
      <p className="text-xs text-slate-500 font-mono tabular-nums">
        Click map or drag pin · {lat.toFixed(5)}, {lng.toFixed(5)} · Auto-distance to {university}:{' '}
        {haversineKm(lat, lng, UNIVERSITY_MAP[university].lat, UNIVERSITY_MAP[university].lng).toFixed(2)} km
      </p>
    </div>
  );
};
