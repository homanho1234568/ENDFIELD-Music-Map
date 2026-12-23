/*
 * MusicMapCore: adapted from Terra-Online/Atlos
 * talos/src/services/map/core/map.ts (MapCore) at commit
 * 9bc4d4b33707ccda303d8b648a1ae111e08b9fb2.
 *
 * Copyright (C) Terra-Online/Atlos contributors.
 * Licensed under the GNU Affero General Public License v3.0 only.
 * See the LICENSE file in the repository root and the corresponding
 * source offer linked from the hosting page.
 *
 * Adaptation notes: the marker layer, floor/layer switching,
 * satellite source, zustand stores and boundary manager of the
 * upstream MapCore are removed because the music map feeds this
 * surface with its own locally generated tiles, coverage and
 * music-zone polygons. The camera model is upstream: Leaflet
 * CRS.Simple, continuous zoom, SmoothWheelZoom constrained by
 * CoverageBounds, and SmoothTileLayer with coverage admission.
 * Those modules are imported unmodified from ../../src.
 */
import L from 'leaflet';
import { REGION_DICT } from '@/data/map';
import { TILE_SIZE, getMaxTileZoom } from '@/data/map/tiles';
import { SmoothTileLayer } from '@/services/map/core/smoothTileLayer';
import { CoverageBounds } from '@/services/map/core/coverageBounds';
import { enableSmoothWheelZoom } from '@/services/map/core/smoothWheelZoom';
import type { RegionTileCoverage } from '@/services/map/tileCoverage';

export interface RegionMeta {
    /** Atlos region id, e.g. Wuling / Valley_4 (REGION_DICT key). */
    regionId: string;
    /** Extent in CRS.Simple units: lng 0..w, lat -h..0. */
    extent: { w: number; h: number };
    coverage: RegionTileCoverage;
    /** Tile URL template with {z}/{x}/{y}, relative to this app. */
    tileUrl: string;
}

export interface MapView {
    lat: number;
    lng: number;
    zoom: number;
}

interface Options {
    onViewChange?: (regionId: string, view: MapView) => void;
}

const MAX_ZOOM = 4.5;
const MIN_ZOOM = -1;

export class MusicMapCore {
    readonly map: L.Map;
    currentRegionId = '';
    private tileLayer?: L.TileLayer;
    private coverageBounds: CoverageBounds;
    private wheelZoom: ReturnType<typeof enableSmoothWheelZoom>;
    private destroyed = false;
    private meta?: RegionMeta;

    constructor(ele: HTMLDivElement, options?: Options) {
        this.map = L.map(ele, {
            crs: L.CRS.Simple,
            minZoom: MIN_ZOOM,
            maxZoom: MAX_ZOOM,
            zoomControl: false,
            attributionControl: false,
            doubleClickZoom: false,
            scrollWheelZoom: false,
            zoomAnimation: true,
            markerZoomAnimation: true,
            fadeAnimation: true,
            zoomSnap: 0,
            zoomDelta: 0.25,
            // The parent page owns page scrolling; the map surface
            // must claim touch gestures for pan/pinch itself.
            touchZoom: true,
            dragging: true,
        });
        this.coverageBounds = new CoverageBounds(this.map);
        this.wheelZoom = enableSmoothWheelZoom(this.map, {
            enableInertia: true,
            constrainPan: (center, zoom) => this.coverageBounds.pan(center, zoom),
            constrainZoom: (center, zoom) => this.coverageBounds.zoom(center, zoom),
        });
        this.map.on('moveend', () => {
            if (!this.currentRegionId || this.destroyed) return;
            if (this.coverageBounds.isOverdragged()) return;
            const center = this.map.getCenter();
            options?.onViewChange?.(this.currentRegionId, {
                lat: center.lat,
                lng: center.lng,
                zoom: this.map.getZoom(),
            });
        });
    }

    /** Percent point of the merged extent -> Leaflet latlng. */
    pointFromPercent(xPct: number, yPct: number): L.LatLng {
        const { w, h } = this.meta?.extent ?? { w: 1, h: 1 };
        return L.latLng(-(yPct / 100) * h, (xPct / 100) * w);
    }

    bounds(): L.LatLngBounds {
        const { w, h } = this.meta?.extent ?? { w: 1, h: 1 };
        return L.latLngBounds(L.latLng(-h, 0), L.latLng(0, w));
    }

    switchRegion(meta: RegionMeta, view?: MapView): void {
        if (this.destroyed) return;
        if (!REGION_DICT[meta.regionId]) {
            throw new Error(`Region config not found for: ${meta.regionId}`);
        }
        this.wheelZoom.cancel();
        this.map.stop();
        this.coverageBounds.clear();
        this.meta = meta;
        this.currentRegionId = meta.regionId;
        this.tileLayer?.remove();

        const maxNativeZoom = getMaxTileZoom(meta.coverage, ['']);
        this.coverageBounds.setCoverage({
            coverage: meta.coverage,
            suffixes: [''],
            tileSize: TILE_SIZE,
            maxNativeZoom,
        });
        this.map.setMaxZoom(MAX_ZOOM);
        this.map.setMinZoom(MIN_ZOOM);

        if (view && [view.lat, view.lng, view.zoom].every(Number.isFinite)) {
            this.map.setView([view.lat, view.lng], this.clampZoom(view.zoom), {
                animate: false,
            });
        } else {
            this.fitExtent(false);
        }

        this.tileLayer = new SmoothTileLayer(
            meta.tileUrl,
            {
                tileSize: TILE_SIZE,
                noWrap: true,
                pane: 'tilePane',
                zIndex: 1,
                minNativeZoom: 0,
                maxNativeZoom,
                maxZoom: Math.ceil(MAX_ZOOM),
                errorTileUrl:
                    'data:image/webp;base64,UklGRhYAAABXRUJQVlA4TAoAAAAvAAAAAP8B/wE=',
            },
            meta.coverage,
            '',
        ).addTo(this.map);
        this.coverageBounds.refresh();
    }

    private clampZoom(zoom: number): number {
        return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    }

    fitExtent(animate = true): void {
        this.map.fitBounds(this.bounds(), {
            animate,
            padding: [12, 12],
        });
    }

    /** Focus a percent rect of the extent (region focus). */
    focusPercentRect(
        rect: { left: number; top: number; width: number; height: number },
        animate = true,
    ): void {
        const nw = this.pointFromPercent(rect.left, rect.top);
        const se = this.pointFromPercent(
            rect.left + rect.width,
            rect.top + rect.height,
        );
        this.map.fitBounds(L.latLngBounds(se, nw), {
            animate,
            padding: [28, 28],
            maxZoom: 2.6,
        });
    }

    setView(view: MapView, animate = true): void {
        this.map.setView([view.lat, view.lng], this.clampZoom(view.zoom), {
            animate,
        });
    }

    zoomBy(delta: number): void {
        this.map.setZoom(this.clampZoom(this.map.getZoom() + delta), {
            animate: true,
        });
    }

    invalidateSize(): void {
        this.map.invalidateSize({ animate: false });
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.wheelZoom.dispose();
        this.coverageBounds.dispose();
        this.map.remove();
    }
}
