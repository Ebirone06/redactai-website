const root = document.documentElement;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
if ("IntersectionObserver" in window && !motion.matches) {
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) entry.target.classList.toggle("in-view", entry.isIntersecting);
  }, { threshold: 0, rootMargin: "0px 0px -30px 0px" });
  document.querySelectorAll("[data-reveal]").forEach((element) => {
    if (element.getBoundingClientRect().top < innerHeight - 30) element.classList.add("in-view");
    observer.observe(element);
  });
  root.classList.add("motion");
}

const toggle = document.querySelector(".menu-toggle");
const navigation = document.querySelector("#site-nav");
if (toggle && navigation) {
  root.classList.add("enhanced");
  toggle.hidden = false;
  const setExpanded = (expanded) => {
    toggle.setAttribute("aria-expanded", String(expanded));
    navigation.classList.toggle("expanded", expanded);
  };
  toggle.addEventListener("click", () => setExpanded(toggle.getAttribute("aria-expanded") !== "true"));
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && toggle.getAttribute("aria-expanded") === "true") {
      setExpanded(false);
      toggle.focus();
    }
  });
}

const search = document.querySelector("#profile-search");
if (search) {
  search.parentElement.hidden = false;
  const profiles = [...document.querySelectorAll("[data-profile]")];
  const result = document.querySelector("#profile-count");
  const empty = document.querySelector("#profile-empty");
  const filter = () => {
    const terms = search.value.trim().toLowerCase().split(/\s+/);
    for (const profile of profiles) profile.hidden = !terms.every((word) => profile.textContent.toLowerCase().includes(word));
    const shown = profiles.filter((profile) => !profile.hidden).length;
    result.textContent = `${shown} of ${profiles.length} profiles`;
    empty.hidden = shown !== 0;
  };
  search.addEventListener("input", filter);
  filter();
}

if (navigator.clipboard?.writeText) {
  for (const button of document.querySelectorAll(".copy")) {
    button.hidden = false;
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.parentElement.querySelector("code").textContent);
        button.textContent = "Copied";
      } catch {
        button.textContent = "Select text to copy";
      }
      setTimeout(() => { button.textContent = "Copy"; }, 1800);
    });
  }
}
