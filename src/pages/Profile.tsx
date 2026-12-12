import React, { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../context/AuthContext';
import { useWatchlist } from '../hooks/useWatchlist';
import { useAuctions } from '../hooks/useAuctions';
import { authFetch, API_BASE_URL as API } from '../services/api';
import { resolveMediaUrl } from '../services/auctionService';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, Navigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import {
  User, Mail, Phone, MapPin, Shield, Heart, Gavel, Trophy,
  Edit2, Plus, Trash2, Check, ChevronRight, Loader2,
  Clock, TrendingUp, Package, Home, Briefcase, AlertCircle,
  Save, ArrowRight, BarChart2, BadgeCheck, ExternalLink, Sparkles,
} from 'lucide-react';

// ── Helpers ───────────────────────────────────────────────────────────────────

function fmt(amount: number | string) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number(amount));
}

function timeLeft(end: string) {
  const diff = new Date(end).getTime() - Date.now();
  if (diff <= 0) return 'Ended';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (h > 48) return `${Math.floor(h / 24)}d left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}

function maskPhone(phone: string) {
  if (!phone || phone.length < 6) return phone;
  return phone.slice(0, 3) + ' XXXXX ' + phone.slice(-2);
}

function completionScore(profile: ProfileData | null): {
  pct: number;
  items: { label: string; done: boolean; required: boolean; targetTab: Tab }[];
} {
  const items: { label: string; done: boolean; required: boolean; targetTab: Tab }[] = [
    { label: 'Username', done: !!profile?.username, required: true, targetTab: 'info' },
    { label: 'Email', done: !!profile?.email, required: true, targetTab: 'info' },
    { label: 'First Name', done: !!profile?.first_name, required: false, targetTab: 'info' },
    { label: 'Phone Number', done: !!profile?.phone, required: false, targetTab: 'info' },
    { label: 'Delivery Address', done: (profile?.total_addresses ?? 0) > 0, required: false, targetTab: 'addresses' },
  ];
  const done = items.filter(i => i.done).length;
  return { pct: Math.round((done / items.length) * 100), items };
}

type Tab = 'overview' | 'info' | 'addresses' | 'bids' | 'history' | 'won' | 'watchlist' | 'security';

interface Address {
  id: number;
  full_name: string;
  address_line_1: string;
  address_line_2?: string;
  city: string;
  state: string;
  postal_code: string;
  country: string;
  phone: string;
  address_type: 'home' | 'work' | 'other';
  is_default: boolean;
}

interface BidRecord {
  id: number;
  amount: string;
  timestamp: string;
  auction_item: number;
  auction_title: string;
  auction_image_url: string;
  auction_end_time: string;
  auction_status: string;
  auction_current_highest_bid: string;
}

interface ProfileData {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  role: string;
  phone: string | null;
  avatar_url: string | null;
  total_bids: number;
  total_addresses: number;
  verification_status?: string;
  business_name?: string | null;
  business_registration_number?: string | null;
}

// ── Sub-components ────────────────────────────────────────────────────────────

const Section: React.FC<{ title: string; subtitle?: string; children: React.ReactNode; action?: React.ReactNode }> = ({
  title,
  subtitle,
  children,
  action,
}) => (
  <div className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 mb-5 shadow-sm">
    <div className="flex items-center justify-between gap-4 mb-5 flex-wrap">
      <div>
        <h3 className="m-0 text-[var(--text-main)] font-bold text-base tracking-tight">{title}</h3>
        {subtitle && <p className="m-0 mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
);

const EmptyState: React.FC<{ icon: React.ReactNode; title: string; subtitle: string; action?: React.ReactNode }> = ({
  icon,
  title,
  subtitle,
  action,
}) => (
  <div className="flex flex-col items-center justify-center py-12 px-6 text-center">
    <div className="w-16 h-16 rounded-2xl bg-[var(--elevated)] border border-[var(--border)] flex items-center justify-center mb-4">
      {icon}
    </div>
    <h3 className="text-[var(--text-main)] text-lg font-bold m-0 mb-1.5">{title}</h3>
    <p className="text-[var(--text-muted)] max-w-xs leading-relaxed m-0 mb-5 text-sm">{subtitle}</p>
    {action}
  </div>
);

type PillVariant = 'success' | 'warning' | 'primary' | 'danger' | 'muted';

const Pill: React.FC<{ children: React.ReactNode; variant?: PillVariant }> = ({
  children,
  variant = 'primary',
}) => {
  const styles: Record<PillVariant, string> = {
    success: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25',
    warning: 'bg-amber-500/10 text-amber-400 border-amber-500/25',
    danger: 'bg-red-500/10 text-red-400 border-red-500/25',
    muted: 'bg-[var(--elevated)] text-[var(--text-muted)] border-[var(--border)]',
    primary: 'bg-[var(--primary)]/10 text-[var(--primary)] border-[var(--primary)]/25',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide border ${styles[variant]}`}
    >
      {children}
    </span>
  );
};

// ── ADDRESS FORM ──────────────────────────────────────────────────────────────

const EMPTY_ADDR = {
  full_name: '',
  address_line_1: '',
  address_line_2: '',
  city: '',
  state: '',
  postal_code: '',
  country: 'India',
  phone: '',
  address_type: 'home' as 'home' | 'work' | 'other',
  is_default: false,
};

const inputClass =
  'w-full px-3.5 py-2.5 bg-[var(--bg)] border border-[var(--border)] rounded-xl text-[var(--text-main)] text-sm outline-none transition-all focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 placeholder:text-[var(--text-muted)]/60';
const labelClass =
  'block text-[var(--text-muted)] text-[11px] font-bold uppercase tracking-wider mb-1.5';

const AddressForm: React.FC<{
  initial?: Partial<Address>;
  onSave: (data: any) => Promise<void>;
  onCancel: () => void;
}> = ({ initial, onSave, onCancel }) => {
  const [form, setForm] = useState({ ...EMPTY_ADDR, ...initial });
  const [saving, setSaving] = useState(false);
  const set = (k: string, v: any) => setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !form.full_name.trim() ||
      !form.address_line_1.trim() ||
      !form.city.trim() ||
      !form.state.trim() ||
      !form.postal_code.trim() ||
      !form.phone.trim()
    ) {
      toast.error('Please fill all required fields');
      return;
    }
    setSaving(true);
    await onSave(form);
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} className="grid gap-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Full Name *</label>
          <input
            className={inputClass}
            value={form.full_name}
            onChange={e => set('full_name', e.target.value)}
            placeholder="Full name"
          />
        </div>
        <div>
          <label className={labelClass}>Phone *</label>
          <input
            className={inputClass}
            value={form.phone}
            onChange={e => set('phone', e.target.value)}
            placeholder="+91 XXXXX XXXXX"
          />
        </div>
      </div>

      <div>
        <label className={labelClass}>Address Line 1 *</label>
        <input
          className={inputClass}
          value={form.address_line_1}
          onChange={e => set('address_line_1', e.target.value)}
          placeholder="Street address"
        />
      </div>

      <div>
        <label className={labelClass}>Address Line 2</label>
        <input
          className={inputClass}
          value={form.address_line_2 || ''}
          onChange={e => set('address_line_2', e.target.value)}
          placeholder="Apt, suite, etc. (optional)"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label className={labelClass}>City *</label>
          <input
            className={inputClass}
            value={form.city}
            onChange={e => set('city', e.target.value)}
            placeholder="City"
          />
        </div>
        <div>
          <label className={labelClass}>State *</label>
          <input
            className={inputClass}
            value={form.state}
            onChange={e => set('state', e.target.value)}
            placeholder="State"
          />
        </div>
        <div>
          <label className={labelClass}>PIN Code *</label>
          <input
            className={inputClass}
            value={form.postal_code}
            onChange={e => set('postal_code', e.target.value)}
            placeholder="560001"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className={labelClass}>Country</label>
          <input
            className={inputClass}
            value={form.country}
            onChange={e => set('country', e.target.value)}
          />
        </div>
        <div>
          <label className={labelClass}>Address Type</label>
          <select
            className={`${inputClass} cursor-pointer`}
            value={form.address_type}
            onChange={e => set('address_type', e.target.value)}
          >
            <option value="home">Home</option>
            <option value="work">Work</option>
            <option value="other">Other</option>
          </select>
        </div>
      </div>

      <label className="flex items-center gap-2.5 cursor-pointer text-[var(--text-main)] text-sm font-medium select-none">
        <input
          type="checkbox"
          checked={form.is_default}
          onChange={e => set('is_default', e.target.checked)}
          className="w-4 h-4 accent-[var(--primary)] rounded cursor-pointer"
        />
        Set as default delivery address
      </label>

      <div className="flex gap-3 justify-end pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="px-5 py-2.5 bg-transparent border border-[var(--border)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-[var(--elevated)] cursor-pointer text-sm font-semibold transition-colors"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white rounded-xl cursor-pointer text-sm font-bold flex items-center gap-2 border-none shadow-md shadow-[var(--primary)]/20 disabled:opacity-60 disabled:cursor-not-allowed transition-all"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {saving ? 'Saving…' : 'Save Address'}
        </button>
      </div>
    </form>
  );
};

// ── Thumbnail helper ──────────────────────────────────────────────────────────

const AuctionThumb: React.FC<{ src?: string; alt?: string }> = ({ src, alt = '' }) => {
  const [failed, setFailed] = useState(false);
  const resolved = resolveMediaUrl(src);
  return (
    <div className="w-16 h-16 rounded-xl bg-[var(--elevated)] border border-[var(--border)] overflow-hidden shrink-0 flex items-center justify-center">
      {resolved && !failed ? (
        <img
          src={resolved}
          alt={alt}
          className="w-full h-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Package className="w-6 h-6 text-[var(--text-muted)] opacity-60" />
      )}
    </div>
  );
};

// ── MAIN PAGE ─────────────────────────────────────────────────────────────────

export const ProfilePage: React.FC = () => {
  const { user } = useAuth();
  const { auctions } = useAuctions();
  const { watchlist, toggleWatchlist } = useWatchlist();

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [profileData, setProfileData] = useState<ProfileData | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);

  const [bids, setBids] = useState<BidRecord[]>([]);
  const [bidsLoading, setBidsLoading] = useState(true);

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addrLoading, setAddrLoading] = useState(true);
  const [showAddrForm, setShowAddrForm] = useState(false);
  const [editingAddr, setEditingAddr] = useState<Address | null>(null);

  const [editingInfo, setEditingInfo] = useState(false);
  const [infoForm, setInfoForm] = useState({
    first_name: '',
    last_name: '',
    phone: '',
    avatar_url: '',
  });
  const [infoSaving, setInfoSaving] = useState(false);

  const [historyFilter, setHistoryFilter] = useState<'all' | 'active' | 'won' | 'outbid'>('all');

  // ── Fetch profile ────────────────────────────────────────────────────────
  const fetchProfile = useCallback(async () => {
    try {
      const res = await authFetch(`${API}/users/me/`);
      if (res.ok) {
        const data = await res.json();
        setProfileData(data);
        setInfoForm({
          first_name: data.first_name || '',
          last_name: data.last_name || '',
          phone: data.phone || '',
          avatar_url: data.avatar_url || '',
        });
      }
    } catch (e) {
      console.error('Profile fetch error', e);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  // ── Fetch bids ───────────────────────────────────────────────────────────
  const fetchBids = useCallback(async () => {
    try {
      const res = await authFetch(`${API}/users/me/bids/`);
      if (res.ok) setBids(await res.json());
    } catch (e) {
      console.error('Bids fetch error', e);
    } finally {
      setBidsLoading(false);
    }
  }, []);

  // ── Fetch addresses ──────────────────────────────────────────────────────
  const fetchAddresses = useCallback(async () => {
    try {
      const res = await authFetch(`${API}/users/me/addresses/`);
      if (res.ok) setAddresses(await res.json());
    } catch (e) {
      console.error('Address fetch error', e);
    } finally {
      setAddrLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchProfile();
      fetchBids();
      fetchAddresses();
    }
  }, [user, fetchProfile, fetchBids, fetchAddresses]);

  if (!user) return <Navigate to="/login" replace />;

  // ── Derived data ─────────────────────────────────────────────────────────
  const activeBids = bids.filter(b => b.auction_status === 'live' || b.auction_status === 'upcoming');
  const wonBids = bids.filter(b => {
    const ended = b.auction_status === 'ended';
    const isHighest = Number(b.amount) >= Number(b.auction_current_highest_bid);
    return ended && isHighest;
  });
  const watchedAuctions = auctions.filter(a => watchlist.includes(a.id));

  // Deduplicate active bids: keep highest bid per auction
  const latestActiveBidMap = new Map<number, BidRecord>();
  activeBids.forEach(b => {
    const existing = latestActiveBidMap.get(b.auction_item);
    if (!existing || Number(b.amount) > Number(existing.amount)) {
      latestActiveBidMap.set(b.auction_item, b);
    }
  });
  const uniqueActiveBids = Array.from(latestActiveBidMap.values());

  // ── Address handlers ─────────────────────────────────────────────────────
  const saveAddress = async (data: any) => {
    const url = editingAddr
      ? `${API}/users/me/addresses/${editingAddr.id}/`
      : `${API}/users/me/addresses/`;
    const method = editingAddr ? 'PATCH' : 'POST';
    try {
      const res = await authFetch(url, { method, body: JSON.stringify(data) });
      if (res.ok) {
        toast.success(editingAddr ? 'Address updated' : 'Address added');
        setShowAddrForm(false);
        setEditingAddr(null);
        fetchAddresses();
        fetchProfile();
      } else {
        const err = await res.json();
        toast.error(JSON.stringify(err));
      }
    } catch {
      toast.error('Failed to save address');
    }
  };

  const deleteAddress = async (id: number) => {
    if (!confirm('Delete this address?')) return;
    try {
      const res = await authFetch(`${API}/users/me/addresses/${id}/`, { method: 'DELETE' });
      if (res.status === 204) {
        toast.success('Address removed');
        fetchAddresses();
        fetchProfile();
      } else {
        toast.error('Failed to delete address');
      }
    } catch {
      toast.error('Failed to delete address');
    }
  };

  const setDefault = async (addr: Address) => {
    try {
      const res = await authFetch(`${API}/users/me/addresses/${addr.id}/`, {
        method: 'PATCH',
        body: JSON.stringify({ is_default: true }),
      });
      if (res.ok) {
        toast.success('Default address updated');
        fetchAddresses();
      }
    } catch {
      toast.error('Failed to update address');
    }
  };

  // ── Profile info save ────────────────────────────────────────────────────
  const saveInfo = async () => {
    setInfoSaving(true);
    try {
      const res = await authFetch(`${API}/users/me/`, {
        method: 'PATCH',
        body: JSON.stringify({
          first_name: infoForm.first_name,
          last_name: infoForm.last_name,
          phone: infoForm.phone || null,
          avatar_url: infoForm.avatar_url || null,
        }),
      });
      if (res.ok) {
        toast.success('Profile updated');
        setEditingInfo(false);
        fetchProfile();
      } else {
        const err = await res.json();
        toast.error(JSON.stringify(err));
      }
    } catch {
      toast.error('Failed to update profile');
    } finally {
      setInfoSaving(false);
    }
  };

  // ── Stats & Nav ──────────────────────────────────────────────────────────
  const totalBids = profileData?.total_bids ?? bids.length;
  const stats: { label: string; value: number; icon: React.ReactNode; bg: string; tab: Tab }[] = [
    {
      label: 'Total Bids',
      value: totalBids,
      icon: <Gavel className="w-4 h-4 text-[var(--primary)]" />,
      bg: 'bg-[var(--primary)]/10',
      tab: 'history',
    },
    {
      label: 'Active Bids',
      value: uniqueActiveBids.length,
      icon: <TrendingUp className="w-4 h-4 text-emerald-400" />,
      bg: 'bg-emerald-500/10',
      tab: 'bids',
    },
    {
      label: 'Auctions Won',
      value: wonBids.length,
      icon: <Trophy className="w-4 h-4 text-amber-400" />,
      bg: 'bg-amber-500/10',
      tab: 'won',
    },
    {
      label: 'Watchlist',
      value: watchlist.length,
      icon: <Heart className="w-4 h-4 text-rose-400" />,
      bg: 'bg-rose-500/10',
      tab: 'watchlist',
    },
  ];

  const { pct, items: completionItems } = completionScore(profileData);

  const addrTypeIcon = (t: string) =>
    t === 'home' ? <Home className="w-3 h-3" /> : t === 'work' ? <Briefcase className="w-3 h-3" /> : <MapPin className="w-3 h-3" />;

  // ── History filter ───────────────────────────────────────────────────────
  const filteredHistory = bids.filter(b => {
    if (historyFilter === 'all') return true;
    if (historyFilter === 'active') return b.auction_status === 'live' || b.auction_status === 'upcoming';
    if (historyFilter === 'won') return b.auction_status === 'ended' && Number(b.amount) >= Number(b.auction_current_highest_bid);
    if (historyFilter === 'outbid') return Number(b.amount) < Number(b.auction_current_highest_bid);
    return true;
  });

  // ── Sidebar nav ──────────────────────────────────────────────────────────
  const navItems: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: <BarChart2 className="w-4 h-4" /> },
    { id: 'info', label: 'Personal Info', icon: <User className="w-4 h-4" /> },
    { id: 'addresses', label: 'My Addresses', icon: <MapPin className="w-4 h-4" />, badge: addresses.length || undefined },
    { id: 'bids', label: 'Active Bids', icon: <Gavel className="w-4 h-4" />, badge: uniqueActiveBids.length || undefined },
    { id: 'history', label: 'Bid History', icon: <Clock className="w-4 h-4" />, badge: bids.length || undefined },
    { id: 'won', label: 'Auctions Won', icon: <Trophy className="w-4 h-4" />, badge: wonBids.length || undefined },
    { id: 'watchlist', label: 'Watchlist', icon: <Heart className="w-4 h-4" />, badge: watchlist.length || undefined },
    { id: 'security', label: 'Security', icon: <Shield className="w-4 h-4" /> },
  ];

  const displayName = profileData?.first_name
    ? `${profileData.first_name} ${profileData.last_name || ''}`.trim()
    : user.username?.split('@')[0] || 'User';

  const avatarInitial = displayName.charAt(0).toUpperCase();

  const handleQuickComplete = (targetTab: Tab) => {
    setActiveTab(targetTab);
    if (targetTab === 'info') setEditingInfo(true);
    if (targetTab === 'addresses') {
      setEditingAddr(null);
      setShowAddrForm(true);
    }
  };

  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div className="py-4 w-full min-h-[80vh]">

      {/* ── PROFILE HERO HEADER ───────────────────────────────────────────── */}
      <div className="relative overflow-hidden bg-[var(--surface)] border border-[var(--border)] rounded-2xl mb-6 shadow-md">
        {/* Subtle top gradient banner */}
        <div className="h-20 w-full bg-gradient-to-r from-[var(--primary)]/25 via-[var(--accent)]/15 to-emerald-500/10 border-b border-[var(--border)] relative">
          <div className="absolute -top-10 right-10 w-48 h-48 bg-[var(--primary)]/20 rounded-full blur-3xl pointer-events-none" />
        </div>

        <div className="px-6 pb-6 -mt-10 relative flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          {/* Avatar + Identity */}
          <div className="flex flex-col sm:flex-row sm:items-end gap-4 min-w-0">
            <div className="relative shrink-0 w-20 h-20">
              {profileData?.avatar_url ? (
                <img
                  src={profileData.avatar_url}
                  alt="Avatar"
                  className="w-20 h-20 rounded-2xl object-cover border-4 border-[var(--surface)] shadow-xl"
                />
              ) : (
                <div className="w-20 h-20 rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-violet-600 border-4 border-[var(--surface)] flex items-center justify-center text-3xl font-black text-white shadow-xl">
                  {avatarInitial}
                </div>
              )}
              <div
                className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 border-2 border-[var(--surface)] flex items-center justify-center shadow"
                title="Verified Account"
              >
                <Check className="w-3 h-3 text-white stroke-[3]" />
              </div>
            </div>

            <div className="min-w-0 pt-1">
              <div className="flex items-center gap-2.5 flex-wrap mb-1">
                <h1 className="m-0 text-[var(--text-main)] text-2xl font-extrabold tracking-tight truncate">
                  {displayName}
                </h1>
                <Pill variant={user?.role === 'seller' ? 'warning' : 'primary'}>
                  {user?.role === 'seller' ? 'Seller Account' : user?.role === 'admin' ? 'Admin' : 'Buyer Account'}
                </Pill>
                {user?.role === 'seller' && profileData?.verification_status === 'VERIFIED' && (
                  <Pill variant="success">
                    <BadgeCheck className="w-3 h-3" /> Verified Seller
                  </Pill>
                )}
              </div>

              <p className="m-0 mb-2.5 text-[var(--text-muted)] text-sm flex items-center gap-1.5 truncate">
                <Mail className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{user.email}</span>
              </p>

              <div className="flex gap-2 flex-wrap">
                <Pill variant="success">
                  <BadgeCheck className="w-3 h-3" /> Email Verified
                </Pill>
                {profileData?.phone ? (
                  <Pill variant="primary">
                    <Phone className="w-3 h-3" /> {maskPhone(profileData.phone)}
                  </Pill>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleQuickComplete('info')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold uppercase tracking-wide border bg-[var(--elevated)] text-[var(--text-muted)] border-[var(--border)] hover:border-[var(--primary)]/50 hover:text-[var(--text-main)] cursor-pointer transition-colors"
                  >
                    <Phone className="w-3 h-3" /> + Add Phone
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Interactive Stat Tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
            {stats.map(s => (
              <button
                key={s.label}
                type="button"
                onClick={() => setActiveTab(s.tab)}
                className="flex items-center gap-3 px-4 py-3 rounded-xl bg-[var(--elevated)]/70 hover:bg-[var(--elevated)] border border-[var(--border)] hover:border-[var(--primary)]/40 cursor-pointer transition-all text-left group"
              >
                <div className={`w-9 h-9 rounded-lg ${s.bg} flex items-center justify-center shrink-0`}>
                  {s.icon}
                </div>
                <div>
                  <div className="text-lg font-extrabold text-[var(--text-main)] leading-none mb-1 group-hover:text-[var(--primary)] transition-colors">
                    {s.value}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)] font-bold uppercase tracking-wider whitespace-nowrap">
                    {s.label}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── MAIN GRID (Responsive Sidebar + Content) ──────────────────────── */}
      <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] gap-6 items-start">

        {/* SIDEBAR / MOBILE TABS */}
        <aside className="bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-2.5 lg:sticky lg:top-24 shadow-sm">
          <div className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible pb-1 lg:pb-0">
            {navItems.map(n => {
              const isActive = activeTab === n.id;
              return (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => setActiveTab(n.id)}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl border-none cursor-pointer text-sm whitespace-nowrap transition-all shrink-0 lg:w-full ${
                    isActive
                      ? 'bg-[var(--primary)]/15 text-[var(--primary)] font-bold shadow-sm'
                      : 'bg-transparent text-[var(--text-muted)] font-medium hover:bg-[var(--elevated)] hover:text-[var(--text-main)]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    {n.icon}
                    <span>{n.label}</span>
                  </span>
                  {n.badge !== undefined && (
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        isActive
                          ? 'bg-[var(--primary)] text-white'
                          : 'bg-[var(--elevated)] text-[var(--text-muted)]'
                      }`}
                    >
                      {n.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {user?.role === 'seller' && (
            <div className="hidden lg:block mt-3 pt-3 border-t border-[var(--border)]">
              <Link
                to="/create-auction"
                className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-white text-xs font-bold no-underline shadow-md shadow-[var(--primary)]/20 transition-all"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Create New Auction
              </Link>
            </div>
          )}
        </aside>

        {/* TAB CONTENT */}
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="min-w-0"
          >

            {/* ── OVERVIEW ───────────────────────────────────────────── */}
            {activeTab === 'overview' && (
              <div>
                {/* Profile Completion */}
                <Section
                  title="Complete Your Profile"
                  subtitle="A complete profile builds trust and speeds up auction checkout"
                  action={
                    <span className="text-sm font-extrabold text-[var(--primary)] bg-[var(--primary)]/10 border border-[var(--primary)]/25 px-3 py-1 rounded-full">
                      {pct}% Complete
                    </span>
                  }
                >
                  <div className="mb-4">
                    <div className="h-2.5 bg-[var(--elevated)] rounded-full overflow-hidden border border-[var(--border)]">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.7, ease: 'easeOut' }}
                        className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-violet-500 rounded-full"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {completionItems.map(item => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={item.done}
                        onClick={() => !item.done && handleQuickComplete(item.targetTab)}
                        className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-left text-sm transition-all ${
                          item.done
                            ? 'bg-emerald-500/5 border-emerald-500/20 text-emerald-400 cursor-default'
                            : 'bg-[var(--elevated)]/60 border-[var(--border)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text-main)] cursor-pointer'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 font-medium">
                          {item.done ? (
                            <span className="w-5 h-5 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3 text-emerald-400" />
                            </span>
                          ) : (
                            <span className="w-5 h-5 rounded-full border-2 border-[var(--border)] shrink-0" />
                          )}
                          <span>{item.label}</span>
                        </span>
                        {!item.done && <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />}
                      </button>
                    ))}
                  </div>

                  {pct < 100 && (
                    <button
                      type="button"
                      onClick={() => handleQuickComplete('info')}
                      className="mt-4 px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] border-none rounded-xl text-white cursor-pointer text-sm font-bold inline-flex items-center gap-2 shadow-md shadow-[var(--primary)]/20 transition-all"
                    >
                      Complete Profile <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </Section>

                {/* Quick active bids preview */}
                <Section
                  title="Active Bids"
                  subtitle="Live auctions you are currently participating in"
                  action={
                    uniqueActiveBids.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('bids')}
                        className="bg-transparent border-none text-[var(--primary)] hover:underline cursor-pointer text-xs font-bold flex items-center gap-1"
                      >
                        View All ({uniqueActiveBids.length}) <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    )
                  }
                >
                  {bidsLoading ? (
                    <div className="flex justify-center py-8">
                      <Loader2 className="w-7 h-7 text-[var(--primary)] animate-spin" />
                    </div>
                  ) : uniqueActiveBids.length === 0 ? (
                    <EmptyState
                      icon={<Gavel className="w-7 h-7 text-[var(--text-muted)]" />}
                      title="No Active Bids Yet"
                      subtitle="Place a bid on any live auction and track your real-time position right here."
                      action={
                        <Link
                          to="/auctions"
                          className="px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] rounded-xl text-white no-underline font-bold text-sm inline-flex items-center gap-2 shadow-md shadow-[var(--primary)]/20"
                        >
                          Explore Auctions <ArrowRight className="w-4 h-4" />
                        </Link>
                      }
                    />
                  ) : (
                    <div className="grid gap-3">
                      {uniqueActiveBids.slice(0, 4).map(bid => {
                        const isWinning = Number(bid.amount) >= Number(bid.auction_current_highest_bid);
                        return (
                          <Link
                            key={bid.id}
                            to={`/auction/${bid.auction_item}`}
                            className={`flex items-center justify-between gap-4 p-3.5 rounded-xl border no-underline transition-all hover:translate-y-[-1px] ${
                              isWinning
                                ? 'bg-emerald-500/5 border-emerald-500/25 hover:border-emerald-500/50'
                                : 'bg-[var(--elevated)]/60 border-[var(--border)] hover:border-[var(--primary)]/40'
                            }`}
                          >
                            <div className="flex items-center gap-3.5 min-w-0">
                              <AuctionThumb src={bid.auction_image_url} alt={bid.auction_title} />
                              <div className="min-w-0">
                                <p className="m-0 text-[var(--text-main)] font-bold text-sm truncate">
                                  {bid.auction_title}
                                </p>
                                <div className="flex items-center gap-3 flex-wrap mt-1 text-xs text-[var(--text-muted)]">
                                  <span>
                                    Your bid:{' '}
                                    <strong className={isWinning ? 'text-emerald-400' : 'text-red-400'}>
                                      {fmt(bid.amount)}
                                    </strong>
                                  </span>
                                  <span>
                                    Highest: <strong className="text-[var(--text-main)]">{fmt(bid.auction_current_highest_bid)}</strong>
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" /> {timeLeft(bid.auction_end_time)}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              {isWinning ? (
                                <Pill variant="success">
                                  <Trophy className="w-3 h-3" /> Winning
                                </Pill>
                              ) : (
                                <Pill variant="danger">Outbid</Pill>
                              )}
                              <ExternalLink className="w-4 h-4 text-[var(--text-muted)] hidden sm:block" />
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </Section>
              </div>
            )}

            {/* ── PERSONAL INFO ───────────────────────────────────────── */}
            {activeTab === 'info' && (
              <Section
                title="Personal Information"
                subtitle="Manage your profile details and contact information"
                action={
                  !editingInfo ? (
                    <button
                      type="button"
                      onClick={() => setEditingInfo(true)}
                      className="flex items-center gap-1.5 px-4 py-2 bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-xl text-[var(--primary)] hover:bg-[var(--primary)]/20 cursor-pointer text-xs font-bold transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" /> Edit Profile
                    </button>
                  ) : (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingInfo(false)}
                        className="px-4 py-2 bg-transparent border border-[var(--border)] rounded-xl text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={saveInfo}
                        disabled={infoSaving}
                        className="px-4 py-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] border-none rounded-xl text-white cursor-pointer text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
                      >
                        {infoSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                        Save Changes
                      </button>
                    </div>
                  )
                }
              >
                {profileLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-7 h-7 text-[var(--primary)] animate-spin" />
                  </div>
                ) : (
                  <div className="grid gap-3">
                    {[
                      {
                        label: 'Username',
                        value: profileData?.username,
                        icon: <User className="w-4 h-4" />,
                      },
                      {
                        label: 'Email',
                        value: profileData?.email,
                        icon: <Mail className="w-4 h-4" />,
                        badge: (
                          <Pill variant="success">
                            <BadgeCheck className="w-3 h-3" /> Verified
                          </Pill>
                        ),
                      },
                    ].map(f => (
                      <div
                        key={f.label}
                        className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4 p-3.5 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl"
                      >
                        <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">
                          {f.icon}
                          {f.label}
                        </div>
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-[var(--text-main)] text-sm font-medium">{f.value || '—'}</span>
                          {f.badge}
                        </div>
                      </div>
                    ))}

                    {/* First name */}
                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4 p-3.5 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl">
                      <span className="text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">First Name</span>
                      {editingInfo ? (
                        <input
                          className={inputClass}
                          value={infoForm.first_name}
                          onChange={e => setInfoForm(f => ({ ...f, first_name: e.target.value }))}
                          placeholder="Enter first name"
                        />
                      ) : (
                        <span className="text-[var(--text-main)] text-sm">
                          {profileData?.first_name || <span className="text-[var(--text-muted)] italic">Not set</span>}
                        </span>
                      )}
                    </div>

                    {/* Last name */}
                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4 p-3.5 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl">
                      <span className="text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">Last Name</span>
                      {editingInfo ? (
                        <input
                          className={inputClass}
                          value={infoForm.last_name}
                          onChange={e => setInfoForm(f => ({ ...f, last_name: e.target.value }))}
                          placeholder="Enter last name"
                        />
                      ) : (
                        <span className="text-[var(--text-main)] text-sm">
                          {profileData?.last_name || <span className="text-[var(--text-muted)] italic">Not set</span>}
                        </span>
                      )}
                    </div>

                    {/* Phone */}
                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4 p-3.5 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl">
                      <div className="flex items-center gap-2 text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">
                        <Phone className="w-4 h-4" /> Phone
                      </div>
                      {editingInfo ? (
                        <input
                          className={inputClass}
                          value={infoForm.phone}
                          onChange={e => setInfoForm(f => ({ ...f, phone: e.target.value }))}
                          placeholder="+91 XXXXX XXXXX"
                        />
                      ) : (
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-[var(--text-main)] text-sm">
                            {profileData?.phone ? maskPhone(profileData.phone) : <span className="text-[var(--text-muted)] italic">Not added</span>}
                          </span>
                          {!profileData?.phone && <Pill variant="muted">Not Added</Pill>}
                        </div>
                      )}
                    </div>

                    {/* Role */}
                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4 p-3.5 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl">
                      <span className="text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">Account Type</span>
                      <div className="flex items-center gap-2 flex-wrap">
                        <Pill variant={user?.role === 'seller' ? 'warning' : 'primary'}>
                          {user?.role === 'seller' ? 'Seller' : user?.role === 'admin' ? 'Admin' : 'Buyer'}
                        </Pill>
                        {user?.role === 'seller' && profileData?.verification_status && (
                          <Pill variant={profileData.verification_status === 'VERIFIED' ? 'success' : 'muted'}>
                            {profileData.verification_status}
                          </Pill>
                        )}
                      </div>
                    </div>

                    {/* Avatar URL */}
                    <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] items-center gap-2 sm:gap-4 p-3.5 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl">
                      <span className="text-[var(--text-muted)] text-xs font-bold uppercase tracking-wider">Avatar URL</span>
                      {editingInfo ? (
                        <input
                          className={inputClass}
                          value={infoForm.avatar_url}
                          onChange={e => setInfoForm(f => ({ ...f, avatar_url: e.target.value }))}
                          placeholder="https://example.com/avatar.jpg"
                        />
                      ) : (
                        <span className="text-[var(--text-main)] text-sm">
                          {profileData?.avatar_url ? 'Custom avatar set' : <span className="text-[var(--text-muted)] italic">Default initial avatar</span>}
                        </span>
                      )}
                    </div>

                    {!editingInfo && (
                      <div className="p-3.5 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-300 flex items-center gap-2.5 mt-1">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Phone numbers are masked for privacy and never shared publicly.</span>
                      </div>
                    )}
                  </div>
                )}
              </Section>
            )}

            {/* ── ADDRESSES ───────────────────────────────────────────── */}
            {activeTab === 'addresses' && (
              <Section
                title="My Delivery Addresses"
                subtitle="Saved addresses for fast checkout when you win an auction"
                action={
                  !showAddrForm && !editingAddr && (
                    <button
                      type="button"
                      onClick={() => setShowAddrForm(true)}
                      className="flex items-center gap-1.5 px-4 py-2 bg-[var(--primary)] hover:bg-[var(--primary-hover)] border-none rounded-xl text-white cursor-pointer text-xs font-bold shadow-md shadow-[var(--primary)]/20 transition-all"
                    >
                      <Plus className="w-4 h-4" /> Add Address
                    </button>
                  )
                }
              >
                {showAddrForm || editingAddr ? (
                  <div>
                    <h4 className="text-[var(--text-main)] mb-4 font-bold text-sm">
                      {editingAddr ? 'Edit Delivery Address' : 'Add New Delivery Address'}
                    </h4>
                    <AddressForm
                      initial={editingAddr || undefined}
                      onSave={saveAddress}
                      onCancel={() => {
                        setShowAddrForm(false);
                        setEditingAddr(null);
                      }}
                    />
                  </div>
                ) : addrLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-7 h-7 text-[var(--primary)] animate-spin" />
                  </div>
                ) : addresses.length === 0 ? (
                  <EmptyState
                    icon={<MapPin className="w-7 h-7 text-[var(--text-muted)]" />}
                    title="No Delivery Address"
                    subtitle="Add a delivery address so you can claim and pay for won auctions immediately."
                    action={
                      <button
                        type="button"
                        onClick={() => setShowAddrForm(true)}
                        className="px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] border-none rounded-xl text-white cursor-pointer font-bold text-sm shadow-md shadow-[var(--primary)]/20"
                      >
                        Add Address
                      </button>
                    }
                  />
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {addresses.map(addr => (
                      <div
                        key={addr.id}
                        className={`p-4 rounded-xl border transition-all flex flex-col justify-between ${
                          addr.is_default
                            ? 'bg-[var(--primary)]/5 border-[var(--primary)]/40'
                            : 'bg-[var(--elevated)]/50 border-[var(--border)]'
                        }`}
                      >
                        <div>
                          <div className="flex items-center gap-2 mb-3 flex-wrap">
                            <Pill
                              variant={
                                addr.address_type === 'home'
                                  ? 'primary'
                                  : addr.address_type === 'work'
                                  ? 'success'
                                  : 'warning'
                              }
                            >
                              {addrTypeIcon(addr.address_type)} {addr.address_type}
                            </Pill>
                            {addr.is_default && (
                              <Pill variant="success">
                                <Check className="w-3 h-3" /> Default
                              </Pill>
                            )}
                          </div>
                          <p className="m-0 mb-1 text-[var(--text-main)] font-bold text-sm">{addr.full_name}</p>
                          <p className="m-0 text-[var(--text-muted)] text-xs leading-relaxed">
                            {addr.address_line_1}
                            {addr.address_line_2 ? `, ${addr.address_line_2}` : ''}
                          </p>
                          <p className="m-0 text-[var(--text-muted)] text-xs leading-relaxed">
                            {addr.city}, {addr.state} — {addr.postal_code}
                          </p>
                          <p className="m-0 mb-3 text-[var(--text-muted)] text-xs">{addr.country}</p>
                          <p className="m-0 mb-4 text-[var(--text-muted)] text-xs flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5" /> {maskPhone(addr.phone)}
                          </p>
                        </div>

                        <div className="flex gap-2 flex-wrap pt-2 border-t border-[var(--border)]">
                          {!addr.is_default && (
                            <button
                              type="button"
                              onClick={() => setDefault(addr)}
                              className="px-3 py-1.5 bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-lg text-[var(--primary)] cursor-pointer text-xs font-semibold hover:bg-[var(--primary)]/20 transition-colors"
                            >
                              Set Default
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAddr(addr);
                              setShowAddrForm(false);
                            }}
                            className="px-3 py-1.5 bg-[var(--elevated)] border border-[var(--border)] rounded-lg text-[var(--text-main)] cursor-pointer text-xs font-semibold flex items-center gap-1 hover:border-[var(--primary)]/40 transition-colors"
                          >
                            <Edit2 className="w-3 h-3" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => deleteAddress(addr.id)}
                            className="px-3 py-1.5 bg-red-500/10 border border-red-500/25 rounded-lg text-red-400 cursor-pointer text-xs font-semibold flex items-center gap-1 hover:bg-red-500/20 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" /> Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {/* ── ACTIVE BIDS ─────────────────────────────────────────── */}
            {activeTab === 'bids' && (
              <Section title="Active Bids" subtitle="Your current highest bids on live and upcoming auctions">
                {bidsLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-7 h-7 text-[var(--primary)] animate-spin" />
                  </div>
                ) : uniqueActiveBids.length === 0 ? (
                  <EmptyState
                    icon={<Gavel className="w-7 h-7 text-[var(--text-muted)]" />}
                    title="No Active Bids"
                    subtitle="You haven't placed any active bids yet. Head to the auctions page to start bidding!"
                    action={
                      <Link
                        to="/auctions"
                        className="px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] rounded-xl text-white no-underline font-bold text-sm inline-flex items-center gap-2 shadow-md shadow-[var(--primary)]/20"
                      >
                        Explore Auctions <ArrowRight className="w-4 h-4" />
                      </Link>
                    }
                  />
                ) : (
                  <div className="grid gap-3">
                    {uniqueActiveBids.map(bid => {
                      const isWinning = Number(bid.amount) >= Number(bid.auction_current_highest_bid);
                      return (
                        <div
                          key={bid.id}
                          className={`flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border ${
                            isWinning
                              ? 'bg-emerald-500/5 border-emerald-500/25'
                              : 'bg-[var(--elevated)]/50 border-red-500/20'
                          }`}
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <AuctionThumb src={bid.auction_image_url} alt={bid.auction_title} />
                            <div className="min-w-0">
                              <p className="m-0 mb-1 text-[var(--text-main)] font-bold text-sm truncate">
                                {bid.auction_title}
                              </p>
                              <div className="flex gap-3.5 flex-wrap text-xs text-[var(--text-muted)]">
                                <span>
                                  Current: <strong className="text-[var(--text-main)]">{fmt(bid.auction_current_highest_bid)}</strong>
                                </span>
                                <span>
                                  Your bid:{' '}
                                  <strong className={isWinning ? 'text-emerald-400' : 'text-red-400'}>
                                    {fmt(bid.amount)}
                                  </strong>
                                </span>
                                <span className="flex items-center gap-1">
                                  <Clock className="w-3 h-3" /> {timeLeft(bid.auction_end_time)}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center sm:flex-col sm:items-end justify-between gap-2 shrink-0">
                            {isWinning ? (
                              <Pill variant="success">
                                <Trophy className="w-3 h-3" /> Winning
                              </Pill>
                            ) : (
                              <Pill variant="danger">
                                <TrendingUp className="w-3 h-3" /> Outbid
                              </Pill>
                            )}
                            <Link
                              to={`/auction/${bid.auction_item}`}
                              className="px-3.5 py-1.5 bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-lg text-[var(--primary)] no-underline text-xs font-bold hover:bg-[var(--primary)]/20 transition-colors"
                            >
                              View Auction →
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Section>
            )}

            {/* ── BID HISTORY ─────────────────────────────────────────── */}
            {activeTab === 'history' && (
              <Section title="Bid History" subtitle="Complete timeline of every bid you have placed">
                <div className="flex gap-2 mb-4 flex-wrap">
                  {(['all', 'active', 'won', 'outbid'] as const).map(f => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setHistoryFilter(f)}
                      className={`px-3.5 py-1.5 rounded-full border cursor-pointer text-xs font-bold capitalize transition-all ${
                        historyFilter === f
                          ? 'bg-[var(--primary)]/15 border-[var(--primary)]/50 text-[var(--primary)]'
                          : 'bg-transparent border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text-main)]'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>

                {bidsLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-7 h-7 text-[var(--primary)] animate-spin" />
                  </div>
                ) : filteredHistory.length === 0 ? (
                  <EmptyState
                    icon={<Clock className="w-7 h-7 text-[var(--text-muted)]" />}
                    title="No Bid History"
                    subtitle="Your complete bidding history will appear here."
                  />
                ) : (
                  <div className="grid gap-2.5">
                    {filteredHistory.map(bid => {
                      const ended = bid.auction_status === 'ended';
                      const isWinning = Number(bid.amount) >= Number(bid.auction_current_highest_bid);
                      let statusVariant: PillVariant = 'primary';
                      let statusLabel = 'Active';
                      if (ended && isWinning) {
                        statusVariant = 'warning';
                        statusLabel = 'Won';
                      } else if (ended && !isWinning) {
                        statusVariant = 'muted';
                        statusLabel = 'Lost';
                      } else if (!isWinning) {
                        statusVariant = 'danger';
                        statusLabel = 'Outbid';
                      }

                      return (
                        <div
                          key={bid.id}
                          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[var(--elevated)]/40 rounded-xl border border-[var(--border)]"
                        >
                          <div className="min-w-0">
                            <p className="m-0 mb-1 text-[var(--text-main)] font-semibold text-sm truncate">
                              {bid.auction_title}
                            </p>
                            <div className="flex gap-3.5 text-xs text-[var(--text-muted)] flex-wrap">
                              <span>
                                Bid: <strong className="text-[var(--text-main)]">{fmt(bid.amount)}</strong>
                              </span>
                              <span>
                                Current: <strong className="text-[var(--text-main)]">{fmt(bid.auction_current_highest_bid)}</strong>
                              </span>
                              <span>
                                {new Date(bid.timestamp).toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                  year: 'numeric',
                                })}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center sm:flex-col sm:items-end justify-between gap-1.5 shrink-0">
                            <Pill variant={statusVariant}>{statusLabel}</Pill>
                            <Link
                              to={`/auction/${bid.auction_item}`}
                              className="text-[var(--primary)] text-xs no-underline font-bold hover:underline"
                            >
                              View →
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Section>
            )}

            {/* ── WON AUCTIONS ────────────────────────────────────────── */}
            {activeTab === 'won' && (
              <Section title="Auctions Won" subtitle="Auctions where you finished with the highest bid">
                {bidsLoading ? (
                  <div className="flex justify-center py-8">
                    <Loader2 className="w-7 h-7 text-[var(--primary)] animate-spin" />
                  </div>
                ) : wonBids.length === 0 ? (
                  <EmptyState
                    icon={<Trophy className="w-7 h-7 text-[var(--text-muted)]" />}
                    title="No Auctions Won Yet"
                    subtitle="Win an auction by placing the highest bid before it closes. Keep bidding!"
                    action={
                      <Link
                        to="/auctions"
                        className="px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] rounded-xl text-white no-underline font-bold text-sm inline-flex items-center gap-2 shadow-md shadow-[var(--primary)]/20"
                      >
                        Explore Auctions <ArrowRight className="w-4 h-4" />
                      </Link>
                    }
                  />
                ) : (
                  <div className="grid gap-3">
                    {wonBids.map(bid => (
                      <div
                        key={bid.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-amber-500/5 border border-amber-500/25 rounded-xl"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <AuctionThumb src={bid.auction_image_url} alt={bid.auction_title} />
                          <div className="min-w-0">
                            <p className="m-0 mb-1 text-[var(--text-main)] font-bold text-sm truncate">
                              {bid.auction_title}
                            </p>
                            <div className="flex gap-3.5 flex-wrap text-xs text-[var(--text-muted)]">
                              <span>
                                Winning bid: <strong className="text-amber-400">{fmt(bid.amount)}</strong>
                              </span>
                              <span>Ended: {new Date(bid.auction_end_time).toLocaleDateString('en-IN')}</span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center sm:flex-col sm:items-end justify-between gap-2 shrink-0">
                          <Pill variant="warning">
                            <Trophy className="w-3 h-3" /> Won
                          </Pill>
                          <Link
                            to={`/auction/${bid.auction_item}`}
                            className="px-3.5 py-1.5 bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-lg text-[var(--primary)] no-underline text-xs font-bold hover:bg-[var(--primary)]/20 transition-colors"
                          >
                            View & Claim →
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {/* ── WATCHLIST ────────────────────────────────────────────── */}
            {activeTab === 'watchlist' && (
              <Section title="My Watchlist" subtitle="Saved items for quick bidding access">
                {watchedAuctions.length === 0 ? (
                  <EmptyState
                    icon={<Heart className="w-7 h-7 text-[var(--text-muted)]" />}
                    title="Your Watchlist Is Empty"
                    subtitle="Tap the heart icon on any auction card to save it here for quick access."
                    action={
                      <Link
                        to="/auctions"
                        className="px-5 py-2.5 bg-[var(--primary)] hover:bg-[var(--primary-hover)] rounded-xl text-white no-underline font-bold text-sm inline-flex items-center gap-2 shadow-md shadow-[var(--primary)]/20"
                      >
                        Explore Auctions <ArrowRight className="w-4 h-4" />
                      </Link>
                    }
                  />
                ) : (
                  <div className="grid gap-3">
                    {watchedAuctions.map(auction => (
                      <div
                        key={auction.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 bg-[var(--elevated)]/50 border border-[var(--border)] rounded-xl"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <AuctionThumb src={auction.image_url} alt={auction.title} />
                          <div className="min-w-0">
                            <p className="m-0 mb-1 text-[var(--text-main)] font-bold text-sm truncate">
                              {auction.title}
                            </p>
                            <div className="flex gap-3.5 text-xs text-[var(--text-muted)] flex-wrap">
                              <span>
                                Current: <strong className="text-[var(--text-main)]">{fmt(auction.current_price)}</strong>
                              </span>
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {timeLeft(auction.end_time)}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Link
                            to={`/auction/${auction.id}`}
                            className="px-3.5 py-1.5 bg-[var(--primary)]/10 border border-[var(--primary)]/30 rounded-lg text-[var(--primary)] no-underline text-xs font-bold hover:bg-[var(--primary)]/20 transition-colors"
                          >
                            View
                          </Link>
                          <button
                            type="button"
                            onClick={() => toggleWatchlist(auction.id)}
                            className="px-3.5 py-1.5 bg-red-500/10 border border-red-500/25 rounded-lg text-red-400 cursor-pointer text-xs font-bold hover:bg-red-500/20 transition-colors"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Section>
            )}

            {/* ── SECURITY ─────────────────────────────────────────────── */}
            {activeTab === 'security' && (
              <div>
                <Section title="Login & Authentication" subtitle="Connected sign-in methods for your account">
                  <div className="grid gap-3">
                    {[
                      { label: 'Password Login', desc: 'Sign in with email and password', status: 'Active', variant: 'success' as PillVariant },
                      { label: 'Google Login', desc: 'Sign in with your Google account', status: 'Supported', variant: 'primary' as PillVariant },
                      { label: 'Two-Factor Auth', desc: 'Add an extra layer of security', status: 'Not Available', variant: 'muted' as PillVariant },
                      { label: 'OTP Login', desc: 'One-time password via email', status: 'Not Available', variant: 'muted' as PillVariant },
                    ].map(item => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between gap-4 p-4 bg-[var(--elevated)]/40 rounded-xl border border-[var(--border)]"
                      >
                        <div>
                          <p className="m-0 mb-0.5 text-[var(--text-main)] font-semibold text-sm">{item.label}</p>
                          <p className="m-0 text-[var(--text-muted)] text-xs">{item.desc}</p>
                        </div>
                        <Pill variant={item.variant}>{item.status}</Pill>
                      </div>
                    ))}
                  </div>
                </Section>

                <Section title="Privacy & Security">
                  <div className="grid gap-2.5 text-xs text-[var(--text-muted)] leading-relaxed">
                    {[
                      '🔒 Your delivery addresses are private and never shown to other users.',
                      '📞 Phone numbers are masked in the UI and not included in public auction data.',
                      '🛡️ JWT authentication tokens are automatically refreshed and scoped to your session.',
                      '🚫 Your email is never exposed in public bid listings — only your username is shown.',
                    ].map((note, i) => (
                      <p key={i} className="m-0 px-3.5 py-2.5 bg-[var(--elevated)]/40 border border-[var(--border)] rounded-xl">
                        {note}
                      </p>
                    ))}
                  </div>
                </Section>
              </div>
            )}

          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
};
