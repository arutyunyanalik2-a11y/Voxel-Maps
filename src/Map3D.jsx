import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import * as THREE from 'three';

const PITCH = 60;

// Настоящий 3D-конус: синий у основания, оранжевый на острие
function createCone() {
    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(96, 96);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, 0.1, 20);
    camera.up.set(0, 0, -1);

    const geo = new THREE.ConeGeometry(0.6, 2, 4).rotateX(-Math.PI / 2) // остриё вперёд
    const blue = new THREE.Color('#1100ff'), orange = new THREE.Color('#ff9d00');
    const colors = [];
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) colors.push(...blue.clone().lerp(orange, (1 - p.getZ(i)) / 2).toArray());
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const cone = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35 }));
    cone.scale.y = 0.6;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.07, 12, 60).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    ring.position.y = -0.3;
    const light = new THREE.DirectionalLight('#ffffff', 1.8);
    light.position.set(2, 4, 1);
    scene.add(cone, ring, light, new THREE.AmbientLight('#ffffff', 1.2));

    return {
        element: renderer.domElement,
        draw(turn, pitch) {
            const a = (pitch * Math.PI) / 180;
            camera.position.set(0, Math.cos(a) * 5, Math.sin(a) * 5);
            camera.lookAt(0, 0, 0);
            cone.rotation.y = (-turn * Math.PI) / 180;
            renderer.render(scene, camera);
        },
        dispose() { geo.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
    };
}

const lineData = (routes, active) => ({
    type: 'FeatureCollection',
    // активный маршрут последним, чтобы он был сверху
    features: routes.map((r, i) => ({ type: 'Feature', properties: { i, on: i === active }, geometry: r.geometry }))
        .sort((a, b) => a.properties.on - b.properties.on),
});

export default function Map3D(props) {
    const box = useRef(null);
    const latest = useRef(props);
    latest.current = props;
    const [map, setMap] = useState(null);

    useEffect(() => {
        const { leaflet } = latest.current;
        const c = leaflet.getCenter();
        const gl = new maplibregl.Map({
            container: box.current, style: 'https://tiles.openfreemap.org/styles/liberty',
            center: [c.lng, c.lat], zoom: leaflet.getZoom() - 1, pitch: PITCH,
        });
        const cone = createCone();
        const me = new maplibregl.Marker({ element: cone.element });
        let frame, bearing = 0, added = false;

        gl.on('load', () => {
            gl.addSource('route', { type: 'geojson', data: lineData([], 0) });
            gl.addLayer({
                id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
                paint: { 'line-color': ['case', ['get', 'on'], '#3a2bff', '#9aa0b5'], 'line-width': ['case', ['get', 'on'], 9, 5] }
            });
            setMap(gl);
        });
        gl.on('click', (e) => {
            const hit = gl.getLayer('route') && gl.queryRenderedFeatures(e.point, { layers: ['route'] })[0];
            if (hit) latest.current.onRoute(hit.properties.i);
            else latest.current.onClick([e.lngLat.lat, e.lngLat.lng]);
        });
        // пользователь сам двигает карту: перестаём следить
        ['dragstart', 'zoomstart', 'rotatestart', 'pitchstart'].forEach((n) => gl.on(n, (e) => { if (e.originalEvent) latest.current.follow.current = false; }));
        // переходы из списков и поиска повторяем и в 3D
        const sync = () => {
            if (latest.current.follow.current) return;
            const p = leaflet.getCenter();
            gl.easeTo({ center: [p.lng, p.lat], zoom: leaflet.getZoom() - 1 });
        };
        leaflet.on('moveend', sync);

        const tick = () => {
            const { pos, heading, follow, going } = latest.current;
            if (pos) {
                const now = added ? me.getLngLat() : { lng: pos[1], lat: pos[0] };
                const next = [now.lng + (pos[1] - now.lng) * 0.08, now.lat + (pos[0] - now.lat) * 0.08];
                me.setLngLat(next);
                if (!added) { me.addTo(gl); added = true; }
                bearing += ((((heading.current - bearing) % 360) + 540) % 360 - 180) * 0.1;
                if (follow.current && !gl.isEasing()) {
                    const zoom = gl.getZoom() + ((going ? 17 : 15.5) - gl.getZoom()) * 0.06;
                    gl.jumpTo({ center: next, zoom, pitch: PITCH, ...(going && { bearing }) });
                }
                cone.draw(bearing - gl.getBearing(), gl.getPitch());
            }
            frame = requestAnimationFrame(tick);
        };
        tick();

        return () => { cancelAnimationFrame(frame); leaflet.off('moveend', sync); cone.dispose(); gl.remove(); setMap(null); };
    }, []);

    const { routes, active, places, weather, dest, car, weatherHtml, onPlace, onWeather } = props;

    useEffect(() => { map?.getSource('route')?.setData(lineData(routes, active)); }, [map, routes, active]);

    useEffect(() => {
        if (!map) return;
        const add = (pos, cls, onTap, html) => {
            const el = document.createElement('div');
            el.className = cls;
            if (html) el.innerHTML = html; else el.style.cssText = 'width:22px;height:22px';
            if (onTap) el.addEventListener('click', (e) => { e.stopPropagation(); onTap(); });
            return new maplibregl.Marker({ element: el }).setLngLat([pos[1], pos[0]]).addTo(map);
        };
        const list = [
            ...places.map((p) => add(p.pos, 'pin', () => onPlace(p))),
            ...weather.map((w) => add(w.pos, 'wx-pin', onWeather, weatherHtml(w))),
            ...(dest ? [add(dest, 'pin dest')] : []),
            ...(car ? [add(car, 'pin car')] : []),
        ];
        return () => list.forEach((m) => m.remove());
    }, [map, places, weather, dest, car]);

    return <div ref={box} className="map3d" />;
}