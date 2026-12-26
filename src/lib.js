import * as tts from '@mintplex-labs/piper-tts-web';

const getJson = async (url, opts) => {
    const r = await fetch(url, opts);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
};

// Отдельные серверы для машины и пешехода
export async function getRoutes(a, b, mode, via) {
    const points = [a, via, b].filter(Boolean).map((p) => `${p[1]},${p[0]}`).join(';');
    const d = await getJson(`https://routing.openstreetmap.de/routed-${mode}/route/v1/driving/${points}?overview=full&geometries=geojson&steps=true&alternatives=true`);
    if (!d.routes?.length) throw new Error('Маршрут не найден');
    return d.routes;
}

export function watchPosition(onPos, onError) {
    if (!window.isSecureContext) return onError('Геолокация работает только по HTTPS или на localhost'), () => { };
    if (!navigator.geolocation) return onError('Браузер не поддерживает геолокацию'), () => { };
    let id;
    const start = (precise) => {
        id = navigator.geolocation.watchPosition(onPos, (e) => {
            if (e.code !== 1 && precise) { // нет GPS: пробуем по Wi-Fi и сети
                navigator.geolocation.clearWatch(id);
                start(false);
            } else onError(e.code === 1 ? 'Разрешите доступ к местоположению в настройках браузера' : 'Не удаётся определить местоположение');
        }, { enableHighAccuracy: precise, timeout: 20000, maximumAge: 3000 });
    };
    start(true);
    return () => navigator.geolocation.clearWatch(id);
}

let queue = Promise.resolve();
export function speak(text) {
    queue = queue.then(async () => {
        const wav = await tts.predict({ text, voiceId: 'ru_RU-irina-medium' });
        const url = URL.createObjectURL(wav);
        const audio = new Audio(url);
        await new Promise((done, fail) => { audio.onended = done; audio.onerror = fail; audio.play().catch(fail); });
        URL.revokeObjectURL(url);
    }).catch((e) => console.warn('Голос:', e));
}

const DIR = { left: 'налево', right: 'направо', 'slight left': 'левее', 'slight right': 'правее', 'sharp left': 'резко налево', 'sharp right': 'резко направо', uturn: 'в обратную сторону', straight: 'прямо' };
export function phrase({ maneuver: m, name }) {
    const dir = DIR[m.modifier] || 'прямо';
    let t = `поверните ${dir}`;
    if (m.type === 'arrive') return 'вы на месте';
    if (m.type === 'roundabout' || m.type === 'rotary') t = `на круге ${m.exit || 1}-й съезд`;
    else if (m.type === 'off ramp') t = `съезд ${dir}`;
    else if (m.modifier === 'uturn') t = 'развернитесь';
    else if (m.modifier === 'straight') t = 'двигайтесь прямо';
    else if (m.modifier?.startsWith('slight')) t = `держитесь ${dir}`;
    return name ? `${t}, ${name}` : t;
}

export async function findPlaces(type, [lat, lng]) {
    const q = `[out:json][timeout:20];nwr[amenity=${type}](around:5000,${lat},${lng});out center 30;`;
    const d = await getJson('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) });
    return d.elements.map((e) => ({ id: e.id, name: e.tags?.name || 'Без названия', pos: [e.lat ?? e.center.lat, e.lon ?? e.center.lon] }));
}

export const getRates = () => getJson('https://open.er-api.com/v6/latest/USD').then((d) => d.rates);