// Local stand-in for @hatch/space-sdk/map.
import * as React from "react";

type Place = { label: string; lat: number; lng: number };

interface MapViewerProps {
  places: Place[];
  selectedIndex?: number | null;
  onSelectPlace?: (index: number | null) => void;
  onUnavailable?: () => void;
  className?: string;
  marker?: (place: Place, index: number, selected: boolean) => string;
}

export function MapViewer({ places, selectedIndex = null, onSelectPlace, className = "", marker }: MapViewerProps) {
  const valid = places.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const lats = valid.map((p) => p.lat);
  const lngs = valid.map((p) => p.lng);
  const minLat = Math.min(...lats, 0);
  const maxLat = Math.max(...lats, 0);
  const minLng = Math.min(...lngs, 0);
  const maxLng = Math.max(...lngs, 0);
  const spanLat = Math.max(maxLat - minLat, 0.0001);
  const spanLng = Math.max(maxLng - minLng, 0.0001);

  return (
    <div
      className={`relative overflow-hidden rounded-[var(--radius)] ${className}`}
      style={{ backgroundColor: "#f7f4e9" }}
      role="img"
      aria-label="Map of technicians"
    >
      {valid.length === 0 && (
        <div className="flex h-full w-full items-center justify-center text-sm text-[var(--dim)]">No technician locations available</div>
      )}
      {valid.map((place, index) => {
        const left = 10 + ((place.lng - minLng) / spanLng) * 80;
        const top = 90 - ((place.lat - minLat) / spanLat) * 80;
        const html = marker
          ? marker(place, index, selectedIndex === index)
          : `<span style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#0C5446;color:#FCFAEF;font-weight:800;font-size:13px">${index + 1}</span>`;
        return (
          <button
            type="button"
            key={`${place.lat}-${place.lng}-${index}`}
            title={place.label}
            onClick={() => onSelectPlace?.(selectedIndex === index ? null : index)}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${left}%`, top: `${top}%` }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </div>
  );
}
