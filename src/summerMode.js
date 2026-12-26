/* ЛЕТНИЙ РЕЖИМ — сохранён для крупного обновления. Не удалять.

import * as SunCalc from 'suncalc';
import * as turf from '@turf/turf';
const BACKEND_URL = 'http://127.0.0.1:8000';

const [isSummerMode, setIsSummerMode] = useState(false);

// Локальный алгоритм расчёта прохлады (Fallback)
const findCoolestRouteLocal = async (routes, lat, lng) => {
    const now = new Date();
    const sunPos = SunCalc.getPosition(now, lat, lng);
    const sunAzimuth = (sunPos.azimuth * 180) / Math.PI;
    const sunAltitude = (sunPos.altitude * 180) / Math.PI;
    if (sunAltitude < 0) return routes[0];
    let bestRoute = routes[0];
    let maxCoolScore = -9999;
    for (const route of routes) {
        let shadeScore = 0;
        const coords = route.geometry.coordinates;
        for (let i = 0; i < coords.length - 1; i++) {
            const pt1 = turf.point([coords[i][0], coords[i][1]]);
            const pt2 = turf.point([coords[i+1][0], coords[i+1][1]]);
            const distance = turf.distance(pt1, pt2, { units: 'meters' });
            const roadBearing = turf.bearing(pt1, pt2);
            const angleDiff = Math.abs(roadBearing - sunAzimuth);
            const isPerpendicular = Math.abs(angleDiff - 90) < 40 || Math.abs(angleDiff - 270) < 40;
            shadeScore += isPerpendicular ? distance * 2.0 : -distance * 0.5;
        }
        const efficiencyScore = shadeScore / (route.distance + 1);
        if (efficiencyScore > maxCoolScore) {
            maxCoolScore = efficiencyScore;
            bestRoute = route;
        }
    }
    return bestRoute;
};

// Запрос к FastAPI (внутри fetchRoute)
const res = await fetch(`${BACKEND_URL}/route?start_lat=${start[0]}&start_lon=${start[1]}&end_lat=${end[0]}&end_lon=${end[1]}&summer_mode=true`);
if (res.ok) {
    const data = await res.json(); // data.coordinates, data.distance_km, data.time_min
}
// Если бэкенд недоступен: пеший маршрут + findCoolestRouteLocal(routes, start[0], start[1])

// Кнопка
<button onClick={() => setIsSummerMode(!isSummerMode)}>
    {isSummerMode ? '🧊 Тень (Вкл)' : '☀️ Летний режим'}
</button>
// Цвет маршрута и прогресса в этом режиме: #00E5FF, кнопки «Поехали»: #00B8D4
*/
export {};