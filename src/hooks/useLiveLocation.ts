import { useCallback, useEffect, useRef, useState } from 'react';

export interface LiveCoordinates {
  lat: number;
  lng: number;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export type GpsTrackingStatus =
  | 'requesting'
  | 'tracking'
  | 'denied'
  | 'unavailable'
  | 'error';

export interface LiveLocationState {
  coords: LiveCoordinates | null;
  status: GpsTrackingStatus;
  errorMessage: string | null;
  requestLocation: () => void;
}

export function useLiveLocation(): LiveLocationState {
  const [coords, setCoords] = useState<LiveCoordinates | null>(null);
  const [status, setStatus] = useState<GpsTrackingStatus>('requesting');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const watchIdRef = useRef<number | null>(null);

  const clearExistingWatch = useCallback(() => {
    if (
      watchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      'geolocation' in navigator
    ) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const handleSuccess = useCallback((pos: GeolocationPosition) => {
    setCoords({
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      accuracy: pos.coords.accuracy || 20,
      heading: pos.coords.heading ?? null,
      speed: pos.coords.speed ?? null,
      timestamp: pos.timestamp,
    });
    setStatus('tracking');
    setErrorMessage(null);
  }, []);

  const beginContinuousWatch = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatus('unavailable');
      setErrorMessage('इस ब्राउज़र या डिवाइस में GPS लोकेशन उपलब्ध नहीं है।');
      return;
    }

    const startWatchWithOptions = (highAccuracy: boolean) => {
      clearExistingWatch();
      watchIdRef.current = navigator.geolocation.watchPosition(
        handleSuccess,
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            setStatus('denied');
            setErrorMessage('GPS अनुमति बंद है · भारत दृश्य (Zoom 5)');
            return;
          }
          if (highAccuracy && (err.code === err.TIMEOUT || err.code === err.POSITION_UNAVAILABLE)) {
            startWatchWithOptions(false);
            return;
          }
          setStatus('error');
          setErrorMessage('GPS सिग्नल प्राप्त नहीं हो रहा। कृपया फ़ोन/ब्राउज़र लोकेशन चालू करें।');
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 3000 : 30000,
          timeout: 15000,
        }
      );
    };

    startWatchWithOptions(true);
  }, [clearExistingWatch, handleSuccess]);

  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setStatus('unavailable');
      setErrorMessage('इस ब्राउज़र या डिवाइस में GPS लोकेशन उपलब्ध नहीं है।');
      return;
    }

    setStatus((prev) => (prev === 'tracking' ? 'tracking' : 'requesting'));
    setErrorMessage(null);

    // Synchronous call inside click handler so Mobile (Android/iOS) & Web prompt immediately
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        handleSuccess(pos);
        beginContinuousWatch();
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          setStatus('denied');
          setErrorMessage('GPS अनुमति बंद है · भारत दृश्य (Zoom 5)');
          return;
        }

        navigator.geolocation.getCurrentPosition(
          (fallbackPos) => {
            handleSuccess(fallbackPos);
            beginContinuousWatch();
          },
          (fallbackErr) => {
            if (fallbackErr.code === fallbackErr.PERMISSION_DENIED) {
              setStatus('denied');
              setErrorMessage('GPS अनुमति बंद है · भारत दृश्य (Zoom 5)');
            } else {
              setStatus('error');
              setErrorMessage('GPS सिग्नल नहीं मिला। कृपया डिवाइस की लोकेशन (GPS) चालू करें।');
            }
          },
          {
            enableHighAccuracy: false,
            maximumAge: 60000,
            timeout: 12000,
          }
        );
      },
      {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 12000,
      }
    );
  }, [beginContinuousWatch, handleSuccess]);

  useEffect(() => {
    beginContinuousWatch();

    let permissionStatus: PermissionStatus | null = null;
    let isMounted = true;

    const handlePermissionChange = () => {
      if (!isMounted || !permissionStatus) return;
      if (permissionStatus.state === 'granted') {
        requestLocation();
      } else if (permissionStatus.state === 'denied') {
        setStatus('denied');
        setErrorMessage('GPS अनुमति बंद है · भारत दृश्य (Zoom 5)');
      }
    };

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((perm) => {
          if (!isMounted) return;
          permissionStatus = perm;
          perm.addEventListener('change', handlePermissionChange);
        })
        .catch(() => {
          // Permissions API optional on older mobile browsers
        });
    }

    return () => {
      isMounted = false;
      clearExistingWatch();
      if (permissionStatus) {
        permissionStatus.removeEventListener('change', handlePermissionChange);
      }
    };
  }, [beginContinuousWatch, clearExistingWatch, requestLocation]);

  return {
    coords,
    status,
    errorMessage,
    requestLocation,
  };
}
