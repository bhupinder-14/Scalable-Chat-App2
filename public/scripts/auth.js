document.querySelectorAll(".password-toggle").forEach((button) => {
    button.addEventListener("click", () => {
        const input = button.closest(".password-field")?.querySelector("input");
        if (!input) return;

        const isVisible = input.type === "text";
        input.type = isVisible ? "password" : "text";

        const nextLabel = isVisible ? "Show password" : "Hide password";
        button.setAttribute("aria-pressed", String(!isVisible));
        button.setAttribute("aria-label", nextLabel);
        button.title = nextLabel;
        input.focus({ preventScroll: true });
    });
});