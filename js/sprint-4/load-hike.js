// Sprint 4

// update: all trails data storage is now in the database, not hard-coded here.

// Read the "id" value from the browser's URL (e.g., hike-details.html?id=1)
const urlParams = new URLSearchParams(window.location.search);
const hikeId = urlParams.get('id');

// Helper: Turn database terrain text like "paved (95%), steps (5%)" back into
// a JavaScript object like { paved: 95, steps: 5 } so difficult-system.js can calculate surface weights
function parseSurfaceText(terrainText) {
    if (!terrainText) return null;

    const surfaceObj = {};
    const matches = terrainText.matchAll(/([a-zA-Z]+)\s*\((\d+)%\)/g);

    for (const match of matches) {
        const surfaceName = match[1].toLowerCase(); // e.g., "paved"
        const percentage  = Number(match[2]);       // e.g., 95
        surfaceObj[surfaceName] = percentage;
    }

    return Object.keys(surfaceObj).length > 0 ? surfaceObj : null;
}

function parseCoordinates(coordinates) {
    if (typeof coordinates === 'string') {
        try {
            // some database rows store coordinates as a JSON object string
            coordinates = JSON.parse(coordinates);
        } catch (error) {
            // other rows store them as "latitude, longitude", so parse that format too
            const parts = coordinates.split(',');
            if (parts.length !== 2 || !parts[0].trim() || !parts[1].trim()) {
                return null;
            }
            coordinates = {
                latitude: Number(parts[0]),
                longitude: Number(parts[1])
            };
        }
    }

    // return null when the database value is missing or is not two valid numbers
    if (!coordinates
        || !Number.isFinite(coordinates.latitude)
        || !Number.isFinite(coordinates.longitude)) {
        return null;
    }

    return coordinates;
}

// Helper: convert one database row (snake_case columns) into the property names existing functions expect
function formatDbHike(row) {
    return {
        id: row.hike_id,
        park: row.park_name,
        name: row.hike_name,
        coordinates: parseCoordinates(row.coordinates),
        length: row.hike_distance_description || (row.hike_distance ? `${row.hike_distance} miles` : 'N/A'),
        elevationGain: row.elevation_gain ? `${row.elevation_gain}ft` : 'N/A',
        style: row.hike_style || 'N/A',
        difficulty: row.difficulty_rating_description || row.difficulty_rating,
        rating: row.difficulty_rating,
        terrain: row.terrain_type,
        surface: parseSurfaceText(row.terrain_type),
        image: row.hike_image,
        alltrailsLink: row.alltrails_link
    };
}

// show one hike on the details page (hike-details.html?id=1)
async function showHikeDetails() {
    const hikeCard = document.getElementById('hike-card');
    const backLink = document.getElementById('back-to-hikes');
    const parkPageLabels = {
        'hikes/northcascades.html': 'North Cascades',
        'hikes/olympic.html': 'Olympic',
        'hikes/rainier.html': 'Mt. Rainier'
    };
    const returnPage = urlParams.get('return_to');

    if (returnPage && Object.prototype.hasOwnProperty.call(parkPageLabels, returnPage)) {
        backLink.href = returnPage;
        backLink.textContent = `\u2190 Back to ${parkPageLabels[returnPage]} hikes`;
    }

    // fetch just the single hike matching the ID in the URL
    const response = await fetch(`get_data.php?hike_id=${encodeURIComponent(hikeId)}`);
    const rows = await response.json();

    if (!rows || rows.length === 0) {
        hikeCard.innerHTML = '<h2>Hike not found.</h2>';
        return;
    }

    // grab the first matching row from the returned array
    const hike = formatDbHike(rows[0]);

    document.title = hike.name;
    const parkTag = document.getElementById('hikePark');
    parkTag.textContent = `Park: ${hike.park}`;
    parkTag.dataset.park = hike.park;
    document.getElementById('hikeName').textContent = hike.name;
    document.getElementById('hikeLength').textContent = `Length: ${hike.length}`;
    document.getElementById('hikeElevation').textContent = `Elevation Gain: ${hike.elevationGain}`;
    document.getElementById('hikeStyle').textContent = `Style: ${hike.style}`;
    document.getElementById('hikeDifficulty').textContent = `Difficulty: ${hike.difficulty}`;
    document.getElementById('hikeImage').src = hike.image;

    applyDifficultyRating(hikeCard, hike);
    showGuideNotes(hike.id, hike.name);
    showHikeWeather(hike, hikeCard);
}

function showHikeWeather(hike, hikeCard) {
    const weatherStatus = document.getElementById('weather-status');
    const forecastList = document.getElementById('weather-forecast');
    weatherStatus.textContent = 'Loading five-day forecast...';
    forecastList.replaceChildren();

    // use current weather for the difficulty score and show the five-day forecast separately
    getHikeWeather(hike)
        .then(function (weather) {
            hike.weather = weather.current;
            applyDifficultyRating(hikeCard, hike);
            weatherStatus.textContent = 'Five-day forecast for the trailhead. Difficulty uses current conditions:';

            weather.forecast.forEach(function (day) {
                const forecastDay = document.createElement('li');
                forecastDay.className = 'weather-day';

                const date = new Date(`${day.date}T12:00:00`);
                const dateHeading = document.createElement('h3');
                dateHeading.textContent = date.toLocaleDateString(undefined, {
                    weekday: 'long',
                    month: 'short',
                    day: 'numeric'
                });

                const condition = document.createElement('p');
                condition.textContent = day.description;

                const temperatures = document.createElement('p');
                temperatures.textContent = `High ${day.highTemperatureF}°F / Low ${day.lowTemperatureF}°F`;

                const precipitation = document.createElement('p');
                precipitation.textContent = day.precipitationChancePercent === null
                    ? 'Precipitation chance unavailable'
                    : `Precipitation chance: ${day.precipitationChancePercent}%`;

                const wind = document.createElement('p');
                wind.textContent = `Max wind: ${day.maximumWindSpeedMph} mph`;

                forecastDay.append(dateHeading, condition, temperatures, precipitation, wind);
                forecastList.appendChild(forecastDay);
            });
        })
        .catch(function (error) {
            weatherStatus.textContent = `Unable to load weather: ${error.message}`;
        });
}

// load and display saved guide notes for the selected hike
function renderGuideNotes(selectedHikeId, notesList) {
    let notes;

    try {
        // read notes saved locally by the guide notes form
        const storedNotes = localStorage.getItem('goodHikesGuideNotes');
        notes = storedNotes ? JSON.parse(storedNotes) : [];

        if (!Array.isArray(notes)) {
            throw new Error('Saved notes are not in the expected format.');
        }
    } catch (error) {
        notesList.textContent = `Unable to load guide notes: ${error.message}`;
        return;
    }

    // keep only valid notes that belong to this hike
    const hikeNotes = notes.filter(function (note) {
        return note
            && typeof note.text === 'string'
            && String(note.hikeId) === String(selectedHikeId);
    });

    notesList.replaceChildren();
    if (hikeNotes.length === 0) {
        const emptyMessage = document.createElement('li');
        emptyMessage.textContent = 'No guide notes have been added for this trail yet.';
        notesList.appendChild(emptyMessage);
        return;
    }

    // add each matching note to the trail page
    hikeNotes.forEach(function (note) {
        const item = document.createElement('li');
        item.textContent = note.text;
        notesList.appendChild(item);
    });
}

// show this hike's saved notes and let logged-in editors add a note without leaving the page
function showGuideNotes(selectedHikeId, hikeName) {
    const notesList = document.getElementById('guide-notes-list');
    const noteForm = document.getElementById('hike-guide-note-form');
    const noteInput = document.getElementById('hike-guide-note-text');
    const noteStatus = document.getElementById('hike-guide-note-status');

    // the form is only available to those that are logged in
    if (sessionStorage.getItem('goodHikesClientLoggedIn') === 'true') {
        noteForm.hidden = false;
        noteForm.addEventListener('submit', function (event) {
            // handle the save here so the hike page does not reload.
            event.preventDefault();
            noteStatus.textContent = '';

            const text = noteInput.value.trim();
            if (!text) {
                noteStatus.textContent = 'Enter a guide note.';
                return;
            }

            try {
                const storedNotes = localStorage.getItem('goodHikesGuideNotes');
                const notes = storedNotes ? JSON.parse(storedNotes) : [];
                if (!Array.isArray(notes)) {
                    throw new Error('Saved notes are not in the expected format.');
                }

                // save the current hike's ID and name with the note for the main notes page
                notes.unshift({
                    hikeId: String(selectedHikeId),
                    trailName: hikeName,
                    text: text
                });
                localStorage.setItem('goodHikesGuideNotes', JSON.stringify(notes));
                noteInput.value = '';
                // refresh this hike's list so the new note appears immediately
                renderGuideNotes(selectedHikeId, notesList);
                noteStatus.textContent = 'Guide note saved in this browser.';
            } catch (error) {
                noteStatus.textContent = `Unable to save guide note: ${error.message}`;
            }
        });
    }

    renderGuideNotes(selectedHikeId, notesList);
}

// make one hike card for the all-hikes page
function makeHikeCard(hikeId, hike) {
    const card = document.createElement('div');
    card.className = 'hike';

    const header = document.createElement('div');
    header.className = 'hike-header';

    const title = document.createElement('strong');
    const link = document.createElement('a');
    const detailParams = new URLSearchParams({ id: hikeId });
    const parkPage = window.location.pathname.match(/\/hikes\/(northcascades|olympic|rainier)\.html$/);
    if (parkPage) {
        detailParams.set('return_to', `hikes/${parkPage[1]}.html`);
    }
    link.href = `hike-details.html?${detailParams.toString()}`;
    link.textContent = hike.name;
    title.appendChild(link);
    header.appendChild(title);

    const park = document.createElement('span');
    park.className = 'park-tag';
    park.textContent = `Park: ${hike.park}`;
    park.dataset.park = hike.park;
    header.appendChild(park);
    card.appendChild(header);
    
    const length = document.createElement('p');
    length.className = 'length';
    length.textContent = `Length: ${hike.length}`;
    card.appendChild(length);

    const elevation = document.createElement('p');
    elevation.className = 'elevationGain';
    elevation.textContent = `Elevation Gain: ${hike.elevationGain}`;
    card.appendChild(elevation);

    const style = document.createElement('p');
    style.className = 'style';
    style.textContent = `Style: ${hike.style}`;
    card.appendChild(style);

    const difficulty = document.createElement('p');
    difficulty.className = 'difficulty';
    card.appendChild(difficulty);

    if (hike.image) {
        const image = document.createElement('img');
        image.src = hike.image;
        image.alt = 'An image of ' + hike.name + '.';
        image.width = 300;
        card.appendChild(image);
    }

    applyDifficultyRating(card, hike);
    return card;
}

// build, sort, display, and sync calculated difficulty ratings back to MySQL
async function renderHikes(rows) {
    const hikeList = document.querySelector('.hike-list');
    hikeList.innerHTML = '';

    if (!rows || rows.length === 0) {
        hikeList.innerHTML = '<p>No hikes match your selected filters.</p>';
        return;
    }

    const cards = [];
    const ratingUpdates = [];

    for (let i = 0; i < rows.length; i++) {
        const formattedHike = formatDbHike(rows[i]);
        const card = makeHikeCard(formattedHike.id, formattedHike);
        cards.push(card);

        // read the newly calculated rating & band that applyDifficultyRating() just saved onto the card
        const calculatedRating = Number(card.getAttribute('data-difficulty-rating'));
        const calculatedBand   = card.getAttribute('data-difficulty-band');
        const capitalizedBand  = calculatedBand.charAt(0).toUpperCase() + calculatedBand.slice(1);

        // add this hike's calculated rating to our update list for MySQL
        ratingUpdates.push({
            hike_id: formattedHike.id,
            difficulty_rating: calculatedRating,
            difficulty_rating_description: capitalizedBand
        });
    }

    // send the calculated ratings to update_difficulty.php so MySQL stays synced
    await fetch('update_difficulty.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ratingUpdates)
    });

    // sort the HTML cards from easiest to hardest
    cards.sort(function (firstCard, secondCard) {
        const firstRating = Number(firstCard.getAttribute('data-difficulty-rating'));
        const secondRating = Number(secondCard.getAttribute('data-difficulty-rating'));
        return firstRating - secondRating;
    });

    for (let i = 0; i < cards.length; i++) {
        hikeList.appendChild(cards[i]);
    }
}


// Reusable helper: build unique, alphabetical <option> items for any database column
function populateDropdown(rows, selectId, columnName, defaultLabel) {
    const selectElement = document.getElementById(selectId);

    // stop if this page doesn't have the dropdown (such as hike-details.html)
    if (!selectElement) return;

    // 1. grab every non-empty value for the specified database column
    const allValues = rows
        .map(row => row[columnName])
        .filter(value => value && value.trim() !== '');

    // 2. remove duplicates using Set and sort alphabetically (A -> Z)
    const uniqueSortedValues = [...new Set(allValues)].sort();

    // 3. set the default first option and add one <option> per unique value
    selectElement.innerHTML = `<option value="">${defaultLabel}</option>`;

    uniqueSortedValues.forEach(value => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value;
        selectElement.appendChild(option);
    });
}

// fetch and show all hikes when the list page first opens (or when Reset is clicked)
async function showAllHikes() {
    const parkFilter = document.getElementById('park-name-filter');
    const fixedPark = parkFilter?.dataset.fixedPark;
    const queryParams = new URLSearchParams();

    if (fixedPark) {
        queryParams.set('park_name', fixedPark);
    }

    const queryString = queryParams.toString();
    const response = await fetch(`get_data.php${queryString ? `?${queryString}` : ''}`);
    const rows = await response.json();

    // populate dropdowns from the fetched hikes
    populateDropdown(rows, 'park-name-filter', 'park_name', 'All Parks');
    populateDropdown(rows, 'hike-style-filter', 'hike_style', 'Any Style');
    if (fixedPark) {
        parkFilter.value = fixedPark;
    }

    // build and display all hike cards
    renderHikes(rows);
}



// choose what to show based on which page elements are on this page
const hikeCard = document.getElementById('hike-card');
const hikeList = document.querySelector('.hike-list');

if (hikeCard) {
    showHikeDetails();
} else if (hikeList) {
    showAllHikes();
}
