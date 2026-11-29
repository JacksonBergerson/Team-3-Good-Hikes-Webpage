// open-Meteo's forecast endpoint provides current weather without an API key
const OPEN_METEO_CURRENT_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
// keep weather results for ten minutes so revisiting a hike does not make another request right away
const WEATHER_CACHE_DURATION_MS = 10 * 60 * 1000;
// store recent results by coordinates, since several hikes may share a trailhead
const weatherCache = new Map();
// track requests that are still running so the same location is not requested twice at once
const weatherRequests = new Map();

// convert Open-Meteo's WMO weather codes into short labels for people using the page
function getWeatherCondition(weatherCode) {
    if (weatherCode === 0) return {condition: 'Clear', description: 'Clear sky'};
    if (weatherCode <= 3) return {condition: 'Clouds', description: 'Partly cloudy'};
    if (weatherCode === 45 || weatherCode === 48) return {condition: 'Fog', description: 'Fog'};
    if (weatherCode <= 57) return {condition: 'Drizzle', description: 'Drizzle'};
    if (weatherCode <= 67 || (weatherCode >= 80 && weatherCode <= 82)) {
        return {condition: 'Rain', description: 'Rain'};
    }
    if ((weatherCode >= 71 && weatherCode <= 77) || weatherCode === 85 || weatherCode === 86) {
        return {condition: 'Snow', description: 'Snow'};
    }
    if (weatherCode >= 95) return {condition: 'Thunderstorm', description: 'Thunderstorm'};
    return {condition: 'Unknown', description: 'Unknown conditions'};
}

function getHikeWeather(hike) {
    const coordinates = hike && hike.coordinates;

    // the API needs numeric latitude and longitude values to find a location
    if (!coordinates
        || !Number.isFinite(coordinates.latitude)
        || !Number.isFinite(coordinates.longitude)) {
        return Promise.reject(new Error('Missing or invalid weather coordinates for this hike.'));
    }

    // use the coordinates as a key so each trailhead has its own cached weather
    const cacheKey = `${coordinates.latitude},${coordinates.longitude}`;
    const cachedWeather = weatherCache.get(cacheKey);
    if (cachedWeather && Date.now() - cachedWeather.fetchedAt < WEATHER_CACHE_DURATION_MS) {
        return Promise.resolve(cachedWeather.weather);
    }

    // reuse an existing request if another hike at this location is already loading
    if (weatherRequests.has(cacheKey)) {
        return weatherRequests.get(cacheKey);
    }

    // ask for current conditions and use Fahrenheit and miles per hour for familiar units
    const url = new URL(OPEN_METEO_CURRENT_WEATHER_URL);
    url.searchParams.set('latitude', String(coordinates.latitude));
    url.searchParams.set('longitude', String(coordinates.longitude));
    url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m');
    url.searchParams.set('temperature_unit', 'fahrenheit');
    url.searchParams.set('wind_speed_unit', 'mph');
    url.searchParams.set('timezone', 'auto');

    const request = fetch(url)
        .then(function (response) {
            // HTTP errors must be reported instead of being treated as valid weather data
            if (!response.ok) {
                throw new Error(`Open-Meteo request failed with status ${response.status}.`);
            }
            return response.json();
        })
        .then(function (data) {
            const current = data && data.current;

            // check every requested measurement before using it on the page
            if (!current
                || !Number.isFinite(current.temperature_2m)
                || !Number.isFinite(current.relative_humidity_2m)
                || !Number.isFinite(current.weather_code)
                || !Number.isFinite(current.wind_speed_10m)) {
                throw new Error('Open-Meteo returned incomplete or invalid current weather data.');
            }

            // give the rest of the site consistent property names, regardless of API naming
            const weather = Object.assign(
                getWeatherCondition(current.weather_code),
                {
                    temperatureF: current.temperature_2m,
                    humidityPercent: current.relative_humidity_2m,
                    windSpeedMph: current.wind_speed_10m
                }
            );
            // cache only successfully checked results
            weatherCache.set(cacheKey, {weather: weather, fetchedAt: Date.now()});
            return weather;
        })
        .finally(function () {
            // remove completed requests so a later visit can start a fresh request after the cache expires
            weatherRequests.delete(cacheKey);
        });

    weatherRequests.set(cacheKey, request);
    return request;
}
