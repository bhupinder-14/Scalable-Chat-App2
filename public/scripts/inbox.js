document.querySelectorAll("[data-open]").forEach(button => {
    button.addEventListener("click", () => document.getElementById(button.dataset.open).showModal());
});

document.querySelector("#filter").addEventListener("input", event => {
    const query = event.target.value.toLowerCase().trim();
    for (const section of document.querySelectorAll(".inbox nav section")) {
        for (const row of section.querySelectorAll(".row")) {
            row.hidden = !row.dataset.name.toLowerCase().includes(query);
        }
        section.hidden = Boolean(query) && !section.querySelector(".row:not([hidden])");
    }
    document.querySelector("#no-results").hidden = !!document.querySelector(".inbox nav section:not([hidden])");
});
