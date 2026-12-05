import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {onAuthStateChanged, User} from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import {
  Bookmark,
  Columns3,
  LayoutGrid,
  Map as MapIcon,
  Menu,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {AdminDashboard} from './components/AdminDashboard';
import {AuthRegistrationModal} from './components/AuthRegistrationModal';
import {CampusMap} from './components/CampusMap';
import {ComparisonModal} from './components/ComparisonModal';
import {LandlordDashboard} from './components/LandlordDashboard';
import {PropertyDetailModal} from './components/PropertyDetailModal';
import {OfflineIndicator, PWAInstallButton} from './components/PWAControls';
import {SafeImage} from './components/SafeImage';
import {StudentBookingsView} from './components/StudentBookingsView';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  PHOTO_ASSETS,
  ROOM_TYPE_LABELS,
  SERVICES_META,
  STARTER_LISTINGS,
  UNIVERSITIES,
  UNIVERSITY_MAP,
  ZIM_NATIONAL_ID_REGEX,
} from './data/zimbabweData';
import {auth, db, handleFirestoreError, OperationType} from './lib/firebase';
import {INTERACTION_WEIGHTS, scoreListingsWithHybridML} from './lib/mlEngine';
import {
  Booking,
  InteractionAction,
  Listing,
  MatchBreakdown,
  NavTab,
  PaymentMethod,
  PreferredRoomType,
  ServiceKey,
  StudentPreferences,
  UniversityCode,
  UserGender,
  UserInteraction,
  UserProfile,
} from './types';

const LOCAL_BOOKINGS_KEY = 'varsitynest_preview_bookings_v1';
const LOCAL_SAVED_KEY = 'varsitynest_saved_ids_v1';
const LOCAL_REJECTED_KEY = 'varsitynest_rejected_ids_v1';
const LOCAL_INTERACTIONS_KEY = 'varsitynest_interactions_v1';

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('matches');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth & Profile state
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPromptReason, setAuthPromptReason] = useState<string | undefined>(undefined);

  // Student ML preferences (live-tunable even before sign-in)
  const [prefs, setPrefs] = useState<StudentPreferences>({
    university: 'UZ',
    budgetUsd: 120,
    maxDistanceKm: 2.0,
    gender: 'female',
    preferredRoomType: 'any',
    wantedServices: ['wifi', 'solar', 'borehole', 'security'],
  });
  const [showTuner, setShowTuner] = useState(true);
  const [catalogScope, setCatalogScope] = useState<'top10' | 'campus' | 'all'>('top10');
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  const [searchQuery, setSearchQuery] = useState('');

  // Firestore data
  const [approvedListings, setApprovedListings] = useState<Listing[]>([]);
  const [myListings, setMyListings] = useState<Listing[]>([]);
  const [adminAllListings, setAdminAllListings] = useState<Listing[]>([]);
  const [adminAllUsers, setAdminAllUsers] = useState<UserProfile[]>([]);
  const [studentBookings, setStudentBookings] = useState<Booking[]>([]);
  const [localPreviewBookings, setLocalPreviewBookings] = useState<Booking[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_BOOKINGS_KEY);
      return raw ? (JSON.parse(raw) as Booking[]) : [];
    } catch {
      return [];
    }
  });
  const [landlordBookings, setLandlordBookings] = useState<Booking[]>([]);
  const [loadingListings, setLoadingListings] = useState(true);

  // ML Feedback signals
  const [savedIds, setSavedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_SAVED_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [rejectedIds, setRejectedIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_REJECTED_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [interactions, setInteractions] = useState<UserInteraction[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_INTERACTIONS_KEY);
      return raw ? (JSON.parse(raw) as UserInteraction[]) : [];
    } catch {
      return [];
    }
  });

  // Modals & comparison
  const [inspectedListingId, setInspectedListingId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);

  const isAdmin = useMemo(() => {
    if (!firebaseUser || !firebaseUser.emailVerified) return false;
    if (firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) return true;
    return isAdminDoc;
  }, [firebaseUser, isAdminDoc]);

  const openAuthModal = useCallback((reason?: string) => {
    setAuthPromptReason(reason);
    setAuthModalOpen(true);
  }, []);

  // Load approved public listings from Firestore (bounded with limit)
  const loadPublicListings = useCallback(async () => {
    setLoadingListings(true);
    try {
      const q = query(
        collection(db, 'listings'),
        where('approvalStatus', '==', 'approved'),
        limit(50),
      );
      const snap = await getDocs(q);
      const rows: Listing[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<Listing, 'id'>),
        isStarterPreview: false,
      }));
      setApprovedListings(rows);
    } catch (err) {
      // Fall back gracefully to starter previews if rules aren't deployed yet
      console.warn('Loading approved listings fallback:', err);
      setApprovedListings([]);
    } finally {
      setLoadingListings(false);
    }
  }, []);

  const loadRoleLists = useCallback(async () => {
    if (!firebaseUser) {
      setMyListings([]);
      setAdminAllListings([]);
      setAdminAllUsers([]);
      return;
    }
    try {
      const ownQ = query(
        collection(db, 'listings'),
        where('ownerId', '==', firebaseUser.uid),
        limit(40),
      );
      const ownSnap = await getDocs(ownQ);
      setMyListings(
        ownSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Listing, 'id'>),
          isStarterPreview: false,
        })),
      );
    } catch (err) {
      console.warn('Could not fetch landlord listings:', err);
    }

    if (isAdmin) {
      try {
        const allListingsSnap = await getDocs(query(collection(db, 'listings'), limit(60)));
        setAdminAllListings(
          allListingsSnap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Listing, 'id'>),
            isStarterPreview: false,
          })),
        );
        const allUsersSnap = await getDocs(query(collection(db, 'users'), limit(100)));
        setAdminAllUsers(
          allUsersSnap.docs.map((d) => ({
            ...(d.data() as UserProfile),
            uid: d.id,
          })),
        );
      } catch (err) {
        console.warn('Could not fetch admin tables:', err);
      }
    }
  }, [firebaseUser, isAdmin]);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setIsAdminDoc(false);
        setAuthReady(true);
        return;
      }

      try {
        const profSnap = await getDoc(doc(db, 'users', user.uid));
        if (profSnap.exists()) {
          const data = profSnap.data() as UserProfile;
          setProfile({...data, uid: user.uid});
          setPrefs({
            university: data.university,
            budgetUsd: data.budgetUsd,
            maxDistanceKm: data.maxDistanceKm,
            gender: data.gender,
            preferredRoomType: data.preferredRoomType,
            wantedServices: data.wantedServices,
          });
        } else {
          setProfile(null);
        }
      } catch (err) {
        console.warn('Profile read error:', err);
      }

      try {
        const admSnap = await getDoc(doc(db, 'admins', user.uid));
        setIsAdminDoc(admSnap.exists());
      } catch {
        setIsAdminDoc(false);
      }

      try {
        const interSnap = await getDocs(
          query(
            collection(db, 'users', user.uid, 'interactions'),
            orderBy('createdAt', 'desc'),
            limit(40),
          ),
        );
        if (!interSnap.empty) {
          const remote: UserInteraction[] = interSnap.docs.map((d) => {
            const raw = d.data() as {
              userId: string;
              listingId: string;
              action: InteractionAction;
              weight: number;
            };
            return {
              id: d.id,
              ...raw,
              createdAtMs: Date.now(),
            };
          });
          setInteractions(remote);
        }
      } catch {
        // Use local interactions if none
      }

      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    void loadPublicListings();
  }, [loadPublicListings]);

  useEffect(() => {
    if (!authReady) return;
    void loadRoleLists();
  }, [authReady, loadRoleLists]);

  // Live bookings listeners (gated on authReady + uid, strictly scoped via where + limit)
  const uid = firebaseUser?.uid;
  useEffect(() => {
    if (!authReady || !uid) {
      setStudentBookings([]);
      setLandlordBookings([]);
      return;
    }

    const stuQ = query(collection(db, 'bookings'), where('studentId', '==', uid), limit(30));
    const unsubStu = onSnapshot(
      stuQ,
      (snap) => {
        setStudentBookings(
          snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Booking, 'id'>)})),
        );
      },
      (err) => {
        console.warn('Student bookings listener:', err);
      },
    );

    const hostQ = query(collection(db, 'bookings'), where('landlordId', '==', uid), limit(50));
    const unsubHost = onSnapshot(
      hostQ,
      (snap) => {
        setLandlordBookings(
          snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Booking, 'id'>)})),
        );
      },
      (err) => {
        console.warn('Landlord bookings listener:', err);
      },
    );

    return () => {
      unsubStu();
      unsubHost();
    };
  }, [authReady, uid]);

  // Persist local preview states
  useEffect(() => {
    localStorage.setItem(LOCAL_SAVED_KEY, JSON.stringify(savedIds));
  }, [savedIds]);
  useEffect(() => {
    localStorage.setItem(LOCAL_REJECTED_KEY, JSON.stringify(rejectedIds));
  }, [rejectedIds]);
  useEffect(() => {
    localStorage.setItem(LOCAL_INTERACTIONS_KEY, JSON.stringify(interactions.slice(0, 50)));
  }, [interactions]);
  useEffect(() => {
    localStorage.setItem(LOCAL_BOOKINGS_KEY, JSON.stringify(localPreviewBookings));
  }, [localPreviewBookings]);

  // Merge Firestore approved listings with unpublished starter previews
  const catalogListings = useMemo(() => {
    const liveIds = new Set(approvedListings.map((l) => l.id));
    const fallbackStarter = STARTER_LISTINGS.filter((s) => !liveIds.has(s.id));
    return [...approvedListings, ...fallbackStarter];
  }, [approvedListings]);

  const combinedStudentBookings = useMemo(() => {
    const mineLocal = uid ? localPreviewBookings.filter((b) => b.studentId === uid) : [];
    return [...studentBookings, ...mineLocal];
  }, [studentBookings, localPreviewBookings, uid]);

  const savedSet = useMemo(() => new Set(savedIds), [savedIds]);
  const rejectedSet = useMemo(() => new Set(rejectedIds), [rejectedIds]);
  const bookedSet = useMemo(
    () =>
      new Set(
        combinedStudentBookings
          .filter((b) => b.status === 'pending' || b.status === 'confirmed')
          .map((b) => b.listingId),
      ),
    [combinedStudentBookings],
  );

  // Run 15-feature Hybrid ML scoring
  const allMatches = useMemo(
    () =>
      scoreListingsWithHybridML(
        catalogListings,
        prefs,
        interactions,
        savedSet,
        rejectedSet,
        bookedSet,
      ),
    [catalogListings, prefs, interactions, savedSet, rejectedSet, bookedSet],
  );

  const visibleMatches = useMemo(() => {
    let list = allMatches.filter((m) => !m.isRejected);
    if (catalogScope === 'campus') {
      list = list.filter((m) => m.listing.university === prefs.university);
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.listing.title.toLowerCase().includes(q) ||
          m.listing.suburb.toLowerCase().includes(q) ||
          m.listing.university.toLowerCase().includes(q) ||
          m.listing.description.toLowerCase().includes(q),
      );
    }
    if (catalogScope === 'top10') {
      return list.slice(0, 10);
    }
    return list;
  }, [allMatches, catalogScope, prefs.university, searchQuery]);

  const inspectedMatch = useMemo(
    () => allMatches.find((m) => m.listing.id === inspectedListingId) ?? null,
    [allMatches, inspectedListingId],
  );

  const compareItems = useMemo(
    () => compareIds.map((id) => allMatches.find((m) => m.listing.id === id)).filter(Boolean) as MatchBreakdown[],
    [compareIds, allMatches],
  );

  const recordInteraction = useCallback(
    (listingId: string, action: InteractionAction) => {
      const weight = INTERACTION_WEIGHTS[action];
      const next: UserInteraction = {
        id: `int-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        userId: firebaseUser?.uid ?? 'guest',
        listingId,
        action,
        weight,
        createdAtMs: Date.now(),
      };
      setInteractions((prev) => [next, ...prev].slice(0, 50));

      if (firebaseUser && firebaseUser.emailVerified) {
        void addDoc(collection(db, 'users', firebaseUser.uid, 'interactions'), {
          userId: firebaseUser.uid,
          listingId,
          action,
          weight,
          createdAt: serverTimestamp(),
        }).catch(() => {
          // Non-blocking ML telemetry write
        });
      }
    },
    [firebaseUser],
  );

  const handleInspect = (match: MatchBreakdown) => {
    setInspectedListingId(match.listing.id);
    recordInteraction(match.listing.id, 'view');
  };

  const handleToggleSave = (listingId: string) => {
    const already = savedSet.has(listingId);
    setSavedIds((prev) => (already ? prev.filter((id) => id !== listingId) : [...prev, listingId]));
    if (!already) {
      setRejectedIds((prev) => prev.filter((id) => id !== listingId));
      recordInteraction(listingId, 'save');
    }
  };

  const handleReject = (listingId: string) => {
    setRejectedIds((prev) => (prev.includes(listingId) ? prev : [...prev, listingId]));
    setSavedIds((prev) => prev.filter((id) => id !== listingId));
    setCompareIds((prev) => prev.filter((id) => id !== listingId));
    recordInteraction(listingId, 'reject');
  };

  const handleToggleCompare = (listingId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(listingId)) return prev.filter((id) => id !== listingId);
      if (prev.length >= 3) return [...prev.slice(1), listingId];
      return [...prev, listingId];
    });
  };

  const handleSubmitBooking = async (payload: {
    listingId: string;
    paymentMethod: PaymentMethod;
    paymentRef: string;
    moveInDate: string;
    notes: string;
  }) => {
    if (
      !firebaseUser ||
      !firebaseUser.emailVerified ||
      !profile?.registered ||
      !ZIM_NATIONAL_ID_REGEX.test(profile.nationalId)
    ) {
      openAuthModal(
        'You must be signed in and registered with a valid Zimbabwe National ID to book a house.',
      );
      throw new Error('Registration with a valid National ID is required.');
    }

    const listing = catalogListings.find((l) => l.id === payload.listingId);
    if (!listing) throw new Error('Listing not found.');

    if (listing.isStarterPreview) {
      const localBooking: Booking = {
        id: `preview-${Date.now()}`,
        listingId: listing.id,
        listingTitle: listing.title,
        university: listing.university,
        suburb: listing.suburb,
        studentId: firebaseUser.uid,
        studentName: profile.displayName,
        studentPhone: profile.phone,
        studentNationalId: profile.nationalId,
        studentGender: profile.gender,
        landlordId: listing.ownerId,
        monthlyRentUsd: listing.pricePerHeadUsd,
        depositUsd: listing.depositUsd,
        paymentMethod: payload.paymentMethod,
        paymentRef: payload.paymentRef,
        moveInDate: payload.moveInDate,
        status: 'pending',
        roomLabel: 'Room TBD',
        checkInStatus: 'pending_checkin',
        notes: payload.notes,
        isLocalPreview: true,
      };
      setLocalPreviewBookings((prev) => [localBooking, ...prev]);
      recordInteraction(listing.id, 'book');
      return;
    }

    try {
      await addDoc(collection(db, 'bookings'), {
        listingId: listing.id,
        listingTitle: listing.title.slice(0, 100),
        university: listing.university,
        suburb: listing.suburb.slice(0, 60),
        studentId: firebaseUser.uid,
        studentName: profile.displayName.slice(0, 80),
        studentPhone: profile.phone.slice(0, 24),
        studentNationalId: profile.nationalId,
        studentGender: profile.gender,
        landlordId: listing.ownerId,
        monthlyRentUsd: listing.pricePerHeadUsd,
        depositUsd: listing.depositUsd,
        paymentMethod: payload.paymentMethod,
        paymentRef: payload.paymentRef.slice(0, 80),
        moveInDate: payload.moveInDate,
        status: 'pending',
        roomLabel: '',
        checkInStatus: 'pending_checkin',
        notes: payload.notes.slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      recordInteraction(listing.id, 'book');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'bookings');
    }
  };

  const toggleWantedService = (key: ServiceKey) => {
    setPrefs((prev) => ({
      ...prev,
      wantedServices: prev.wantedServices.includes(key)
        ? prev.wantedServices.filter((s) => s !== key)
        : [...prev.wantedServices, key].slice(0, 8),
    }));
  };

  const currentAlpha = Math.max(0.56, 0.74 - Math.min(18, interactions.length) * 0.01);
  const topMatch = visibleMatches[0] ?? allMatches[0] ?? null;

  const navItems: {id: NavTab; label: string}[] = [
    {id: 'matches', label: 'Matches'},
    {id: 'map', label: 'Campus Map'},
    {id: 'bookings', label: 'Bookings'},
    {id: 'landlord', label: 'Landlord'},
    {id: 'admin', label: 'Admin'},
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-slate-200">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('matches');
              setMobileMenuOpen(false);
            }}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            VarsityNest
          </button>

          {/* Zone 2: 5 concise single-line nav links */}
          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#0F5132] text-slate-900 font-semibold'
                      : 'border-transparent hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openAuthModal()}
              className="px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors whitespace-nowrap shrink-0 max-w-[160px] truncate"
            >
              {firebaseUser
                ? profile?.displayName
                  ? profile.displayName.split(' ')[0]
                  : 'Complete ID'
                : 'Sign In'}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav className="md:hidden border-t border-slate-200 bg-white px-4 py-3 flex flex-wrap gap-2">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`px-3 py-2 text-xs font-medium rounded-lg whitespace-nowrap ${
                  activeTab === item.id
                    ? 'bg-[#0F5132] text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>
        )}
      </header>

      <main className="flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10">
        {activeTab === 'matches' && (
          <>
            {/* Editorial 2-column split Hero (items-stretch) */}
            <section className="grid lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-between bg-white border border-slate-200 rounded-xl p-7 sm:p-9">
                <div>
                  <p className="text-xs font-medium text-[#0F5132]">
                    UZ · NUST · MSU · HIT · CUT · AU · BUSE · GZU
                  </p>
                  <h1 className="mt-3 text-[clamp(2rem,3.6vw,3.15rem)] font-bold tracking-tight text-slate-900 leading-[1.08] text-balance">
                    Verified student housing matched to your campus and budget.
                  </h1>
                  <p className="mt-4 text-[15px] text-slate-600 leading-relaxed max-w-xl">
                    Skip unreliable WhatsApp groups and agent fees. Our hybrid recommendation engine
                    ranks verified boarding houses across Zimbabwe using 15 preference features,
                    peer cohorts, and your live shortlist signals.
                  </p>
                </div>

                <div className="mt-7 pt-6 border-t border-slate-100 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById('matches-feed');
                      el?.scrollIntoView({behavior: 'smooth'});
                    }}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors whitespace-nowrap"
                  >
                    View Top 10 Matches
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('map')}
                    className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    Open Campus Map
                  </button>
                  <PWAInstallButton />
                </div>
              </div>

              <div className="lg:col-span-6 relative rounded-xl overflow-hidden border border-slate-200 min-h-[290px]">
                <SafeImage
                  src={PHOTO_ASSETS.heroHouse}
                  alt="Verified student boarding house in Mount Pleasant Harare with solar panels"
                  className="w-full h-full object-cover lg:absolute lg:inset-0"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                {topMatch && (
                  <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4 text-white">
                    <div className="min-w-0">
                      <p className="text-xs text-emerald-200 font-mono tabular-nums">
                        #1 Best Match for {prefs.university} · {topMatch.score}% fit
                      </p>
                      <p className="text-lg font-bold truncate mt-0.5">{topMatch.listing.title}</p>
                      <p className="text-xs text-slate-200 font-mono tabular-nums">
                        {topMatch.listing.suburb} · ${topMatch.listing.pricePerHeadUsd}/head ·{' '}
                        {topMatch.listing.distanceKm.toFixed(2)} km to gate
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleInspect(topMatch)}
                      className="px-3.5 py-2 text-xs font-semibold bg-white text-slate-900 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                    >
                      Inspect
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* Full-width 4-column summary strip below hero */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
                <div className="text-xs text-slate-500">Active Campus Focus</div>
                <div className="mt-1 text-lg font-bold text-slate-900 truncate">
                  {prefs.university} · {UNIVERSITY_MAP[prefs.university].city}
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
                <div className="text-xs text-slate-500">Verified Houses Indexed</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                  {catalogListings.length} <span className="text-xs font-sans font-normal text-slate-500">across 8 campuses</span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
                <div className="text-xs text-slate-500">Hybrid ML Blend Weight</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-[#0F5132]">
                  {Math.round(currentAlpha * 100)}/{Math.round((1 - currentAlpha) * 100)}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">content / peer</span>
                </div>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl px-5 py-4">
                <div className="text-xs text-slate-500">Learning Signals Logged</div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                  {interactions.length}{' '}
                  <span className="text-xs font-sans font-normal text-slate-500">
                    ({savedIds.length} saved)
                  </span>
                </div>
              </div>
            </section>

            {/* Registration reminder banner if signed in without National ID */}
            {firebaseUser && !profile?.registered && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs sm:text-sm text-amber-950">
                  Complete your registration with your <strong>Zimbabwe National ID</strong> to
                  unlock online deposit booking and house chat.
                </p>
                <button
                  type="button"
                  onClick={() => openAuthModal('Finish adding your Zimbabwe National ID to enable bookings.')}
                  className="px-3.5 py-2 text-xs font-semibold bg-amber-900 text-white rounded-lg hover:bg-amber-950 whitespace-nowrap shrink-0"
                >
                  Add National ID
                </button>
              </div>
            )}

            {/* Hybrid ML Preference Tuner */}
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Personalize Your Recommendation Vector
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Adjust your campus, monthly budget, distance, room sharing, and utilities to
                    re-score all houses in real time.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTuner((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {showTuner ? 'Hide Controls' : 'Tune Preferences'}
                </button>
              </div>

              {showTuner && (
                <div className="p-5 space-y-5">
                  <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        University
                      </label>
                      <select
                        value={prefs.university}
                        onChange={(e) =>
                          setPrefs((p) => ({...p, university: e.target.value as UniversityCode}))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                      >
                        {UNIVERSITIES.map((u) => (
                          <option key={u.code} value={u.code}>
                            {u.code} — {u.city}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                        <span>Max Budget</span>
                        <span className="font-mono tabular-nums text-[#0F5132]">
                          ${prefs.budgetUsd}/mo
                        </span>
                      </label>
                      <input
                        type="range"
                        min={40}
                        max={220}
                        step={5}
                        value={prefs.budgetUsd}
                        onChange={(e) =>
                          setPrefs((p) => ({...p, budgetUsd: Number(e.target.value)}))
                        }
                        className="w-full accent-[#0F5132] mt-2"
                      />
                    </div>

                    <div>
                      <label className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                        <span>Max Distance</span>
                        <span className="font-mono tabular-nums text-[#0F5132]">
                          {prefs.maxDistanceKm.toFixed(1)} km
                        </span>
                      </label>
                      <input
                        type="range"
                        min={0.5}
                        max={6}
                        step={0.1}
                        value={prefs.maxDistanceKm}
                        onChange={(e) =>
                          setPrefs((p) => ({...p, maxDistanceKm: Number(e.target.value)}))
                        }
                        className="w-full accent-[#0F5132] mt-2"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Room Type
                      </label>
                      <select
                        value={prefs.preferredRoomType}
                        onChange={(e) =>
                          setPrefs((p) => ({
                            ...p,
                            preferredRoomType: e.target.value as PreferredRoomType,
                          }))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="any">Any sharing setup</option>
                        {Object.entries(ROOM_TYPE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Student Gender
                      </label>
                      <select
                        value={prefs.gender}
                        onChange={(e) =>
                          setPrefs((p) => ({...p, gender: e.target.value as UserGender}))
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                      >
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Mixed / Any</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-500 mr-1">Services:</span>
                      {SERVICES_META.map((s) => {
                        const active = prefs.wantedServices.includes(s.key);
                        return (
                          <button
                            key={s.key}
                            type="button"
                            onClick={() => toggleWantedService(s.key)}
                            className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-[#0F5132] text-white border-[#0F5132]'
                                : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900 hover:bg-slate-50'
                            }`}
                          >
                            {s.short}
                          </button>
                        );
                      })}
                    </div>

                    {rejectedIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setRejectedIds([])}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restore {rejectedIds.length} dismissed
                      </button>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Matches feed toolbar + grid/map */}
            <section id="matches-feed" className="space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-bold text-slate-900">
                    {catalogScope === 'top10'
                      ? 'Top 10 Best Matches For You'
                      : catalogScope === 'campus'
                        ? `${prefs.university} Verified Houses`
                        : 'All Verified Zimbabwe Listings'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Sorted by hybrid ML Match Score (0–99%) · Zero agent commissions
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search suburb or house..."
                    className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white w-44 sm:w-52"
                  />

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    {(
                      [
                        {id: 'top10', label: 'Top 10'},
                        {id: 'campus', label: prefs.university},
                        {id: 'all', label: 'All'},
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setCatalogScope(s.id)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          catalogScope === s.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setViewMode('grid')}
                      aria-label="Grid view"
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === 'grid' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      <LayoutGrid className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('map')}
                      aria-label="Map view"
                      className={`p-1.5 rounded-md transition-colors ${
                        viewMode === 'map' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      <MapIcon className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {loadingListings ? (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
                    >
                      <div className="aspect-[4/3] bg-slate-200" />
                      <div className="p-4 space-y-2.5">
                        <div className="h-3 bg-slate-200 rounded-sm w-1/2" />
                        <div className="h-5 bg-slate-200 rounded-sm w-3/4" />
                        <div className="h-3 bg-slate-200 rounded-sm w-full" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : viewMode === 'map' ? (
                <CampusMap
                  matches={visibleMatches}
                  activeUniversity={prefs.university}
                  maxDistanceKm={prefs.maxDistanceKm}
                  onSelectUniversity={(code) => setPrefs((p) => ({...p, university: code}))}
                  onInspectListing={handleInspect}
                />
              ) : visibleMatches.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                  <p className="text-sm font-semibold text-slate-900">No houses match that filter</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setCatalogScope('all');
                      setRejectedIds([]);
                    }}
                    className="text-xs font-semibold text-[#0F5132] hover:underline"
                  >
                    Reset search and view all houses
                  </button>
                </div>
              ) : (
                <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {visibleMatches.map((m) => {
                    const {listing, score} = m;
                    const inCompare = compareIds.includes(listing.id);
                    const topServices = listing.services
                      .slice(0, 4)
                      .map((k) => SERVICES_META.find((s) => s.key === k)?.short ?? k)
                      .join(' · ');

                    return (
                      <article
                        key={listing.id}
                        className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-150 hover:-translate-y-0.5 hover:shadow-md"
                      >
                        <button
                          type="button"
                          onClick={() => handleInspect(m)}
                          className="relative aspect-[4/3] bg-slate-100 overflow-hidden text-left w-full"
                        >
                          <SafeImage
                            src={listing.photos[0] ?? ''}
                            alt={listing.title}
                            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          />
                          <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/65 to-transparent" />
                          <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs text-white font-mono tabular-nums">
                            <span className="font-semibold">{score}% match</span>
                            <span>{listing.photos.length} photos</span>
                          </div>
                        </button>

                        <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                          <div>
                            {/* Unboxed clean metadata line (zero pills) */}
                            <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                              <span className="truncate">
                                {listing.university} · {listing.suburb} ·{' '}
                                <span className="font-mono tabular-nums">
                                  {listing.distanceKm.toFixed(2)} km
                                </span>
                              </span>
                              {listing.landlordVerified && (
                                <span className="inline-flex items-center gap-1 text-[#0F5132] font-medium shrink-0">
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                  Verified
                                </span>
                              )}
                            </div>

                            <h3 className="mt-1.5 text-base font-bold text-slate-900 leading-snug">
                              <button
                                type="button"
                                onClick={() => handleInspect(m)}
                                className="hover:text-[#0F5132] transition-colors text-left"
                              >
                                {listing.title}
                              </button>
                            </h3>

                            <p className="mt-1 text-xs text-slate-600 line-clamp-1">
                              {topServices}
                            </p>

                            <p className="mt-2 text-xs text-slate-500 line-clamp-1">
                              {m.reasons[0] || m.peerNote}
                            </p>
                          </div>

                          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                            <div>
                              <span className="text-lg font-bold font-mono tabular-nums text-slate-900">
                                ${listing.pricePerHeadUsd}
                              </span>
                              <span className="text-xs text-slate-500"> /head · </span>
                              <span className="text-xs font-mono tabular-nums text-slate-600">
                                {listing.availableBeds} open
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleToggleCompare(listing.id)}
                                title="Compare up to 3 houses"
                                className={`px-2 py-1 text-xs font-medium rounded-md border transition-colors ${
                                  inCompare
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'text-slate-600 border-slate-200 hover:bg-slate-50'
                                }`}
                              >
                                {inCompare ? 'Added' : 'Compare'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleSave(listing.id)}
                                aria-label={m.isSaved ? 'Remove from saved' : 'Save house'}
                                className={`p-1.5 rounded-md border transition-colors ${
                                  m.isSaved
                                    ? 'bg-[#0F5132] text-white border-[#0F5132]'
                                    : 'text-slate-500 border-slate-200 hover:text-slate-900'
                                }`}
                              >
                                <Bookmark className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'map' && (
          <section className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">
                Interactive Zimbabwe Campus Map
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Powered by OpenStreetMap &amp; Leaflet. Switch campuses, view your{' '}
                <span className="font-mono tabular-nums">{prefs.maxDistanceKm.toFixed(1)} km</span>{' '}
                walking ring, or click any price marker to inspect and book.
              </p>
            </div>
            <CampusMap
              matches={allMatches.filter((m) => !m.isRejected)}
              activeUniversity={prefs.university}
              maxDistanceKm={prefs.maxDistanceKm}
              onSelectUniversity={(code) => setPrefs((p) => ({...p, university: code}))}
              onInspectListing={handleInspect}
              heightClass="h-[600px]"
            />
          </section>
        )}

        {activeTab === 'bookings' && (
          <StudentBookingsView
            userId={firebaseUser?.uid ?? null}
            profile={profile}
            bookings={combinedStudentBookings}
            onRequireAuth={openAuthModal}
            onCancelLocalBooking={(id) =>
              setLocalPreviewBookings((prev) =>
                prev.map((b) => (b.id === id ? {...b, status: 'cancelled'} : b)),
              )
            }
          />
        )}

        {activeTab === 'landlord' && (
          <LandlordDashboard
            userId={firebaseUser?.uid ?? null}
            profile={profile}
            myListings={myListings}
            incomingBookings={landlordBookings}
            onRequireAuth={openAuthModal}
            onRefreshListings={() => {
              void loadPublicListings();
              void loadRoleLists();
            }}
          />
        )}

        {activeTab === 'admin' && (
          <AdminDashboard
            isAdmin={isAdmin}
            userId={firebaseUser?.uid ?? null}
            allListings={adminAllListings}
            allUsers={adminAllUsers}
            onRefresh={() => {
              void loadPublicListings();
              void loadRoleLists();
            }}
          />
        )}
      </main>

      {/* Floating Comparison Bar (when 1-3 houses selected) */}
      {compareItems.length > 0 && activeTab === 'matches' && (
        <div className="fixed bottom-4 right-4 z-40 bg-slate-900 text-white rounded-xl shadow-xl px-4 py-3 flex items-center gap-4">
          <div className="text-xs">
            <span className="font-semibold">{compareItems.length} / 3</span> selected to compare
          </div>
          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#0F5132] hover:bg-[#146c43] text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Columns3 className="w-3.5 h-3.5" />
            Compare Side by Side
          </button>
          <button
            type="button"
            onClick={() => setCompareIds([])}
            aria-label="Clear comparison selection"
            className="text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Clean quiet footer */}
      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div>
            <span className="font-display font-bold text-slate-900">VarsityNest</span>
            <span className="mx-2">·</span>
            <span>Verified Zimbabwe Student Accommodation</span>
          </div>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('landlord')}
              className="hover:text-slate-900 transition-colors"
            >
              List a Property
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('map')}
              className="hover:text-slate-900 transition-colors"
            >
              Campus Map
            </button>
            <PWAInstallButton />
          </div>
        </div>
      </footer>

      {/* Modals */}
      <AuthRegistrationModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        firebaseUser={firebaseUser}
        profile={profile}
        defaultUniversity={prefs.university}
        defaultBudget={prefs.budgetUsd}
        defaultMaxDistance={prefs.maxDistanceKm}
        promptReason={authPromptReason}
        onProfileSaved={(saved) => {
          setProfile(saved);
          setPrefs({
            university: saved.university,
            budgetUsd: saved.budgetUsd,
            maxDistanceKm: saved.maxDistanceKm,
            gender: saved.gender,
            preferredRoomType: saved.preferredRoomType,
            wantedServices: saved.wantedServices,
          });
        }}
      />

      <PropertyDetailModal
        match={inspectedMatch}
        onClose={() => setInspectedListingId(null)}
        isSignedIn={Boolean(firebaseUser)}
        emailVerified={Boolean(firebaseUser?.emailVerified)}
        profile={profile}
        onRequireRegistration={(reason) => {
          setInspectedListingId(null);
          openAuthModal(reason);
        }}
        onToggleSave={handleToggleSave}
        onReject={handleReject}
        onSubmitBooking={handleSubmitBooking}
      />

      <ComparisonModal
        items={compareItems}
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        onRemove={(id) => setCompareIds((prev) => prev.filter((x) => x !== id))}
        onInspect={handleInspect}
      />

      <OfflineIndicator />
    </div>
  );
}
