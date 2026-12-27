import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Tooltip, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as turf from '@turf/turf';
import { getRoutes, watchPosition, speak, phrase, findPlaces, getRates } from './lib';
import './navigator-plus.css';
import Map3D from './Map3D';
// Летний режим сохранён в summerMode.js (закомментирован)

const Icon = ({ d }) => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="22" height="22"><path d={d} /></svg>;
const I = {
    locate: 'M12 2v4M12 18v4M2 12h4M18 12h4M12 7a5 5 0 100 10 5 5 0 000-10',
    car: 'M5 17H3v-5l2-5h14l2 5v5h-2M3 12h18M7 17a2 2 0 104 0M13 17a2 2 0 104 0',
    walk: 'M13 4h.01M10 21l2-6-2-3 1-5 3 3 3 1M14 15l2 6M11 7l-4 2v4',
    theme: 'M21 13A9 9 0 1111 3a7 7 0 0010 10z',
    money: 'M4 7h13l-3-3M20 17H7l3 3',
    trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
    park: 'M7 21V3h6a5 5 0 010 10H7',
};
const PLACES = [['fuel', 'Заправки'], ['hospital', 'Больницы'], ['cafe', 'Кафе'], ['restaurant', 'Рестораны']];

const arrowIcon = L.divIcon({
    className: 'me', iconSize: [90, 90], iconAnchor: [45, 45],
    html: `<div class="me-tilt"><div class="me-rot"><svg viewBox="0 0 90 90"><defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#1100ff"/><stop offset="1" stop-color="#ff9d00"/></linearGradient></defs>
    <path d="M45 45L20 2Q45-8 70 2Z" fill="url(#g)" opacity=".28"/><path d="M45 23L63 63L45 54Z" fill="#ff9d00"/><path d="M45 23L27 63L45 54Z" fill="#2a1cff"/><path d="M45 23L63 63L45 54L27 63Z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/></svg></div></div>`,
});
const REST_MS = 2 * 60 * 60 * 1000; // напоминать об отдыхе раз в 2 часа
const STOPS = { cafe: ['Кофейня', 'кофейню'], fuel: ['Заправка', 'заправку'] };
const dot = (cls) => L.divIcon({ className: cls, iconSize: [22, 22], iconAnchor: [11, 11] });
const destIcon = dot('pin dest'), placeIcon = dot('pin'), carIcon = dot('pin car');

const fmtTime = (sec) => {
    const m = Math.round(sec / 60), d = Math.floor(m / 1440), h = Math.floor(m / 60) % 24;
    return [d && `${d} д`, h && `${h} ч`, `${m % 60} мин`].filter(Boolean).join(' ');
};
const fmtDist = (km) => (km < 1 ? `${Math.round(km * 100) * 10} м` : `${km.toFixed(1)} км`);
// За рулём: после каждых 9 ч пути 11 ч отдыха
const withRest = (sec) => sec + Math.max(0, Math.ceil(sec / 32400) - 1) * 39600;

// Коды погоды Open-Meteo
const sky = (c) => c >= 95 ? ['⛈️', 'гроза'] : c >= 85 ? ['🌨️', 'снегопад'] : c >= 80 ? ['🌧️', 'ливень']
    : c >= 71 ? ['🌨️', 'снег'] : [56, 57, 66, 67].includes(c) ? ['🧊', 'ледяной дождь'] : c >= 61 ? ['🌧️', 'дождь']
        : c >= 51 ? ['🌦️', 'морось'] : c >= 45 ? ['🌫️', 'туман'] : c === 3 ? ['☁️', 'пасмурно'] : c >= 1 ? ['⛅', 'облачно'] : ['☀️', 'ясно'];
const deg = (t) => `${t > 0 ? '+' : ''}${Math.round(t)}°`;
const hhmm = (ms) => new Date(ms).toLocaleString('ru-RU', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const weatherIcon = (w) => L.divIcon({ className: 'wx-pin', iconSize: [64, 28], iconAnchor: [32, 40], html: `<span>${sky(w.code)[0]} ${deg(w.temp)}</span>` });

// Погода в точках маршрута на время, когда вы там будете
function useRouteWeather(route, mode, doneRef) {
    const [points, setPoints] = useState([]);
    const [error, setError] = useState(false);
    const [tick, setTick] = useState(0);
    const names = useRef(new Map());
    useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 15 * 60 * 1000); return () => clearInterval(id); }, []);
    useEffect(() => { setPoints([]); }, [route]);
    useEffect(() => {
        if (!route) return;
        let stale = false;
        (async () => {
            const total = route.distance / 1000, done = doneRef.current;
            const gap = Math.max(50, total / 8);
            const kms = [];
            for (let km = 0; km < total - gap / 2; km += gap) kms.push(km);
            kms.push(total);
            const list = kms.map((km) => {
                const [lon, lat] = turf.along(route.geometry, km).geometry.coordinates;
                const sec = route.duration * Math.max(0, km - done) / total;
                return { km, pos: [lat, lon], at: Date.now() + (mode === 'car' ? withRest(sec) : sec) * 1000 };
            });
            const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${list.map((w) => w.pos[0].toFixed(3))}&longitude=${list.map((w) => w.pos[1].toFixed(3))}&hourly=temperature_2m,weather_code&forecast_days=7&timeformat=unixtime`);
            if (!r.ok) throw new Error(r.status);
            const data = [await r.json()].flat();
            const ready = list.flatMap((w, i) => {
                const h = data[i].hourly, j = h.time.findIndex((t) => t * 1000 >= w.at - 1800000);
                return j < 0 ? [] : [{ ...w, temp: h.temperature_2m[j], code: h.weather_code[j], name: names.current.get(String(w.pos)) }];
            });
            if (stale) return;
            setPoints(ready); setError(false);
            // Названия местностей: по одному запросу в секунду (правило Nominatim)
            for (const w of ready) {
                if (w.name) continue;
                await new Promise((ok) => setTimeout(ok, 1100));
                if (stale) return;
                const d = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&accept-language=ru&lat=${w.pos[0]}&lon=${w.pos[1]}`)).json();
                const name = d.name || d.address?.state;
                if (!name || stale) continue;
                names.current.set(String(w.pos), name);
                setPoints((all) => all.map((x) => (x.km === w.km ? { ...x, name } : x)));
            }
        })().catch(() => !stale && setError(true));
        return () => { stale = true; };
    }, [route, mode, tick]);
    return [points, error];
}

function Events({ onClick, onDrag }) {
    useMapEvents({ click: (e) => onClick([e.latlng.lat, e.latlng.lng]), dragstart: onDrag });
    return null;
}

function Currency() {
    const [rates, setRates] = useState(null);
    const [error, setError] = useState(false);
    const [amount, setAmount] = useState('1000');
    const [from, setFrom] = useState('RUB');
    useEffect(() => { getRates().then(setRates).catch(() => setError(true)); }, []);
    if (!rates) return <p>{error ? 'Курсы не загрузились. Проверьте интернет.' : 'Загружаю курсы…'}</p>;
    const codes = ['RUB', 'EUR', 'AMD', 'USD'];
    return <>
        <div className="row">
            <input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            <select value={from} onChange={(e) => setFrom(e.target.value)}>{codes.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
        {codes.filter((c) => c !== from).map((c) => <div className="row between" key={c}><span>{c}</span><b>{(amount / rates[from] * rates[c]).toLocaleString('ru-RU', { maximumFractionDigits: 2 })}</b></div>)}
        <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">Rates By Exchange Rate API</a>
    </>;
}

export default function Navigator() {
    const [map, setMap] = useState(null);
    const [pos, setPos] = useState(null);
    const [dest, setDest] = useState(null);
    const [mode, setMode] = useState('car');
    const [routes, setRoutes] = useState([]);
    const [active, setActive] = useState(0);
    const [going, setGoing] = useState(false);
    const [query, setQuery] = useState('');
    const [places, setPlaces] = useState([]);
    const [dark, setDark] = useState(false);
    const [money, setMoney] = useState(false);
    const [msg, setMsg] = useState('');
    const [reroute, setReroute] = useState(0);
    const [via, setVia] = useState(null);
    const [showSteps, setShowSteps] = useState(false);
    const [askStop, setAskStop] = useState(false);
    const [stopType, setStopType] = useState('cafe');
    const [car, setCar] = useState(() => { try { return JSON.parse(localStorage.getItem('car')); } catch { return null; } });

    const marker = useRef(null), shown = useRef(null), heading = useRef(0), prev = useRef(null);
    const moving = useRef(false), hasCompass = useRef(false), angle = useRef(0), doneRef = useRef(0);
    const [is3d, setIs3d] = useState(false);
    const [showWeather, setShowWeather] = useState(false);
    const follow = useRef(true), spoken = useRef(new Set()), lastReroute = useRef(0);

    useEffect(() => watchPosition(({ coords }) => {
        const p = [coords.latitude, coords.longitude];
        const from = prev.current && [prev.current[1], prev.current[0]];
        const dist = from ? turf.distance(from, [p[1], p[0]]) : 0;
        moving.current = coords.speed != null ? coords.speed > 1.5 : dist > 0.02;
        if (moving.current || !hasCompass.current) {
            if (coords.heading != null && coords.speed > 1) heading.current = coords.heading;
            else if (dist > 0.005) heading.current = turf.bearing(from, [p[1], p[0]]);
        }
        if (!from || dist > 0.005) prev.current = p;
        setPos(p);
        // убираем только сообщения о геолокации, остальные не трогаем
        setMsg((m) => (/геолокац|местоположени|HTTPS/i.test(m) ? '' : m));
    }, setMsg), []);

    // Поворот стрелки по короткой дуге
    const rotate = () => {
        const rot = marker.current?.getElement()?.querySelector('.me-rot');
        if (!rot) return;
        angle.current += ((((heading.current - angle.current) % 360) + 540) % 360) - 180;
        rot.style.transform = `rotate(${angle.current}deg)`;
    };

    // Компас: пока стоим или идём медленно, стрелка смотрит туда же, куда телефон
    useEffect(() => {
        const onTurn = (e) => {
            const raw = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
            if (raw == null) return;
            hasCompass.current = true;
            if (moving.current) return;
            const target = (raw + (window.screen.orientation?.angle || 0)) % 360;
            const diff = ((target - heading.current + 540) % 360) - 180;
            if (Math.abs(diff) < 1.5) return; // гасим дрожание
            heading.current = (heading.current + diff * 0.25 + 360) % 360;
            rotate();
        };
        const events = ['deviceorientationabsolute', 'deviceorientation'];
        events.forEach((n) => window.addEventListener(n, onTurn));
        return () => events.forEach((n) => window.removeEventListener(n, onTurn));
    }, []);
    // iPhone даёт компас только после разрешения по нажатию
    const askCompass = () => { window.DeviceOrientationEvent?.requestPermission?.().catch(() => { }); };

    // Прогресс по маршруту
    const route = routes[active];
    let nav = null;
    if (route && pos) {
        const snap = turf.nearestPointOnLine(route.geometry, turf.point([pos[1], pos[0]]));
        const done = snap.properties.location; // км от старта
        const total = route.distance / 1000;
        let at = 0, next = null;
        const steps = [];
        for (const s of route.legs.flatMap((l) => l.steps)) {
            if (s.maneuver.type !== 'depart') {
                const item = { step: s, at, km: at / 1000 - done };
                steps.push(item);
                if (!next && item.km > 0.01) next = item;
            }
            at += s.distance;
        }
        const left = Math.max(0, total - done);
        nav = { steps, next, left, sec: route.duration * (left / total || 0), off: snap.properties.dist, snap: snap.geometry.coordinates, progress: Math.min(100, done / total * 100) };
    }

    doneRef.current = nav ? route.distance / 1000 - nav.left : 0;
    const [weather, weatherError] = useRouteWeather(route, mode, doneRef);
    const here = weather.reduce((best, w) => (!best || Math.abs(w.km - doneRef.current) < Math.abs(best.km - doneRef.current) ? w : best), null);
    const ahead = here && weather[weather.indexOf(here) + 1];

    // Конец первого участка при заезде — это остановка, а не цель
    const say = (step) => (via && step === route?.legs[0].steps.at(-1) ? 'остановка по пути' : phrase(step));

    // Плавное движение стрелки
    useEffect(() => {
        if (!pos || !marker.current) return;
        const target = going && nav && nav.off < 0.03 ? [nav.snap[1], nav.snap[0]] : pos;
        const from = shown.current || target, start = performance.now();
        rotate();
        if (follow.current && map) map.setView(target, going ? 17 : Math.max(map.getZoom(), 15), { animate: true, duration: 0.9 });
        let frame;
        const tick = (now) => {
            const k = Math.min(1, (now - start) / 900);
            shown.current = [from[0] + (target[0] - from[0]) * k, from[1] + (target[1] - from[1]) * k];
            marker.current?.setLatLng(shown.current);
            if (k < 1) frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [pos, map, going]);

    // Голос и перестроение
    useEffect(() => {
        if (!going || !nav) return;
        const n = nav.next;
        if (n) for (const [limit, key] of [[0.06, 'near'], [0.5, 'far']]) {
            if (n.km <= limit && !spoken.current.has(key + n.at)) {
                spoken.current.add(key + n.at);
                if (key === 'near') spoken.current.add('far' + n.at);
                speak(key === 'far' ? `Через ${Math.round(n.km * 100) * 10} метров ${say(n.step)}` : say(n.step));
                break;
            }
        }
        if (nav.off > 0.07 && Date.now() - lastReroute.current > 15000) {
            lastReroute.current = Date.now();
            setReroute((x) => x + 1);
        }
    }, [pos, going]);

    // Маршрут строится только при смене цели, режима или при съезде
    useEffect(() => {
        if (!dest || !pos) return;
        let stale = false;
        getRoutes(pos, dest, mode, via).then((r) => {
            if (stale) return;
            setRoutes(r); setActive(0); spoken.current.clear();
            if (!going && map) { follow.current = false; map.fitBounds(L.geoJSON(r[0].geometry).getBounds(), { padding: [60, 60] }); }
        }).catch((e) => !stale && setMsg(`Не удалось построить маршрут: ${e.message}`));
        return () => { stale = true; };
    }, [dest, via, mode, reroute, !!pos]);

    const choose = (d) => { setRoutes([]); setGoing(false); setVia(null); setShowSteps(false); setAskStop(false); setDest(d); };
    const stop = () => { choose(null); setQuery(''); };
    const locate = () => { askCompass(); if (pos && map) { follow.current = true; map.setView(pos, 16, { animate: true }); } };

    useEffect(() => {
        if (!going || mode !== 'car') return;
        const id = setInterval(() => { setAskStop(true); speak('Вы давно в пути. Сделать остановку?'); }, REST_MS);
        return () => clearInterval(id);
    }, [going, mode]);

    const findStop = async () => {
        if (!pos) return;
        const [label, accusative] = STOPS[stopType];
        setAskStop(false); setMsg(`Ищу ${accusative}…`);
        try {
            const from = [pos[1], pos[0]];
            const km = (p) => turf.distance(from, [p[1], p[0]]);
            const ahead = (p) => Math.abs(((turf.bearing(from, [p[1], p[0]]) - heading.current + 540) % 360) - 180) < 90;
            const all = (await findPlaces(stopType, pos)).sort((a, b) => km(a.pos) - km(b.pos));
            const found = all.find((c) => ahead(c.pos)) || all[0];
            if (!found) return setMsg(`${label}: в радиусе 5 км ничего не найдено`);
            setPlaces([found]); setVia(found.pos); follow.current = true;
            setMsg(`Заезжаем: ${found.name}, ${fmtDist(km(found.pos))} по прямой`);
            speak(`Строю маршрут через ${accusative}`);
        } catch { setMsg('Поиск не удался, попробуйте позже'); }
    };
    // Убираем заезд: маршрут снова ведёт прямо к цели
    const removeStop = () => {
        setVia(null); setPlaces([]); follow.current = true;
        setMsg('Остановка убрана, едем к цели');
        speak('Продолжаем маршрут');
    };

    const search = async (e) => {
        e.preventDefault();
        if (!query) return;
        try {
            const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=ru&q=${encodeURIComponent(query)}`);
            const d = await r.json();
            if (d[0]) choose([+d[0].lat, +d[0].lon]); else setMsg('Ничего не найдено. Уточните адрес.');
        } catch { setMsg('Поиск недоступен. Проверьте интернет.'); }
    };
    const nearby = async (type) => {
        if (!pos) return setMsg('Сначала нужно определить местоположение');
        setMsg('Ищу рядом…');
        try {
            const list = await findPlaces(type, pos);
            setPlaces(list);
            setMsg(list.length ? '' : 'В радиусе 5 км ничего не найдено');
            if (list.length && map) { follow.current = false; map.fitBounds(list.map((p) => p.pos), { maxZoom: 15 }); }
        } catch { setMsg('Поиск мест сейчас недоступен, попробуйте позже'); }
    };
    const parkCar = () => {
        if (car) return choose(car);
        if (!pos) return;
        setCar(pos); setMsg('Место машины сохранено');
        try { localStorage.setItem('car', JSON.stringify(pos)); } catch { /* приватный режим */ }
    };
    const forgetCar = () => { setCar(null); try { localStorage.removeItem('car'); } catch { /* приватный режим */ } };

    return (
        <div className={`voxel-map-wrapper ${dark ? 'dark' : ''}`}>
            <div className="hud top">
                {going && nav?.next ? (
                    <div className="turn"><b>{fmtDist(nav.next.km)}</b><span>{say(nav.next.step)}</span></div>
                ) : <>
                    <form className="card row" onSubmit={search}>
                        <input placeholder="Куда едем?" value={query} onChange={(e) => setQuery(e.target.value)} />
                        {(query || dest) && <button type="button" onClick={stop} aria-label="Очистить">✕</button>}
                        <button className="grad">Найти</button>
                    </form>
                    <div className="chips">{PLACES.map(([t, n]) => <button key={t} onClick={() => nearby(t)}>{n}</button>)}
                        {places.length > 0 && <button onClick={() => setPlaces([])}>Скрыть</button>}</div>
                </>}
                {nav && here && (
                    <button className="card wx-now" onClick={() => setShowWeather(true)}>
                        <span>{sky(here.code)[0]} <b>{deg(here.temp)}</b> {here.name || 'здесь'}, {sky(here.code)[1]}</span>
                        {ahead && <small>Дальше: {ahead.name || fmtDist(ahead.km - doneRef.current)} {sky(ahead.code)[0]} {deg(ahead.temp)}</small>}
                        <small>Вся погода по пути ›</small>
                    </button>
                )}
                {nav && weatherError && <div className="card">Погода сейчас не загрузилась</div>}
                {via && <button className="grad" style={{ alignSelf: 'flex-end' }} onClick={removeStop}>✕ Убрать остановку</button>}
                {msg && <div className="card" role="status" onClick={() => setMsg('')}>{msg}</div>}
            </div>

            <div className="tools">
                <button onClick={locate} aria-label="Где я"><Icon d={I.locate} /></button>
                <button className={mode === 'car' ? 'grad' : ''} onClick={() => setMode('car')} aria-label="На машине"><Icon d={I.car} /></button>
                <button className={mode === 'foot' ? 'grad' : ''} onClick={() => setMode('foot')} aria-label="Пешком"><Icon d={I.walk} /></button>
                <button onClick={parkCar} aria-label={car ? 'Найти мою машину' : 'Запомнить машину'}><Icon d={I.park} /></button>
                {car && <button onClick={() => { forgetCar(); setMsg('Метка машины удалена'); }} aria-label="Удалить метку машины" title="Удалить метку машины"><Icon d={I.trash} /></button>}
                <button onClick={() => setMoney(!money)} aria-label="Калькулятор валют"><Icon d={I.money} /></button>
                <button className={is3d ? 'grad' : ''} onClick={() => setIs3d(!is3d)} aria-label="Переключить 2D и 3D">{is3d ? '2D' : '3D'}</button>
                <button onClick={() => setDark(!dark)} aria-label="Тёмная тема"><Icon d={I.theme} /></button>
            </div>

            {askStop && (
                <div className="card ask" role="dialog" aria-label="Остановка по пути">
                    <b>Куда заехать по пути?</b>
                    <div className="row">{Object.entries(STOPS).map(([type, [label]]) => (
                        <button key={type} className={stopType === type ? 'grad' : ''} aria-pressed={stopType === type} onClick={() => setStopType(type)}>{label}</button>
                    ))}</div>
                    <div className="row"><button className="grad" onClick={findStop}>Да</button><button onClick={() => setAskStop(false)}>Нет</button></div>
                </div>
            )}

            {showWeather && nav && (
                <div className="card ask wx-list" role="dialog" aria-label="Погода по пути">
                    <b>Погода по пути</b>
                    <ul>{weather.map((w) => (
                        <li key={w.km}><button onClick={() => { follow.current = false; map.setView(w.pos, 11); setShowWeather(false); }}>
                            {sky(w.code)[0]} <b>{deg(w.temp)}</b> {w.name || `${Math.round(w.km)}-й км`}
                            <small>{sky(w.code)[1]} · {w.km < doneRef.current ? 'позади' : hhmm(w.at)}</small>
                        </button></li>
                    ))}</ul>
                    <a href="https://open-meteo.com" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>
                    <button className="grad" onClick={() => setShowWeather(false)}>Закрыть</button>
                </div>
            )}

            {money && <div className="card money"><Currency /></div>}

            <div style={{ height: '100%', visibility: is3d ? 'hidden' : 'visible' }}>
                <MapContainer center={[40.1872, 44.5152]} zoom={14} zoomControl={false} className="voxel-map-container" ref={setMap}>
                    <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} attribution="&copy; OpenStreetMap" />
                    <Events onClick={(d) => !going && choose(d)} onDrag={() => { follow.current = false; }} />
                    {routes.map((r, i) => <Polyline key={`${r.distance}-${i}-${i === active}`} positions={r.geometry.coordinates.map(([x, y]) => [y, x])}
                        pathOptions={{ color: i === active ? '#3a2bff' : '#9aa0b5', weight: i === active ? 8 : 5 }} eventHandlers={{ click: (e) => { L.DomEvent.stop(e); setActive(i); } }} />)}
                    {nav && weather.map((w) => <Marker key={`w${w.km}`} position={w.pos} icon={weatherIcon(w)} eventHandlers={{ click: () => setShowWeather(true) }} />)}
                    {places.map((p) => <Marker key={p.id} position={p.pos} icon={placeIcon} eventHandlers={{ click: () => (going ? setVia(p.pos) : choose(p.pos)) }}><Tooltip>{p.name}</Tooltip></Marker>)}
                    {car && <Marker position={car} icon={carIcon} eventHandlers={{ contextmenu: forgetCar }}><Tooltip>Моя машина</Tooltip></Marker>}
                    {dest && <Marker position={dest} icon={destIcon} />}
                    {pos && <Marker ref={(m) => { marker.current = m; if (m && shown.current) m.setLatLng(shown.current); }} position={shown.current || pos} icon={arrowIcon} />}
                </MapContainer>
            </div>

            {is3d && map && <Map3D leaflet={map} pos={going && nav && nav.off < 0.03 ? [nav.snap[1], nav.snap[0]] : pos}
                heading={heading} follow={follow} going={going} routes={routes} active={active} places={places}
                weather={nav ? weather : []} weatherHtml={(w) => `<span>${sky(w.code)[0]} ${deg(w.temp)}</span>`} dest={dest} car={car}
                onRoute={setActive} onClick={(d) => !going && choose(d)} onPlace={(p) => (going ? setVia(p.pos) : choose(p.pos))} onWeather={() => setShowWeather(true)} />}

            {nav && (
                <div className="hud bottom card">
                    <div className="row between"><strong>{fmtTime(nav.sec)}</strong><span>{fmtDist(nav.left)}</span></div>
                    {mode === 'car' && nav.sec > 32400 && <div>С ночным отдыхом: около {fmtTime(withRest(nav.sec))} (без пробок и очередей на границах)</div>}
                    <div className="bar"><i style={{ width: `${nav.progress}%` }} /></div>
                    <div className='button-down'>
                        {!via && <button className='ostonovka' onClick={() => setAskStop(true)}>Остановка по пути</button>}
                        <hr className='hr' />
                        <button className='po-sogam' onClick={() => setShowSteps(!showSteps)}>{showSteps ? 'Скрыть шаги' : 'По шагам'}</button>
                    </div>
                    {showSteps && <ol className="steps">{nav.steps.filter((s) => s.km > 0).map((s) => (
                        <li key={s.at}><button onClick={() => {
                            const [x, y] = s.step.maneuver.location;
                            follow.current = false; map.setView([y, x], 17); speak(say(s.step));
                        }}><b>{fmtDist(s.km)}</b> {say(s.step)}</button></li>
                    ))}</ol>}
                    {going ? <button className="stop" onClick={stop}>Завершить</button> :
                        <button className="grad" onClick={() => { askCompass(); setGoing(true); follow.current = true; speak('Поехали'); }}>Поехали</button>}
                </div>
            )}
        </div>
    );
}