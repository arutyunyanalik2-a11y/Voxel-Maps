import React, { useState, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet-routing-machine';
import logo from '../image/geo.png';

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

// Обработчик клика по карте
const MapEventsHandler = ({ onMapClick }) => {
    useMapEvents({
        click(e) {
            onMapClick([e.latlng.lat, e.latlng.lng]);
        },
    });
    return null;
};

// Компонент маршрута
const Routing = ({ start, end, setRouteInfo }) => {
    const map = useMap();
    const routingControlRef = useRef(null);

    useEffect(() => {
        if (!start || !end) return;

        if (routingControlRef.current) {
            map.removeControl(routingControlRef.current);
        }

        const routingControl = L.Routing.control({
            waypoints: [L.latLng(start[0], start[1]), L.latLng(end[0], end[1])],
            routeWhileDragging: false,
            showAlternatives: false,
            fitSelectedRoutes: true,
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

            setRouteInfo(prev => {
                const isNewRoute = !prev || prev.initialDistance === undefined;
                return {
                    distance: currentDist,
                    time: currentMins,
                    initialDistance: isNewRoute ? currentDist : prev.initialDistance
                };
            });
        });

        routingControlRef.current = routingControl;

        return () => {
            if (routingControlRef.current) {
                map.removeControl(routingControlRef.current);
                routingControlRef.current = null;
            }
        };
    }, [start, end, map, setRouteInfo]);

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

    // Непрерывное отслеживание геопозиции в фоне
    const locateUser = (forceFly = false) => {
        if ('geolocation' in navigator) {
            navigator.geolocation.watchPosition(
                (position) => {
                    const { latitude, longitude, heading } = position.coords;
                    const newPos = [latitude, longitude];
                    setUserPos(newPos);

                    if (heading !== null && !isNaN(heading)) {
                        setHeading(heading);
                    }

                    // Прилет камеры только при первой загрузке или принудительно из старта маршрута
                    if ((!hasCenteredInitial || forceFly) && mapRef.current) {
                        mapRef.current.flyTo(newPos, 16, { animate: true, duration: 1.2 });
                        setHasCenteredInitial(true);
                    }

                    // Постоянное ведение камеры, если мы в пути
                    if (isNavigating && mapRef.current) {
                        mapRef.current.panTo(newPos, { animate: true, duration: 1 });
                    }
                },
                (error) => console.error("Ошибка GPS: ", error),
                { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 }
            );
        }
    };

    useEffect(() => {
        if (navigator.permissions) {
            navigator.permissions.query({ name: 'geolocation' }).then((result) => {
                if (result.state === 'granted') {
                    locateUser();
                }
            });
        }
    }, []);

    // МГНОВЕННОЕ центрирование на пользователе (для кнопок "Где я" и Компаса)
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
        locateUser(true);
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
                <form onSubmit={handleSearch} className="search-form">
                    <input
                        type="text"
                        placeholder="Куда едем или кликните на карту..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                    />
                    {searchQuery && (
                        <button type="button" className="btn-clear" onClick={stopNavigation}>✕</button>
                    )}
                    <button type="submit" className="btn-search">Найти</button>
                </form>
            </div>

            <div className="map-controls">
                {/* Кнопка мгновенного центрирования */}
                <button onClick={centerOnUser} className="control-btn" title="Где я?">
                    <svg viewBox="0 0 24 24" fill="none" stroke="#4285F4" strokeWidth="2" width="22" height="22">
                        <circle cx="12" cy="12" r="7" />
                        <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
                    </svg>
                </button>

                {/* Компас. Вращается в зависимости от направления телефона. При клике центрирует карту */}
                {/* <button onClick={centerOnUser} className="control-btn compass-btn" title="Компас">
                    <svg style={{ transform: `rotate(${-heading}deg)`, transition: 'transform 0.3s ease-out' }} viewBox="0 0 24 24" fill="none" width="26" height="26">
                        <path d="M12 2L16 12L12 22L8 12L12 2Z" fill="#cccccc" />
                        <path d="M12 2L16 12L12 12L8 12L12 2Z" fill="#ff4444" />
                    </svg>
                </button> */}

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
                {destination && <Marker position={destination} />}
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