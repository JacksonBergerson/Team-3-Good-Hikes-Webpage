const LOGIN_SESSION_KEY = "goodHikesClientLoggedIn";
const NOTES_STORAGE_KEY = "goodHikesGuideNotes";

// only allow note management during an active client session
if (sessionStorage.getItem(LOGIN_SESSION_KEY) !== "true") {
    window.location.replace("./login.html");
} else {
    const noteForm = document.getElementById("note-form");
    const noteMessage = document.getElementById("note-message");
    const savedNotes = document.getElementById("saved-notes");
    const hikeSelect = document.getElementById("hike-id");
    const trailsById = new Map();
    let trailsLoaded = false;

    async function loadTrails() {
        noteMessage.textContent = "Loading trails...";

        try {
            const response = await fetch("get_data.php");
            if (!response.ok) {
                throw new Error(`Trail request failed with status ${response.status}.`);
            }

            const rows = await response.json();
            if (!Array.isArray(rows)) {
                throw new Error("The trail list is not in the expected format.");
            }

            const trailIds = new Set();
            const trails = rows.map(function (row) {
                if (!row || typeof row !== "object") {
                    throw new Error("The database returned an invalid trail record.");
                }

                const id = String(row.hike_id);
                const name = typeof row.hike_name === "string" ? row.hike_name.trim() : "";

                if (!/^[1-9]\d*$/.test(id) || !name || trailIds.has(id)) {
                    throw new Error("The database returned a trail with an invalid or duplicate ID or name.");
                }

                trailIds.add(id);
                return {id: id, name: name};
            });

            if (trails.length === 0) {
                hikeSelect.disabled = true;
                noteMessage.textContent = "No trails are available.";
                return;
            }

            // use each database ID as the option value, matching hike detail page URLs.
            trails.forEach(function (trail) {
                trailsById.set(trail.id, trail);

                const option = document.createElement("option");
                option.value = trail.id;
                option.textContent = trail.name;
                hikeSelect.appendChild(option);
            });

            trailsLoaded = true;
            hikeSelect.disabled = false;
            noteMessage.textContent = "";

            try {
                displayNotes(readNotes());
            } catch (error) {
                noteMessage.textContent = `Unable to load saved notes: ${error.message}`;
            }
        } catch (error) {
            hikeSelect.disabled = true;
            noteMessage.textContent = `Unable to load trails: ${error.message}`;
        }
    }

    function readNotes() {
        // validate saved notes and make sure they reference known trails
        const storedNotes = localStorage.getItem(NOTES_STORAGE_KEY);
        const storedRecords = storedNotes ? JSON.parse(storedNotes) : [];

        if (!Array.isArray(storedRecords)) {
            throw new Error("Saved notes are not in the expected format.");
        }

        return storedRecords.map(function (note) {
            if (!note || typeof note !== "object" || typeof note.text !== "string") {
                throw new Error("A saved note is not in the expected format.");
            }

            const trail = trailsById.get(String(note.hikeId));
            if (!trail) {
                throw new Error("A saved note is associated with an unknown trail. Remove or correct that note before saving again.");
            }

            return {
                hikeId: trail.id,
                trailName: trail.name,
                text: note.text
            };
        });
    }

    function displayNotes(notes) {
        savedNotes.replaceChildren();

        if (notes.length === 0) {
            const emptyMessage = document.createElement("li");
            emptyMessage.textContent = "No notes have been added yet.";
            savedNotes.appendChild(emptyMessage);
            return;
        }

        notes.forEach(function (note, index) {
            const item = document.createElement("li");
            const trailName = document.createElement("strong");
            const trailLink = document.createElement("a");
            const noteText = document.createElement("p");
            const deleteButton = document.createElement("button");

            // treat note content as text, not HTML
            trailLink.href = `./hike-details.html?id=${encodeURIComponent(note.hikeId)}`;
            trailLink.textContent = note.trailName;
            trailName.appendChild(trailLink);
            noteText.textContent = note.text;
            deleteButton.type = "button";
            deleteButton.className = "secondary-button";
            deleteButton.textContent = "Delete";
            deleteButton.setAttribute(
                "aria-label",
                `Delete note for ${note.trailName}: ${note.text.slice(0, 40)}`
            );
            deleteButton.addEventListener("click", function () {
                deleteNote(index);
            });
            item.append(trailName, noteText, deleteButton);
            savedNotes.appendChild(item);
        });
    }

    function deleteNote(noteIndex) {
        try {
            const notes = readNotes();
            if (!Number.isInteger(noteIndex) || noteIndex < 0 || noteIndex >= notes.length) {
                throw new Error("The note list changed. Refresh the page and try again.");
            }

            notes.splice(noteIndex, 1);
            localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
            displayNotes(notes);
            noteMessage.textContent = "Guide note deleted.";
        } catch (error) {
            noteMessage.textContent = `Unable to delete guide note: ${error.message}`;
        }
    }

    document.getElementById("logout-button").addEventListener("click", function () {
        sessionStorage.removeItem(LOGIN_SESSION_KEY);
        window.location.assign("./login.html");
    });

    noteForm.addEventListener("submit", function (event) {
        event.preventDefault();
        noteMessage.textContent = "";

        const formData = new FormData(noteForm);
        const hikeId = String(formData.get("hike-id") || "");
        const trail = trailsById.get(hikeId);
        const noteText = formData.get("note-text");
        const note = {
            hikeId: hikeId,
            trailName: trail ? trail.name : "",
            text: typeof noteText === "string" ? noteText.trim() : ""
        };

        if (!trailsLoaded || !trail || !note.text) {
            noteMessage.textContent = "Choose a trail and enter a guide note.";
            return;
        }

        try {
            const notes = readNotes();
            // put the newest note first and save it for display on the trail page
            notes.unshift(note);
            localStorage.setItem(NOTES_STORAGE_KEY, JSON.stringify(notes));
            displayNotes(notes);
            noteForm.reset();
            noteMessage.textContent = "Guide note saved in this browser.";
        } catch (error) {
            noteMessage.textContent = `Unable to save guide note: ${error.message}`;
        }
    });

    loadTrails();
}
