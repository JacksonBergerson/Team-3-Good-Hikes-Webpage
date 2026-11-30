// Open-Meteo's forecast endpoint provides weather forecasts without an API key
const OPEN_METEO_FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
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

    // request five daily forecasts and use Fahrenheit and miles per hour
    const url = new URL(OPEN_METEO_FORECAST_URL);
    url.searchParams.set('latitude', String(coordinates.latitude));
    url.searchParams.set('longitude', String(coordinates.longitude));
    url.searchParams.set('current', 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m');
    url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max');
    url.searchParams.set('forecast_days', '5');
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
            const daily = data && data.daily;
            const dailyFields = daily && [
                daily.time,
                daily.weather_code,
                daily.temperature_2m_max,
                daily.temperature_2m_min,
                daily.precipitation_probability_max,
                daily.wind_speed_10m_max
            ];

            // Open-Meteo returns one item per day in parallel arrays, so all arrays should contain five values.
            if (!dailyFields
                || dailyFields.some(function (field) {
                    return !Array.isArray(field) || field.length !== 5;
                })) {
                throw new Error('Open-Meteo returned an incomplete five-day forecast.');
            }

            // current conditions are used for the difficulty score; the daily values are shown below
            if (!current
                || !Number.isFinite(current.temperature_2m)
                || !Number.isFinite(current.relative_humidity_2m)
                || !Number.isFinite(current.weather_code)
                || !Number.isFinite(current.wind_speed_10m)) {
                throw new Error('Open-Meteo returned incomplete current weather data.');
            }

            const currentWeather = Object.assign(
                getWeatherCondition(current.weather_code),
                {
                    temperatureF: current.temperature_2m,
                    humidityPercent: current.relative_humidity_2m,
                    windSpeedMph: current.wind_speed_10m
                }
            );

            // combine matching array positions into one easy-to-use object for each forecast day
            const forecast = daily.time.map(function (date, index) {
                const weatherCode = daily.weather_code[index];
                const highTemperatureF = daily.temperature_2m_max[index];
                const lowTemperatureF = daily.temperature_2m_min[index];
                const precipitationChancePercent = daily.precipitation_probability_max[index];
                const maximumWindSpeedMph = daily.wind_speed_10m_max[index];

                if (typeof date !== 'string'
                    || !/^\d{4}-\d{2}-\d{2}$/.test(date)
                    || !Number.isFinite(weatherCode)
                    || !Number.isFinite(highTemperatureF)
                    || !Number.isFinite(lowTemperatureF)
                    || (precipitationChancePercent !== null
                        && (!Number.isFinite(precipitationChancePercent)
                            || precipitationChancePercent < 0
                            || precipitationChancePercent > 100))
                    || !Number.isFinite(maximumWindSpeedMph)) {
                    throw new Error('Open-Meteo returned invalid data for a forecast day.');
                }

                return Object.assign(
                    getWeatherCondition(weatherCode),
                    {
                        date: date,
                        highTemperatureF: highTemperatureF,
                        lowTemperatureF: lowTemperatureF,
                        precipitationChancePercent: precipitationChancePercent,
                        maximumWindSpeedMph: maximumWindSpeedMph
                    }
                );
            });

            // cache only the validated current conditions and five-day forecast
            const weather = {current: currentWeather, forecast: forecast};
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
