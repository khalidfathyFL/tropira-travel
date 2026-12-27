"use strict";
// Shared Leaflet helpers (same approach as the icaur-v27-guide charging map):
// OpenStreetMap tiles, pins drawn in HTML/SVG and coloured by CSS, so they follow the theme.

const OSM_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors';

function makeMap(el, { center = [25.2, 55.3], zoom = 10 } = {}) {
  const map = L.map(el, { scrollWheelZoom: false, zoomControl: true, attributionControl: true }).setView(center, zoom);
  L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: OSM_ATTRIBUTION }).addTo(map);
  map.on("focus", () => map.scrollWheelZoom.enable());   // wheel-zoom only after the user clicks the map
  map.on("blur", () => map.scrollWheelZoom.disable());
  return map;
}

function fitTo(map, points, maxZoom = 14) {
  const pts = points.filter(p => p && Number.isFinite(p[0]) && Number.isFinite(p[1]));
  if (!pts.length) return;
  if (pts.length === 1) return map.setView(pts[0], maxZoom);
  map.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom });
}

// Round pin with a letter or short label (e.g. "A", "B", or a price).
function pinIcon(label, cls = "") {
  return L.divIcon({
    className: "",
    html: `<span class="map-pin ${cls}">${esc(label)}</span>`,
    iconSize: null,
    iconAnchor: [0, 0],
  });
}

const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
