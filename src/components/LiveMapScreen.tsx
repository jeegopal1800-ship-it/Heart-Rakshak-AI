import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  LocateFixed,
  MapPin,
  MessageSquare,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Send,
  Share2,
  UserPlus,
  X,
} from 'lucide-react';
import { LiveLocationState } from '../hooks/useLiveLocation';
import {
  buildBroadcastWhatsAppUri,
  buildLocationShareMessage,
  buildMultiSmsUri,
  buildSingleSmsUri,
  buildWhatsAppUri,
  getUniqueContactPhones,
  normalizeSmsPhone,
  triggerSmsUri,
} from '../lib/healthUtils';
import { resolveApiUrl } from '../lib/apiUrl';
import { EmergencyContact } from '../types/health';

const INDIA_CENTER: [number, number] = [22.5937, 78.9629];
const INDIA_FALLBACK_ZOOM = 5;
const STREET_ZOOM = 18;
const MAX_OSM_ZOOM = 19;

interface NominatimResult {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
  addresstype?: string;
}

interface LiveMapScreenProps {
  liveLocation: LiveLocationState;
  contacts: EmergencyContact[];
  userName?: string | null;
  onOpenEmergencyContacts?: () => void;
  onClose: () => void;
}

export const LiveMapScreen: React.FC<LiveMapScreenProps> = ({
  liveLocation,
  contacts,
  userName,
  onOpenEmergencyContacts,
  onClose,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const liveMarkerRef = useRef<L.Marker | null>(null);
  const accuracyCircleRef = useRef<L.Circle | null>(null);
  const searchMarkerRef = useRef<L.Marker | null>(null);
  const hasCenteredInitialFixRef = useRef(false);
  const isFollowingRef = useRef(true);
  const skipNextSearchRef = useRef(false);

  const [isFollowing, setIsFollowing] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<NominatimResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selectedPlaceName, setSelectedPlaceName] = useState<string | null>(null);

  const [shareOpen, setShareOpen] = useState(false);
  const [shareStatus, setShareStatus] = useState<{
    kind: 'sending' | 'gateway_sent' | 'device_opened' | 'waiting_gps' | 'no_contacts' | 'error';
    text: string;
  } | null>(null);
  const [copiedLocation, setCopiedLocation] = useState(false);

  const setFollowingState = (follow: boolean) => {
    isFollowingRef.current = follow;
    setIsFollowing(follow);
  };

  // Initialize full-screen Leaflet map with OSM tiles (maxZoom 19)
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return;

    const initialCoords = liveLocation.coords;
    const initialCenter: [number, number] = initialCoords
      ? [initialCoords.lat, initialCoords.lng]
      : INDIA_CENTER;
    const initialZoom = initialCoords ? STREET_ZOOM : INDIA_FALLBACK_ZOOM;

    if (initialCoords) {
      hasCenteredInitialFixRef.current = true;
    }

    const map = L.map(container, {
      center: initialCenter,
      zoom: initialZoom,
      maxZoom: MAX_OSM_ZOOM,
      minZoom: 3,
      zoomControl: false,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      dragging: true,
      bounceAtZoomLimits: false,
      zoomAnimation: true,
      markerZoomAnimation: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: MAX_OSM_ZOOM,
      maxNativeZoom: MAX_OSM_ZOOM,
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    map.on('dragstart', () => {
      setFollowingState(false);
    });

    mapInstanceRef.current = map;

    const handleResize = () => {
      map.invalidateSize();
    };
    window.addEventListener('resize', handleResize);
    // Ensure container dimensions settle properly on mobile dvh mount
    const invalidateTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(invalidateTimer);
      window.removeEventListener('resize', handleResize);
      map.remove();
      mapInstanceRef.current = null;
      liveMarkerRef.current = null;
      accuracyCircleRef.current = null;
      searchMarkerRef.current = null;
      hasCenteredInitialFixRef.current = false;
    };
  }, []);

  // Update pulsing blue dot, accuracy circle, and smooth pan on live GPS updates
  useEffect(() => {
    const map = mapInstanceRef.current;
    const coords = liveLocation.coords;
    if (!map || !coords) return;

    const latLng: [number, number] = [coords.lat, coords.lng];
    const accuracyRadius = Math.max(coords.accuracy || 15, 5);

    if (!accuracyCircleRef.current) {
      accuracyCircleRef.current = L.circle(latLng, {
        radius: accuracyRadius,
        color: '#2563EB',
        weight: 1.5,
        opacity: 0.55,
        fillColor: '#60A5FA',
        fillOpacity: 0.18,
      }).addTo(map);
    } else {
      accuracyCircleRef.current.setLatLng(latLng);
      accuracyCircleRef.current.setRadius(accuracyRadius);
    }

    if (!liveMarkerRef.current) {
      const blueDotIcon = L.divIcon({
        className: 'live-gps-marker-wrapper',
        html: '<div class="live-gps-pin" aria-label="आपकी लाइव लोकेशन"><span class="live-gps-pulse"></span><span class="live-gps-core"></span></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      liveMarkerRef.current = L.marker(latLng, {
        icon: blueDotIcon,
        zIndexOffset: 1000,
      })
        .bindPopup('आपकी वर्तमान लाइव लोकेशन')
        .addTo(map);
    } else {
      liveMarkerRef.current.setLatLng(latLng);
    }

    if (!hasCenteredInitialFixRef.current) {
      hasCenteredInitialFixRef.current = true;
      setFollowingState(true);
      map.setView(latLng, STREET_ZOOM, { animate: true });
    } else if (isFollowingRef.current) {
      map.panTo(latLng, { animate: true, duration: 0.65 });
    }
  }, [liveLocation.coords]);

  // Fallback center on India (22.5937, 78.9629, zoom 5) if GPS permission is denied
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (liveLocation.status === 'denied' && !liveLocation.coords) {
      map.setView(INDIA_CENTER, INDIA_FALLBACK_ZOOM, { animate: true });
    }
  }, [liveLocation.status, liveLocation.coords]);

  // Debounced OpenStreetMap Nominatim search for Indian streets & PIN codes
  const executeNominatimSearch = async (queryText: string, signal?: AbortSignal) => {
    const trimmed = queryText.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      setSearchError(null);
      return;
    }

    setSearching(true);
    setSearchError(null);

    try {
      const params = new URLSearchParams({
        format: 'jsonv2',
        countrycodes: 'in',
        limit: '6',
        addressdetails: '1',
        'accept-language': 'en,hi',
        q: trimmed,
      });

      const response = await fetch(`https://nominatim.openstreetmap.org/search?${params.toString()}`, {
        signal,
        headers: {
          Accept: 'application/json',
        },
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = (await response.json()) as NominatimResult[];
      setSearchResults(Array.isArray(data) ? data : []);
      setShowDropdown(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setSearchError('खोज परिणाम लोड करने में समस्या आई। कृपया पुनः प्रयास करें।');
      setShowDropdown(true);
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (skipNextSearchRef.current) {
      skipNextSearchRef.current = false;
      return;
    }

    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      setSearchResults([]);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void executeNominatimSearch(trimmed, controller.signal);
    }, 450);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeNominatimSearch(searchQuery);
  };

  const handleSelectPlace = (place: NominatimResult) => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const lat = Number.parseFloat(place.lat);
    const lon = Number.parseFloat(place.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;

    const targetZoom = /^\d{6}$/.test(searchQuery.trim()) ? 15 : 18;
    skipNextSearchRef.current = true;
    setFollowingState(false);
    setShowDropdown(false);
    setSelectedPlaceName(place.display_name);
    setSearchQuery(place.display_name.split(',')[0] || place.display_name);

    if (searchMarkerRef.current) {
      searchMarkerRef.current.remove();
    }

    const pinIcon = L.divIcon({
      className: 'live-gps-marker-wrapper',
      html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#DC2626;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.35);color:#fff;">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
      </div>`,
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });

    const popupNode = document.createElement('div');
    popupNode.style.fontSize = '12px';
    popupNode.style.lineHeight = '1.4';
    popupNode.style.maxWidth = '220px';
    const strongEl = document.createElement('strong');
    strongEl.textContent = place.display_name;
    popupNode.appendChild(strongEl);

    searchMarkerRef.current = L.marker([lat, lon], { icon: pinIcon })
      .bindPopup(popupNode)
      .addTo(map)
      .openPopup();

    map.flyTo([lat, lon], targetZoom, { duration: 0.9 });
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setShowDropdown(false);
    setSelectedPlaceName(null);
    if (searchMarkerRef.current) {
      searchMarkerRef.current.remove();
      searchMarkerRef.current = null;
    }
  };

  const handleRecenter = () => {
    const map = mapInstanceRef.current;
    setFollowingState(true);

    if (liveLocation.coords && map) {
      map.flyTo([liveLocation.coords.lat, liveLocation.coords.lng], STREET_ZOOM, {
        duration: 0.75,
      });
    } else {
      hasCenteredInitialFixRef.current = false;
      liveLocation.requestLocation();
    }
  };

  const handleEnableGpsClick = () => {
    hasCenteredInitialFixRef.current = false;
    setFollowingState(true);
    liveLocation.requestLocation();
  };

  const handleZoom = (delta: number) => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (delta > 0) {
      map.zoomIn();
    } else {
      map.zoomOut();
    }
  };

  const uniquePhones = getUniqueContactPhones(contacts);
  const locationShareMessage = liveLocation.coords
    ? buildLocationShareMessage({
        userName,
        lat: liveLocation.coords.lat,
        lng: liveLocation.coords.lng,
        accuracy: liveLocation.coords.accuracy,
      })
    : '';

  const dispatchLocationSms = async (phones: string[], message: string, targetLabel: string) => {
    setShareStatus({
      kind: 'sending',
      text: `${targetLabel} को लाइव लोकेशन SMS भेजा जा रहा है...`,
    });

    try {
      const resp = await fetch(resolveApiUrl('/api/send-emergency-sms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipients: phones, message }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        configured?: boolean;
        sentCount?: number;
        error?: string;
      };

      if (resp.ok && data.configured && (data.sentCount ?? 0) > 0) {
        setShareStatus({
          kind: 'gateway_sent',
          text: `${targetLabel} (${phones.join(', ')}) को आपकी लाइव लोकेशन सफलतापूर्वक भेज दी गई है।`,
        });
        return;
      }

      if (data.configured === false) {
        setShareStatus({
          kind: 'device_opened',
          text: `${targetLabel} (${phones.join(', ')}) के लिए आपके डिवाइस का SMS ऐप लाइव लोकेशन के साथ खोला गया है — कृपया SMS ऐप में Send दबाएँ।`,
        });
        return;
      }

      setShareStatus({
        kind: 'error',
        text:
          data.error ||
          `${targetLabel} के लिए डिवाइस का SMS ऐप खोला गया है। यदि यह कंप्यूटर पर नहीं खुला, तो WhatsApp या कॉपी विकल्प का उपयोग करें।`,
      });
    } catch {
      setShareStatus({
        kind: 'device_opened',
        text: `${targetLabel} (${phones.join(', ')}) के लिए आपके डिवाइस का SMS ऐप लाइव लोकेशन के साथ खोला गया है — कृपया SMS ऐप में Send दबाएँ।`,
      });
    }
  };

  const handleShareLocationClick = () => {
    setShareOpen(true);
    setCopiedLocation(false);

    if (!liveLocation.coords) {
      liveLocation.requestLocation();
      setShareStatus({
        kind: 'waiting_gps',
        text: 'आपकी वर्तमान GPS लोकेशन प्राप्त की जा रही है। लोकेशन मिलते ही आप नीचे से शेयर कर सकेंगे।',
      });
      return;
    }

    if (uniquePhones.length === 0) {
      setShareStatus({
        kind: 'no_contacts',
        text: 'अभी कोई संपर्क नंबर जुड़ा नहीं है। लोकेशन शेयर करने के लिए कम से कम एक संपर्क जोड़ें।',
      });
      return;
    }

    const message = buildLocationShareMessage({
      userName,
      lat: liveLocation.coords.lat,
      lng: liveLocation.coords.lng,
      accuracy: liveLocation.coords.accuracy,
    });
    const smsUri = buildMultiSmsUri(contacts, message);
    if (smsUri) {
      triggerSmsUri(smsUri);
    }

    void dispatchLocationSms(uniquePhones, message, `सभी ${uniquePhones.length} संपर्क नंबरों`);
  };

  const handleCopyLocationMessage = async () => {
    if (!locationShareMessage) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(locationShareMessage);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = locationShareMessage;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedLocation(true);
      window.setTimeout(() => setCopiedLocation(false), 2500);
    } catch {
      setShareStatus({
        kind: 'error',
        text: 'लोकेशन संदेश कॉपी नहीं हो सका।',
      });
    }
  };

  const handleNativeShare = async () => {
    if (!locationShareMessage || typeof navigator === 'undefined' || !navigator.share) return;
    try {
      await navigator.share({
        title: 'मेरी लाइव लोकेशन - Heart Rakshak AI',
        text: locationShareMessage,
      });
    } catch {
      // User dismissed native share sheet
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 w-[100vw] h-[100dvh] overflow-hidden bg-[#EAE6DF]"
      role="region"
      aria-label="पूर्ण-स्क्रीन लाइव भारत मानचित्र"
    >
      {/* Full-Screen Leaflet Map Container */}
      <div
        ref={mapContainerRef}
        className="w-full h-full"
        aria-label="OpenStreetMap लाइव मानचित्र"
      />

      {/* Top Floating Search Bar + Back Button */}
      <div className="pointer-events-none fixed top-0 left-0 right-0 z-[1000] p-3 sm:p-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="max-w-2xl mx-auto flex items-start gap-2.5">
          <button
            type="button"
            onClick={onClose}
            aria-label="ऐप पर वापस जाएं"
            className="pointer-events-auto min-h-[46px] min-w-[46px] px-3.5 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E8E3DC] shadow-lg text-[#1C1917] hover:bg-[#FAF9F7] active:scale-[0.97] transition-all inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
            <span className="hidden sm:inline text-sm font-semibold">वापस</span>
          </button>

          <div className="pointer-events-auto relative flex-1 min-w-0">
            <form
              onSubmit={handleSearchSubmit}
              className="flex items-center bg-white/95 backdrop-blur-md border border-[#E8E3DC] rounded-2xl shadow-lg overflow-hidden min-h-[46px]"
            >
              <button
                type="submit"
                aria-label="स्थान खोजें"
                className="min-h-[46px] min-w-[44px] flex items-center justify-center text-[#57534E] hover:text-[#1C1917] shrink-0"
              >
                <Search className="w-4 h-4" />
              </button>
              <input
                type="text"
                value={searchQuery}
                onFocus={() => {
                  if (searchResults.length > 0 || searchError) {
                    setShowDropdown(true);
                  }
                }}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="सड़क, गली, कॉलोनी या 6-अंक PIN कोड खोजें..."
                className="w-full py-2.5 pr-2 bg-transparent text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
              />
              {searching && (
                <RefreshCw className="w-4 h-4 text-[#2563EB] animate-spin mr-2 shrink-0" />
              )}
              {searchQuery && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="खोज साफ़ करें"
                  className="min-h-[44px] min-w-[40px] flex items-center justify-center text-[#78716C] hover:text-[#1C1917] shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </form>

            {/* Nominatim Search Dropdown Results */}
            {showDropdown && (searchResults.length > 0 || searchError || (!searching && searchQuery.trim().length >= 3)) && (
              <div className="mt-2 bg-white/98 backdrop-blur-md border border-[#E8E3DC] rounded-2xl shadow-xl overflow-hidden max-h-[45dvh] overflow-y-auto divide-y divide-[#F3EFEA]">
                {searchError ? (
                  <p className="px-4 py-3 text-xs text-[#B91C1C]">{searchError}</p>
                ) : searchResults.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-[#57534E]">
                    भारत में कोई मिलता-जुलता पता या PIN कोड नहीं मिला। कृपया पूरा नाम या PIN कोड लिखें।
                  </p>
                ) : (
                  searchResults.map((place) => (
                    <button
                      key={place.place_id}
                      type="button"
                      onClick={() => handleSelectPlace(place)}
                      className="w-full min-h-[48px] px-4 py-2.5 text-left hover:bg-[#FAF9F7] active:bg-[#F3EFEA] transition-colors flex items-start gap-2.5"
                    >
                      <MapPin className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                      <span className="text-xs sm:text-sm text-[#1C1917] leading-snug line-clamp-2">
                        {place.display_name}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Bottom-Left Compact GPS Status Bar + Location Share Button */}
      <div className="pointer-events-none fixed bottom-4 left-3 sm:left-4 z-[1000] max-w-[calc(100vw-5.75rem)] sm:max-w-md pb-[env(safe-area-inset-bottom)]">
        <div className="pointer-events-auto bg-white/95 backdrop-blur-md border border-[#E8E3DC] rounded-2xl shadow-lg px-3.5 py-2.5 text-xs text-[#1C1917] space-y-2">
          {liveLocation.status === 'tracking' && liveLocation.coords ? (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#2563EB] shrink-0" />
              <span className="font-semibold">लाइव GPS सक्रिय</span>
              <span className="text-[#57534E] tabular-nums">
                ±{Math.round(liveLocation.coords.accuracy)} m
              </span>
              {selectedPlaceName && (
                <span className="text-[#78716C] truncate max-w-[200px]">
                  · {selectedPlaceName.split(',')[0]}
                </span>
              )}
            </div>
          ) : liveLocation.status === 'denied' ? (
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[#B91C1C] font-semibold">
                GPS अनुमति बंद है · भारत दृश्य (Zoom 5)
              </span>
              <button
                type="button"
                onClick={handleEnableGpsClick}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#292524] active:scale-[0.98] transition-all"
              >
                GPS चालू करें
              </button>
            </div>
          ) : liveLocation.status === 'error' || liveLocation.status === 'unavailable' ? (
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[#B45309] font-medium">
                {liveLocation.errorMessage || 'GPS सिग्नल प्रतीक्षारत'}
              </span>
              <button
                type="button"
                onClick={handleEnableGpsClick}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#292524]"
              >
                GPS चालू करें
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 text-[#2563EB] animate-spin shrink-0" />
              <span className="font-medium">आपकी लाइव GPS लोकेशन खोजी जा रही है...</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleShareLocationClick}
            className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#B91C1C] text-white text-xs sm:text-sm font-semibold hover:bg-[#991B1B] active:scale-[0.98] transition-all inline-flex items-center justify-center gap-2"
          >
            <Share2 className="w-4 h-4 shrink-0" />
            <span>
              {uniquePhones.length > 0
                ? `लोकेशन शेयर करें (${uniquePhones.length} संपर्क)`
                : 'लोकेशन शेयर करें'}
            </span>
          </button>
        </div>
      </div>

      {/* Location Share Overlay Panel for Saved Contacts */}
      {shareOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="सहेजे गए संपर्कों को लाइव लोकेशन शेयर करें"
          className="fixed inset-x-3 bottom-20 sm:inset-auto sm:bottom-24 sm:left-4 z-[1100] sm:w-[430px] max-h-[70dvh] overflow-y-auto bg-white border border-[#E8E3DC] rounded-3xl shadow-2xl p-4 sm:p-5 space-y-3.5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-sm sm:text-base font-bold text-[#1C1917]">
                लाइव लोकेशन शेयर करें
              </h3>
              {liveLocation.coords ? (
                <p className="text-xs text-[#57534E] font-mono-num">
                  {liveLocation.coords.lat.toFixed(5)}, {liveLocation.coords.lng.toFixed(5)} (±
                  {Math.round(liveLocation.coords.accuracy)} m)
                </p>
              ) : (
                <p className="text-xs text-[#B45309]">GPS लोकेशन की प्रतीक्षा है...</p>
              )}
            </div>
            <button
              type="button"
              aria-label="शेयर पैनल बंद करें"
              onClick={() => setShareOpen(false)}
              className="min-h-[40px] min-w-[40px] rounded-xl text-[#57534E] hover:bg-[#F3EFEA] flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {shareStatus && (
            <div
              className={`rounded-2xl p-3 text-xs leading-relaxed flex items-start gap-2 ${
                shareStatus.kind === 'error' || shareStatus.kind === 'no_contacts'
                  ? 'bg-[#FEF2F2] border border-[#FECACA] text-[#991B1B]'
                  : shareStatus.kind === 'waiting_gps'
                  ? 'bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]'
                  : 'bg-[#F0FDFA] border border-[#99F6E4] text-[#0F766E]'
              }`}
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="font-medium">{shareStatus.text}</p>
            </div>
          )}

          {!liveLocation.coords ? (
            <button
              type="button"
              onClick={handleEnableGpsClick}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1C1917] text-white text-xs sm:text-sm font-semibold hover:bg-[#292524]"
            >
              GPS लोकेशन प्राप्त करें
            </button>
          ) : uniquePhones.length === 0 ? (
            <div className="space-y-3">
              <p className="text-xs text-[#57534E] leading-relaxed">
                जिन लोगों को आप अपनी लोकेशन भेजना चाहते हैं, कृपया पहले उनके मोबाइल नंबर जोड़ें।
              </p>
              {onOpenEmergencyContacts && (
                <button
                  type="button"
                  onClick={() => {
                    setShareOpen(false);
                    onOpenEmergencyContacts();
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#B91C1C] text-white text-xs sm:text-sm font-semibold hover:bg-[#991B1B] inline-flex items-center justify-center gap-2"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>संपर्क नंबर जोड़ें</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Broadcast Actions */}
              <div className="flex flex-wrap items-center gap-2">
                {buildMultiSmsUri(contacts, locationShareMessage) && (
                  <a
                    href={buildMultiSmsUri(contacts, locationShareMessage) ?? '#'}
                    target="_top"
                    onClick={() =>
                      void dispatchLocationSms(
                        uniquePhones,
                        locationShareMessage,
                        `सभी ${uniquePhones.length} संपर्क नंबरों`
                      )
                    }
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#292524] inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>सभी पर SMS ({uniquePhones.length})</span>
                  </a>
                )}

                {buildBroadcastWhatsAppUri(contacts, locationShareMessage) && (
                  <a
                    href={buildBroadcastWhatsAppUri(contacts, locationShareMessage) ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => void handleCopyLocationMessage()}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-[#1C1917] text-xs font-semibold hover:bg-[#F3EFEA] inline-flex items-center gap-1.5"
                >
                  {copiedLocation ? (
                    <Check className="w-3.5 h-3.5 text-[#0F766E]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedLocation ? 'कॉपी हुआ' : 'लिंक कॉपी'}</span>
                </button>

                {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="min-h-[40px] px-3 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-[#1C1917] text-xs font-semibold hover:bg-[#F3EFEA] inline-flex items-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>अन्य ऐप</span>
                  </button>
                )}
              </div>

              {/* Individual Saved Contacts */}
              <div className="divide-y divide-[#E8E3DC] border border-[#E8E3DC] rounded-2xl bg-[#FAF9F7] overflow-hidden">
                {contacts.map((c) => {
                  const normalized = normalizeSmsPhone(c.phone);
                  return (
                    <div
                      key={c.id}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs bg-white"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#1C1917] truncate">{c.name}</p>
                        <p className="text-[#57534E] font-mono-num">{normalized || c.phone}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <a
                          href={buildSingleSmsUri(c.phone, locationShareMessage)}
                          target="_top"
                          onClick={() => {
                            if (normalized) {
                              void dispatchLocationSms([normalized], locationShareMessage, c.name);
                            }
                          }}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] font-semibold text-[#1C1917] hover:bg-[#F3EFEA] inline-flex items-center gap-1"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-[#B91C1C]" />
                          <span>SMS</span>
                        </a>
                        <a
                          href={buildWhatsAppUri(c.phone, locationShareMessage)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#F0FDFA] border border-[#99F6E4] font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/50 inline-flex items-center gap-1"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Bottom-Right Floating Zoom + Re-Center 'My Location' GPS Target Button */}
      <div className="fixed bottom-4 right-3 sm:right-4 z-[1000] flex flex-col items-end gap-2.5 pb-[env(safe-area-inset-bottom)]">
        <div className="flex flex-col bg-white/95 backdrop-blur-md border border-[#E8E3DC] rounded-2xl shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={() => handleZoom(1)}
            aria-label="मैप ज़ूम इन करें"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#1C1917] hover:bg-[#FAF9F7] active:bg-[#F3EFEA] border-b border-[#E8E3DC]"
          >
            <Plus className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => handleZoom(-1)}
            aria-label="मैप ज़ूम आउट करें"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center text-[#1C1917] hover:bg-[#FAF9F7] active:bg-[#F3EFEA]"
          >
            <Minus className="w-5 h-5" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleRecenter}
          aria-label="मेरी लाइव लोकेशन पर केंद्रित करें"
          title="मेरी लाइव लोकेशन (Zoom 18)"
          className={`min-h-[52px] min-w-[52px] rounded-full border shadow-xl active:scale-[0.95] transition-all flex items-center justify-center ${
            isFollowing && liveLocation.coords
              ? 'bg-[#2563EB] border-[#1D4ED8] text-white'
              : 'bg-white border-[#E8E3DC] text-[#1C1917] hover:bg-[#FAF9F7]'
          }`}
        >
          <LocateFixed className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
};
