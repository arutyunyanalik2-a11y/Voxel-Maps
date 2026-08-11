import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-routing-machine';

// Кастомный векторный курсор (стрелка вашей геопозиции)
const createNavigatorIcon = (heading = 0) => {
    return new L.DivIcon({
        className: 'custom-navigator-icon smooth-marker',
        html: `
      <svg class="navigator-arrow" style="transform: rotate(${heading}deg);" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2L21 21L12 17L3 21L12 2Z" fill="#4285F4" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>
      </svg>`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
    });
};

// ДОБАВЛЕНО: Кастомная иконка для точки назначения (решает проблему с битой картинкой)
const createDestinationIcon = () => {
    return new L.DivIcon({
        className: 'custom-destination-icon smooth-marker',
        html: `
      <svg viewBox="0 0 24 24" fill="#EA4335" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
      </svg>`,
        iconSize: [36, 36],
        iconAnchor: [18, 36], // Смещение вниз, чтобы острие метки указывало точно на координаты
    });
};

// Обработчик клика по карте
const MapEventsHandler = ({ onMapClick }) => {
    useMapEvents({
        click(e) {
            onMapClick([e.latlng.lat, e.latlng.lng]);
        },
    });
    return null;
};

// Компонент маршрута (ИСПРАВЛЕННЫЙ)
const Routing = ({ start, end, setRouteInfo }) => {
    const map = useMap();
    const routingControlRef = useRef(null);
    const prevEndRef = useRef(end);

    useEffect(() => {
        if (!start || !end) return;

        // Проверяем, изменилась ли именно КОНЕЧНАЯ точка (новая цель)
        const isNewDestination = !prevEndRef.current || prevEndRef.current[0] !== end[0] || prevEndRef.current[1] !== end[1];
        prevEndRef.current = end;

        // Если контрола маршрута еще нет — создаем его
        if (!routingControlRef.current) {
            const routingControl = L.Routing.control({
                waypoints: [L.latLng(start[0], start[1]), L.latLng(end[0], end[1])],
                routeWhileDragging: false,
                showAlternatives: false,
                fitSelectedRoutes: false, // Отключаем автоматический сброс зума!
                show: false,
                addWaypoints: false,
                lineOptions: {
                    styles: [{ color: '#4285F4', opacity: 0.9, weight: 6, className: 'route-line' }]
                },
                createMarker: () => null
            }).addTo(map);

            routingControl.on('routesfound', function (e) {
                const summary = e.routes[0].summary;
                const currentDist = (summary.totalDistance / 1000).toFixed(1);
                const currentMins = summary.totalTime / 60;

                // Если задали НОВУЮ точку - только тогда один раз отдаляем камеру, чтобы показать маршрут
                if (routingControlRef.current._isNewDestination) {
                    const line = L.polyline(e.routes[0].coordinates);
                    map.fitBounds(line.getBounds(), { padding: [50, 50] });
                    routingControlRef.current._isNewDestination = false;
                }

                setRouteInfo(prev => {
                    const shouldResetInitial = routingControlRef.current._isNewRouteSet;
                    if (shouldResetInitial) {
                        routingControlRef.current._isNewRouteSet = false;
                    }
                    return {
                        distance: currentDist,
                        time: currentMins,
                        initialDistance: (shouldResetInitial || !prev) ? currentDist : prev.initialDistance
                    };
                });
            });

            routingControl._isNewDestination = true;
            routingControl._isNewRouteSet = true;
            routingControlRef.current = routingControl;
        } else {
            // Если маршрут уже есть, мы просто обновляем точки (например, когда вы движетесь)
            // Это НЕ будет сбрасывать ваш ручной зум!
            if (isNewDestination) {
                routingControlRef.current._isNewDestination = true;
                routingControlRef.current._isNewRouteSet = true;
            }
            routingControlRef.current.setWaypoints([
                L.latLng(start[0], start[1]),
                L.latLng(end[0], end[1])
            ]);
        }
    }, [start, end, map, setRouteInfo]);

    // Очищаем маршрут с карты только при полной отмене
    useEffect(() => {
        return () => {
            if (routingControlRef.current) {
                map.removeControl(routingControlRef.current);
                routingControlRef.current = null;
            }
        };
    }, [map]);

    return null;
};

const Navigator = () => {
    const [userPos, setUserPos] = useState([40.1872, 44.5152]);
    const [destination, setDestination] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [isNavigating, setIsNavigating] = useState(false);
    const [heading, setHeading] = useState(0);
    const [routeInfo, setRouteInfo] = useState(null);
    const [hasCenteredInitial, setHasCenteredInitial] = useState(false);

    const mapRef = useRef(null);
    const watchIdRef = useRef(null);

    // Запрос геолокации и принудительное определение точного места
    const requestGeolocation = () => {
        if ('geolocation' in navigator) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    const { latitude, longitude, heading: newHeading } = position.coords;
                    const realPos = [latitude, longitude];
                    
                    setUserPos(realPos);
                    if (newHeading !== null && !isNaN(newHeading)) {
                        setHeading(newHeading);
                    }

                    // Летим камерой к вашей точной позиции
                    if (mapRef.current) {
                        mapRef.current.flyTo(realPos, 16, { animate: true, duration: 1.2 });
                        setHasCenteredInitial(true);
                    }
                    
                    // Включаем слежение при перемещении
                    startWatching();
                },
                (error) => {
                    console.warn("Ошибка геолокации:", error);
                    alert("Не удалось определить локацию. Убедитесь, что разрешили доступ в браузере и используете HTTPS (или localhost).");
                },
                { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
            );
        } else {
            alert("Ваш браузер не поддерживает геолокацию.");
        }
    };

    // Фоновое слежение за перемещением
    const startWatching = () => {
        if ('geolocation' in navigator && !watchIdRef.current) {
            watchIdRef.current = navigator.geolocation.watchPosition(
                (position) => {
                    const { latitude, longitude, heading: newHeading } = position.coords;
                    const newPos = [latitude, longitude];
                    setUserPos(newPos);

                    if (newHeading !== null && !isNaN(newHeading)) {
                        setHeading(newHeading);
                    }

                    // Если нажали "Поехали", плавно ведем камеру за вами (зум при этом не сбрасывается)
                    if (isNavigating && mapRef.current) {
                        mapRef.current.panTo(newPos, { animate: true, duration: 1 });
                    }
                },
                (error) => console.error("Ошибка отслеживания GPS: ", error),
                { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 }
            );
        }
    };

    // Сразу при открытии компонента запрашиваем локацию
    useEffect(() => {
        requestGeolocation();
        
        return () => {
            if (watchIdRef.current) {
                navigator.geolocation.clearWatch(watchIdRef.current);
            }
        };
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // Мгновенное центрирование на пользователе (для кнопки "Где я")
    const centerOnUser = () => {
        if (mapRef.current && userPos) {
            mapRef.current.flyTo(userPos, 16, { animate: true, duration: 1.2 });
        }
    };

    const handleSearch = async (e) => {
        e.preventDefault();
        if (!searchQuery) return;
        try {
            const response = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(searchQuery)}&limit=1`);
            const data = await response.json();
            if (data && data.length > 0) {
                setRouteInfo(null);
                setDestination([parseFloat(data[0].lat), parseFloat(data[0].lon)]);
                setIsNavigating(false);
            }
        } catch (error) {
            console.error("Ошибка:", error);
        }
    };

    const handleMapClick = (coords) => {
        setRouteInfo(null);
        setDestination(coords);
        setIsNavigating(false);
    };

    const stopNavigation = () => {
        setIsNavigating(false);
        setDestination(null);
        setRouteInfo(null);
        setSearchQuery('');
    };

    const startNavigation = () => {
        setIsNavigating(true);
        centerOnUser();
    };

    const formatTime = (totalMinutes) => {
        const d = Math.floor(totalMinutes / (24 * 60));
        const h = Math.floor((totalMinutes % (24 * 60)) / 60);
        const m = Math.round(totalMinutes % 60);

        let res = [];
        if (d > 0) res.push(`${d} д`);
        if (h > 0) res.push(`${h} ч`);
        if (m > 0 || res.length === 0) res.push(`${m} мин`);
        return res.join(' ');
    };

    let progressPercent = 0;
    let passedDist = 0;
    if (routeInfo && routeInfo.initialDistance) {
        passedDist = Math.max(0, (routeInfo.initialDistance - routeInfo.distance)).toFixed(1);
        progressPercent = Math.max(0, Math.min(100, (passedDist / routeInfo.initialDistance) * 100));
    }

    return (
        <div className="voxel-map-wrapper">

            <div className="ui-panel top-panel">
                <form onSubmit={handleSearch} className="search-form" style={{ display: 'flex', alignItems: 'center' }}>
                    <input
                        type="text"
                        placeholder="Куда едем или кликните на карту..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        style={{ flexGrow: 1 }}
                    />
                    {searchQuery && (
                        <button type="button" className="btn-clear" onClick={stopNavigation}>✕</button>
                    )}
                    
                    {/* Кнопка ручного запроса точной геолокации */}
                    <button 
                        type="button" 
                        onClick={requestGeolocation}
                        title="Найти моё точное местоположение"
                        style={{ background: 'transparent', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0 8px' }}
                    >
                        <svg viewBox="0 0 24 24" fill="none" stroke="#4285F4" strokeWidth="2" width="24" height="24">
                            <circle cx="12" cy="12" r="7" />
                            <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                        </svg>
                    </button>

                    <button type="submit" className="btn-search">Найти</button>
                </form>
            </div>

            <div className="map-controls">
                {/* Кнопка мгновенного центрирования "Где я?" */}
                <button onClick={centerOnUser} className="control-btn" title="Где я?">
                    <svg viewBox="0 0 24 24" fill="none" stroke="#4285F4" strokeWidth="2" width="22" height="22">
                        <circle cx="12" cy="12" r="7" />
                        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                    </svg>
                </button>

                <div className="zoom-group">
                    <button onClick={() => mapRef.current?.zoomIn()} className="control-btn">+</button>
                    <button onClick={() => mapRef.current?.zoomOut()} className="control-btn">−</button>
                </div>
            </div>

            <MapContainer
                center={userPos}
                zoom={14}
                zoomControl={false}
                className="voxel-map-container"
                ref={mapRef}
            >
                <TileLayer
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    maxZoom={19}
                />

                <MapEventsHandler onMapClick={handleMapClick} />
                <Marker position={userPos} icon={createNavigatorIcon(heading)} />
                {/* ДОБАВЛЕНО: Теперь точка назначения использует новую векторную иконку */}
                {destination && <Marker position={destination} icon={createDestinationIcon()} />}
                {destination && <Routing start={userPos} end={destination} setRouteInfo={setRouteInfo} />}
            </MapContainer>

            {routeInfo && (
                <div className="bottom-panel">
                    <div className="route-stats">
                        <span className="route-time">{formatTime(routeInfo.time)}</span>
                        <span className="route-distance">{routeInfo.distance} км</span>
                    </div>

                    <div className="route-progress">
                        <div className="progress-bar">
                            <div className="progress-fill" style={{ width: `${progressPercent}%` }}></div>
                        </div>
                        <div className="progress-labels">
                            <span>Прошли: {passedDist} км</span>
                            <span>Осталось: {routeInfo.distance} км</span>
                        </div>
                    </div>

                    {!isNavigating ? (
                        <button className="btn-go" onClick={startNavigation}>Поехали</button>
                    ) : (
                        <button className="btn-stop" onClick={stopNavigation}>Завершить маршрут</button>
                    )}
                </div>
            )}
        </div>
    );
};

export default Navigator;