/*
 * Endfield Music Map full-map surface.
 *
 * The map engine is Terra-Online/Atlos (AGPL-3.0): MusicMapCore is
 * adapted from Atlos MapCore and imports its SmoothTileLayer,
 * SmoothWheelZoom, CoverageBounds and coverage helpers unmodified.
 * Tiles are generated locally from the music map's own AKEData map
 * images (scripts/make_tiles.py); no Atlos private assets are used.
 * The parent page owns playback and sends zones via postMessage;
 * this surface only renders and reports taps. Full-map text
 * labels and jump buttons are intentionally not rendered.
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { MusicMapCore, type MapView, type RegionMeta } from './mapCore';
import tilesMeta from './tiles-meta.json';

interface ZoneShape {
    zoneId: string;
    name: string;
    mapCode: string;
    tracks: string[];
    points: [number, number][];
    unknown?: boolean;
}

interface RegionRect {
    code: string;
    rect: { left: number; top: number; width: number; height: number };
    ariaLabel?: string;
}

interface MapLabel {
    text: string;
    x: number;
    y: number;
    size?: number;
}

interface JumpMarker {
    text: string;
    x: number;
    y: number;
    target: string;
    targetArea?: string;
    direction?: string;
    ariaLabel?: string;
}

interface InitMessage {
    type: 'ef-atlos:init';
    group: string;
    regionId: string;
    view?: MapView;
    focusRect?: RegionRect['rect'];
    zones?: ZoneShape[];
    regions?: RegionRect[];
    labels?: MapLabel[];
    jumps?: JumpMarker[];
    selectedZoneId?: string | null;
    focusedCode?: string | null;
    showLabels?: boolean;
    showOutlines?: boolean;
    lang?: string;
}

interface UpdateMessage {
    type: 'ef-atlos:update';
    zones?: ZoneShape[];
    regions?: RegionRect[];
    labels?: MapLabel[];
    jumps?: JumpMarker[];
    selectedZoneId?: string | null;
    focusedCode?: string | null;
    showLabels?: boolean;
    showOutlines?: boolean;
    lang?: string;
}

type ParentMessage =
    | InitMessage
    | UpdateMessage
    | { type: 'ef-atlos:focus'; rect: RegionRect['rect'] }
    | { type: 'ef-atlos:zoom'; delta: number }
    | { type: 'ef-atlos:reset' }
    | { type: 'ef-atlos:resize' };

interface TilesMetaRegion {
    extentUnits: { w: number; h: number };
    coverage: RegionMeta['coverage'];
}

const META = {
    regions: tilesMeta as unknown as Record<string, TilesMetaRegion>,
};

const container = document.getElementById('map') as HTMLDivElement;
let group = '';
let selectedZoneId: string | null = null;
let focusedCode: string | null = null;
let showLabels = false;
let showOutlines = true;
let zones: ZoneShape[] = [];
let regions: RegionRect[] = [];
let labels: MapLabel[] = [];
let jumps: JumpMarker[] = [];

const overlay = L.layerGroup();
let downPos: { x: number; y: number } | null = null;
let dragged = false;

function post(message: Record<string, unknown>): void {
    if (window.parent !== window) {
        window.parent.postMessage(message, window.location.origin);
    }
}

const core = new MusicMapCore(container, {
    onViewChange: (regionId, view) => {
        post({ type: 'ef-atlos:view', group, regionId, view });
    },
});
overlay.addTo(core.map);

core.map.on('mousedown', (e: L.LeafletMouseEvent) => {
    downPos = { x: e.containerPoint.x, y: e.containerPoint.y };
    dragged = false;
});
core.map.on('mousemove', (e: L.LeafletMouseEvent) => {
    if (!downPos) return;
    if (
        Math.hypot(
            e.containerPoint.x - downPos.x,
            e.containerPoint.y - downPos.y,
        ) > 6
    ) {
        dragged = true;
    }
});
core.map.on('touchstart', () => {
    dragged = false;
});
core.map.on('dragstart', () => {
    dragged = true;
});

function zoneStyle(zone: ZoneShape, hover = false): L.PathOptions {
    const active =
        !zone.unknown &&
        zone.tracks.length > 0 &&
        selectedZoneId !== null &&
        zone.zoneId === selectedZoneId;
    if (zone.unknown) {
        return {
            color: showOutlines ? '#00c853' : 'transparent',
            weight: 1.4,
            fillColor: '#121212',
            fillOpacity: showOutlines ? (hover ? 0.68 : 0.55) : hover ? 0.45 : 0,
        };
    }
    if (!showOutlines) {
        return {
            color: 'transparent',
            weight: 0,
            fillColor: '#ffffff',
            fillOpacity: hover ? 0.08 : 0,
        };
    }
    return {
        color: active || hover ? '#00e676' : '#00c853',
        weight: active ? 2.2 : hover ? 1.8 : 1.4,
        fillColor: '#00c853',
        fillOpacity: active ? 0.22 : hover ? 0.14 : 0.05,
    };
}

function esc(text: string): string {
    return text.replace(/[&<>"']/g, (c) => {
        const map: Record<string, string> = {
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
        };
        return map[c];
    });
}

function renderOverlays(): void {
    overlay.clearLayers();

    // Region rects first: clicking empty ground focuses the region.
    for (const region of regions) {
        const nw = core.pointFromPercent(region.rect.left, region.rect.top);
        const se = core.pointFromPercent(
            region.rect.left + region.rect.width,
            region.rect.top + region.rect.height,
        );
        // Invisible focus target only: no outer square frame.
        const rect = L.rectangle(L.latLngBounds(se, nw), {
            color: 'transparent',
            weight: 0,
            fillColor: '#ffffff',
            fillOpacity: 0,
            interactive: true,
        });
        rect.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e.originalEvent);
            if (dragged) return;
            post({ type: 'ef-atlos:region', group, code: region.code });
        });
        rect.addTo(overlay);
    }

    // Music zones: largest first so nested shapes win clicks,
    // unknown always last/on top and never falls through.
    const area = (zone: ZoneShape): number => {
        let sum = 0;
        const pts = zone.points;
        for (let i = 0; i < pts.length; i++) {
            const [x1, y1] = pts[i];
            const [x2, y2] = pts[(i + 1) % pts.length];
            sum += x1 * y2 - x2 * y1;
        }
        return Math.abs(sum / 2);
    };
    const shapes = zones.slice().sort((a, b) => {
        const au = a.unknown ? 1 : 0;
        const bu = b.unknown ? 1 : 0;
        if (au !== bu) return au - bu;
        return area(b) - area(a);
    });
    for (const zone of shapes) {
        const latlngs = zone.points.map(([x, y]) => core.pointFromPercent(x, y));
        const polygon = L.polygon(latlngs, {
            ...zoneStyle(zone),
            interactive: true,
        });
        polygon.on('mouseover', () => polygon.setStyle(zoneStyle(zone, true)));
        polygon.on('mouseout', () => polygon.setStyle(zoneStyle(zone)));
        polygon.on('click', (e: L.LeafletMouseEvent) => {
            L.DomEvent.stopPropagation(e.originalEvent);
            if (dragged) return;
            if (zone.unknown || !zone.tracks.length) {
                // Carved out: tap stops here, plays nothing.
                post({ type: 'ef-atlos:unknown', group, zoneId: zone.zoneId });
                return;
            }
            post({
                type: 'ef-atlos:zone',
                group,
                zoneId: zone.zoneId,
                mapCode: zone.mapCode,
                tracks: zone.tracks,
                name: zone.name,
            });
        });
        polygon.addTo(overlay);
        if (zone.unknown) polygon.bringToFront();
    }

    // No map text labels or jump buttons on the full map.
    void showLabels;
    void labels;
    void jumps;
}

function applyState(msg: InitMessage | UpdateMessage): void {
    if (msg.zones) zones = msg.zones;
    if (msg.regions) regions = msg.regions;
    labels = [];
    jumps = [];
    if ('selectedZoneId' in msg) selectedZoneId = msg.selectedZoneId ?? null;
    if ('focusedCode' in msg) focusedCode = msg.focusedCode ?? null;
    showLabels = false;
    if (typeof msg.showOutlines === 'boolean') showOutlines = msg.showOutlines;
    if (msg.lang) document.documentElement.lang = msg.lang;
}

function init(msg: InitMessage): void {
    const meta = META.regions[msg.regionId];
    if (!meta) {
        post({ type: 'ef-atlos:error', message: `unknown region ${msg.regionId}` });
        return;
    }
    group = msg.group;
    applyState(msg);
    core.switchRegion(
        {
            regionId: msg.regionId,
            extent: meta.extentUnits,
            coverage: meta.coverage,
            tileUrl: `clips/${msg.regionId}/{z}/{x}_{y}.webp`,
        },
        msg.view,
    );
    renderOverlays();
    if (!msg.view && msg.focusRect) {
        core.focusPercentRect(msg.focusRect, false);
    }
    post({ type: 'ef-atlos:inited', group, regionId: msg.regionId });
}

window.addEventListener('message', (event: MessageEvent) => {
    if (event.origin !== window.location.origin) return;
    const msg = event.data as ParentMessage;
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
        case 'ef-atlos:init':
            init(msg);
            break;
        case 'ef-atlos:update':
            applyState(msg);
            renderOverlays();
            break;
        case 'ef-atlos:focus':
            core.focusPercentRect(msg.rect, true);
            break;
        case 'ef-atlos:zoom':
            core.zoomBy(msg.delta);
            break;
        case 'ef-atlos:reset':
            core.fitExtent(true);
            break;
        case 'ef-atlos:resize':
            core.invalidateSize();
            break;
    }
});

window.addEventListener('resize', () => core.invalidateSize());

// Standalone visit (no parent): show Wuling so the surface is
// testable on its own. The parent page sends init immediately.
if (window.parent === window) {
    init({
        type: 'ef-atlos:init',
        group: 'wuling',
        regionId: 'Wuling',
        zones: [],
        regions: [],
        labels: [],
        jumps: [],
    });
}

post({ type: 'ef-atlos:ready' });
