/* ==========================================================================
   uFlow — script.js
   1. Language (English / Dutch)
   2. Header + mobile menu
   3. Beta form (saved to the uFlow Supabase database)
   ========================================================================== */

/* 1. LANGUAGE --------------------------------------------------------------
   Texts are in the HTML twice (lang="en" and lang="nl"). This only decides
   which one shows. The choice is remembered in the browser.
   Add ?lang=nl to a link to open a page in Dutch. */
function setLanguage(lang) {
  const nl = lang === "nl";
  document.documentElement.classList.toggle("nl", nl);
  document.documentElement.lang = nl ? "nl" : "en";
  try { localStorage.setItem("lang", nl ? "nl" : "en"); } catch (e) {}

  document.querySelectorAll(".lang button").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.lang === (nl ? "nl" : "en")));
  });
  // Placeholders can't hold two languages, so they use data-placeholder-en / -nl.
  document.querySelectorAll("[data-placeholder-en]").forEach((el) => {
    el.placeholder = nl ? el.dataset.placeholderNl : el.dataset.placeholderEn;
  });
  // Page titles: <title data-nl="…">
  const title = document.querySelector("title");
  if (title && title.dataset.nl) {
    title.dataset.en = title.dataset.en || title.textContent;
    title.textContent = nl ? title.dataset.nl : title.dataset.en;
  }
}

const params = new URLSearchParams(location.search);
let startLang = "en";
try { startLang = localStorage.getItem("lang") || "en"; } catch (e) {}
if (params.get("lang") === "nl" || params.get("lang") === "en") startLang = params.get("lang");
setLanguage(startLang);

document.querySelectorAll(".lang button").forEach((b) => {
  b.addEventListener("click", () => setLanguage(b.dataset.lang));
});

/* 2. HEADER + MOBILE MENU ------------------------------------------------- */
const header = document.querySelector(".header");
const menuBtn = document.querySelector(".menu-btn");

function onScroll() { header.classList.toggle("scrolled", window.scrollY > 8); }
onScroll();
window.addEventListener("scroll", onScroll, { passive: true });

function closeMenu() {
  header.classList.remove("open");
  menuBtn.setAttribute("aria-expanded", "false");
  document.body.style.overflow = "";
}
menuBtn.addEventListener("click", () => {
  const open = !header.classList.contains("open");
  header.classList.toggle("open", open);
  menuBtn.setAttribute("aria-expanded", String(open));
  document.body.style.overflow = open ? "hidden" : "";
});
document.querySelectorAll(".mobile-menu a").forEach((a) => a.addEventListener("click", closeMenu));
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });

document.querySelectorAll("[data-year]").forEach((el) => { el.textContent = new Date().getFullYear(); });

/* 3. BETA FORM --------------------------------------------------------------
   Every registration is saved in the uFlow Supabase database through the
   public function register_beta_form (row-level security: this page can only
   ADD a registration, it can never read one). The success message only shows
   after the database answers "ok", which it does only after the row is saved.
   The URL and key below are PUBLIC values by design. */

const BETA_API = {
  url: "https://tljjfntrvzawptrhyyvn.supabase.co",
  key: "sb_publishable_7A9JwygeKBsbJAAmOZAg2A_kdVqOW4J",
};

const form = document.querySelector("#beta-form");

if (form) {
  const EMAIL = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/i;
  const result = document.querySelector("#beta-result");
  const alertBox = form.querySelector(".form-alert");
  const submit = form.querySelector(".submit");
  const platformNotes = { android: form.querySelector("#note-android"), other: form.querySelector("#note-other") };

  // Came from the app? (link: /beta?source=app#register)
  form.elements.source.value = params.get("source") === "app" ? "app" : "website";

  form.querySelectorAll("input[name=platform]").forEach((r) =>
    r.addEventListener("change", () => {
      platformNotes.android.hidden = r.value !== "android";
      platformNotes.other.hidden = r.value !== "other";
    }),
  );

  function showError(name, show) {
    const err = form.querySelector(`#${name}-error`);
    if (err) err.hidden = !show;
    const target = name === "platform" ? form.querySelector(".choices.platform") : form.elements[name];
    if (target && target.setAttribute) target.setAttribute("aria-invalid", String(show));
    if (name === "email") form.querySelector("#email-hint").hidden = show;
  }

  function validate() {
    const bad = [];
    if (!form.elements.firstName.value.trim()) bad.push("firstName");
    if (!EMAIL.test(form.elements.email.value.trim())) bad.push("email");
    if (!form.querySelector("input[name=platform]:checked")) bad.push("platform");
    if (!form.elements.consent.checked) bad.push("consent");
    ["firstName", "email", "platform", "consent"].forEach((n) => showError(n, bad.includes(n)));
    return bad;
  }

  function showAlert(which) {
    alertBox.querySelectorAll("[data-msg]").forEach((m) => { m.hidden = m.dataset.msg !== which; });
    alertBox.hidden = !which;
  }

  function showResult(kind) {
    form.hidden = true;
    result.hidden = false;
    result.querySelectorAll("[data-result]").forEach((el) => { el.hidden = el.dataset.result !== kind; });
    const android = form.querySelector("input[name=platform]:checked")?.value === "android";
    result.querySelector("#result-android").hidden = !(kind === "success" && android);
    result.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    result.focus({ preventScroll: true });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submit.getAttribute("aria-busy") === "true") return;
    showAlert(null);

    const bad = validate();
    if (bad.length) {
      const first = bad[0] === "platform" ? form.querySelector("input[name=platform]") : form.elements[bad[0]];
      first.focus();
      return;
    }

    // Same email already registered from this browser? Don't send it twice.
    const email = form.elements.email.value.trim().toLowerCase();
    let done = [];
    try { done = JSON.parse(localStorage.getItem("uflow-beta") || "[]"); } catch (e) {}
    if (done.includes(email)) return showResult("duplicate");

    if (!navigator.onLine) return showAlert("offline");

    const features = [...form.querySelectorAll("input[name=feature]:checked")].map((c) => c.value);
    const nl = document.documentElement.classList.contains("nl");
    const phone = form.querySelector("input[name=platform]:checked").value;
    const data = {
      email,
      name: form.elements.firstName.value.trim(),
      platform: phone === "iphone" ? "ios" : phone === "android" ? "android" : "other",
      features,
      current_app: form.elements.currentApp.value.trim(),
      goal: form.elements.goal.value.trim(),
      language: nl ? "nl" : "en",
      source: form.elements.source.value === "app" ? "app" : "site",
      consent: true,
      honeypot: form.elements["bot-field"].value,
    };

    submit.setAttribute("aria-busy", "true");
    try {
      const res = await fetch(BETA_API.url + "/rest/v1/rpc/register_beta_form", {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: BETA_API.key, Authorization: "Bearer " + BETA_API.key },
        body: JSON.stringify({ payload: data }),
      });
      const answer = await res.json().catch(() => null);
      if (!res.ok) throw new Error(String(res.status));
      if (answer === "invalid_email") { showError("email", true); form.elements.email.focus(); return; }
      if (answer !== "ok") throw new Error(String(answer));
      try { localStorage.setItem("uflow-beta", JSON.stringify([...done, email])); } catch (e) {}
      // The registration is already saved. Ask the e-mail function to send the queued confirmation. This is
      // fire-and-forget: if it fails or the function is not set up yet, the e-mail stays queued and nothing is lost.
      try {
        fetch(BETA_API.url + "/functions/v1/beta-email", {
          method: "POST", keepalive: true,
          headers: { "Content-Type": "application/json", apikey: BETA_API.key },
          body: JSON.stringify({ action: "process" }),
        }).catch(function () {});
      } catch (e) {}
      showResult("success");
    } catch (err) {
      showAlert(navigator.onLine ? "error" : "offline");
    } finally {
      submit.removeAttribute("aria-busy");
    }
  });
}