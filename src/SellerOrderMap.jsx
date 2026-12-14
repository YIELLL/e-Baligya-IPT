import React, { useEffect, useRef, useState } from 'react';
import { apiRequest } from './api.js';

export default function SellerOrderMap({ city, province, originCity, originProvince }) {
  const containerRef = useRef(null);
  const [message, setMessage] = useState('Loading approximate delivery area...');

  useEffect(() => {
    let active = true;
    let map;
    let mapTimer;
    setMessage('Loading approximate delivery area...');

    Promise.all([
      import('leaflet'),
      import('leaflet/dist/leaflet.css'),
      apiRequest('/regions')
    ]).then(([library, , regionData]) => {
      if (!active || !containerRef.current) return;
      const L = library.default;
      const normalize = (value) => String(value || '').trim().toLowerCase();
      const findCoordinates = (targetCity, targetProvince) => regionData.coordinates?.find((item) =>
        normalize(item.city) === normalize(targetCity) &&
        normalize(item.province) === normalize(targetProvince) &&
        Number.isFinite(Number(item.latitude)) &&
        Number.isFinite(Number(item.longitude))
      );
      const cityCoordinates = findCoordinates(city, province);
      const provinceEntry = regionData.regions
        .flatMap((region) => region.provinces)
        .find((item) => normalize(item.name) === normalize(province));
      const destination = cityCoordinates || findCoordinates(provinceEntry?.hubCity, province);
      const originProvinceEntry = regionData.regions
        .flatMap((region) => region.provinces)
        .find((item) => normalize(item.name) === normalize(originProvince));
      const origin = findCoordinates(originCity, originProvince) ||
        findCoordinates(originProvinceEntry?.hubCity, originProvince);
      map = L.map(containerRef.current, { scrollWheelZoom: false, zoomControl: true })
        .setView(destination
          ? [Number(destination.latitude), Number(destination.longitude)]
          : [12.8797, 121.774], destination ? 10 : 5);
      let usingFallbackTiles = false;
      const setMapMessage = (nextMessage) => {
        if (active) setMessage(nextMessage);
      };
      const tileLayer = L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
      }).addTo(map);
      const fallbackTileLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
        maxZoom: 19,
        attribution: 'Tiles &copy; <a href="https://www.esri.com/">Esri</a>'
      });
      tileLayer.on('tileerror', () => {
        if (!active || usingFallbackTiles) return;
        usingFallbackTiles = true;
        tileLayer.remove();
        fallbackTileLayer.addTo(map);
      });
      fallbackTileLayer.on('tileerror', () => {
        setMapMessage('Map tiles could not load. Check your internet connection; the approximate location is still shown.');
      });

      if (destination) {
        const label = cityCoordinates ? `${city}, ${province}` : `${province} regional hub`;
        const destinationPoint = [Number(destination.latitude), Number(destination.longitude)];
        const destinationIcon = L.divIcon({
          className: '',
          html: '<div style="width:28px;height:28px;border:3px solid white;border-radius:50% 50% 50% 4px;transform:rotate(-45deg);background:#14b8a6;box-shadow:0 4px 12px rgba(15,23,42,.35)"></div>',
          iconSize: [28, 28],
          iconAnchor: [14, 28]
        });
        L.marker(destinationPoint, {
          icon: destinationIcon
        }).addTo(map).bindPopup(`Approximate delivery area: ${label}`);
        if (origin) {
          const originPoint = [Number(origin.latitude), Number(origin.longitude)];
          L.circleMarker(originPoint, { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 })
            .addTo(map)
            .bindPopup(`Seller location: ${originCity || originProvince}`);
          L.polyline([originPoint, destinationPoint], {
            color: '#14b8a6',
            weight: 4,
            opacity: 0.9,
            dashArray: '8 10'
          }).addTo(map);
          map.fitBounds([originPoint, destinationPoint], { padding: [30, 30], maxZoom: 8 });
          setMapMessage(`Approximate route from ${originCity || originProvince} to ${label}.`);
        } else {
          setMapMessage(`Showing the approximate delivery area: ${label}.`);
        }
      } else {
        setMapMessage(city && province
          ? `No map coordinates are available for ${city}, ${province}. The map is centered on the Philippines.`
          : 'This order does not have a city and province to map.');
      }

      mapTimer = window.setTimeout(() => map?.invalidateSize(), 80);
    }).catch(() => {
      if (active) setMessage('The delivery map could not load. Check your connection and try again.');
    });

    return () => {
      active = false;
      window.clearTimeout(mapTimer);
      map?.remove();
    };
  }, [city, province, originCity, originProvince]);

  return (
    <div>
      <div ref={containerRef} className="h-56 w-full rounded-lg border border-gray-200 bg-gray-100 sm:h-64" aria-label="Approximate delivery area map" />
      <p className="mt-2 text-[11px] text-gray-500">{message} This map shows city/province level only.</p>
    </div>
  );
}
