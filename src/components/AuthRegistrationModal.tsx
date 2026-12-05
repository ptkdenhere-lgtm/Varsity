import React, {useEffect, useState} from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {doc, serverTimestamp, setDoc, updateDoc} from 'firebase/firestore';
import {X} from 'lucide-react';
import {
  ROOM_TYPE_LABELS,
  SERVICES_META,
  UNIVERSITIES,
  ZIM_NATIONAL_ID_REGEX,
} from '../data/zimbabweData';
import {auth, db, googleProvider, handleFirestoreError, OperationType} from '../lib/firebase';
import {
  AccountRole,
  PreferredRoomType,
  ServiceKey,
  UniversityCode,
  UserGender,
  UserProfile,
} from '../types';

interface AuthRegistrationModalProps {
  open: boolean;
  onClose: () => void;
  firebaseUser: User | null;
  profile: UserProfile | null;
  defaultUniversity: UniversityCode;
  defaultBudget: number;
  defaultMaxDistance: number;
  promptReason?: string;
  onProfileSaved: (saved: UserProfile) => void;
}

export const AuthRegistrationModal: React.FC<AuthRegistrationModalProps> = ({
  open,
  onClose,
  firebaseUser,
  profile,
  defaultUniversity,
  defaultBudget,
  defaultMaxDistance,
  promptReason,
  onProfileSaved,
}) => {
  const [authMode, setAuthMode] = useState<'google' | 'signin' | 'signup'>('google');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Registration details
  const [displayName, setDisplayName] = useState('');
  const [nationalId, setNationalId] = useState('');
  const [phone, setPhone] = useState('');
  const [accountRole, setAccountRole] = useState<AccountRole>('student');
  const [gender, setGender] = useState<UserGender>('female');
  const [university, setUniversity] = useState<UniversityCode>(defaultUniversity);
  const [budgetUsd, setBudgetUsd] = useState<number>(defaultBudget);
  const [maxDistanceKm, setMaxDistanceKm] = useState<number>(defaultMaxDistance);
  const [preferredRoomType, setPreferredRoomType] = useState<PreferredRoomType>('twin');
  const [wantedServices, setWantedServices] = useState<ServiceKey[]>([
    'wifi',
    'solar',
    'borehole',
    'security',
  ]);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    if (profile) {
      setDisplayName(profile.displayName);
      setNationalId(profile.nationalId);
      setPhone(profile.phone);
      setAccountRole(profile.accountRole);
      setGender(profile.gender);
      setUniversity(profile.university);
      setBudgetUsd(profile.budgetUsd);
      setMaxDistanceKm(profile.maxDistanceKm);
      setPreferredRoomType(profile.preferredRoomType);
      setWantedServices(profile.wantedServices);
    } else if (firebaseUser) {
      setDisplayName(firebaseUser.displayName || '');
      setEmail(firebaseUser.email || '');
      setUniversity(defaultUniversity);
      setBudgetUsd(defaultBudget);
      setMaxDistanceKm(defaultMaxDistance);
    }
  }, [open, profile, firebaseUser, defaultUniversity, defaultBudget, defaultMaxDistance]);

  if (!open) return null;

  const toggleService = (key: ServiceKey) => {
    setWantedServices((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key].slice(0, 8),
    );
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (authMode === 'signin') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName.trim()) {
          await updateProfile(cred.user, {displayName: displayName.trim()});
        }
        await sendEmailVerification(cred.user);
        setNotice(
          'Account created. Check your inbox to verify your email before submitting bookings or listings.',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Authentication failed.';
      if (msg.includes('operation-not-allowed')) {
        setError(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method). Use Google Sign-In or enable it in your Firebase project.',
        );
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setError('');
    setNotice('');

    const cleanName = displayName.trim();
    const cleanPhone = phone.trim();
    const cleanNationalId = nationalId.trim().toUpperCase();

    if (cleanName.length < 2 || cleanName.length > 80) {
      setError('Enter your full name (2 to 80 characters).');
      return;
    }
    if (!ZIM_NATIONAL_ID_REGEX.test(cleanNationalId)) {
      setError('Enter a valid Zimbabwe National ID (format XX-XXXXXXX-X-XX, e.g. 63-2048192-A-42).');
      return;
    }
    if (cleanPhone.length < 7 || cleanPhone.length > 24) {
      setError('Enter a valid phone or WhatsApp number.');
      return;
    }
    if (!firebaseUser.emailVerified) {
      setError(
        'Please verify your email address first (or sign in with Google, which verifies automatically).',
      );
      return;
    }

    setBusy(true);
    const userPath = `users/${firebaseUser.uid}`;
    try {
      const ref = doc(db, 'users', firebaseUser.uid);
      const baseData = {
        uid: firebaseUser.uid,
        displayName: cleanName,
        email: (firebaseUser.email || email).trim().slice(0, 180),
        phone: cleanPhone,
        nationalId: cleanNationalId,
        accountRole,
        gender,
        university,
        budgetUsd: Math.max(25, Math.min(600, Number(budgetUsd) || 100)),
        maxDistanceKm: Math.max(0.2, Math.min(15, Number(maxDistanceKm) || 2)),
        preferredRoomType,
        wantedServices: wantedServices.slice(0, 8),
        registered: true,
        updatedAt: serverTimestamp(),
      };

      if (profile) {
        await updateDoc(ref, baseData);
        onProfileSaved({
          ...profile,
          ...baseData,
        });
      } else {
        await setDoc(ref, {
          ...baseData,
          landlordVerified: false,
          createdAt: serverTimestamp(),
        });
        onProfileSaved({
          ...baseData,
          landlordVerified: false,
        });
      }
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, profile ? OperationType.UPDATE : OperationType.CREATE, userPath);
      } catch (wrapped) {
        setError(wrapped instanceof Error ? wrapped.message : 'Could not save profile.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-xl shadow-2xl my-8 overflow-hidden">
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200">
          <div>
            <h2 id="auth-modal-title" className="text-xl font-bold text-slate-900">
              {firebaseUser
                ? profile
                  ? 'Account & National ID Profile'
                  : 'Complete Your Registration'
                : 'Sign In to VarsityNest'}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {promptReason ||
                (firebaseUser
                  ? 'A verified Zimbabwe National ID is required before booking a house or listing property.'
                  : 'Register with your details and National ID to book beds, join house chat, or list rooms.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-5">
          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
              {notice}
            </div>
          )}

          {!firebaseUser ? (
            <div className="space-y-5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleGoogleSignIn()}
                className="w-full py-2.5 px-4 flex items-center justify-center gap-3 text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors disabled:opacity-60"
              >
                Continue with Google
              </button>

              <div className="flex items-center gap-3 text-xs text-slate-400">
                <div className="h-px flex-1 bg-slate-200" />
                <span>or use email &amp; password</span>
                <div className="h-px flex-1 bg-slate-200" />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setAuthMode('signin')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    authMode === 'signin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Email Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('signup')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                    authMode === 'signup' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={(e) => void handleEmailAuth(e)} className="space-y-3.5">
                {authMode === 'signup' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Full name
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Tariro Mupfumi"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 px-4 text-sm font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-60"
                >
                  {authMode === 'signup' ? 'Create Account' : 'Sign In with Email'}
                </button>
              </form>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                <div className="min-w-0">
                  <span className="text-slate-500">Signed in as </span>
                  <span className="font-medium text-slate-900 truncate">{firebaseUser.email}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void signOut(auth)}
                  className="text-slate-600 hover:text-red-700 font-medium whitespace-nowrap shrink-0"
                >
                  Sign out
                </button>
              </div>

              {!firebaseUser.emailVerified && (
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <span>Email verification pending. Check your inbox and reload.</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await sendEmailVerification(firebaseUser);
                      setNotice('Verification email resent.');
                    }}
                    className="font-semibold underline whitespace-nowrap shrink-0"
                  >
                    Resend
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  I am registering as
                </label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-lg">
                  {(['student', 'landlord'] as AccountRole[]).map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => setAccountRole(role)}
                      className={`py-2 text-xs font-semibold rounded-md capitalize transition-colors ${
                        accountRole === role ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                      }`}
                    >
                      {role}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="e.g. Nyasha Chikomo"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Zimbabwe National ID
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={20}
                    value={nationalId}
                    onChange={(e) => setNationalId(e.target.value.toUpperCase())}
                    placeholder="63-2048192-A-42"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white text-slate-900"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">Format: XX-XXXXXXX-X-XX</p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone / WhatsApp
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={24}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+263 77 123 4567"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as UserGender)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  >
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other / Prefer not to say</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Primary University
                  </label>
                  <select
                    value={university}
                    onChange={(e) => setUniversity(e.target.value as UniversityCode)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  >
                    {UNIVERSITIES.map((u) => (
                      <option key={u.code} value={u.code}>
                        {u.code} — {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Room Type
                  </label>
                  <select
                    value={preferredRoomType}
                    onChange={(e) => setPreferredRoomType(e.target.value as PreferredRoomType)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-900"
                  >
                    <option value="any">Any room setup</option>
                    {Object.entries(ROOM_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Monthly Budget (USD)</span>
                    <span className="font-mono tabular-nums text-[#0F5132]">${budgetUsd}/mo</span>
                  </label>
                  <input
                    type="range"
                    min={40}
                    max={250}
                    step={5}
                    value={budgetUsd}
                    onChange={(e) => setBudgetUsd(Number(e.target.value))}
                    className="w-full accent-[#0F5132]"
                  />
                </div>
                <div>
                  <label className="flex justify-between text-xs font-medium text-slate-700 mb-1">
                    <span>Max Distance to Gate</span>
                    <span className="font-mono tabular-nums text-[#0F5132]">
                      {maxDistanceKm.toFixed(1)} km
                    </span>
                  </label>
                  <input
                    type="range"
                    min={0.5}
                    max={6}
                    step={0.1}
                    value={maxDistanceKm}
                    onChange={(e) => setMaxDistanceKm(Number(e.target.value))}
                    className="w-full accent-[#0F5132]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Essential Services (used by ML matcher)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  {SERVICES_META.map((s) => {
                    const active = wantedServices.includes(s.key);
                    return (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => toggleService(s.key)}
                        className={`px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors text-left truncate ${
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

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 text-sm font-semibold text-white bg-[#0F5132] rounded-lg hover:bg-[#0B3D26] transition-colors disabled:opacity-60"
                >
                  {busy ? 'Saving...' : profile ? 'Update Profile' : 'Complete Registration'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
