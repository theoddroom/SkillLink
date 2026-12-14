/* ---------- SkillLink loader: shows in the centre of the screen while the app is busy ---------- */
const Loader = (() => {
    const root = document.getElementById("slLoader"), label = document.getElementById("slLoaderText");
    const DEFAULT = "Linking you up\u2026", MIN_SHOW = 600, FAILSAFE = 45000;
    // The loading screen is for SLOW connections only. On a healthy connection every request finishes well
    // before these delays, so it never appears. When the browser reports a slow link (2G/3G, Data Saver,
    // high latency) we give up waiting sooner.
    const FAST_DELAY = 3000, SLOW_DELAY = 1000;
    const slowLink = () => {
        const c = navigator.connection;
        if (!c) return false;                       // Safari/Firefox: no hint, so rely on the long delay
        return !!(c.saveData || /(^|-)(2g|3g)$/.test(c.effectiveType || "") || c.rtt >= 800 || (c.downlink > 0 && c.downlink < 0.7));
    };
    const delay = () => slowLink() ? SLOW_DELAY : FAST_DELAY;
    const holds = new Map();               // explicit "show it now" requests (page loaders the app asks for)
    let pending = 0, graceDone = false, booting = true, graceTimer = 0, hideTimer = 0, failTimer = 0, shownAt = 0, state = "quiet";
    const text = () => Array.from(holds.values()).pop() || DEFAULT;
    function paint(next) {                 // next: "true" (full loader) | "quiet" (plain backdrop) | "false"
        if (next === "true") label.textContent = text();
        if (next === state) return;
        state = next;
        clearTimeout(failTimer);
        root.dataset.show = next;
        if (next === "false") document.body.removeAttribute("aria-busy");
        else document.body.setAttribute("aria-busy", "true");
        if (next === "true") {
            shownAt = Date.now();
            // never trap the user behind the loader if something hangs
            failTimer = setTimeout(() => { pending = 0; graceDone = false; booting = false; holds.clear(); paint("false"); }, FAILSAFE);
        }
    }
    function sync() {
        clearTimeout(hideTimer);
        if (holds.size > 0 || (pending > 0 && graceDone)) return paint("true");
        if (booting) return paint(pending > 0 || state !== "false" ? "quiet" : "false");
        if (state === "false") return;
        const wait = state === "true" ? Math.max(0, MIN_SHOW - (Date.now() - shownAt)) : 0;   // avoid a flash
        hideTimer = setTimeout(() => paint("false"), wait);
    }
    return {
        // Requests that finish before the delay never show it; only slow ones do.
        begin() { if (++pending === 1) { graceDone = false; clearTimeout(graceTimer); graceTimer = setTimeout(() => { graceDone = true; sync(); }, delay()); } },
        end() { pending = Math.max(0, pending - 1); if (pending === 0) { clearTimeout(graceTimer); graceDone = false; sync(); } },
        ready() { booting = false; sync(); },     // start-up finished
        hold(key, message) { holds.set(key, message || DEFAULT); sync(); },
        release(key) { holds.delete(key); sync(); }
    };
})();
Loader.begin();                       // start-up counts as one pending request: quiet at first, the loader only if it drags

/* ---------- Error dialog: every error message appears in the middle of the screen ---------- */
const ErrorDialog = (() => {
    const root = document.getElementById("slError"), titleEl = document.getElementById("slErrorTitle");
    const msgEl = document.getElementById("slErrorMsg"), okBtn = document.getElementById("slErrorOk"), actionBtn = document.getElementById("slErrorAction");
    const card = root.querySelector(".sl-error-card"), queue = [];
    let current = null, lastFocus = null;
    function open(item) {
        current = item;
        titleEl.textContent = item.title;
        msgEl.textContent = item.message;                 // textContent: a message can never inject markup
        actionBtn.hidden = !item.action;                 // an optional hyperlink next to OK, e.g. "Forgot password?"
        if (item.action) actionBtn.textContent = item.action.label;
        lastFocus = document.activeElement;
        root.hidden = false;
        okBtn.focus();
    }
    function close() {
        if (!current) return;
        const { focus, onClose } = current;
        current = null;
        root.hidden = true;
        if (queue.length) open(queue.shift());
        else {
            const target = focus && document.contains(focus) ? focus : lastFocus;
            if (target && typeof target.focus === "function") target.focus();
        }
        if (onClose) onClose();
    }
    okBtn.addEventListener("click", e => { e.preventDefault(); close(); });
    actionBtn.addEventListener("click", e => {
        e.preventDefault();
        const run = current && current.action && current.action.onClick;
        close();
        if (run) run();
    });
    document.getElementById("slErrorBackdrop").addEventListener("click", close);
    document.addEventListener("keydown", e => {
        if (!current) return;
        if (e.key === "Escape") { e.stopPropagation(); close(); }
        else if (e.key === "Tab") {                                              // focus stays on the dialog's own links
            e.preventDefault();
            const ctl = [actionBtn, okBtn].filter(x => !x.hidden), i = ctl.indexOf(document.activeElement);
            ctl[(i + (e.shiftKey ? -1 : 1) + ctl.length) % ctl.length].focus();
        } else if (e.key === " " && (e.target === okBtn || e.target === actionBtn)) { e.preventDefault(); e.target.click(); }
    }, true);
    return {
        show(message, o = {}) {
            const item = {
                message: String(message || "Something went wrong. Please try again."),
                title: o.title || "Something went wrong", focus: o.focus, onClose: o.onClose, action: o.action
            };
            if (current && current.message === item.message) return;
            if (queue.some(q => q.message === item.message)) return;
            if (current) queue.push(item); else open(item);
        }
    };
})();
const showError = (message, opts) => ErrorDialog.show(message, opts);

const API = (() => {



    const BASE = "";
    const KEY = "sl-session", AKEY = "sl-admin-api-session";
    let session = null, admin = null;
    try { session = JSON.parse(localStorage.getItem(KEY)); } catch (e) { }
    try { admin = JSON.parse(sessionStorage.getItem(AKEY)); } catch (e) { }

    const keep = (storage, key, value) => { try { value ? storage.setItem(key, JSON.stringify(value)) : storage.removeItem(key); } catch (e) { } };
    const setSession = v => { session = v; keep(localStorage, KEY, v); };
    const setAdmin = v => { admin = v; keep(sessionStorage, AKEY, v); };

    class ApiError extends Error {
        constructor(status, code, message) { super(message); this.status = status; this.code = code; }
    }


    // The admin session is tracked by a signed stamp the server hands out on every admin response. It travels in
    // X-Admin-Stamp, so the idle timer works no matter which server instance answers.
    let adminRefreshing = null;
    function refreshAdmin() {
        if (!admin || !admin.refreshToken) return Promise.resolve(false);
        if (!adminRefreshing) {
            adminRefreshing = fetch(BASE + "/api/auth/refresh", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refreshToken: admin.refreshToken })
            })
                .then(async res => { if (!res.ok || !admin) return false; const s = (await res.json()).session; setAdmin({ ...admin, ...s }); return true; })
                .catch(() => false)
                .finally(() => { adminRefreshing = null; });
        }
        return adminRefreshing;
    }

    let refreshing = null;
    function refresh() {
        if (!session || !session.refreshToken) return Promise.resolve(false);
        if (!refreshing) {
            refreshing = fetch(BASE + "/api/auth/refresh", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ refreshToken: session.refreshToken })
            })
                .then(async res => { if (!res.ok) return false; setSession((await res.json()).session); return true; })
                .catch(() => false)
                .finally(() => { refreshing = null; });
        }
        return refreshing;
    }


    // notifications, chat, tracking and location pings poll in the background: no loader for those
    const QUIET = /^\/(notifications|chats|assistant|services\/nearby|provider\/bookings\/[^/]+\/location|bookings\/[^/]+\/(track|location))(\/|$)/;
    async function request(method, path, opts = {}, retried = false) {
        const quiet = !!opts.quiet || QUIET.test(path);
        if (!quiet) Loader.begin();
        try { return await requestOnce(method, path, opts, retried); }
        finally { if (!quiet) Loader.end(); }
    }

    async function requestOnce(method, path, { body, query, auth = true, as = "user" } = {}, retried = false) {
        const isAdmin = as === "admin", who = isAdmin ? admin : session;
        const params = new URLSearchParams();
        Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== "") params.set(k, v); });
        const url = BASE + "/api" + path + (params.toString() ? "?" + params : "");

        const headers = {};
        let payload;
        if (body instanceof FormData) payload = body;
        else if (body !== undefined) { headers["Content-Type"] = "application/json"; payload = JSON.stringify(body); }
        if (auth && who) headers.Authorization = "Bearer " + who.accessToken;
        if (isAdmin && admin && admin.stamp) headers["X-Admin-Stamp"] = admin.stamp;

        let res;
        try { res = await fetch(url, { method, headers, body: payload }); }
        catch (e) { throw new ApiError(0, "network", "Cannot reach the server. Check your connection and try again."); }

        if (res.status === 401 && auth && who) {
            if (isAdmin) {
                // "session_expired" = idle too long. Anything else is usually the one-hour access token: renew it quietly.
                const why = await res.clone().json().catch(() => null);
                const idle = why && why.error && why.error.code === "session_expired";
                if (!idle && !retried && await refreshAdmin()) return request(method, path, { body, query, auth, as }, true);
                setAdmin(null); window.dispatchEvent(new Event("sl:admin-expired"));
            }
            else if (!retried && await refresh()) return request(method, path, { body, query, auth, as }, true);
            else { setSession(null); window.dispatchEvent(new Event("sl:session-expired")); }
        }

        const data = await res.json().catch(() => null);
        if (!res.ok) {
            const err = (data && data.error) || {};
            const failure = new ApiError(res.status, err.code || "error", err.message || "Something went wrong. Please try again.");
            if (err.details !== undefined) failure.details = err.details;        // e.g. which days a provider IS available
            throw failure;
        }
        if (isAdmin && admin) { const stamp = res.headers.get("X-Admin-Stamp"); setAdmin({ ...admin, seen: Date.now(), ...(stamp ? { stamp } : {}) }); }
        return data;
    }

    return {
        ApiError,
        get signedIn() { return !!session; },
        get: (path, query) => request("GET", path, { query }),
        post: (path, body) => request("POST", path, { body }),
        put: (path, body) => request("PUT", path, { body }),
        patch: (path, body) => request("PATCH", path, { body }),
        del: path => request("DELETE", path),

        // the access token never goes into a URL; the stream uses a short-lived single-use ticket
        sseUrl: (path, ticket) => BASE + "/api" + path + "?ticket=" + encodeURIComponent(ticket),
        async login(email, password) {
            const out = await request("POST", "/auth/login", { body: { email, password }, auth: false });
            if (out.admin) {        // the administrator signed in on the normal form: start the admin session instead
                setSession(null);
                setAdmin({ ...out.session, email: out.user.email, seen: Date.now(), stamp: out.adminStamp });
                return out;
            }
            setSession(out.session);
            return out;
        },
        async signup(email, password) {
            const out = await request("POST", "/auth/signup", { body: { email, password }, auth: false });
            setSession(out.session);
            return out;
        },
        // The "new password" form: trades the emailed link's token for a new password and a normal session.
        async resetPassword(accessToken, password) {
            const out = await request("POST", "/auth/reset-password", { body: { accessToken, password }, auth: false });
            setSession(out.session);
            return out;
        },
        // Social login: the provider redirect brings back a refresh token. The server swaps it for a session,
        // creates the profile on the first visit and answers in the same shape as /auth/login.
        async oauthSession(refreshToken) {
            const out = await request("POST", "/auth/oauth/session", { body: { refreshToken }, auth: false });
            setSession(out.session);
            return out;
        },
        async logout() {
            try { if (session) await request("POST", "/auth/logout"); } catch (e) { }
            setSession(null);
        },
        admin: {
            get signedIn() { return !!admin; },
            get email() { return admin ? admin.email : ""; },
            get seen() { return admin ? admin.seen : 0; },
            get: (path, query, o) => request("GET", path, { query, as: "admin", ...o }),
            post: (path, body) => request("POST", path, { body, as: "admin" }),
            async login(email, password) {
                const out = await request("POST", "/admin/login", { body: { email, password }, auth: false });
                setAdmin({ ...out.session, email: out.user.email, seen: Date.now(), stamp: out.adminStamp });
                return out;
            },
            async logout() {
                try { if (admin) await request("POST", "/admin/logout", { as: "admin" }); } catch (e) { }
                setAdmin(null);
            },
            clear() { setAdmin(null); }
        }
    };
})();


const fmtDate = iso => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
function timeAgo(iso) {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "Just now";
    if (s < 3600) return Math.floor(s / 60) + " min ago";
    if (s < 86400) return Math.floor(s / 3600) + " hr ago";
    if (s < 7 * 86400) return Math.floor(s / 86400) + " d ago";
    return fmtDate(iso);
}






const ionicReady = () => !!(window.customElements && customElements.get("ion-toast"));

function toast(message, kind = "error") {
    if (kind === "error") { showError(message); return Promise.resolve(); }
    if (!ionicReady()) { showError(message, { title: "Notice" }); return Promise.resolve(); }   // browser alert() buttons cannot be styled
    const el = document.createElement("ion-toast");
    Object.assign(el, {
        message: String(message),
        duration: kind === "error" ? 6000 : 3500,
        position: "bottom",
        cssClass: ["sl-toast", "sl-toast-" + kind],
        buttons: [{ text: "Dismiss", role: "cancel" }]
    });
    el.addEventListener("didDismiss", () => el.remove());
    document.body.appendChild(el);
    return el.present();
}

function ask(message, { header = "Please confirm", confirmText = "Yes", cancelText = "Cancel" } = {}) {
    if (!ionicReady()) return Promise.resolve(window.confirm(message));
    return new Promise(resolve => {
        const el = document.createElement("ion-alert");
        Object.assign(el, {
            header, message, cssClass: "sl-alert",
            buttons: [{ text: cancelText, role: "cancel" }, { text: confirmText, role: "confirm" }]
        });
        el.addEventListener("didDismiss", e => { resolve(e.detail && e.detail.role === "confirm"); el.remove(); });
        document.body.appendChild(el);
        el.present();
    });
}




(function () {
    if (window.CSS && CSS.supports("field-sizing", "content")) return;
    const fit = el => {
        if (!el.getClientRects().length) return;
        el.style.height = "auto";
        el.style.height = el.scrollHeight + (el.offsetHeight - el.clientHeight) + "px";
    };
    const isField = el => el instanceof HTMLTextAreaElement;
    document.addEventListener("input", e => { if (isField(e.target)) fit(e.target); });
    document.addEventListener("focusin", e => { if (isField(e.target)) fit(e.target); });
    document.addEventListener("reset", e => setTimeout(() => e.target.querySelectorAll("textarea").forEach(fit)));
    window.addEventListener("resize", () => document.querySelectorAll("textarea").forEach(fit));
})();

const landingPage = document.getElementById("landingPage");
const mainPage = document.getElementById("mainPage");
const auths = document.getElementById("authModal");

const userProfilePage = document.getElementById("userProfilePage");
const serviceProviderFormPage = document.getElementById("serviceProviderFormPage");
const notificationPage = document.getElementById("notificationPage");
const notificationDetailPage = document.getElementById("notificationDetailPage");
const cartPage = document.getElementById("cartPage");
const historyPage = document.getElementById("historyPage");
const providerDashboardPage = document.getElementById("providerDashboardPage");
const providerServicesPage = document.getElementById("providerServicesPage");
const loaderPage = document.getElementById("loaderPage");
const serviceDetailPage = document.getElementById("serviceDetailPage");
const infoPage = document.getElementById("infoPage");
const requestServicePage = document.getElementById("requestServicePage");
const checkoutPage = document.getElementById("checkoutPage");
const trackingPage = document.getElementById("trackingPage");
const providerProfilePage = document.getElementById("providerProfilePage");
const reportPage = document.getElementById("reportPage");
const providerBookingsPage = document.getElementById("providerBookingsPage");
const providerPaymentsPage = document.getElementById("providerPaymentsPage");
const clientReportPage = document.getElementById("clientReportPage");
const providerRecsPage = document.getElementById("providerRecsPage");
const providerDemandPage = document.getElementById("providerDemandPage");
const reviewReportPage = document.getElementById("reviewReportPage");
const categoryPage = document.getElementById("categoryPage");

const appPages = [
    userProfilePage,
    serviceProviderFormPage,
    notificationPage,
    notificationDetailPage,
    historyPage,
    providerDashboardPage,
    providerServicesPage,
    providerBookingsPage,
    providerPaymentsPage,
    clientReportPage,
    cartPage,
    loaderPage,
    serviceDetailPage,
    infoPage,
    requestServicePage,
    checkoutPage,
    trackingPage,
    providerProfilePage,
    reportPage,
    providerRecsPage,
    providerDemandPage,
    reviewReportPage,
    categoryPage
];

const loginButton = document.getElementById("loginButton");
const signupButton = document.getElementById("signupButton");

const loggedOutHeader = document.getElementById("loggedOutHeader");
const loggedInHeader = document.getElementById("loggedInHeader");
const userAvatar = document.getElementById("userAvatar");
const notificationButton = document.getElementById("notificationButton");
const cartButton = document.getElementById("cartButton");
const providerButton = document.getElementById("providerButton");
const logoutButton = document.getElementById("logoutButton");

const loginForm = document.getElementById("loginForm");
const signupForm = document.getElementById("signupForm");
const forgotForm = document.getElementById("forgotForm");
const resetForm = document.getElementById("resetForm");
const providerRegistrationForm = document.getElementById("providerRegistrationForm");
const profileImage = document.getElementById("profileImage");
const profileImageInput = document.getElementById("profileImageInput");
const profileImageButton = document.getElementById("profileImageButton");
const profileDetails = document.getElementById("profileDetails");
const notificationListEl = document.getElementById("notificationList");

const footerLanding = document.querySelector(".footer-for-landing-page");
const footerMain = document.querySelector(".footer-for-mainpage");

const mainPageTrigger = document.getElementById("mainPageTrigger");


const mockUserProfile = {
    id: "",
    pin: null,                      // { lat, lng } saved with the profile address (private: only its owner gets it)
    name: "",
    age: 0,
    contact: "",
    email: "",
    location: "",
    bio: "",
    skills: [],
    avatar: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 240 240'%3E%3Crect width='240' height='240' fill='%23CFE3D6'/%3E%3Ccircle cx='120' cy='92' r='44' fill='%232E6B52'/%3E%3Cpath d='M32 240c0-52 39-88 88-88s88 36 88 88z' fill='%232E6B52'/%3E%3C/svg%3E"
};
const defaultUserProfile = { ...mockUserProfile };


const profileFields = [
    { key: "name", label: "Name", type: "text" },
    { key: "age", label: "Age", type: "number" },
    { key: "contact", label: "Contact Number", type: "tel" },
    { key: "email", label: "Email Address", type: "email" },
    { key: "location", label: "Location", type: "text" },
    { key: "skills", label: "Skills", type: "skills", optional: true, placeholder: "e.g. Plumbing, phone repair, tutoring (separate with commas)" },
    { key: "bio", label: "Bio", type: "textarea", optional: true, max: 200, placeholder: "Tell people about yourself (max 200 characters)" }
];
let editingProfileKey = null, profileLocPicker = null;

// "12 Rizal St, Carmen, Cagayan de Oro, Misamis Oriental" -> address / city / province (the last two parts are city and province)
function splitLocation(text) {
    const p = String(text || "").split(",").map(s => s.trim()).filter(Boolean);
    if (p.length >= 3) { const province = p.pop(), city = p.pop(); return { address: p.join(", "), city, province }; }
    if (p.length === 2) return { address: "", city: p[0], province: p[1] };
    return { address: p[0] || "", city: "", province: "" };
}
function locationEditHtml(text) {
    const v = splitLocation(text), val = s => escapeHtml(s);
    return `<div class="location-edit" id="profileLocEdit">
                <div class="location-grid">
                    <input id="profileLocAddress" type="text" placeholder="House / Street / Barangay" aria-label="House, street, barangay" autocomplete="street-address" value="${val(v.address)}">
                    <input id="profileLocCity" type="text" placeholder="City / Municipality" aria-label="City or municipality" autocomplete="address-level2" value="${val(v.city)}">
                    <input id="profileLocProvince" type="text" placeholder="Province" aria-label="Province" autocomplete="address-level1" value="${val(v.province)}">
                </div>
                <div class="location-map">
                    <div id="profileLocMap" class="map-preview" role="application" aria-label="Map of your location"></div>
                    <div class="map-toolbar">
                        <button type="button" id="profileLocLocate" class="dash-button"><i data-lucide="locate-fixed"></i> Use my location</button>
                        <span id="profileLocStatus" class="map-status" role="status" aria-live="polite">Click the map, drag the pin, or type an address above.</span>
                    </div>
                </div>
            </div>`;
}

// "Plumbing, phone repair" -> ["Plumbing", "phone repair"]: trimmed, no duplicates, at most 12, 40 characters each
function parseSkills(text) {
    const seen = new Set(), out = [];
    for (const raw of String(text || "").split(/[,\n]/)) {
        const s = raw.trim().slice(0, 40), k = s.toLowerCase();
        if (s && !seen.has(k)) { seen.add(k); out.push(s); }
    }
    return out.slice(0, 12);
}


const mockNotifications = [];

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[char]));
}

/* ---------- Stars (read-only display) ---------- */
const STAR_SVG = '<svg viewBox="0 0 24 24" stroke-linejoin="round" aria-hidden="true"><polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26"/></svg>';
const starsStatic = n => `<span class="stars" role="img" aria-label="${n} out of 5 stars">${[1, 2, 3, 4, 5].map(k => `<span class="star${k <= n ? " on" : ""}">${STAR_SVG}</span>`).join("")}</span>`;

/* ---------- Page switching ---------- */

function hideAllAppPages() {
    appPages.forEach(page => {
        page.classList.remove("active");
        page.style.display = "none";
    });
}

function closeAuthModal() {
    auths.classList.remove("open");
}

function hideAllContent() {
    Loader.release("page");           // any navigation ends a page-loader wait
    landingPage.style.display = "none";
    mainPage.style.display = "none";
    closeAuthModal();
    hideAllAppPages();
}

function showMainPage() {
    hideAllContent();
    mainPage.style.display = "flex";
    guestSync();

    footerLanding.style.display = "none";
    footerMain.style.display = "flex";
}

/* ---------- Guest preview ----------
   Someone who is not signed in can browse the main page for 3 minutes in total (counted only while that page is on screen and
   the tab is visible, and kept in localStorage so a refresh does not restart it). After that its contents are hidden and a
   message invites them to log in or sign up. This is a nudge, not security: the server decides what a guest may read. */
const GUEST_LIMIT_MS = 3 * 60 * 1000, GUEST_KEY = "sl-guest-ms";
let guestMs = 0, guestLast = 0;
try { guestMs = Math.min(GUEST_LIMIT_MS, Math.max(0, Number(localStorage.getItem(GUEST_KEY)) || 0)); } catch (e) { }
const guestSave = () => { try { localStorage.setItem(GUEST_KEY, String(Math.round(guestMs))); } catch (e) { } };
function guestSync() {
    if (API.signedIn) {
        if (guestMs) { guestMs = 0; guestSave(); }      // signing in clears it, so a later log-out starts a fresh preview
        mainPage.classList.remove("guest-locked");
        return false;
    }
    const locked = guestMs >= GUEST_LIMIT_MS;
    mainPage.classList.toggle("guest-locked", locked);
    return locked;
}
setInterval(() => {
    const now = Date.now(), dt = guestLast ? now - guestLast : 0;
    guestLast = now;
    if (!API.signedIn && mainPage.style.display !== "none" && !document.hidden && guestMs < GUEST_LIMIT_MS) {
        guestMs = Math.min(GUEST_LIMIT_MS, guestMs + Math.min(dt, 2500));
        guestSave();
    }
    guestSync();
}, 1000);
document.getElementById("guestLogin").addEventListener("click", () => openAuthModal(false));
document.getElementById("guestSignup").addEventListener("click", () => openAuthModal(true));

function showLandingPage() {
    hideAllContent();
    landingPage.style.display = "flex";

    footerMain.style.display = "none";
    footerLanding.style.display = "flex";

    window.scrollTo(0, 0);
}

// Auth forms open as an overlay, so the current page stays visible behind them.
// mode: "login" | "signup" | "forgot" | "reset" (true / false still mean signup / login)
function openAuthModal(mode) {
    const m = mode === true ? "signup" : !mode ? "login" : mode;
    const forms = { login: loginForm, signup: signupForm, forgot: forgotForm, reset: resetForm };
    Object.entries(forms).forEach(([k, f]) => { f.style.display = k === m ? "flex" : "none"; });
    auths.classList.add("open");
    const first = forms[m].querySelector("input");
    if (first) first.focus();
}

function showLoginForm() { openAuthModal(false); }
function showSignupForm() { openAuthModal(true); }

function showAppPage(page) {
    hideAllContent();
    page.classList.add("active");
    page.style.display = "flex";

    footerLanding.style.display = "none";
    footerMain.style.display = "none";

    window.scrollTo(0, 0);
    lucide.createIcons();

    // Leaflet can only measure its container once it is visible
    if (page === serviceProviderFormPage) { initProviderMap(); try { ensureRegSched(); } catch (e) { } }
}

function showLoggedInHeader(email) {
    const firstLetter = (email || "U").trim().charAt(0).toUpperCase() || "U";

    userAvatar.textContent = firstLetter;
    userAvatar.title = email || "User";

    loggedOutHeader.style.display = "none";
    loggedInHeader.style.display = "flex";

    mockUserProfile.email = email || mockUserProfile.email;
    mockUserProfile.name =
        email && email.includes("@")
            ? email.split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, char => char.toUpperCase())
            : mockUserProfile.name;

    populateProfile();
    populateProviderForm();
}



/* ---------- Profile (editable rows) ---------- */

function populateProfile() {
    profileImage.src = mockUserProfile.avatar;
    if (typeof syncAvatarRemove === "function") try { syncAvatarRemove(); } catch (e) { }
    document.getElementById("profileName").textContent = mockUserProfile.name;
    document.getElementById("profileEmailSummary").textContent = mockUserProfile.email;
    renderProfileDetails();
}

function renderProfileDetails() {
    if (profileLocPicker) { profileLocPicker.destroy(); profileLocPicker = null; }
    profileDetails.innerHTML = profileFields.map(field => {
        const isSkills = field.type === "skills";
        const skills = isSkills ? (mockUserProfile.skills || []) : [];
        const value = escapeHtml(isSkills ? skills.join(", ") : mockUserProfile[field.key]);
        const editing = editingProfileKey === field.key, locEdit = editing && field.key === "location";
        const limits = field.type === "number" ? ' min="1" max="120"' : isSkills ? ' maxlength="300"' : "";
        const multiline = field.type === "textarea";
        const control = multiline
            ? `<textarea rows="1" id="profileEditInput" maxlength="${field.max}" placeholder="${field.placeholder}" aria-label="${field.label}">${value}</textarea>`
            : `<input id="profileEditInput" type="${isSkills ? "text" : field.type}" value="${value}" aria-label="${field.label}"${isSkills ? ` placeholder="${field.placeholder}" autocomplete="off"` : ""}${field.optional ? "" : " required"}${limits}>`;
        const shown = isSkills && skills.length
            ? `<ul class="skill-chips" aria-label="Skills">${skills.map(s => `<li>${escapeHtml(s)}</li>`).join("")}</ul>`
            : (value || "Not set");

        return `
                    <div class="profile-row${locEdit ? " is-location-edit" : ""}">
                        <span class="profile-label">${field.label}</span>
                        <div class="profile-value${multiline ? " is-multiline" : ""}">${locEdit ? locationEditHtml(mockUserProfile.location) : editing ? control : shown}</div>
                        <div class="profile-actions">${editing
                ? `<button type="button" data-save aria-label="Save" title="Save"><i data-lucide="check"></i></button><button type="button" data-cancel aria-label="Cancel" title="Cancel"><i data-lucide="x"></i></button>`
                : `<button type="button" data-edit="${field.key}" aria-label="Edit ${field.label}" title="Edit"><i data-lucide="pencil"></i></button>`}</div>
                    </div>`;
    }).join("");
    lucide.createIcons();

    if (editingProfileKey === "location") {
        const $ = id => document.getElementById(id), address = $("profileLocAddress");
        profileLocPicker = createLocationPicker({
            mapEl: $("profileLocMap"), input: address, parts: [address, $("profileLocCity"), $("profileLocProvince")],
            grid: address.closest(".location-grid"), locateBtn: $("profileLocLocate"), statusEl: $("profileLocStatus")
        });
        requestAnimationFrame(() => profileLocPicker && profileLocPicker.refresh());
        address.focus();
    } else if (editingProfileKey) {
        const input = document.getElementById("profileEditInput");
        input.focus();
        input.select();
    }
}

async function saveProfileField() {
    if (editingProfileKey === "location") {
        const ids = ["profileLocAddress", "profileLocCity", "profileLocProvince"];
        if (!ids.map(id => document.getElementById(id).value.trim()).some(Boolean)) { document.getElementById(ids[0]).focus(); return; }
        // A misspelled city is offered a correction first; an address the map cannot find is flagged (a provider without a pin is not on the map).
        if (!(await confirmPlace(profileLocPicker, document.getElementById(ids[0]), { what: "address", carry: "Save it anyway? Providers who are not on the map are not shown to people nearby." }))) return;
        const text = ids.map(id => document.getElementById(id).value.trim()).filter(Boolean).join(", ");
        try {
            const pin = profileLocPicker ? profileLocPicker.coords() : null;   // null while the typed address is still being looked up
            const out = await API.patch("/me", { location: text, ...(pin ? { lat: pin.lat, lng: pin.lng } : {}) });
            editingProfileKey = null;
            applyProfile(out.profile);
            nearProfileMoved();
        } catch (e) { toast(e.message); }
        return;
    }
    const input = document.getElementById("profileEditInput");
    const field = profileFields.find(item => item.key === editingProfileKey);
    if (!input || !field || !input.reportValidity()) return;

    const value = input.value.trim();
    if (!value && !field.optional) {
        input.focus();
        return;
    }

    try {
        // The server validates again (age 1-120, bio <= 200 chars, unique email...) and answers with the saved profile.
        const out = await API.patch("/me", { [field.key]: field.type === "number" ? Number(value) : field.type === "skills" ? parseSkills(value) : value });
        editingProfileKey = null;
        applyProfile(out.profile);
    } catch (e) {
        toast(e.message);
        input.focus();
    }
}

profileDetails.addEventListener("click", function (event) {
    const button = event.target.closest("button");
    if (!button) return;

    if (button.dataset.edit) {
        editingProfileKey = button.dataset.edit;
        renderProfileDetails();
    } else if ("save" in button.dataset) {
        saveProfileField();
    } else if ("cancel" in button.dataset) {
        editingProfileKey = null;
        renderProfileDetails();
    }
});

profileDetails.addEventListener("keydown", function (event) {
    if (document.documentElement.classList.contains("map-fs-open")) return;      // Escape there closes the full-screen map, not the edit
    if (event.target.id !== "profileEditInput" && !event.target.closest("#profileLocEdit")) return;

    // Enter saves; in the bio box, Shift+Enter starts a new line
    if (event.key === "Enter" && !(event.shiftKey && event.target.tagName === "TEXTAREA")) {
        event.preventDefault();
        saveProfileField();
    } else if (event.key === "Escape") {
        editingProfileKey = null;
        renderProfileDetails();
    }
});

function populateProviderForm() {
    document.getElementById("providerName").value = mockUserProfile.name;
    document.getElementById("providerEmail").value = mockUserProfile.email;
    document.getElementById("providerContact").value = mockUserProfile.contact || "";
    document.getElementById("providerSkills").value = (mockUserProfile.skills || []).join(", ");
}

/* ---------- Provider location map (Leaflet + OpenStreetMap Nominatim) ----------
   Two directions, one marker:
     map -> inputs : click / drag pin / "Use my location"  -> reverse geocode -> fill inputs
     inputs -> map : type in an input (debounced)           -> forward geocode -> fly + mark
   Setting input.value in code does NOT fire an "input" event, so filling the inputs
   from the map can never trigger the inputs -> map direction (no feedback loop). */
const MAP_COUNTRY = "";                         // limit address searches to one country, e.g. "ph" ("" = worldwide)
const MAP_DEFAULT = { lat: 7.0644, lng: 125.6079, zoom: 12 };   // Davao City
const NOMINATIM = "https://nominatim.openstreetmap.org";

/* ---------- Maps: CARTO Voyager tiles everywhere, and a full-screen button ---------- */
const CARTO_KEY = "cb1_57z1_1_d1bfaa74cd2a8480f24c38af";   // CARTO basemaps API key (restrict it to your domain in the CARTO dashboard)
const TILE_URL = "https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=" + CARTO_KEY;
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
/* If the tile server answers with errors at the deepest zoom levels, the map used to go blank when zoomed in. The layer now notices
   (3 failures at a zoom with no tile ever loaded) and lowers maxNativeZoom, so Leaflet stretches the last good level instead. The
   limit it learns is shared with every map created afterwards. */
let tileNativeMax = 20;
const voyager = () => {
    const layer = L.tileLayer(TILE_URL, { maxZoom: 20, maxNativeZoom: tileNativeMax, r: "@2x", /* {r} in the URL = "@2x" on high-density screens, so tiles are drawn at full device resolution */ referrerPolicy: "strict-origin-when-cross-origin", attribution: TILE_ATTR });
    const loaded = {}, failed = {};
    layer.on("tileload", e => { loaded[e.coords.z] = true; });
    layer.on("tileerror", e => {
        const z = e.coords.z;
        failed[z] = (failed[z] || 0) + 1;
        if (!loaded[z] && failed[z] === 3 && z > 12 && z <= layer.options.maxNativeZoom) {
            tileNativeMax = Math.min(tileNativeMax, z - 1);
            layer.options.maxNativeZoom = tileNativeMax;
            layer.redraw();
        }
    });
    return layer;
};

/* The location inputs shown over a full-screen map: a small bar (drag handle + show/hide button) sits above the form.
   It starts at the bottom centre and can be moved by mouse, touch or the arrow keys. */
function buildFloat(frame) {
    const box = document.createElement("div");
    box.className = "map-float";
    box.innerHTML = '<div class="map-float-bar">' +
        '<button type="button" class="map-float-grip" title="Drag to move" aria-label="Move the location form. Drag it, or use the arrow keys.">' +
        '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg></button>' +
        '<button type="button" class="map-float-toggle" aria-expanded="true">Hide form</button></div>' +
        '<div class="map-float-panel"></div>';
    frame.appendChild(box);
    const grip = box.querySelector(".map-float-grip"), toggle = box.querySelector(".map-float-toggle"), panel = box.querySelector(".map-float-panel");
    const M = 8;
    let moved = false, drag = null;
    const clamp = (x, y) => {
        const f = frame.getBoundingClientRect(), b = box.getBoundingClientRect();
        box.style.left = Math.min(Math.max(x, M), Math.max(M, f.width - b.width - M)) + "px";
        box.style.top = Math.min(Math.max(y, M), Math.max(M, f.height - b.height - M)) + "px";
    };
    const free = () => {      // leave the bottom-centre CSS; position by left/top from now on
        if (moved) return;
        moved = true;
        const f = frame.getBoundingClientRect(), b = box.getBoundingClientRect();
        box.style.bottom = "auto"; box.style.transform = "none";
        clamp(b.left - f.left, b.top - f.top);
    };
    grip.addEventListener("pointerdown", e => {
        if (e.button) return;
        free();
        const b = box.getBoundingClientRect();
        drag = { dx: e.clientX - b.left, dy: e.clientY - b.top };
        grip.setPointerCapture(e.pointerId);
        box.classList.add("is-dragging");
        e.preventDefault();
    });
    grip.addEventListener("pointermove", e => {
        if (!drag) return;
        const f = frame.getBoundingClientRect();
        clamp(e.clientX - f.left - drag.dx, e.clientY - f.top - drag.dy);
    });
    const end = () => { drag = null; box.classList.remove("is-dragging"); };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("keydown", e => {
        const d = { ArrowLeft: [-16, 0], ArrowRight: [16, 0], ArrowUp: [0, -16], ArrowDown: [0, 16] }[e.key];
        if (!d) return;
        e.preventDefault(); free();
        clamp(box.offsetLeft + d[0], box.offsetTop + d[1]);
    });
    toggle.addEventListener("click", () => {
        const show = panel.hidden;
        panel.hidden = !show;
        toggle.textContent = show ? "Hide form" : "Show form";
        toggle.setAttribute("aria-expanded", String(show));
        if (moved) clamp(box.offsetLeft, box.offsetTop);
    });
    const onResize = () => { if (moved) clamp(box.offsetLeft, box.offsetTop); };
    addEventListener("resize", onResize);
    return { panel, destroy() { removeEventListener("resize", onResize); box.remove(); } };
}

/* A full-screen button on a Leaflet map. frame = the element that grows to fill the screen. float = elements (the location
   inputs) that are moved onto the map while it is full screen and put back exactly where they were afterwards. */
function addMapFullscreen(map, { frame, float = [] }) {
    const ICON_IN = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg>';
    const ICON_OUT = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8h5V3M21 8h-5V3M16 21v-5h5M8 21v-5H3"/></svg>';
    let open = false, floatBox = null, homes = [], link = null;
    const Control = L.Control.extend({
        options: { position: "topright" },
        onAdd() {
            const wrap = L.DomUtil.create("div", "leaflet-bar leaflet-control map-fs");
            link = L.DomUtil.create("a", "", wrap);
            link.href = "#"; link.setAttribute("role", "button"); link.title = "Full screen"; link.setAttribute("aria-label", "Full screen");
            link.innerHTML = ICON_IN;
            L.DomEvent.disableClickPropagation(wrap);
            L.DomEvent.on(link, "click", e => { L.DomEvent.preventDefault(e); toggle(); });
            return wrap;
        }
    });
    new Control().addTo(map);
    function toggle(force) {
        open = force === undefined ? !open : !!force;
        frame.classList.toggle("map-full", open);
        document.documentElement.classList.toggle("map-fs-open", open);
        link.innerHTML = open ? ICON_OUT : ICON_IN;
        link.title = open ? "Exit full screen" : "Full screen";
        link.setAttribute("aria-label", link.title);
        if (open && float.length) {
            floatBox = buildFloat(frame);
            homes = float.map(el => ({ el, parent: el.parentNode, next: el.nextSibling }));
            float.forEach(el => floatBox.panel.appendChild(el));
        } else if (!open && homes.length) {
            homes.slice().reverse().forEach(h => h.parent.insertBefore(h.el, h.next));
            homes = [];
            if (floatBox) floatBox.destroy();
            floatBox = null;
        }
        setTimeout(() => map.invalidateSize(), 60);
    }
    document.addEventListener("keydown", e => { if (e.key === "Escape" && open) { e.stopPropagation(); toggle(false); } });
    map.on("unload", () => { if (open) toggle(false); });
    return { toggle, isOpen: () => open };
}

const providerAddressEl = document.getElementById("providerAddress");
const providerCityEl = document.getElementById("providerCity");
const providerProvinceEl = document.getElementById("providerProvince");
const mapStatusEl = document.getElementById("providerMapStatus");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

let pinIcon = null, providerMap = null, providerMarker = null, mapAbort = null, typingTimer = null;
let providerCoords = null;


function setMapStatus(text, isError) {
    mapStatusEl.textContent = text;
    mapStatusEl.classList.toggle("error", !!isError);
}

function initProviderMap() {
    if (providerMap) {
        providerMap.invalidateSize();
        return;
    }


    if (typeof L === "undefined") {
        setMapStatus("The map could not load. Check your connection; you can still type your address.", true);
        return;
    }

    pinIcon = L.divIcon({
        className: "map-pin",
        html: '<svg viewBox="0 0 24 32" width="30" height="40" aria-hidden="true">' +
            '<path d="M12 .75C5.8.75.75 5.7.75 11.8.75 20 12 31.25 12 31.25S23.25 20 23.25 11.8C23.25 5.7 18.2.75 12 .75z"/>' +
            '<circle cx="12" cy="11.8" r="4.4"/></svg>',
        iconSize: [30, 40],
        iconAnchor: [15, 40]
    });

    providerMap = L.map("providerMap").setView([MAP_DEFAULT.lat, MAP_DEFAULT.lng], MAP_DEFAULT.zoom);



    const tiles = voyager().addTo(providerMap);
    addMapFullscreen(providerMap, {
        frame: document.getElementById("providerMap").closest(".location-map"),
        float: [document.getElementById("providerAddress").closest(".location-grid"), document.getElementById("providerLocateBtn").closest(".map-toolbar")]
    });


    let tileFailed = false;
    tiles.on("tileerror", () => {
        if (tileFailed) return;
        tileFailed = true;
        setMapStatus("Map tiles could not load. You can still type your address.", true);
    });


    providerMap.on("click", event => {
        placeMarker(event.latlng);
        fillInputsFromMap(event.latlng);
    });
}

function placeMarker(latlng) {
    providerCoords = { lat: latlng.lat, lng: latlng.lng };

    if (providerMarker) {
        providerMarker.setLatLng(latlng);
        return;
    }
    providerMarker = L.marker(latlng, { icon: pinIcon, draggable: true, keyboard: false }).addTo(providerMap);


    providerMarker.on("dragend", () => {
        const latlng = providerMarker.getLatLng();
        providerCoords = { lat: latlng.lat, lng: latlng.lng };
        fillInputsFromMap(latlng);
    });
}



function newLookup() {
    if (mapAbort) mapAbort.abort();
    mapAbort = new AbortController();
    return mapAbort.signal;
}

async function nominatim(path, params, signal) {
    const query = new URLSearchParams({ format: "jsonv2", "accept-language": "en", ...params });

    const response = await fetch(`${NOMINATIM}/${path}?${query}`, { signal, referrerPolicy: "strict-origin-when-cross-origin" });
    if (!response.ok) throw new Error("Lookup failed (" + response.status + ")");
    return response.json();
}


async function fillInputsFromMap(latlng) {
    const signal = newLookup();
    setMapStatus("Finding address…");

    try {
        const result = await nominatim("reverse", {
            lat: latlng.lat, lon: latlng.lng, zoom: 18, addressdetails: 1
        }, signal);

        if (result.error || !result.address) {
            setMapStatus("No address found here. Pin saved; fill in the fields manually.", true);
            return;
        }

        const a = result.address;


        const barangay = a.suburb || a.quarter || a.neighbourhood || a.village || a.hamlet || "";
        const street = [a.house_number, a.road].filter(Boolean).join(" ");

        providerAddressEl.value = [street, barangay].filter(Boolean).join(", ");
        providerCityEl.value = a.city || a.town || a.municipality || a.city_district || "";
        providerProvinceEl.value = a.province || a.state || a.county || a.region || "";

        setMapStatus("Location set from the map.");
    } catch (error) {
        if (error.name === "AbortError") return;
        setMapStatus("Could not look up that address. Check your connection and try again.", true);
    }
}


const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function searchFromInputs() {
    const address = providerAddressEl.value.trim();
    const city = providerCityEl.value.trim();
    const province = providerProvinceEl.value.trim();
    if (!(address || city || province)) return;

    const signal = newLookup();
    setMapStatus("Searching…");
    showSuggestions(mapStatusEl, [], () => { });
    try {
        const r = await resolvePlace([address, city, province].filter(Boolean).join(", "), signal);
        if (signal.aborted) return;
        showSuggestions(mapStatusEl, r.fixes, f => { applyFix(f, [providerAddressEl, providerCityEl, providerProvinceEl]); clearTimeout(typingTimer); searchFromInputs(); });
        if (!r.hit) {
            setMapStatus(r.fixes.length ? "Couldn't find that place. Did you mean one of these?" : "Couldn't find that place on the map. Try a nearby landmark or check the spelling.", true);
            return;
        }
        showSearchResult(r.hit, r.kind, r.fixes);
    } catch (error) {
        if (error.name === "AbortError") return;
        setMapStatus("Search failed. Check your connection and try again.", true);
    }
}

function showSearchResult(result, kind, fixes = []) {
    const latlng = L.latLng(parseFloat(result.lat), parseFloat(result.lon));
    placeMarker(latlng);


    const [south, north, west, east] = result.boundingbox.map(Number);
    const bounds = [[south, west], [north, east]];

    if (reduceMotion) {
        providerMap.fitBounds(bounds, { maxZoom: 17, animate: false });
    } else {
        providerMap.flyToBounds(bounds, { maxZoom: 17, padding: [24, 24], duration: 1.6 });
    }

    setMapStatus(kind === "corrected" && fixes[0] ? `Showing \u201c${fixes[0].to}\u201d. We read \u201c${fixes[0].from}\u201d as a spelling mistake. Is that right?`
        : kind === "approx" ? "Exact address not found; showing the nearest area. Drag the pin to adjust."
            : fixes.length ? "Location found. Not what you meant? Pick a spelling below." : "Location found. Drag the pin to fine-tune it.");
}


[providerAddressEl, providerCityEl, providerProvinceEl].forEach(input => {
    input.addEventListener("input", () => {
        clearTimeout(typingTimer);
        typingTimer = setTimeout(() => {
            initProviderMap();
            if (providerMap) searchFromInputs();
        }, 900);
    });
});


document.getElementById("providerLocateBtn").addEventListener("click", () => {
    if (!navigator.geolocation) {
        setMapStatus("Your browser does not support location.", true);
        return;
    }
    initProviderMap();
    if (!providerMap) return;
    setMapStatus("Waiting for your location…");

    navigator.geolocation.getCurrentPosition(position => {
        const latlng = L.latLng(position.coords.latitude, position.coords.longitude);
        placeMarker(latlng);
        if (reduceMotion) providerMap.setView(latlng, 17, { animate: false });
        else providerMap.flyTo(latlng, 17, { duration: 1.6 });
        fillInputsFromMap(latlng);
    }, error => {
        setMapStatus(error.code === error.PERMISSION_DENIED
            ? "Location permission was blocked. Allow it in your browser, or click the map instead."
            : "Couldn't get your location. Click the map instead.", true);
    }, { enableHighAccuracy: true, timeout: 10000 });
});


providerRegistrationForm.addEventListener("reset", () => {
    clearTimeout(typingTimer);
    if (mapAbort) mapAbort.abort();
    if (providerMarker) { providerMarker.remove(); providerMarker = null; }
    providerCoords = null;
    if (providerMap) providerMap.setView([MAP_DEFAULT.lat, MAP_DEFAULT.lng], MAP_DEFAULT.zoom, { animate: false });
    setMapStatus("Click the map, drag the pin, or type an address above.");
    if (regSched) regSched.set(null);
});



const DOTS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>';
let openNotifMenu = null;

function renderNotifications() {
    if (!mockNotifications.length) {
        notificationListEl.innerHTML = '<p class="dash-sub notification-empty">You have no notifications.</p>';
        return;
    }

    notificationListEl.innerHTML = mockNotifications.map((notification, index) => {
        const menuOpen = openNotifMenu === index;
        const title = escapeHtml(notification.title);
        return `
                <article class="notification-item ${notification.unread ? "notification-unread" : ""} ${menuOpen ? "menu-open" : ""}"
                    role="button" tabindex="0" data-index="${index}"
                    aria-label="Open notification: ${title}">
                    <div class="notification-icon" aria-hidden="true">
                        <i data-lucide="${notification.icon}"></i>
                    </div>
                    <div class="notification-content">
                        <h3>${title}</h3>
                        <p>${escapeHtml(notification.message)}</p>
                    </div>
                    <div class="notification-side">
                        <time class="notification-time">${escapeHtml(notification.time)}</time>
                        <div class="notif-more-wrap">
                            <button type="button" class="notif-more" data-notif-more="${index}"
                                aria-label="More options for ${title}" aria-haspopup="menu" aria-expanded="${menuOpen}">${DOTS_ICON}</button>
                            ${menuOpen ? `
                            <div class="notif-menu" role="menu">
                                <button type="button" role="menuitem" data-notif-act="${notification.unread ? "read" : "unread"}" data-index="${index}">${notification.unread ? "Mark as read" : "Mark as unread"}</button>
                                <button type="button" role="menuitem" class="danger" data-notif-act="delete" data-index="${index}">Delete</button>
                            </div>` : ""}
                        </div>
                    </div>
                </article>`;
    }).join("");

    lucide.createIcons();


    const menu = notificationListEl.querySelector(".notif-menu");
    if (menu && menu.getBoundingClientRect().bottom > window.innerHeight - 8) menu.classList.add("up");
}

async function loadNotifications() {
    if (!API.signedIn) return;
    try {
        const out = await API.get("/notifications");
        const items = (out.items || []).map(n => ({
            id: n.id, title: n.title, message: n.message, icon: n.icon || "bell", unread: !!n.unread, time: timeAgo(n.createdAt)
        }));
        mockNotifications.splice(0, mockNotifications.length, ...items);
        if (notificationPage.classList.contains("active") && openNotifMenu === null) renderNotifications();
        syncBell();
    } catch (e) { }
}

function focusNotifMore(index) {
    const target = notificationListEl.querySelector(`[data-notif-more="${index}"]`);
    if (target) target.focus();
}

function closeNotifMenu(restoreFocus) {
    if (openNotifMenu === null) return;
    const index = openNotifMenu;
    openNotifMenu = null;
    renderNotifications();
    if (restoreFocus) focusNotifMore(index);
}

function openNotification(index) {
    const notification = mockNotifications[index];
    if (!notification) return;

    openNotifMenu = null;
    if (notification.unread && notification.id) API.patch("/notifications/" + notification.id, { unread: false }).catch(() => { });
    notification.unread = false;
    document.getElementById("notificationDetailTitle").textContent = notification.title;
    document.getElementById("notificationDetailTime").textContent = notification.time;
    document.getElementById("notificationDetailMessage").textContent = notification.message;

    showAppPage(notificationDetailPage);
}

notificationListEl.addEventListener("click", function (event) {

    const more = event.target.closest("[data-notif-more]");
    if (more) {
        event.stopPropagation();
        const index = Number(more.dataset.notifMore);
        openNotifMenu = openNotifMenu === index ? null : index;
        renderNotifications();
        const first = notificationListEl.querySelector(".notif-menu button");
        if (first) first.focus(); else focusNotifMore(index);
        return;
    }


    const act = event.target.closest("[data-notif-act]");
    if (act) {
        const index = Number(act.dataset.index);
        const target = mockNotifications[index];
        if (target && target.id) {
            if (act.dataset.notifAct === "delete") API.del("/notifications/" + target.id).catch(() => loadNotifications());
            else API.patch("/notifications/" + target.id, { unread: act.dataset.notifAct === "unread" }).catch(() => loadNotifications());
        }
        if (act.dataset.notifAct === "delete") mockNotifications.splice(index, 1);
        else if (target) target.unread = act.dataset.notifAct === "unread";

        openNotifMenu = null;
        renderNotifications();
        syncBell();
        focusNotifMore(Math.min(index, mockNotifications.length - 1));
        return;
    }

    if (event.target.closest(".notif-menu")) return;

    const item = event.target.closest(".notification-item");
    if (item) openNotification(Number(item.dataset.index));
});

notificationListEl.addEventListener("keydown", function (event) {
    if (openNotifMenu !== null) {
        if (event.key === "Escape") { event.preventDefault(); closeNotifMenu(true); return; }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            const items = Array.from(notificationListEl.querySelectorAll(".notif-menu button"));
            const at = items.indexOf(document.activeElement);
            if (at !== -1) {
                event.preventDefault();
                items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
            }
            return;
        }
    }

    if (event.key !== "Enter" && event.key !== " ") return;

    if (event.target.closest(".notification-side")) return;
    const item = event.target.closest(".notification-item");
    if (!item) return;

    event.preventDefault();
    openNotification(Number(item.dataset.index));
});


document.addEventListener("click", function (event) {
    if (openNotifMenu !== null && !event.target.closest(".notif-more-wrap")) closeNotifMenu(false);
});

document.getElementById("notificationDetailBack").addEventListener("click", function () {
    renderNotifications();
    showAppPage(notificationPage);
});




const mockHistory = [];

const toHistory = b => ({
    id: b.id, ref: b.ref, serviceId: b.serviceId, service: b.service, category: b.category,
    providerId: b.providerId, provider: b.provider, date: fmtDate(b.createdAt), status: b.status,
    location: b.location, when: b.when, destination: b.destination || null,
    rated: Number(b.rated) || 0, reviewed: !!b.reviewed, reported: !!b.reported, report: b.report || null,
    payment: b.payment ? { ...b.payment, subtotal: Number(b.payment.subtotal), fee: Number(b.payment.fee), total: Number(b.payment.total) } : null,
    track: b.status === "Ongoing" ? {} : null
});

async function loadHistory() {
    if (!API.signedIn) return;
    try {
        const out = await API.get("/bookings");
        mockHistory.splice(0, mockHistory.length, ...(out.items || []).map(toHistory));
        hiredIds.clear();
        mockHistory.forEach(h => { if (h.status === "Ongoing" && h.serviceId) hiredIds.add(h.serviceId); });   // finished jobs can be hired again
        if (historyPage.classList.contains("active")) renderHistory();
    } catch (e) { }
}

function renderHistory() {
    document.getElementById("historyList").innerHTML = mockHistory.map((item, i) => {
        const btn = (act, label) => `<button type="button" class="dash-button" data-act="${act}" data-i="${i}">${label}</button>`;
        // meta = facts (payment, your rating); btns = things to press. They sit in two groups so the row stays tidy.
        let meta = "", btns = "";
        if (item.status === "Pending") {
            meta = '<span class="service-meta">Waiting for payment.</span>';
            btns = btn("cancel", "Cancel booking");
        } else if (item.status === "Ongoing") {
            btns = (item.track ? btn("track", "Track provider") : "") + btn("finish", "Mark as finished") + btn("cancel", "Cancel booking");
        } else if (item.status === "Completed") {
            if (item.rated) meta = `<span class="rated-note"><span class="rated-label">Your rating</span>${starsStatic(item.rated)}</span>` + (item.reviewed ? '<span class="service-meta">Reviewed</span>' : "");
            btns = (item.rated ? (!item.reviewed && item.serviceId ? btn("write-review", "Write a review") : "") : btn("rate", "Rate"));
            if (item.reported) meta += '<span class="service-meta">Reported</span>'; else btns += btn("report", "Report");
        }
        if (item.payment) meta = `<span class="pay-chip" data-state="${item.payment.status}">${escapeHtml(paymentText(item.payment))}</span>` + meta;
        const actions = meta || btns ? `<div class="history-actions">${meta ? `<div class="history-meta">${meta}</div>` : ""}${btns ? `<div class="history-btns">${btns}</div>` : ""}</div>` : "";

        return `
                <article class="history-item">
                    <h3>${escapeHtml(item.service)}</h3>
                    <p>${providerLink(item.provider, item.providerId)}</p>
                    <time class="history-date">${escapeHtml(item.date)}</time>
                    <span class="history-status" data-status="${escapeHtml(item.status).toLowerCase()}">${escapeHtml(item.status === "Pending" ? "Awaiting payment" : item.status)}</span>
                    ${actions}
                </article>`;
    }).join("") || '<p class="dash-sub">Nothing here yet. When a provider accepts one of your requests, the job appears here.</p>';
    syncHistoryTabs();
}

/* Providers also see the jobs they did: a job moves here as soon as it is finished (or cancelled). */
let histTab = "hired", histJobsAt = 0;
function renderHistoryJobs() {
    const el = document.getElementById("historyJobs");
    const doing = providerJobs.filter(j => j.status === "Ongoing"), done = providerJobs.filter(j => j.status !== "Ongoing");
    const earned = j => j.status === "Completed" ? `${peso(Number(j.payment.subtotal) || 0)} earned` : "Cancelled, nothing earned";
    el.innerHTML = (doing.length ? `<p class="dash-sub">${doing.length} ${doing.length === 1 ? "job is" : "jobs are"} still ongoing. ${doing.length === 1 ? "It" : "They"} will appear here once finished.</p>` : "")
        + (done.map(job => `
                <article class="history-item">
                    <h3>${escapeHtml(job.service)}</h3>
                    <p>For ${escapeHtml(job.customer)} \u00b7 ${escapeHtml(job.location)}</p>
                    <time class="history-date">${escapeHtml(job.when)}</time>
                    <span class="history-status" data-status="${escapeHtml(job.status).toLowerCase()}">${escapeHtml(job.status)}</span>
                    <div class="history-actions"><span class="pay-chip" data-state="${escapeHtml(job.payment.status)}">${escapeHtml(earned(job))}</span></div>
                </article>`).join("") || '<p class="dash-sub">Jobs you finish appear here.</p>');
}
const REQ_LABEL = { pending: "Waiting for answer", approved: "Accepted", declined: "Declined", cancelled: "Cancelled", expired: "Expired" };
let myRequests = [], myRequestsAt = 0;
function renderHistoryRequests() {
    const money = r => `${r.qty} \u00d7 ${peso(r.unitPrice)} ${escapeHtml(r.unit)}`;
    document.getElementById("historyRequests").innerHTML = `
                <p class="dash-sub hist-note">Every service you hire starts as a request. The provider accepts or declines it. Nothing is booked or charged until they accept, and accepted requests move to Services I hired.</p>`
        + (myRequests.length ? myRequests.map(r => `
                <article class="history-item">
                    <h3>${escapeHtml(r.service)}</h3>
                    <p>${providerLink(r.provider, r.providerId)} \u00b7 ${escapeHtml(r.location)}</p>
                    <time class="history-date">${escapeHtml(r.when)}</time>
                    <span class="history-status" data-status="${escapeHtml(r.status)}">${escapeHtml(REQ_LABEL[r.status] || r.status)}</span>
                    <div class="history-actions">
                        <div class="history-meta">
                            <span class="service-meta">${money(r)} \u00b7 ${escapeHtml(METHOD_NAME[r.method] || r.method)}</span>
                            ${r.outsideSchedule ? '<span class="service-meta">Outside their usual schedule</span>' : ""}
                            ${r.status === "declined" && r.declineReason ? `<span class="service-meta">Reason: ${escapeHtml(r.declineReason)}</span>` : ""}
                            ${r.status === "approved" ? '<span class="service-meta">Accepted. See Services I hired.</span>' : ""}
                            ${r.status === "expired" ? `<span class="service-meta">The day passed before ${escapeHtml(r.provider)} answered.</span>` : ""}
                        </div>
                        ${r.status === "pending" ? `<div class="history-btns"><a href="#" class="text-link" data-req-cancel="${escapeHtml(r.id)}">Cancel request</a></div>` : ""}
                    </div>
                </article>`).join("") : '<p class="dash-sub">You have not sent any requests yet. Pick a service and choose Request to hire.</p>');
}
async function loadMyRequests() {
    const before = new Set(myRequests.filter(r => r.status === "approved").map(r => r.id));
    try { myRequests = (await API.get("/booking-requests")).items || []; } catch (e) { return; }
    renderHistoryRequests();
    // a request approved since the last look became a real booking: refresh the list of hired services
    if (myRequests.some(r => r.status === "approved" && !before.has(r.id)) && typeof loadHistory === "function") loadHistory();
}
function syncHistoryTabs() {
    const tabs = document.getElementById("historyTabs");
    tabs.querySelector('[data-hist-tab="jobs"]').hidden = !isProvider;
    if (!isProvider && histTab === "jobs") histTab = "hired";
    document.getElementById("historyList").hidden = histTab !== "hired";
    document.getElementById("historyRequests").hidden = histTab !== "requests";
    document.getElementById("historyJobs").hidden = histTab !== "jobs";
    tabs.querySelectorAll("[data-hist-tab]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.histTab === histTab)));
    if (histTab === "requests") {
        renderHistoryRequests();
        if (Date.now() - myRequestsAt > 4000) { myRequestsAt = Date.now(); loadMyRequests(); }
    }
    if (!isProvider) return;
    renderHistoryJobs();
    if (Date.now() - histJobsAt > 4000) { histJobsAt = Date.now(); loadProviderJobs().then(renderHistoryJobs); }
}
document.getElementById("historyRequests").addEventListener("click", async e => {
    const a = e.target.closest("[data-req-cancel]");
    if (!a) return;
    e.preventDefault();
    if (!(await ask("The provider will be told you cancelled.", { header: "Cancel this request?", confirmText: "Cancel request", cancelText: "Keep it" }))) return;
    try { await API.post(`/booking-requests/${a.dataset.reqCancel}/cancel`); myRequestsAt = 0; await loadMyRequests(); }
    catch (err) { showError(err.message); loadMyRequests(); }
});
document.getElementById("historyTabs").addEventListener("click", e => {
    const b = e.target.closest("[data-hist-tab]");
    if (b) { histTab = b.dataset.histTab; syncHistoryTabs(); }
});

document.getElementById("historyList").addEventListener("click", function (event) {
    const button = event.target.closest("button");
    if (!button) return;

    const item = mockHistory[button.dataset.i];
    const act = button.dataset.act;


    if (act === "rate" || act === "write-review") {
        return openRateModal(item, act === "rate" ? "stars" : "review", button);
    }
    if (act === "track") return openTracking(item);
    if (act === "report") return openReport(item, button);
    if (act === "finish") return finishBooking(item);
    if (act === "cancel") return cancelBooking(item);
    renderHistory();
});

function openHistory() {
    renderHistory();
    showAppPage(historyPage);
    loadHistory();
}
document.getElementById("historyButton").addEventListener("click", openHistory);

document.getElementById("historyBack").addEventListener("click", showMainPage);



const reportForm = document.getElementById("reportForm");
const reportDetails = document.getElementById("reportDetails");
const reportCount = document.getElementById("reportCount");
const reportConfirm = document.getElementById("reportConfirm");
const reportError = document.getElementById("reportError");
const reportDone = document.getElementById("reportDone");
const reportPicker = makeImagePicker(reportForm);
const REPORT_MIN_CHARS = 20;
let reportItem = null;
let reportOpener = null;

function showReportError(message, target) {
    reportError.hidden = true;
    showError(message, { focus: target });
}

function openReport(item, opener) {
    reportItem = item;
    reportOpener = opener || null;
    reportForm.reset();
    reportPicker.clear();
    reportCount.textContent = "0 / " + reportDetails.maxLength;
    reportError.hidden = true;
    reportForm.hidden = false;
    reportDone.hidden = true;
    document.getElementById("reportSub").textContent = `${item.service} with ${item.provider}, ${item.date}`;
    showAppPage(reportPage);
    reportForm.querySelector("input[name=reportReason]").focus({ preventScroll: true });
}

function closeReport() {
    reportPicker.clear();
    reportItem = null;
    renderHistory();
    showAppPage(historyPage);
    const opener = reportOpener;
    reportOpener = null;
    const again = opener && document.querySelector(`#historyList [data-i="${opener.dataset.i}"]`);
    if (again) again.focus();
}

reportDetails.addEventListener("input", function () {
    reportCount.textContent = reportDetails.value.length + " / " + reportDetails.maxLength;
    reportError.hidden = true;
});
reportForm.addEventListener("change", () => { reportError.hidden = true; });

reportForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const item = reportItem;
    if (!item) return;

    const reason = reportForm.querySelector("input[name=reportReason]:checked");
    const details = reportDetails.value.trim();

    if (!reason) return showReportError("Choose what went wrong.", reportForm.querySelector("input[name=reportReason]"));
    if (details.length < REPORT_MIN_CHARS) return showReportError(`Describe what happened in at least ${REPORT_MIN_CHARS} characters.`, reportDetails);
    if (!reportPicker.count()) return showReportError("Add at least one photo or screenshot as evidence.", reportForm.querySelector("[data-attach-btn]"));
    if (!reportConfirm.checked) return showReportError("Confirm that your report is true.", reportConfirm);

    const submit = reportForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {

        const form = new FormData();
        reportPicker.files().forEach(file => form.append("images", file));
        const up = await API.post("/uploads/evidence", form);
        await API.post(`/bookings/${item.id}/report`, { reason: reason.value, details, evidence: up.paths });
        item.reported = true;
        loadHistory();
        loadNotifications();
    } catch (e) {
        if (submit) submit.disabled = false;
        return showReportError(e.message);
    }
    if (submit) submit.disabled = false;

    document.getElementById("reportDoneText").textContent = `Thank you. We will review your report about ${item.provider} and let you know the outcome in your notifications.`;
    reportError.hidden = true;
    reportForm.hidden = true;
    reportDone.hidden = false;
    window.scrollTo(0, 0);
    document.getElementById("reportDoneTitle").focus();
});

document.getElementById("reportBack").addEventListener("click", closeReport);
document.getElementById("reportCancel").addEventListener("click", closeReport);
document.getElementById("reportDoneBack").addEventListener("click", closeReport);




function makeImagePicker(root) {
    const input = root.querySelector("input[type=file]");
    const list = root.querySelector(".attach-previews");
    const note = root.querySelector(".attach-note");
    const MAX_FILES = 4, MAX_MB = 5;
    let items = [];

    function render() {
        list.innerHTML = items.map((entry, i) => `
                    <li><img src="${entry.url}" alt="Attached image ${i + 1}"><button type="button" data-attach-remove="${i}" aria-label="Remove image ${i + 1}">&times;</button></li>`).join("");
        list.hidden = !items.length;
    }

    root.querySelector("[data-attach-btn]").addEventListener("click", () => input.click());

    input.addEventListener("change", function () {
        let message = "";
        Array.from(input.files).forEach(file => {
            if (!file.type.startsWith("image/")) message = "Only image files can be attached.";
            else if (file.size > MAX_MB * 1048576) message = `Each image must be under ${MAX_MB} MB.`;
            else if (items.length >= MAX_FILES) message = `You can attach up to ${MAX_FILES} images.`;
            else items.push({ url: URL.createObjectURL(file), file });
        });
        note.textContent = message;
        input.value = "";
        render();
    });

    list.addEventListener("click", function (event) {
        const remove = event.target.closest("[data-attach-remove]");
        if (!remove) return;
        const [gone] = items.splice(Number(remove.dataset.attachRemove), 1);
        URL.revokeObjectURL(gone.url);
        note.textContent = "";
        render();
    });

    return {
        count() { return items.length; },
        files() { return items.map(entry => entry.file); },

        take() { const urls = items.map(entry => entry.url); items = []; note.textContent = ""; render(); return urls; },
        clear() { items.forEach(entry => URL.revokeObjectURL(entry.url)); items = []; note.textContent = ""; render(); }
    };
}

const attachHtml = `<div class="attach">
                        <button type="button" class="dash-button attach-btn" data-attach-btn><i data-lucide="image-plus"></i> Attach images</button>
                        <input type="file" accept="image/*" multiple hidden aria-label="Choose images to attach">
                        <p class="service-meta attach-note" aria-live="polite"></p>
                        <ul class="attach-previews" hidden></ul>
                    </div>`;



async function submitReview(target, text, picker) {
    let images = [];
    const files = picker ? picker.files() : [];
    if (files.length) {
        const form = new FormData();
        files.forEach(file => form.append("images", file));
        images = (await API.post("/uploads/review", form)).urls;
    }
    const path = target.bookingId ? `/bookings/${target.bookingId}/review` : `/services/${target.serviceId}/reviews`;
    await API.post(path, { text, images });
    if (picker) picker.clear();
    loadHistory();
    loadNotifications();
}



const rateModal = document.getElementById("rateModal");
const rateStarsStep = document.getElementById("rateStarsStep");
const rateReviewForm = document.getElementById("rateReviewForm");
const rateStarsGroup = document.getElementById("rateStars");
const rateStarButtons = Array.from(rateStarsGroup.querySelectorAll("[data-rate-star]"));
const ratePicker = makeImagePicker(rateReviewForm);
let rateItem = null;
let rateOpener = null;
let rateAfter = null;
let rateBusy = false;

function paintRateStars(n) {
    rateStarButtons.forEach((star, k) => star.classList.toggle("on", k < n));
}

function showRateStep(step) {
    rateStarsStep.hidden = step !== "stars";
    rateReviewForm.hidden = step !== "review";
    if (step === "stars") {
        paintRateStars(0);
        rateStarButtons[0].focus();
    } else {
        document.getElementById("rateDone").innerHTML = `You rated ${escapeHtml(rateItem.service)} ${starsStatic(rateItem.rated)}`;
        document.getElementById("rateReviewText").focus();
    }
}

function openRateModal(item, stage, opener, after) {
    rateItem = item;
    rateOpener = opener || null;
    rateAfter = after || null;
    rateBusy = false;
    rateReviewForm.reset();
    ratePicker.clear();
    document.getElementById("rateSub").textContent = `${item.service} with ${item.provider}`;
    rateModal.classList.add("open");
    showRateStep(stage === "review" && item.rated ? "review" : "stars");
}

function closeRateModal() {
    if (!rateModal.classList.contains("open")) return;
    rateModal.classList.remove("open");
    ratePicker.clear();
    const opener = rateOpener;
    rateItem = null; rateOpener = null; rateAfter = null; rateBusy = false;
    renderHistory();
    const again = opener && (opener.dataset.i !== undefined
        ? document.querySelector(`#historyList [data-i="${opener.dataset.i}"]`)
        : opener.isConnected ? opener : null);
    if (again) again.focus();
}

rateStarButtons.forEach((star, k) => {
    star.addEventListener("mouseenter", () => { if (!rateBusy) paintRateStars(k + 1); });
    star.addEventListener("click", async function () {
        if (!rateItem || rateBusy) return;
        rateBusy = true;
        paintRateStars(k + 1);
        try {
            await API.post(`/bookings/${rateItem.id}/rating`, { stars: k + 1 });
            if (rateItem) rateItem.rated = k + 1;
        } catch (e) {
            toast(e.message);
            rateBusy = false;
            paintRateStars(0);
            return;
        }
        setTimeout(function () {
            if (!rateItem) return;
            rateBusy = false;
            if (rateAfter) { const done = rateAfter; closeRateModal(); done(); return; }
            if (rateItem.reviewed || !rateItem.serviceId) closeRateModal();
            else showRateStep("review");
        }, 450);
    });
});

rateStarsGroup.addEventListener("mouseleave", () => { if (!rateBusy) paintRateStars(0); });
rateStarsGroup.addEventListener("keydown", function (event) {
    const at = rateStarButtons.indexOf(document.activeElement);
    if (at === -1 || rateBusy) return;
    const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const to = (at + step + 5) % 5;
    rateStarButtons[to].focus();
    paintRateStars(to + 1);
});

rateModal.addEventListener("click", function (event) {
    if (event.target === rateModal || event.target.closest("[data-rate-close]")) closeRateModal();
});

rateModal.addEventListener("keydown", function (event) {
    if (event.key === "Escape") { event.stopPropagation(); closeRateModal(); return; }
    if (event.key !== "Tab") return;

    const focusable = Array.from(rateModal.querySelectorAll("button, textarea")).filter(el => !el.disabled && el.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
});

rateReviewForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const field = document.getElementById("rateReviewText");
    if (!rateItem || !field.value.trim()) { field.focus(); return; }
    const submit = rateReviewForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
        await submitReview({ bookingId: rateItem.id }, field.value.trim(), ratePicker);
        if (rateItem) rateItem.reviewed = true;
        closeRateModal();
    } catch (e) {
        toast(e.message);
    } finally {
        if (submit) submit.disabled = false;
    }
});



const serviceCategories = ["Home & Repair", "Technology", "Automotive", "Cleaning", "Beauty & Wellness",
    "Education", "Creative", "Construction", "Delivery & Moving", "Professional Services"];


const defaultProviderServices = [];
const cloneServices = () => defaultProviderServices.map(item => ({ ...item, skills: [...item.skills] }));

let providerServices = cloneServices();
let providerData = { salary: 0, rating: 0, reviews: 0, demand: [], demandTotals: { services: 0, requests: 0 } };
let providerDemandAll = null;
let isProvider = false;

// the promo banner is only for people who are not providers yet; call this whenever isProvider changes
const providerPromo = document.getElementById("providerPromo");
function syncProviderPromo() { providerPromo.hidden = isProvider; }
document.getElementById("providerPromoButton").addEventListener("click", () => {
    // logged out: ask them to log in first; logged in: same path as the header's old "Become a provider" button
    if (isLoggedIn()) providerButton.click(); else loginButton.click();
});
let providerName = "";
let editingServiceId = null;
let deletingServiceId = null;

const serviceEditor = document.getElementById("serviceEditor");
const serviceList = document.getElementById("serviceList");

document.getElementById("serviceCategory").innerHTML =
    '<option value="" selected disabled>Select category</option>' +
    serviceCategories.map(category => `<option>${escapeHtml(category)}</option>`).join("");

function renderRate() {
    const reviews = providerData.reviews, rating = Number(providerData.rating);

    document.getElementById("dashRate").textContent = reviews ? rating.toFixed(1) : "None";
    document.getElementById("dashRateSub").textContent = reviews
        ? `out of 5, from ${reviews} reviews`
        : "Ratings appear after your first review.";
}



// One row per requested service: name, number of requests, a bar relative to the most requested one, and details
function demandRow(item, max) {
    const count = Number(item.count) || 0;
    const count30 = Number(item.count30) || 0;
    const details = [item.category, item.avgBudget ? `avg budget ${peso(item.avgBudget)}` : "", count30 && count30 !== count ? `${count30} in the last 30 days` : ""].filter(Boolean).join(" \u00b7 ");
    const name = String(item.name || "");

    return `
                <div class="demand-item">
                    <div class="demand-row">
                        <span>${escapeHtml(name.charAt(0).toUpperCase() + name.slice(1))}</span>
                        <span>${count} ${count === 1 ? "request" : "requests"}</span>
                    </div>
                    <div class="demand-bar"><span style="width:${Math.round(count / (max || 1) * 100)}%"></span></div>
                    ${details ? `<p>${escapeHtml(details)}</p>` : ""}
                </div>`;
}

const demandSummary = (services, requests) => services
    ? `${services === 1 ? "service" : "services"} requested by customers, ${requests} ${requests === 1 ? "request" : "requests"} in total.`
    : "No customer requests yet.";

function renderDemand() {
    const ranked = providerData.demand || [];
    const max = ranked.length ? Number(ranked[0].count) || 1 : 1;
    const totals = providerData.demandTotals || {};
    const services = Number(totals.services) || 0, requests = Number(totals.requests) || 0;

    document.getElementById("dashDemandTotal").textContent = services;
    document.getElementById("dashDemandSub").textContent = demandSummary(services, requests);
    document.getElementById("dashDemand").innerHTML = ranked.map(item => demandRow(item, max)).join("");
}

// Every requested service has its own full-screen page
function renderDemandPage() {
    const list = document.getElementById("demandAllList"), sub = document.getElementById("demandPageSub");
    if (!providerDemandAll) {
        sub.textContent = "Every service customers have asked for, and how many times.";
        list.innerHTML = '<p class="dash-sub">Loading requests\u2026</p>';
        return;
    }
    const items = providerDemandAll.items || [], totals = providerDemandAll.totals || {};
    const max = items.reduce((m, item) => Math.max(m, Number(item.count) || 0), 1);
    const services = Number(totals.services) || items.length;
    const requests = Number(totals.requests) || items.reduce((sum, item) => sum + (Number(item.count) || 0), 0);

    sub.textContent = services ? `${services} ${demandSummary(services, requests)}` : "No customer requests yet.";
    list.innerHTML = items.length
        ? items.map(item => demandRow(item, max)).join("")
        : '<p class="dash-sub">No requests yet. Services customers ask for in the Request a service form appear here.</p>';
}

async function openDemandPage() {
    renderDemandPage();
    showAppPage(providerDemandPage);
    try {
        providerDemandAll = await API.get("/provider/demand/all");
        renderDemandPage();
    } catch (e) { toast(e.message); }
}

document.getElementById("dashDemandAll").addEventListener("click", openDemandPage);

function renderServices() {
    serviceList.innerHTML = providerServices.length ? providerServices.map(item => {
        const confirming = deletingServiceId === item.id;

        return `
                    <article class="service-item" data-open-service="${item.id}" tabindex="0" role="link" aria-label="View details and reviews for ${escapeHtml(item.name)}">
                        <div class="service-main">
                            <div class="service-head">
                                <h3>${escapeHtml(item.name)}</h3>
                                <span class="service-price-tag">\u20b1${Number(item.price).toLocaleString("en-PH")} <small>${escapeHtml(item.unit)}</small></span>
                            </div>
                            <p class="service-category">${escapeHtml(item.category)}${item.status === "removed" ? " · Removed by an administrator" : ""}</p>
                            <p class="service-desc">${escapeHtml(item.description)}</p>
                            ${item.skills.length ? `<ul class="skill-chips" aria-label="Skills">${item.skills.map(skill => `<li>${escapeHtml(skill)}</li>`).join("")}</ul>` : ""}
                            <dl class="service-stats">
                                <div><dt>Rating</dt><dd>${item.reviews ? `${item.rating.toFixed(1)} <small>(${item.reviews})</small>` : "None yet"}</dd></div>
                                <div><dt>Hired</dt><dd>${item.hired ? `${item.hired} ${item.hired === 1 ? "time" : "times"}` : "Not yet"}</dd></div>
                                <div><dt>Earned</dt><dd>\u20b1${item.earned.toLocaleString("en-PH")}</dd></div>
                            </dl>
                        </div>
                        <div class="service-actions">${confirming
                ? `<span>Delete this service?</span>
                               <button type="button" class="dash-button" data-confirm-delete="${item.id}">Yes, delete</button>
                               <button type="button" class="dash-button" data-cancel-delete>Keep</button>`
                : `<button type="button" class="dash-button" data-edit-service="${item.id}">Edit</button>
                               <button type="button" class="dash-button" data-delete-service="${item.id}">Delete</button>`}</div>
                    </article>`;
    }).join("") : '<p class="dash-sub">No services yet. Add your first service.</p>';
}




let recGroups = [], recNote = "", recBusy = false;

function renderRecs() {
    const el = document.getElementById("dashRecs");
    if (recBusy) { el.innerHTML = '<p class="dash-sub sl-loading" role="status"><ion-spinner name="dots" aria-hidden="true"></ion-spinner>Finding services that fit your skills\u2026</p>'; return; }
    const note = recNote ? `<p class="dash-sub">${escapeHtml(recNote)}</p>` : "";
    el.innerHTML = note + (recGroups.length ? recGroups.map(group => {
        return `<section class="rec-group"><h3>${escapeHtml(group.skill)}</h3>` + (group.items.length ? `<div class="rec-list">${group.items.map(r => `
                    <article class="rec-item">
                        <div class="rec-top"><h3>${escapeHtml(r.name)}</h3><span class="rec-match">${escapeHtml(r.category)}</span></div>
                        <p>${escapeHtml(r.description)}</p>
                        <p class="service-meta">${r.demand ? `${r.demand} customer requests this month.` : "No customer requests this month yet."}</p>
                        <div class="rec-actions"><button type="button" class="dash-button" data-rec-add="${escapeHtml(r.id)}">Add this service</button></div>
                    </article>`).join("")}</div>`
            : `<p class="dash-sub">No services match this skill yet. Try a more specific skill.</p>`) + `</section>`;
    }).join("") : `<p class="dash-sub">Add your skills above to see services that fit each one.</p>`);
}

document.getElementById("recForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const seen = new Set();
    const skills = document.getElementById("recSkills").value.split(/[,\n]/).map(s => s.trim()).filter(s => {
        const k = s.toLowerCase();
        if (!s || seen.has(k)) return false;
        seen.add(k); return true;
    }).slice(0, 8);

    const submit = this.querySelector('[type="submit"]');
    submit.disabled = true;
    recBusy = true; renderRecs();
    try {
        const out = await API.post("/provider/recommendations", { skills });
        recGroups = out.groups || [];
        recNote = out.note || "";
    } catch (e) {
        recGroups = []; recNote = e.message;
    }
    recBusy = false; renderRecs();
    submit.disabled = false;
});

document.getElementById("dashRecs").addEventListener("click", function (event) {
    const b = event.target.closest("button");
    if (!b || !b.dataset.recAdd) return;
    const r = recGroups.flatMap(g => g.items).find(item => item.id === b.dataset.recAdd);
    if (!r) return;

    openServicesPage();
    openServiceEditor();
    document.getElementById("serviceName").value = r.name;
    document.getElementById("serviceCategory").value = r.category;
    document.getElementById("servicePrice").value = "";
    document.getElementById("serviceUnit").value = r.unit;
    document.getElementById("serviceSkills").value = (r.skills || []).join(", ");
    document.getElementById("serviceDescription").value = r.description;
    serviceEditor.scrollIntoView({ behavior: "smooth", block: "center" });
    document.getElementById("servicePrice").focus({ preventScroll: true });
});

function renderDashboard() {
    document.getElementById("dashProvider").textContent =
        `Managing services as ${providerName || mockUserProfile.name}.`;
    document.getElementById("dashSalary").textContent = peso(providerData.salary);
    renderRate();
    renderDemand();
    renderRecs();
    renderServicesOverview();
    renderServices();
}

function renderServicesOverview() {
    const count = providerServices.length;
    const hires = providerServices.reduce((sum, item) => sum + item.hired, 0);
    const summary = count
        ? `${count} ${count === 1 ? "service" : "services"} listed, hired ${hires} ${hires === 1 ? "time" : "times"} in total.`
        : "You have not listed any services yet.";

    document.getElementById("servicesPageSub").textContent = summary;
}

function openServicesPage() {
    deletingServiceId = null;
    closeServiceEditor();
    renderServicesOverview();
    renderServices();
    showAppPage(providerServicesPage);
}

function openServiceEditor(id) {
    const service = providerServices.find(item => item.id === id);
    editingServiceId = service ? service.id : null;

    document.getElementById("serviceEditorTitle").textContent = service ? "Edit service" : "Add service";
    document.getElementById("serviceName").value = service ? service.name : "";
    document.getElementById("serviceCategory").value = service ? service.category : "";
    document.getElementById("servicePrice").value = service ? service.price : "";
    document.getElementById("serviceUnit").value = service ? service.unit : "";
    document.getElementById("serviceSkills").value = service ? service.skills.join(", ") : "";
    document.getElementById("serviceDescription").value = service ? service.description : "";

    serviceEditor.style.display = "block";
    document.getElementById("addServiceButton").hidden = true;
    document.getElementById("serviceName").focus();
}

function closeServiceEditor() {
    serviceEditor.style.display = "none";
    document.getElementById("addServiceButton").hidden = false;
    serviceEditor.reset();
    editingServiceId = null;
}


async function loadProviderDashboard() {
    try {
        const d = await API.get("/provider/dashboard");
        providerData = { salary: Number(d.salary) || 0, rating: Number(d.rating) || 0, reviews: Number(d.reviews) || 0, demand: d.demand || [], demandTotals: d.demandTotals || {} };
        if (d.provider && d.provider.fullName) providerName = d.provider.fullName;
        providerServices = (d.services || []).map(item => ({
            ...normService(item), description: item.description || "", hired: Number(item.hired) || 0, earned: Number(item.earned) || 0, status: item.status
        }));
        renderDashboard();
    } catch (e) { toast(e.message); }
}

function openDashboard() {
    deletingServiceId = null;
    closeServiceEditor();
    renderDashboard();
    showAppPage(providerDashboardPage);
    loadProviderDashboard();
    loadDashSchedule();
}

async function deleteProviderService(id) {
    try {
        await API.del(`/provider/services/${id}`);
        await loadProviderDashboard();
        loadCatalog();
    } catch (e) { toast(e.message); }
}




let providerJobs = [], sharing = null;

function stopSharing() {
    if (sharing) { navigator.geolocation.clearWatch(sharing.watchId); clearInterval(sharing.beat); }
    sharing = null;
}

function toggleShare(id) {
    if (sharing && sharing.id === id) { stopSharing(); return renderProviderJobs(); }
    stopSharing();
    if (!navigator.geolocation) return toast("This device cannot share its location.");
    const mine = { id, last: 0, watchId: 0, beat: 0, pos: null };
    const post = () => {
        if (!mine.pos || sharing !== mine) return;
        mine.last = Date.now();
        API.post(`/provider/bookings/${id}/location`, mine.pos)
            .catch(e => { if (e.status === 404 || e.status === 409) { stopSharing(); loadProviderJobs(); } });
    };
    const fix = pos => ({ lat: pos.coords.latitude, lng: pos.coords.longitude, speed: Math.max(0, (pos.coords.speed || 0) * 3.6) });
    mine.watchId = navigator.geolocation.watchPosition(pos => {
        mine.pos = fix(pos);
        if (Date.now() - mine.last >= 3000) post();
    }, err => {
        // Only a refused permission ends sharing. "Position unavailable" and time-outs come and go (weak GPS, a tunnel),
        // and the watch recovers on its own, so the share stays on.
        if (err.code === 1) { toast("Location access was denied. Allow it in your browser to share your location."); stopSharing(); renderProviderJobs(); }
        else if (!mine.warned) { mine.warned = true; toast("Your location is not available right now. Sharing continues when it is back."); }
    }, { enableHighAccuracy: true, maximumAge: 2000 });
    // A phone that stands still gets no new GPS event, so nothing would be sent and the customer would see
    // "Connection lost" after 15 s. After a few quiet seconds the last known position is sent again. (A still phone and a
    // lost signal look the same to the browser, so this keeps the status live in both cases.)
    mine.beat = setInterval(() => { if (Date.now() - mine.last >= 6000) post(); }, 3000);
    sharing = mine;
    renderProviderJobs();
}

function openProviderBookings() {
    renderProviderJobs();
    showAppPage(providerBookingsPage);
    loadProviderJobs();
    loadProviderRequests();
}

/* Reservation requests: a client asked for a day the provider is not available. The provider approves (which creates the
   booking) or declines (with an optional reason the client reads). */
let providerReqs = [];
const METHOD_NAME = { gcash: "GCash", maya: "Maya", card: "Card", cash: "Cash" };
async function loadProviderRequests() {
    try { providerReqs = (await API.get("/provider/booking-requests")).items || []; } catch (e) { providerReqs = []; }
    renderProviderRequests();
}
function renderProviderRequests() {
    const waiting = providerReqs.filter(r => r.status === "pending"), done = providerReqs.filter(r => r.status !== "pending").slice(0, 8);
    document.getElementById("reqBlock").hidden = !providerReqs.length;
    document.getElementById("reqTitle").textContent = waiting.length ? `Service requests (${waiting.length} waiting)` : "Service requests";
    document.getElementById("reqList").innerHTML = [...waiting, ...done].map(r => {
        const meta = `${escapeHtml(r.when)} \u00b7 ${escapeHtml(r.location)} \u00b7 ${r.qty} \u00d7 ${peso(r.unitPrice)} ${escapeHtml(r.unit)} \u00b7 ${escapeHtml(METHOD_NAME[r.method] || r.method)}`;
        if (r.status !== "pending") return `
                <li class="offered-row">
                    <div class="offered-main">
                        <span class="offered-name">${escapeHtml(r.service)} for ${escapeHtml(r.customer)}</span>
                        <span class="offered-meta">${meta} \u00b7 ${escapeHtml(REQ_LABEL[r.status] || r.status)}${r.status === "declined" && r.declineReason ? ` (${escapeHtml(r.declineReason)})` : ""}</span>
                    </div>
                </li>`;
        return `
                <li class="offered-row" data-req="${escapeHtml(r.id)}">
                    <div class="offered-main">
                        <span class="offered-name">${escapeHtml(r.service)} for ${escapeHtml(r.customer)}</span>
                        <span class="offered-meta">${meta}${r.outsideSchedule ? " \u00b7 Outside your schedule" : ""}</span>
                    </div>
                    <span class="service-actions">
                        <button type="button" class="provider-submit-button" data-req-approve>Accept</button>
                        <button type="button" class="dash-button" data-req-decline-open>Decline</button>
                        <button type="button" class="dash-button" data-req-chat="${escapeHtml(r.customerId)}" data-name="${escapeHtml(r.customer)}">Message</button>
                    </span>
                    <form class="req-decline" hidden>
                        <input type="text" maxlength="200" placeholder="Reason (optional), the client will read it" aria-label="Reason for declining">
                        <button type="submit" class="dash-button">Send decline</button>
                        <a href="#" class="text-link" data-req-decline-cancel>Cancel</a>
                    </form>
                </li>`;
    }).join("");
}
document.getElementById("reqList").addEventListener("click", async e => {
    const row = e.target.closest("[data-req]");
    if (e.target.closest("[data-req-chat]")) { const b = e.target.closest("[data-req-chat]"); showMainPage(); return openChat(b.dataset.reqChat, undefined, b.dataset.name); }
    if (!row) return;
    if (e.target.closest("[data-req-decline-open]")) { const f = row.querySelector(".req-decline"); f.hidden = false; return f.querySelector("input").focus(); }
    if (e.target.closest("[data-req-decline-cancel]")) { e.preventDefault(); return (row.querySelector(".req-decline").hidden = true); }
    const approve = e.target.closest("[data-req-approve]");
    if (!approve) return;
    approve.disabled = true; approve.textContent = "Accepting\u2026";
    try {
        await API.post(`/provider/booking-requests/${row.dataset.req}/approve`);
        toast("Accepted. The booking is in your list and the client was told.", "success");
        await Promise.all([loadProviderJobs(), loadProviderRequests()]);
    } catch (err) { showError(err.message); loadProviderRequests(); }
});
document.getElementById("reqList").addEventListener("submit", async e => {
    e.preventDefault();
    const row = e.target.closest("[data-req]");
    if (!row) return;
    const btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
        await API.post(`/provider/booking-requests/${row.dataset.req}/decline`, { reason: e.target.querySelector("input").value.trim() });
        await loadProviderRequests();
    } catch (err) { btn.disabled = false; showError(err.message); }
});


document.addEventListener("click", function (event) {
    const link = event.target.closest("[data-provider-nav]");
    if (!link || link.getAttribute("aria-current") === "page") return;
    const target = link.dataset.providerNav;
    if (target === "dashboard") openDashboard();
    else if (target === "bookings") openProviderBookings();
    else if (target === "services") openServicesPage();
    else if (target === "payments") openPaymentsPage();
    else if (target === "recs") openRecsPage();
});

// AI recommendations have their own full-screen page (they used to sit inside the dashboard)
function openRecsPage() { renderRecs(); showAppPage(providerRecsPage); }

async function loadProviderJobs() {
    try { providerJobs = (await API.get("/provider/bookings")).items || []; }
    catch (e) { return; }
    renderProviderJobs();
}

function renderProviderJobs() {
    const ongoing = providerJobs.filter(job => job.status === "Ongoing").length;
    document.getElementById("dashJobsSummary").textContent = providerJobs.length
        ? `${ongoing} ongoing, ${providerJobs.length} in total.` : "Accepted requests appear here.";
    document.getElementById("dashJobsList").innerHTML = providerJobs.length ? providerJobs.map(job => `
                <li class="offered-row">
                    <div class="offered-main">
                        <span class="offered-name">${escapeHtml(job.service)} for ${escapeHtml(job.customer)}</span>
                        <span class="offered-meta">${escapeHtml(job.ref)} \u00b7 ${escapeHtml(job.when)} \u00b7 ${escapeHtml(job.location)} \u00b7 ${escapeHtml(job.status)} \u00b7 ${peso(job.payment.total)}</span>
                    </div>
                    <span class="service-actions">
                        ${job.status === "Ongoing" ? `
                        <button type="button" class="dash-button" data-job-track="${escapeHtml(job.id)}">Live map</button>
                        <button type="button" class="dash-button" data-job-share="${escapeHtml(job.id)}">${sharing && sharing.id === job.id ? "Stop sharing location" : "Share my location"}</button>
                        <button type="button" class="dash-button" data-job-cancel="${escapeHtml(job.id)}">Cancel</button>` : ""}
                        <button type="button" class="dash-button" data-job-chat="${escapeHtml(job.customerId)}" data-name="${escapeHtml(job.customer)}">Message</button>
                        ${job.reportedClient ? '<span class="service-meta">Client reported</span>' : `<button type="button" class="dash-button" data-job-report="${escapeHtml(job.id)}">Report client</button>`}
                    </span>
                </li>`).join("") : '<li class="offered-row dash-sub">No accepted bookings yet. Requests you accept appear here.</li>';
}

document.getElementById("dashJobsList").addEventListener("click", async function (event) {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.jobReport) { const job = providerJobs.find(j => j.id === b.dataset.jobReport); return job && openClientReport(job, b); }
    if (b.dataset.jobTrack) { const job = providerJobs.find(j => j.id === b.dataset.jobTrack); return job && openTracking(job, "jobs"); }
    if (b.dataset.jobShare) return toggleShare(b.dataset.jobShare);
    if (b.dataset.jobChat) { showMainPage(); return openChat(b.dataset.jobChat, undefined, b.dataset.name); }
    if (b.dataset.jobCancel) {
        if (!(await ask("The customer is refunded.", { header: "Cancel this booking?", confirmText: "Cancel booking", cancelText: "Keep it" }))) return;
        if (sharing && sharing.id === b.dataset.jobCancel) stopSharing();
        try { await API.post(`/bookings/${b.dataset.jobCancel}/cancel`); } catch (e) { toast(e.message); }
        loadProviderJobs();
        loadNotifications();
    }
});

serviceEditor.addEventListener("submit", async function (event) {
    event.preventDefault();

    const data = {
        name: document.getElementById("serviceName").value.trim(),
        category: document.getElementById("serviceCategory").value,
        price: Number(document.getElementById("servicePrice").value),
        unit: document.getElementById("serviceUnit").value,
        description: document.getElementById("serviceDescription").value.trim(),
        skills: document.getElementById("serviceSkills").value.split(",").map(skill => skill.trim()).filter(Boolean)
    };

    const editId = editingServiceId;
    const submit = serviceEditor.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;
    try {
        if (editId) await API.put(`/provider/services/${editId}`, data);
        else {
            await API.post("/provider/services", data);
            loadNotifications();
        }
        closeServiceEditor();
        await loadProviderDashboard();
        loadCatalog();
    } catch (e) {
        toast(e.message);
    } finally {
        if (submit) submit.disabled = false;
    }
});

serviceList.addEventListener("click", function (event) {
    const button = event.target.closest("button");
    if (!button) {
        const card = event.target.closest("[data-open-service]");
        if (card) openServiceDetail(Number(card.dataset.openService), { own: true });
        return;
    }

    if (button.dataset.editService) {
        deletingServiceId = null;
        renderServices();
        openServiceEditor(Number(button.dataset.editService));
    } else if (button.dataset.deleteService) {
        deletingServiceId = Number(button.dataset.deleteService);
        renderServices();
    } else if (button.dataset.confirmDelete) {
        const id = Number(button.dataset.confirmDelete);
        deletingServiceId = null;
        if (editingServiceId === id) closeServiceEditor();
        deleteProviderService(id);
    } else if ("cancelDelete" in button.dataset) {
        deletingServiceId = null;
        renderServices();
    }
});

document.getElementById("addServiceButton").addEventListener("click", function () {
    deletingServiceId = null;
    renderServices();
    openServiceEditor(null);
});

document.getElementById("serviceEditorCancel").addEventListener("click", closeServiceEditor);


document.querySelectorAll("[data-back-to-dashboard]").forEach(button => {
    button.addEventListener("click", openDashboard);
});




mainPageTrigger.addEventListener("click", showMainPage);


loginButton.addEventListener("click", showLoginForm);
signupButton.addEventListener("click", showSignupForm);


document.querySelectorAll("[data-close-auth]").forEach(button => {
    button.addEventListener("click", closeAuthModal);
});
auths.addEventListener("click", function (event) {
    if (event.target === auths) closeAuthModal();
});
document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closeAuthModal();
});


document.querySelectorAll("[data-logo-home]").forEach(link => {
    link.addEventListener("click", function (event) {
        event.preventDefault();
        showLandingPage();
    });
});


function openProfilePage() {
    editingProfileKey = null;
    populateProfile();
    showAppPage(userProfilePage);
}

// desktop account dropdown (the avatar is hidden on mobile, where the full-screen menu is used instead)
(function () {
    const wrap = document.getElementById("profileMenuWrap");
    const dropdown = document.getElementById("profileDropdown");
    const providerLabel = document.getElementById("profileMenuProviderLabel");
    const actions = {
        profile: openProfilePage,
        settings: openProfilePage, // no separate settings page exists yet; repoint this when one does
        provider: () => providerButton.click(),
        logout: () => logoutButton.click()
    };
    function setOpen(open) {
        if (open) providerLabel.textContent = providerButton.textContent; // "Become a provider" / "Manage Services"
        dropdown.hidden = !open;
        userAvatar.setAttribute("aria-expanded", String(open));
    }
    userAvatar.addEventListener("click", () => setOpen(dropdown.hidden));
    dropdown.addEventListener("click", function (event) {
        const item = event.target.closest("[data-profile-menu]");
        if (!item) return;
        setOpen(false);
        actions[item.dataset.profileMenu]();
    });
    document.addEventListener("click", e => { if (!dropdown.hidden && !wrap.contains(e.target)) setOpen(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !dropdown.hidden) { setOpen(false); userAvatar.focus(); } });
    new MutationObserver(() => { if (loggedInHeader.style.display === "none") setOpen(false); })
        .observe(loggedInHeader, { attributes: true, attributeFilter: ["style"] });
})();


notificationButton.addEventListener("click", function () {
    openNotifMenu = null;
    renderNotifications();
    showAppPage(notificationPage);
});


cartButton.addEventListener("click", function () {
    renderCart();
    showAppPage(cartPage);
    loadCart().then(renderCart);
});


const LOADER_MS = 2000;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
// the old ring spinner is replaced by the SkillLink loader (centred overlay); the page itself stays blank behind it
function showLoader(text) {
    document.getElementById("loaderText").textContent = text;
    showAppPage(loaderPage);
    Loader.hold("page", text);
}


providerButton.addEventListener("click", async function () {
    if (isProvider) {
        openDashboard();
        return;
    }

    showLoader("Getting your details from your profile\u2026");
    const minimum = pause(LOADER_MS);
    let failure = null;

    if (profileComplete()) {

        try {
            const out = await API.post("/provider/register", {});
            isProvider = true;
            syncProviderPromo();
            providerName = out.provider.fullName;
            providerButton.textContent = "Manage Services";
        } catch (e) { failure = e; }
    }

    await minimum;
    if (!loaderPage.classList.contains("active")) return;

    if (isProvider) {
        openDashboard();
    } else {
        populateProviderForm();
        showAppPage(serviceProviderFormPage);
        if (failure) toast(failure.message);
    }
});


document.querySelectorAll("[data-back-to-main]").forEach(button => {
    button.addEventListener("click", showMainPage);
});


function applyProfile(p) {
    p = p || {};
    showLoggedInHeader(p.email || mockUserProfile.email);
    if (p.name) mockUserProfile.name = p.name;
    if (p.id) mockUserProfile.id = p.id;
    if ("pin" in p) mockUserProfile.pin = p.pin && Number.isFinite(Number(p.pin.lat)) && Number.isFinite(Number(p.pin.lng)) ? { lat: Number(p.pin.lat), lng: Number(p.pin.lng) } : null;   // answers that do not carry a pin leave it alone
    for (const key of ["age", "contact", "location", "bio"]) mockUserProfile[key] = p[key] ?? "";
    mockUserProfile.skills = Array.isArray(p.skills) ? p.skills : [];
    mockUserProfile.avatar = p.avatar || defaultUserProfile.avatar;
    populateProfile();
    populateProviderForm();
}


function applyMe(me, fallbackEmail) {
    const profile = { ...((me && me.profile) || {}) };
    if (!profile.email) profile.email = fallbackEmail;
    applyProfile(profile);
    isProvider = !!(me && me.isProvider);
    syncProviderPromo();
    providerName = isProvider && me.provider ? me.provider.fullName : "";
    providerButton.textContent = isProvider ? "Manage Services" : "Become a provider";
    loadAfterLogin();
}


let notifTimer = null;
function loadAfterLogin() {
    loadCart();
    loadNotifications();
    loadHistory();
    clearInterval(notifTimer);
    notifTimer = setInterval(loadNotifications, 15000);
}


function resetSessionState() {
    stopSharing();
    clearInterval(notifTimer);
    mockNotifications.length = 0; mockHistory.length = 0; cartIds.length = 0; hiredIds.clear();
    Object.keys(chats).forEach(k => { if (k !== AGENT) delete chats[k]; });
    chats[AGENT] = [{ ...WELCOME }];
    Object.keys(chatMeta).forEach(k => delete chatMeta[k]);
    Object.keys(chatLast).forEach(k => delete chatLast[k]);
    chatWith = AGENT; chatView = "list"; chatPanel.hidden = true;
    providerData = { salary: 0, rating: 0, reviews: 0, demand: [], demandTotals: { services: 0, requests: 0 } };
    providerDemandAll = null;
    providerJobs = []; recGroups = []; recNote = "";
    stopSharing(); stopTracking();
    syncBell(); syncCartBadge();
}


/* ---------- Google / Facebook sign-in ----------
   1. A button sends the browser to the auth provider (Supabase Auth) with redirect_to = this page.
   2. The provider sends it back with #access_token=...&refresh_token=... (or #error=...).
   3. finishOAuthRedirect() trades the refresh token for a normal session and loads /me, like boot() does. */
const OAUTH = {
    // Both come from the server (/api/config): Supabase's authorize address, and which providers are switched on there.
    authorizeUrl: "",
    enabled: null,
    providers: { google: "Google", facebook: "Facebook" },
    // Extra settings passed through to each provider. Google: always let the person pick the account instead of
    // silently reusing the last one. Facebook: ask again for the email permission if it was declined before.
    params: {
        google: { prompt: "select_account" },
        facebook: { scopes: "email,public_profile", auth_type: "rerequest" }
    }
};
const OAUTH_PENDING = "sl-oauth-pending";
const setOAuthBusy = busy => auths.querySelectorAll("[data-oauth]").forEach(b => { b.disabled = busy; });
// coming back with the browser's Back button must not leave the buttons disabled
window.addEventListener("pageshow", event => { if (event.persisted) setOAuthBusy(false); });

// Hide a button when Supabase says that provider is switched off, and the divider too when no button is left.
function syncOAuthButtons() {
    // A "coming soon" provider stays visible even though the server has it switched off, so people can see it and get the notice.
    const on = p => OAUTH_COMING_SOON.includes(p) || !OAUTH.enabled || OAUTH.enabled[p] !== false;
    auths.querySelectorAll("[data-oauth]").forEach(b => { b.hidden = !on(b.dataset.oauth); });
    auths.querySelectorAll(".oauth-row").forEach(row => {
        const any = Array.from(row.querySelectorAll("[data-oauth]")).some(b => !b.hidden);
        row.hidden = !any;
        const divider = row.previousElementSibling;
        if (divider && divider.classList.contains("oauth-divider")) divider.hidden = !any;
    });
}

// The "I started this sign-in" marker lives in sessionStorage AND localStorage: on phones the Facebook app can send
// the person back in a different tab or browser, where sessionStorage would be empty and a real sign-in would fail.
const pendingSave = value => {
    const text = JSON.stringify(value);
    try { sessionStorage.setItem(OAUTH_PENDING, text); } catch (e) { }
    try { localStorage.setItem(OAUTH_PENDING, text); } catch (e) { }
};
function pendingTake() {
    let found = null;
    for (const store of [sessionStorage, localStorage]) {
        try {
            const value = JSON.parse(store.getItem(OAUTH_PENDING));
            store.removeItem(OAUTH_PENDING);
            if (value && !found) found = value;
        } catch (e) { }
    }
    return found;
}

// Plain-language text for the errors Supabase sends back. The raw text goes to the console only.
function oauthProblemText(name, problem) {
    const p = String(problem || "");
    if (/access_denied|denied|cancel/i.test(p)) return name + " sign-in was cancelled.";
    if (/email/i.test(p) && /(getting|from|missing|provide|share|verif)/i.test(p))
        return name + " did not share an email address, and SkillLink needs one. Allow email access when " + name + " asks, or use another sign-in method.";
    if (/multiple accounts|already (been )?registered|already exists|already linked/i.test(p))
        return "An account with this email already exists. Log in the way you did before, or use the same sign-in method.";
    if (/provider is not enabled|unsupported provider|not enabled/i.test(p)) return name + " sign-in is not available right now.";
    if (/exchange|code|state|expired|invalid|timeout/i.test(p)) return name + " sign-in timed out or was interrupted. Please try again.";
    return name + " sign-in failed. Please try again, or use another sign-in method.";
}
// Sign-in problems are not password problems, so no "Forgot password?" link here.
const oauthError = (message) => showError(message, { title: "Sign-in problem" });

// Providers whose button is visible but whose sign-in is not built yet. Remove a name from this list to switch it on.
const OAUTH_COMING_SOON = ["facebook"];

async function startOAuth(provider) {
    const name = OAUTH.providers[provider];
    if (!name) return;
    if (OAUTH_COMING_SOON.includes(provider)) {      // stop here: no redirect, no pending marker, buttons stay usable
        showError(name + " sign-in is not yet implemented. It will be available after further notice. Please use Google or your email and password for now.", { title: "Coming soon" });
        return;
    }
    setOAuthBusy(true);
    try {
        if (!OAUTH.authorizeUrl) await loadConfig();           // the page may still be loading its settings
        if (!OAUTH.authorizeUrl) throw new Error("Cannot reach the server. Check your connection and try again.");
        if (OAUTH.enabled && OAUTH.enabled[provider] === false) throw new Error(name + " sign-in is not available right now.");
        // Remember that THIS browser started a sign-in, so a stranger's crafted link cannot log you into their account.
        pendingSave({ provider, t: Date.now() });
        const url = new URL(OAUTH.authorizeUrl);
        url.searchParams.set("provider", provider);
        url.searchParams.set("redirect_to", location.origin + "/");
        Object.entries(OAUTH.params[provider] || {}).forEach(([k, v]) => url.searchParams.set(k, v));
        location.assign(url.toString());
    } catch (e) {
        setOAuthBusy(false);
        oauthError(e.message);
    }
}

auths.addEventListener("click", function (event) {
    const btn = event.target.closest("[data-oauth]");
    if (btn && !btn.disabled) startOAuth(btn.dataset.oauth);
});

// Returns true when it handled a sign-in redirect (so boot() should not also restore an old session).
async function finishOAuthRedirect() {
    const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(location.search);
    const refreshToken = hash.get("refresh_token");
    const problem = hash.get("error_description") || query.get("error_description") || hash.get("error") || query.get("error");
    if (!refreshToken && !problem) return false;

    // tokens must never stay in the address bar or browser history
    history.replaceState(null, "", location.pathname);

    const pending = pendingTake();
    if (!pending || Date.now() - pending.t > 10 * 60 * 1000) {                // not a sign-in this browser started: ignore it
        if (refreshToken) oauthError("That sign-in could not be completed. Please start it again from this page.");
        return false;
    }

    const name = OAUTH.providers[pending.provider] || "Social";
    if (!refreshToken) {
        console.warn("Social sign-in failed:", problem);
        oauthError(oauthProblemText(name, problem));
        return false;
    }
    try {
        const out = await API.oauthSession(refreshToken);
        applyMe(out.me, out.user.email);
        showMainPage();
        return true;
    } catch (e) {
        await API.logout();                 // do not leave a half-signed-in session behind
        oauthError(e.message);
        return false;
    }
}


loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const submit = loginForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        const out = await API.login(
            document.getElementById("loginEmail").value,
            document.getElementById("loginPassword").value);
        if (out.admin) {            // administrator: open the dashboard, not the profile page
            loginForm.reset();
            if (location.hash === "#admin") window.dispatchEvent(new HashChangeEvent("hashchange"));
            else location.hash = "#admin";
            return;
        }
        applyMe(out.me, out.user.email);
        showMainPage();
    } catch (e) {
        authError(e.message);
    } finally {
        submit.disabled = false;
    }
});


signupForm.addEventListener("submit", async function (event) {
    event.preventDefault();

    if (document.getElementById("signupPassword").value !==
        document.getElementById("confirmPassword").value) {
        authError("Passwords do not match.");
        return;
    }

    const submit = signupForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        const out = await API.signup(
            document.getElementById("signupEmail").value,
            document.getElementById("signupPassword").value);
        applyMe(out.me, out.user.email);
        showMainPage();
    } catch (e) {
        authError(e.message);
    } finally {
        submit.disabled = false;
    }
});



/* ---------- Forgot / reset password ----------
   1. An auth error shows a "Forgot password?" hyperlink. It opens this form.
   2. The form asks the server to email a one-time link (the server never says whether the address has an account).
   3. The link brings the person back with #access_token=...&type=recovery; boot() opens the "new password" form. */
const forgotEmailEl = document.getElementById("forgotEmail"), forgotFields = document.getElementById("forgotFields");
const forgotDone = document.getElementById("forgotDone"), forgotSub = document.getElementById("forgotSub"), forgotSubmit = document.getElementById("forgotSubmit");
const FORGOT_SUB = forgotSub.textContent;
let recovery = null;                       // { token } from the emailed link, kept in memory only

function openForgot(email) {
    const typed = email !== undefined ? email : (document.getElementById("loginEmail").value || document.getElementById("signupEmail").value || "");
    forgotFields.hidden = false; forgotSubmit.hidden = false; forgotSubmit.disabled = false;
    forgotDone.hidden = true; forgotSub.textContent = FORGOT_SUB;
    openAuthModal("forgot");
    forgotEmailEl.value = String(typed).trim();
}
// Used for every sign-in / sign-up error (not the admin sign-in)
function authError(message) {
    showError(message, { action: { label: "Forgot password?", onClick: () => openForgot() } });
}
document.querySelectorAll("[data-auth-back]").forEach(a => a.addEventListener("click", e => { e.preventDefault(); openAuthModal("login"); }));

forgotForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const email = forgotEmailEl.value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return showError("Enter a valid email address.", { focus: forgotEmailEl });
    forgotSubmit.disabled = true;
    try {
        const out = await API.post("/auth/forgot-password", { email });
        forgotFields.hidden = true; forgotSubmit.hidden = true;
        forgotSub.textContent = "Check your email";
        forgotDone.textContent = out.message; forgotDone.hidden = false;
    } catch (e) {
        forgotSubmit.disabled = false;
        showError(e.message, { focus: forgotEmailEl });
    }
});

// Returns { token } for a good recovery link, { failed: true } for a dead one, or null when the address is not a reset link.
function readRecoveryLink() {
    const hash = new URLSearchParams(location.hash.replace(/^#/, "")), query = new URLSearchParams(location.search);
    if (hash.get("type") === "recovery" && hash.get("access_token")) {
        const token = hash.get("access_token");
        history.replaceState(null, "", location.pathname);               // the token must not stay in the address bar or history
        return { token };
    }
    const code = hash.get("error_code") || query.get("error_code") || "", why = hash.get("error_description") || query.get("error_description") || "";
    if (code === "otp_expired" || /email link/i.test(why)) { history.replaceState(null, "", location.pathname); return { failed: true }; }
    return null;
}
function openReset(token) {
    recovery = { token };
    resetForm.reset();
    openAuthModal("reset");
}
function deadResetLink() {
    showError("This reset link is invalid or has expired. Ask for a new one.", { title: "Link expired", action: { label: "Send a new link", onClick: () => openForgot() } });
}

resetForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const pw = document.getElementById("resetPassword").value, again = document.getElementById("resetConfirm").value;
    if (pw !== again) return showError("Passwords do not match.", { focus: document.getElementById("resetConfirm") });
    if (!recovery) return deadResetLink();
    const submit = document.getElementById("resetSubmit");
    submit.disabled = true;
    try {
        const out = await API.resetPassword(recovery.token, pw);
        recovery = null;
        applyMe(out.me, out.user.email);
        showMainPage();
        toast("Your password was changed and you are signed in.", "success");
    } catch (e) {
        if (e.code === "invalid_link") { recovery = null; deadResetLink(); }
        else showError(e.message, { focus: document.getElementById("resetPassword") });
    } finally { submit.disabled = false; }
});

/* ---------- Remove profile photo ---------- */
const profileImageRemove = document.getElementById("profileImageRemove");
function syncAvatarRemove() {
    profileImageRemove.hidden = !mockUserProfile.avatar || mockUserProfile.avatar === defaultUserProfile.avatar;
}
profileImageRemove.addEventListener("click", async function (event) {
    event.preventDefault();
    if (!(await ask("Your photo will be removed and the default picture is shown instead.", { header: "Remove your profile photo?", confirmText: "Remove photo" }))) return;
    try {
        const out = await API.del("/me/avatar");
        mockUserProfile.avatar = (out.profile && out.profile.avatar) || defaultUserProfile.avatar;
        profileImage.src = mockUserProfile.avatar;
        syncAvatarRemove();
    } catch (e) { showError(e.message); }
});

/* ---------- Availability picker ----------
   Three ways to say when you work: every week on chosen weekdays, only on specific dates, or one single day.
   createSchedulePicker(root) draws it into root and returns { get(), set(rule) }; get() throws a readable Error when
   the choice is incomplete. The rule is what the server stores:
   {mode:"weekly",days:[1..]} | {mode:"dates",dates:["YYYY-MM-DD"]} | {mode:"single",date:"YYYY-MM-DD"} */
const SCHED_DAYS = [1, 2, 3, 4, 5, 6, 0], SCHED_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const schedToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const schedFmt = date => new Date(date + "T00:00:00").toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

function createSchedulePicker(root) {
    const uid = "sp" + Math.random().toString(36).slice(2, 8), min = schedToday();
    const st = { mode: "weekly", days: new Set([1, 2, 3, 4, 5]), dates: [], single: "" };
    const MODES = [["weekly", "Every week", "Pick the days of the week you work."], ["dates", "Specific days", "Only on the dates you choose."], ["single", "One day only", "A single date."]];
    root.innerHTML = `
                <div class="sched">
                    <div class="sched-modes" role="radiogroup" aria-label="How often are you available?">
                        ${MODES.map(([v, t, d]) => `<label class="sched-mode"><input type="radio" class="sched-radio" name="${uid}" value="${v}"><span><b>${t}</b><small>${d}</small></span></label>`).join("")}
                    </div>
                    <div class="sched-panel" data-panel="weekly">
                        <p class="sched-hint">Tap the days you usually work, or use a shortcut.</p>
                        <div class="sched-presets" role="group" aria-label="Shortcuts"><button type="button" data-preset="1,2,3,4,5">Weekdays</button><button type="button" data-preset="0,6">Weekends</button><button type="button" data-preset="0,1,2,3,4,5,6">Every day</button></div>
                        <div class="sched-days" role="group" aria-label="Days of the week">${SCHED_DAYS.map(d => `<button type="button" data-day="${d}" aria-pressed="false">${SCHED_NAMES[d]}</button>`).join("")}</div>
                    </div>
                    <div class="sched-panel" data-panel="dates" hidden>
                        <div class="sched-field">
                            <label for="${uid}-d">Dates you are available</label>
                            <p class="sched-hint" id="${uid}-dh">Pick a date from the calendar, then tap Add date. Repeat for each day (up to 60).</p>
                            <div class="sched-add"><span class="sched-date"><span class="sched-ph" aria-hidden="true">Select a date</span><input id="${uid}-d" type="date" min="${min}" data-date-input aria-describedby="${uid}-dh"></span><button type="button" class="dash-button" data-add-date>Add date</button></div>
                        </div>
                        <ul class="sched-chips" aria-label="Dates you picked"></ul>
                    </div>
                    <div class="sched-panel" data-panel="single" hidden>
                        <div class="sched-field">
                            <label for="${uid}-s">The day you are available</label>
                            <p class="sched-hint" id="${uid}-sh">Tap the field and pick the one date you can work.</p>
                            <span class="sched-date"><span class="sched-ph" aria-hidden="true">Select a date</span><input id="${uid}-s" type="date" min="${min}" data-single aria-describedby="${uid}-sh"></span>
                        </div>
                    </div>
                    <p class="sched-sum" aria-live="polite"></p>
                </div>`;
    const $q = sel => root.querySelector(sel);

    function summary() {
        if (st.mode === "weekly") {
            const d = SCHED_DAYS.filter(x => st.days.has(x));
            return d.length ? "You are available every week on " + d.map(x => SCHED_NAMES[x]).join(", ") + "." : "Choose at least one day.";
        }
        if (st.mode === "dates") return st.dates.length ? `You are available on ${st.dates.length} chosen ${st.dates.length === 1 ? "date" : "dates"}.` : "Add at least one date.";
        return st.single ? "You are available only on " + schedFmt(st.single) + "." : "Pick the day you are available.";
    }
    function syncDates() { root.querySelectorAll(".sched-date").forEach(w => w.classList.toggle("filled", !!w.querySelector("input").value)); }
    root.addEventListener("input", e => { if (e.target.type === "date") syncDates(); });
    function paint() {
        root.querySelectorAll(`input[name="${uid}"]`).forEach(r => { r.checked = r.value === st.mode; });
        root.querySelectorAll("[data-panel]").forEach(el => { el.hidden = el.dataset.panel !== st.mode; });
        root.querySelectorAll("[data-day]").forEach(b => b.setAttribute("aria-pressed", String(st.days.has(Number(b.dataset.day)))));
        $q(".sched-chips").innerHTML = [...st.dates].sort().map(d => `<li>${escapeHtml(schedFmt(d))}<button type="button" data-del-date="${d}" aria-label="Remove ${escapeHtml(schedFmt(d))}">&times;</button></li>`).join("");
        $q("[data-single]").value = st.single;
        $q(".sched-sum").textContent = summary();
        syncDates();
    }
    function addDate() {
        const input = $q("[data-date-input]"), v = input.value;
        if (!v) return showError("Pick a date first.", { focus: input });
        if (v < min) return showError("Pick a date from today onward.", { focus: input });
        if (st.dates.length >= 60) return showError("You can pick up to 60 dates.");
        if (!st.dates.includes(v)) st.dates.push(v);
        input.value = "";
        paint();
    }
    root.addEventListener("change", e => {
        if (e.target.name === uid) { st.mode = e.target.value; paint(); }
        else if (e.target.matches("[data-single]")) { st.single = e.target.value; paint(); }
    });
    root.addEventListener("click", e => {
        const day = e.target.closest("[data-day]"), preset = e.target.closest("[data-preset]"), del = e.target.closest("[data-del-date]");
        if (day) { const d = Number(day.dataset.day); st.days.has(d) ? st.days.delete(d) : st.days.add(d); paint(); }
        else if (preset) { e.preventDefault(); st.days = new Set(preset.dataset.preset.split(",").map(Number)); paint(); }
        else if (del) { st.dates = st.dates.filter(d => d !== del.dataset.delDate); paint(); }
        else if (e.target.closest("[data-add-date]")) addDate();
    });
    root.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.matches("[data-date-input]")) { e.preventDefault(); addDate(); } });

    const api = {
        get() {
            if (st.mode === "weekly") {
                if (!st.days.size) throw new Error("Choose at least one day of the week you are available.");
                return { mode: "weekly", days: [...st.days].sort((a, b) => a - b) };
            }
            if (st.mode === "dates") {
                if (!st.dates.length) throw new Error("Add at least one date you are available.");
                return { mode: "dates", dates: [...st.dates].sort() };
            }
            if (!st.single || st.single < min) throw new Error("Pick the day you are available.");
            return { mode: "single", date: st.single };
        },
        set(rule) {
            const r = rule && ["weekly", "dates", "single"].includes(rule.mode) ? rule : { mode: "weekly", days: [1, 2, 3, 4, 5] };
            st.mode = r.mode;
            st.days = new Set(r.mode === "weekly" ? (r.days || []).map(Number) : [1, 2, 3, 4, 5]);
            st.dates = r.mode === "dates" ? (r.dates || []).filter(d => d >= min) : [];
            st.single = r.mode === "single" && r.date >= min ? r.date : "";
            paint();
        }
    };
    api.set(null);
    return api;
}

let regSched = null;
function ensureRegSched() {
    if (!regSched) regSched = createSchedulePicker(document.getElementById("regSchedule"));
    return regSched;
}

// Provider dashboard: change the schedule later (specific dates run out, plans change)
let dashSched = null;
async function loadDashSchedule() {
    try {
        const info = await API.get("/provider/schedule");
        if (!dashSched) dashSched = createSchedulePicker(document.getElementById("dashSchedule"));
        dashSched.set(info.schedule);
        document.getElementById("dashAvailNow").textContent = "Now: " + info.label + ". Requests for other days are flagged for you to decide.";
    } catch (e) { }
}
document.getElementById("dashAvailSave").addEventListener("click", async function () {
    if (!dashSched) return;
    let rule;
    try { rule = dashSched.get(); } catch (e) { return showError(e.message); }
    this.disabled = true;
    try {
        const out = await API.put("/provider/schedule", { schedule: rule });
        document.getElementById("dashAvailNow").textContent = "Now: " + out.label + ". Requests for other days are flagged for you to decide.";
        toast("Availability saved.", "success");
    } catch (e) { showError(e.message); }
    finally { this.disabled = false; }
});

profileImageButton.addEventListener("click", function () {
    profileImageInput.click();
});

profileImageInput.addEventListener("change", async function () {
    const file = this.files && this.files[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
        toast("Please select an image file.");
        this.value = "";
        return;
    }

    const form = new FormData();
    form.append("image", file);
    try {
        const out = await API.put("/me/avatar", form);
        mockUserProfile.avatar = out.profile.avatar || defaultUserProfile.avatar;
        profileImage.src = mockUserProfile.avatar;
        syncAvatarRemove();
    } catch (e) {
        toast(e.message);
    }
    this.value = "";
});


providerRegistrationForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const value = id => document.getElementById(id).value.trim();
    let schedule;
    try { schedule = ensureRegSched().get(); } catch (e) { return showError(e.message); }
    const body = {
        fullName: value("providerName"), contact: value("providerContact"), email: value("providerEmail"),
        schedule, address: value("providerAddress"),
        city: value("providerCity"), province: value("providerProvince"), about: value("providerAbout"),
        skills: parseSkills(value("providerSkills")),
        ...(providerCoords ? { lat: providerCoords.lat, lng: providerCoords.lng } : {})
    };
    // optional payment details: checked here first so a typo is fixed before anything is created
    const paymentMethods = {};
    try {
        for (const m of PAY_KINDS) { const d = readPayFields("reg", m, null); if (d) paymentMethods[m] = d; }
    } catch (e) { return showError(e.message); }
    if (Object.keys(paymentMethods).length) body.paymentMethods = paymentMethods;
    let payProblems = null;
    const submit = providerRegistrationForm.querySelector('[type="submit"]');
    if (submit) submit.disabled = true;

    showLoader("Setting up your provider profile\u2026");
    const minimum = pause(LOADER_MS);
    let failure = null;
    try {
        const out = await API.post("/provider/register", body);
        if (out.paymentErrors) payProblems = Object.entries(out.paymentErrors).map(([m, msg]) => `${PAY_LABEL[m][0]}: ${msg}`).join(" ");
        if (out.skillsError) payProblems = (payProblems ? payProblems + " " : "") + `Skills: ${out.skillsError} Add them from your profile.`;
        if (out.scheduleError) payProblems = (payProblems ? payProblems + " " : "") + `Availability: ${out.scheduleError} Set it again from your dashboard.`;
        isProvider = true;
        syncProviderPromo();
        providerName = out.provider.fullName;
        providerButton.textContent = "Manage Services";
        API.get("/me").then(me => applyProfile(me.profile)).catch(() => { });
    } catch (e) { failure = e; }

    await minimum;
    if (submit) submit.disabled = false;
    if (!loaderPage.classList.contains("active")) return;
    if (failure) {
        showAppPage(serviceProviderFormPage);
        toast(failure.message);
    } else {
        openDashboard();
        if (payProblems) showError("Your provider profile was created, but part of it was not saved. " + payProblems + " You can fix this from your profile or under Payment details.");
    }
});


logoutButton.addEventListener("click", function () {
    API.logout();
    loggedInHeader.style.display = "none";
    loggedOutHeader.style.display = "flex";

    showMainPage();

    loginForm.reset();
    signupForm.reset();
    providerRegistrationForm.reset();

    Object.assign(mockUserProfile, defaultUserProfile);
    resetSessionState();
    isProvider = false;
    syncProviderPromo();
    providerName = "";
    providerServices = cloneServices();
    providerButton.textContent = "Become a provider";
    editingProfileKey = null;
    profileImageInput.value = "";
    profileImage.src = mockUserProfile.avatar;
});

renderNotifications();
populateProfile();
populateProviderForm();


const isLoggedIn = () => loggedInHeader.style.display === "flex";



const serviceCatalog = [];

const servicesEl = document.querySelector(".services");
const searchInput = document.getElementById("searchInput");
const filterPanel = document.getElementById("filterPanel");
const categorySlider = document.querySelector(".category-horizontal-slider");
const hiredIds = new Set();
let activeCategory = "";


const normService = i => ({ ...i, id: Number(i.id), price: Number(i.price), rating: Number(i.rating) || 0, reviews: Number(i.reviews) || 0, skills: i.skills || [] });

async function loadCatalog() {
    if (!serviceCatalog.length) servicesEl.innerHTML = '<p class="dash-sub sl-loading" role="status"><ion-spinner name="dots" aria-hidden="true"></ion-spinner>Loading services\u2026</p>';
    servicesEl.setAttribute("aria-busy", "true");
    try {
        const out = await API.get("/services", { limit: 100 });
        const items = (out.items || []).map(normService);
        serviceCatalog.splice(0, serviceCatalog.length, ...items);
        renderCatalog();
    } catch (e) {
        servicesEl.innerHTML = `
                    <div class="no-results">
                        <p>${escapeHtml(e.message)}</p>
                        <p><a href="#" class="text-link" data-retry-catalog>Try again</a></p>
                    </div>`;
    } finally {
        servicesEl.removeAttribute("aria-busy");
    }
}

function renderCatalog() {
    if (near.active) return nearSchedule();
    const query = searchInput.value.trim();
    const maxPrice = Number(document.getElementById("fMaxPrice").value) || Infinity;
    const minRating = Number(document.getElementById("fRating").value) || 0;
    const unit = document.getElementById("fUnit").value;

    const list = serviceCatalog.filter(item =>
        (!activeCategory || item.category === activeCategory) &&
        (!query || [item.name, item.provider, item.category].join(" ").toLowerCase().includes(query.toLowerCase())) &&
        item.price <= maxPrice && item.rating >= minRating && (!unit || item.unit === unit));

    servicesEl.innerHTML = list.length ? list.map(item => serviceCardHtml(item)).join("") : `
                <div class="no-results">
                    <p>No services found${query ? ` for "${escapeHtml(query)}"` : " with these filters"}.</p>
                    <p>${query ? `Would you like to request "${escapeHtml(query)}"?` : "Would you like to request a service that isn't listed?"} <a href="#/request-service" class="text-link" data-request-service>Request this service</a></p>
                </div>`;
}


function serviceCardHtml(item, { provider = true, own = false } = {}) {
    return `
                <article class="service-item" data-id="${item.id}"${own ? " data-own" : ""} tabindex="0" role="link" aria-label="View details for ${escapeHtml(item.name)}">
                    <span class="rating-pill" title="${item.rating.toFixed(1)} rating">${item.rating.toFixed(1)}</span>
                    <div class="service-main">
                        <h3>${escapeHtml(item.name)}</h3>
                        <p class="service-meta">${escapeHtml(item.category)}${provider ? `, ${providerLink(item.provider, item.providerId)}` : ""}</p>
                        <p class="service-price"><strong>\u20b1${item.price.toLocaleString("en-PH")}</strong> ${item.unit}</p>
                        ${item.distanceKm != null ? `<p class="service-dist">${nearKm(item.distanceKm, item.approx)} away</p>` : ""}
                    </div>
                </article>`;
}


/* ---------- Near me ----------
   The map shows YOU and EVERY provider with a known location, anywhere in the world:
     - each provider is a location pin with the name next to it, and a button with the same name in the list on the right
       (under the map on a phone);
     - clicking a pin OR a name button zooms the map in on that provider, highlights both the pin and the button,
       and shows the provider's services (in the list and in a popup on the map);
     - "Show all providers" clears the choice and fits every pin on screen again. */
const NEAR_FOCUS_ZOOM = 15;      // neighbourhood level: public pins are rounded to about 1 km, so street level would suggest a precision they do not have
const NEAR_PIN = '<svg viewBox="0 0 24 32" aria-hidden="true" focusable="false">' +
    '<path d="M12 .8C5.8.8.8 5.7.8 11.8.8 20 12 31.2 12 31.2S23.2 20 23.2 11.8C23.2 5.7 18.2.8 12 .8z"/>' +
    '<circle cx="12" cy="11.8" r="4.2"/></svg>';
const near = {
    dirty: false, circle: null, active: false, origin: null, label: "", source: "device", data: null, timer: 0, seq: 0, map: null, layer: null,
    pins: new Map(), sel: null, retry: 0, retries: 0, allBounds: null, fitKey: "", focusSeq: 0,
    showMap: window.matchMedia("(min-width:1000px)").matches
};
const nearEl = {
    panel: document.getElementById("nearPanel"), btn: document.getElementById("nearButton"), sub: document.getElementById("nearSub"),
    radius: document.getElementById("nearRadius"), source: document.getElementById("nearSource"), mapBtn: document.getElementById("nearMapToggle"),
    body: document.getElementById("nearBody"), mapWrap: document.getElementById("nearMapWrap"), stage: document.getElementById("nearStage"),
    map: document.getElementById("nearMap"), people: document.getElementById("nearPeople"), peopleTitle: document.getElementById("nearPeopleTitle"),
    peopleList: document.getElementById("nearPeopleList"), note: document.getElementById("nearNote"),
    results: document.getElementById("nearResults"), legend: document.getElementById("nearLegend"), fitAll: document.getElementById("nearFitAll")
};

// Watches the map box from the start (not only once the map exists): when it becomes visible or changes size, the pending draw
// happens, or Leaflet re-measures. Leaflet itself only reacts to window resizes.
if (typeof ResizeObserver !== "undefined") {
    let nearFrame = 0;
    new ResizeObserver(() => {
        cancelAnimationFrame(nearFrame);
        nearFrame = requestAnimationFrame(() => {
            if (!nearEl.map.offsetWidth || !nearEl.map.offsetHeight) return;     // hidden: wait until it is visible again
            if (near.dirty) nearMapDraw(); else if (near.map) near.map.invalidateSize();
        });
    }).observe(nearEl.map);
}

const nearKm = (km, approx) => (approx ? "about " : "") + (km < 1 ? Math.round(km * 1000 / 50) * 50 + " m" : km < 100 ? km.toFixed(1) + " km" : Math.round(km).toLocaleString("en-US") + " km");
const nearAnywhere = km => Number(km) >= 20000;                       // the "Anywhere in the world" choice
const nearWithin = km => (nearAnywhere(km) ? "anywhere" : `within ${km} km`);

function currentPosition() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("unsupported"));
        navigator.geolocation.getCurrentPosition(
            pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }), reject,
            { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 });
    });
}

// Where "You" are. source "device": the device location, falling back to the profile address when it is off or denied.
// source "profile": the address saved on the profile (the pin saved with it when there is one, so an edit shows exactly where it was put).
async function nearOrigin(source = "device") {
    const place = (mockUserProfile.location || "").trim();
    const fromProfile = async () => {
        const pt = mockUserProfile.pin || (place ? await geocode(place) : null);
        return pt ? { lat: pt.lat, lng: pt.lng, label: "your profile address", source: "profile" } : null;
    };
    if (source === "profile") {
        const o = await fromProfile();
        if (o) return o;
        throw new Error(place ? "Your profile address could not be found on the map. Check its spelling on your profile page." : "Add your address to your profile to use it here.");
    }
    try { return { ...(await currentPosition()), label: "your location", source: "device" }; }
    catch (e) {
        const o = await fromProfile();
        if (o) return { ...o, fallback: true };
        throw new Error(place ? "Location access is off, and your profile address could not be found on the map." : "Allow location access, or add your address to your profile, to see services near you.");
    }
}

function nearUse(o) {
    near.origin = { lat: o.lat, lng: o.lng };
    near.label = o.label;
    near.source = o.source;
    nearEl.source.value = o.source;
}

function nearSync() {
    nearEl.panel.hidden = !near.active;
    servicesEl.style.display = near.active ? "none" : "";
    nearEl.btn.setAttribute("aria-pressed", String(near.active));
}

async function nearOn() {
    nearEl.btn.disabled = true;
    try {
        nearUse(await nearOrigin(nearEl.source.value));
        near.active = true;
        near.retries = 0;
        near.fitKey = "";
        near.sel = null;
    } catch (e) { toast(e.message); return; }
    finally { nearEl.btn.disabled = false; }
    nearSync();
    nearLoad();
}

function nearOff() {
    near.active = false;
    near.seq++;
    clearTimeout(near.timer);
    clearTimeout(near.retry);
    nearSync();
    renderCatalog();
}

// The person saved a new address on the profile page. The map starts from it (the choice in the selector says so) and every
// provider is asked for again, so a provider who moved appears at the new place and not at the old one.
async function nearProfileMoved() {
    if (!near.active) return;
    try { nearUse(await nearOrigin("profile")); near.fitKey = ""; near.sel = null; }
    catch (e) { toast(e.message); }
    near.retries = 0;
    nearLoad();
}

function nearSchedule() { clearTimeout(near.timer); near.timer = setTimeout(nearLoad, 250); }

async function nearLoad() {
    if (!near.active) return;
    const seq = ++near.seq;
    nearEl.sub.textContent = "Looking for services near you\u2026";
    try {
        const out = await API.get("/services/nearby", {
            lat: near.origin.lat, lng: near.origin.lng, radiusKm: nearEl.radius.value,
            q: searchInput.value.trim(), category: activeCategory,
            maxPrice: document.getElementById("fMaxPrice").value, minRating: document.getElementById("fRating").value, unit: document.getElementById("fUnit").value
        });
        if (seq !== near.seq || !near.active) return;
        near.data = out;
        nearRender();
    } catch (e) {
        if (seq !== near.seq) return;
        nearEl.sub.textContent = "";
        nearEl.results.innerHTML = `<div class="no-results"><p>${escapeHtml(e.message)}</p><p><a href="#" class="text-link" data-near-retry>Try again</a></p></div>`;
    }
}

function nearRender() {
    const d = near.data;
    if (!d) return;
    const q = searchInput.value.trim(), filtered = !!(q || activeCategory), within = nearWithin(d.radiusKm), anywhere = nearAnywhere(d.radiusKm);
    const what = escapeHtml(q ? `\u201c${q}\u201d` : activeCategory);
    const list = items => `<div class="near-list">${items.map(i => serviceCardHtml(normService(i))).join("")}</div>`;
    let html = "";
    if (filtered) {
        const out = d.nearestOutside;
        html += `<section class="near-group" aria-labelledby="nearMatchH"><h3 id="nearMatchH">Matching ${what}</h3>${d.matches.length ? list(d.matches)
            : `<p class="near-empty">Nothing matching ${what} ${within}.${out ? ` The closest is ${escapeHtml(out.name)} by ${escapeHtml(out.provider)}, ${nearKm(out.distanceKm)} away.` : ""} <a href="#/request-service" class="text-link" data-request-service>Request this service</a></p>`}</section>`;
    }
    html += `<section class="near-group" aria-labelledby="nearAvailH"><h3 id="nearAvailH">${filtered ? (anywhere ? "Also available" : "Also available near you") : (anywhere ? "Available from providers worldwide" : "Available near you")}</h3>${d.available.length ? list(d.available)
        : `<p class="near-empty">${anywhere ? `No ${filtered ? "other " : ""}services are listed yet.` : `No ${filtered ? "other " : ""}services ${within}. Try a wider distance, or choose Anywhere in the world.`}</p>`}</section>`;
    nearEl.results.innerHTML = html;

    const n = d.matches.length + d.available.length;
    nearEl.sub.textContent = `${n} service${n === 1 ? "" : "s"} ${anywhere ? "anywhere, nearest first, counting from" : within + " of"} ${near.label}.`
        + (d.unlocated ? ` ${d.unlocated} without a known location ${d.unlocated === 1 ? "is" : "are"} not shown.` : "");
    nearMapDraw();

    // A provider who typed an address (no map pin) is looked up in the background. Ask again a few times so they appear.
    clearTimeout(near.retry);
    if (d.providersUnlocated > 0 && near.retries < 6) {
        near.retries++;
        near.retry = setTimeout(() => { if (near.active) nearLoad(); }, 7000);
    } else if (!d.providersUnlocated) near.retries = 0;
}

const nearPinIcon = (p, active) => L.divIcon({
    className: "near-pin" + (p.inRange ? "" : " is-far") + (p.matched ? " is-match" : "") + (active ? " is-active" : ""),
    html: NEAR_PIN, iconSize: [28, 38], iconAnchor: [14, 38]
});
const nearLegendPin = cls => `<span class="near-pin lg-pin ${cls}">${NEAR_PIN}</span>`;

function nearMapDraw() {
    nearEl.mapWrap.hidden = !near.showMap;
    nearEl.body.classList.toggle("with-map", near.showMap);
    nearEl.mapBtn.setAttribute("aria-pressed", String(near.showMap));
    if (!near.showMap || !near.data) return;
    if (typeof L === "undefined") { nearEl.map.textContent = "The map could not load. The list shows the same services."; return; }
    // Another page (the profile page, for example) hides this one with display:none, and a hidden container measures 0 x 0.
    // Leaflet would remember that size and then load tiles for an empty view (blank when zoomed) and fit the bounds to nothing.
    // So nothing is drawn while hidden; the ResizeObserver above draws it as soon as the map is on screen again.
    if (!nearEl.map.offsetWidth || !nearEl.map.offsetHeight) { near.dirty = true; return; }
    near.dirty = false;
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#2E6B52";
    if (!near.map) {
        near.map = L.map(nearEl.map, { scrollWheelZoom: false, zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false });
        voyager().addTo(near.map);
        addMapFullscreen(near.map, { frame: nearEl.stage });      // the whole stage (map + provider list) goes full screen
        near.layer = L.layerGroup().addTo(near.map);
        near.map.on("zoomend", () => { nearCircleSync(); nearLabelsSync(); });
    }
    near.map.invalidateSize();
    near.layer.clearLayers();

    const d = near.data, here = [near.origin.lat, near.origin.lng], list = d.providers || [], anywhere = nearAnywhere(d.radiusKm);
    near.circle = anywhere ? null : L.circle(here, { radius: d.radiusKm * 1000, color: accent, weight: 1, fillOpacity: 0.04, interactive: false });
    if (near.circle) near.circle.addTo(near.layer);

    // YOU. A dot with a soft ring; on a desktop the ring grows when the mouse is over it, and the label shows.
    const you = L.marker(here, {
        icon: L.divIcon({ className: "near-you", html: '<span class="ring"></span><span class="dot"></span>', iconSize: [24, 24], iconAnchor: [12, 12] }),
        zIndexOffset: 1200, keyboard: true
    }).addTo(near.layer).bindTooltip("You \u00b7 " + near.label, { direction: "top", offset: [0, -12], className: "near-label near-you-tip" });
    // Leaflet only labels image markers, and it creates a marker's element once the map has a view, so the label is set when it is added
    you.on("add", () => you.getElement().setAttribute("aria-label", "You are here, using " + near.label));

    // EVERY provider with a known location gets a pin, inside the distance or not, with the name written next to it.
    // Providers whose rough area (about 1 km) is the same come back with identical coordinates, so each one is moved onto a small
    // ring around that spot: every name stays readable and clickable.
    const cells = new Map(), all = [here], pins = [];
    list.forEach(p => { const k = p.lat + "," + p.lng; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(p); });
    cells.forEach(people => people.forEach((p, i) => {
        let lat = p.lat, lng = p.lng;
        if (people.length > 1) {
            const a = 2 * Math.PI * i / people.length, r = 0.0012 + 0.0004 * Math.floor(people.length / 8);
            lat += r * Math.sin(a);
            lng += r * Math.cos(a) / Math.max(0.2, Math.cos(lat * Math.PI / 180));
        }
        pins.push({ p, ll: [lat, lng] });
    }));
    near.pins = new Map();
    pins.forEach(({ p, ll }) => {
        all.push(ll);
        const marker = L.marker(ll, { icon: nearPinIcon(p, false), keyboard: true, riseOnHover: true });
        marker.on("add", () => marker.getElement().setAttribute("aria-label", (p.name || "Provider") + (p.place ? ", " + p.place : "") + ". Show on the map and list their services."));
        marker.addTo(near.layer).bindTooltip(p.name || "Provider", { permanent: true, direction: "right", offset: [12, -20], className: "near-label" + (p.inRange ? "" : " is-far") });
        marker.on("tooltipopen", e => { const el = e.tooltip.getElement(); if (el) el.classList.toggle("is-active", near.sel === p.id); });
        marker.on("click", () => nearSelect(p.id));
        marker.on("mouseover", () => nearHot(p.id, true));
        marker.on("mouseout", () => nearHot(p.id, false));
        near.pins.set(p.id, { p, ll, marker });
    });
    if (near.sel && !near.pins.has(near.sel)) near.sel = null;       // that provider is gone (or has no location any more)
    else if (near.sel) nearMark(near.sel, true);

    near.allBounds = L.latLngBounds(all).pad(0.15);
    // Fit the view only when the place or the distance changed. Redrawing (for example the retries while providers are still being
    // located) must not throw the user's zoom (or their chosen provider) away.
    const fitKey = here.join(",") + "|" + d.radiusKm;
    if (near.fitKey !== fitKey) {
        near.fitKey = fitKey;
        if (anywhere) near.map.fitBounds(near.allBounds, { animate: false, maxZoom: 12 });
        else near.map.fitBounds(L.latLng(here).toBounds(d.radiusKm * 2000).pad(0.1), { animate: false, maxZoom: NEAR_FOCUS_ZOOM });   // the circle's own box (the circle cannot say it before the map has a view)
    }
    nearCircleSync();
    nearLabelsSync();
    nearPeopleRender();

    // The way back after zooming into one provider
    nearEl.fitAll.hidden = !list.length;
    nearEl.fitAll.textContent = `Show all providers (${list.length})`;
    const outside = list.filter(p => !p.inRange).length;
    nearEl.legend.innerHTML = `<li><i class="lg-you"></i>You</li>`
        + (d.wantsMatch ? `<li>${nearLegendPin("is-match")}Matches your search</li>` : "")
        + `<li>${nearLegendPin("")}Provider${anywhere ? "" : " " + nearWithin(d.radiusKm)}</li>`
        + (anywhere ? "" : `<li>${nearLegendPin("is-far")}Provider farther away</li>`)
        + `<li>${nearLegendPin("is-active")}Selected</li>`;
    const waiting = d.providersUnlocated || 0;
    nearEl.note.textContent = `${list.length} provider${list.length === 1 ? "" : "s"} on the map${anywhere ? "" : `, ${list.length - outside} ${nearWithin(d.radiusKm)}`}. `
        + (waiting ? `${waiting} more ${waiting === 1 ? "is" : "are"} still being located. ` : "")
        + "Pins show the provider\u2019s area, not their exact address.";
}

// Names are written beside the pins when the map is zoomed in (or there are only a few); when zoomed far out they would pile
// up, so only the chosen provider (and the one under the mouse) keeps its name there. The list on the right always has them all.
function nearLabelsSync() {
    if (near.map) nearEl.map.classList.toggle("labels-on", near.map.getZoom() >= 8 || near.pins.size <= 5);
}

// The distance circle is thousands of screen pixels wide once zoomed in, which some browsers fail to draw (the whole map looks
// empty). When it is that large it is far outside the view anyway, so it is taken off the map and put back when zooming out.
function nearCircleSync() {
    if (!near.map || !near.circle || !near.layer || !near.data) return;
    const metersPerPx = 40075016.686 * Math.cos(near.origin.lat * Math.PI / 180) / (256 * Math.pow(2, near.map.getZoom()));
    const tooBig = near.data.radiusKm * 1000 / metersPerPx > 6000;
    if (tooBig && near.layer.hasLayer(near.circle)) near.layer.removeLayer(near.circle);
    else if (!tooBig && !near.layer.hasLayer(near.circle)) near.circle.addTo(near.layer);
}

// The services of one provider: every one is a button that opens the service page, with its price.
function nearServiceButtons(p, box) {
    (p.services || []).forEach(sv => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "near-pop-btn";
        b.textContent = sv.name;
        b.addEventListener("click", () => openServiceDetail(Number(sv.id)));
        box.appendChild(b);
        if (sv.price != null && sv.price !== "") {
            const price = document.createElement("small");
            price.textContent = "\u20b1" + Number(sv.price).toLocaleString("en-PH") + (sv.unit ? " " + sv.unit : "");
            box.appendChild(price);
        }
    });
    if (!(p.services || []).length) { const none = document.createElement("small"); none.textContent = "No services listed."; box.appendChild(none); }
}

// The popup of one provider on the map: name, rating, distance and EVERY service they offer.
function nearPopup(p) {
    const box = document.createElement("div");
    box.className = "near-pop";
    const head = document.createElement("p");
    head.className = "near-pop-head";
    const name = document.createElement("strong");
    name.textContent = p.name || "Provider";
    const meta = document.createElement("span");
    meta.textContent = [p.place, (p.rating ? "\u2605 " + p.rating.toFixed(1) : ""), nearKm(p.distanceKm, p.approx) + " away"].filter(Boolean).join(" \u00b7 ");
    head.append(name, meta);
    box.appendChild(head);
    nearServiceButtons(p, box);
    return box;
}

// The name buttons on the right. Sorted: inside the distance first, nearest first.
function nearPeopleRender() {
    const items = [...near.pins.values()].map(r => r.p).sort((a, b) => (Number(b.inRange) - Number(a.inRange)) || (a.distanceKm - b.distanceKm));
    nearEl.peopleTitle.textContent = items.length ? `${items.length} provider${items.length === 1 ? "" : "s"} on the map` : "No providers on the map yet";
    nearEl.peopleList.textContent = "";
    items.forEach(p => {
        const li = document.createElement("li");
        li.dataset.pid = p.id;
        const b = document.createElement("button");
        b.type = "button"; b.className = "near-person" + (p.inRange ? "" : " is-far");
        b.dataset.pid = p.id;
        b.setAttribute("aria-pressed", "false");
        b.innerHTML = `<span class="near-pin lg-pin${p.inRange ? "" : " is-far"}">${NEAR_PIN}</span><span class="nm"></span><span class="mt"></span>`;
        b.querySelector(".nm").textContent = (p.name || "Provider") + (mockUserProfile.id && p.id === mockUserProfile.id ? " (you)" : "");
        b.querySelector(".mt").textContent = [p.place, nearKm(p.distanceKm, p.approx) + " away"].filter(Boolean).join(" \u00b7 ");
        li.appendChild(b);
        nearEl.peopleList.appendChild(li);
    });
    nearPeopleSync(false);
}

// Highlights the chosen name button and shows that provider's services right under it; hides them on every other one.
function nearPeopleSync(scroll) {
    nearEl.peopleList.querySelectorAll("li").forEach(li => {
        const on = li.dataset.pid === near.sel, b = li.firstElementChild;
        b.setAttribute("aria-pressed", String(on));
        b.classList.toggle("is-active", on);
        const old = li.querySelector(".near-person-services");
        if (old) old.remove();
        if (!on || !near.pins.has(near.sel)) return;
        const box = document.createElement("div");
        box.className = "near-person-services";
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", "Services by " + (near.pins.get(near.sel).p.name || "this provider"));
        nearServiceButtons(near.pins.get(near.sel).p, box);
        li.appendChild(box);
        if (scroll) {          // scroll the list itself (not the page) so the chosen name is in view
            const pane = nearEl.people, top = li.offsetTop - pane.clientHeight / 2 + b.offsetHeight / 2;
            pane.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? "auto" : "smooth" });
        }
    });
}

// Pin look: normal or chosen. The pin is raised above its neighbours while chosen, and its name stays visible.
function nearMark(id, on) {
    const rec = id && near.pins.get(id);
    if (!rec) return;
    rec.marker.setIcon(nearPinIcon(rec.p, on));
    rec.marker.setZIndexOffset(on ? 1500 : 0);
    const tip = rec.marker.getTooltip(), el = tip && tip.getElement();
    if (el) el.classList.toggle("is-active", on);
}

// Mouse over a pin lights its name button, and the other way round (desktop).
function nearHot(id, on) {
    const rec = near.pins.get(id);
    if (!rec) return;
    const btn = nearEl.peopleList.querySelector(`.near-person[data-pid="${id}"]`);
    if (btn) btn.classList.toggle("is-hot", on);
    const icon = rec.marker.getElement(), tip = rec.marker.getTooltip(), el = tip && tip.getElement();
    if (icon) icon.classList.toggle("is-hot", on);
    if (el) el.classList.toggle("is-hot", on);
}

function nearReveal() {      // a phone: the person tapped a name below the map, so make sure the map is on screen
    const r = nearEl.map.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) nearEl.map.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
}

function nearClearSel() {
    nearMark(near.sel, false);
    near.sel = null;
    near.focusSeq++;
    if (near.map) near.map.closePopup();
    nearPeopleSync(false);
}

// Choose a provider (from a pin or from its name button): zoom in on the place, highlight pin and button, show their services.
// The popup opens after the move ends so it is not cut off mid-flight.
function nearSelect(id, { fromList = false } = {}) {
    const map = near.map, rec = near.pins.get(id);
    if (!map || !rec) return;
    if (fromList && near.sel === id) return nearClearSel();         // a second click on the same name lets go of it
    nearMark(near.sel, false);
    near.sel = id;
    nearMark(id, true);
    nearPeopleSync(true);
    const seq = ++near.focusSeq;
    const open = () => {
        if (seq !== near.focusSeq || near.sel !== id) return;
        L.popup({ maxHeight: 220, autoPanPadding: [16, 16], offset: [0, -34] }).setLatLng(rec.ll).setContent(nearPopup(rec.p)).openOn(map);
    };
    const zoom = Math.max(map.getZoom(), NEAR_FOCUS_ZOOM);
    nearReveal();
    if (map.getZoom() === zoom && map.getCenter().distanceTo(rec.ll) < 2) return open();
    map.once("moveend", open);
    if (reduceMotion) map.setView(rec.ll, zoom, { animate: false }); else map.flyTo(rec.ll, zoom, { duration: 0.9 });
}

nearEl.btn.addEventListener("click", () => near.active ? nearOff() : nearOn());
document.getElementById("nearOff").addEventListener("click", nearOff);
nearEl.radius.addEventListener("change", () => { near.sel = null; nearLoad(); });
nearEl.source.addEventListener("change", async () => {
    if (!near.active) return;                                        // nothing is shown yet: the choice is used when Near me is switched on
    const want = nearEl.source.value, was = near.source;
    nearEl.source.disabled = true;
    try {
        const o = await nearOrigin(want);
        if (o.fallback && want === "device") toast("Location access is off, so your profile address is used instead.", "info");
        nearUse(o);
        near.fitKey = ""; near.sel = null; near.retries = 0;
        nearLoad();
    } catch (e) { toast(e.message); nearEl.source.value = was; }
    finally { nearEl.source.disabled = false; }
});
nearEl.mapBtn.addEventListener("click", () => { near.showMap = !near.showMap; nearMapDraw(); });
nearEl.fitAll.addEventListener("click", () => {
    nearClearSel();
    if (near.map && near.allBounds) near.map.fitBounds(near.allBounds, { animate: false, maxZoom: 16 });
});
nearEl.peopleList.addEventListener("click", e => {
    const b = e.target.closest(".near-person");
    if (b) nearSelect(b.dataset.pid, { fromList: true });
});
nearEl.peopleList.addEventListener("mouseover", e => { const b = e.target.closest(".near-person"); if (b) nearHot(b.dataset.pid, true); });
nearEl.peopleList.addEventListener("mouseout", e => { const b = e.target.closest(".near-person"); if (b) nearHot(b.dataset.pid, false); });
nearEl.results.addEventListener("click", function (event) {
    if (event.target.closest("[data-near-retry]")) { event.preventDefault(); return nearLoad(); }
    if (event.target.closest("[data-request-service]")) { event.preventDefault(); return requestMissingService(); }
    if (event.target.closest("[data-provider-profile]")) return;
    const card = event.target.closest("[data-id]");
    if (card) openServiceDetail(Number(card.dataset.id));
});
nearEl.results.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && event.target.matches("[data-id]")) openServiceDetail(Number(event.target.dataset.id));
});


function requestMissingService() {
    footerReturn = "main";
    openFooterPage("request");
    const query = searchInput.value.trim();
    if (query) document.getElementById("reqName").value = query;
    if (activeCategory) document.getElementById("reqCategory").value = activeCategory;
}

servicesEl.addEventListener("click", function (event) {
    if (event.target.closest("[data-retry-catalog]")) {
        event.preventDefault();
        return loadCatalog();
    }
    if (event.target.closest("[data-request-service]")) {
        event.preventDefault();
        return requestMissingService();
    }

    if (event.target.closest("[data-provider-profile]")) return;

    const card = event.target.closest("[data-id]");
    if (card) openServiceDetail(Number(card.dataset.id));
});

servicesEl.addEventListener("keydown", function (event) {
    if (event.key === "Enter" && event.target.matches("[data-id]")) openServiceDetail(Number(event.target.dataset.id));
});

function hireService(service) {
    if (!isLoggedIn()) return showLoginForm();
    openCheckout(service);
}

function askProvider(service) {
    openChat(service.providerId, `Hi ${service.provider}, I have a question about ${service.name}.`, service.provider);
}



const cartIds = [];
const cartBadge = document.getElementById("cartBadge");
const cartContent = document.getElementById("cartContent");

async function loadCart() {
    if (!API.signedIn) return;
    try { applyCart(await API.get("/cart")); } catch (e) { }
}


function applyCart(out) {
    const items = (out && out.items) || [];
    items.forEach(i => { if (!serviceCatalog.some(s => s.id === Number(i.id))) serviceCatalog.push(normService(i)); });
    cartIds.splice(0, cartIds.length, ...items.map(i => Number(i.id)));
    syncCartBadge();
    return out;
}

function syncCartBadge() {
    cartBadge.textContent = cartIds.length;
    cartBadge.hidden = !cartIds.length;
    cartButton.setAttribute("aria-label", cartIds.length ? `Cart, ${cartIds.length} item${cartIds.length > 1 ? "s" : ""}` : "Cart");
}

function renderCart() {
    const services = cartIds.map(id => serviceCatalog.find(item => item.id === id)).filter(Boolean);

    cartContent.innerHTML = services.length ? `<ul class="cart-list">${services.map(service => `
                <li class="cart-item">
                    <div class="cart-item-main">
                        <h3>${escapeHtml(service.name)}</h3>
                        <p class="service-meta">${providerLink(service.provider, service.providerId)}, ${escapeHtml(service.category)}</p>
                        <p class="cart-price">\u20b1${Number(service.price).toLocaleString("en-PH")} ${escapeHtml(service.unit)}</p>
                    </div>
                    <div class="cart-item-actions">
                        <button type="button" class="dash-button" data-cart-view="${service.id}">Details</button>
                        <button type="button" class="dash-button" data-cart-remove="${service.id}">Remove</button>
                        <button type="button" class="provider-submit-button" data-cart-hire="${service.id}">Request</button>
                    </div>
                </li>`).join("")}</ul>` : `
                <div class="empty-cart-message">
                    <i data-lucide="shopping-cart"></i>
                    <h2>Cart is empty</h2>
                    <p>Add a service from the directory to see it here.</p>
                    <button type="button" class="provider-submit-button" data-cart-browse>Browse services</button>
                </div>`;
    lucide.createIcons();
}

cartContent.addEventListener("click", function (event) {
    const button = event.target.closest("button");
    if (!button) return;
    const data = button.dataset;

    if ("cartBrowse" in data) return showMainPage();
    if (data.cartView) return openServiceDetail(Number(data.cartView), { from: "cart" });
    if (data.cartHire) {
        const service = serviceCatalog.find(item => item.id === Number(data.cartHire));
        return service && hireService(service);
    }
    if (data.cartRemove) {
        API.del("/cart/" + Number(data.cartRemove)).then(applyCart).then(renderCart).catch(e => toast(e.message));
    }
});



let detailId = null, detailOwn = false, detailSvc = null, replyingTo = null;
let reviewMenuOpen = null, editingReview = null;     // which of MY reviews has its menu open / is being edited
let detailFrom = null;      // where Back should go: "cart", or null for the default (the directory)



async function openServiceDetail(id, opts = {}) {
    const own = !!opts.own;
    let svc;
    if (opts.cached && detailSvc && detailId === id) svc = detailSvc;           // menu / edit toggles: no need to ask the server again
    else {
        try { svc = await API.get(own ? `/provider/services/${id}/reviews` : `/services/${id}`); }
        catch (e) { toast(e.message); return; }
        if (!own && svc.isOwn) return openServiceDetail(id, { ...opts, own: true });
        svc = { ...normService(svc), reviewList: svc.reviewList || [], pendingReviews: svc.pendingReviews || [] };
    }
    // Remember where the user came from. A fresh open resets it; internal refreshes
    // (review posted, back from checkout) pass keepFrom so the origin survives.
    if ("from" in opts) detailFrom = opts.from;
    else if (!opts.keepFrom) detailFrom = null;
    detailId = id;
    detailOwn = own;
    detailSvc = svc;
    if (!opts.keep) { replyingTo = null; reviewMenuOpen = null; editingReview = null; }

    const rows = [
        ["Provider", { html: own ? `${providerLink(svc.provider, svc.providerId)} (you)` : providerLink(svc.provider, svc.providerId) }],
        ["Price", `\u20b1${Number(svc.price).toLocaleString("en-PH")} ${svc.unit}`],
        ["Rating", svc.reviews ? `${svc.rating.toFixed(1)} from ${svc.reviews} reviews` : "No ratings yet"],
        ["Description", svc.description || "No description"],
        ["Skills", svc.skills.length ? svc.skills.join(", ") : "None listed"],
        ["Availability", svc.availability || "Not set"],
        ["Location", svc.location || "Not set"]
    ];
    const hired = !own && !!svc.hired;
    // One prompt for EVERY finished hire that has not been rated and reviewed yet.
    const starButtons = (n, attr) => [1, 2, 3, 4, 5].map(k => `<button type="button" class="${k <= n ? "on" : ""}" ${attr}="${k}" aria-label="${k} star${k > 1 ? "s" : ""}" aria-pressed="${k <= n}"><svg viewBox="0 0 24 24" stroke-linejoin="round" aria-hidden="true"><polygon points="12,2 15.09,8.26 22,9.27 17,14.14 18.18,21.02 12,17.77 5.82,21.02 7,14.14 2,9.27 8.91,8.26" /></svg></button>`).join("");
    const prompts = own || !isLoggedIn() ? [] : (svc.pendingReviews || []);
    const reviewPrompts = prompts.map(pr => {
        const when = pr.completedAt ? ` on ${escapeHtml(fmtDate(pr.completedAt))}` : "";
        const rated = Number(pr.rated) || 0;
        return `
                <form class="review-prompt" data-review-prompt="${escapeHtml(pr.bookingId)}" data-stars="${rated}" novalidate>
                    <p class="review-prompt-note">You availed this service${when} (ref ${escapeHtml(pr.ref)}) but haven\u2019t ${rated ? "reviewed" : "rated and reviewed"} it yet.</p>
                    ${rated ? `<p class="service-meta rate-line">Your rating ${starsStatic(rated)}</p>`
                : ""}
                    <div class="review-prompt-row">
                        <input type="text" class="review-prompt-input" maxlength="2000" autocomplete="off" placeholder="Write your review" aria-label="Your review">
                        <div class="review-prompt-actions">
                            ${rated ? "" : `<button type="button" class="dash-button" data-prompt-rate="${escapeHtml(pr.bookingId)}">Rate</button>`}
                            <button class="provider-submit-button" type="submit">${rated ? "Post review" : "Post rating and review"}</button>
                        </div>
                    </div>
                </form>`;
    }).join("");
    const reviewForm = (own ? "" : opts.posted ? '<p role="status" class="review-posted">Thanks! Your review was posted.</p>' : "")
        + (own || !isLoggedIn() ? (own ? "" : '<p class="dash-sub">Log in to rate and review services you have used.</p>') : reviewPrompts);

    const reviewItems = svc.reviewList.map(r => {
        const reply = r.reply && r.reply.text;
        const replyHtml = reply
            ? `<div class="review-reply"><span class="service-meta">Reply from ${escapeHtml(svc.provider)}</span><p>${escapeHtml(reply)}</p></div>`
            : !own ? ""
                : replyingTo === String(r.id)
                    ? `<span class="inline-form"><input id="replyText" type="text" maxlength="1000" placeholder="Write a reply" aria-label="Reply"><button type="button" class="dash-button" data-reply-send="${r.id}">Send</button><button type="button" class="dash-button" data-reply-cancel>Cancel</button></span>`
                    : `<div><button type="button" class="dash-button" data-reply="${r.id}">Reply</button></div>`;
        const images = r.images || [];
        const reportable = isLoggedIn() && !own && !r.mine && r.comment && r.comment !== REMOVED_REVIEW;
        const reportHtml = reportable ? `<div class="review-report"><button type="button" class="link-button" data-review-report="${r.id}">Report review</button></div>` : "";
        const mineHere = !own && !!r.mine && r.comment !== REMOVED_REVIEW;
        const menuOpen = reviewMenuOpen === String(r.id);
        const menuHtml = mineHere ? `
                    <div class="review-more-wrap">
                        <button type="button" class="review-more" data-review-more="${r.id}" aria-label="More options for your review" aria-haspopup="menu" aria-expanded="${menuOpen}">${DOTS_ICON}</button>
                        ${menuOpen ? `<div class="review-menu" role="menu">
                            <button type="button" role="menuitem" data-review-act="edit" data-id="${r.id}">Edit</button>
                            <button type="button" role="menuitem" class="danger" data-review-act="delete" data-id="${r.id}">Delete</button>
                        </div>` : ""}
                    </div>` : "";
        if (mineHere && editingReview === String(r.id)) {
            return `
                    <article class="review is-editing">
                        <form class="review-edit" data-review-edit="${r.id}" data-stars="${r.stars}" novalidate>
                            <p class="review-prompt-note">Edit your review</p>
                            <div class="rate-stars prompt-stars" role="group" aria-label="Your rating">${starButtons(r.stars, "data-prompt-star")}</div>
                            <div class="review-prompt-row">
                                <input type="text" class="review-prompt-input" maxlength="2000" autocomplete="off" value="${escapeHtml(r.comment || "")}" aria-label="Your review">
                                <button class="provider-submit-button" type="submit">Save</button>
                                <button class="link-button" type="button" data-review-edit-cancel>Cancel</button>
                            </div>
                        </form>
                    </article>`;
        }
        return `
                    <article class="review">
                        <div class="review-head"><h3>${escapeHtml(r.name)}</h3>${starsStatic(r.stars)}${menuHtml}</div>
                        <p>${escapeHtml(r.comment || "")}</p>
                        ${images.length ? `<div class="review-images">${images.map((url, n) => `<a href="${escapeHtml(url)}" target="_blank" rel="noopener"><img src="${escapeHtml(url)}" alt="Photo ${n + 1} attached by ${escapeHtml(r.name)}"></a>`).join("")}</div>` : ""}
                        <p class="service-meta">${escapeHtml(fmtDate(r.date))}</p>
                        ${replyHtml}
                        ${reportHtml}
                    </article>`;
    }).join("");

    document.getElementById("detailName").textContent = svc.name;
    document.getElementById("detailMeta").innerHTML = own
        ? `${escapeHtml(svc.category)}, your service`
        : `${escapeHtml(svc.category)}, offered by ${providerLink(svc.provider, svc.providerId)}`;
    document.getElementById("detailBody").innerHTML = `
                <div class="profile-details">${rows.map(([label, value]) => `
                    <div class="profile-row">
                        <span class="profile-label">${label}</span>
                        <div class="profile-value">${typeof value === "object" ? value.html : escapeHtml(value)}</div>
                    </div>`).join("")}
                </div>
                ${own ? "" : `<div class="service-actions">
                    <button type="button" class="dash-button" data-detail-hire ${hired ? "disabled" : ""}>${hired ? "Hired, job in progress" : "Request to hire"}</button>
                    <button type="button" class="dash-button" data-detail-cart><i data-lucide="shopping-cart"></i>${svc.inCart || cartIds.includes(id) ? "In cart, view cart" : "Add to cart"}</button>
                    <button type="button" class="dash-button" data-detail-ask>Ask ${escapeHtml(svc.provider)} about this service</button>
                    <span class="sr-only" id="cartNote" aria-live="polite"></span>
                </div>`}
                <div class="dash-block" id="reviewSection">
                    <h2>Reviews</h2>
                    <p class="dash-sub">${svc.reviews ? `${svc.rating.toFixed(1)} out of 5, from ${svc.reviews} reviews` : "No reviews yet."}</p>
                </div>
                ${reviewForm}
                <div class="review-list">${reviewItems}</div>`;
    if (svc.inCart && !cartIds.includes(id)) cartIds.push(id), syncCartBadge();
    showAppPage(serviceDetailPage);
    lucide.createIcons();

    if (opts.keep) window.scrollTo(0, opts.keep);
    if (opts.scroll) document.getElementById("reviewSection").scrollIntoView();
    const focusField = document.getElementById("replyText") || document.querySelector("#detailBody .review-edit input") || document.querySelector("#detailBody .review-prompt-input");
    if (focusField && (opts.scroll || replyingTo || editingReview)) focusField.focus({ preventScroll: true });
}

document.getElementById("detailBack").addEventListener("click", () => {
    const from = detailFrom;
    detailFrom = null;
    if (detailOwn) return openServicesPage();
    if (from === "cart") { renderCart(); return showAppPage(cartPage); }
    showMainPage();
});

document.getElementById("detailBody").addEventListener("click", async function (event) {
    const button = event.target.closest("button");
    if (!button || !detailOwn) return;
    const data = button.dataset;

    if (data.reply !== undefined) replyingTo = data.reply;
    else if (data.replyCancel !== undefined) replyingTo = null;
    else if (data.replySend !== undefined) {
        const text = document.getElementById("replyText");
        if (!text.value.trim()) { text.focus(); return; }
        try { await API.post(`/provider/reviews/${data.replySend}/reply`, { text: text.value.trim() }); }
        catch (e) { toast(e.message); return; }
        replyingTo = null;
    } else return;

    openServiceDetail(detailId, { own: true, keep: window.scrollY, keepFrom: true });
});

document.getElementById("serviceList").addEventListener("keydown", function (event) {
    if (event.key === "Enter" && event.target.matches("[data-open-service]")) {
        openServiceDetail(Number(event.target.dataset.openService), { own: true });
    }
});


/* ---------- report an abusive review ---------- */
const REMOVED_REVIEW = "This review was removed by SkillLink for breaking the community rules.";
const REVIEW_REASONS = ["Abusive or offensive language", "Harassment or threats", "Hate speech or discrimination",
    "Spam or fake review", "Shares personal information", "Not about this service", "Other"];

/* ---------- review prompt / edit / delete (customer's own reviews) ---------- */
const refreshDetail = (extra = {}) => openServiceDetail(detailId, { keepFrom: true, keep: window.scrollY, ...extra });
const paintPromptStars = (form, n) => form.querySelectorAll("[data-prompt-star]").forEach(b => {
    const on = Number(b.dataset.promptStar) <= n; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on));
});

document.getElementById("detailBody").addEventListener("click", async function (event) {
    if (detailOwn) return;
    const rateBtn = event.target.closest("[data-prompt-rate]");
    if (rateBtn) {
        const pr = (detailSvc.pendingReviews || []).find(p => String(p.bookingId) === rateBtn.dataset.promptRate);
        if (!pr) return;
        const booking = { id: pr.bookingId, service: detailSvc.name, provider: detailSvc.provider, serviceId: detailId, rated: Number(pr.rated) || 0, reviewed: false };
        return openRateModal(booking, "stars", rateBtn, () => {
            loadHistory();
            refreshDetail().then(() => {
                const field = document.querySelector("#detailBody .review-prompt-input");
                if (field) field.focus({ preventScroll: true });
            });
        });
    }
    const star = event.target.closest("[data-prompt-star]");
    if (star) {
        const form = star.closest("form"); form.dataset.stars = star.dataset.promptStar; paintPromptStars(form, Number(star.dataset.promptStar));
        return;
    }
    const more = event.target.closest("[data-review-more]");
    if (more) {
        reviewMenuOpen = reviewMenuOpen === more.dataset.reviewMore ? null : more.dataset.reviewMore;
        await openServiceDetail(detailId, { cached: true, keep: window.scrollY, keepFrom: true });
        const m = document.querySelector("#detailBody .review-menu button"); if (m) m.focus();
        return;
    }
    const act = event.target.closest("[data-review-act]");
    if (act) {
        const id = act.dataset.id; reviewMenuOpen = null;
        if (act.dataset.reviewAct === "edit") { editingReview = id; return openServiceDetail(detailId, { cached: true, keep: window.scrollY, keepFrom: true }); }
        if (!(await ask("Your rating and review will be removed. You can write a new one afterwards.", { header: "Delete your review?", confirmText: "Delete", cancelText: "Keep it" }))) {
            return openServiceDetail(detailId, { cached: true, keep: window.scrollY, keepFrom: true });
        }
        try { await API.del(`/reviews/${id}`); } catch (e) { showError(e.message); return; }
        loadHistory(); loadNotifications();
        toast("Your review was deleted.", "success");
        return refreshDetail();
    }
    if (event.target.closest("[data-review-edit-cancel]")) { editingReview = null; return openServiceDetail(detailId, { cached: true, keep: window.scrollY, keepFrom: true }); }
    const rep = event.target.closest("[data-review-report]");
    if (rep) {
        const r = (detailSvc.reviewList || []).find(x => String(x.id) === rep.dataset.reviewReport);
        if (r) openReviewReport(r);
    }
});
// clicking anywhere else closes an open review menu
document.addEventListener("click", function (event) {
    if (reviewMenuOpen === null || event.target.closest(".review-more-wrap") || !serviceDetailPage.classList.contains("active")) return;
    reviewMenuOpen = null; openServiceDetail(detailId, { cached: true, keep: window.scrollY, keepFrom: true });
});
document.getElementById("detailBody").addEventListener("keydown", function (event) {
    if (event.key === "Escape" && reviewMenuOpen !== null) { const id = reviewMenuOpen; reviewMenuOpen = null; openServiceDetail(detailId, { cached: true, keep: window.scrollY, keepFrom: true }).then(() => { const b = document.querySelector(`[data-review-more="${id}"]`); if (b) b.focus(); }); }
});

document.getElementById("detailBody").addEventListener("submit", async function (event) {
    const prompt = event.target.closest("form[data-review-prompt]"), edit = event.target.closest("form[data-review-edit]");
    const form = prompt || edit;
    if (!form) return;
    event.preventDefault();
    const input = form.querySelector("input.review-prompt-input"), text = input.value.trim(), stars = Number(form.dataset.stars) || 0;
    if (!stars) return showError("Tap Rate to choose your stars first.", { focus: form.querySelector("[data-prompt-star], [data-prompt-rate]") });
    if (!text) return showError("Write your review before posting it.", { focus: input });
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        if (prompt) await API.post(`/bookings/${form.dataset.reviewPrompt}/rate-and-review`, { stars, text });
        else await API.patch(`/reviews/${form.dataset.reviewEdit}`, { stars, text });
    } catch (e) { submit.disabled = false; return showError(e.message, { focus: input }); }
    editingReview = null;
    loadHistory(); loadNotifications();
    refreshDetail({ posted: !!prompt });
});

/* ---------- report an abusive review: its own full-screen page ---------- */
const reviewReportForm = document.getElementById("reviewReportForm"), reviewReportNote = document.getElementById("reviewReportNote");
let reviewReportTarget = null, reviewReportScroll = 0;

function openReviewReport(review) {
    reviewReportTarget = review; reviewReportScroll = window.scrollY;
    reviewReportForm.reset();
    document.getElementById("reviewReportReasons").innerHTML = REVIEW_REASONS.map(r => `<label class="report-reason"><input type="radio" name="reviewReportReason" value="${escapeHtml(r)}"> ${escapeHtml(r)}</label>`).join("");
    document.getElementById("reviewReportQuote").textContent = `\u201c${review.comment}\u201d \u2014 ${review.name}`;
    document.getElementById("reviewReportSub").textContent = `Review of ${detailSvc ? detailSvc.name : "this service"} by ${review.name}`;
    document.getElementById("reviewReportCount").textContent = "0 / " + reviewReportNote.maxLength;
    reviewReportForm.hidden = false; document.getElementById("reviewReportDone").hidden = true;
    showAppPage(reviewReportPage);
    reviewReportForm.querySelector("input[type=radio]").focus({ preventScroll: true });
}
function closeReviewReport() {
    reviewReportTarget = null;
    openServiceDetail(detailId, { keepFrom: true, keep: reviewReportScroll || undefined });
}
reviewReportNote.addEventListener("input", () => { document.getElementById("reviewReportCount").textContent = reviewReportNote.value.length + " / " + reviewReportNote.maxLength; });
reviewReportForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const r = reviewReportTarget; if (!r) return;
    const reason = reviewReportForm.querySelector("input[type=radio]:checked");
    if (!reason) return showError("Choose why this review should be removed.", { focus: reviewReportForm.querySelector("input[type=radio]") });
    const submit = reviewReportForm.querySelector('[type="submit"]');
    submit.disabled = true;
    let msg = "Thank you. We will review this report and let you know the outcome in your notifications.";
    try { await API.post(`/reviews/${r.id}/report`, { reason: reason.value, details: reviewReportNote.value.trim() }); loadNotifications(); }
    catch (e) { if (e.status !== 409) { submit.disabled = false; return showError(e.message); } msg = e.message; }
    submit.disabled = false;
    document.getElementById("reviewReportDoneText").textContent = msg;
    reviewReportForm.hidden = true; document.getElementById("reviewReportDone").hidden = false;
    window.scrollTo(0, 0); document.getElementById("reviewReportDoneTitle").focus();
});
["reviewReportBack", "reviewReportCancel", "reviewReportDoneBack"].forEach(id => document.getElementById(id).addEventListener("click", closeReviewReport));

document.getElementById("detailBody").addEventListener("click", async function (event) {
    const button = event.target.closest("button");
    const service = detailSvc;
    if (!button || !service || detailOwn) return;

    if ("detailHire" in button.dataset) {
        hireService(service);
    } else if ("detailCart" in button.dataset) {
        if (!isLoggedIn()) return showLoginForm();
        if (cartIds.includes(service.id)) {
            renderCart();
            return showAppPage(cartPage);
        }
        try { applyCart(await API.post("/cart", { serviceId: service.id })); }
        catch (e) { toast(e.message); return; }
        button.innerHTML = '<i data-lucide="shopping-cart"></i>In cart, view cart';
        document.getElementById("cartNote").textContent = "Added to cart.";
        lucide.createIcons();
    } else if ("detailAsk" in button.dataset) {
        showMainPage();
        askProvider(service);
    }
});

searchInput.addEventListener("input", renderCatalog);
document.getElementById("filterButton").addEventListener("click", () => { filterPanel.hidden = !filterPanel.hidden; });
filterPanel.addEventListener("input", renderCatalog);
document.getElementById("filterReset").addEventListener("click", function () {
    filterPanel.querySelectorAll("input,select").forEach(field => { field.value = ""; });
    renderCatalog();
});

categorySlider.querySelectorAll("span").forEach(span => { span.setAttribute("role", "button"); span.tabIndex = 0; });
categorySlider.addEventListener("click", function (event) {
    const span = event.target.closest("span");
    if (!span) return;
    const name = span.textContent.trim();
    activeCategory = name === "All" || name === activeCategory ? "" : name;
    categorySlider.querySelectorAll("span").forEach(item => item.classList.toggle("active", item.textContent.trim() === (activeCategory || "All")));
    renderCatalog();
});
categorySlider.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); event.target.click(); }
});

/* ---------- category pages (opened from the landing page) ---------- */
const CATEGORY_INFO = {
    "Home & Repair": {
        icon: "house",
        about: "Skilled people who fix, install and maintain the things that keep a home running. Send them a request for a quick repair, a scheduled installation or regular upkeep, and they come to you if they accept.",
        examples: [["Plumbing repair", "Leaking pipes, clogged drains and faucet or toilet fixes."], ["Electrical work", "Wiring checks, outlet and switch repairs, light fixture installation."], ["Aircon cleaning and repair", "Cleaning, freon refill and troubleshooting for split and window units."], ["Appliance repair", "Washing machines, refrigerators and other household appliances."], ["Carpentry and furniture assembly", "Cabinets, doors, shelves and flat-pack furniture."]]
    },
    "Technology": {
        icon: "laptop",
        about: "Help with the devices, software and networks you rely on. Many of these services can be done remotely, and others are done at your home or office.",
        examples: [["Laptop and phone repair", "Screen, battery and hardware problems diagnosed and fixed."], ["Wi-Fi and network setup", "Routers, extenders and fixing slow or unstable connections."], ["Software installation and virus removal", "Clean-ups, operating system installs and data recovery."], ["Website and app development", "Simple websites, online stores and small custom tools."], ["CCTV installation", "Cameras and recorders for homes and small businesses."]]
    },
    "Automotive": {
        icon: "car",
        about: "Care for cars and motorcycles without a trip to the shop. Providers handle cleaning, routine maintenance and basic checks, often at your location.",
        examples: [["Car wash and detailing", "Interior and exterior cleaning, waxing and polishing."], ["Oil change and tune-up", "Routine maintenance to keep the engine healthy."], ["Motorcycle repair", "Brakes, chains, tires and general servicing."], ["Battery and tire service", "Jump-starts, battery replacement and tire changes."], ["Pre-purchase inspection", "A second pair of eyes before you buy a used vehicle."]]
    },
    "Cleaning": {
        icon: "sparkles",
        about: "Thorough cleaning with supplies and equipment included. Choose a one-time deep clean or a regular visit to keep your space fresh.",
        examples: [["House cleaning", "Regular or one-time cleaning of rooms, kitchens and bathrooms."], ["Deep cleaning and sanitizing", "Move-in or move-out cleaning and disinfection."], ["Sofa and mattress cleaning", "Stain and dust removal for upholstery."], ["Post-construction cleaning", "Dust and debris cleared after renovation work."], ["Laundry and ironing", "Washing, drying and pressing of clothes and linens."]]
    },
    "Beauty & Wellness": {
        icon: "heart-pulse",
        about: "Personal grooming and relaxation services brought to your home, so you can look and feel your best on your own schedule.",
        examples: [["Haircut and styling", "Cuts, coloring and styling at home."], ["Massage therapy", "Relaxing or therapeutic massage sessions."], ["Manicure and pedicure", "Nail care and polish."], ["Makeup artist", "Makeup for weddings, events and photo shoots."], ["Personal training", "Workout sessions planned around your goals."]]
    },
    "Education": {
        icon: "graduation-cap",
        about: "One-on-one lessons paced to the student\u2019s level. Tutors and instructors help with school subjects, exam preparation and new skills.",
        examples: [["Math and science tutoring", "Homework help and lesson review for all grade levels."], ["English and language lessons", "Speaking, writing and conversation practice."], ["Exam review", "Preparation for entrance and licensure exams."], ["Music lessons", "Guitar, piano, voice and other instruments."], ["Computer skills training", "Office tools, typing and basic programming."]]
    },
    "Creative": {
        icon: "palette",
        about: "Design and photo work delivered as final files. Share your idea, agree on the details, and receive finished work you can use right away.",
        examples: [["Graphic design", "Logos, posters, social media graphics and branding."], ["Photography", "Events, portraits and product photos."], ["Video editing", "Cutting, color and sound for clips and promotional videos."], ["Illustration", "Custom artwork and digital drawings."], ["Invitation and tarpaulin layout", "Print-ready designs for celebrations and businesses."]]
    },
    "Construction": {
        icon: "hard-hat",
        about: "Skilled labor for building and repair work, from small fixes to larger projects, with attention to site safety.",
        examples: [["Masonry and tiling", "Walls, floors and finishing work."], ["Roofing repair", "Leak repair and roof replacement."], ["Painting", "Interior and exterior painting for homes and shops."], ["Welding and fabrication", "Gates, grills and custom metalwork."], ["Renovation and extensions", "Remodeling rooms and building additions."]]
    },
    "Delivery & Moving": {
        icon: "truck",
        about: "Careful transport of items and household goods. Whether it is a single parcel or a whole household, providers handle the loading, the trip and the unloading.",
        examples: [["House moving", "Packing, loading and transport for a full move."], ["Same-day parcel delivery", "Fast delivery of documents and packages."], ["Furniture hauling", "Moving large items and appliances."], ["Grocery and errand running", "Shopping and pick-ups done for you."], ["Truck or van with driver", "Vehicle hire for deliveries and bulk transport."]]
    },
    "Professional Services": {
        icon: "briefcase-business",
        about: "Accurate paperwork and advice for individuals and small businesses, from records and compliance to reviews and consultations.",
        examples: [["Bookkeeping and accounting", "Records, reports and tax preparation."], ["Business permit assistance", "Help with registrations and renewals."], ["Document writing and translation", "Letters, resumes and translated documents."], ["Virtual assistant", "Scheduling, email and administrative support."], ["Legal document review", "Contracts and forms checked before you sign."]]
    }
};
let categoryOpener = null;

function openCategoryPage(name, opener) {
    const info = CATEGORY_INFO[name];
    if (!info) return;
    categoryOpener = opener || null;
    document.getElementById("categoryTitle").textContent = name;
    document.getElementById("categoryLead").textContent = "Category";
    const listed = serviceCatalog.filter(item => item.category === name);
    document.getElementById("categoryBody").innerHTML = `
                <section class="category-section">
                    <h2>About this category</h2>
                    <p class="category-about">${escapeHtml(info.about)}</p>
                </section>
                <section class="category-section">
                    <h2>Examples of services</h2>
                    <ul class="category-examples">${info.examples.map(([title, text]) => `<li><h3>${escapeHtml(title)}</h3><p>${escapeHtml(text)}</p></li>`).join("")}</ul>
                </section>
                <div class="service-actions">
                    <button type="button" class="provider-submit-button" id="categoryBrowse">${listed.length ? `Browse ${escapeHtml(name)} services` : "Browse all services"}</button>
                </div>`;
    showAppPage(categoryPage);
    lucide.createIcons();
    document.getElementById("categoryTitle").focus({ preventScroll: true });
    document.getElementById("categoryBrowse").onclick = () => {
        activeCategory = listed.length ? name : "";
        categorySlider.querySelectorAll("span").forEach(item => item.classList.toggle("active", item.textContent.trim() === (activeCategory || "All")));
        showMainPage(); renderCatalog();
    };
}
// service cards inside the category page open the service, like on the main page
document.getElementById("categoryBody").addEventListener("click", function (event) {
    const card = event.target.closest(".category-live [data-id]");
    if (card) openServiceDetail(Number(card.dataset.id));
});
document.getElementById("categoryBody").addEventListener("keydown", function (event) {
    if (event.key === "Enter" && event.target.matches(".category-live [data-id]")) openServiceDetail(Number(event.target.dataset.id));
});
document.querySelector(".category-list").addEventListener("click", function (event) {
    const chip = event.target.closest("[data-category-page]");
    if (chip) openCategoryPage(chip.dataset.categoryPage, chip);
});
document.getElementById("categoryBack").addEventListener("click", function () {
    showLandingPage();
    const chip = categoryOpener && document.contains(categoryOpener) ? categoryOpener : document.querySelector(".category-list");
    chip.scrollIntoView({ block: "center" });
    if (chip.focus) chip.focus({ preventScroll: true });
});





function providerLink(name, id) {
    return `<a href="#/provider/${encodeURIComponent(name)}" class="text-link" data-provider-profile="${escapeHtml(name)}"${id ? ` data-provider-id="${escapeHtml(id)}"` : ""}>${escapeHtml(name)}</a>`;
}

let providerProfileBack = showMainPage;


async function openProviderProfile(id) {
    let p;
    try { p = await API.get("/providers/" + id); }
    catch (e) { toast(e.message); return; }


    const previous = appPages.find(page => page.classList.contains("active"));
    if (previous !== providerProfilePage) providerProfileBack = previous ? () => showAppPage(previous) : showMainPage;

    const profile = {
        id: p.id, name: p.name, own: !!p.own, avatar: p.avatar || "", bio: p.bio || "", location: p.location || "Not set",
        services: (p.services || []).map(normService), reviews: Number(p.reviews) || 0, rating: Number(p.rating) || 0
    };
    const categories = p.categories || [];
    const skills = p.skills || [];
    const reviews = (p.latestReviews || []).map(r => ({ name: r.name, stars: r.stars, date: fmtDate(r.date), comment: r.comment || "", service: r.service }));
    const cheapest = p.cheapest;
    const memberSince = p.memberSince ? new Date(p.memberSince).toLocaleDateString("en-US", { month: "short", year: "numeric" }) : "\u2014";
    const availability = p.availability || "Not set";
    const firstName = profile.name.split(" ")[0];

    document.getElementById("providerProfileSub").textContent = categories.length ? `Offers ${categories.join(", ")}` : "Service provider";

    const avatar = profile.avatar
        ? `<img class="profile-image" src="${escapeHtml(profile.avatar)}" alt="${escapeHtml(profile.name)}">`
        : `<span class="provider-avatar" aria-hidden="true">${escapeHtml(initials(profile.name))}</span>`;

    const factRows = [
        ["map-pin", "Location", profile.location],
        ["calendar-check", "Availability", availability],
        ["clock", "Responds", p.responds || "Not enough data yet"],
        ["calendar", "Member since", memberSince],
        ["tag", "Categories", categories.join(", ") || "None yet"]
    ];

    const stats = [
        ["Rating", profile.reviews ? `\u2605 ${profile.rating.toFixed(1)}` : "\u2014"],
        ["Reviews", String(profile.reviews)],
        ["Services", String(profile.services.length)],
        ["Starting at", cheapest ? `\u20b1${Number(cheapest.price).toLocaleString("en-PH")} <small>${escapeHtml(cheapest.unit)}</small>` : "\u2014"]
    ];

    document.getElementById("providerProfileBody").innerHTML = `
                <div class="pp">
                    <div class="pp-hero">
                        ${avatar}
                        <div>
                            <h2 class="pp-name">${escapeHtml(profile.name)}</h2>
                            <p class="pp-tagline">${categories.length ? escapeHtml(categories.join(" \u00b7 ")) : "Service provider"}</p>
                            <ul class="pp-meta">
                                <li>${profile.reviews ? `<strong>\u2605 ${profile.rating.toFixed(1)}</strong> (${profile.reviews} reviews)` : "No ratings yet"}</li>
                                <li><i data-lucide="map-pin"></i>${escapeHtml(profile.location)}</li>
                                <li><i data-lucide="calendar-check"></i>${escapeHtml(availability)}</li>
                            </ul>
                            ${profile.own ? '<p class="pp-note">This is how other people see your profile.</p>' : ""}
                        </div>
                        <div class="pp-actions">
                            ${profile.own
            ? `<button type="button" class="dash-button is-primary" data-provider-edit><i data-lucide="pencil"></i>Edit profile</button>
                                   <button type="button" class="dash-button" data-provider-manage><i data-lucide="briefcase-business"></i>Manage services</button>`
            : `<button type="button" class="dash-button is-primary" data-provider-message="${escapeHtml(profile.id)}" data-provider-name="${escapeHtml(profile.name)}"><i data-lucide="message-circle"></i>Message ${escapeHtml(firstName)}</button>`}
                        </div>
                    </div>

                    <dl class="pp-stats">${stats.map(([label, value]) => `
                        <div class="pp-stat"><dt>${label}</dt><dd>${value}</dd></div>`).join("")}
                    </dl>

                    <div class="pp-grid">
                        <div class="pp-main">
                            <section class="pp-section" aria-labelledby="ppAbout">
                                <h2 id="ppAbout">About</h2>
                                ${profile.bio
            ? `<p class="pp-about">${escapeHtml(profile.bio)}</p>`
            : `<p class="pp-empty">${profile.own ? "You haven't added a bio yet. Add one from your profile." : `This provider hasn't added a bio yet.`}</p>`}
                            </section>

                            <section class="pp-section pp-services-sec" aria-labelledby="ppServices">
                                <h2 id="ppServices">Services offered <span class="pp-count">${profile.services.length}</span></h2>
                                <div class="services">${profile.services.length
            ? profile.services.map(item => serviceCardHtml(item, { provider: false, own: profile.own })).join("")
            : '<p class="pp-empty">No services listed yet.</p>'}</div>
                            </section>

                            <section class="pp-section pp-reviews-sec" aria-labelledby="ppReviews">
                                <h2 id="ppReviews">Reviews ${profile.reviews ? `<span class="pp-count">${profile.rating.toFixed(1)} out of 5, from ${profile.reviews} reviews</span>` : ""}</h2>
                                ${reviews.length ? `<div class="pp-reviews">${reviews.map(r => `
                                    <article class="review">
                                        <div class="review-head"><h3>${escapeHtml(r.name)}</h3>${starsStatic(r.stars)}</div>
                                        <p>${escapeHtml(r.comment)}</p>
                                        <p class="service-meta">${escapeHtml(r.date)} \u00b7 ${escapeHtml(r.service)}</p>
                                    </article>`).join("")}</div>` : '<p class="pp-empty">No reviews yet.</p>'}
                            </section>
                        </div>

                        <aside class="pp-aside" aria-label="Provider details">
                            <div class="pp-card">
                                <h2>Details</h2>
                                <dl class="pp-facts">${factRows.map(([icon, label, value]) => `
                                    <div class="pp-fact"><dt><i data-lucide="${icon}"></i>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}
                                </dl>
                            </div>
                            <div class="pp-card">
                                <h2>Skills</h2>
                                ${skills.length
            ? `<ul class="skill-chips" aria-label="Skills">${skills.map(skill => `<li>${escapeHtml(skill)}</li>`).join("")}</ul>`
            : '<p class="pp-empty">No skills listed yet.</p>'}
                            </div>
                        </aside>
                    </div>
                </div>`;
    showAppPage(providerProfilePage);
    lucide.createIcons();
}


document.addEventListener("click", function (event) {
    const link = event.target.closest("a[data-provider-profile]");
    if (!link) return;
    event.preventDefault();
    if (link.dataset.providerId) openProviderProfile(link.dataset.providerId);
});

document.getElementById("providerProfileBack").addEventListener("click", () => providerProfileBack());

document.getElementById("providerProfileBody").addEventListener("click", function (event) {
    const message = event.target.closest("[data-provider-message]");
    if (message) {
        const name = message.dataset.providerName;
        showMainPage();
        return openChat(message.dataset.providerMessage, `Hi ${name}, I have a question about your services.`, name);
    }
    if (event.target.closest("[data-provider-manage]")) return openDashboard();
    if (event.target.closest("[data-provider-edit]")) {
        editingProfileKey = null;
        populateProfile();
        return showAppPage(userProfilePage);
    }
    const card = event.target.closest("[data-id]");
    if (card) openServiceDetail(Number(card.dataset.id), card.dataset.own !== undefined ? { own: true } : {});
});

document.getElementById("providerProfileBody").addEventListener("keydown", function (event) {
    if (event.key === "Enter" && event.target.matches("[data-id]")) event.target.click();
});



const chatPanel = document.getElementById("chatPanel");
const chatInput = document.getElementById("chatInput");
const chatMessages = document.getElementById("chatMessages");
const AGENT = "SkillLink Assistant";
const WELCOME = { who: "bot", text: "Hi! I can find providers near you, send requests and manage your jobs, message providers and check your payments. I always ask before cancelling, finishing a job or posting a review." };

const chats = { [AGENT]: [{ ...WELCOME }] };
const chatMeta = {};
const chatLast = {};
let chatWith = AGENT;
let chatView = "list";

const initials = n => n.split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase();
const chatName = k => k === AGENT ? AGENT : (chatMeta[k] && chatMeta[k].name) || "Chat";
const avatarHtml = k => k === AGENT
    ? '<span class="chat-avatar assistant" aria-hidden="true"><i data-lucide="sparkles"></i></span>'
    : `<span class="chat-avatar" aria-hidden="true">${escapeHtml(initials(chatName(k)))}</span>`;
function lastText(k) {
    const thread = chats[k] || [];
    for (let i = thread.length - 1; i >= 0; i--) {
        const m = thread[i];
        if (m.typing) continue;
        return (m.who === "me" ? "You: " : "") + (m.text || (m.images && m.images.length ? "Photo" : ""));
    }
    return chatLast[k] || "";
}

function chatStamp(ms) {
    const d = new Date(ms), now = new Date();
    const time = d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
    if (d.toDateString() === now.toDateString()) return `Today, ${time}`;
    if (d.toDateString() === new Date(now.getTime() - 864e5).toDateString()) return `Yesterday, ${time}`;
    return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) }) + ", " + time;
}

// photos picked for the next message (nothing is uploaded until Send)
const chatPending = [];
const chatPreviews = document.getElementById("chatPreviews");
function renderChatPreviews() {
    chatPreviews.innerHTML = chatPending.map((p, i) => `<li><img src="${p.url}" alt="Photo ${i + 1} to send"><button type="button" data-chat-unpick="${i}" aria-label="Remove photo ${i + 1}">&times;</button></li>`).join("");
    chatPreviews.hidden = !(chatPending.length && chatView === "thread" && chatWith !== AGENT);
}
function clearChatPending() { chatPending.splice(0).forEach(p => URL.revokeObjectURL(p.url)); renderChatPreviews(); }

function renderChat() {
    const thread = chatView === "thread";
    chatPanel.dataset.view = chatView;
    const chatTitle = document.getElementById("chatWith");
    if (thread && chatWith !== AGENT) {
        const meta = chatMeta[chatWith] || {};
        chatTitle.innerHTML = meta.isProvider ? providerLink(chatName(chatWith), chatWith) : escapeHtml(chatName(chatWith));
    } else chatTitle.textContent = thread ? chatWith : "Chats";
    document.getElementById("chatBack").hidden = !thread;                 // the arrow only exists inside a conversation
    document.getElementById("chatAttach").hidden = !(thread && chatWith !== AGENT);
    document.getElementById("chatPreviews").hidden = !(thread && chatWith !== AGENT && chatPending.length);
    document.getElementById("chatChips").hidden = !(thread && chatWith === AGENT);
    document.getElementById("chatAutoRow").hidden = !(thread && chatWith === AGENT);

    const keys = [AGENT, ...Object.keys(chats).filter(k => k !== AGENT && (chats[k].length || chatLast[k]))];
    document.getElementById("chatList").innerHTML = keys.map(k => `
                <button type="button" class="chat-row" data-chat="${escapeHtml(k)}">${avatarHtml(k)}
                    <span class="chat-row-text"><strong>${escapeHtml(chatName(k))}</strong><span>${escapeHtml(lastText(k))}</span></span>
                </button>`).join("");
    if (thread) {
        const msgs = chats[chatWith] || [];
        let prevAt = 0;
        chatMessages.innerHTML = msgs.map((m, i) => {
            if (typeof m === "object" && !m.typing && !m.at) m.at = Date.now();      // messages made on this device are stamped when first shown
            const at = typeof m === "object" && !m.typing ? new Date(m.at).getTime() : 0;
            // the date and time sit at the top middle of the chat, and again after a pause of 15 minutes or more
            const stamp = at && (!prevAt || at - prevAt >= 15 * 60000 || new Date(at).toDateString() !== new Date(prevAt).toDateString())
                ? `<p class="chat-stamp"><time datetime="${new Date(at).toISOString()}">${escapeHtml(chatStamp(at))}</time></p>` : "";
            if (at) prevAt = at;
            return stamp + msgHtml(m, i);
        }).join("") || '<p class="dash-sub">Start the conversation.</p>';
        chatMessages.scrollTop = chatMessages.scrollHeight;
    }
    lucide.createIcons();
}


async function loadChatList() {
    if (!API.signedIn) return;
    try {
        const out = await API.get("/chats");
        (out.items || []).forEach(c => {
            chatMeta[c.userId] = { name: c.name, avatar: c.avatar, isProvider: c.isProvider };
            chatLast[c.userId] = (c.lastMine ? "You: " : "") + (c.lastText || "");
            chats[c.userId] = chats[c.userId] || [];
        });
        if (chatView === "list" && !chatPanel.hidden) renderChat();
    } catch (e) { }
}



async function loadThread(id, incremental) {
    const thread = chats[id] = chats[id] || [];
    const lastId = incremental ? Math.max(0, ...thread.map(m => m.id || 0)) : 0;
    try {
        const out = await API.get(`/chats/${id}/messages`, lastId ? { after: lastId } : undefined);
        chatMeta[id] = { ...(chatMeta[id] || {}), ...out.with };
        const fresh = (out.messages || []).map(m => ({ id: m.id, who: m.mine ? "me" : "bot", text: m.text, images: m.images || [], at: m.createdAt }));
        if (lastId) fresh.forEach(m => { if (!thread.some(x => x.id === m.id)) thread.push(m); });
        else thread.splice(0, thread.length, ...fresh);
        if (chatView === "thread" && chatWith === id) renderChat();
    } catch (e) { }
}


async function openChat(target, prefill, name) {
    if (!isLoggedIn()) return showLoginForm();
    chatView = target ? "thread" : "list";
    if (target) {
        chatWith = target;
        chats[target] = chats[target] || [];
        if (name && !chatMeta[target]) chatMeta[target] = { name };
    }
    renderChat();
    chatPanel.hidden = false;
    if (target) {
        chatInput.value = prefill || "";
        chatInput.focus();
        if (target !== AGENT) await loadThread(target);
    } else loadChatList();
}


setInterval(() => {
    if (chatPanel.hidden || !API.signedIn) return;
    if (chatView === "list") loadChatList();
    else if (chatWith !== AGENT) loadThread(chatWith, true);
}, 5000);

document.getElementById("chatButton").addEventListener("click", () => chatPanel.hidden ? openChat() : (chatPanel.hidden = true));
// list view: "Chats" with an X at the right. A conversation also gets a back arrow at the left; the X always closes.
document.getElementById("chatBack").addEventListener("click", () => {
    clearChatPending();
    chatView = "list"; renderChat(); loadChatList();
});
document.getElementById("chatClose").addEventListener("click", () => { clearChatPending(); chatPanel.hidden = true; });
document.getElementById("chatList").addEventListener("click", function (event) {
    const row = event.target.closest("[data-chat]");
    if (!row) return;
    clearChatPending();
    chatWith = row.dataset.chat; chatView = "thread";
    renderChat(); chatInput.focus();
    if (chatWith !== AGENT) loadThread(chatWith);
});
const chatFile = document.getElementById("chatFile");
document.getElementById("chatAttach").addEventListener("click", () => chatFile.click());
chatFile.addEventListener("change", function () {
    let message = "";
    Array.from(chatFile.files).forEach(file => {
        if (!file.type.startsWith("image/")) message = "Only image files can be sent.";
        else if (file.size > 5 * 1048576) message = "Each photo must be under 5 MB.";
        else if (chatPending.length >= 4) message = "You can send up to 4 photos at a time.";
        else chatPending.push({ file, url: URL.createObjectURL(file) });
    });
    chatFile.value = "";
    renderChatPreviews();
    if (message) toast(message);
});
chatPreviews.addEventListener("click", function (event) {
    const b = event.target.closest("[data-chat-unpick]"); if (!b) return;
    const [gone] = chatPending.splice(Number(b.dataset.chatUnpick), 1); if (gone) URL.revokeObjectURL(gone.url);
    renderChatPreviews();
});

document.getElementById("chatForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    const text = chatInput.value.trim();
    const key = chatWith;
    if (key === AGENT) {
        if (!text) return;
        chats[AGENT].push({ who: "me", text, at: Date.now() });
        chatInput.value = "";
        renderChat();
        return agentRespond(text);
    }
    if (!text && !chatPending.length) return;
    const send = event.target.querySelector('[type="submit"]'), files = chatPending.map(p => p.file);
    send.disabled = true;
    chatInput.value = "";
    try {
        let images = [];
        if (files.length) {
            const form = new FormData();
            files.forEach(f => form.append("images", f));
            images = (await API.post("/uploads/chat", form)).urls;
        }
        const m = await API.post(`/chats/${key}/messages`, { text, ...(images.length ? { images } : {}) });
        const thread = chats[key] = chats[key] || [];
        if (!thread.some(x => x.id === m.id)) thread.push({ id: m.id, who: "me", text: m.text, images: m.images || images, at: m.createdAt || Date.now() });
        clearChatPending();
        renderChat();
    } catch (e) {
        chatInput.value = text;
        toast(e.message);
    } finally { send.disabled = false; }
});



let PLATFORM_FEE = 0.05;
const PAY_METHODS = {
    gcash: ["GCash", "smartphone", "Pay with your GCash wallet. Held until the job is finished."],
    maya: ["Maya", "wallet", "Pay with your Maya wallet. Held until the job is finished."],
    card: ["Credit or debit card", "credit-card", "Held until the job is finished."],
    cash: ["Cash", "banknote", "Pay the provider in cash after the job."]
};
const peso = n => "\u20b1" + Math.round(n).toLocaleString("en-PH");
const unitWord = service => ({ "per hour": "Hours", "per day": "Days" }[service.unit]);
function quote(service, qty) {
    const subtotal = service.price * qty, fee = Math.round(subtotal * PLATFORM_FEE);
    return { subtotal, fee, total: subtotal + fee };
}
function paymentText(p) {
    const via = p.method === "card" ? "card" + (p.last4 ? " \u2022\u2022\u2022\u2022 " + p.last4 : "") : PAY_METHODS[p.method][0];
    return {
        pending: `${peso(p.total)} via ${via}, waiting for your payment`,
        "refund-pending": `${peso(p.total)} via ${via}, refund in progress`,
        held: `${peso(p.total)} via ${via}, held until the job is finished`,
        released: `${peso(p.total)} via ${via}, released to provider`,
        "due-cash": `${peso(p.total)} in cash, pay the provider after the job`,
        "paid-cash": `${peso(p.total)} in cash, paid`,
        refunded: `${peso(p.total)} via ${via}, refunded to your payment method`,
        void: p.method === "cash" ? `${peso(p.total)} in cash, booking cancelled, nothing to pay` : `${peso(p.total)} via ${via}, booking cancelled, nothing was charged`
    }[p.status] || p.status;
}

function notify() { loadNotifications(); }




async function finishBooking(item) {
    try {
        await API.post(`/bookings/${item.id}/finish`);
        await loadHistory();
    } catch (e) { toast(e.message); }
    renderHistory();
    loadNotifications();
}

async function cancelBooking(item) {
    const text = item.status === "Pending" ? "This unpaid booking will be cancelled. Nothing has been charged."
        : "Money held for this booking is returned to you.";
    if (!(await ask(text, { header: "Cancel this booking?", confirmText: "Cancel booking", cancelText: "Keep it" }))) return;
    try {
        await API.post(`/bookings/${item.id}/cancel`);
        await loadHistory();
    } catch (e) { toast(e.message); }
    renderHistory();
    loadNotifications();
}


/* ---------- Finding a place even when the address is misspelled ----------
   resolvePlace() tries, in this order: the address as typed; the same address with a misspelled city or country corrected
   ("Davo City" -> "Davao City", from the list in places.js); then the address with less detail (no house / barangay, then only
   city and province). At most four searches (the map service allows one a second). It says which one matched, so the screen can tell
   the person ("Showing Davao City. Is that right?") and offer the corrections as buttons.
   A typo inside a street name cannot be corrected: that ends in "less detail", plus the pin the person can drag. */
async function resolvePlace(text, signal) {
    const raw = String(text || "").trim(), P = window.SkillPlaces;
    const fixes = P ? P.suggest(raw, 3) : [], top = fixes[0] || null;
    const base = P ? P.variants(raw) : (raw.length >= 3 ? [raw] : []);
    const queue = [...new Set([base[0], top && top.text, ...base.slice(1)].filter(t => t && t.length >= 3))].slice(0, 4);
    for (let i = 0; i < queue.length; i++) {
        if (i) await sleep(1100);
        if (signal && signal.aborted) throw new DOMException("Aborted", "AbortError");
        const hits = await nominatim("search", { q: queue[i], limit: 1, ...(MAP_COUNTRY ? { countrycodes: MAP_COUNTRY } : {}) }, signal);
        if (hits.length) return { hit: hits[0], kind: top && queue[i] === top.text ? "corrected" : queue[i] === base[0] ? "exact" : "approx", query: queue[i], fixes };
    }
    // The map found nothing, but the city is close to one we know: its centre is better than no pin at all.
    if (top && top.place && top.score >= 0.8) {
        const { lat, lng } = top.place, d = 0.08;
        return { hit: { lat: String(lat), lon: String(lng), boundingbox: [lat - d, lat + d, lng - d, lng + d].map(String) }, kind: "corrected", query: top.text, fixes };
    }
    return { hit: null, kind: "none", query: raw, fixes };
}

/** { lat, lng } for an address, or null. kind says how it was found; fix is the spelling correction when that is how. */
async function geocode(text) {
    try {
        const r = await resolvePlace(text, AbortSignal.timeout(9000));
        return r.hit ? { lat: Number(r.hit.lat), lng: Number(r.hit.lon), kind: r.kind, fix: r.kind === "corrected" ? r.fixes[0] : null } : null;
    } catch (e) { return null; }
}

/** Puts the corrections ("Did you mean ...") as buttons right under a status line. apply(fix) is called when one is chosen. */
function showSuggestions(statusEl, fixes, apply) {
    let box = statusEl.nextElementSibling;
    if (!box || !box.classList.contains("map-suggest")) {
        box = document.createElement("div");
        box.className = "map-suggest";
        box.setAttribute("role", "group");
        box.setAttribute("aria-label", "Did you mean");
        statusEl.insertAdjacentElement("afterend", box);
    }
    box.textContent = "";
    box.hidden = !fixes.length;
    if (!fixes.length) return;
    const lead = document.createElement("span");
    lead.textContent = "Did you mean";
    box.appendChild(lead);
    fixes.forEach(f => {
        const b = document.createElement("button");
        b.type = "button"; b.className = "map-suggest-btn"; b.textContent = f.text;
        b.addEventListener("click", () => apply(f));
        box.appendChild(b);
    });
}

/** Replaces the misspelled words with the corrected ones, inside whichever of these inputs holds them. */
function applyFix(fix, inputs) {
    const esc = t => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    inputs.forEach(el => fix.pairs.forEach(([from, to]) => { const re = new RegExp(esc(from), "i"); if (re.test(el.value)) el.value = el.value.replace(re, to); }));
}

/** Before an address is saved or sent. A spelling correction the person has not confirmed is asked about, and an address the map could
 *  not find at all is flagged. Resolves false when they want to go back and edit. */
async function confirmPlace(picker, firstInput, { what = "address", carry = "Continue anyway?" } = {}) {
    if (!picker) return true;
    const fix = picker.pending();
    if (fix) {
        const yes = await ask(`We couldn\u2019t find \u201c${fix.typed}\u201d on the map. Did you mean \u201c${fix.suggestion}\u201d? If it is a different place, choose No and click the map to drop the pin there.`,
            { header: "Check the spelling", confirmText: "Yes, use it", cancelText: "No, let me edit" });
        if (!yes) { firstInput.focus(); return false; }
        picker.accept();
        return true;
    }
    if (picker.unresolved()) {
        const yes = await ask(`We couldn\u2019t find this ${what} on the map, so it has no map pin. ${carry}`, { header: "Not on the map", confirmText: "Continue", cancelText: "Go back" });
        if (!yes) { firstInput.focus(); return false; }
    }
    return true;
}


let checkoutService = null;
const localDate = offsetDays => {
    const d = new Date(Date.now() + offsetDays * 864e5 - new Date().getTimezoneOffset() * 6e4);
    return d.toISOString().slice(0, 10);
};
const whenLabel = (date, time) => new Date(date + "T" + time).toLocaleString("en-PH", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

// ---- online payment: a SIMULATION. The form below is checked in the browser only. Nothing typed into it is sent to the
// server, stored, logged or kept after the booking is made; the server only learns which method was chosen.
const SIM_NOTE = "Online payment is only a simulation. No money is charged, and the card or account details you enter are not recorded in the database.";
function coPayFieldsHtml(m) {
    const f = (id, label, attrs) => `<div class="provider-field"><label for="co-${m}-${id}">${label}</label><input id="co-${m}-${id}" autocomplete="off" ${attrs}></div>`;
    if (m === "card") {
        return `${f("name", "Name on card", 'type="text" maxlength="100" placeholder="As printed on the card"')}
                    ${f("bank", "Bank or card issuer (optional)", 'type="text" maxlength="60" placeholder="e.g. BDO, BPI, Landbank"')}
                    ${f("number", "Card number", 'type="text" inputmode="numeric" maxlength="23" placeholder="4242 4242 4242 4242"')}
                    ${f("expiry", "Expiry (MM/YY)", 'type="text" inputmode="numeric" maxlength="5" placeholder="MM/YY"')}
                    ${f("cvc", "Security code (CVC)", 'type="password" inputmode="numeric" maxlength="4" placeholder="3 or 4 digits"')}
                    <p class="service-meta pay-sim-hint">To try it out, use the test card 4242 4242 4242 4242 with any future expiry date and any code.</p>`;
    }
    const name = PAY_METHODS[m][0];
    return `${f("name", `${name} account name`, `type="text" maxlength="100" placeholder="Name on your ${name} account"`)}
                ${f("number", `${name} mobile number`, 'type="tel" inputmode="numeric" maxlength="16" placeholder="09XX XXX XXXX"')}
                <p class="service-meta pay-sim-hint">Any made-up number in the 09XX format works for this simulation.</p>`;
}
function readCheckoutPay(m) {
    const v = f => { const el = document.getElementById(`co-${m}-${f}`); return el ? el.value.trim() : ""; };
    const label = PAY_METHODS[m][0], bad = (msg, f) => { const e = new Error(`${label}: ${msg}`); e.field = `co-${m}-${f}`; throw e; };
    if (v("name").length < 2) bad(m === "card" ? "enter the name on the card." : "enter the account name.", "name");
    const num = v("number").replace(/[\s-]/g, "");
    if (m === "card") {
        if (!/^\d{13,19}$/.test(num) || !luhnOk(num)) bad("that card number is not valid. Check the digits.", "number");
        const mt = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(v("expiry"));
        if (!mt) bad("enter the expiry date as MM/YY.", "expiry");
        const now = new Date(), yy = 2000 + Number(mt[2]), mm = Number(mt[1]);
        if (yy < now.getFullYear() || (yy === now.getFullYear() && mm < now.getMonth() + 1)) bad("this card has expired.", "expiry");
        if (!/^\d{3,4}$/.test(v("cvc"))) bad("enter the 3 or 4 digit security code.", "cvc");
    } else if (!/^(09\d{9}|\+?63\d{10})$/.test(num)) bad("enter a valid mobile number, like 09XX XXX XXXX.", "number");
}
function renderCheckoutPayFields() {
    // Nothing is paid when a request is sent: the provider has to accept first, so there is no card or wallet form here.
    document.getElementById("coPaySim").hidden = true;
    document.getElementById("coPayFields").innerHTML = "";
}

function openCheckout(service, pre = {}) {
    checkoutService = service;
    const unit = unitWord(service), method = pre.method && PAY_METHODS[pre.method] ? pre.method : "cash";
    document.getElementById("checkoutTitle").textContent = "Request a service";
    document.getElementById("checkoutSub").textContent = `${service.name} with ${service.provider}`;
    document.getElementById("checkoutBody").innerHTML = `
                <form id="checkoutForm" class="co-grid" novalidate>
                    <div class="co-main">
                        <div class="co-unavail" id="coUnavail" role="alert" hidden></div>
                        <div class="provider-form-grid">
                            <div class="provider-field full-width"><label for="coLocation">Service location</label>
                                <input id="coLocation" type="text" required placeholder="House / street, barangay, city" value="${escapeHtml(pre.location || mockUserProfile.location)}">
                                <div class="location-map co-map">
                                    <div id="coMap" class="map-preview" role="application" aria-label="Map of the service location"></div>
                                    <div class="map-toolbar">
                                        <button type="button" id="coLocateBtn" class="dash-button"><i data-lucide="locate-fixed"></i> Use my location</button>
                                        <span id="coMapStatus" class="map-status" role="status" aria-live="polite">Type the address, click the map, or drag the pin. The provider is sent to this spot.</span>
                                    </div>
                                </div>
                            </div>
                            <div class="provider-field"><label for="coDate">Date</label>
                                <input id="coDate" type="date" required min="${localDate(0)}" value="${pre.date || localDate(1)}"></div>
                            <div class="provider-field"><label for="coTime">Time</label>
                                <input id="coTime" type="time" required value="${pre.time || "09:00"}"></div>
                            ${unit ? `<div class="provider-field"><label for="coQty">${unit}</label>
                                <input id="coQty" type="number" min="1" max="30" value="${pre.qty || 1}"></div>` : ""}
                        </div>
                        <fieldset class="pay-options"><legend>Payment method</legend>
                            ${Object.entries(PAY_METHODS).map(([key, [name, icon, desc]]) => `
                            <label class="pay-opt"><input type="radio" name="coMethod" value="${key}" ${key === method ? "checked" : ""}>
                                <i data-lucide="${icon}"></i><span>${name}<small>${desc}</small></span></label>`).join("")}
                        </fieldset>
                        <div class="pay-steps-wrap" id="coRedirect" hidden></div>
                    </div>
                    <div class="co-side">
                        <p id="coError" class="co-error" role="alert" hidden></p>
                        <div class="pay-sim" id="coPaySim" hidden>
                            <p class="pay-sim-note" role="note"><strong>Online payment is only a simulation.</strong> No money is charged, and the card or account details you enter are not recorded in the database.</p>
                            <div class="provider-form-grid" id="coPayFields"></div>
                        </div>
                    <aside class="dash-block">
                        <h2>Summary</h2>
                        <div id="coSummary"></div>
                        <button class="provider-submit-button" type="submit" id="coSubmit">Send request</button>
                        <p class="dash-sub" id="coNote"></p>
                        <p class="pay-sim-note" id="coSimNote" role="note" hidden>Simulation only: you will not be charged.</p>
                    </aside>
                    </div>
                </form>`;
    showAppPage(checkoutPage);
    renderCheckoutPayFields();
    syncCheckout();
    initCheckoutMap();
}

/* ---------- Service location picker: the text and the map follow each other ----------
   map -> text: click, drag the pin or "Use my location", then the address is looked up and typed in.
   text -> map: typing (after a pause) looks the address up and moves the pin there.
   Setting input.value in code does not fire "input", so the two directions cannot feed each other. */
function createLocationPicker({ mapEl, input, locateBtn, statusEl, parts = null, grid = null }) {
    let map = null, marker = null, picked = null, dirty = false, timer = 0, abort = null, fs = null;
    let kind = "idle", typedFix = null;      // how the pin got there: idle | exact | corrected | approx | manual | none
    const inputs = parts || [input];
    const setStatus = (text, bad) => { statusEl.textContent = text; statusEl.classList.toggle("error", !!bad); };
    const newSignal = () => { if (abort) abort.abort(); abort = new AbortController(); return abort.signal; };
    const pin = () => L.divIcon({ className: "map-pin", html: TRK_PIN, iconSize: [30, 40], iconAnchor: [15, 40] });

    function ensureMap() {
        if (map) return true;
        if (typeof L === "undefined") { setStatus("The map could not load. You can still type the address.", true); return false; }
        map = L.map(mapEl).setView([MAP_DEFAULT.lat, MAP_DEFAULT.lng], MAP_DEFAULT.zoom);
        let failed = false;
        voyager().addTo(map).on("tileerror", () => { if (!failed) { failed = true; setStatus("Map tiles could not load. You can still type the address.", true); } });
        fs = addMapFullscreen(map, { frame: mapEl.closest(".location-map"), float: [parts ? grid : input, locateBtn.closest(".map-toolbar")] });
        map.on("click", e => { place(e.latlng); manual(); fill(e.latlng); });
        return true;
    }
    function place(latlng) {
        picked = { lat: latlng.lat, lng: latlng.lng }; dirty = false;
        if (marker) return marker.setLatLng(latlng);
        marker = L.marker(latlng, { icon: pin(), draggable: true, keyboard: false }).addTo(map);
        marker.on("dragend", () => { const ll = marker.getLatLng(); picked = { lat: ll.lat, lng: ll.lng }; dirty = false; manual(); fill(ll); });
    }
    // The person chose the spot themselves (click, drag, "Use my location"): that settles any doubt about the spelling.
    function manual() { kind = "manual"; typedFix = null; showSuggestions(statusEl, [], () => { }); }
    async function fill(latlng) {
        const signal = newSignal();
        setStatus("Finding address\u2026");
        try {
            const r = await nominatim("reverse", { lat: latlng.lat, lon: latlng.lng, zoom: 18, addressdetails: 1 }, signal);
            if (r.error || !r.address) return setStatus("No address found here. The pin is saved; type the address yourself.", true);
            const a = r.address;
            const street = [a.house_number, a.road].filter(Boolean).join(" "), brgy = a.suburb || a.quarter || a.neighbourhood || a.village || a.hamlet || "";
            const city = a.city || a.town || a.municipality || a.city_district || "", prov = a.province || a.state || a.county || a.region || "";
            if (parts) { parts[0].value = [street, brgy].filter(Boolean).join(", "); parts[1].value = city; parts[2].value = prov; }
            else input.value = [street, brgy, city, prov].filter(Boolean).join(", ") || r.display_name || "";
            setStatus("Location set from the map.");
        } catch (e) { if (e.name !== "AbortError") setStatus("Could not look up that spot. Check your connection and try again.", true); }
    }
    async function search() {
        const q = parts ? parts.map(p => p.value.trim()).filter(Boolean).join(", ") : input.value.trim();
        if (q.length < 3 || !ensureMap()) return;
        const signal = newSignal();
        setStatus("Searching\u2026");
        showSuggestions(statusEl, [], () => { });
        try {
            const r = await resolvePlace(q, signal);
            if (signal.aborted) return;
            showSuggestions(statusEl, r.fixes, f => { applyFix(f, inputs); clearTimeout(timer); dirty = true; picked = null; search(); });
            if (!r.hit) {
                kind = "none"; typedFix = null;
                return setStatus(r.fixes.length ? "We couldn\u2019t find that place. Did you mean one of these?" : "Could not find that place on the map. Check the spelling, try a nearby landmark, or click the map.", true);
            }
            place(L.latLng(parseFloat(r.hit.lat), parseFloat(r.hit.lon)));
            const [south, north, west, east] = r.hit.boundingbox.map(Number);
            map.fitBounds([[south, west], [north, east]], { maxZoom: 17, padding: [24, 24], animate: !reduceMotion });
            kind = r.kind; typedFix = r.kind === "corrected" ? r.fixes[0] : null;
            setStatus(r.kind === "corrected" ? `Showing \u201c${typedFix.to}\u201d. We read \u201c${typedFix.from}\u201d as a spelling mistake. Is that right?`
                : r.kind === "approx" ? "Exact address not found; showing the nearest area. Drag the pin to adjust."
                    : r.fixes.length ? "Location found. Not what you meant? Pick a spelling below." : "Location found. Drag the pin to fine-tune it.");
        } catch (e) { if (e.name !== "AbortError") setStatus("Search failed. Check your connection and try again.", true); }
    }
    inputs.forEach(el => el.addEventListener("input", () => { dirty = true; picked = null; kind = "idle"; typedFix = null; clearTimeout(timer); timer = setTimeout(search, 900); }));
    locateBtn.addEventListener("click", () => {
        if (!navigator.geolocation) return setStatus("Your browser does not support location.", true);
        if (!ensureMap()) return;
        setStatus("Waiting for your location\u2026");
        navigator.geolocation.getCurrentPosition(pos => {
            const ll = L.latLng(pos.coords.latitude, pos.coords.longitude);
            place(ll);
            manual();
            if (reduceMotion) map.setView(ll, 17, { animate: false }); else map.flyTo(ll, 17, { duration: 1.2 });
            fill(ll);
        }, err => setStatus(err.code === err.PERMISSION_DENIED ? "Location permission was blocked. Allow it in your browser, or click the map instead." : "Could not get your location. Click the map instead.", true),
            { enableHighAccuracy: true, timeout: 10000 });
    });
    ensureMap();
    if (parts ? parts.some(p => p.value.trim()) : input.value.trim()) setTimeout(search, 400);       // a saved address from the profile is shown on the map straight away
    return {
        coords: () => (picked && !dirty ? { ...picked } : null),
        // The pin came from a spelling correction nobody has confirmed yet: what was typed and what it was read as
        pending: () => (kind === "corrected" && typedFix && picked && !dirty ? { typed: typedFix.from, suggestion: typedFix.to } : null),
        accept() { if (typedFix) applyFix(typedFix, inputs); kind = "exact"; typedFix = null; showSuggestions(statusEl, [], () => { }); setStatus("Location found. Drag the pin to fine-tune it."); },
        // The last search found nothing and no pin was dropped by hand
        unresolved: () => kind === "none" && !picked,
        refresh: () => { if (map) map.invalidateSize(); },
        destroy() { clearTimeout(timer); if (abort) abort.abort(); if (fs && fs.isOpen()) fs.toggle(false); if (map) map.remove(); map = marker = fs = null; }
    };
}
let checkoutPicker = null, reserveOpts = null;
function initCheckoutMap() {
    if (checkoutPicker) checkoutPicker.destroy();
    checkoutPicker = createLocationPicker({
        mapEl: document.getElementById("coMap"), input: document.getElementById("coLocation"),
        locateBtn: document.getElementById("coLocateBtn"), statusEl: document.getElementById("coMapStatus")
    });
    requestAnimationFrame(() => checkoutPicker.refresh());
}

/* The provider does not work that day. That only matters as a warning: every hire is a request the provider decides on, so the
   person can still Reserve this day (the provider sees it is outside their schedule), go back, or pick a day that is open. */
function showUnavailable(info) {
    const box = document.getElementById("coUnavail");
    if (!box || !checkoutService) return;
    const who = escapeHtml(checkoutService.provider), when = escapeHtml(schedFmt(info.requested));
    const open = [info.nextDate, ...(info.upcoming || [])].filter((d, i, all) => d && all.indexOf(d) === i).slice(0, 3);
    box.innerHTML = `
                <h2>Not available on ${when}</h2>
                <p>${who} is not available that day. Their schedule: <strong>${escapeHtml(info.label || "not set")}</strong>.</p>
                <p>You can still reserve this day. ${who} will see that it is outside their schedule and decides whether to accept it. Nothing is booked or charged unless they accept.</p>
                <div class="service-actions">
                    <button type="button" class="provider-submit-button" data-reserve-request>Reserve ${when}</button>
                    <button type="button" class="dash-button" data-unavail-back>Go back</button>
                </div>
                ${open.length ? `<p class="service-meta">Or choose a day ${who} is available: ${open.map(d => `<a href="#" class="text-link" data-pick-date="${escapeHtml(d)}">${escapeHtml(schedFmt(d))}</a>`).join(", ")}</p>` : ""}`;
    box.hidden = false;
    box.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
}
document.getElementById("checkoutBody").addEventListener("click", e => {
    const pick = e.target.closest("[data-pick-date]");
    if (pick) {
        e.preventDefault();
        document.getElementById("coDate").value = pick.dataset.pickDate;
        document.getElementById("coUnavail").hidden = true;
        return document.getElementById("coDate").focus();
    }
    const reserve = e.target.closest("[data-reserve-request]");
    if (reserve) return sendRequest(reserve);
    if (e.target.closest("[data-unavail-back]")) {
        document.getElementById("coUnavail").hidden = true;
        document.getElementById("coDate").focus();
    }
});

const coMethod = () => document.querySelector('input[name="coMethod"]:checked').value;

function syncCheckout() {
    const s = checkoutService, qtyEl = document.getElementById("coQty"), m = coMethod();
    const q = quote(s, qtyEl ? Math.max(1, Number(qtyEl.value) || 1) : 1), qty = qtyEl ? Math.max(1, Number(qtyEl.value) || 1) : 1;
    const redirect = document.getElementById("coRedirect");
    const online = m !== "cash";
    redirect.hidden = !online;
    redirect.innerHTML = online ? `
                <p class="dash-sub">How ${escapeHtml(PAY_METHODS[m][0])} payment works in this simulation:</p>
                <ol class="pay-steps">
                    <li>You send the request. Nothing is charged now.</li>
                    <li>If ${escapeHtml(s.provider)} accepts, ${peso(q.total)} is shown as held with ${escapeHtml(PAY_METHODS[m][0])} while the job is done.</li>
                    <li>It shows as released to ${escapeHtml(s.provider)} when you mark the job as finished.</li>
                </ol>` : "";
    document.getElementById("coSummary").innerHTML = `
                <div class="sum-row"><span>${peso(s.price)} ${s.unit}${qty > 1 ? " \u00d7 " + qty : ""}</span><span>${peso(q.subtotal)}</span></div>
                <div class="sum-row"><span>Platform fee (${PLATFORM_FEE * 100}%)</span><span>${peso(q.fee)}</span></div>
                <div class="sum-row total"><span>Total</span><span>${peso(q.total)}</span></div>`;
    document.getElementById("coNote").textContent = m === "cash"
        ? `If ${s.provider} accepts, you pay ${peso(q.total)} in cash after the job. Nothing is booked or charged until they accept.`
        : `Simulated: nothing is charged now. If ${s.provider} accepts, the payment is shown as held until you mark the job as finished.`;
    document.getElementById("coSimNote").hidden = !online;
    document.getElementById("coSimNote").textContent = "Simulation only: you will not be charged.";
    const submit = document.getElementById("coSubmit");
    if (!submit.dataset.busy) submit.textContent = "Send request";
}

document.getElementById("checkoutBody").addEventListener("input", e => {
    if (!e.target.closest("#checkoutForm")) return;
    const t = e.target;
    if (t instanceof HTMLInputElement && /^co-card-number$/.test(t.id)) {         // 4242424242424242 -> 4242 4242 4242 4242
        const d = t.value.replace(/\D/g, "").slice(0, 19); t.value = d.replace(/(\d{4})(?=\d)/g, "$1 ");
    } else if (t instanceof HTMLInputElement && /^co-card-cvc$/.test(t.id)) t.value = t.value.replace(/\D/g, "").slice(0, 4);
    syncCheckout();
});
document.getElementById("checkoutBody").addEventListener("change", e => {
    if (e.target.name === "coMethod") { renderCheckoutPayFields(); syncCheckout(); }
});
document.getElementById("checkoutBack").addEventListener("click", () => checkoutService && openServiceDetail(checkoutService.id, { keepFrom: true }));

document.getElementById("checkoutBody").addEventListener("submit", async function (event) {
    event.preventDefault();
    const $ = id => document.getElementById(id), m = coMethod(), btn = $("coSubmit");
    const fail = (msg, field) => showError(msg, { focus: $(field) });
    $("coError").hidden = true;
    if (!$("coLocation").value.trim()) return fail("Enter the service location.", "coLocation");
    if (!$("coDate").value || !$("coTime").value) return fail("Choose a date and time.", "coDate");
    if (new Date($("coDate").value + "T" + $("coTime").value) < new Date()) return fail("Choose a time in the future.", "coDate");
    // kept so the "Reserve" button in the closed-day dialog can send exactly what was typed
    reserveOpts = { location: $("coLocation").value.trim(), date: $("coDate").value, time: $("coTime").value, qty: $("coQty") ? Math.max(1, Number($("coQty").value) || 1) : 1, method: m };
    $("coUnavail").hidden = true;
    btn.disabled = true;
    btn.dataset.busy = "1";
    btn.textContent = "Checking availability\u2026";
    try {
        // A day outside the provider's schedule is only a warning: the person may still send the request and the provider decides.
        const chk = await API.get(`/services/${checkoutService.id}/availability`, { date: $("coDate").value });
        if (!chk.available) {
            btn.disabled = false; delete btn.dataset.busy; syncCheckout();
            return showUnavailable({ ...chk, requested: $("coDate").value });
        }
    } catch (e) {
        btn.disabled = false; delete btn.dataset.busy; syncCheckout();
        return fail(e.message, "coLocation");
    }
    await sendRequest(btn);
});

/** Every hire is a request. It is sent here; the provider accepts or declines it, and only then does a booking exist. */
async function createRequest(service, o) {
    const body = {
        serviceId: service.id, location: o.location, date: o.date, time: o.time, qty: o.qty || 1, method: o.method,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
    };
    if (Number.isFinite(o.lat) && Number.isFinite(o.lng)) { body.lat = o.lat; body.lng = o.lng; }
    const req = await API.post("/booking-requests", body);
    myRequestsAt = 0;
    loadNotifications();
    return req;
}
async function sendRequest(btn) {
    const o = reserveOpts;
    if (!o || !checkoutService) return;
    // The meeting place is also the destination on the live tracking map. A misspelled city is offered a correction, and an address
    // the map cannot find at all is flagged, so nobody ends up following a map with no destination without knowing it.
    if (!(await confirmPlace(checkoutPicker, document.getElementById("coLocation"), { what: "meeting place", carry: "Send the request anyway? Live tracking will not be able to show where the provider is heading." }))) {
        btn.disabled = false; delete btn.dataset.busy; syncCheckout();
        return;
    }
    if (document.getElementById("coLocation")) o.location = document.getElementById("coLocation").value.trim();       // it may have just been corrected
    const label = btn.textContent;
    btn.disabled = true; btn.dataset.busy = "1"; btn.textContent = "Sending request\u2026";
    try {
        const place = (checkoutPicker && checkoutPicker.coords()) || await geocode(o.location);   // the pinned spot, or the typed address looked up
        showRequestSent(await createRequest(checkoutService, { ...o, ...(place || {}) }));
    } catch (e) {
        btn.disabled = false; delete btn.dataset.busy; btn.textContent = label; syncCheckout();
        showError(e.message);
    }
}
function showRequestSent(req) {
    document.getElementById("checkoutTitle").textContent = "Request sent";
    const rows = [["Service", `${req.service} with ${req.provider}`], ["Requested for", req.when], ["Where", req.location], ["Status", `Waiting for ${req.provider} to answer`]];
    document.getElementById("checkoutBody").innerHTML = `
                <div class="profile-details">${rows.map(([l, v]) => `
                    <div class="profile-row"><span class="profile-label">${l}</span><div class="profile-value">${escapeHtml(v)}</div></div>`).join("")}
                </div>
                <p class="dash-sub">${escapeHtml(req.provider)} will accept or decline your request and you will get a notification either way. Nothing has been booked or charged yet. If they accept, the job appears under Services I hired.</p>
                <div class="service-actions">
                    <button type="button" class="provider-submit-button" id="reqSentView">View my requests</button>
                    <button type="button" class="dash-button" id="reqSentHome">Back to services</button>
                </div>`;
    document.getElementById("reqSentView").onclick = () => { histTab = "requests"; renderHistory(); showAppPage(historyPage); };
    document.getElementById("reqSentHome").onclick = () => showMainPage();
    document.getElementById("checkoutTitle").focus();
}

let trackItem = null, trackSnap = null, trackES = null, trackPoll = null, trackStart = 0;

function meters(a, b) {
    const R = 6371000, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
}




let trkMap = null, trkBox = null, trkMe = null, trkDest = null, trkTrail = null, trkIcons = null, trkCust = null, trkBase = null, trkRoute = null;
let trackFrom = "history", custShare = null;
let trkAuto = true, trkFitted = false, trkPts = [], trkTilesFailed = false;
let trkGeoDest = null, trkGeoDone = false, trkGeoBusy = false, trkGeoFix = null, trkPreview = null, trkFound = null;
const TRK_PIN = '<svg viewBox="0 0 24 32" width="30" height="40" aria-hidden="true">' +
    '<path d="M12 .75C5.8.75.75 5.7.75 11.8.75 20 12 31.25 12 31.25S23.25 20 23.25 11.8C23.25 5.7 18.2.75 12 .75z"/>' +
    '<circle cx="12" cy="11.8" r="4.4"/></svg>';
const trkCalm = window.matchMedia("(prefers-reduced-motion: reduce)");



function resetTrackMap() {
    if (trkMe) { cancelAnimationFrame(trkMe._raf); trkMe.remove(); }
    if (trkDest) trkDest.remove();
    if (trkTrail) trkTrail.remove();
    if (trkCust) { cancelAnimationFrame(trkCust._raf); trkCust.remove(); }
    if (trkBase) trkBase.remove();
    if (trkRoute) trkRoute.remove();
    trkMe = trkDest = trkTrail = trkCust = trkBase = trkRoute = null;
    trkAuto = true; trkFitted = false; trkPts = []; trkTilesFailed = false;
    trkMap.setView([MAP_DEFAULT.lat, MAP_DEFAULT.lng], MAP_DEFAULT.zoom, { animate: false });
}

function initTrackMap() {
    const slot = document.getElementById("trkMapSlot");
    if (typeof L === "undefined") {
        trkMap = trkBox = null;
        slot.innerHTML = '<p class="trk-map-msg">The map could not load. Check your connection. Distance and arrival time still update beside it.</p>';
        return;
    }
    if (trkMap) {
        trkBox.setAttribute("aria-label", slot.dataset.label);
        slot.appendChild(trkBox);
        resetTrackMap();
        trkMap.invalidateSize();
        return;
    }
    const box = trkBox = document.createElement("div");
    box.className = "trk-map"; box.id = "trkMap"; box.setAttribute("role", "region");
    box.setAttribute("aria-label", slot.dataset.label);
    slot.appendChild(box);

    trkMap = L.map(box, { scrollWheelZoom: false }).setView([MAP_DEFAULT.lat, MAP_DEFAULT.lng], MAP_DEFAULT.zoom);
    trkMap.on("focus", () => trkMap.scrollWheelZoom.enable());
    trkMap.on("blur", () => trkMap.scrollWheelZoom.disable());


    const tiles = voyager().addTo(trkMap);
    tiles.on("tileerror", () => { trkTilesFailed = true; });
    addMapFullscreen(trkMap, { frame: box });

    trkIcons = {
        me: L.divIcon({ className: "trk-marker", html: '<span class="trk-pulse"></span><span class="trk-dot"></span>', iconSize: [24, 24], iconAnchor: [12, 12] }),
        dest: L.divIcon({ className: "map-pin trk-dest", html: TRK_PIN, iconSize: [30, 40], iconAnchor: [15, 40] }),
        you: L.divIcon({ className: "", html: '<span class="trk-who"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
        client: L.divIcon({ className: "", html: '<span class="trk-who client"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
        base: L.divIcon({ className: "", html: '<span class="trk-who base"></span>', iconSize: [18, 18], iconAnchor: [9, 9] })
    };


    const moved = () => {
        if (!trkAuto) return;
        trkAuto = false;
        document.getElementById("trkFit").hidden = false;
    };
    trkMap.on("dragstart", moved);
    box.addEventListener("dblclick", moved);
    box.addEventListener("wheel", () => { if (trkMap && trkMap.scrollWheelZoom.enabled()) moved(); }, { passive: true });
    box.addEventListener("keydown", e => { if (/^(Arrow|Page|\+|-|=)/.test(e.key)) moved(); });
    box.addEventListener("touchstart", e => { if (e.touches.length > 1) moved(); }, { passive: true });
    const zoom = box.querySelector(".leaflet-control-zoom");
    if (zoom) zoom.addEventListener("click", moved);



    if (window.ResizeObserver) {
        new ResizeObserver(() => { if (!trkMap) return; trkMap.invalidateSize(); fitTrack(false); }).observe(box);
    }
}


function glide(marker, to) {
    cancelAnimationFrame(marker._raf);
    const from = marker.getLatLng(), end = L.latLng(to);
    if (trkCalm.matches || from.equals(end) || from.distanceTo(end) > 2000) return marker.setLatLng(end);
    const t0 = performance.now(), ms = 1500;
    const step = now => {
        const k = Math.min(1, (now - t0) / ms);
        marker.setLatLng([from.lat + (end.lat - from.lat) * k, from.lng + (end.lng - from.lng) * k]);
        if (k < 1) marker._raf = requestAnimationFrame(step);
    };
    marker._raf = requestAnimationFrame(step);
}



function fitTrack(force) {
    if (!trkMap || !trkPts.length || !trkMap.getSize().x) return;
    if (!force && !trkAuto) return;
    const bounds = L.latLngBounds(trkPts), pad = L.point(48, 48);
    const zoom = Math.min(trkMap.getBoundsZoom(bounds, false, pad), 17);
    if (force || !trkFitted || !trkMap.getBounds().contains(bounds) || zoom > trkMap.getZoom()) {
        trkMap.fitBounds(bounds, { padding: pad, maxZoom: 17 });
        trkFitted = true;
    }
}


function drawTrack() {
    const t = trackSnap;
    if (!trkMap || !t) return;
    const ll = p => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) ? [Number(p.lat), Number(p.lng)] : null;
    const dest = ll(trkPreview) || ll(t.destination) || ll(trkGeoDest), last = ll(t.last);
    const path = (t.crumbs || []).map(ll).filter(Boolean);
    if (last && !(path.length && path[path.length - 1][0] === last[0] && path[path.length - 1][1] === last[1])) path.push(last);

    if (path.length > 1) {
        if (trkTrail) trkTrail.setLatLngs(path);
        else trkTrail = L.polyline(path, { className: "trk-trail", weight: 5, opacity: .9, lineCap: "round", lineJoin: "round" }).addTo(trkMap);
    }
    const role = trkRole(), tip = (label, dy) => ({ permanent: true, direction: "top", offset: [0, dy], className: "trk-tip", opacity: .95 });

    // 1. The provider: their live position, or (until they share it) the rough area they work from.
    if (last) {
        if (trkMe) glide(trkMe, last);
        else trkMe = L.marker(last, { icon: trkIcons.me, title: role === "provider" ? "You, live position" : `${trackItem.provider}, live position`, keyboard: false, zIndexOffset: 1000 })
            .addTo(trkMap).bindTooltip(role === "provider" ? "You" : "Provider", tip("", -14));
    }
    const base = !last ? ll(t.providerBase) : null;
    if (base) {
        if (trkBase) trkBase.setLatLng(base);
        else trkBase = L.marker(base, { icon: trkIcons.base, title: role === "provider" ? "Your area, not live yet" : "Provider's area, not live yet", keyboard: false, zIndexOffset: 500 })
            .addTo(trkMap).bindTooltip(role === "provider" ? "Your area" : "Provider's area", tip("", -12));
    } else if (trkBase) { trkBase.remove(); trkBase = null; }

    // 2. The customer: their own phone while they are sharing it (instant), otherwise the last position the server has.
    const own = role === "customer" && custShare && custShare.id === trackItem.id ? custShare.pos : null;
    const cust = ll(own) || ll(t.customer);
    if (cust) {
        if (trkCust) glide(trkCust, cust);
        else trkCust = L.marker(cust, { icon: role === "provider" ? trkIcons.client : trkIcons.you, title: role === "provider" ? "Client, live position" : "You", keyboard: false, zIndexOffset: 900 })
            .addTo(trkMap).bindTooltip(role === "provider" ? "Client" : "You", tip("", -12));
    } else if (trkCust) { cancelAnimationFrame(trkCust._raf); trkCust.remove(); trkCust = null; }

    // 3. The destination: the service venue.
    if (dest) {
        if (trkDest) trkDest.setLatLng(dest);
        else trkDest = L.marker(dest, { icon: trkIcons.dest, title: `Destination: ${trackItem.location}`, keyboard: false, zIndexOffset: 700 })
            .addTo(trkMap).bindTooltip("Destination", tip("", -38));
    }

    // A dashed line from the provider to the venue shows what is left of the trip.
    const from = last || base;
    if (from && dest) {
        if (trkRoute) trkRoute.setLatLngs([from, dest]);
        else trkRoute = L.polyline([from, dest], { className: "trk-route", weight: 3, opacity: .7, dashArray: "6 8", interactive: false }).addTo(trkMap);
    } else if (trkRoute) { trkRoute.remove(); trkRoute = null; }

    trkPts = [...path, ...(base ? [base] : []), ...(dest ? [dest] : []), ...(cust ? [cust] : [])];
    fitTrack(false);
}

function stopTracking() {
    stopCustShare(true);                      // leaving the page, or the job ending, ends the customer's sharing and erases their last position
    if (trackES) trackES.close();
    trackES = null;
    clearInterval(trackPoll);
    trackPoll = null;
}

function startTrackPolling(id) {
    if (trackPoll) return;
    trackPoll = setInterval(async () => { try { applyTrack(await API.get(`/bookings/${id}/track`)); } catch (e) { } }, 4000);
}

async function startTrackStream(id) {
    try {
        const { ticket } = await API.post(`/bookings/${id}/track/ticket`);
        if (!trackItem || trackItem.id !== id || !trackingPage.classList.contains("active") || trackES) return;   // user already left
        trackES = new EventSource(API.sseUrl(`/bookings/${id}/track/stream`, ticket));
        trackES.addEventListener("track", e => applyTrack(JSON.parse(e.data)));
        trackES.addEventListener("end", () => { stopTracking(); loadHistory(); });
        trackES.onerror = () => {
            if (!trackES) return;
            trackES.close(); trackES = null;
            startTrackPolling(id);
        };
    } catch (e) { if (trackItem && trackItem.id === id) startTrackPolling(id); }
}

// Which side is looking? The server says so in every snapshot (customer until it has).
const trkRole = () => (trackSnap && trackSnap.role) || "customer";

/* The customer shares their own position while this page is open: it is posted to the server (the provider sees it on the same map)
   and drawn straight away from the phone, so the customer's own marker never lags. */
function stopCustShare(clear) {
    const was = custShare;
    if (was) { navigator.geolocation.clearWatch(was.watchId); clearInterval(was.beat); }
    custShare = null;
    if (was && clear) API.del(`/bookings/${was.id}/location`).catch(() => { });
}
function startCustShare(id) {
    if (!navigator.geolocation) return toast("This device cannot share its location.");
    stopCustShare(false);
    const mine = { id, last: 0, watchId: 0, beat: 0, pos: null };
    const post = () => {
        if (!mine.pos || custShare !== mine) return;
        mine.last = Date.now();
        API.post(`/bookings/${id}/location`, mine.pos).catch(e => { if (e.status === 404 || e.status === 409) stopCustShare(false); });
    };
    mine.watchId = navigator.geolocation.watchPosition(pos => {
        mine.pos = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        drawTrack(); updateShareUI();
        if (Date.now() - mine.last >= 4000) post();
    }, err => {
        if (err.code === 1) { toast("Location access was denied. Allow it in your browser to share your location."); stopCustShare(false); updateShareUI(); }
        else if (!mine.warned) { mine.warned = true; toast("Your location is not available right now. Sharing continues when it is back."); }
    }, { enableHighAccuracy: true, maximumAge: 3000 });
    mine.beat = setInterval(() => { if (Date.now() - mine.last >= 8000) post(); }, 4000);    // standing still sends no new GPS event
    custShare = mine;
    updateShareUI();
}
function updateShareUI() {
    const btn = document.getElementById("trkShare"), note = document.getElementById("trkShareNote");
    if (!btn || !trackItem || !trackSnap) return;
    const ongoing = trackSnap.status === "Ongoing", role = trkRole();
    const on = role === "provider" ? !!(sharing && sharing.id === trackItem.id) : !!(custShare && custShare.id === trackItem.id);
    btn.hidden = !ongoing;
    btn.textContent = on ? "Stop sharing my location" : "Share my location";
    if (!ongoing) { note.textContent = ""; return; }
    if (role === "provider") {
        const c = trackSnap.customer, age = c ? Math.round((c.ageSeconds || 0) + (Date.now() - trackSnap.at) / 1000) : null;
        note.textContent = (on ? "Your location is shared with the client while this job is ongoing. " : "Share your location so the client can follow you to the venue. ")
            + (c ? `The client's location was updated ${age}s ago.` : "The client has not shared their location.");
    } else {
        note.textContent = on ? `Your location is shared with ${trackItem.provider} while this job is ongoing, so they can find you. Sharing stops when you leave this page.`
            : `Share your location so ${trackItem.provider} can see where you are, not only the venue.`;
    }
}
document.addEventListener("click", e => {
    const b = e.target.closest("#trkShare");
    if (!b || !trackItem) return;
    if (trkRole() === "provider") { toggleShare(trackItem.id); updateShareUI(); }
    else if (custShare && custShare.id === trackItem.id) { stopCustShare(true); drawTrack(); updateShareUI(); }
    else startCustShare(trackItem.id);
});

async function openTracking(item, from) {
    stopTracking();
    trackFrom = from || "history";
    trackItem = item; trackSnap = null; trackStart = 0;
    trkGeoDest = null; trkGeoDone = trkGeoBusy = false; trkGeoFix = trkPreview = trkFound = null;
    document.getElementById("trackSub").textContent = trackFrom === "jobs" ? `${item.service} for ${item.customer}` : `${item.service} with ${item.provider}`;
    buildTracking();
    showAppPage(trackingPage);
    if (trkMap) trkMap.invalidateSize();
    try { applyTrack(await API.get(`/bookings/${item.id}/track`)); }
    catch (e) { toast(e.message); return; }
    if (trackItem !== item || item.status !== "Ongoing") return;
    startTrackStream(item.id);
    // So that everyone is on the map, each side starts sharing when this page opens. The browser asks first; a person who
    // blocked location is left alone and can still use the "Share my location" button later.
    let allowed = true;
    if (navigator.permissions && navigator.permissions.query) {
        try { allowed = (await navigator.permissions.query({ name: "geolocation" })).state !== "denied"; } catch (e) { }
    }
    if (!allowed || trackItem !== item || !navigator.geolocation) return;
    if (trkRole() === "customer") { if (!custShare) startCustShare(item.id); }
    else if (!(sharing && sharing.id === item.id)) { toggleShare(item.id); updateShareUI(); }
}

function buildTracking() {
    const item = trackItem;
    document.getElementById("trackBody").innerHTML = `
                <div class="trk-grid">
                    <div>
                        <div id="trkMapSlot" data-label="Live map: the provider, the client and the service venue at ${escapeHtml(item.location)}"></div>
                        <ul class="trk-legend" id="trkLegend" aria-label="Map legend"></ul>
                        <div class="trk-map-foot">
                            <p class="dash-sub" id="trkNote">Position shared live by the provider's phone.</p>
                            <button type="button" class="dash-button" id="trkFit" hidden>Show everyone</button>
                        </div>
                    </div>
                    <div class="dash-block">
                        <h2 id="trkStatus" aria-live="polite"></h2>
                        <span class="trk-live" id="trkLive"></span>
                        <div class="trk-stats">
                            <div><strong id="trkEta"></strong><span>Arrival</span></div>
                            <div><strong id="trkDist"></strong><span>Away</span></div>
                            <div><strong id="trkSpeed"></strong><span>Speed</span></div>
                        </div>
                        <div class="trk-bar"><span id="trkBar"></span></div>
                        <ol class="trk-steps" id="trkSteps"><li>Confirmed</li><li>On the way</li><li>Arrived</li></ol>
                        <dl class="trk-meta"><dt>Meeting place</dt><dd id="trkVenue">${escapeHtml(item.location)}</dd><dt>Scheduled</dt><dd>${escapeHtml(item.when)}</dd></dl>
                        <div class="trk-fix" id="trkFix" hidden>
                            <button type="button" class="text-link" id="trkFixToggle" aria-expanded="false" aria-controls="trkFixForm">Wrong or misspelled? Change the meeting place</button>
                            <div class="trk-fix-form" id="trkFixForm" hidden>
                                <label for="trkFixInput">Meeting place</label>
                                <input id="trkFixInput" type="text" maxlength="200" autocomplete="street-address" value="${escapeHtml(item.location)}">
                                <div class="trk-fix-row">
                                    <button type="button" class="dash-button" id="trkFixFind">Find on map</button>
                                    <button type="button" class="provider-submit-button" id="trkFixSave" disabled>Use this place</button>
                                </div>
                                <p class="map-status" id="trkFixStatus" role="status" aria-live="polite"></p>
                            </div>
                        </div>
                        <p><span class="pay-chip" id="trkPay"></span></p>
                        <div class="service-actions"><button type="button" class="dash-button" id="trkChat">Message ${escapeHtml(item.provider || item.customer)}</button></div>
                        <div class="trk-share">
                            <button type="button" class="dash-button" id="trkShare" hidden>Share my location</button>
                            <p class="dash-sub" id="trkShareNote"></p>
                        </div>
                    </div>
                </div>`;
    document.getElementById("trkChat").onclick = () => { showMainPage(); openChat(item.providerId, undefined, item.provider); };
    document.getElementById("trkFit").onclick = () => { trkAuto = true; document.getElementById("trkFit").hidden = true; fitTrack(true); };
    wireTrackFix();
    initTrackMap();
}

/* ---- Changing the meeting place while tracking (customer) ----
   Find on map: the text is looked up with the same spelling help as everywhere else and the destination pin PREVIEWS the result.
   Use this place: saved for the booking (the provider is told) and shown to both sides on the live map straight away. */
function trkFixOpen(message, text, found) {
    const form = document.getElementById("trkFixForm"), input = document.getElementById("trkFixInput");
    if (!form || trkRole() !== "customer") return;
    form.hidden = false;
    document.getElementById("trkFixToggle").setAttribute("aria-expanded", "true");
    if (text) input.value = text;
    trkFixStatus(message, !found);
    if (found) { trkFound = { lat: found.lat, lng: found.lng, text: input.value.trim() }; document.getElementById("trkFixSave").disabled = false; }
}
function trkFixStatus(text, bad) {
    const el = document.getElementById("trkFixStatus");
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("error", !!bad);
}
function wireTrackFix() {
    const $ = id => document.getElementById(id), item = trackItem;
    let abort = null;
    $("trkFixToggle").onclick = () => {
        const open = $("trkFixForm").hidden;
        $("trkFixForm").hidden = !open;
        $("trkFixToggle").setAttribute("aria-expanded", String(open));
        if (open) $("trkFixInput").focus();
    };
    $("trkFixInput").addEventListener("input", () => { trkFound = null; $("trkFixSave").disabled = true; });
    $("trkFixInput").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); $("trkFixFind").click(); } });
    $("trkFixFind").onclick = async () => {
        const text = $("trkFixInput").value.trim();
        if (text.length < 3) return trkFixStatus("Type the meeting place first.", true);
        if (abort) abort.abort();
        abort = new AbortController();
        const signal = abort.signal;
        trkFixStatus("Searching\u2026"); trkFound = null; $("trkFixSave").disabled = true;
        showSuggestions($("trkFixStatus"), [], () => { });
        try {
            const r = await resolvePlace(text, signal);
            if (signal.aborted || trackItem !== item) return;
            showSuggestions($("trkFixStatus"), r.fixes, f => { $("trkFixInput").value = f.text; $("trkFixFind").click(); });
            if (!r.hit) return trkFixStatus(r.fixes.length ? "We couldn\u2019t find that place. Did you mean one of these?" : "We couldn\u2019t find that place. Try the city, or a nearby landmark.", true);
            // When the spelling was corrected, the corrected text is what gets saved (and shown in the box): the provider reads it too.
            const fixed = r.kind === "corrected" && r.fixes[0] ? r.fixes[0].text : text;
            if (fixed !== text) $("trkFixInput").value = fixed;
            trkFound = { lat: Number(r.hit.lat), lng: Number(r.hit.lon), text: fixed };
            trkPreview = { lat: trkFound.lat, lng: trkFound.lng };
            if (trkMap) { trkAuto = true; trkFitted = false; }
            drawTrack(); updateTracking();
            $("trkFixSave").disabled = false;
            trkFixStatus(r.kind === "corrected" ? `Showing \u201c${r.fixes[0].to}\u201d (read from \u201c${r.fixes[0].from}\u201d), and the text above is corrected. Press Use this place if that is right.`
                : r.kind === "approx" ? "Showing the nearest area to that address. Press Use this place if that is close enough."
                    : "Found. Press Use this place to save it.");
        } catch (e) { if (e.name !== "AbortError") trkFixStatus("Search failed. Check your connection and try again.", true); }
    };
    $("trkFixSave").onclick = async () => {
        if (!trkFound) return;
        const btn = $("trkFixSave"), found = trkFound;
        btn.disabled = true;
        try {
            const out = await API.patch(`/bookings/${item.id}/destination`, { location: found.text, lat: found.lat, lng: found.lng });
            if (trackItem !== item) return;
            item.location = out.location;
            $("trkVenue").textContent = out.location;
            trkPreview = null; trkGeoDest = null; trkGeoFix = null; trkGeoDone = true; trkFound = null;
            if (trackSnap) trackSnap.destination = out.destination;
            if (trkDest) { trkDest.remove(); trkDest = null; }
            if (trkMap) { trkAuto = true; trkFitted = false; }
            $("trkFixForm").hidden = true;
            $("trkFixToggle").setAttribute("aria-expanded", "false");
            showSuggestions($("trkFixStatus"), [], () => { });
            drawTrack(); updateTracking();
            toast("Meeting place updated. Your provider has been told.", "success");
        } catch (e) { btn.disabled = false; trkFixStatus(e.message, true); }
    };
}

function applyTrack(t) {
    trackSnap = { ...t, at: Date.now() };
    if (trackItem) {
        trackItem.status = t.status;
        if (t.payment) trackItem.payment = { ...t.payment, subtotal: Number(t.payment.subtotal), fee: Number(t.payment.fee), total: Number(t.payment.total) };
    }
    updateTracking();
    drawTrack();



    if (!t.destination && !trkGeoDone && trackItem && trackItem.location) {
        const item = trackItem;
        trkGeoDone = trkGeoBusy = true;
        geocode(item.location).then(place => {
            if (trackItem !== item) return;
            trkGeoBusy = false;
            if (place) {
                trkGeoDest = place; trkGeoFix = place.fix || null;
                if (trkGeoFix) trkFixOpen(`We read \u201c${trkGeoFix.from}\u201d as \u201c${trkGeoFix.to}\u201d and put the pin there. If that is right, press Use this place. If not, correct the text and press Find on map.`, trkGeoFix.text, place);
                updateTracking(); drawTrack();
            } else {
                trkFixOpen("We couldn\u2019t find this address on the map, so there is no destination yet. Check the spelling, or type the city or a nearby landmark, then press Find on map.");
                updateTracking();
            }
        });
    }
    if (t.status !== "Ongoing") { stopTracking(); loadHistory(); }
}


function updateTracking() {
    const t = trackSnap;
    if (!t || !trackItem || !document.getElementById("trkNote")) return;
    const $ = id => document.getElementById(id), step = t.step, done = !!t.done;
    const age = t.last ? Math.round((t.ageSeconds || 0) + (Date.now() - t.at) / 1000) : null;
    const stale = !done && age !== null && age > 15;

    const dest = t.destination || trkGeoDest;
    const dist = t.distanceM != null ? t.distanceM : dest && t.last ? meters(t.last, dest) : null;

    $("trkStatus").textContent = ["Confirmed, getting ready", "On the way", done ? "Job completed" : "Arrived"][step];
    $("trkEta").textContent = step === 2 ? (done ? "Done" : "Here") : t.etaMin != null ? t.etaMin + " min" : step === 0 ? "Soon" : "\u2014";
    $("trkDist").textContent = dist == null ? "\u2014" : step === 2 ? "0 m" : dist >= 1000 ? (dist / 1000).toFixed(1) + " km" : Math.round(dist / 10) * 10 + " m";
    $("trkSpeed").textContent = (step === 1 ? t.speedKmh || 0 : 0) + " km/h";
    const role = trkRole();
    $("trkLive").textContent = done ? "Trip ended" : age === null ? (role === "provider" ? "Waiting for you to share your location" : "Waiting for the provider to share their location")
        : stale ? "Connection lost, showing last known location" : `Live, updated ${age}s ago`;
    $("trkLegend").innerHTML = (role === "provider"
        ? [["#2E6B52", "You (provider)"], ["#D97706", "Client"], ["pin", "Destination"]]
        : [["#2E6B52", "Provider"], ["#2563EB", "You"], ["pin", "Destination"]])
        .concat(!t.last && t.providerBase ? [["#2E6B52", role === "provider" ? "Your area (not live yet)" : "Provider's area (not live yet)", true]] : [])
        .map(([c, l, ring]) => c === "pin" ? `<li><span class="trk-lg-pin" aria-hidden="true">${NEAR_PIN}</span>${l}</li>`
            : `<li><i style="${ring ? `background:transparent;border:2px solid ${c}` : `background:${c}`}"></i>${l}</li>`).join("");
    // Only the customer can change the meeting place, and only until the provider arrives
    $("trkFix").hidden = !(role === "customer" && !done && step < 2);
    const other = role === "provider" ? { id: trackItem.customerId, name: t.customerName || trackItem.customer } : { id: trackItem.providerId, name: trackItem.provider };
    const chat = $("trkChat");
    chat.hidden = !other.id; chat.textContent = "Message " + other.name;
    chat.onclick = () => { showMainPage(); openChat(other.id, undefined, other.name); };
    if (role === "provider") $("trackSub").textContent = `${trackItem.service} for ${t.customerName || trackItem.customer}`;
    updateShareUI();
    $("trkLive").dataset.state = done ? "off" : age === null || stale ? "stale" : "live";
    if (dist != null) trackStart = Math.max(trackStart, dist);
    $("trkBar").style.width = (step === 2 ? 100 : dist != null && trackStart ? Math.round(100 * Math.min(1, Math.max(0, 1 - dist / trackStart))) : 0) + "%";
    [...$("trkSteps").children].forEach((li, i) => li.classList.toggle("done", i <= step));
    $("trkPay").textContent = t.payment ? paymentText({ ...t.payment, total: Number(t.payment.total) }) : "";
    $("trkPay").dataset.state = t.payment ? t.payment.status : "";
    $("trkNote").textContent = trkTilesFailed ? "Map tiles could not load. Distance and arrival time are still live."
        : trkPreview ? "Preview: the pin shows the place you found. Press Use this place to save it."
        : t.destination ? (role === "provider" ? "The map shows your position, the client's (when they share it) and the service venue." : "The map shows the provider's live position, yours (when you share it) and the service venue.")
            : trkGeoDest ? (trkGeoFix ? `The pin is at \u201c${trkGeoFix.to}\u201d, read from the spelling \u201c${trkGeoFix.from}\u201d. Distance is a straight line.` : "The pin comes from the address you entered, so the distance is a straight line.")
                : trkGeoBusy ? "Looking up the address on the map\u2026"
                    : "This address has no map pin, so distance and arrival time are not available.";
}


setInterval(() => {
    if (trackingPage.classList.contains("active")) updateTracking();
    else if (trackES || trackPoll || custShare) stopTracking();
}, 1000);
document.getElementById("trackBack").addEventListener("click", () => {
    stopTracking();
    if (trackFrom === "jobs") return openProviderBookings();
    renderHistory(); showAppPage(historyPage);
});





async function agentReply(request) {
    const thread = chats[AGENT], typing = { who: "bot", typing: true };
    thread.push(typing);
    renderChat();
    let msg;
    try { msg = (await request()).reply; }
    catch (e) { msg = { who: "bot", text: e.message }; }
    if (msg && msg.cards && msg.cards.length) msg.card = msg.cards[msg.cards.length - 1];
    thread[thread.indexOf(typing)] = msg || { who: "bot", text: "I could not do that right now. Please try again." };
    renderChat();
    agentRefresh(msg && msg.refresh);
}

// Screens the assistant just changed data for
function agentRefresh(list) {
    (list || []).forEach(k => {
        if (k === "bookings") loadHistory().then(renderHistory).catch(() => { });
        else if (k === "requests") { myRequestsAt = 0; if (histTab === "requests") loadMyRequests(); }
        else if (k === "cart") loadCart();
        else if (k === "notifications") loadNotifications();
        else if (k === "chats") loadChatList();
        else if (k === "catalog") loadCatalog();
        else if (k === "dashboard" && isProvider) loadProviderDashboard();
        else if (k === "profile") API.get("/me").then(me => applyProfile(me.profile)).catch(() => { });
    });
}

function agentRespond(text) {

    const history = chats[AGENT].filter(m => !m.typing && m.text).slice(0, -1).slice(-10)
        .map(m => ({ role: m.who === "me" ? "user" : "bot", text: m.text }));
    return agentReply(() => API.post("/assistant/chat", { message: text, history, autoApprove: agentAuto.checked, ...(near.origin ? { location: near.origin } : {}) }));
}

function msgHtml(m, i) {
    if (typeof m === "string") m = { who: "me", text: m };
    const pics = (m.images || []).length ? `<div class="msg-images">${m.images.map((u, n) => `<a href="${escapeHtml(u)}" target="_blank" rel="noopener"><img src="${escapeHtml(u)}" alt="Photo ${n + 1}" loading="lazy"></a>`).join("")}</div>` : "";
    if (m.who === "me") return `<div class="msg">${m.text ? `<span>${escapeHtml(m.text)}</span>` : ""}${pics}</div>`;
    if (m.typing) return '<p class="msg bot typing" role="status" aria-label="Assistant is typing"><span></span><span></span><span></span></p>';
    const steps = m.steps ? `<ul class="agent-steps">${m.steps.map(s => `<li><i data-lucide="check"></i>${escapeHtml(s)}</li>`).join("")}</ul>` : "";
    return `<div class="msg bot">${steps}${m.text ? `<p>${escapeHtml(m.text)}</p>` : ""}${pics}${(m.cards || (m.card ? [m.card] : [])).map(c => cardHtml(c, i)).join("")}</div>`;
}
function cardHtml(c, i) {
    const row = (l, v) => `<div class="sum-row"><span>${l}</span><span>${escapeHtml(v)}</span></div>`;
    if (c.type === "book") {
        const s = serviceCatalog.find(x => x.id === c.serviceId);
        if (!s) return "";
        const q = quote(s, c.qty), cash = c.method === "cash";
        const actions = c.state === "proposed"
            ? `<div class="row-actions"><button type="button" class="dash-button" data-card-act="confirm" data-mi="${i}">${cash ? "Send request" : "Review and send"}</button><button type="button" class="dash-button" data-card-act="cancel" data-mi="${i}">Cancel</button></div>`
            : `<span class="pay-chip">${{ done: "Request sent", handoff: "Opened the request form", cancelled: "Cancelled" }[c.state]}</span>`;
        return `<div class="agent-card">${row("Service", s.name)}${row("When", c.whenLabel)}${row("Where", mockUserProfile.location)}${row("Pay with", PAY_METHODS[c.method][0])}${row("Estimated total", peso(q.total))}${actions}</div>`;
    }
    if (c.type === "results") return `<div class="agent-card">${c.ids.map(id => {
        const s = serviceCatalog.find(x => x.id === id);
        if (!s) return "";
        return `<div class="sum-row"><span>${escapeHtml(s.name)}<br><small class="service-meta">${escapeHtml(s.provider)}, ${s.rating.toFixed(1)}, ${peso(s.price)} ${s.unit}</small></span><button type="button" class="dash-button" data-card-act="propose" data-sid="${id}">Book</button></div>`;
    }).join("")}</div>`;
    if (c.type === "confirm") {
        const aid = escapeHtml(c.actionId);
        const actions = c.state === "proposed"
            ? `<div class="row-actions"><button type="button" class="dash-button" data-card-act="do" data-mi="${i}" data-aid="${aid}">Confirm</button><button type="button" class="dash-button" data-card-act="skip" data-mi="${i}" data-aid="${aid}">Cancel</button></div>`
            : `<span class="pay-chip">${{ done: "Done", cancelled: "Cancelled", failed: "Could not complete" }[c.state] || ""}</span>`;
        return `<div class="agent-card"><p class="agent-card-title">${escapeHtml(c.title)}</p>${(c.rows || []).map(([l, v]) => row(l, v)).join("")}${actions}</div>`;
    }
    if (c.type === "nearby") return `<div class="agent-card">${(c.items || []).map(s => `<div class="sum-row"><span>${escapeHtml(s.name)}<br><small class="service-meta">${escapeHtml(s.provider)}, ${Number(s.rating).toFixed(1)}, ${peso(s.price)} ${escapeHtml(s.unit)}, ${nearKm(s.distanceKm, s.approx)}</small></span><button type="button" class="dash-button" data-card-act="propose" data-sid="${s.id}">Book</button></div>`).join("")}</div>`;
    if (c.type === "track") return `<div class="agent-card"><div class="row-actions"><button type="button" class="dash-button" data-card-act="track" data-ref="${escapeHtml(c.ref)}">Open live map</button></div></div>`;
    return "";
}

chatMessages.setAttribute("role", "log");
chatMessages.addEventListener("click", async function (event) {
    const b = event.target.closest("[data-card-act]");
    if (!b) return;
    const act = b.dataset.cardAct, thread = chats[chatWith], m = thread[Number(b.dataset.mi)];

    if (act === "do" || act === "skip") {
        const cards = (m && (m.cards || (m.card ? [m.card] : []))) || [];
        const c = cards.find(x => x && x.actionId === b.dataset.aid);
        if (!c || c.state !== "proposed") return;
        if (act === "skip") { c.state = "cancelled"; return renderChat(); }
        b.disabled = true;
        try {
            const out = (await API.post("/assistant/confirm", { actionId: c.actionId })).reply;
            c.state = "done";
            thread.push(out);
            renderChat();
            agentRefresh(out.refresh);
        } catch (e) {
            c.state = "failed";
            thread.push({ who: "bot", text: e.message });
            renderChat();
        }
        return;
    }
    if (act === "propose") return agentReply(() => API.post("/assistant/propose", { serviceId: Number(b.dataset.sid) }));
    if (act === "track") { const item = mockHistory.find(h => h.ref === b.dataset.ref); return item && openTracking(item); }

    const c = m && m.card, s = c && serviceCatalog.find(x => x.id === c.serviceId);
    if (!c || !s) return;
    if (act === "cancel") { c.state = "cancelled"; return renderChat(); }
    if (c.method === "cash" && mockUserProfile.location) {

        try {
            const req = await createRequest(s, { location: mockUserProfile.location, date: c.date, time: c.time, qty: c.qty, method: "cash", ...(mockUserProfile.pin || {}) });
            c.state = "done";
            thread.push({ who: "bot", text: `Request sent to ${s.provider} for ${req.when}. They will accept or decline it and you will get a notification. Nothing is booked or charged until they accept.` });
        } catch (e) {
            thread.push({ who: "bot", text: e.message });
        }
        return renderChat();
    }

    c.state = "handoff"; renderChat();
    openCheckout(s, { date: c.date, time: c.time, qty: c.qty, method: c.method });
});
document.getElementById("chatChips").innerHTML = ["Plumber near me, book tomorrow 9am", "Cheapest cleaning near me under \u20b11000", "Show my bookings", "Where is my provider?"]
    .map(t => `<button type="button">${escapeHtml(t)}</button>`).join("");
document.getElementById("chatChips").addEventListener("click", e => {
    const b = e.target.closest("button");
    if (b) { chatInput.value = b.textContent; document.getElementById("chatForm").requestSubmit(); }
});

const agentAuto = document.getElementById("agentAuto");
try { agentAuto.checked = localStorage.getItem("sl-agent-auto") === "1"; } catch (e) { }
agentAuto.addEventListener("change", () => { try { localStorage.setItem("sl-agent-auto", agentAuto.checked ? "1" : "0"); } catch (e) { } });

function profileComplete() {
    return profileFields.filter(field => !field.optional).every(field => String(mockUserProfile[field.key]).trim() !== "");
}




const infoPages = {
    "how-it-works": ["Find, hire and review a service in four steps.", [
        ["1. Search", "Browse categories or search for the service you need."],
        ["2. Compare", "Open a service to see its price, rating, skills and availability."],
        ["3. Hire", "Hire the provider, or ask them a question first through chat."],
        ["4. Review", "After the job is finished, rate the provider or report a problem."]]],
    "help": ["Answers to common questions.", [
        ["How do I hire a provider?", "Open a service from the directory, then press Hire on its page."],
        ["How do I pay?", "Pay the provider in cash after the job. GCash, Maya and card are shown at checkout, but online payments aren\u2019t working currently."],
        ["Can I cancel a hire?", "Message the provider through chat before the job starts to agree on a cancellation."],
        ["How do I become a provider?", "Log in, press Become a provider and complete your profile."],
        ["My service is not listed", "Use Request Service in the footer and we will notify you when a provider offers it."]]],
    "safety": ["Simple habits for safer hiring.", [
        ["Verify the provider", "Check ratings, reviews and the skills listed on the service page."],
        ["Keep chats in the app", "Use chat to agree on price and schedule so there is a record."],
        ["Stay safe at home", "For first jobs, have another person present and share the schedule with them."],
        ["Report problems", "After a job, use Report in your History to flag unsafe or unfair behavior."]]],
    "contact": ["We usually reply within one business day.", [
        ["Email", "support@skilllink.example"],
        ["Phone", "+63 82 555 0100"],
        ["Address", "Surigao City, Caraga Region"],
        ["Hours", "Monday to Saturday, 8:00 AM to 6:00 PM"]]],
    "about": ["Local services, made easy to find.", [
        ["Who we are", "SkillLink is a local services marketplace. It connects people who need a job done with skilled, independent providers in their community, from everyday repairs to specialized skills."],
        ["Our mission", "Every problem has a solution, and the right person to solve it should be easy to find."],
        ["For customers", "Browse or search services, compare prices, ratings and skills, then hire in a few taps. Chat with the provider first if you have questions, and follow them on a live map while they are on the way."],
        ["For providers", "Create a profile, list the services you offer and set your own price. Manage your bookings in one place and see which services people are asking for the most."],
        ["Payments", "Pay in cash after the job. Online payments (GCash, Maya and card) aren\u2019t working currently."],
        ["Reviews and safety", "Ratings and reviews help you choose with confidence. You can report a problem after a job, and abusive language is filtered from chat and reviews."],
        ["Can't find a service?", "Use Request Service and we will notify you when a provider offers it."],
        ["Created", "2026, in Surigao del Norte."]]],
    "terms": ["Last updated October 1, 2026.", [
        ["1. Using Skill Link", "You must be 18 or older and provide accurate account information."],
        ["2. Hiring and payment", "Skill Link connects you with providers. Agreements and payments are between you and the provider."],
        ["3. Provider conduct", "Providers must describe their services honestly and complete the work they accept."],
        ["4. Reviews and reports", "Ratings must reflect your real experience. Abuse of reports may lead to account removal."],
        ["5. Changes", "We may update these terms. Continued use means you accept the changes."]]],
    "privacy": ["Last updated October 1, 2026.", [
        ["Information we collect", "Your name, age, contact number, email address and location."],
        ["How we use it", "To show your profile to providers you hire and to match you with services."],
        ["Sharing", "We share your contact details only with providers you choose to hire or message."],
        ["Your choices", "You can edit your information anytime from your profile page."],
        ["Questions", "Send privacy questions to support@skilllink.example."]]]
};

/* ---------- About page: team ---------- */
// Edit this list to change the team. Photos live in public/images (served at /public/images/...).
const TEAM = [
    {
        name: "Cj Banluta", role: "Full-stack Developer",
        bio: "Builds and maintains SkillLink, from the screens you tap to the server behind them.",
        photo: "a6ec0905-14a7-43bd-bbbb-cb32351f62a9.jpg",
        facebook: "https://www.facebook.com/cj.e.banluta.2024",
        instagram: "https://www.instagram.com/burgersbeforeavengers3000?rpxt=MWNxajIzbHd0ZXgzbw=="
    },
    {
        name: "Ester Cordovez", role: "Researcher",
        bio: "Helped research, plan and shape SkillLink around what customers and providers need.",
        photo: "6e7fe31d-1e96-45e1-8525-39e24a6d768a.jpg",
        facebook: "https://www.facebook.com/str.crdvz",
        instagram: "https://www.instagram.com/_eystr_?dlrf=MTBhbmNhbXp0YXEwMA=="
    }
];
const SOCIAL = {
    facebook: {
        label: "Facebook", host: /^(www\.|m\.)?facebook\.com$/,
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/></svg>'
    },
    instagram: {
        label: "Instagram", host: /^(www\.)?instagram\.com$/,
        icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><path d="M17.5 6.5h.01"/></svg>'
    }
};
// only real https links on the expected site are ever rendered
function socialLink(member, key) {
    const net = SOCIAL[key];
    let u = null;
    try { u = new URL(member[key]); } catch (e) { }
    if (!u || u.protocol !== "https:" || !net.host.test(u.hostname)) return "";
    return `<a class="team-social-link" href="${escapeHtml(u.href)}" target="_blank" rel="noopener noreferrer"
                aria-label="${escapeHtml(member.name)} on ${net.label} (opens in a new tab)">${net.icon}<span>${net.label}</span></a>`;
}
// Where the photo might be: /public/images (project folder) or /images (how Vite/Vercel serve public/),
// with the file's own extension first, then other common ones in case the name was typed differently.
function photoCandidates(file) {
    const m = /^(.*?)(\.[A-Za-z0-9]+)?$/.exec(String(file));
    const base = m[1], own = m[2] || "";
    const exts = [own, ".jpg", ".jpeg", ".png", ".webp", ".JPG", ".JPEG", ".PNG"].filter((e, i, a) => e && a.indexOf(e) === i);
    const out = [];
    for (const ext of exts) for (const dir of ["/public/images/", "/images/"]) out.push(dir + base + ext);
    return out;
}
function renderTeam() {
    return `<h2 class="about-heading">Meet the team</h2>
                <div class="team-grid">${TEAM.map(m => {
        const initials = m.name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
        const tries = photoCandidates(m.photo);
        return `<article class="team-card">
                        <div class="team-photo">
                            <span class="team-initials" aria-hidden="true">${escapeHtml(initials)}</span>
                            <img class="team-img" src="${escapeHtml(tries[0])}" data-next="${escapeHtml(JSON.stringify(tries.slice(1)))}"
                                alt="Photo of ${escapeHtml(m.name)}" loading="lazy" decoding="async">
                        </div>
                        <div>
                            <h3 class="team-name">${escapeHtml(m.name)}</h3>
                            <p class="team-role">${escapeHtml(m.role)}</p>
                            <p class="team-bio">${escapeHtml(m.bio)}</p>
                        </div>
                        <div class="team-social">${socialLink(m, "facebook")}${socialLink(m, "instagram")}</div>
                    </article>`;
    }).join("")}</div>`;
}
// image errors do not bubble, so listen in the capture phase: try the next candidate, then show initials
document.getElementById("infoBody").addEventListener("error", event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.classList.contains("team-img")) return;
    let next = [];
    try { next = JSON.parse(img.dataset.next || "[]"); } catch (e) { }
    if (next.length) { const url = next.shift(); img.dataset.next = JSON.stringify(next); img.src = url; return; }
    img.hidden = true;                                           // nothing worked: the initials behind it show instead
}, true);

let footerReturn = "landing";

document.getElementById("reqCategory").innerHTML =
    '<option value="">Select category</option>' +
    serviceCategories.map(category => `<option>${escapeHtml(category)}</option>`).join("");

function openFooterPage(key, title) {
    if (key === "browse") return showMainPage();

    if (key === "request") {
        document.getElementById("requestStatus").hidden = true;
        return showAppPage(requestServicePage);
    }

    const [sub, rows] = infoPages[key];
    document.getElementById("infoTitle").textContent = title;
    document.getElementById("infoSub").textContent = sub;
    document.getElementById("infoBody").innerHTML = `<div class="profile-details">${rows.map(([label, text]) => `
                <div class="profile-row">
                    <span class="profile-label">${escapeHtml(label)}</span>
                    <div class="profile-value">${escapeHtml(text)}</div>
                </div>`).join("")}</div>`;
    if (key === "about") document.getElementById("infoBody").insertAdjacentHTML("beforeend", renderTeam());
    showAppPage(infoPage);
}

document.querySelector("footer").addEventListener("click", function (event) {
    const link = event.target.closest("[data-footer]");
    if (!link) return;

    event.preventDefault();
    footerReturn = footerMain.style.display === "flex" ? "main" : "landing";
    openFooterPage(link.dataset.footer, link.textContent.trim());
});

document.querySelectorAll("[data-footer-back]").forEach(button => {
    button.addEventListener("click", () => footerReturn === "main" ? showMainPage() : showLandingPage());
});

document.getElementById("requestServiceForm").addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!isLoggedIn()) return showLoginForm();

    const form = this;
    try {
        await API.post("/service-requests", {
            name: document.getElementById("reqName").value.trim(),
            category: document.getElementById("reqCategory").value,
            budget: Number(document.getElementById("reqBudget").value) || 0,
            location: document.getElementById("reqLocation").value.trim(),
            description: document.getElementById("reqDescription").value.trim()
        });
    } catch (e) {
        toast(e.message);
        return;
    }
    loadNotifications();
    form.reset();
    document.getElementById("requestStatus").hidden = false;
});

const slRoot = document.documentElement;
const slThemeBtn = document.getElementById("themeToggle");

function applyTheme(theme, save) {
    slRoot.dataset.theme = theme;
    slThemeBtn.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");
    if (save) { try { localStorage.setItem("sl-theme", theme); } catch (e) { } }
}
applyTheme(slRoot.dataset.theme, false);
slThemeBtn.addEventListener("click", () => applyTheme(slRoot.dataset.theme === "dark" ? "light" : "dark", true));


(function () {
    const header = document.querySelector("header");
    const btn = document.getElementById("menuButton");
    const menu = document.getElementById("mobileMenu");
    const closeBtn = document.getElementById("menuClose");
    const actions = {
        profile: () => openProfilePage(),
        cart: () => document.getElementById("cartButton").click(),
        history: () => openHistory(),
        provider: () => providerButton.click(),
        theme: () => slThemeBtn.click(),
        logout: () => logoutButton.click()
    };
    const isOpen = () => menu.classList.contains("is-open");
    function setOpen(open) {
        menu.classList.toggle("is-open", open);
        menu.setAttribute("aria-hidden", String(!open));
        document.documentElement.classList.toggle("menu-lock", open); // stop the page scrolling behind the menu
        btn.setAttribute("aria-expanded", String(open));
        btn.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    }
    function syncMenu() {
        document.getElementById("menuAvatar").textContent = userAvatar.textContent;
        document.getElementById("menuProfileLabel").textContent = userAvatar.title && userAvatar.title !== "User" ? userAvatar.title : "Profile";
        document.getElementById("menuProviderLabel").textContent = providerButton.textContent;
        document.getElementById("menuThemeLabel").textContent = slRoot.dataset.theme === "dark" ? "Light mode" : "Dark mode";
    }
    btn.addEventListener("click", () => { syncMenu(); setOpen(true); closeBtn.focus({ preventScroll: true }); });
    closeBtn.addEventListener("click", () => { setOpen(false); btn.focus({ preventScroll: true }); });
    menu.addEventListener("click", function (event) {
        const item = event.target.closest("[data-menu]");
        if (!item) return;
        setOpen(false);
        actions[item.dataset.menu]();
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && isOpen()) { setOpen(false); btn.focus({ preventScroll: true }); } });
    window.matchMedia("(min-width: 720px)").addEventListener("change", e => { if (e.matches) setOpen(false); });

    const sync = () => { const on = isLoggedIn(); header.classList.toggle("signed-in", on); if (!on) setOpen(false); };
    new MutationObserver(sync).observe(loggedInHeader, { attributes: true, attributeFilter: ["style"] });
    sync();
})();


function hidePasswords() {
    document.querySelectorAll(".pw-toggle").forEach(btn => {
        btn.classList.remove("is-shown");
        btn.setAttribute("aria-label", "Show " + btn.dataset.name);
        btn.parentElement.querySelector("input").type = "password";
    });
}
document.querySelectorAll(".pw-toggle").forEach(btn => {
    btn.addEventListener("click", () => {
        const input = btn.parentElement.querySelector("input");
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.classList.toggle("is-shown", show);
        btn.setAttribute("aria-label", (show ? "Hide " : "Show ") + btn.dataset.name);
    });
});
document.querySelectorAll("[data-close-auth]").forEach(btn => btn.addEventListener("click", hidePasswords));
[loginForm, signupForm].forEach(form => form.addEventListener("reset", hidePasswords));


document.querySelectorAll("[data-auth-tab]").forEach(tab => {
    tab.addEventListener("click", () => {
        hidePasswords();
        openAuthModal(tab.dataset.authTab === "signup");
    });
});


(function () {
    const track = categorySlider;
    const wrap = track.parentElement;
    const prev = wrap.querySelector("[data-cat-prev]");
    const next = wrap.querySelector("[data-cat-next]");
    let raf = 0;

    function update() {
        const max = track.scrollWidth - track.clientWidth;
        const x = track.scrollLeft;
        const atStart = x <= 2, atEnd = x >= max - 2;
        wrap.classList.toggle("no-overflow", max <= 2);
        prev.disabled = atStart;
        next.disabled = atEnd;
        track.style.setProperty("--fl", atStart ? "0px" : "2.5rem");
        track.style.setProperty("--fr", atEnd ? "0px" : "2.5rem");
    }
    const queueUpdate = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(update); };

    track.addEventListener("scroll", queueUpdate, { passive: true });
    window.addEventListener("resize", queueUpdate);
    if ("ResizeObserver" in window) new ResizeObserver(queueUpdate).observe(track);

    [[prev, -1], [next, 1]].forEach(([button, dir]) =>
        button.addEventListener("click", () => track.scrollBy({ left: dir * Math.max(160, track.clientWidth * 0.8) })));


    let down = false, moved = false, startX = 0, startLeft = 0;
    track.addEventListener("pointerdown", event => {
        if (event.pointerType !== "mouse" || event.button !== 0) return;
        down = true; moved = false; startX = event.clientX; startLeft = track.scrollLeft;
    });
    track.addEventListener("pointermove", event => {
        if (!down) return;
        const dx = event.clientX - startX;
        if (!moved && Math.abs(dx) > 5) {
            moved = true;
            track.classList.add("dragging");
            track.setPointerCapture(event.pointerId);
        }
        if (moved) track.scrollTo({ left: startLeft - dx, behavior: "instant" });
    });
    function endDrag(event) {
        if (!down) return;
        down = false;
        track.classList.remove("dragging");
        if (track.hasPointerCapture(event.pointerId)) track.releasePointerCapture(event.pointerId);
        setTimeout(() => { moved = false; });
    }
    track.addEventListener("pointerup", endDrag);
    track.addEventListener("pointercancel", endDrag);

    track.addEventListener("click", event => { if (moved) { event.stopPropagation(); event.preventDefault(); } }, true);


    track.addEventListener("click", event => {
        const chip = event.target.closest("span");
        if (!chip) return;
        const t = track.getBoundingClientRect(), c = chip.getBoundingClientRect();
        track.scrollBy({ left: c.left - t.left - (t.width - c.width) / 2 });
    });

    update();
})();


(function () {
    const canvas = document.getElementById("heroNet");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    const PAIRS = [
        ["Leaking sink", "Plumber", "4.9"], ["Shop website", "Web developer", "4.8"], ["Math tutor", "Tutor", "5.0"],
        ["Aircon not cooling", "Technician", "4.7"], ["Product photos", "Photographer", "4.9"], ["House cleaning", "Cleaner", "4.8"],
        ["Logo for my brand", "Designer", "5.0"], ["Broken laptop", "IT repair", "4.8"], ["Moving house", "Mover", "4.7"]
    ];
    const SIGNAL = "#7FE3B5", INK = "#0F1D18", PAPER = "#FFFFFF", MIST = "#CFE3D6";
    const DRAW = 1000, HOLD = 2700, FADE = 600, RING = 900;
    const FONT = px => `600 ${px}px 'Space Grotesk', system-ui, sans-serif`;
    let w = 0, h = 0, dpr = 1, nodes = [], matches = [], sparks = [], nextSpark = 0, clock = 0, raf = 0, running = false, last = 0, nextAt = 0, pairIdx = 0;
    let onScreen = false, S = 1, minD = 60, link = 150;
    const c = { accent: "#2E6B52", soft: MIST, text: INK, dark: false };

    const rand = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

    function readColors() {
        const root = document.documentElement, cs = getComputedStyle(root);
        c.accent = cs.getPropertyValue("--accent").trim() || c.accent;
        c.soft = cs.getPropertyValue("--accent-soft").trim() || c.soft;
        c.text = cs.getPropertyValue("--text").trim() || c.text;
        c.dark = root.getAttribute("data-theme") === "dark";
    }

    function build() {
        S = w < 600 ? 0.8 : 1;
        const count = clamp(Math.round((w * h) / 13000), 14, 32);
        minD = clamp(Math.sqrt((w * h) / count) * 0.75, 50, 140);
        link = Math.max(110, minD * 1.7);
        const lo = 32, hi = Math.max(lo + 1, w - 32), top = 46, bot = Math.max(top + 1, h - 54);


        const slices = Array.from({ length: count }, (_, i) => i).sort(() => Math.random() - 0.5);
        const placed = [];
        slices.forEach(i => {
            let best = null, bestD = -1;
            for (let k = 0; k < 24; k++) {
                const x = lo + (i + rand(0.1, 0.9)) / count * (hi - lo), y = rand(top, bot);
                const d = placed.reduce((m, q) => Math.min(m, Math.hypot(q.x - x, q.y - y)), Infinity);
                if (d > bestD) { bestD = d; best = { x, y }; }
            }
            placed.push(best);
        });
        nodes = placed.map((q, i) => {
            const angle = rand(0, Math.PI * 2), speed = rand(7, 16);
            return { kind: i % 2 ? "skill" : "need", x: q.x, y: q.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, ph: rand(0, Math.PI * 2) };
        });
        matches = []; sparks = [];
    }

    function resize() {
        const r = canvas.getBoundingClientRect();
        if (!r.width || !r.height) return;
        if (Math.abs(r.width - w) < 8 && Math.abs(r.height - h) < 8 && nodes.length) return;
        w = r.width; h = r.height; dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        build();
    }

    function spawnMatch(now) {
        const busy = new Set(matches.flatMap(m => [m.n, m.s]));
        const needs = nodes.filter(n => n.kind === "need" && !busy.has(n));
        if (!needs.length) return;
        const n = needs[Math.floor(Math.random() * needs.length)];
        const maxD = Math.max(260, w * 0.55);
        const options = nodes.filter(k => k.kind === "skill" && !busy.has(k))
            .map(k => ({ k, d: Math.hypot(k.x - n.x, k.y - n.y) }))
            .filter(o => o.d >= 80 * S && o.d <= maxD).sort((a, b) => a.d - b.d).slice(0, 3);
        if (!options.length) return;
        const best = options[Math.floor(Math.random() * options.length)].k;
        const mx = (n.x + best.x) / 2, my = (n.y + best.y) / 2;
        if (matches.some(m => Math.hypot((m.n.x + m.s.x) / 2 - mx, (m.n.y + m.s.y) / 2 - my) < 140)) return;
        matches.push({ n, s: best, t0: now, pair: PAIRS[pairIdx++ % PAIRS.length] });
    }

    function roundRect(x, y, pw, ph, r) {
        ctx.beginPath();
        ctx.moveTo(x + r, y);
        ctx.arcTo(x + pw, y, x + pw, y + ph, r); ctx.arcTo(x + pw, y + ph, x, y + ph, r);
        ctx.arcTo(x, y + ph, x, y, r); ctx.arcTo(x, y, x + pw, y, r);
        ctx.closePath();
    }


    function pill(text, x, y, fill, fg, alpha, k, below) {
        ctx.font = FONT(Math.max(10, 12 * S));
        const pw = ctx.measureText(text).width + 22 * S, ph = 24 * S;
        const cx = clamp(x, pw / 2 + 6, w - pw / 2 - 6), cy = y + (below ? 22 : -22) * S;
        const sc = reduce.matches ? 1 : 0.7 + 0.3 * ease(k) + 0.1 * Math.sin(Math.PI * k);
        ctx.save();
        ctx.globalAlpha = alpha * Math.min(1, k * 2);
        ctx.translate(cx, cy); ctx.scale(sc, sc);
        roundRect(-pw / 2, -ph / 2, pw, ph, ph / 2);
        ctx.fillStyle = fill; ctx.fill();
        ctx.lineWidth = 1; ctx.strokeStyle = c.dark ? "rgba(0,0,0,.25)" : c.accent; ctx.stroke();
        ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(text, 0, 0.5);
        ctx.restore();
    }

    const pulse = n => reduce.matches ? 0 : 0.7 * Math.sin(clock / 700 + n.ph);

    function drawNode(n, state) {
        ctx.beginPath();
        if (n.kind === "need") {
            ctx.arc(n.x, n.y, (state ? 7 : 5 + pulse(n)) * S, 0, Math.PI * 2);
            ctx.fillStyle = state === 2 ? SIGNAL : c.soft; ctx.fill();
            ctx.lineWidth = 2; ctx.strokeStyle = state ? (state === 2 ? c.text : SIGNAL) : c.accent;
            ctx.globalAlpha = state ? 1 : 0.8; ctx.stroke();
        } else {
            ctx.arc(n.x, n.y, (state ? 7 : 4.5 + pulse(n)) * S, 0, Math.PI * 2);
            ctx.fillStyle = state ? SIGNAL : c.accent; ctx.globalAlpha = state ? 1 : 0.7; ctx.fill();
            if (state) { ctx.lineWidth = 2; ctx.strokeStyle = c.text; ctx.stroke(); }
        }
        ctx.globalAlpha = 1;
    }

    function spawnSpark(now) {
        const a = nodes[Math.floor(Math.random() * nodes.length)];
        const near = nodes.filter(k => k !== a && Math.hypot(k.x - a.x, k.y - a.y) < link);
        if (!near.length) return;
        sparks.push({ a, b: near[Math.floor(Math.random() * near.length)], t0: now, dur: rand(650, 1000) });
    }

    function draw(now) {
        clock = now;
        ctx.clearRect(0, 0, w, h);

        ctx.lineWidth = 1; ctx.strokeStyle = c.accent;
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
            const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
            if (d < link) { ctx.globalAlpha = 0.22 * (1 - d / link); ctx.beginPath(); ctx.moveTo(nodes[i].x, nodes[i].y); ctx.lineTo(nodes[j].x, nodes[j].y); ctx.stroke(); }
        }
        ctx.globalAlpha = 1;

        sparks.forEach(k => {
            const p = clamp((now - k.t0) / k.dur, 0, 1), q = ease(p), glow = Math.sin(Math.PI * p);
            const x = k.a.x + (k.b.x - k.a.x) * q, y = k.a.y + (k.b.y - k.a.y) * q;
            ctx.globalAlpha = 0.55 * glow; ctx.strokeStyle = SIGNAL; ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.moveTo(k.a.x, k.a.y); ctx.lineTo(k.b.x, k.b.y); ctx.stroke();
            ctx.globalAlpha = glow; ctx.fillStyle = SIGNAL; ctx.strokeStyle = c.accent; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(x, y, 2.8 * S, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        });
        ctx.globalAlpha = 1;

        const state = new Map(), labels = [];
        matches.forEach(m => {
            const e = now - m.t0, fade = clamp((DRAW + HOLD - e) / FADE, 0, 1);
            const p = ease(clamp(e / DRAW, 0, 1));
            const tx = m.n.x + (m.s.x - m.n.x) * p, ty = m.n.y + (m.s.y - m.n.y) * p;
            state.set(m.n, 1);
            ctx.globalAlpha = 0.85 * fade; ctx.strokeStyle = c.accent; ctx.lineWidth = 2;
            ctx.beginPath(); ctx.moveTo(m.n.x, m.n.y); ctx.lineTo(tx, ty); ctx.stroke();
            labels.push({ text: m.pair[0], x: m.n.x, y: m.n.y, fill: c.dark ? MIST : INK, fg: c.dark ? INK : PAPER, alpha: fade, k: clamp(e / 320, 0, 1), below: false });
            if (p < 1) {
                ctx.globalAlpha = 1; ctx.fillStyle = SIGNAL; ctx.strokeStyle = c.text; ctx.lineWidth = 1.5;
                ctx.beginPath(); ctx.arc(tx, ty, 4 * S, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            } else {
                state.set(m.n, 2); state.set(m.s, 1);
                const ek = e - DRAW, k = ek / RING;
                if (k >= 0 && k <= 1) [m.n, m.s].forEach(n => {
                    ctx.lineWidth = 2; ctx.strokeStyle = SIGNAL; ctx.globalAlpha = (1 - k) * 0.9;
                    ctx.beginPath(); ctx.arc(n.x, n.y, (8 + k * 24) * S, 0, Math.PI * 2); ctx.stroke();
                });
                labels.push({ text: m.pair[1] + "  \u2605 " + m.pair[2], x: m.s.x, y: m.s.y, fill: SIGNAL, fg: INK, alpha: fade, k: clamp(ek / 320, 0, 1), below: true });
            }
            ctx.globalAlpha = 1;
        });
        nodes.forEach(n => drawNode(n, state.get(n) || 0));
        labels.forEach(l => pill(l.text, l.x, l.y, l.fill, l.fg, l.alpha, l.k, l.below));
    }

    function frame(ts) {
        if (!running) return;
        const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
        const busy = new Set(matches.flatMap(m => [m.n, m.s]));
        if (!reduce.matches) nodes.forEach(n => {
            if (busy.has(n)) return;
            n.x += n.vx * dt; n.y += n.vy * dt;
            if (n.x < 32 || n.x > w - 32) { n.vx *= -1; n.x = clamp(n.x, 32, w - 32); }
            if (n.y < 46 || n.y > h - 54) { n.vy *= -1; n.y = clamp(n.y, 46, h - 54); }
        });

        if (!reduce.matches) for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
            const a = nodes[i], b = nodes[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
            if (d >= minD || d < 0.1) continue;
            const f = (minD - d) / d * dt * 4, wa = busy.has(a) ? 0 : (busy.has(b) ? 1 : 0.5), wb = busy.has(b) ? 0 : (busy.has(a) ? 1 : 0.5);
            a.x = clamp(a.x - dx * f * wa, 32, w - 32); a.y = clamp(a.y - dy * f * wa, 46, h - 54);
            b.x = clamp(b.x + dx * f * wb, 32, w - 32); b.y = clamp(b.y + dy * f * wb, 46, h - 54);
        }
        matches = matches.filter(m => ts - m.t0 < DRAW + HOLD);
        sparks = sparks.filter(k => ts - k.t0 < k.dur);
        const maxMatches = w > 500 ? 4 : 3;
        if (ts >= nextAt && matches.length < maxMatches) { spawnMatch(ts); nextAt = ts + (reduce.matches ? rand(1100, 1700) : rand(650, 1200)); }
        if (ts >= nextSpark && sparks.length < 12) { spawnSpark(ts); nextSpark = ts + (reduce.matches ? rand(450, 800) : rand(160, 380)); }
        draw(ts);
        raf = requestAnimationFrame(frame);
    }

    function sync() {
        const should = onScreen && !document.hidden;
        if (should && !running) { running = true; last = performance.now(); nextAt = last + 300; nextSpark = last; raf = requestAnimationFrame(frame); }
        else if (!should && running) { running = false; cancelAnimationFrame(raf); }
    }

    readColors();
    new MutationObserver(() => { readColors(); if (!running && w) draw(performance.now()); })
        .observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if ("ResizeObserver" in window) new ResizeObserver(resize).observe(canvas); else window.addEventListener("resize", resize);
    if ("IntersectionObserver" in window) new IntersectionObserver(entries => { onScreen = entries[0].isIntersecting; sync(); }).observe(canvas);
    else { onScreen = true; sync(); }
    document.addEventListener("visibilitychange", sync);
    resize();
})();


function syncBell() { notificationButton.classList.toggle("has-unread", mockNotifications.some(n => n.unread)); }
const nativeUnshift = mockNotifications.unshift.bind(mockNotifications);
mockNotifications.unshift = (...items) => { const total = nativeUnshift(...items); syncBell(); return total; };
document.addEventListener("click", () => setTimeout(syncBell));
syncBell();


window.addEventListener("sl:session-expired", function () {
    if (!isLoggedIn()) return;
    logoutButton.click();
    showLoginForm();
});


async function loadConfig() {
    try {
        const c = await API.get("/config");
        if (Number.isFinite(Number(c.platformFee))) PLATFORM_FEE = Number(c.platformFee);
        if (c.oauth) { OAUTH.authorizeUrl = c.oauth.authorizeUrl || ""; OAUTH.enabled = c.oauth.providers || null; syncOAuthButtons(); }
    }
    catch (e) { }
}


/* ---------- payment details (GCash / Maya / card) a provider keeps for online payments ----------
   Online payments are not working yet. The registration form and the dashboard payment page ask for the security code (CVV/CVC) and check it
   in the browser only: it is never sent to the server or stored, and the server only ever sends back the
   last 4 digits. */
const PAY_KINDS = ["gcash", "maya", "card"];
const PAY_LABEL = { gcash: ["GCash", "smartphone"], maya: ["Maya", "wallet"], card: ["Credit or debit card", "credit-card"] };

function payFieldsHtml(p, m, saved) {
    const id = f => `${p}-${m}-${f}`;
    const keep = saved ? `Saved \u2022\u2022\u2022\u2022 ${saved.last4}. Leave blank to keep it` : "";
    const field = (f, label, attrs) => `<div class="provider-field"><label for="${id(f)}">${label}</label><input id="${id(f)}" autocomplete="off" ${attrs}></div>`;
    const val = x => `value="${escapeHtml(x || "")}"`;
    if (m === "card") {
        return `<div class="provider-form-grid">
                    ${field("name", "Name on card", `type="text" maxlength="100" placeholder="As printed on the card" ${val(saved && saved.accountName)}`)}
                    ${field("bank", "Bank or card issuer", `type="text" maxlength="60" placeholder="e.g. BDO, BPI, Landbank" ${val(saved && saved.bankName)}`)}
                    ${field("number", "Card number", `type="text" inputmode="numeric" maxlength="23" placeholder="${escapeHtml(keep || "1234 5678 9012 3456")}"`)}
                    ${field("expiry", "Expiry (MM/YY)", `type="text" inputmode="numeric" maxlength="5" placeholder="MM/YY" ${val(saved && saved.expiry)}`)}
                    ${field("cvc", "Security code (CVV/CVC)", `type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="3 or 4 digits"`)}
                </div>
                <p class="service-meta">${saved
                ? "Enter the security code (CVV/CVC) whenever you change the card number. It is only checked on this device and is never sent to SkillLink or stored."
                : "The security code (CVV/CVC) is required when you add a card. It is only checked on this device and is never sent to SkillLink or stored."}</p>`;
    }
    return `<div class="provider-form-grid">
                ${field("name", "Account name", `type="text" maxlength="100" placeholder="Name on your account" ${val(saved && saved.accountName)}`)}
                ${field("number", "Mobile number", `type="tel" inputmode="numeric" maxlength="16" placeholder="${escapeHtml(keep || "09XX XXX XXXX")}"`)}
            </div>`;
}

const luhnOk = d => { let t = 0, alt = false; for (let i = d.length - 1; i >= 0; i--) { let n = Number(d[i]); if (alt) { n *= 2; if (n > 9) n -= 9; } t += n; alt = !alt; } return t % 10 === 0; };

// Returns null when the option was left empty, the data to send when it is filled in, or throws a readable message.
// These are the same rules the database applies, so a typo is caught before the request is made.
function readPayFields(p, m, saved) {
    const el = f => document.getElementById(`${p}-${m}-${f}`);
    const v = f => (el(f) ? el(f).value : "").trim();
    const name = v("name"), raw = v("number"), bank = v("bank"), expiry = v("expiry"), cvc = v("cvc"), number = raw.replace(/[\s-]/g, "");
    if (!name && !raw && !bank && !expiry && !cvc) return null;
    const bad = msg => { throw new Error(`${PAY_LABEL[m][0]}: ${msg}`); };
    if (name.length < 2) bad(m === "card" ? "enter the name on the card." : "enter the account name.");
    if (!number && !saved) bad(m === "card" ? "enter the card number." : "enter the mobile number.");
    if (number) {
        if (m === "card") { if (!/^\d{13,19}$/.test(number) || !luhnOk(number)) bad("that card number is not valid. Check the digits."); }
        else if (!/^(09\d{9}|\+?63\d{10})$/.test(number)) bad("enter a valid mobile number, like 09XX XXX XXXX.");
    }
    if (m === "card") {
        if (bank.length < 2) bad("enter the bank or card issuer.");
        const mt = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(expiry);
        if (!mt) bad("enter the expiry date as MM/YY.");
        const now = new Date(), yy = 2000 + Number(mt[2]), mm = Number(mt[1]);
        if (yy < now.getFullYear() || (yy === now.getFullYear() && mm < now.getMonth() + 1)) bad("this card has expired.");
        // The code is validated here and deliberately left out of what is returned (never sent, never stored).
        // Required for a new card or a changed card number; when only the name or expiry of a saved card changes it may stay blank.
        if ((number || !saved || cvc) && !/^\d{3,4}$/.test(cvc)) bad("enter the 3 or 4 digit security code (CVV/CVC).");
    }
    return { accountName: name, number, bankName: bank, expiry };
}

// "1225" becomes "12/25" while typing
document.addEventListener("input", e => {
    const t = e.target;
    if (!(t instanceof HTMLInputElement) || !/-card-expiry$/.test(t.id)) return;
    const d = t.value.replace(/\D/g, "").slice(0, 4);
    t.value = d.length > 2 ? d.slice(0, 2) + "/" + d.slice(2) : d;
});

document.addEventListener("input", e => {                         // digits only in the security code
    const t = e.target;
    if (t instanceof HTMLInputElement && /^(reg|pm)-card-cvc$/.test(t.id)) t.value = t.value.replace(/\D/g, "").slice(0, 4);
});

document.getElementById("regPayFields").innerHTML = PAY_KINDS.map(m => `
            <section class="pay-method"><h3><i data-lucide="${PAY_LABEL[m][1]}"></i> ${PAY_LABEL[m][0]}</h3>${payFieldsHtml("reg", m, null)}</section>`).join("");

let payMethods = [];
function renderPaymentsPage() {
    document.getElementById("payMethodsBody").innerHTML = PAY_KINDS.map(m => {
        const saved = payMethods.find(x => x.method === m), [label, icon] = PAY_LABEL[m];
        return `<form class="dash-block pay-method-form" data-pay-method="${m}" novalidate>
                    <h2><i data-lucide="${icon}"></i> ${label} <span class="service-meta">${saved ? "Saved" : "Not added"}</span></h2>
                    ${payFieldsHtml("pm", m, saved)}
                    <div class="service-actions">
                        <button type="submit" class="provider-submit-button">${saved ? "Save changes" : "Save " + label}</button>
                        ${saved ? `<button type="button" class="dash-button" data-pay-remove="${m}">Remove</button>` : ""}
                    </div>
                </form>`;
    }).join("");
    lucide.createIcons();
}
async function openPaymentsPage() {
    renderPaymentsPage();
    showAppPage(providerPaymentsPage);
    try { payMethods = (await API.get("/provider/payment-methods")).items || []; renderPaymentsPage(); }
    catch (e) { toast(e.message); }
}
document.getElementById("payMethodsBody").addEventListener("submit", async function (event) {
    event.preventDefault();
    const form = event.target.closest("form[data-pay-method]");
    if (!form) return;
    const m = form.dataset.payMethod;
    let data;
    try { data = readPayFields("pm", m, payMethods.find(x => x.method === m)); } catch (e) { return showError(e.message); }
    if (!data) return showError(`${PAY_LABEL[m][0]}: fill in the details first, or use Remove to delete what is saved.`);
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        await API.put(`/provider/payment-methods/${m}`, data);
        payMethods = (await API.get("/provider/payment-methods")).items || [];
        renderPaymentsPage();
        toast(`${PAY_LABEL[m][0]} details saved.`, "success");
    } catch (e) { submit.disabled = false; showError(e.message); }
});
document.getElementById("payMethodsBody").addEventListener("click", async function (event) {
    const b = event.target.closest("[data-pay-remove]");
    if (!b) return;
    const m = b.dataset.payRemove;
    if (!(await ask(`The saved ${PAY_LABEL[m][0]} details will be deleted.`, { header: "Remove these details?", confirmText: "Remove", cancelText: "Keep them" }))) return;
    try {
        await API.del(`/provider/payment-methods/${m}`);
        payMethods = payMethods.filter(x => x.method !== m);
        renderPaymentsPage();
    } catch (e) { showError(e.message); }
});

/* ---------- provider reports a client ---------- */
const CLIENT_REASONS = ["Rude or abusive language", "Harassment or inappropriate advances", "Threats or unsafe behavior",
    "Unreachable or did not show up", "Refused to pay or asked for free work", "Asked for off-app payment",
    "Damaged or misused property", "Fake booking or prank", "Other"];
const clientReportForm = document.getElementById("clientReportForm");
const clientReportDetails = document.getElementById("clientReportDetails");
const clientReportCount = document.getElementById("clientReportCount");
const clientReportDone = document.getElementById("clientReportDone");
const clientReportPicker = makeImagePicker(clientReportForm);
let clientReportJob = null, clientReportOpener = null;

document.getElementById("clientReportReasons").innerHTML = CLIENT_REASONS.map(r =>
    `<label class="report-reason"><input type="radio" name="clientReportReason" value="${escapeHtml(r)}"> ${escapeHtml(r)}</label>`).join("");

function openClientReport(job, opener) {
    clientReportJob = job;
    clientReportOpener = opener || null;
    clientReportForm.reset();
    clientReportPicker.clear();
    clientReportCount.textContent = "0 / " + clientReportDetails.maxLength;
    clientReportForm.hidden = false;
    clientReportDone.hidden = true;
    document.getElementById("clientReportSub").textContent = `${job.customer}, ${job.service}, ${job.ref}`;
    showAppPage(clientReportPage);
    clientReportForm.querySelector("input[name=clientReportReason]").focus({ preventScroll: true });
}
function closeClientReport() {
    clientReportPicker.clear();
    clientReportJob = null;
    renderProviderJobs();
    showAppPage(providerBookingsPage);
    const again = clientReportOpener && document.querySelector(`#dashJobsList [data-job-report="${clientReportOpener.dataset.jobReport}"]`);
    clientReportOpener = null;
    if (again) again.focus();
}
clientReportDetails.addEventListener("input", () => { clientReportCount.textContent = clientReportDetails.value.length + " / " + clientReportDetails.maxLength; });
clientReportForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    const job = clientReportJob;
    if (!job) return;
    const reason = clientReportForm.querySelector("input[name=clientReportReason]:checked");
    const details = clientReportDetails.value.trim();
    const fail = (msg, target) => showError(msg, { focus: target });
    if (!reason) return fail("Choose what the client did.", clientReportForm.querySelector("input[name=clientReportReason]"));
    if (details.length < 20) return fail("Describe what happened in at least 20 characters.", clientReportDetails);
    if (!document.getElementById("clientReportConfirm").checked) return fail("Confirm that your report is true.", document.getElementById("clientReportConfirm"));
    const submit = clientReportForm.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        let evidence = [];
        if (clientReportPicker.count()) {                      // evidence is optional
            const form = new FormData();
            clientReportPicker.files().forEach(file => form.append("images", file));
            evidence = (await API.post("/uploads/evidence", form)).paths;
        }
        await API.post(`/provider/bookings/${job.id}/report-client`, { reason: reason.value, details, evidence });
        job.reportedClient = true;
        loadProviderJobs();
        loadNotifications();
    } catch (e) { submit.disabled = false; return fail(e.message); }
    submit.disabled = false;
    document.getElementById("clientReportDoneText").textContent = `Thank you. We will review your report about ${job.customer} and update you in your notifications.`;
    clientReportForm.hidden = true;
    clientReportDone.hidden = false;
    window.scrollTo(0, 0);
    document.getElementById("clientReportDoneTitle").focus();
});
document.getElementById("clientReportBack").addEventListener("click", closeClientReport);
document.getElementById("clientReportCancel").addEventListener("click", closeClientReport);
document.getElementById("clientReportDoneBack").addEventListener("click", closeClientReport);

const openHistoryPage = () => { renderHistory(); showAppPage(historyPage); };

(async function boot() {
    try {
        const early = Promise.allSettled([loadConfig(), loadCatalog()]);
        const link = readRecoveryLink();
        if (link) {
            // came back from the password-reset email: ask for the new password (or say the link is dead)
            if (link.token) openReset(link.token); else deadResetLink();
        } else if (await finishOAuthRedirect()) {
            // signed in through Google or Facebook; nothing else to restore
        } else if (API.signedIn) {
            try {
                const me = await API.get("/me");
                applyMe(me);
                showMainPage();
            } catch (e) { }
        }
        await early;
    } finally { Loader.end(); Loader.ready(); }
})();


/* ---------- Feedback: "How can we improve SkillLink?" ----------
   A floating shortcut (and a footer link) opens this page from anywhere. It posts to /api/feedback and lands in the admin
   dashboard (Feedback section). The topics must match FEEDBACK_TOPICS in server.js. */
(function () {
    const FEEDBACK_TOPICS = ["Finding services", "Hiring and booking", "Provider tools", "Chat and messages", "Maps and live tracking",
        "Payments", "Look and ease of use", "Safety and trust", "Something new", "Other"];
    const $ = id => document.getElementById(id);
    const page = $("feedbackPage"), form = $("feedbackForm"), thanks = $("fbThanks"), topic = $("fbTopic"), message = $("fbMessage");
    const email = $("fbEmail"), errorEl = $("fbError"), count = $("fbCount"), submit = $("fbSubmit");
    appPages.push(page);

    topic.innerHTML = '<option value="">Choose a topic</option>' + FEEDBACK_TOPICS.map(t => `<option>${escapeHtml(t)}</option>`).join("");

    let back = showLandingPage, from = "landingPage";

    // Remember where the person was, so Back / Done / Cancel return them there.
    function whereAmI() {
        const open = appPages.find(p => p !== page && p.classList.contains("active"));
        if (open) { from = open.id; return () => showAppPage(open); }
        if (mainPage.style.display !== "none") { from = "mainPage"; return showMainPage; }
        from = "landingPage";
        return showLandingPage;
    }
    function fail(text, field) {
        errorEl.textContent = text; errorEl.hidden = false;
        if (field) field.focus();
    }
    function reset() {
        form.reset();
        form.hidden = false; thanks.hidden = true; errorEl.hidden = true; submit.disabled = false;
        count.textContent = "0 / 1500";
    }
    function openFeedback() {
        if (page.classList.contains("active")) return;
        back = whereAmI();
        reset();
        $("fbEmailField").hidden = API.signedIn;          // a signed-in person is already known by their account
        showAppPage(page);
        topic.focus({ preventScroll: true });
    }

    message.addEventListener("input", () => { count.textContent = `${message.value.length} / 1500`; if (!errorEl.hidden) errorEl.hidden = true; });
    topic.addEventListener("change", () => { errorEl.hidden = true; });

    form.addEventListener("submit", async e => {
        e.preventDefault();
        errorEl.hidden = true;
        const text = message.value.trim();
        if (!topic.value) return fail("Choose what you would like us to improve.", topic);
        if (text.length < 10) return fail("Tell us a little more: at least 10 characters.", message);
        const mail = API.signedIn ? "" : email.value.trim();
        if (mail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return fail("That email address does not look right.", email);
        const rated = form.querySelector('input[name="fbRating"]:checked');
        submit.disabled = true;
        try {
            await API.post("/feedback", {
                topic: topic.value, message: text, rating: rated ? Number(rated.value) : null,
                email: mail, page: from, website: $("fbWebsite").value
            });
        } catch (err) { submit.disabled = false; return fail(err.message); }
        submit.disabled = false;
        form.hidden = true; thanks.hidden = false;
        thanks.focus();
    });

    $("feedbackBack").addEventListener("click", () => back());
    $("feedbackCancel").addEventListener("click", () => back());
    $("fbDone").addEventListener("click", () => back());
    $("fbAnother").addEventListener("click", () => { reset(); topic.focus(); });

    // the floating shortcut and every "Feedback" link
    document.addEventListener("click", e => {
        if (!e.target.closest("#feedbackFab, [data-feedback]")) return;
        e.preventDefault();
        openFeedback();
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && page.classList.contains("active") && !e.defaultPrevented) back(); });
})();

lucide.createIcons();




(function () {
    const $ = s => document.querySelector(s), esc = escapeHtml;
    const adminPage = $("#adminPage"), ov = $("#admOv"), panel = $("#admPanel");
    appPages.push(adminPage);
    const A = API.admin;
    const IDLE = 30 * 60000;
    const REASONS = ["Repeated client complaints", "No-show or late arrivals", "Off-app payment requests", "Unsafe or rude behavior", "Misleading profile or listing", "Other"];
    const num = v => Number(v) || 0;
    const arr = v => Array.isArray(v) ? v : [];
    const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

    // The server's answer is never trusted to be complete: a missing field must not stop the dashboard from opening.
    const emptyOverview = () => ({ kpis: {}, thresholds: { lowMax: 2, removeAt: 5 }, lowServices: [], removed: [], openReports: [], categories: [], log: [] });
    const normOverview = o => {
        o = o || {};
        return {
            kpis: o.kpis || {}, thresholds: { ...emptyOverview().thresholds, ...(o.thresholds || {}) },
            lowServices: arr(o.lowServices), removed: arr(o.removed), openReports: arr(o.openReports), categories: arr(o.categories), log: arr(o.log)
        };
    };
    const normRow = p => ({ ...p, name: String(p.name || "Unnamed"), status: p.status && p.status.label ? p.status : { kind: "", label: "Unknown" } });

    let overview = emptyOverview(), all = [], rows = [], cur = null, curName = "", opener = null, lowOpen = false;
    let userReports = { reviewReports: [], clientReports: [] };
    let statusIds = {}, statusReq = {}, loadGen = 0;
    let svc = { items: [], totals: {} }, svcError = "";
    const VIEWS = ["overview", "providers", "services", "low", "reports", "feedback"];
    let fb = { items: [], totals: {} }, fbError = "";
    const viewFromHash = () => { const m = /^#admin\/([a-z]+)$/.exec(location.hash); return m && VIEWS.includes(m[1]) ? m[1] : "overview"; };

    // The dashboard is split into sections, each its own full-width page. The address (#admin/providers ...) follows the section.
    function setView(name) {
        if (!VIEWS.includes(name)) name = "overview";
        adminPage.querySelectorAll("[data-adm-view]").forEach(v => { v.hidden = v.dataset.admView !== name; });
        adminPage.querySelectorAll("[data-adm-nav]").forEach(b => { if (b.dataset.admNav === name) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
        window.scrollTo(0, 0);
        const title = adminPage.querySelector(`[data-adm-view="${name}"] h2[tabindex]`);
        if (title) title.focus({ preventScroll: true });
        if (name === "providers") loadProvMap(false);
    }

    const badge = status => `<span class="adm-badge ${esc(status.kind)}">${esc(status.label)}</span>`;

    async function call(fn) {
        try { return await fn(); }
        catch (e) { if (e.status !== 401) toast(e.message); throw e; }
    }
    function lockOut(msg) { A.clear(); closeDetail(); showLandingPage(); openLogin(msg); }
    window.addEventListener("sl:admin-expired", () => { if (adminPage.classList.contains("active")) lockOut("Session expired. Please sign in again."); });

    function setAlert(msg) { $("#admAlert").hidden = !msg; if (msg) $("#admAlertText").textContent = msg; }

    // Everything is requested together, but one failing request no longer hides the whole dashboard.
    async function refresh() {
        const [results, svcRes, fbRes] = await Promise.all([Promise.allSettled([
            A.get("/admin/overview"),
            A.get("/admin/providers", { sort: "name" }),
            A.get("/admin/user-reports")
        ]), Promise.allSettled([A.get("/admin/services")]), Promise.allSettled([A.get("/admin/feedback")])]);
        const fr = fbRes[0];
        if (fr.status === "rejected" && fr.reason && fr.reason.status === 401) throw fr.reason;
        fb = fr.status === "fulfilled" && fr.value ? { items: arr(fr.value.items), totals: fr.value.totals || {} } : { items: [], totals: {} };
        fbError = fr.status === "rejected" ? ((fr.reason && fr.reason.message) || "The feedback could not be loaded.") : "";
        pm.data = null; pm.retries = 0;       // the provider map is drawn again with fresh statuses
        const sv = svcRes[0];
        if (sv.status === "rejected" && sv.reason && sv.reason.status === 401) throw sv.reason;
        svc = sv.status === "fulfilled" && sv.value ? { items: arr(sv.value.items), totals: sv.value.totals || {} } : { items: [], totals: {} };
        svcError = sv.status === "rejected" ? ((sv.reason && sv.reason.message) || "The list of services could not be loaded.") : "";
        const failed = results.filter(r => r.status === "rejected").map(r => r.reason);
        const expired = failed.find(e => e && e.status === 401);
        if (expired) throw expired;
        const [o, r, u] = results;
        overview = normOverview(o.status === "fulfilled" ? o.value : null);
        all = r.status === "fulfilled" ? arr(r.value && r.value.items).map(normRow) : [];
        const ur = u.status === "fulfilled" && u.value ? u.value : {};
        userReports = { reviewReports: arr(ur.reviewReports), clientReports: arr(ur.clientReports) };
        loadGen++; statusIds = {}; statusReq = {};
        setAlert(failed.length ? (failed[0] && failed[0].message) || "Some of the dashboard could not be loaded." : "");
        render();
        if (all.length) ["attn", "warned", "ok"].forEach(loadStatus);   // so the status filter is instant too
    }

    /* ---------- live search, status filter and sort: all done in the browser, no waiting ---------- */

    const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
    const SORTS = {
        name: byName,
        low: (a, b) => (!num(a.reviews) - !num(b.reviews)) || num(a.rating) - num(b.rating) || byName(a, b),   // unrated providers last
        lows: (a, b) => num(b.low) - num(a.low) || byName(a, b),
        reports: (a, b) => num(b.openReports) - num(a.openReports) || byName(a, b)
    };

    // "Needs attention / Warned / Good standing" are decided by the server, so the matching ids are asked for once per
    // load and then every change of the filter is instant.
    function loadStatus(v) {
        if (statusReq[v]) return statusReq[v];
        const gen = loadGen;
        return statusReq[v] = A.get("/admin/providers", { status: v, sort: "name" }, { quiet: true })
            .then(res => { if (gen === loadGen) statusIds[v] = new Set(arr(res && res.items).map(i => String(i.id))); })
            .catch(e => {
                if (gen !== loadGen) return;
                delete statusReq[v];
                if ($("#admFilter").value === v) { $("#admFilter").value = ""; if (e && e.status !== 401) toast(e.message); }
            })
            .then(() => { if (gen === loadGen) applyFilters(); });
    }

    function applyFilters() {
        const q = $("#admQ").value.trim().toLowerCase(), status = $("#admFilter").value, sort = $("#admSort").value;
        let list = all;
        if (status) {
            const ids = statusIds[status];
            if (!ids) { $("#admCount").textContent = "Filtering\u2026"; loadStatus(status); return; }
            list = list.filter(p => ids.has(String(p.id)));
        }
        if (q) list = list.filter(p => p.name.toLowerCase().includes(q));
        rows = list.slice().sort(SORTS[sort] || byName);
        renderRows();
    }

    function rowHtml(p) {
        const id = esc(p.id);
        return `<tr>
            <td class="adm-name" data-label="Provider">${esc(p.name)}</td>
            <td data-label="Services">${num(p.services)}</td>
            <td class="nw" data-label="Rating">${num(p.reviews) ? "\u2605 " + num(p.rating).toFixed(1) : "None"}</td>
            <td data-label="Reviews">${num(p.reviews)}</td>
            <td data-label="Low ratings">${num(p.low)}${num(p.flagged) ? `<small>${num(p.flagged)} to remove</small>` : ""}</td>
            <td data-label="Open reports">${num(p.openReports)}</td>
            <td class="adm-status" data-label="Status">${badge(p.status)}</td>
            <td class="adm-actions"><div class="adm-acts"><button type="button" class="dash-button" data-view="${id}">View</button><button type="button" class="dash-button adm-warnbtn" data-warn="${id}">Warn</button></div></td></tr>`;
    }

    function renderRows() {
        $("#admCount").textContent = !all.length ? "" : rows.length === all.length ? plural(all.length, "provider") : `${rows.length} of ${all.length} providers`;
        $("#admRows").innerHTML = rows.map(rowHtml).join("")
            || `<tr><td class="adm-empty" colspan="8">${all.length ? "No providers match." : "No providers yet."}</td></tr>`;
    }

    /* ---------- dashboard sections ---------- */

    const lowItem = v => `<div class="adm-item adm-svc"><div><b>${esc(v.name)}</b><small>${esc(v.provider)} \u00b7 ${esc(v.category)}</small><small>${plural(num(v.lowCount), "valid low rating")}</small></div><div class="adm-acts"><button type="button" class="dash-button" data-view="${esc(v.providerId)}">View provider</button>${v.removable ? `<button type="button" class="dash-button adm-dangerbtn" data-remove="${esc(v.id)}" data-name="${esc(v.name)}" aria-label="Remove service ${esc(v.name)}">Remove service</button>` : ""}</div></div>`;
    const removedItem = (v, withCategory) => `<div class="adm-item adm-svc"><div><b>${esc(v.name)}</b><small>${esc(withCategory ? v.category : v.provider)} \u00b7 Removed ${fmtDate(v.removedAt)} after ${plural(num(v.lowCount), "valid low rating")}</small></div><button type="button" class="dash-button" data-restore="${esc(v.id)}" aria-label="Restore service ${esc(v.name)}">Restore</button></div>`;

    // every low-rated service, not just the first few shown on the dashboard
    function openLowList() {
        const low = overview.lowServices, th = overview.thresholds;
        if (!ov.classList.contains("open")) opener = document.activeElement;
        cur = null; lowOpen = true;
        panel.innerHTML = `
            <header class="adm-ph"><h2 tabindex="-1" id="admLowTitle">All low-rated services</h2><button type="button" class="dash-button" id="admClose">Close</button></header>
            <div class="adm-pb">
                <p class="adm-note">${plural(low.length, "service")} with at least one valid low rating (0 to ${th.lowMax} stars), most low ratings first. A service can be removed once it has ${th.removeAt} valid low ratings.</p>
                ${low.length ? `<div class="adm-list">${low.map(lowItem).join("")}</div>` : `<p class="adm-note">No low ratings yet.</p>`}
            </div>`;
        ov.classList.add("open");
        $("#admLowTitle").focus();
    }

    const dateOnly = d => fmtDate(d);
    const shots = r => arr(r.evidence).length ? `<div class="adm-shots">${arr(r.evidence).map(u => `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Evidence"></a>`).join("")}</div>` : "";

    // one broken section must not take the rest of the dashboard down with it
    function section(sel, build) {
        const el = $(sel);
        try { el.innerHTML = build(); }
        catch (e) { console.error("Admin dashboard: could not draw " + sel, e); el.innerHTML = `<p class="adm-note">This section could not be shown.</p>`; }
    }

    function render() {
        const k = overview.kpis, th = overview.thresholds, low = overview.lowServices, gone = overview.removed;
        section("#admKpis", () => [[num(k.providers), "Service providers"], [num(k.services), "Listed services"], [num(k.avgRating).toFixed(2), "Avg. client rating"], [num(k.reviews), "Client reviews"], [num(k.lowRatings), "Valid low ratings"], [num(k.openReports), "Open reports"], [num(k.warnings), "Warnings issued"]]
            .map(([n, l]) => `<div class="adm-kpi"><b>${n}</b><span>${l}</span></div>`).join(""));

        section("#admLow", () => `<div class="adm-head"><h2 tabindex="-1">Low-rated services</h2>
                    <p class="adm-note">A service can be removed once it has ${th.removeAt} valid low ratings (0 to ${th.lowMax} stars).</p></div>
                    ${low.length ? `<div class="adm-lowgrid">${low.slice(0, 6).map(lowItem).join("")}</div>
                    <div><button type="button" class="dash-button" id="admLowAll">View all low-rated services (${low.length})</button></div>` : `<p class="adm-note">No low ratings yet.</p>`}
                    ${gone.length ? `<div class="adm-sec"><h3>Removed services</h3><div class="adm-lowgrid">${gone.map(v => removedItem(v, false)).join("")}</div></div>` : ""}`);

        section("#admReps", () => overview.openReports.length
            ? overview.openReports.slice(0, 6).map(r => `<div class="adm-item"><b>${esc(r.provider)}</b>, ${esc(r.reason)}<small>${esc(r.by)} \u00b7 ${fmtDate(r.at)} \u00b7 <button type="button" class="adm-link" data-view="${esc(r.providerId)}">Review</button></small></div>`).join("")
            : `<p class="adm-note">No open reports.</p>`);

        section("#admRevReps", () => userReports.reviewReports.length
            ? userReports.reviewReports.map(r => `<div class="adm-item"><b>${esc(r.service)}</b>, ${esc(r.reason)}<br>\u201c${esc(r.text)}\u201d
                    <small>Review by ${esc(r.reviewAuthor)} \u00b7 reported by ${esc(r.by)} \u00b7 ${dateOnly(r.at)}</small>${r.details ? `<small>Note: ${esc(r.details)}</small>` : ""}
                    <div class="adm-acts adm-acts-row"><button type="button" class="dash-button adm-dangerbtn" data-rr-remove="${esc(r.id)}">${r.removed ? "Mark resolved" : "Remove comment"}</button>${r.removed ? "" : `<button type="button" class="dash-button" data-rr-dismiss="${esc(r.id)}">Dismiss</button>`}</div></div>`).join("")
            : `<p class="adm-note">No reported reviews.</p>`);

        section("#admCliReps", () => userReports.clientReports.length
            ? userReports.clientReports.map(r => `<div class="adm-item"><b>${esc(r.client)}</b>, ${esc(r.reason)}<br>${esc(r.details)}
                    <small>Reported by ${esc(r.by)} \u00b7 ${esc(r.service)} \u00b7 ${dateOnly(r.at)}</small>
                    ${shots(r)}
                    <div class="adm-acts adm-acts-row"><button type="button" class="dash-button" data-cr-resolve="${esc(r.id)}">Mark resolved</button></div></div>`).join("")
            : `<p class="adm-note">No reported clients.</p>`);

        section("#admCats", () => overview.categories.length
            ? `<div class="adm-flow">` + overview.categories.map(c => `<div class="adm-item"><b>${esc(c.name)}</b><small>${plural(num(c.services), "service")} \u00b7 \u2605 ${num(c.rating).toFixed(1)}</small><div class="adm-bar"><i style="width:${Math.min(100, num(c.rating) / 5 * 100)}%"></i></div></div>`).join("") + `</div>`
            : `<p class="adm-note">No categories yet.</p>`);

        section("#admLog", () => overview.log.length
            ? `<div class="adm-flow">` + overview.log.slice(0, 8).map(e => `<div class="adm-item">${esc(e.text)}<small>${fmtDate(e.at)}</small></div>`).join("") + `</div>`
            : `<p class="adm-note">Nothing yet.</p>`);

        section("#admLowPage", () => `<div class="adm-head"><h2 tabindex="-1">Low-rated services</h2>
                    <p class="adm-note">${plural(low.length, "service")} with at least one valid low rating (0 to ${th.lowMax} stars), most low ratings first. A service can be removed once it has ${th.removeAt} valid low ratings.</p></div>
                    ${low.length ? `<div class="adm-lowgrid">${low.map(lowItem).join("")}</div>` : `<p class="adm-note">No low ratings yet.</p>`}
                    ${gone.length ? `<div class="adm-sec"><h3>Removed services</h3><div class="adm-lowgrid">${gone.map(v => removedItem(v, false)).join("")}</div></div>` : ""}`);

        applyFilters();
        renderServices();
        renderFeedback();
        if (!adminPage.querySelector('[data-adm-view="providers"]').hidden) loadProvMap(true);
    }

    /* ---------- every service ever offered ---------- */
    const SVC_BADGE = { active: ["ok", "Active"], removed: ["bad", "Removed by admin"], deleted: ["warn", "Deleted by provider"] };
    const svcSorts = {
        new: (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)),
        name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
        provider: (a, b) => String(a.provider).localeCompare(String(b.provider), undefined, { sensitivity: "base" }) || a.name.localeCompare(b.name),
        rating: (a, b) => (num(b.reviews) > 0) - (num(a.reviews) > 0) || num(b.rating) - num(a.rating),
        hired: (a, b) => num(b.hired) - num(a.hired),
        price: (a, b) => num(a.price) - num(b.price)
    };
    function renderServices() {
        const t = svc.totals || {};
        section("#admSvcTotals", () => [[num(t.all), "Total listed"], [num(t.active), "Active"], [num(t.removed), "Removed by admin"], [num(t.deleted), "Deleted by provider"]]
            .map(([n, l]) => `<div class="adm-kpi"><b>${n}</b><span>${l}</span></div>`).join(""));
        const catSel = $("#admSvcCat"), had = catSel.value;
        const cats = [...new Set(svc.items.map(i => i.category))].sort();
        catSel.innerHTML = `<option value="">All categories</option>` + cats.map(c => `<option>${esc(c)}</option>`).join("");
        catSel.value = cats.includes(had) ? had : "";
        applySvcFilters();
    }
    function applySvcFilters() {
        const q = $("#admSvcQ").value.trim().toLowerCase(), st = $("#admSvcStatus").value, cat = $("#admSvcCat").value, sort = $("#admSvcSort").value;
        const list = svc.items.filter(i => (!st || i.status === st) && (!cat || i.category === cat)
            && (!q || (i.name + " " + i.provider).toLowerCase().includes(q))).sort(svcSorts[sort] || svcSorts.new);
        $("#admSvcCount").textContent = svcError ? "" : !svc.items.length ? "" : list.length === svc.items.length ? plural(list.length, "service") : `${list.length} of ${svc.items.length} services`;
        $("#admSvcRows").innerHTML = list.map(i => {
            const b = SVC_BADGE[i.status] || ["", i.status];
            return `<tr>
            <td class="adm-name" data-label="Service">${esc(i.name)}</td>
            <td data-label="Provider"><button type="button" class="adm-link" data-view="${esc(i.providerId)}">${esc(i.provider)}</button></td>
            <td data-label="Category">${esc(i.category)}</td>
            <td class="nw" data-label="Price">\u20b1${num(i.price).toLocaleString("en-PH")} <small>${esc(i.unit)}</small></td>
            <td class="nw" data-label="Rating">${num(i.reviews) ? "\u2605 " + num(i.rating).toFixed(1) + " <small>(" + num(i.reviews) + ")</small>" : "None"}</td>
            <td data-label="Hired">${num(i.hired)}${num(i.completed) ? `<small>${num(i.completed)} completed</small>` : ""}</td>
            <td class="nw" data-label="Listed">${esc(fmtDate(i.createdAt))}</td>
            <td class="adm-status" data-label="Status"><span class="adm-badge ${b[0]}">${esc(b[1])}</span></td></tr>`;
        }).join("") || `<tr><td class="adm-empty" colspan="8">${svcError ? esc(svcError) + " If you have not yet, run migration_schedule_services_tracking.sql in Supabase." : svc.items.length ? "No services match." : "No services have been listed yet."}</td></tr>`;
    }
    [["#admSvcQ", "input"], ["#admSvcStatus", "change"], ["#admSvcCat", "change"], ["#admSvcSort", "change"]].forEach(([sel, ev]) => $(sel).addEventListener(ev, applySvcFilters));


    /* ---------- where every provider is ---------- */
    const pm = { map: null, layer: null, data: null, loading: false, retries: 0, timer: 0 };
    const KIND_COLOR = { ok: "#2E6B52", warn: "#D97706", bad: "#B3261E" };
    async function loadProvMap(force) {
        const el = $("#admProvMap"), note = $("#admProvMapNote");
        if (typeof L === "undefined") { el.textContent = "The map could not load."; return; }
        if (!pm.map) {
            pm.map = L.map(el, { scrollWheelZoom: false }).setView([MAP_DEFAULT.lat, MAP_DEFAULT.lng], MAP_DEFAULT.zoom);
            voyager().addTo(pm.map);
            addMapFullscreen(pm.map, { frame: el });
            pm.layer = L.layerGroup().addTo(pm.map);
        }
        pm.map.invalidateSize();
        if (pm.data && !force) return drawProvMap();
        if (pm.loading) return;
        pm.loading = true;
        const first = !pm.data;
        if (first) note.textContent = "Locating providers\u2026";
        try { pm.data = await A.get("/admin/provider-locations", undefined, { quiet: true }); }
        catch (e) { pm.loading = false; if (e.status !== 401) note.textContent = e.message; return; }
        pm.loading = false;
        drawProvMap();
        // providers who typed an address instead of pinning a map are looked up in the background; ask again a few times
        clearTimeout(pm.timer);
        if (pm.data.pending > 0 && pm.retries < 3) {
            pm.retries++;
            pm.timer = setTimeout(() => { if (adminPage.classList.contains("active") && !adminPage.querySelector('[data-adm-view="providers"]').hidden) loadProvMap(true); }, 8000);
        }
    }
    function drawProvMap() {
        if (!pm.map || !pm.data) return;
        pm.layer.clearLayers();
        const items = arr(pm.data.items), groups = new Map(), pts = [];
        items.forEach(p => { const k = p.lat + "," + p.lng; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(p); });
        groups.forEach(people => {
            const ll = [people[0].lat, people[0].lng], worst = ["bad", "warn", "ok"].find(k => people.some(p => (p.status && p.status.kind) === k)) || "ok";
            pts.push(ll);
            const box = document.createElement("div");
            box.className = "near-pop";
            people.slice(0, 6).forEach(p => {
                const head = document.createElement("p");
                head.className = "near-pop-head";
                const name = document.createElement("strong"); name.textContent = p.name;
                const meta = document.createElement("span");
                meta.textContent = `${p.rating !== null ? "\u2605 " + num(p.rating).toFixed(1) + " \u00b7 " : ""}${plural(num(p.services), "service")} \u00b7 ${p.status.label}`;
                head.append(name, meta);
                const b = document.createElement("button");
                b.type = "button"; b.className = "near-pop-btn"; b.textContent = "View details";
                b.addEventListener("click", () => openDetail(p.id));
                box.append(head, b);
            });
            if (people.length > 6) { const more = document.createElement("small"); more.textContent = `+${people.length - 6} more providers here`; box.appendChild(more); }
            L.circleMarker(ll, { radius: 6 + Math.min(people.length, 5), color: "#fff", weight: 2, fillColor: KIND_COLOR[worst], fillOpacity: 1 })
                .addTo(pm.layer).bindPopup(box, { maxHeight: 240 }).bindTooltip(people.length === 1 ? people[0].name : `${people.length} providers`);
        });
        if (pts.length) pm.map.fitBounds(L.latLngBounds(pts).pad(0.2), { animate: false, maxZoom: 14 });
        const d = pm.data, waiting = num(d.pending);
        $("#admProvMapNote").textContent = `${items.length} of ${plural(num(d.total), "provider")} shown. `
            + (waiting ? `${waiting} ${waiting === 1 ? "has" : "have"} no known location yet. ` : "") + "Each pin is a rough area, not an exact address.";
        $("#admProvLegend").innerHTML = [["ok", "Good standing"], ["warn", "Warned or needs attention"], ["bad", "Serious concern"]]
            .map(([k, l]) => `<li><i style="background:${KIND_COLOR[k]}"></i>${l}</li>`).join("");
    }

    /* ---------- feedback from the "How can we improve SkillLink?" form ---------- */
    const FB_STATUS = { new: ["warn", "New"], reviewed: ["ok", "Reviewed"], done: ["", "Done"] };
    const fbStars = n => n ? `<span class="adm-stars" aria-label="${n} out of 5">${"\u2605".repeat(n)}${"\u2606".repeat(5 - n)}</span>` : "";
    const fbSorts = {
        new: (a, b) => String(b.at).localeCompare(String(a.at)),
        old: (a, b) => String(a.at).localeCompare(String(b.at)),
        low: (a, b) => (num(a.rating) || 6) - (num(b.rating) || 6) || String(b.at).localeCompare(String(a.at)),
        high: (a, b) => num(b.rating) - num(a.rating) || String(b.at).localeCompare(String(a.at))
    };
    function renderFeedback() {
        const t = fb.totals || {}, newCount = num(t.new), nav = $("#admFbCount");
        nav.hidden = !newCount; nav.textContent = newCount > 99 ? "99+" : String(newCount);
        section("#admFbKpis", () => [[num(t.all), "Total feedback"], [newCount, "New"], [num(t.thisWeek), "Last 7 days"], [num(t.rated) ? num(t.avgRating).toFixed(1) : "\u2013", "Avg. rating"]]
            .map(([n, l]) => `<div class="adm-kpi"><b>${n}</b><span>${l}</span></div>`).join(""));
        section("#admFbTopics", () => {
            const topics = arr(t.topics), top = Math.max(1, ...topics.map(x => num(x.count)));
            return topics.length ? `<div class="adm-flow">` + topics.map(x => `<div class="adm-item"><b>${esc(x.topic)}</b><small>${plural(num(x.count), "message")}</small><div class="adm-bar"><i style="width:${Math.round(num(x.count) / top * 100)}%"></i></div></div>`).join("") + `</div>` : "";
        });
        const sel = $("#admFbTopic"), had = sel.value, topics = [...new Set(fb.items.map(i => i.topic))].sort();
        sel.innerHTML = `<option value="">All topics</option>` + topics.map(x => `<option>${esc(x)}</option>`).join("");
        sel.value = topics.includes(had) ? had : "";
        applyFbFilters();
    }
    function applyFbFilters() {
        const q = $("#admFbQ").value.trim().toLowerCase(), st = $("#admFbStatus").value, tp = $("#admFbTopic").value, sort = $("#admFbSort").value;
        const list = fb.items.filter(i => (!st || i.status === st) && (!tp || i.topic === tp)
            && (!q || (i.message + " " + i.topic + " " + (i.email || "")).toLowerCase().includes(q))).sort(fbSorts[sort] || fbSorts.new);
        $("#admFbShown").textContent = fbError ? "" : !fb.items.length ? "" : list.length === fb.items.length ? plural(list.length, "message") : `${list.length} of ${fb.items.length} messages`;
        $("#admFbList").innerHTML = list.length ? `<div class="adm-fblist">` + list.map(i => {
            const b = FB_STATUS[i.status] || ["", i.status], id = esc(i.id);
            const who = i.email ? esc(i.email) : i.signedIn ? "Signed-in user" : "Guest";
            const acts = [i.status !== "reviewed" ? ["reviewed", i.status === "new" ? "Mark reviewed" : "Move to reviewed"] : null, i.status !== "done" ? ["done", "Mark done"] : null, i.status !== "new" ? ["new", "Reopen"] : null]
                .filter(Boolean).map(([v, l]) => `<button type="button" class="dash-button" data-fb-status="${v}" data-fb-id="${id}">${l}</button>`).join("");
            return `<article class="adm-item adm-fb">
                <div class="adm-fb-head"><b>${esc(i.topic)}</b><span class="adm-badge ${b[0]}">${b[1]}</span>${fbStars(num(i.rating))}</div>
                <p class="adm-fb-text">${esc(i.message)}</p>
                <small>${who} \u00b7 ${esc(fmtDate(i.at))}${i.page ? " \u00b7 sent from " + esc(i.page.replace(/Page$/, "")) : ""}</small>
                <div class="adm-acts adm-acts-row">${acts}</div></article>`;
        }).join("") + `</div>` : `<p class="adm-note">${fbError ? esc(fbError) + " If you have not yet, run migration_feedback.sql in Supabase." : fb.items.length ? "No feedback matches." : "No feedback yet. It appears here as soon as someone sends the feedback form."}</p>`;
    }
    [["#admFbQ", "input"], ["#admFbStatus", "change"], ["#admFbTopic", "change"], ["#admFbSort", "change"]].forEach(([sel, ev]) => $(sel).addEventListener(ev, applyFbFilters));

    /* ---------- provider detail ---------- */

    async function openDetail(id, warn) {
        let d;
        try { d = await call(() => A.get("/admin/providers/" + id)); } catch (e) { return; }
        cur = id; curName = d.name; lowOpen = false;
        if (!ov.classList.contains("open")) opener = document.activeElement;
        const status = d.status && d.status.label ? d.status : { kind: "", label: "Unknown" };
        const services = arr(d.services).filter(v => v.status === "active"), removed = arr(d.removed), reports = arr(d.reports);
        const reviews = arr(d.reviewsList), warnings = arr(d.warnings);
        const svcItem = v => `<div class="adm-item adm-svc"><div><b>${esc(v.name)}</b><small>${esc(v.category)} \u00b7 \u2605 ${num(v.rating).toFixed(1)} from ${plural(num(v.reviews), "review")}</small>${num(v.lowCount) ? `<small>${plural(num(v.lowCount), "valid low rating")}</small>` : ""}</div>${v.removable ? `<button type="button" class="dash-button adm-dangerbtn" data-remove="${esc(v.id)}" data-name="${esc(v.name)}" aria-label="Remove service ${esc(v.name)}">Remove service</button>` : ""}</div>`;
        const reportItem = r => `<div class="adm-item"><b>${esc(r.reason)}</b> <span class="adm-badge ${r.status === "open" ? "warn" : "ok"}">${r.status === "open" ? "Open" : "Resolved"}</span><br>${esc(r.details)}<small>${esc(r.by)} \u00b7 ${fmtDate(r.at)}</small>${shots(r)}${r.status === "open" ? `<div class="adm-acts adm-acts-row"><button type="button" class="dash-button" data-resolve="${esc(r.rawId)}">Mark resolved</button></div>` : ""}</div>`;
        panel.innerHTML = `
            <header class="adm-ph"><div class="adm-ph-title"><h2 tabindex="-1">${esc(d.name)}</h2>${badge(status)}</div><button type="button" class="dash-button" id="admClose">Close</button></header>
            <div class="adm-pb">
                <div class="adm-stats"><span><b>${num(d.reviews) ? num(d.rating).toFixed(1) : "\u2013"}</b>rating</span><span><b>${num(d.reviews)}</b>reviews</span><span><b>${num(d.low)}</b>low ratings</span><span><b>${services.length}</b>services</span><span><b>${num(d.openReports)}</b>open reports</span><span><b>${num(d.warningCount)}</b>warnings</span></div>
                <section class="adm-sec"><h3>Services</h3>${services.length ? `<div class="adm-list">${services.map(svcItem).join("")}</div>` : `<p class="adm-note">No active services.</p>`}</section>
                ${removed.length ? `<section class="adm-sec"><h3>Removed services</h3><div class="adm-list">${removed.map(v => removedItem(v, true)).join("")}</div></section>` : ""}
                <section class="adm-sec"><h3>Reports (${reports.length})</h3>${reports.length ? `<div class="adm-list">${reports.map(reportItem).join("")}</div>` : `<p class="adm-note">No reports.</p>`}</section>
                <section class="adm-sec"><h3>Client reviews</h3>${reviews.length ? `<div class="adm-list">${reviews.map(r => `<div class="adm-item"><b>${esc(r.name)}</b> ${starsStatic(num(r.stars))}<br>${esc(r.text)}<small>${esc(r.service)} \u00b7 ${fmtDate(r.date)}</small></div>`).join("")}</div>` : `<p class="adm-note">No reviews yet.</p>`}</section>
                <section class="adm-sec"><h3>Send a warning</h3>
                    ${warnings.length ? `<div class="adm-list">${warnings.map(w => `<div class="adm-item">${esc(w.reason)}${w.message ? ": " + esc(w.message) : ""}<small>${fmtDate(w.at)} \u00b7 ${esc(w.by)}</small></div>`).join("")}</div>` : ""}
                    <form id="admWarnForm" class="adm-form">
                        <div class="adm-field"><label for="admWarnReason">Reason</label><select id="admWarnReason">${REASONS.map(r => `<option>${r}</option>`).join("")}</select></div>
                        <div class="adm-field"><label for="admWarnMsg">Message to the provider (optional)</label><textarea rows="2" id="admWarnMsg" maxlength="300"></textarea></div>
                        <button type="submit" class="provider-submit-button">Send warning</button>
                    </form>
                </section>
            </div>`;
        ov.classList.add("open");
        (warn ? $("#admWarnReason") : $("#admClose")).focus();
        if (warn) $("#admWarnForm").scrollIntoView({ block: "center" });
    }
    function closeDetail() { ov.classList.remove("open"); cur = null; lowOpen = false; if (opener && opener.isConnected) opener.focus(); }


    async function act(fn) {
        try { await call(fn); } catch (e) { return; }
        await refresh().catch(() => { });
        loadCatalog();
        if (ov.classList.contains("open")) { if (cur) openDetail(cur); else if (lowOpen) openLowList(); }
    }
    const removeService = async b => (await ask("It will no longer be listed. You can restore it later.", { header: "Remove \"" + (b.dataset.name || "this service") + "\"?", confirmText: "Remove" }))
        && act(() => A.post(`/admin/services/${b.dataset.remove}/remove`));
    const restoreService = b => act(() => A.post(`/admin/services/${b.dataset.restore}/restore`));

    panel.addEventListener("submit", async e => {
        if (e.target.id !== "admWarnForm") return; e.preventDefault();
        if (!(await ask("The provider is notified.", { header: "Send a warning to " + curName + "?", confirmText: "Send warning" }))) return;
        act(() => A.post(`/admin/providers/${cur}/warnings`, { reason: $("#admWarnReason").value, message: $("#admWarnMsg").value.trim() }));
    });
    panel.addEventListener("click", e => {
        if (e.target.closest("#admClose")) return closeDetail();
        const b = e.target.closest("[data-resolve],[data-remove],[data-restore],[data-view]"); if (!b) return;
        if (b.dataset.view) return openDetail(b.dataset.view);
        if (b.dataset.remove) return removeService(b);
        if (b.dataset.restore) return restoreService(b);
        act(() => A.post(`/admin/reports/${b.dataset.resolve}/resolve`));
    });
    ov.addEventListener("click", e => { if (e.target === ov) closeDetail(); });
    adminPage.addEventListener("click", async e => {
        const nav = e.target.closest("[data-adm-nav]");
        if (nav) { const h = nav.dataset.admNav === "overview" ? "#admin" : "#admin/" + nav.dataset.admNav; if (location.hash === h) setView(nav.dataset.admNav); else location.hash = h; return; }
        if (e.target.closest("[data-adm-retry]")) { e.preventDefault(); return openAdmin(); }
        if (e.target.closest("#admLowAll")) { location.hash = "#admin/low"; return; }
        const fbBtn = e.target.closest("[data-fb-status]");
        if (fbBtn) return act(() => A.post(`/admin/feedback/${fbBtn.dataset.fbId}/status`, { status: fbBtn.dataset.fbStatus }));
        const rrRemove = e.target.closest("[data-rr-remove]"), rrDismiss = e.target.closest("[data-rr-dismiss]"), crDone = e.target.closest("[data-cr-resolve]");
        if (rrRemove) {
            if (!(await ask("The comment and photos are removed and the author is told. The star rating stays.", { header: "Remove this review comment?", confirmText: "Remove comment" }))) return;
            return act(() => A.post(`/admin/review-reports/${rrRemove.dataset.rrRemove}/resolve`, { action: "remove" }));
        }
        if (rrDismiss) return act(() => A.post(`/admin/review-reports/${rrDismiss.dataset.rrDismiss}/resolve`, { action: "dismiss" }));
        if (crDone) return act(() => A.post(`/admin/client-reports/${crDone.dataset.crResolve}/resolve`));
        const b = e.target.closest("[data-view],[data-warn],[data-remove],[data-restore]"); if (!b) return;
        if (b.dataset.remove) return removeService(b);
        if (b.dataset.restore) return restoreService(b);
        openDetail(b.dataset.view || b.dataset.warn, !!b.dataset.warn);
    });

    // live: every keystroke and every change of the dropdowns updates the table straight away
    $("#admQ").addEventListener("input", applyFilters);
    ["#admFilter", "#admSort"].forEach(sel => ["input", "change"].forEach(ev => $(sel).addEventListener(ev, applyFilters)));


    const hide = hideAllContent;
    hideAllContent = function () { document.body.classList.remove("admin-mode"); closeDetail(); hide(); };

    async function openAdmin(name) {
        if (!A.signedIn) return openLogin();
        try { await refresh(); }
        catch (e) {
            if (!A.signedIn) { openLogin("Session expired. Please sign in again."); return; }
            // Signed in, but something went wrong while loading or drawing: open the dashboard anyway and say why.
            console.error("Admin dashboard could not be loaded:", e);
            setAlert((e && e.message) || "The dashboard could not be loaded.");
        }
        showAppPage(adminPage); document.body.classList.add("admin-mode");
        setView(name || viewFromHash());
        $("#admWho").textContent = "Logged in as " + A.email + ". Logs out after 30 minutes of inactivity.";
    }
    // The administrator signs in on the normal sign-in form; that form opens this dashboard (see the login handler).
    function openLogin(msg) {
        if (msg) showError(msg, { title: "Session expired" });
        showLoginForm();
    }

    $("#admOut").addEventListener("click", async () => { await A.logout(); showLandingPage(); });

    document.addEventListener("keydown", e => { if (e.key === "Escape") closeDetail(); });
    setInterval(() => { if (adminPage.classList.contains("active") && A.signedIn && Date.now() - A.seen > IDLE) lockOut("Session expired. Please sign in again."); }, 30000);


    // (/#admin opens the dashboard when signed in as the administrator, otherwise the normal sign-in form)
    const route = () => {
        if (!/^#admin(\/[a-z]+)?$/.test(location.hash)) return;
        if (adminPage.classList.contains("active")) setView(viewFromHash()); else openAdmin();
    };
    window.addEventListener("hashchange", route); route();
})();

/*
 * SkillLink: extra inputs for non-cash payment at checkout.
 * When the client picks GCash, Maya, a bank or a card, that method's inputs
 * show above the order summary. Cash hides them and disables their inputs.
 * Online payment is a simulation: nothing is stored or sent anywhere.
 * Read the values with SkillLinkPay.get().
 */
(function () {
    'use strict';

    var host = document.getElementById('checkoutBody');
    if (!host) return;

    var METHODS = {
        gcash: {
            title: 'GCash details', hint: 'Use a test number such as 09123456789.',
            fields: [
                { name: 'payAccountName', label: 'Account name', type: 'text', min: 2 },
                { name: 'payMobile', label: 'GCash mobile number', type: 'tel', inputmode: 'numeric', placeholder: '09XXXXXXXXX', pattern: '09[0-9]{9}', title: '11 digits, starting with 09', digits: 11 }
            ]
        },
        maya: {
            title: 'Maya details', hint: 'Use a test number such as 09123456789.',
            fields: [
                { name: 'payAccountName', label: 'Account name', type: 'text', min: 2 },
                { name: 'payMobile', label: 'Maya mobile number', type: 'tel', inputmode: 'numeric', placeholder: '09XXXXXXXXX', pattern: '09[0-9]{9}', title: '11 digits, starting with 09', digits: 11 }
            ]
        },
        bank: {
            title: 'Bank transfer details', hint: 'Use dummy details only.',
            fields: [
                { name: 'payBankName', label: 'Bank name', type: 'text', min: 2 },
                { name: 'payAccountName', label: 'Account name', type: 'text', min: 2 },
                { name: 'payAccountNo', label: 'Account number', type: 'text', inputmode: 'numeric', pattern: '[0-9]{8,16}', title: '8 to 16 digits', digits: 16 }
            ]
        },
        card: {
            title: 'Card details', hint: 'Use a test card such as 4242 4242 4242 4242.',
            fields: [
                { name: 'payCardName', label: 'Name on card', type: 'text', min: 2 },
                { name: 'payCardNo', label: 'Card number', type: 'text', inputmode: 'numeric', placeholder: '0000 0000 0000 0000', pattern: '[0-9 ]{13,23}', title: '13 to 19 digits', format: 'card' },
                { name: 'payCardExp', label: 'Expiry', type: 'text', inputmode: 'numeric', placeholder: 'MM/YY', pattern: '(0[1-9]|1[0-2])/[0-9]{2}', title: 'MM/YY', format: 'exp' },
                { name: 'payCardCvc', label: 'Security code', type: 'password', inputmode: 'numeric', pattern: '[0-9]{3,4}', title: '3 or 4 digits', digits: 4 }
            ]
        }
    };

    // what an option stands for: a method key, 'cash', or null when it isn't a payment option
    function kindOf(text) {
        text = (text || '').toLowerCase();
        if (/gcash/.test(text)) return 'gcash';
        if (/maya/.test(text)) return 'maya';
        if (/bank|instapay|pesonet|transfer/.test(text)) return 'bank';
        if (/card|credit|debit|visa|mastercard/.test(text)) return 'card';
        if (/cash/.test(text)) return 'cash';
        return null;
    }

    function textOf(el) {
        var box = el.closest('label, .pay-opt, [role="radio"]') || el.parentElement;
        return [el.value, el.id, el.getAttribute('aria-label'), box && box.textContent].join(' ');
    }

    // every payment choice in the checkout: radios first, then buttons, then a select
    function choices() {
        var list = [];
        var scope = host.querySelector('.pay-options') || host;
        scope.querySelectorAll('input[type="radio"], input[type="checkbox"]').forEach(function (el) {
            var k = kindOf(textOf(el));
            if (k) list.push({ el: el, kind: k, on: el.checked });
        });
        if (!list.length) {
            host.querySelectorAll('[role="radio"], [data-pay], [data-method]').forEach(function (el) {
                var k = kindOf(el.getAttribute('data-pay') || el.getAttribute('data-method') || el.textContent);
                if (k) list.push({ el: el, kind: k, on: el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true' || el.classList.contains('selected') || el.classList.contains('active') });
            });
        }
        if (!list.length) {
            host.querySelectorAll('select').forEach(function (sel) {
                var opts = Array.prototype.map.call(sel.options, function (o) { return kindOf(o.value + ' ' + o.textContent); });
                if (opts.some(function (k) { return k && k !== 'cash'; })) {
                    list.push({ el: sel, kind: kindOf(sel.options[sel.selectedIndex].value + ' ' + sel.options[sel.selectedIndex].textContent), on: true });
                }
            });
        }
        return list;
    }

    function el(tag, attrs, text) {
        var n = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
        if (text) n.textContent = text;
        return n;
    }

    function build() {
        var box = el('div', { class: 'pay-sim', id: 'paySim', hidden: '' });
        box.appendChild(el('p', { class: 'pay-sim-note', role: 'note' },
            'Online payment is a simulation. Please don\u2019t enter real account or card details.'));

        Object.keys(METHODS).forEach(function (key) {
            var m = METHODS[key];
            var group = el('fieldset', { class: 'pay-sim-group', 'data-method': key, hidden: '' });
            group.style.cssText = 'border:0;margin:0;padding:0;min-width:0';
            group.appendChild(el('legend', { class: 'report-label' }, m.title));
            var grid = el('div', { class: 'provider-form-grid' });
            m.fields.forEach(function (f) {
                var id = 'co_' + key + '_' + f.name;
                var wrap = el('div', { class: 'provider-field' });
                wrap.appendChild(el('label', { for: id }, f.label));
                var input = el('input', { id: id, name: f.name, type: f.type, required: '', disabled: '', autocomplete: 'off', 'data-fmt': f.format || (f.digits ? 'digits:' + f.digits : '') });
                ['inputmode', 'placeholder', 'pattern', 'title'].forEach(function (a) { if (f[a]) input.setAttribute(a, f[a]); });
                if (f.min) input.setAttribute('minlength', f.min);
                wrap.appendChild(input);
                grid.appendChild(wrap);
            });
            grid.appendChild(el('p', { class: 'pay-sim-hint' }, m.hint));
            group.appendChild(grid);
            box.appendChild(group);
        });
        return box;
    }

    // side column, above the summary; otherwise straight after the payment options
    function place(box, first) {
        var form = first.closest('form') || host;
        var side = form.querySelector('.co-side');
        if (side) {
            var anchor = side.querySelector(':scope > .co-error, :scope > .dash-block');
            if (anchor) side.insertBefore(box, anchor); else side.appendChild(box);
            return;
        }
        var group = first.closest('.pay-options, fieldset, [role="radiogroup"]') || (first.parentElement && first.parentElement.parentElement) || host;
        if (group === host || !group.parentNode) host.appendChild(box);
        else group.parentNode.insertBefore(box, group.nextSibling);
    }

    function sync() {
        try {
            var list = choices();
            if (!list.length) return;
            var box = host.querySelector('#paySim');
            if (!box) { box = build(); place(box, list[0].el); }
            var cur = list.filter(function (c) { return c.on; })[0];
            var active = cur && cur.kind !== 'cash' ? cur.kind : null;
            box.hidden = !active;
            box.querySelectorAll('.pay-sim-group').forEach(function (g) {
                var on = g.getAttribute('data-method') === active;
                g.hidden = !on;
                g.querySelectorAll('input').forEach(function (i) { i.disabled = !on; });
            });
        } catch (err) {
            console.error('SkillLink payment inputs:', err);
        }
    }

    function format(input) {
        var fmt = input.getAttribute('data-fmt') || '', v = input.value;
        if (fmt === 'card') v = v.replace(/\D/g, '').slice(0, 19).replace(/(.{4})/g, '$1 ').trim();
        else if (fmt === 'exp') { v = v.replace(/\D/g, '').slice(0, 4); if (v.length > 2) v = v.slice(0, 2) + '/' + v.slice(2); }
        else if (fmt.indexOf('digits:') === 0) v = v.replace(/\D/g, '').slice(0, parseInt(fmt.split(':')[1], 10));
        else return;
        if (v !== input.value) input.value = v;
    }

    ['change', 'click', 'keyup'].forEach(function (t) {
        host.addEventListener(t, function (e) {
            if (!e.target.closest('.pay-sim')) setTimeout(sync, 0);
        });
    });
    host.addEventListener('input', function (e) {
        if (e.target.closest('.pay-sim')) format(e.target);
    });

    // the app redraws the checkout, so re-attach whenever it changes
    var queued = false;
    new MutationObserver(function () {
        if (queued) return;
        queued = true;
        requestAnimationFrame(function () { queued = false; sync(); });
    }).observe(host, { childList: true, subtree: true });
    sync();

    window.SkillLinkPay = {
        // { method, fields } for the selected method, or null for cash
        get: function () {
            var cur = choices().filter(function (c) { return c.on; })[0];
            if (!cur || cur.kind === 'cash') return null;
            var fields = {};
            host.querySelectorAll('.pay-sim-group[data-method="' + cur.kind + '"] input').forEach(function (i) { fields[i.name] = i.value.trim(); });
            return { method: cur.kind, fields: fields };
        }
    };
})();