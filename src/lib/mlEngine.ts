import {SERVICES_META} from '../data/zimbabweData';
import {
  Listing,
  MatchBreakdown,
  ServiceKey,
  StudentPreferences,
  UniversityCode,
  UserInteraction,
} from '../types';

const SERVICE_KEYS: ServiceKey[] = SERVICES_META.map((s) => s.key);

// University peer-cohort benchmark preference vectors (price sensitivity, walkability, top amenity weights)
const COHORT_PROFILES: Record<
  UniversityCode,
  {
    idealBudget: number;
    idealDistance: number;
    topAmenities: ServiceKey[];
    popularRoomTypes: Record<string, number>;
    label: string;
  }
> = {
  UZ: {
    idealBudget: 115,
    idealDistance: 1.2,
    topAmenities: ['wifi', 'solar', 'borehole', 'security'],
    popularRoomTypes: {twin: 0.94, single: 0.86, shared3: 0.72, shared4: 0.55},
    label: 'UZ Mount Pleasant & Groombridge peers',
  },
  NUST: {
    idealBudget: 95,
    idealDistance: 1.3,
    topAmenities: ['wifi', 'solar', 'borehole', 'study'],
    popularRoomTypes: {twin: 0.95, single: 0.84, shared3: 0.7, shared4: 0.52},
    label: 'NUST Selborne & Matsheumhlope peers',
  },
  MSU: {
    idealBudget: 65,
    idealDistance: 1.0,
    topAmenities: ['wifi', 'borehole', 'solar', 'kitchen'],
    popularRoomTypes: {twin: 0.96, shared3: 0.86, single: 0.72, shared4: 0.65},
    label: 'MSU Senga & Nehosho peers',
  },
  HIT: {
    idealBudget: 105,
    idealDistance: 1.1,
    topAmenities: ['wifi', 'solar', 'study', 'security'],
    popularRoomTypes: {twin: 0.94, single: 0.85, shared3: 0.71, shared4: 0.55},
    label: 'HIT Belvedere engineering peers',
  },
  CUT: {
    idealBudget: 72,
    idealDistance: 1.2,
    topAmenities: ['wifi', 'borehole', 'solar', 'security'],
    popularRoomTypes: {twin: 0.93, shared3: 0.82, single: 0.75, shared4: 0.6},
    label: 'CUT Mzari & Cold Stream peers',
  },
  AU: {
    idealBudget: 95,
    idealDistance: 1.5,
    topAmenities: ['wifi', 'solar', 'borehole', 'study'],
    popularRoomTypes: {single: 0.93, twin: 0.89, shared3: 0.68, shared4: 0.5},
    label: 'Africa University Fairview peers',
  },
  BUSE: {
    idealBudget: 62,
    idealDistance: 1.0,
    topAmenities: ['wifi', 'borehole', 'solar', 'laundry'],
    popularRoomTypes: {twin: 0.94, shared3: 0.83, single: 0.74, shared4: 0.6},
    label: 'BUSE Aerodrome & Chiwaridzo peers',
  },
  GZU: {
    idealBudget: 70,
    idealDistance: 1.1,
    topAmenities: ['wifi', 'borehole', 'solar', 'security'],
    popularRoomTypes: {twin: 0.95, shared3: 0.82, single: 0.76, shared4: 0.58},
    label: 'GZU Rhodene & Eastvale peers',
  },
};

// 15-feature weighted vector:
// [campus, budget, distance, roomType, gender, verified, availability, ...8 amenities]
const FEATURE_WEIGHTS = [
  2.2, // campus alignment
  1.9, // budget fit
  1.6, // distance fit
  1.1, // room type fit
  1.5, // gender compatibility
  0.85, // verified landlord
  0.55, // bed availability
  1.0, // wifi
  0.95, // solar
  0.95, // borehole
  0.85, // security
  0.65, // furnished
  0.6, // kitchen
  0.45, // laundry
  0.65, // study
];

function computeBudgetFit(price: number, budget: number): number {
  const safeBudget = Math.max(25, budget);
  if (price <= safeBudget) {
    // Slight bonus for being comfortably within budget without over-penalizing quality
    const ratio = price / safeBudget;
    return Math.min(1, 0.88 + 0.12 * (1 - Math.abs(ratio - 0.82)));
  }
  const overRatio = (price - safeBudget) / safeBudget;
  return Math.exp(-3.1 * overRatio * overRatio - 0.9 * overRatio);
}

function computeDistanceFit(distanceKm: number, maxDistanceKm: number): number {
  const safeMax = Math.max(0.3, maxDistanceKm);
  if (distanceKm <= safeMax) {
    return 0.82 + 0.18 * (1 - distanceKm / safeMax);
  }
  const excess = distanceKm - safeMax;
  return Math.exp(-0.62 * excess);
}

function computeRoomFit(listingRoom: Listing['roomType'], preferred: StudentPreferences['preferredRoomType']): number {
  if (preferred === 'any') return 0.92;
  if (listingRoom === preferred) return 1.0;
  const order = ['single', 'twin', 'shared3', 'shared4'];
  const diff = Math.abs(order.indexOf(listingRoom) - order.indexOf(preferred));
  if (diff === 1) return 0.62;
  if (diff === 2) return 0.35;
  return 0.18;
}

function computeGenderFit(policy: Listing['genderPolicy'], studentGender: StudentPreferences['gender']): number {
  if (policy === 'mixed') return 0.94;
  if (studentGender === 'other') return 0.55;
  if (policy === studentGender) return 1.0;
  return 0.0;
}

function weightedCosine(a: number[], b: number[], weights: number[]): number {
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    const w = weights[i] ?? 1;
    const wa = a[i] * w;
    const wb = b[i] * w;
    dot += wa * wb;
    magA += wa * wa;
    magB += wb * wb;
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function buildListingItemVector(listing: Listing): number[] {
  const roomIndex = {single: 1, twin: 0.7, shared3: 0.4, shared4: 0.2}[listing.roomType];
  const priceNorm = Math.max(0, Math.min(1, 1 - (listing.pricePerHeadUsd - 40) / 180));
  const distNorm = Math.max(0, Math.min(1, 1 - listing.distanceKm / 6));
  const amenityVec = SERVICE_KEYS.map((k) => (listing.services.includes(k) ? 1 : 0));
  return [priceNorm, distNorm, roomIndex, listing.landlordVerified ? 1 : 0.2, ...amenityVec];
}

function itemSimilarity(a: Listing, b: Listing): number {
  const va = buildListingItemVector(a);
  const vb = buildListingItemVector(b);
  const uniBonus = a.university === b.university ? 0.12 : -0.15;
  let dot = 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < va.length; i++) {
    dot += va[i] * vb[i];
    ma += va[i] * va[i];
    mb += vb[i] * vb[i];
  }
  const cos = ma && mb ? dot / (Math.sqrt(ma) * Math.sqrt(mb)) : 0;
  return Math.max(0, Math.min(1, cos + uniBonus));
}

export function scoreListingsWithHybridML(
  listings: Listing[],
  prefs: StudentPreferences,
  interactions: UserInteraction[],
  savedIds: Set<string>,
  rejectedIds: Set<string>,
  bookedIds: Set<string>,
): MatchBreakdown[] {
  const listingById = new Map(listings.map((l) => [l.id, l]));
  // Dynamic blend weight alpha: shifts from 0.74 (cold start) -> 0.56 (warm collaborative)
  const interactionCount = interactions.length;
  const alpha = Math.max(0.56, 0.74 - Math.min(18, interactionCount) * 0.01);

  const studentVecBase = [
    1, // wants target university
    1, // wants within budget
    1, // wants within distance
    1, // wants preferred room type
    1, // wants compatible gender policy
    1, // prefers verified landlord
    1, // prefers available beds
    ...SERVICE_KEYS.map((k) => (prefs.wantedServices.includes(k) ? 1 : 0.25)),
  ];

  const positiveRefs = listings.filter((l) => savedIds.has(l.id) || bookedIds.has(l.id));
  const cohort = COHORT_PROFILES[prefs.university];

  const results: MatchBreakdown[] = listings.map((listing) => {
    const campusMatch = listing.university === prefs.university ? 1 : 0.08;
    const budgetFit = computeBudgetFit(listing.pricePerHeadUsd, prefs.budgetUsd);
    const distanceFit = computeDistanceFit(listing.distanceKm, prefs.maxDistanceKm);
    const roomFit = computeRoomFit(listing.roomType, prefs.preferredRoomType);
    const genderFit = computeGenderFit(listing.genderPolicy, prefs.gender);
    const trustFit = listing.landlordVerified ? 1 : 0.22;
    const availRatio = listing.totalBeds > 0 ? Math.min(1, listing.availableBeds / Math.max(1, listing.totalBeds)) : 0;
    const availFit = listing.availableBeds > 0 ? 0.55 + 0.45 * availRatio : 0.05;

    const amenityHits = prefs.wantedServices.filter((s) => listing.services.includes(s));
    const amenityFit =
      prefs.wantedServices.length > 0
        ? amenityHits.length / prefs.wantedServices.length
        : Math.min(1, listing.services.length / 6);

    const listingVec = [
      campusMatch,
      budgetFit,
      distanceFit,
      roomFit,
      genderFit,
      trustFit,
      availFit,
      ...SERVICE_KEYS.map((k) => (listing.services.includes(k) ? 1 : 0)),
    ];

    let contentRaw = weightedCosine(studentVecBase, listingVec, FEATURE_WEIGHTS);
    // Apply hard guardrails for wrong campus, mismatched single-gender policy, or zero beds
    if (listing.university !== prefs.university) contentRaw *= 0.42;
    if (genderFit === 0) contentRaw *= 0.25;
    if (listing.availableBeds <= 0) contentRaw *= 0.65;
    // Scale to crisp 0..100
    const contentScore = Math.round(Math.max(4, Math.min(99, contentRaw * 100)));

    // Collaborative filtering: university peer cohort + overlap with student's saved/booked homes
    const targetCohort = COHORT_PROFILES[listing.university];
    const cohortBudget = computeBudgetFit(listing.pricePerHeadUsd, targetCohort.idealBudget);
    const cohortDist = computeDistanceFit(listing.distanceKm, targetCohort.idealDistance);
    const cohortAmenity =
      targetCohort.topAmenities.filter((a) => listing.services.includes(a)).length /
      targetCohort.topAmenities.length;
    const cohortRoom = targetCohort.popularRoomTypes[listing.roomType] ?? 0.7;
    let cohortScore =
      0.32 * cohortBudget + 0.24 * cohortDist + 0.28 * cohortAmenity + 0.16 * cohortRoom;
    if (listing.university !== prefs.university) cohortScore *= 0.52;
    if (listing.landlordVerified) cohortScore = Math.min(1, cohortScore + 0.05);

    let peerOverlap = cohortScore;
    if (positiveRefs.length > 0) {
      const sims = positiveRefs
        .filter((ref) => ref.id !== listing.id)
        .map((ref) => itemSimilarity(listing, ref));
      if (sims.length > 0) {
        const avgSim = sims.reduce((acc, v) => acc + v, 0) / sims.length;
        peerOverlap = 0.55 * cohortScore + 0.45 * avgSim;
      }
    }
    const collabScore = Math.round(Math.max(8, Math.min(99, peerOverlap * 100)));

    // Online feedback loop propagation
    let feedbackAdj = 0;
    for (const inter of interactions) {
      if (inter.listingId === listing.id) {
        feedbackAdj += inter.weight * 8.5;
      } else {
        const ref = listingById.get(inter.listingId);
        if (ref) {
          const sim = itemSimilarity(listing, ref);
          if (sim > 0.62) {
            feedbackAdj += inter.weight * (sim - 0.55) * 6.5;
          }
        }
      }
    }
    if (rejectedIds.has(listing.id)) feedbackAdj -= 24;
    if (savedIds.has(listing.id)) feedbackAdj += 4;
    const feedbackDelta = Math.round(Math.max(-28, Math.min(12, feedbackAdj)));

    const blended = alpha * contentScore + (1 - alpha) * collabScore + feedbackDelta;
    const score = Math.round(Math.max(5, Math.min(99, blended)));

    // Explainable reasons
    const reasons: string[] = [];
    const warnings: string[] = [];

    if (listing.university === prefs.university) {
      if (listing.distanceKm <= prefs.maxDistanceKm) {
        reasons.push(`${listing.distanceKm.toFixed(2)} km from ${listing.university} gate (within your ${prefs.maxDistanceKm} km radius)`);
      } else {
        warnings.push(`${(listing.distanceKm - prefs.maxDistanceKm).toFixed(1)} km beyond your preferred walk radius`);
      }
    } else {
      warnings.push(`Located near ${listing.university}, not ${prefs.university}`);
    }

    if (listing.pricePerHeadUsd <= prefs.budgetUsd) {
      const savings = prefs.budgetUsd - listing.pricePerHeadUsd;
      reasons.push(
        savings > 0
          ? `$${listing.pricePerHeadUsd}/head saves $${savings}/mo under your $${prefs.budgetUsd} budget`
          : `$${listing.pricePerHeadUsd}/head matches your $${prefs.budgetUsd} budget`,
      );
    } else {
      warnings.push(`Over budget by $${listing.pricePerHeadUsd - prefs.budgetUsd}/mo`);
    }

    if (prefs.wantedServices.length > 0 && amenityHits.length > 0) {
      const names = amenityHits
        .slice(0, 3)
        .map((k) => SERVICES_META.find((m) => m.key === k)?.short ?? k)
        .join(', ');
      reasons.push(`Matches ${amenityHits.length}/${prefs.wantedServices.length} wanted services (${names})`);
    }

    if (listing.landlordVerified) {
      reasons.push('Verified landlord identity and approved property');
    } else {
      warnings.push('Landlord verification pending');
    }

    if (genderFit === 0) {
      warnings.push(`${listing.genderPolicy === 'female' ? 'Female-only' : 'Male-only'} house policy`);
    }

    if (listing.availableBeds <= 0) {
      warnings.push('Currently full (0 beds open)');
    }

    let peerNote = `Aligned with ${cohort.label}`;
    if (positiveRefs.length > 0 && !savedIds.has(listing.id)) {
      const closest = positiveRefs
        .map((r) => ({r, sim: itemSimilarity(listing, r)}))
        .sort((x, y) => y.sim - x.sim)[0];
      if (closest && closest.sim > 0.72) {
        peerNote = `Similar profile to ${closest.r.title} (${Math.round(closest.sim * 100)}% overlap)`;
      }
    } else if (listing.university === prefs.university) {
      const topHit = cohort.topAmenities.filter((a) => listing.services.includes(a));
      if (topHit.length >= 3) {
        peerNote = `High uptake among ${listing.university} students seeking WiFi, solar & borehole`;
      }
    }

    return {
      listing,
      score,
      contentScore,
      collabScore,
      feedbackDelta,
      alpha,
      featureMatches: {
        budgetFit: Math.round(budgetFit * 100),
        distanceFit: Math.round(distanceFit * 100),
        amenityFit: Math.round(amenityFit * 100),
        roomFit: Math.round(roomFit * 100),
        trustFit: Math.round(trustFit * 100),
      },
      reasons: reasons.slice(0, 3),
      warnings,
      peerNote,
      isSaved: savedIds.has(listing.id),
      isRejected: rejectedIds.has(listing.id),
      isBooked: bookedIds.has(listing.id),
    };
  });

  return results.sort((a, b) => {
    if (a.isRejected !== b.isRejected) return a.isRejected ? 1 : -1;
    return b.score - a.score;
  });
}

export const INTERACTION_WEIGHTS: Record<UserInteraction['action'], number> = {
  view: 0.15,
  save: 0.65,
  book: 1.0,
  reject: -0.85,
};
