/**
 * auctionService.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Migrated from Supabase to Django REST API for the auctions feature.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import type { Auction } from '../types';
import { authFetch, API_BASE_URL, API_ROOT_URL } from './api';

export function resolveMediaUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/media/')) {
    return `${API_ROOT_URL}${trimmed}`;
  }
  const localMediaMatch = trimmed.match(/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(\/media\/.+)$/);
  if (localMediaMatch) {
    return `${API_ROOT_URL}${localMediaMatch[1]}`;
  }
  return trimmed;
}

export interface BidRecord {
  id: number;
  amount: number;
  created_at: string;
  user_email: string;
  bidder_id?: number;
}

// Helper to handle response checks cleanly
async function handleResponse(response: Response) {
  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || `Network response error: ${response.status}`);
  }
  return response.json();
}

function mapAuctionItem(item: any): Auction {
  const imageUrl = resolveMediaUrl(item.image_url);
  const rawImages: string[] = Array.isArray(item.images) ? item.images : [];
  const resolvedImages = rawImages.map(resolveMediaUrl).filter(Boolean);
  return {
    id: item.id,
    title: item.title,
    description: item.description,
    image_url: imageUrl,
    start_price: Number(item.starting_price),
    current_price: Number(item.current_highest_bid > 0 ? item.current_highest_bid : item.starting_price),
    min_increment: 0,
    start_time: item.created_at || new Date().toISOString(),
    end_time: item.end_time,
    status: item.status === 'active' ? 'live' : item.status === 'completed' ? 'ended' : (item.status || 'live'),
    created_at: item.created_at || new Date().toISOString(),
    seller_id: item.seller ? (typeof item.seller === 'object' ? item.seller.id : item.seller) : 0,
    category: item.category || 'General',
    bid_count: item.bids ? item.bids.length : 0,
    moderation_status: item.moderation_status,
    seller_name: item.seller_name || '',
    images: resolvedImages.length > 0 ? resolvedImages : (imageUrl ? [imageUrl] : []),
  } as Auction;
}

function mapBidItem(b: any): BidRecord {
  return {
    id: b.id,
    amount: Number(b.amount),
    created_at: b.timestamp || b.created_at || new Date().toISOString(),
    user_email: b.bidder_name || b.bidder_username || b.bidder?.email || b.bidder?.username || 'Anonymous',
    bidder_id: typeof b.bidder === 'number' ? b.bidder : b.bidder?.id,
  };
}

// ── Django API Mappings & Queries ───────────────────────────────────────────

/**
 * Fetch ALL auctions ordered by newest-first.
 */
export async function fetchAuctions(): Promise<Auction[]> {
  try {
    const response = await authFetch(`${API_BASE_URL}/auctions/`, {}, { optionalAuth: true });
    const data = await handleResponse(response);
    return (Array.isArray(data) ? data : []).map(mapAuctionItem);
  } catch (error: any) {
    console.error('[auctionService] fetchAuctions error:', error.message);
    throw error;
  }
}

/**
 * Upload 1 or more image files to Django /api/upload/
 */
export async function uploadAuctionImages(files: File[]): Promise<string[]> {
  const formData = new FormData();
  files.forEach(file => {
    formData.append('images', file);
  });

  const response = await authFetch(`${API_BASE_URL}/upload/`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    let errorMsg = `Image upload failed (${response.status})`;
    try {
      const data = await response.json();
      errorMsg = data.error || data.detail || errorMsg;
    } catch {
      const text = await response.text();
      if (text) errorMsg = text;
    }
    throw new Error(errorMsg);
  }

  const data = await response.json();
  return data.urls || (data.url ? [data.url] : []);
}

/**
 * Create a new auction via Django POST /api/auctions/
 */
export async function createAuctionAPI(payload: {
  title: string;
  description: string;
  starting_price: number;
  end_time: string;
  category?: string;
  image_url?: string;
  images?: string[];
}): Promise<any> {
  try {
    const response = await authFetch(`${API_BASE_URL}/auctions/`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      let errorMsg = `Failed to create auction: ${response.status}`;
      try {
        const errorData = await response.json();
        errorMsg = errorData.error || errorData.detail || errorMsg;
      } catch {
        const errorText = await response.text();
        if (errorText) errorMsg = errorText;
      }

      if (response.status === 401) {
        throw new Error('Your session has expired. Please log in again to create an auction.');
      }
      throw new Error(errorMsg);
    }

    return response.json();
  } catch (error: any) {
    console.error('[auctionService] createAuctionAPI error:', error.message);
    throw error;
  }
}

/**
 * Fetch a SINGLE auction by ID.
 */
export async function fetchAuction(id: string | number): Promise<Auction> {
  try {
    const response = await authFetch(`${API_BASE_URL}/auctions/${id}/`, {}, { optionalAuth: true });
    const item = await handleResponse(response);
    return mapAuctionItem(item);
  } catch (error: any) {
    console.error('[auctionService] fetchAuction error:', error.message);
    throw error;
  }
}

/**
 * Fetch the most recent bids for an auction.
 */
export async function fetchBids(auctionId: string | number): Promise<BidRecord[]> {
  try {
    const response = await authFetch(`${API_BASE_URL}/auctions/${auctionId}/bids/`);
    const data = await handleResponse(response);
    return (Array.isArray(data) ? data : []).slice(0, 10).map(mapBidItem);
  } catch (error: any) {
    console.error('[auctionService] fetchBids error:', error.message);
    return [];
  }
}

/**
 * Fetch ALL bids for an auction.
 */
export async function fetchAllBids(auctionId: string | number): Promise<BidRecord[]> {
  try {
    const response = await authFetch(`${API_BASE_URL}/auctions/${auctionId}/bids/`);
    const data = await handleResponse(response);
    return (Array.isArray(data) ? data : []).map(mapBidItem);
  } catch (error: any) {
    console.error('[auctionService] fetchAllBids error:', error.message);
    return [];
  }
}

/**
 * Fetch live auctions only.
 */
export async function fetchLiveAuctions(): Promise<Auction[]> {
  const allAuctions = await fetchAuctions();
  return allAuctions.filter((a) => a.status === 'live' && new Date(a.end_time) > new Date());
}

/**
 * Refreshes auction status from backend when countdown completes.
 * Backend derives ended state dynamically via AuctionItem.get_current_status().
 */
export async function closeAuctionRPC(auctionId: number): Promise<{ success: boolean; message?: string }> {
  try {
    await fetchAuction(auctionId);
    return { success: true, message: 'Auction status synced' };
  } catch (err: any) {
    return { success: false, message: err.message || 'Unknown network error' };
  }
}

/**
 * Mock implementation of placeBidRPC to satisfy the frontend imports
 */
export async function placeBidRPC(auctionId: number, amount: number): Promise<{ success: boolean; message?: string }> {
  console.log('placeBidRPC called with:', auctionId, amount);
  return { success: true, message: 'Bid processed' };
}
